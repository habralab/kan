import type { BoardCard } from "../types";
import type { BoardDetail } from "~/utils/boardCache";
import Card from "./Card";

interface CardPreviewProps {
  card: BoardCard;
  cardPrefix: string;
  timeTrackingTotalSeconds?: number;
  isTimerRunning?: boolean;
  customFields: BoardDetail["customFields"];
  onToggleCompletion?: () => void;
  isCompletionPending?: boolean;
}

export default function CardPreview({
  card,
  cardPrefix,
  timeTrackingTotalSeconds,
  isTimerRunning,
  customFields,
  onToggleCompletion,
  isCompletionPending,
}: CardPreviewProps) {
  return (
    <Card
      title={card.title}
      ticketNumber={
        card.cardNumber != null ? `${cardPrefix}-${card.cardNumber}` : null
      }
      labels={card.labels}
      members={card.members}
      summary={card.summary}
      checklists={card.checklists}
      description={card.description ?? null}
      comments={card.comments}
      attachments={card.attachments}
      dueDate={card.dueDate ?? null}
      startDate={card.startDate}
      dueDateHasTime={card.dueDateHasTime}
      completed={card.completed}
      onToggleCompletion={onToggleCompletion}
      isCompletionPending={isCompletionPending}
      timeTrackingTotalSeconds={timeTrackingTotalSeconds}
      isTimerRunning={isTimerRunning}
      customFields={customFields}
      customFieldValues={card.customFieldValues}
      cover={card.cover}
    />
  );
}
