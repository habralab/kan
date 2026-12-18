import type { DragEndEvent } from "@dnd-kit/core";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { t } from "@lingui/core/macro";
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { useEffect, useMemo, useState } from "react";
import {
  HiCalendarDays,
  HiCheckCircle,
  HiChevronLeft,
  HiChevronRight,
  HiOutlineCheckCircle,
  HiOutlinePlusSmall,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type {
  CalendarCard,
  CalendarChecklistItem,
  CalendarEntry,
} from "../calendar-dates";
import Button from "~/components/Button";
import LabelIcon from "~/components/LabelIcon";
import { useLocalisation } from "~/hooks/useLocalisation";
import { track } from "~/utils/analytics";
import { isPlaceholderPublicId } from "~/utils/helpers";
import {
  getCalendarChecklistEntries,
  getCalendarEntries,
  shiftCalendarDates,
} from "../calendar-dates";

const MAX_CARDS_PER_DAY = 3;

interface CalendarDragData {
  card: CalendarCard;
  sourceDayKey: string;
}

interface DraggableCalendarCardProps {
  card: CalendarCard;
  position: CalendarEntry["position"];
  dayKey: string;
  href: string;
  ticketNumber: string | null;
  disabled: boolean;
}

function DraggableCalendarCard({
  card,
  position,
  dayKey,
  href,
  ticketNumber,
  disabled,
}: DraggableCalendarCardProps) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: `${card.publicId}:${dayKey}`,
      data: { card, sourceDayKey: dayKey } satisfies CalendarDragData,
      disabled,
    });

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        opacity: isDragging ? 0 : 1,
      }}
      {...attributes}
      {...listeners}
    >
      <Link
        href={href}
        data-card-id={card.publicId}
        data-calendar-position={position}
        onClick={(event) => {
          event.stopPropagation();
          if (isPlaceholderPublicId(card.publicId)) event.preventDefault();
        }}
        className={twMerge(
          "group flex items-center gap-1.5 rounded-[4px] px-1 py-0.5 text-xs hover:bg-light-200 dark:hover:bg-dark-200",
          position !== "single" && "bg-light-200 dark:bg-dark-200",
          position === "start" &&
            "border-l-2 border-light-700 dark:border-dark-700",
          position === "end" &&
            "border-r-2 border-light-700 dark:border-dark-700",
          position === "start-only" &&
            "border-l-2 border-dashed border-light-700 dark:border-dark-700",
          !disabled && isDragging ? "cursor-grabbing" : "cursor-pointer",
        )}
      >
        {card.completed && (
          <HiCheckCircle
            className="size-3 flex-none text-green-600 dark:text-green-400"
            aria-hidden="true"
          />
        )}
        <span className="flex size-2 flex-none items-center">
          {card.labels[0] && (
            <LabelIcon colourCode={card.labels[0].colourCode} />
          )}
        </span>
        <span className="flex-auto truncate text-light-1000 dark:text-dark-1000">
          {card.title}
        </span>
        {ticketNumber && (
          <span className="hidden flex-none text-light-800 xl:block dark:text-dark-800">
            {ticketNumber}
          </span>
        )}
      </Link>
    </li>
  );
}

function DroppableDayCell({
  dayKey,
  children,
}: {
  dayKey: string;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dayKey });

  return (
    <ol
      ref={setNodeRef}
      className={twMerge(
        "mt-1 min-h-0 flex-1 space-y-px rounded-[4px]",
        isOver && "bg-light-200 dark:bg-dark-200",
      )}
    >
      {children}
    </ol>
  );
}

type CalendarCardInput = Omit<CalendarCard, "startDate" | "dueDate"> & {
  startDate: string | null;
  dueDate: string | null;
};

type CalendarChecklistItemInput = Omit<CalendarChecklistItem, "dueDate"> & {
  dueDate: string;
};

type ShiftedDates = ReturnType<typeof shiftCalendarDates>;

interface CalendarViewProps {
  lists: { cards: CalendarCardInput[] }[];
  checklistItems: CalendarChecklistItemInput[];
  scope: "month" | "week";
  currentDate: Date;
  onPeriodChange: (scope: "month" | "week", date: Date) => void;
  cardPrefix: string;
  weekStartsOn: 0 | 1 | 6;
  isTemplate: boolean;
  boardId: string;
  canEditCard: boolean;
  canCreateCard: boolean;
  cardReturnQuery: string;
  isLocked: boolean;
  trialEligible: boolean;
  upgradeUrl: string;
  onDateClick: (date: Date) => void;
  onCardDrop: (
    cardPublicId: string,
    dates: ShiftedDates,
    onSettled: () => void,
  ) => void;
}

