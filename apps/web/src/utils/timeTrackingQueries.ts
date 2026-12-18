import type { QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import {
  getTimeTrackingGetActiveTimerQueryKey,
  getTimeTrackingGetBoardCardTotalsQueryKey,
  getTimeTrackingGetCardSummaryQueryKey,
  getTimeTrackingGetReportOptionsQueryKey,
  getTimeTrackingGetReportSummaryQueryKey,
  getTimeTrackingGetSettingsQueryKey,
  getTimeTrackingListReportWorklogsQueryKey,
  getTimeTrackingListWorklogsQueryKey,
} from "@kan/api-client/hooks";
import { tabId } from "@kan/api-client/tab-id";

import { TIME_TRACKING_CHANNEL_NAME } from "./timeTracking";

interface TimeTrackingScope {
  boardPublicId?: string;
  cardPublicId?: string;
  settingsChanged?: boolean;
}

const invalidateTimeTracking = (
  queryClient: QueryClient,
  scopes: readonly TimeTrackingScope[],
) => {
  const keys: string[] = [getTimeTrackingGetActiveTimerQueryKey()[0]];
  for (const { boardPublicId, cardPublicId, settingsChanged } of scopes) {
    if (boardPublicId) {
      if (settingsChanged) {
        keys.push(getTimeTrackingGetSettingsQueryKey(boardPublicId)[0]);
      }
      keys.push(
        getTimeTrackingGetBoardCardTotalsQueryKey(boardPublicId)[0],
        getTimeTrackingGetReportSummaryQueryKey(boardPublicId)[0],
        getTimeTrackingListReportWorklogsQueryKey(boardPublicId)[0],
        getTimeTrackingGetReportOptionsQueryKey(boardPublicId)[0],
      );
    }
    if (cardPublicId) {
      keys.push(
        getTimeTrackingGetCardSummaryQueryKey(cardPublicId)[0],
        getTimeTrackingListWorklogsQueryKey(cardPublicId)[0],
      );
    }
  }

  return Promise.all(
    [...new Set(keys)].map((key) =>
      queryClient.invalidateQueries({ queryKey: [key] }),
    ),
  );
};

const isTimeTrackingScope = (value: unknown): value is TimeTrackingScope =>
  !!value &&
  typeof value === "object" &&
  (!("boardPublicId" in value) || typeof value.boardPublicId === "string") &&
  (!("cardPublicId" in value) || typeof value.cardPublicId === "string") &&
  (!("settingsChanged" in value) || typeof value.settingsChanged === "boolean");

export async function refreshTimeTracking(
  queryClient: QueryClient,
  scopes: readonly TimeTrackingScope[],
) {
  const refresh = invalidateTimeTracking(queryClient, scopes);
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(TIME_TRACKING_CHANNEL_NAME);
    channel.postMessage({ sourceTabId: tabId, scopes });
    channel.close();
  }
  await refresh;
}

export function useTimeTrackingChanges() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!("BroadcastChannel" in window)) return;
    const channel = new BroadcastChannel(TIME_TRACKING_CHANNEL_NAME);
    channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (
        data &&
        typeof data === "object" &&
        "sourceTabId" in data &&
        data.sourceTabId !== tabId &&
        "scopes" in data &&
        Array.isArray(data.scopes) &&
        data.scopes.every(isTimeTrackingScope)
      ) {
        void invalidateTimeTracking(queryClient, data.scopes);
      }
    };
    return () => channel.close();
  }, [queryClient]);
}
