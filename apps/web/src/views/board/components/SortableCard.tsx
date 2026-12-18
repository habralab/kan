import Link from "next/link";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { t } from "@lingui/core/macro";

import type { CardDragData } from "../dnd/types";
import type { BoardCard } from "../types";
import type { BoardDetail } from "~/utils/boardCache";
import CardPreview from "./CardPreview";

interface SortableCardProps {
  card: BoardCard;
  listPublicId: string;
  cardPrefix: string;
  cardHref: string;
  canEditCard: boolean;
  timeTrackingTotalSeconds?: number;
  isTimerRunning: boolean;
  customFields: BoardDetail["customFields"];
  isCompletionPending: boolean;
  onToggleCompletion: (cardPublicId: string, completed: boolean) => void;
}

export default function SortableCard({
  card,
  listPublicId,
  cardPrefix,
  cardHref,
  canEditCard,
  timeTrackingTotalSeconds,
  isTimerRunning,
  customFields,
  isCompletionPending,
  onToggleCompletion,
}: SortableCardProps) {
  const isPlaceholder = card.publicId.startsWith("PLACEHOLDER");

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: card.publicId,
    data: { type: "CARD", listPublicId } satisfies CardDragData,
    disabled: !canEditCard || isPlaceholder,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0 : 1,
  };

  return (
    <div
      data-board-draggable
      className={`group relative mb-2 flex flex-col ${isPlaceholder ? "pointer-events-none" : ""}`}
      ref={setNodeRef}
      style={style}
    >
      <CardPreview
        card={card}
        cardPrefix={cardPrefix}
        timeTrackingTotalSeconds={timeTrackingTotalSeconds}
        isTimerRunning={isTimerRunning}
        customFields={customFields}
        isCompletionPending={isCompletionPending}
        onToggleCompletion={
          canEditCard && !isPlaceholder
            ? () => onToggleCompletion(card.publicId, card.completed)
            : undefined
        }
      />
      <Link
        data-card-id={card.publicId}
        href={cardHref}
        aria-label={t`Open card ${card.title}`}
        className={`absolute inset-0 z-10 rounded-lg focus-visible:ring-2 focus-visible:ring-light-700 focus-visible:outline-none dark:focus-visible:ring-dark-700 ${isDragging ? "cursor-grabbing" : "cursor-pointer"}`}
        {...(canEditCard && !isPlaceholder ? attributes : {})}
        {...(canEditCard && !isPlaceholder ? listeners : {})}
        role="link"
      />
    </div>
  );
}
