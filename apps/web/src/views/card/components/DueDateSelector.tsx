import type { CSSProperties } from "react";
import { t } from "@lingui/core/macro";
import { useMutation } from "@tanstack/react-query";
import { format, parseISO, startOfDay } from "date-fns";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { HiMiniPlus } from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type { UpdateCardDto } from "@kan/api-client/hooks";
import type {
  CardDueReminderCustom,
  CardRecurrenceRule,
} from "@kan/shared/utils";
import { updateCard } from "@kan/api-client/hooks";

import Button from "~/components/Button";
import {
  DateSelectorCalendar,
  DateSelectorTimeControl,
} from "~/components/DateSelector";
import { useIsomorphicLayoutEffect } from "~/hooks/useIsomorphicLayoutEffect";
import { useLocalisation } from "~/hooks/useLocalisation";
import { usePopup } from "~/providers/popup";
import { useWorkspace } from "~/providers/workspace";
import { useBoardCache } from "~/utils/boardCache";
import { useCardCache } from "~/utils/cardCache";
import {
  datesMatch,
  formatCardDate,
  getCardDeadlineState,
  orderCardDateRange,
} from "~/utils/cardDates";
import { invalidateCard } from "~/utils/cardInvalidation";
import { validCustomReminder } from "./reminder-custom";
import { ReminderSelect } from "./ReminderSelect";

interface DueDateSelectorProps {
  cardPublicId: string;
  startDate?: string | null;
  dueDate: string | null | undefined;
  dueDateHasTime?: boolean;
  completed?: boolean;
  recurrenceRule?: CardRecurrenceRule | null;
  recurrenceTimezone?: string | null;
  dueReminderMinutes?: number | null;
  dueReminderCustom?: CardDueReminderCustom | null;
  isLoading?: boolean;
  disabled?: boolean;
  fixedPopover?: boolean;
}

function copyTime(date: Date, timeSource: Date) {
  const result = new Date(date);
  result.setHours(
    timeSource.getHours(),
    timeSource.getMinutes(),
    timeSource.getSeconds(),
    timeSource.getMilliseconds(),
  );
  return result;
}

