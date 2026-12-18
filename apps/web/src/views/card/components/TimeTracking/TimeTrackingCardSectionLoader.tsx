import dynamic from "next/dynamic";

import {
  useTimeTrackingGetActiveTimer,
  useTimeTrackingGetSettings,
} from "@kan/api-client/hooks";

import LoadingSpinner from "~/components/LoadingSpinner";
import { useTimeTrackingChanges } from "~/utils/timeTrackingQueries";

const TimeTrackingLoading = () => (
  <div className="mb-8 flex h-10 items-center text-light-900 dark:text-dark-900">
    <LoadingSpinner size="sm" />
  </div>
);

const TimeTrackingCardSection = dynamic(
  () =>
    import("./TimeTrackingCardSection").then(
      (module) => module.TimeTrackingCardSection,
    ),
  { loading: TimeTrackingLoading },
);

export function TimeTrackingCardSectionLoader({
  cardPublicId,
  boardPublicId,
}: {
  cardPublicId: string;
  boardPublicId: string;
}) {
  useTimeTrackingChanges();
  const settings = useTimeTrackingGetSettings(boardPublicId, {
    query: { select: (res) => res.data },
  });
  const activeTimer = useTimeTrackingGetActiveTimer({
    query: { select: (res) => res.data },
  });

  if (settings.isLoading || activeTimer.isLoading)
    return <TimeTrackingLoading />;

  if (
    !settings.isError &&
    !activeTimer.isError &&
    settings.data?.enabled !== true &&
    !activeTimer.data
  )
    return null;

  return (
    <TimeTrackingCardSection
      cardPublicId={cardPublicId}
      boardPublicId={boardPublicId}
    />
  );
}