const CalendarView = ({
  lists,
  checklistItems,
  scope,
  currentDate,
  onPeriodChange,
  cardPrefix,
  weekStartsOn,
  isTemplate,
  boardId,
  canEditCard,
  canCreateCard,
  cardReturnQuery,
  isLocked,
  trialEligible,
  upgradeUrl,
  onDateClick,
  onCardDrop,
}: CalendarViewProps) => {
  const { dateLocale } = useLocalisation();
  const selectedDate = currentDate;
  const [pendingMoves, setPendingMoves] = useState<
    Record<string, ShiftedDates>
  >({});
  const [expandedDayKey, setExpandedDayKey] = useState<string | null>(null);

  useEffect(() => {
    if (isLocked) track("paywall.shown", { feature: "calendar" });
  }, [isLocked]);

  const cardHref = (cardPublicId: string) =>
    isTemplate
      ? `/templates/${boardId}/cards/${cardPublicId}${cardReturnQuery}`
      : `/cards/${cardPublicId}${cardReturnQuery}`;

  const ticketNumber = (card: CalendarCard) =>
    card.cardNumber != null ? `${cardPrefix}-${card.cardNumber}` : null;

  const calendarDates = useMemo(() => {
    const calendarStart = startOfWeek(
      scope === "week" ? currentDate : startOfMonth(currentDate),
      { weekStartsOn },
    );
    const calendarEnd =
      scope === "week"
        ? addDays(calendarStart, 6)
        : endOfWeek(endOfMonth(currentDate), { weekStartsOn });

    return eachDayOfInterval({ start: calendarStart, end: calendarEnd });
  }, [currentDate, scope, weekStartsOn]);

  const calendarLists = useMemo(
    () =>
      lists.map((list) => ({
        cards: list.cards.map((card): CalendarCard => ({
          ...card,
          startDate: card.startDate ? new Date(card.startDate) : null,
          dueDate: card.dueDate ? new Date(card.dueDate) : null,
          ...pendingMoves[card.publicId],
        })),
      })),
    [lists, pendingMoves],
  );

  const cardsByDay = useMemo(
    () => getCalendarEntries(calendarLists, calendarDates),
    [calendarDates, calendarLists],
  );

  const visibleCardsByPublicId = useMemo(
    () =>
      new Map(
        lists.flatMap((list) =>
          list.cards.map((card) => [card.publicId, card] as const),
        ),
      ),
    [lists],
  );

  const visibleCardIds = useMemo(
    () => new Set(visibleCardsByPublicId.keys()),
    [visibleCardsByPublicId],
  );

  const checklistItemsByDay = useMemo(
    () =>
      getCalendarChecklistEntries(
        checklistItems.map((item) => ({
          ...item,
          dueDate: new Date(item.dueDate),
        })),
        calendarDates,
        visibleCardIds,
      ),
    [calendarDates, checklistItems, visibleCardIds],
  );

  const days = useMemo(() => {
    return calendarDates.map((date) => {
      const key = format(date, "yyyy-MM-dd");
      return {
        date,
        key,
        isCurrentMonth: scope === "week" || isSameMonth(date, currentDate),
        isToday: isToday(date),
        cards: cardsByDay.get(key) ?? [],
        checklistItems: checklistItemsByDay.get(key) ?? [],
      };
    });
  }, [calendarDates, cardsByDay, checklistItemsByDay, currentDate, scope]);

  const dayHeaders = useMemo(() => {
    const weekStart = startOfWeek(new Date(), { weekStartsOn });
    return eachDayOfInterval({
      start: weekStart,
      end: addDays(weekStart, 6),
    }).map((date) => ({
      narrow: format(date, "EEEEE", { locale: dateLocale }),
      short: format(date, "EEE", { locale: dateLocale }),
    }));
  }, [weekStartsOn, dateLocale]);

  const selectedCards = useMemo(
    () => cardsByDay.get(format(selectedDate, "yyyy-MM-dd")) ?? [],
    [cardsByDay, selectedDate],
  );

  const selectedChecklistItems = useMemo(
    () => checklistItemsByDay.get(format(selectedDate, "yyyy-MM-dd")) ?? [],
    [checklistItemsByDay, selectedDate],
  );

  const goToPeriod = (date: Date) => {
    setExpandedDayKey(null);
    const today = new Date();
    const start =
      scope === "week"
        ? startOfWeek(date, { weekStartsOn })
        : startOfMonth(date);
    const containsToday =
      scope === "week"
        ? today >= start && today < addDays(start, 7)
        : isSameMonth(today, date);
    onPeriodChange(scope, containsToday ? today : start);
  };

  const changeScope = (nextScope: "month" | "week") => {
    onPeriodChange(nextScope, selectedDate);
    setExpandedDayKey(null);
  };

  const previousPeriod = () =>
    goToPeriod(
      scope === "week"
        ? addDays(currentDate, -7)
        : subMonths(startOfMonth(currentDate), 1),
    );

  const nextPeriod = () =>
    goToPeriod(
      scope === "week"
        ? addDays(currentDate, 7)
        : addMonths(startOfMonth(currentDate), 1),
    );

  const [activeCard, setActiveCard] = useState<CalendarCard | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  useEffect(() => {
    if (!activeCard) return;
    document.body.style.cursor = "grabbing";
    return () => {
      document.body.style.cursor = "";
    };
  }, [activeCard]);

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveCard(null);
    if (!over) return;

    const dragData = active.data.current as CalendarDragData | undefined;
    const sourceDay = days.find((day) => day.key === dragData?.sourceDayKey);
    const targetDay = days.find((day) => day.key === over.id);
    if (!dragData || !sourceDay || !targetDay) return;
    if (sourceDay.key === targetDay.key) return;

    const { card } = dragData;
    const shifted = shiftCalendarDates(card, sourceDay.date, targetDay.date);
    setPendingMoves((pending) => ({ ...pending, [card.publicId]: shifted }));
    onCardDrop(card.publicId, shifted, () => {
      setPendingMoves((pending) => {
        if (pending[card.publicId] !== shifted) return pending;
        const remaining = { ...pending };
        delete remaining[card.publicId];
        return remaining;
      });
    });
  };

  const navButtonClasses =
    "flex h-8 w-9 items-center justify-center text-light-900 hover:bg-light-200 hover:text-light-1000 dark:text-dark-900 dark:hover:bg-dark-200 dark:hover:text-dark-1000";
  const dividerClasses = "h-5 w-px bg-light-300 dark:bg-dark-300";

  return (
    <div className="z-0 flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-light-300 px-6 pb-4 md:px-8 dark:border-dark-300">
        <h2 className="text-sm font-semibold text-light-1000 dark:text-dark-1000">
          <time
            dateTime={
              scope === "week"
                ? format(calendarDates[0] ?? currentDate, "yyyy-MM-dd")
                : format(currentDate, "yyyy-MM")
            }
          >
            {scope === "week"
              ? `${format(calendarDates[0] ?? currentDate, "d MMM", { locale: dateLocale })} – ${format(calendarDates[6] ?? currentDate, "d MMM yyyy", { locale: dateLocale })}`
              : format(currentDate, "MMMM yyyy", { locale: dateLocale })}
          </time>
        </h2>
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-md border-[1px] border-light-300 bg-light-50 p-0.5 dark:border-dark-300 dark:bg-dark-50">
            {(["week", "month"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={scope === option}
                onClick={() => changeScope(option)}
                className={twMerge(
                  "rounded-[4px] px-2 py-1 text-xs font-semibold text-light-900 dark:text-dark-900",
                  scope === option &&
                    "bg-light-200 text-light-1000 dark:bg-dark-200 dark:text-dark-1000",
                )}
              >
                {option === "week" ? t`Week` : t`Month`}
              </button>
            ))}
          </div>
          <div className="flex items-center rounded-md border-[1px] border-light-300 bg-light-50 dark:border-dark-300 dark:bg-dark-50">
            <button
              type="button"
              aria-label={
                scope === "week" ? t`Previous week` : t`Previous month`
              }
              onClick={previousPeriod}
              className={twMerge(navButtonClasses, "rounded-l-md")}
            >
              <HiChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className={dividerClasses} />
            <button
              type="button"
              onClick={() => goToPeriod(new Date())}
              className="px-3 py-1.5 text-xs font-semibold text-light-1000 hover:bg-light-200 dark:text-dark-1000 dark:hover:bg-dark-200"
            >
              {t`Today`}
            </button>
            <span className={dividerClasses} />
            <button
              type="button"
              aria-label={scope === "week" ? t`Next week` : t`Next month`}
              onClick={nextPeriod}
              className={twMerge(navButtonClasses, "rounded-r-md")}
            >
              <HiChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          aria-hidden={isLocked}
          className={twMerge(
            "flex min-h-0 flex-1 flex-col",
            isLocked && "pointer-events-none blur-[6px] select-none",
          )}
        >
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="grid grid-cols-7 gap-px border-b border-light-300 bg-light-300 text-center text-xs font-semibold text-light-900 dark:border-dark-300 dark:bg-dark-300 dark:text-dark-900">
              {dayHeaders.map((day) => (
                <div
                  key={day.short}
                  className="bg-light-100 py-2 dark:bg-dark-100"
                >
                  <span className="sm:hidden">{day.narrow}</span>
                  <span className="hidden sm:inline">{day.short}</span>
                </div>
              ))}
            </div>

            <DndContext
              sensors={sensors}
              onDragStart={({ active }) => {
                const dragData = active.data.current as
                  CalendarDragData | undefined;
                setActiveCard(dragData?.card ?? null);
              }}
              onDragEnd={handleDragEnd}
              onDragCancel={() => setActiveCard(null)}
            >
              <div className="hidden min-h-0 flex-1 overflow-y-auto bg-light-300 lg:block dark:bg-dark-300">
                <div
                  className={twMerge(
                    "grid min-h-full grid-cols-7 gap-px",
                    scope === "week"
                      ? "auto-rows-[minmax(18rem,1fr)]"
                      : "auto-rows-[minmax(7.5rem,max-content)]",
                  )}
                >
                  {days.map((day) => {
                    const isExpanded = expandedDayKey === day.key;
                    const visibleCards = isExpanded
                      ? day.cards
                      : day.cards.slice(0, MAX_CARDS_PER_DAY);
                    const visibleChecklistItems = isExpanded
                      ? day.checklistItems
                      : day.checklistItems.slice(
                          0,
                          MAX_CARDS_PER_DAY - visibleCards.length,
                        );
                    const overflowCount =
                      day.cards.length +
                      day.checklistItems.length -
                      MAX_CARDS_PER_DAY;

                    return (
                      <div
                        key={day.key}
                        onClick={() => canCreateCard && onDateClick(day.date)}
                        className={twMerge(
                          "flex flex-col px-2 py-1.5",
                          day.isCurrentMonth
                            ? "bg-light-50 dark:bg-dark-50"
                            : "bg-light-100 dark:bg-dark-100",
                          canCreateCard && "cursor-pointer",
                        )}
                      >
                        <time
                          dateTime={day.key}
                          className={twMerge(
                            "flex size-6 flex-none items-center justify-center rounded-full text-xs",
                            day.isCurrentMonth
                              ? "text-light-950 dark:text-dark-950"
                              : "text-light-800 dark:text-dark-700",
                            day.isToday &&
                              "bg-light-1000 font-semibold text-light-50 dark:bg-dark-1000 dark:text-dark-50",
                          )}
                        >
                          {format(day.date, "d")}
                        </time>
                        <DroppableDayCell dayKey={day.key}>
                          {visibleCards.map(({ card, position }) => (
                            <DraggableCalendarCard
                              key={`${card.publicId}:${day.key}`}
                              card={card}
                              position={position}
                              dayKey={day.key}
                              href={cardHref(card.publicId)}
                              ticketNumber={ticketNumber(card)}
                              disabled={
                                !canEditCard ||
                                Boolean(pendingMoves[card.publicId]) ||
                                isPlaceholderPublicId(card.publicId)
                              }
                            />
                          ))}
                          {visibleChecklistItems.map((item) => (
                            <li key={item.publicId}>
                              <Link
                                href={cardHref(item.cardPublicId)}
                                onClick={(event) => event.stopPropagation()}
                                className="flex items-center gap-1.5 rounded-[4px] px-1 py-0.5 text-xs text-light-900 hover:bg-light-200 dark:text-dark-900 dark:hover:bg-dark-200"
                              >
                                {item.completed ? (
                                  <HiCheckCircle
                                    className="size-3 flex-none text-green-600 dark:text-green-400"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <HiOutlineCheckCircle
                                    className="size-3 flex-none"
                                    aria-hidden="true"
                                  />
                                )}
                                <span
                                  className={twMerge(
                                    "flex-auto truncate",
                                    item.completed && "line-through opacity-60",
                                  )}
                                >
                                  {item.title}
                                </span>
                                <span className="hidden max-w-20 flex-none truncate text-light-700 xl:block dark:text-dark-700">
                                  ·{" "}
                                  {
                                    visibleCardsByPublicId.get(
                                      item.cardPublicId,
                                    )?.title
                                  }
                                </span>
                                {item.dueDateHasTime && (
                                  <time
                                    dateTime={item.dueDate.toISOString()}
                                    className="flex-none"
                                  >
                                    {format(item.dueDate, "p", {
                                      locale: dateLocale,
                                    })}
                                  </time>
                                )}
                              </Link>
                            </li>
                          ))}
                          {overflowCount > 0 && (
                            <li>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setExpandedDayKey(
                                    isExpanded ? null : day.key,
                                  );
                                }}
                                className="px-1 text-xs text-light-800 hover:text-light-1000 dark:text-dark-800 dark:hover:text-dark-1000"
                              >
                                {isExpanded
                                  ? t`Show less`
                                  : t`+ ${overflowCount} more`}
                              </button>
                            </li>
                          )}
                        </DroppableDayCell>
                      </div>
                    );
                  })}
                </div>
              </div>
              <DragOverlay>
                {activeCard ? (
                  <div className="flex items-center gap-1.5 rounded-[4px] bg-light-50 px-1 py-0.5 text-xs shadow-md dark:bg-dark-50">
                    {activeCard.completed && (
                      <HiCheckCircle
                        className="size-3 flex-none text-green-600 dark:text-green-400"
                        aria-hidden="true"
                      />
                    )}
                    <span className="flex size-2 flex-none items-center">
                      {activeCard.labels[0] && (
                        <LabelIcon
                          colourCode={activeCard.labels[0].colourCode}
                        />
                      )}
                    </span>
                    <span className="flex-auto truncate text-light-1000 dark:text-dark-1000">
                      {activeCard.title}
                    </span>
                    {ticketNumber(activeCard) && (
                      <span className="flex-none text-light-800 dark:text-dark-800">
                        {ticketNumber(activeCard)}
                      </span>
                    )}
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>

            <div className="min-h-0 flex-1 overflow-y-auto bg-light-300 lg:hidden dark:bg-dark-300">
              <div className="isolate grid min-h-full auto-rows-[minmax(3.5rem,1fr)] grid-cols-7 gap-px">
                {days.map((day) => {
                  const isSelected = isSameDay(day.date, selectedDate);

                  return (
                    <button
                      key={day.key}
                      type="button"
                      onClick={() => onPeriodChange(scope, day.date)}
                      className={twMerge(
                        "flex min-h-14 flex-col items-center justify-start gap-1 px-1 py-1.5 focus:z-10",
                        day.isCurrentMonth
                          ? "bg-light-50 dark:bg-dark-50"
                          : "bg-light-100 dark:bg-dark-100",
                      )}
                    >
                      <time
                        dateTime={day.key}
                        className={twMerge(
                          "flex size-6 flex-none items-center justify-center rounded-full text-xs",
                          day.isCurrentMonth
                            ? "text-light-950 dark:text-dark-950"
                            : "text-light-800 dark:text-dark-700",
                          day.isToday &&
                            "font-semibold text-light-1000 dark:text-dark-1000",
                          isSelected &&
                            "bg-light-1000 font-semibold text-light-50 dark:bg-dark-1000 dark:text-dark-50",
                        )}
                      >
                        {format(day.date, "d")}
                      </time>
                      <span className="sr-only">
                        {t`Scheduled items: ${day.cards.length + day.checklistItems.length}`}
                      </span>
                      <span className="flex flex-wrap justify-center gap-0.5">
                        {day.cards.map(({ card }) => (
                          <span
                            key={card.publicId}
                            className="size-1.5 rounded-full bg-light-800 dark:bg-dark-700"
                          />
                        ))}
                        {day.checklistItems.map((item) => (
                          <span
                            key={item.publicId}
                            className="size-1.5 rounded-full bg-light-600 dark:bg-dark-500"
                          />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-light-300 px-6 py-4 lg:hidden dark:border-dark-300">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-light-900 dark:text-dark-900">
                  {format(selectedDate, "EEEE d MMMM", { locale: dateLocale })}
                </h3>
                {canCreateCard && (
                  <button
                    type="button"
                    onClick={() => onDateClick(selectedDate)}
                    className="flex items-center gap-1 rounded-[5px] px-2 py-1 text-xs font-semibold text-light-900 hover:bg-light-200 dark:text-dark-900 dark:hover:bg-dark-200"
                  >
                    <HiOutlinePlusSmall
                      className="h-4 w-4"
                      aria-hidden="true"
                    />
                    {t`Add card`}
                  </button>
                )}
              </div>
              {selectedCards.length + selectedChecklistItems.length === 0 ? (
                <p className="text-sm text-light-900 dark:text-dark-900">
                  {t`No cards scheduled`}
                </p>
              ) : (
                <ol className="divide-y divide-light-200 overflow-hidden rounded-md border-[1px] border-light-200 bg-light-50 dark:divide-dark-200 dark:border-dark-200 dark:bg-dark-50">
                  {selectedCards.map(({ card }) => (
                    <li key={card.publicId}>
                      <Link
                        data-card-id={card.publicId}
                        href={cardHref(card.publicId)}
                        onClick={(e) => {
                          if (isPlaceholderPublicId(card.publicId)) {
                            e.preventDefault();
                          }
                        }}
                        className="flex items-center gap-2 p-3 hover:bg-light-100 dark:hover:bg-dark-100"
                      >
                        {card.completed && (
                          <HiCheckCircle
                            className="size-4 flex-none text-green-600 dark:text-green-400"
                            aria-hidden="true"
                          />
                        )}
                        <span className="flex size-2 flex-none items-center">
                          {card.labels[0] && (
                            <LabelIcon colourCode={card.labels[0].colourCode} />
                          )}
                        </span>
                        <span className="flex-auto truncate text-sm text-light-1000 dark:text-dark-1000">
                          {card.title}
                        </span>
                        {ticketNumber(card) && (
                          <span className="flex-none text-xs text-light-800 dark:text-dark-800">
                            {ticketNumber(card)}
                          </span>
                        )}
                      </Link>
                    </li>
                  ))}
                  {selectedChecklistItems.map((item) => (
                    <li key={item.publicId}>
                      <Link
                        href={cardHref(item.cardPublicId)}
                        className="flex items-center gap-2 p-3 hover:bg-light-100 dark:hover:bg-dark-100"
                      >
                        {item.completed ? (
                          <HiCheckCircle
                            className="size-4 flex-none text-green-600 dark:text-green-400"
                            aria-hidden="true"
                          />
                        ) : (
                          <HiOutlineCheckCircle
                            className="size-4 flex-none"
                            aria-hidden="true"
                          />
                        )}
                        <span className="min-w-0 flex-auto">
                          <span
                            className={twMerge(
                              "block truncate text-sm text-light-1000 dark:text-dark-1000",
                              item.completed && "line-through opacity-60",
                            )}
                          >
                            {item.title}
                          </span>
                          <span className="mt-0.5 flex items-center gap-2 text-xs text-light-700 dark:text-dark-700">
                            <span className="truncate">
                              {
                                visibleCardsByPublicId.get(item.cardPublicId)
                                  ?.title
                              }
                            </span>
                            {item.dueDateHasTime && (
                              <time
                                dateTime={item.dueDate.toISOString()}
                                className="flex-none"
                              >
                                {format(item.dueDate, "p", {
                                  locale: dateLocale,
                                })}
                              </time>
                            )}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>

        {isLocked && (
          <div className="absolute inset-0 flex items-center justify-center bg-light-50/25 p-6 dark:bg-dark-50/25">
            <div className="w-full max-w-88 rounded-xl border border-light-600 bg-light-50 p-7 text-center shadow-lg dark:border-dark-600 dark:bg-dark-50">
              <div className="mx-auto mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-light-300 bg-light-200 text-light-1000 dark:border-dark-600 dark:bg-dark-200 dark:text-dark-1000">
                <HiCalendarDays className="h-4 w-4" />
              </div>
              <h3 className="mb-2 text-base font-bold text-light-1000 dark:text-dark-1000">
                {t`Never lose track of what's due`}
              </h3>
              <p className="mb-5 text-sm leading-relaxed text-light-900 dark:text-dark-900">
                {t`See all your cards across the month, then drag and drop to reschedule. Available on paid plans.`}
              </p>
              <Button href={upgradeUrl} fullWidth>
                {t`Upgrade`}
              </Button>
              <p className="mt-3 text-xs text-light-800 dark:text-dark-800">
                {trialEligible
                  ? t`14-day free trial · cancel anytime`
                  : t`Cancel anytime`}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CalendarView;