export function DueDateSelector({
  cardPublicId,
  startDate: startDateIso,
  dueDate: dueDateIso,
  dueDateHasTime = false,
  completed = false,
  recurrenceRule = null,
  recurrenceTimezone = null,
  dueReminderMinutes = null,
  dueReminderCustom = null,
  isLoading = false,
  disabled = false,
  fixedPopover = false,
}: DueDateSelectorProps) {
  const startDateCheckboxId = useId();
  const { showPopup } = usePopup();
  const { workspace } = useWorkspace();
  const { dateLocale } = useLocalisation();
  const cardCache = useCardCache();
  const boardCache = useBoardCache();
  const startDate = useMemo(
    () => (startDateIso ? parseISO(startDateIso) : null),
    [startDateIso],
  );
  const dueDate = useMemo(
    () => (dueDateIso ? parseISO(dueDateIso) : null),
    [dueDateIso],
  );
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [popoverPosition, setPopoverPosition] = useState<CSSProperties>();
  const [pendingStartDate, setPendingStartDate] = useState<Date | null>(
    startDate ?? null,
  );
  const [pendingDueDate, setPendingDueDate] = useState<Date | null>(
    dueDate ?? null,
  );
  const [pendingHasTime, setPendingHasTime] = useState(dueDateHasTime);
  const [pendingReminder, setPendingReminder] = useState<number | null>(
    dueReminderMinutes,
  );
  const [pendingCustomReminder, setPendingCustomReminder] =
    useState<CardDueReminderCustom | null>(dueReminderCustom);
  const [startDateEnabled, setStartDateEnabled] = useState(!!startDate);
  const [rangeAnchor, setRangeAnchor] = useState<Date | null>(null);
  const [pendingRecurrenceRule, setPendingRecurrenceRule] =
    useState<CardRecurrenceRule | null>(recurrenceRule);

  useIsomorphicLayoutEffect(() => {
    if (!isOpen || !fixedPopover) return;

    const positionPopover = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;

      const rect = trigger.getBoundingClientRect();
      const maxHeight = Math.min(640, window.innerHeight - 16);
      setPopoverPosition({
        left: Math.max(8, Math.min(rect.right - 282, window.innerWidth - 290)),
        top: Math.max(
          8,
          Math.min(rect.bottom + 8, window.innerHeight - maxHeight - 8),
        ),
        maxHeight,
      });
    };

    positionPopover();
    window.addEventListener("resize", positionPopover);
    window.addEventListener("scroll", positionPopover, true);
    return () => {
      window.removeEventListener("resize", positionPopover);
      window.removeEventListener("scroll", positionPopover, true);
    };
  }, [isOpen, fixedPopover]);

  useEffect(() => {
    if (isOpen) return;
    setPendingStartDate(startDate ?? null);
    setPendingDueDate(dueDate ?? null);
    setPendingHasTime(dueDateHasTime);
    setStartDateEnabled(!!startDate);
    setRangeAnchor(null);
    setPendingRecurrenceRule(recurrenceRule);
    setPendingReminder(dueReminderMinutes);
    setPendingCustomReminder(dueReminderCustom);
  }, [
    dueDate,
    dueDateHasTime,
    dueReminderMinutes,
    dueReminderCustom,
    isOpen,
    recurrenceRule,
    startDate,
  ]);

  const updateDates = useMutation({
    mutationFn: async (update: UpdateCardDto) =>
      (await updateCard(cardPublicId, update)).data,
    onMutate: async (update) => {
      await cardCache.byId.cancel({ cardPublicId });
      const previousCard = cardCache.byId.getData({ cardPublicId });

      cardCache.byId.setData({ cardPublicId }, (card) =>
        card
          ? {
              ...card,
              startDate: update.startDate ?? null,
              dueDate: update.dueDate ?? null,
              dueDateHasTime: update.dueDate
                ? (update.dueDateHasTime ?? false)
                : false,
              dueReminderMinutes: update.dueReminderMinutes ?? null,
              dueReminderCustom: update.dueReminderCustom ?? null,
              recurrenceRule: update.recurrenceRule ?? null,
              recurrenceTimezone: update.recurrenceTimezone ?? null,
            }
          : card,
      );

      return { previousCard };
    },
    onError: (_error, _update, context) => {
      cardCache.byId.setData({ cardPublicId }, context?.previousCard);
      showPopup({
        header: t`Unable to update dates`,
        message: t`Please try again later, or contact customer support.`,
        icon: "error",
      });
    },
    onSuccess: () => setIsOpen(false),
    onSettled: async () => {
      await Promise.all([
        invalidateCard(cardCache, cardPublicId),
        boardCache.invalidate(),
      ]);
    },
  });

  const open = () => {
    if (disabled) return;
    setPendingStartDate(startDate ?? null);
    setPendingDueDate(dueDate ?? null);
    setPendingHasTime(dueDateHasTime);
    setStartDateEnabled(!!startDate);
    setRangeAnchor(startDate && !dueDate ? startDate : null);
    setPendingRecurrenceRule(recurrenceRule);
    setPendingReminder(dueReminderMinutes);
    setPendingCustomReminder(dueReminderCustom);
    setIsOpen(true);
  };

  const cancel = () => {
    if (updateDates.isPending) return;
    setIsOpen(false);
  };

  const handleCalendarSelect = (
    selectedDate: Date | undefined,
    source?: "calendar" | "time",
  ) => {
    if (!selectedDate) return;

    if (source === "time") {
      setPendingDueDate(selectedDate);
      return;
    }

    if (!startDateEnabled) {
      setPendingDueDate(selectedDate);
      setRangeAnchor(null);
      return;
    }

    if (!rangeAnchor) {
      setPendingStartDate(null);
      setPendingDueDate(selectedDate);
      setRangeAnchor(selectedDate);
      return;
    }

    const range = orderCardDateRange(rangeAnchor, selectedDate);
    if (!range.startDate) {
      setStartDateEnabled(false);
    }
    setPendingStartDate(range.startDate);
    setPendingDueDate(
      pendingHasTime && pendingDueDate
        ? copyTime(range.dueDate, pendingDueDate)
        : range.dueDate,
    );
    setRangeAnchor(null);
  };

  const handleDueDateInput = (value: string) => {
    if (!value) {
      setPendingDueDate(null);
      setPendingStartDate(null);
      setPendingHasTime(false);
      setStartDateEnabled(false);
      setRangeAnchor(null);
      setPendingRecurrenceRule(null);
      setPendingReminder(null);
      setPendingCustomReminder(null);
      return;
    }

    const parsedDate = parseISO(value);
    setPendingDueDate(
      pendingHasTime && pendingDueDate
        ? copyTime(parsedDate, pendingDueDate)
        : parsedDate,
    );
    setRangeAnchor(null);
  };

  const handleStartDateInput = (value: string) => {
    setPendingStartDate(value ? startOfDay(parseISO(value)) : null);
    setRangeAnchor(null);
  };

  const clearDates = () => {
    setPendingStartDate(null);
    setPendingDueDate(null);
    setPendingHasTime(false);
    setStartDateEnabled(false);
    setRangeAnchor(null);
    setPendingRecurrenceRule(null);
    setPendingReminder(null);
    setPendingCustomReminder(null);
  };

  const save = () => {
    let nextStartDate = startDateEnabled ? pendingStartDate : null;
    let nextDueDate = pendingDueDate;

    if (nextStartDate && nextDueDate) {
      const range = orderCardDateRange(nextStartDate, nextDueDate);
      nextStartDate = range.startDate;
      nextDueDate =
        pendingHasTime && pendingDueDate
          ? copyTime(range.dueDate, pendingDueDate)
          : range.dueDate;
    }

    updateDates.mutate({
      startDate: nextStartDate?.toISOString() ?? null,
      dueDate: nextDueDate?.toISOString() ?? null,
      dueDateHasTime: nextDueDate ? pendingHasTime : false,
      dueReminderMinutes:
        nextDueDate && pendingHasTime ? pendingReminder : null,
      dueReminderCustom: nextDueDate ? pendingCustomReminder : null,
      recurrenceRule: nextDueDate ? pendingRecurrenceRule : null,
      recurrenceTimezone:
        nextDueDate && pendingRecurrenceRule
          ? (recurrenceTimezone ??
            Intl.DateTimeFormat().resolvedOptions().timeZone)
          : null,
    });
  };

  const hasChanges =
    !datesMatch(pendingStartDate, startDate) ||
    !datesMatch(pendingDueDate, dueDate) ||
    (!!pendingDueDate && pendingHasTime !== dueDateHasTime) ||
    pendingRecurrenceRule !== recurrenceRule ||
    (pendingDueDate && pendingHasTime ? pendingReminder : null) !==
      dueReminderMinutes ||
    JSON.stringify(pendingCustomReminder) !== JSON.stringify(dueReminderCustom);
  const draftIsValid =
    (!startDateEnabled || (!!pendingStartDate && !!pendingDueDate)) &&
    (!pendingCustomReminder ||
      (!!pendingDueDate &&
        validCustomReminder(
          pendingDueDate,
          pendingHasTime,
          pendingCustomReminder,
        )));

  const formattedStartDate = startDate
    ? formatCardDate(startDate, { locale: dateLocale })
    : null;
  const formattedDueDate = dueDate
    ? formatCardDate(dueDate, {
        locale: dateLocale,
        includeTime: dueDateHasTime,
      })
    : null;
  const deadlineState = dueDate
    ? getCardDeadlineState({ completed, dueDate, dueDateHasTime })
    : null;
  const recurrenceLabel =
    recurrenceRule === "daily"
      ? t`Daily`
      : recurrenceRule === "weekdays"
        ? t`Weekdays`
        : recurrenceRule === "weekly"
          ? t`Weekly`
          : recurrenceRule === "monthly"
            ? t`Monthly`
            : null;

  return (
    <div className="relative flex w-full items-center text-left">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (isOpen ? cancel() : open())}
        disabled={isLoading || disabled}
        className={twMerge(
          "flex h-full w-full items-center rounded-[5px] border-[1px] border-light-50 py-1 pl-2 text-left text-xs text-neutral-900 dark:border-dark-50 dark:text-dark-1000",
          disabled
            ? "cursor-not-allowed opacity-60"
            : "hover:border-light-300 hover:bg-light-200 dark:hover:border-dark-200 dark:hover:bg-dark-100",
          deadlineState === "completed" && "text-green-600 dark:text-green-400",
          deadlineState === "overdue" && "text-red-600 dark:text-red-400",
        )}
      >
        {isLoading ? (
          <span className="h-3 w-20 animate-pulse rounded bg-light-300 dark:bg-dark-300" />
        ) : formattedStartDate || formattedDueDate ? (
          <span className="min-w-0 break-words">
            {formattedStartDate}
            {formattedStartDate && formattedDueDate && " – "}
            {formattedDueDate}
            {recurrenceLabel && ` · ${recurrenceLabel}`}
          </span>
        ) : (
          <>
            <HiMiniPlus size={22} className="pr-2" />
            {t`Set dates`}
          </>
        )}
      </button>
      {isOpen && !disabled && (
        <>
          <div className="fixed inset-0 z-10" onClick={cancel} />
          <div
            className={twMerge(
              "w-[282px] max-w-[calc(100vw-16px)] rounded-md border border-light-200 bg-light-50 pb-6 shadow-lg dark:border-dark-200 dark:bg-dark-100",
              fixedPopover
                ? "fixed z-20 overflow-x-hidden overflow-y-auto"
                : "absolute top-full right-0 z-20 mt-2",
            )}
            style={
              fixedPopover
                ? (popoverPosition ?? { visibility: "hidden" })
                : undefined
            }
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <DateSelectorCalendar
              selectedDate={pendingDueDate}
              rangeStartDate={startDateEnabled ? pendingStartDate : undefined}
              onDateSelect={handleCalendarSelect}
              weekStartsOn={workspace.weekStartDay}
              timeEnabled={pendingHasTime}
              allowDateClear={false}
              className="w-full"
            />
            <div className="space-y-3 px-4 pb-4 text-sm text-light-900 dark:text-dark-900">
              <label className="flex items-center justify-between gap-3">
                <span>{t`Due date`}</span>
                <input
                  aria-label={t`Due date`}
                  type="date"
                  value={
                    pendingDueDate ? format(pendingDueDate, "yyyy-MM-dd") : ""
                  }
                  onChange={(event) => handleDueDateInput(event.target.value)}
                  className="rounded-md border border-light-300 bg-light-50 px-2 py-1 text-sm text-light-1000 dark:border-dark-300 dark:bg-dark-100 dark:text-dark-1000"
                />
              </label>
              {!!pendingDueDate && (
                <DateSelectorTimeControl
                  selectedDate={pendingDueDate}
                  onDateSelect={handleCalendarSelect}
                  timeEnabled={pendingHasTime}
                  onTimeEnabledChange={(enabled) => {
                    setPendingHasTime(enabled);
                    if (!enabled) setPendingReminder(null);
                  }}
                />
              )}
              <div className="space-y-1">
                <label htmlFor={startDateCheckboxId} className="block">
                  {t`Start date`}
                </label>
                <div className="flex items-center gap-3">
                  <input
                    id={startDateCheckboxId}
                    type="checkbox"
                    className="h-[14px] w-[14px] rounded bg-transparent"
                    checked={startDateEnabled}
                    disabled={!pendingDueDate}
                    onChange={(event) => {
                      const enabled = event.target.checked;
                      setStartDateEnabled(enabled);
                      setPendingStartDate(null);
                      setRangeAnchor(enabled ? pendingDueDate : null);
                    }}
                  />
                  <input
                    aria-label={t`Start date`}
                    type="date"
                    value={
                      pendingStartDate
                        ? format(pendingStartDate, "yyyy-MM-dd")
                        : ""
                    }
                    onChange={(event) =>
                      handleStartDateInput(event.target.value)
                    }
                    disabled={!startDateEnabled || !pendingDueDate}
                    className="min-w-0 flex-1 rounded-md border border-light-300 bg-light-50 px-2 py-1 text-sm text-light-1000 disabled:cursor-not-allowed disabled:opacity-50 dark:border-dark-300 dark:bg-dark-100 dark:text-dark-1000"
                  />
                </div>
              </div>
              <label className="flex items-center justify-between gap-3">
                <span>{t`Repeat`}</span>
                <select
                  aria-label={t`Repeat`}
                  value={pendingRecurrenceRule ?? ""}
                  disabled={!pendingDueDate}
                  onChange={(event) =>
                    setPendingRecurrenceRule(
                      (event.target.value === ""
                        ? null
                        : event.target.value) as CardRecurrenceRule | null,
                    )
                  }
                  className="min-w-0 flex-1 rounded-md border border-light-300 bg-light-50 py-1 pr-7 pl-2 text-sm text-light-1000 dark:border-dark-300 dark:bg-dark-100 dark:text-dark-1000"
                >
                  <option value="">{t`Never`}</option>
                  <option value="daily">{t`Daily`}</option>
                  <option value="weekdays">{t`Weekdays`}</option>
                  <option value="weekly">{t`Weekly`}</option>
                  <option value="monthly">{t`Monthly`}</option>
                </select>
              </label>
              <ReminderSelect
                value={pendingReminder}
                custom={pendingCustomReminder}
                enabled={!!pendingDueDate}
                timeEnabled={pendingHasTime}
                dueDate={pendingDueDate}
                onChange={(value, custom) => {
                  setPendingReminder(value);
                  setPendingCustomReminder(custom);
                }}
              />
            </div>
            <div className="flex flex-col items-start gap-2 border-t border-light-200 px-4 py-3 dark:border-dark-200">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={clearDates}
                disabled={!pendingStartDate && !pendingDueDate}
              >
                {t`Clear dates`}
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={cancel}
                  disabled={updateDates.isPending}
                >
                  {t`Cancel`}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  onClick={save}
                  disabled={!hasChanges || !draftIsValid}
                  isLoading={updateDates.isPending}
                >
                  {t`Save`}
                </Button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
