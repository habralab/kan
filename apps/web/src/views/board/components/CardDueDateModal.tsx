import { t } from "@lingui/core/macro";

import { useGetCard } from "@kan/api-client/hooks";

import { useModal } from "~/providers/modal";
import { DueDateSelector } from "~/views/card/components/DueDateSelector";

export function CardDueDateModal({ cardPublicId }: { cardPublicId: string }) {
  const { closeModal } = useModal();
  const { data: card, isLoading } = useGetCard(cardPublicId, {
    query: {
      enabled: cardPublicId.length >= 12,
      select: (response) => response.data,
    },
  });

  if (!cardPublicId) return null;

  return (
    <div className="p-4">
      <h2 className="mb-4 text-lg font-semibold text-light-1000 dark:text-dark-1000">
        {t`Set dates`}
      </h2>
      {isLoading ? (
        <div className="h-10 w-full animate-pulse rounded bg-light-200 dark:bg-dark-300" />
      ) : card ? (
        <DueDateSelector
          cardPublicId={cardPublicId}
          startDate={card.startDate}
          dueDate={card.dueDate}
          dueDateHasTime={card.dueDateHasTime}
          completed={card.completed}
          recurrenceRule={card.recurrenceRule}
          recurrenceTimezone={card.recurrenceTimezone}
          dueReminderMinutes={card.dueReminderMinutes}
          dueReminderCustom={card.dueReminderCustom}
        />
      ) : (
        <p className="text-sm text-light-900 dark:text-dark-900">
          {t`Please try again later, or contact customer support.`}
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <button
          type="button"
          onClick={closeModal}
          className="rounded-md border border-light-300 bg-light-50 px-3 py-1.5 text-sm font-medium text-light-1000 hover:bg-light-200 dark:border-dark-400 dark:bg-dark-200 dark:text-dark-1000 dark:hover:bg-dark-300"
        >
          {t`Done`}
        </button>
      </div>
    </div>
  );
}
