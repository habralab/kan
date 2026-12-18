import Link from "next/link";
import {
  Disclosure,
  DisclosureButton,
  DisclosurePanel,
  Listbox,
  ListboxButton,
  ListboxOption,
  ListboxOptions,
  Transition,
} from "@headlessui/react";
import { t } from "@lingui/core/macro";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { HiCheck, HiChevronDown } from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type { ListWorklogsResponseDtoOutputItemsItem } from "@kan/api-client/hooks";
import {
  getTimeTrackingListWorklogsQueryKey,
  timeTrackingListWorklogs,
  useTimeTrackingCreateWorklog,
  useTimeTrackingDeleteWorklog,
  useTimeTrackingDiscardTimer,
  useTimeTrackingGetActiveTimer,
  useTimeTrackingGetCardSummary,
  useTimeTrackingGetMemberOptions,
  useTimeTrackingGetSettings,
  useTimeTrackingStartTimer,
  useTimeTrackingStopTimer,
  useTimeTrackingUpdateWorklog,
} from "@kan/api-client/hooks";

import type { TimeTrackingPeriod } from "~/utils/timeTracking";
import Button from "~/components/Button";
import LoadingSpinner from "~/components/LoadingSpinner";
import Modal from "~/components/modal";
import { usePopup } from "~/providers/popup";
import { useWorkspace } from "~/providers/workspace";
import {
  formatDuration,
  getTimeTrackingPeriodRange,
} from "~/utils/timeTracking";
import { getTimeTrackingPeriodOptions } from "~/utils/timeTrackingLabels";
import { refreshTimeTracking } from "~/utils/timeTrackingQueries";
import { ElapsedTimer } from "./ElapsedTimer";
import { TimeEntryForm } from "./TimeEntryForm";

const PAGE_SIZE = 10;
type Worklog = ListWorklogsResponseDtoOutputItemsItem;

