import type {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import { t } from "@lingui/core/macro";
import { format } from "date-fns";
import { useState } from "react";
import { HiOutlineCalendarDays, HiXMark } from "react-icons/hi2";
import { RiDraggable } from "react-icons/ri";
import { twMerge } from "tailwind-merge";

import {
  useDeleteChecklistItem,
  useUpdateChecklistItem,
} from "@kan/api-client/hooks";

import type { ChecklistAssignee } from "./ChecklistItemAssignee";
import Button from "~/components/Button";
import Checkbox from "~/components/Checkbox";
import DateSelector from "~/components/DateSelector";
import PlainTextEditor from "~/components/PlainTextEditor";
import { useLocalisation } from "~/hooks/useLocalisation";
import { usePopup } from "~/providers/popup";
import { useWorkspace } from "~/providers/workspace";
import { useCardCache } from "~/utils/cardCache";
import { invalidateCard } from "~/utils/cardInvalidation";
import { ChecklistItemAssignee } from "./ChecklistItemAssignee";

export interface ChecklistItem {
  publicId: string;
  title: string;
  completed: boolean;
  dueDate: string | null;
  dueDateHasTime: boolean;
  assignee: ChecklistAssignee | null;
  clientId?: string;
}

interface ChecklistItemRowProps {
  item: ChecklistItem;
  workspaceMembers?: ChecklistAssignee[];
  cardPublicId: string;
  onCreateNewItem?: () => void;
  viewOnly?: boolean;
  dragHandleAttributes?: DraggableAttributes;
  dragHandleListeners?: DraggableSyntheticListeners;
  isDragging?: boolean;
}

export default function ChecklistItemRow({
  item,
  workspaceMembers = [],
  cardPublicId,
  onCreateNewItem,
  viewOnly = false,
  dragHandleAttributes,
  dragHandleListeners,
  isDragging = false,
}: ChecklistItemRowProps) {
  const cardCache = useCardCache();
  const { showPopup } = usePopup();
  const { workspace } = useWorkspace();
  const { dateLocale } = useLocalisation();
  const [dateOpen, setDateOpen] = useState(false);
  const [pendingDate, setPendingDate] = useState<Date | null>(null);
  const [pendingHasTime, setPendingHasTime] = useState(false);
  const dueDate = item.dueDate ? new Date(item.dueDate) : null;

  const updateItem = useUpdateChecklistItem({
    mutation: {
      onMutate: async (vars) => {
        await cardCache.byId.cancel({ cardPublicId });
        const previous = cardCache.byId.getData({ cardPublicId });
        cardCache.byId.setData({ cardPublicId }, (old) => {
          if (!old) return old;
          const updatedChecklists = old.checklists.map((cl) => ({
            ...cl,
            items: cl.items.map((ci) =>
              ci.publicId === item.publicId
                ? {
                    ...ci,
                    ...(vars.data.title !== undefined
                      ? { title: vars.data.title }
                      : {}),
                    ...(vars.data.completed !== undefined
                      ? { completed: vars.data.completed }
                      : {}),
                    ...(vars.data.dueDate !== undefined
                      ? {
                          dueDate: vars.data.dueDate,
                          dueDateHasTime: vars.data.dueDate
                            ? (vars.data.dueDateHasTime ?? ci.dueDateHasTime)
                            : false,
                        }
                      : {}),
                    ...(vars.data.assigneePublicId !== undefined
                      ? {
                          assignee: vars.data.assigneePublicId
                            ? (workspaceMembers.find(
                                (member) =>
                                  member.publicId ===
                                  vars.data.assigneePublicId,
                              ) ?? ci.assignee)
                            : null,
                        }
                      : {}),
                  }
                : ci,
            ),
          }));
          return { ...old, checklists: updatedChecklists };
        });
        return { previous };
      },
      onError: (_err, _vars, ctx) => {
        if (ctx?.previous)
          cardCache.byId.setData({ cardPublicId }, ctx.previous);
        showPopup({
          header: t`Unable to update checklist item`,
          message: t`Please try again later, or contact customer support.`,
          icon: "error",
        });
      },
      onSettled: async () => {
        await invalidateCard(cardCache, cardPublicId);
      },
    },
  });

  const deleteItem = useDeleteChecklistItem({
    mutation: {
      onMutate: async () => {
        await cardCache.byId.cancel({ cardPublicId });
        const previous = cardCache.byId.getData({ cardPublicId });
        cardCache.byId.setData({ cardPublicId }, (old) => {
          if (!old) return old;
          const updatedChecklists = old.checklists.map((cl) => ({
            ...cl,
            items: cl.items.filter((ci) => ci.publicId !== item.publicId),
          }));
          return { ...old, checklists: updatedChecklists };
        });
        return { previous };
      },
      onError: (_err, _vars, ctx) => {
        if (ctx?.previous)
          cardCache.byId.setData({ cardPublicId }, ctx.previous);
        showPopup({
          header: t`Unable to delete checklist item`,
          message: t`Please try again later, or contact customer support.`,
          icon: "error",
        });
      },
      onSettled: async () => {
        await invalidateCard(cardCache, cardPublicId);
      },
    },
  });

  const handleToggleCompleted = () => {
    if (viewOnly) return;
    updateItem.mutate({
      checklistItemPublicId: item.publicId,
      data: { completed: !item.completed },
    });
  };

  const commitTitle = (plain: string) => {
    if (!plain || plain === item.title) return;
    updateItem.mutate({
      checklistItemPublicId: item.publicId,
      data: { title: plain },
    });
  };

  const handleDelete = () => {
    if (viewOnly) return;
    deleteItem.mutate({ checklistItemPublicId: item.publicId });
  };

  const cancelDueDate = () => {
    setDateOpen(false);
  };

  const dueDateHasChanges =
    pendingDate?.getTime() !== dueDate?.getTime() ||
    (!!pendingDate && pendingHasTime !== item.dueDateHasTime);

  const saveDueDate = () => {
    setDateOpen(false);
    if (!dueDateHasChanges) return;

    updateItem.mutate({
      checklistItemPublicId: item.publicId,
      data: {
        dueDate: pendingDate?.toISOString() ?? null,
        dueDateHasTime: pendingDate ? pendingHasTime : false,
      },
    });
  };

  const hasMetadata = dueDate !== null || item.assignee !== null;
  const metadataControls = (!viewOnly || hasMetadata) && (
    <div
      className={twMerge(
        "flex items-center gap-1",
        hasMetadata
          ? "mt-1 flex-wrap"
          : "flex-shrink-0 sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100",
      )}
    >
      {viewOnly ? (
        dueDate && (
          <span className="text-light-700 dark:text-dark-700 inline-flex items-center gap-1 text-xs">
            <HiOutlineCalendarDays size={14} />
            {format(dueDate, item.dueDateHasTime ? "PPp" : "PP", {
              locale: dateLocale,
            })}
          </span>
        )
      ) : (
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setPendingDate(dueDate);
              setPendingHasTime(item.dueDateHasTime);
              setDateOpen(true);
            }}
            aria-label={
              item.dueDate
                ? t`Edit checklist item due date`
                : t`Set checklist item due date`
            }
            className="text-light-700 hover:bg-light-200 dark:text-dark-700 dark:hover:bg-dark-200 inline-flex h-7 items-center gap-1 rounded px-1 text-xs sm:h-5"
          >
            <HiOutlineCalendarDays size={14} />
            {dueDate &&
              format(dueDate, item.dueDateHasTime ? "PPp" : "PP", {
                locale: dateLocale,
              })}
          </button>
          {dateOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={cancelDueDate} />
              <div
                className={twMerge(
                  "border-light-200 bg-light-50 dark:border-dark-200 dark:bg-dark-100 absolute top-full z-20 mt-2 w-[282px] max-w-[calc(100vw-2rem)] rounded-md border shadow-lg",
                  hasMetadata ? "left-0" : "right-0",
                )}
                onClick={(event) => event.stopPropagation()}
                onMouseDown={(event) => event.stopPropagation()}
              >
                <DateSelector
                  selectedDate={pendingDate ?? undefined}
                  clearDateLabel={null}
                  onDateSelect={(date) => setPendingDate(date ?? null)}
                  weekStartsOn={workspace.weekStartDay}
                  showTime
                  timeEnabled={pendingHasTime}
                  onTimeEnabledChange={setPendingHasTime}
                  className="w-full"
                />
                <div className="border-light-200 dark:border-dark-200 flex items-center justify-between gap-2 border-t px-4 py-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setPendingDate(null);
                      setPendingHasTime(false);
                    }}
                    disabled={!pendingDate}
                  >
                    {t`Clear date`}
                  </Button>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={cancelDueDate}
                    >
                      {t`Cancel`}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      onClick={saveDueDate}
                      disabled={!dueDateHasChanges}
                    >
                      {t`Save`}
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}
      <ChecklistItemAssignee
        assignee={item.assignee}
        workspaceMembers={workspaceMembers}
        viewOnly={viewOnly}
        align={hasMetadata ? "left" : "right"}
        onSelect={(assigneePublicId) =>
          updateItem.mutate({
            checklistItemPublicId: item.publicId,
            data: { assigneePublicId },
          })
        }
      />
    </div>
  );

  return (
    <div
      className={twMerge(
        "group relative flex items-start gap-3 rounded-md py-2 pl-4 hover:bg-light-100 dark:hover:bg-dark-100",
        isDragging && "opacity-80",
      )}
    >
      {!viewOnly && (
        <div
          {...dragHandleAttributes}
          {...dragHandleListeners}
          className="absolute top-1/2 left-0 flex h-[20px] w-[20px] -translate-x-full -translate-y-1/2 cursor-grab items-center justify-center pr-1 opacity-0 transition-opacity group-hover:opacity-75 hover:opacity-100 active:cursor-grabbing"
        >
          <RiDraggable className="h-4 w-4 text-light-700 dark:text-dark-700" />
        </div>
      )}

      {viewOnly && <div className="w-[20px] shrink-0" />}

      <label className="relative mt-[3px] inline-flex shrink-0">
        <Checkbox
          aria-label={
            item.completed
              ? t`Mark “${item.title}” incomplete`
              : t`Mark “${item.title}” complete`
          }
          checked={item.completed}
          onChange={(e) => {
            if (viewOnly) {
              e.preventDefault();
              return;
            }
            handleToggleCompleted();
          }}
          className={viewOnly ? "cursor-default" : undefined}
        />
      </label>

      <div className="flex min-w-0 flex-1 items-start gap-1 pr-7">
        <div className="min-w-0 flex-1">
          <PlainTextEditor
            key={item.clientId ?? item.publicId}
            content={item.title}
            readOnly={viewOnly}
            placeholder={t`Add details...`}
            onBlur={commitTitle}
            onEnter={(plain) => {
              commitTitle(plain);
              onCreateNewItem?.();
            }}
            onEscape={() => undefined}
            className={twMerge(
              "m-0 min-h-[20px] w-full p-0 text-sm leading-[20px] text-light-950 dark:text-dark-950",
              viewOnly && "cursor-default",
            )}
          />
          {hasMetadata && metadataControls}
        </div>
        {!hasMetadata && metadataControls}
      </div>

      {!viewOnly && (
        <button
          type="button"
          aria-label={t`Delete checklist item “${item.title}”`}
          onClick={handleDelete}
          className="absolute top-1/2 right-1 hidden -translate-y-1/2 rounded-md p-1 text-light-900 group-hover:block hover:bg-light-200 dark:text-dark-700 dark:hover:bg-dark-200"
        >
          <HiXMark size={16} />
        </button>
      )}
    </div>
  );
}