const getTimezone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function TimeTrackingCardSection({
  cardPublicId,
  boardPublicId,
}: {
  cardPublicId: string;
  boardPublicId: string;
}) {
  const queryClient = useQueryClient();
  const { showPopup } = usePopup();
  const { workspace } = useWorkspace();
  const [formEntry, setFormEntry] = useState<Worklog | "new" | null>(null);
  const [deleteEntry, setDeleteEntry] = useState<Worklog | null>(null);
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const [entriesOpen, setEntriesOpen] = useState(false);
  const [period, setPeriod] = useState<TimeTrackingPeriod>("all");
  const [selectedMemberPublicId, setSelectedMemberPublicId] = useState<
    string | null
  >(null);
  const periodRange = useMemo(
    () =>
      getTimeTrackingPeriodRange(period, {
        weekStartsOn: workspace.weekStartDay,
      }),
    [period, workspace.weekStartDay],
  );
  const periodOptions = getTimeTrackingPeriodOptions();
  const selectedPeriod =
    periodOptions.find((option) => option.value === period) ?? periodOptions[0];

  const settings = useTimeTrackingGetSettings(boardPublicId, {
    query: { select: (res) => res.data },
  });
  const activeTimer = useTimeTrackingGetActiveTimer({
    query: { select: (res) => res.data },
  });
  const isEnabled = settings.data?.enabled === true;
  const summary = useTimeTrackingGetCardSummary(cardPublicId, periodRange, {
    query: { enabled: isEnabled, select: (res) => res.data },
  });
  const worklogParams = {
    limit: PAGE_SIZE,
    workspaceMemberPublicId: selectedMemberPublicId ?? undefined,
    ...periodRange,
  };
  const worklogs = useInfiniteQuery({
    queryKey: [
      ...getTimeTrackingListWorklogsQueryKey(cardPublicId, worklogParams),
      "infinite",
    ],
    enabled: isEnabled && entriesOpen,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) =>
      (
        await timeTrackingListWorklogs(
          cardPublicId,
          { ...worklogParams, cursor: pageParam },
          { signal },
        )
      ).data,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
  const entries = worklogs.data?.pages.flatMap((page) => page.items) ?? [];
  const memberOptions = useTimeTrackingGetMemberOptions(cardPublicId, {
    query: {
      enabled:
        isEnabled &&
        formEntry !== null &&
        (formEntry === "new" || summary.data?.canManage === true),
      select: (res) => res.data,
    },
  });

  const timer = activeTimer.data;
  const timerIsOnCard =
    timer && !timer.inaccessible && timer.card.publicId === cardPublicId;

  const refreshWorklogs = () =>
    refreshTimeTracking(queryClient, [{ boardPublicId, cardPublicId }]);

  const refreshTimer = (stoppedCardPublicId?: string) => {
    if (!stoppedCardPublicId) return refreshTimeTracking(queryClient, []);
    const stoppedBoardPublicId =
      timer &&
      !timer.inaccessible &&
      timer.card.publicId === stoppedCardPublicId
        ? timer.board.publicId
        : stoppedCardPublicId === cardPublicId
          ? boardPublicId
          : undefined;
    return refreshTimeTracking(queryClient, [
      {
        boardPublicId: stoppedBoardPublicId,
        cardPublicId: stoppedCardPublicId,
      },
    ]);
  };

  const mutationError = (header: string, error: { message: string }) => {
    showPopup({ header, message: error.message, icon: "error" });
  };

  const createWorklog = useTimeTrackingCreateWorklog({
    mutation: {
      onSuccess: async () => {
        setFormEntry(null);
        await refreshWorklogs();
      },
      onError: (error) => mutationError(t`Unable to add time`, error),
    },
  });
  const updateWorklog = useTimeTrackingUpdateWorklog({
    mutation: {
      onSuccess: async () => {
        setFormEntry(null);
        await refreshWorklogs();
      },
      onError: (error) => mutationError(t`Unable to update time entry`, error),
    },
  });
  const removeWorklog = useTimeTrackingDeleteWorklog({
    mutation: {
      onSuccess: async () => {
        setDeleteEntry(null);
        await refreshWorklogs();
      },
      onError: (error) => mutationError(t`Unable to delete time entry`, error),
    },
  });
  const startTimer = useTimeTrackingStartTimer({
    mutation: {
      onSuccess: async ({ data }) => {
        setConfirmSwitch(false);
        await refreshTimer(data.autoStoppedWorklog?.card?.publicId);
      },
      onError: (error) => mutationError(t`Unable to start timer`, error),
    },
  });
  const stopTimer = useTimeTrackingStopTimer({
    mutation: {
      onSuccess: ({ data }) => refreshTimer(data.worklog?.card?.publicId),
      onError: (error) => mutationError(t`Unable to stop timer`, error),
    },
  });
  const discardTimer = useTimeTrackingDiscardTimer({
    mutation: {
      onSuccess: () => refreshTimer(),
      onError: (error) => mutationError(t`Unable to discard timer`, error),
    },
  });

  const isMutatingTimer =
    startTimer.isPending || stopTimer.isPending || discardTimer.isPending;

  const memberTotals = useMemo(
    () =>
      summary.data?.memberTotals
        .slice()
        .sort((a, b) => b.durationSeconds - a.durationSeconds) ?? [],
    [summary.data?.memberTotals],
  );
  const filterableMemberCount = memberTotals.filter(
    ({ member }) => member !== null,
  ).length;
  const visibleEntryCount = selectedMemberPublicId
    ? (memberTotals.find(
        ({ member }) => member?.publicId === selectedMemberPublicId,
      )?.entryCount ?? 0)
    : (summary.data?.entryCount ?? 0);

  if (
    selectedMemberPublicId &&
    summary.data &&
    (filterableMemberCount <= 1 ||
      !memberTotals.some(
        ({ member }) => member?.publicId === selectedMemberPublicId,
      ))
  ) {
    setSelectedMemberPublicId(null);
    setDeleteEntry(null);
  }

  const effectiveMemberOptions = useMemo(() => {
    if (memberOptions.data) {
      if (
        formEntry &&
        formEntry !== "new" &&
        formEntry.member &&
        !memberOptions.data.members.some(
          (member) => member.publicId === formEntry.member?.publicId,
        )
      ) {
        return {
          ...memberOptions.data,
          members: [...memberOptions.data.members, formEntry.member],
        };
      }
      return memberOptions.data;
    }
    if (formEntry && formEntry !== "new" && formEntry.member) {
      return {
        members: [formEntry.member],
        canManage: false,
        defaultMemberPublicId: formEntry.member.publicId,
      };
    }
    return null;
  }, [formEntry, memberOptions.data]);

  const beginTimer = () => {
    if (timer && !timerIsOnCard) {
      setConfirmSwitch(true);
      return;
    }
    startTimer.mutate({ cardPublicId, data: { timezone: getTimezone() } });
  };

  const changePeriod = (nextPeriod: TimeTrackingPeriod) => {
    setPeriod(nextPeriod);
    setSelectedMemberPublicId(null);
    setDeleteEntry(null);
  };

  const toggleMemberFilter = (memberPublicId: string) => {
    const nextMemberPublicId =
      selectedMemberPublicId === memberPublicId ? null : memberPublicId;
    setSelectedMemberPublicId(nextMemberPublicId);
    setDeleteEntry(null);
  };

  const loadMore = async () => {
    if (!worklogs.hasNextPage || worklogs.isFetching) return;
    try {
      await worklogs.fetchNextPage({ throwOnError: true });
    } catch (error) {
      mutationError(
        t`Unable to load more time entries`,
        error instanceof Error ? error : new Error(t`Please try again.`),
      );
    }
  };

  const activeTimerPanel = timer ? (
    <div className="mb-4 rounded-md border border-light-600 bg-light-100 p-3 dark:border-dark-600 dark:bg-dark-200">
      <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <p className="font-mono text-lg font-semibold text-light-1000 dark:text-dark-1000">
            <ElapsedTimer key={timer.startedAt} startedAt={timer.startedAt} />
          </p>
          <p className="truncate text-xs text-light-900 dark:text-dark-900">
            {timer.inaccessible ? (
              t`Timer on an inaccessible card`
            ) : timerIsOnCard ? (
              t`Running on this card`
            ) : (
              <Link
                href={`/cards/${timer.card.publicId}`}
                className="hover:underline"
              >
                {timer.card.title}
              </Link>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="danger"
            onClick={() => stopTimer.mutate()}
            isLoading={stopTimer.isPending ? true : undefined}
            disabled={isMutatingTimer}
          >
            {t`Stop`}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => discardTimer.mutate()}
            isLoading={discardTimer.isPending ? true : undefined}
            disabled={isMutatingTimer}
          >
            {t`Discard`}
          </Button>
        </div>
      </div>
    </div>
  ) : null;

  if (settings.isLoading || activeTimer.isLoading) {
    return (
      <div className="mb-8 flex h-10 items-center text-light-900 dark:text-dark-900">
        <LoadingSpinner size="sm" />
      </div>
    );
  }

  if (activeTimer.isError) {
    return (
      <div className="mb-8 space-y-3 border-t border-light-300 pt-6 dark:border-dark-300">
        <p role="alert" className="text-sm text-red-700 dark:text-red-500">
          {t`Unable to load the active timer.`}
        </p>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void activeTimer.refetch()}
        >
          {t`Try again`}
        </Button>
      </div>
    );
  }

  if (settings.isError) {
    return (
      <div className="mb-8 space-y-3 border-t border-light-300 pt-6 dark:border-dark-300">
        {activeTimerPanel}
        <p role="alert" className="text-sm text-red-700 dark:text-red-500">
          {t`Unable to load time tracking.`}
        </p>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => settings.refetch()}
        >
          {t`Try again`}
        </Button>
      </div>
    );
  }

  if (!isEnabled) return activeTimerPanel;

  return (
    <section className="mb-10 border-t border-light-300 pt-6 dark:border-dark-300">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-medium text-light-1000 dark:text-dark-1000">
            {t`Time tracking`}
          </h2>
          <p className="mt-1 text-2xl font-semibold text-light-1000 dark:text-dark-1000">
            {summary.isLoading
              ? "…"
              : formatDuration(summary.data?.totalSeconds ?? 0)}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Listbox value={period} onChange={changePeriod}>
            <div className="relative">
              <ListboxButton
                aria-label={t`Period`}
                className="relative inline-flex min-w-36 cursor-pointer items-center rounded-md border border-light-600 bg-light-50 py-2 pr-8 pl-3 text-left text-xs font-semibold text-light-1000 shadow-sm focus-visible:ring-2 focus-visible:ring-light-400 focus-visible:outline-none dark:border-dark-600 dark:bg-dark-300 dark:text-dark-1000 dark:focus-visible:ring-dark-500"
              >
                <span className="block max-w-32 truncate">
                  {selectedPeriod?.label}
                </span>
                <HiChevronDown
                  aria-hidden
                  className="pointer-events-none absolute right-2 h-4 w-4 text-light-700 dark:text-dark-700"
                />
              </ListboxButton>
              <Transition
                leave="transition ease-in duration-100"
                leaveFrom="opacity-100"
                leaveTo="opacity-0"
              >
                <ListboxOptions className="absolute right-0 z-50 mt-1 max-h-72 w-52 overflow-y-auto rounded-md border border-light-300 bg-light-50 py-1 text-sm shadow-lg focus:outline-none dark:border-dark-400 dark:bg-dark-200">
                  {periodOptions.map((option) => (
                    <ListboxOption
                      key={option.value}
                      value={option.value}
                      className={({ focus, selected }) =>
                        twMerge(
                          "relative cursor-pointer py-2 pr-9 pl-3 text-light-900 select-none dark:text-dark-900",
                          focus &&
                            "bg-light-200 text-light-1000 dark:bg-dark-400 dark:text-dark-1000",
                          selected &&
                            "font-semibold text-light-1000 dark:text-dark-1000",
                        )
                      }
                    >
                      {({ selected }) => (
                        <>
                          <span className="block truncate">{option.label}</span>
                          {selected && (
                            <HiCheck
                              aria-hidden
                              className="absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2"
                            />
                          )}
                        </>
                      )}
                    </ListboxOption>
                  ))}
                </ListboxOptions>
              </Transition>
            </div>
          </Listbox>
          {summary.data?.canCreate && (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setFormEntry("new")}
              >
                {t`Add time`}
              </Button>
              {!timerIsOnCard && summary.data.canStartTimer && (
                <Button
                  size="sm"
                  onClick={beginTimer}
                  isLoading={startTimer.isPending}
                  disabled={isMutatingTimer}
                >
                  {t`Start timer`}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {activeTimerPanel}

      {confirmSwitch && timer && (
        <div className="mb-4 rounded-md border border-amber-500 bg-amber-50 p-3 text-sm dark:bg-dark-200">
          <p className="text-light-1000 dark:text-dark-1000">
            {timer.inaccessible
              ? t`Starting this timer will stop the timer on the inaccessible card and save its elapsed time.`
              : t`Starting this timer will stop the timer on “${timer.card.title}” and save its elapsed time.`}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setConfirmSwitch(false)}
            >
              {t`Cancel`}
            </Button>
            <Button
              size="sm"
              onClick={() =>
                startTimer.mutate({
                  cardPublicId,
                  data: { timezone: getTimezone() },
                })
              }
              isLoading={startTimer.isPending}
              disabled={isMutatingTimer}
            >
              {t`Stop and start`}
            </Button>
          </div>
        </div>
      )}

      <Modal
        modalSize="sm"
        isVisible={formEntry !== null}
        closeOnClickOutside={false}
      >
        {effectiveMemberOptions && formEntry ? (
          <TimeEntryForm
            entry={formEntry === "new" ? undefined : formEntry}
            memberOptions={effectiveMemberOptions}
            isSaving={createWorklog.isPending || updateWorklog.isPending}
            onCancel={() => setFormEntry(null)}
            onSave={(values) => {
              if (formEntry === "new") {
                createWorklog.mutate({ cardPublicId, data: values });
              } else {
                updateWorklog.mutate({
                  worklogPublicId: formEntry.publicId,
                  data: values,
                });
              }
            }}
          />
        ) : memberOptions.isError ? (
          <div className="space-y-4 p-5">
            <p className="text-sm text-red-700 dark:text-red-500">
              {t`Unable to load members.`}
            </p>
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setFormEntry(null)}
              >
                {t`Cancel`}
              </Button>
              <Button size="sm" onClick={() => memberOptions.refetch()}>
                {t`Try again`}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex min-h-32 items-center justify-center p-5">
            <LoadingSpinner />
          </div>
        )}
      </Modal>

      {memberTotals.length > 0 && (
        <div className="mt-4 mb-5 flex flex-wrap gap-2">
          {memberTotals.map(({ member, durationSeconds }, index) => {
            const content = (
              <>
                {member?.displayName ?? t`Unavailable member`}:{" "}
                {formatDuration(durationSeconds)}
              </>
            );
            const chipClasses =
              "rounded-full border px-2.5 py-1 text-xs transition-colors";

            if (!member || filterableMemberCount <= 1) {
              return (
                <span
                  key={member?.publicId ?? `unavailable-${index}`}
                  className={`${chipClasses} border-transparent bg-light-200 text-light-900 dark:bg-dark-300 dark:text-dark-900`}
                >
                  {content}
                </span>
              );
            }

            const isSelected = selectedMemberPublicId === member.publicId;
            return (
              <button
                key={member.publicId}
                type="button"
                aria-pressed={isSelected}
                onClick={() => toggleMemberFilter(member.publicId)}
                className={twMerge(
                  chipClasses,
                  "cursor-pointer focus-visible:ring-2 focus-visible:ring-light-400 focus-visible:outline-none dark:focus-visible:ring-dark-500",
                  isSelected
                    ? "border-light-1000 bg-light-1000 text-light-50 dark:border-dark-1000 dark:bg-dark-1000 dark:text-dark-50"
                    : "border-transparent bg-light-200 text-light-900 hover:border-light-600 hover:bg-light-300 dark:bg-dark-300 dark:text-dark-900 dark:hover:border-dark-600 dark:hover:bg-dark-400",
                )}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}

      {summary.isError && (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-red-700 dark:text-red-500">
            {t`Unable to load time entries.`}
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void summary.refetch()}
          >
            {t`Try again`}
          </Button>
        </div>
      )}

      {visibleEntryCount > 0 && (
        <Disclosure
          as="div"
          className="mt-4 border-t border-light-300 pt-2 dark:border-dark-300"
          defaultOpen={entriesOpen}
        >
          {({ open }) => (
            <>
              <DisclosureButton
                className="group flex w-full items-center justify-between rounded-md py-2 text-left text-sm font-medium text-light-1000 focus-visible:outline-none dark:text-dark-1000"
                onClick={() => setEntriesOpen(!open)}
              >
                <span>
                  {t`Time entries`} · {visibleEntryCount}
                </span>
                <HiChevronDown className="h-4 w-4 text-light-900 transition-transform group-data-[open]:rotate-180 dark:text-dark-900" />
              </DisclosureButton>
              <DisclosurePanel className="space-y-3 pt-2">
                {worklogs.isError && !worklogs.data ? (
                  <div className="space-y-3">
                    <p className="text-sm text-red-700 dark:text-red-500">
                      {t`Unable to load time entries.`}
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        void worklogs.refetch();
                      }}
                    >
                      {t`Try again`}
                    </Button>
                  </div>
                ) : worklogs.isLoading ? (
                  <LoadingSpinner size="sm" />
                ) : entries.length === 0 ? (
                  <p className="text-sm text-light-900 dark:text-dark-900">
                    {t`No time has been logged on this card yet.`}
                  </p>
                ) : (
                  entries.map((entry) => (
                    <div
                      key={entry.publicId}
                      className="rounded-md border border-light-300 px-3 py-2 dark:border-dark-300"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm text-light-1000 dark:text-dark-1000">
                            <span className="font-medium">
                              {entry.member?.displayName ??
                                t`Unavailable member`}
                            </span>
                            {" · "}
                            {formatDuration(entry.durationSeconds)}
                            {" · "}
                            {entry.workDate}
                          </p>
                          {entry.comment && (
                            <p className="mt-1 text-xs whitespace-pre-wrap text-light-900 dark:text-dark-900">
                              {entry.comment}
                            </p>
                          )}
                        </div>
                        {(entry.canEdit || entry.canDelete) && (
                          <div className="flex shrink-0 gap-1">
                            {entry.canEdit && (
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => setFormEntry(entry)}
                              >
                                {t`Edit`}
                              </Button>
                            )}
                            {entry.canDelete && (
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => setDeleteEntry(entry)}
                              >
                                {t`Delete`}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                      {deleteEntry?.publicId === entry.publicId && (
                        <div className="mt-3 flex items-center justify-end gap-2 border-t border-light-300 pt-2 dark:border-dark-300">
                          <span className="mr-auto text-xs text-light-900 dark:text-dark-900">
                            {t`Delete this time entry?`}
                          </span>
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => setDeleteEntry(null)}
                          >
                            {t`Cancel`}
                          </Button>
                          <Button
                            size="xs"
                            variant="danger"
                            onClick={() =>
                              removeWorklog.mutate({
                                worklogPublicId: entry.publicId,
                              })
                            }
                            isLoading={removeWorklog.isPending}
                          >
                            {t`Delete`}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))
                )}

                {worklogs.hasNextPage && (
                  <div className="flex justify-center pt-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={loadMore}
                      isLoading={worklogs.isFetchingNextPage}
                      disabled={worklogs.isFetching}
                    >
                      {t`Load more`}
                    </Button>
                  </div>
                )}
              </DisclosurePanel>
            </>
          )}
        </Disclosure>
      )}
    </section>
  );
}
