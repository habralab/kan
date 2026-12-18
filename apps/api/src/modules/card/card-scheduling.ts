import { BadRequestException } from "@nestjs/common";

import type { EnqueueJob, JobScheduler } from "@kan/jobs";
import type { CardRecurrenceRule, CardReminderCustom } from "@kan/shared/utils";
import { customReminderForOccurrence } from "@kan/shared/utils";

export interface CardScheduleInput {
  dueDate?: Date | null;
  startDate?: Date | null;
  dueDateHasTime?: boolean;
  dueReminderMinutes?: number | null;
  dueReminderCustom?: CardReminderCustom | null;
  recurrenceRule?: CardRecurrenceRule | null;
  recurrenceTimezone?: string | null;
  completed?: boolean;
}

interface CardScheduleState {
  dueDate: Date | null;
  startDate: Date | null;
  dueDateHasTime: boolean;
  dueReminderMinutes: number | null;
  dueReminderCustom: CardReminderCustom | null;
  dueReminderAt: Date | null;
  recurrenceRule: CardRecurrenceRule | null;
  recurrenceTimezone: string | null;
  recurrenceAnchorDate: Date | null;
  completed: boolean;
}

const emptySchedule: CardScheduleState = {
  dueDate: null,
  startDate: null,
  dueDateHasTime: false,
  dueReminderMinutes: null,
  dueReminderCustom: null,
  dueReminderAt: null,
  recurrenceRule: null,
  recurrenceTimezone: null,
  recurrenceAnchorDate: null,
  completed: false,
};

const sameDayReminder = (
  left: CardReminderCustom,
  right: CardReminderCustom | null,
) =>
  left.daysBefore === right?.daysBefore &&
  left.time === right.time &&
  left.timezone === right.timezone;

export function resolveCardSchedule(
  input: CardScheduleInput,
  previous: CardScheduleState = emptySchedule,
) {
  if (
    input.dueDateHasTime !== undefined &&
    (input.dueDate === undefined ||
      (input.dueDateHasTime && input.dueDate === null))
  )
    throw new BadRequestException(
      "dueDateHasTime requires dueDate (non-null when true)",
    );
  if (
    (input.recurrenceRule && !input.recurrenceTimezone) ||
    (input.recurrenceTimezone && !input.recurrenceRule)
  )
    throw new BadRequestException(
      "Set recurrenceRule and recurrenceTimezone together",
    );
  const dueDate =
    input.dueDate === undefined ? previous.dueDate : input.dueDate;
  const dueDateHasTime =
    input.dueDate === undefined
      ? previous.dueDateHasTime
      : !!input.dueDate && input.dueDateHasTime === true;
  const recurrenceRule =
    input.dueDate === null
      ? null
      : input.recurrenceRule === undefined
        ? previous.recurrenceRule
        : input.recurrenceRule;
  const recurrenceTimezone = recurrenceRule
    ? (input.recurrenceTimezone ?? previous.recurrenceTimezone)
    : null;
  if (recurrenceRule && (!dueDate || !recurrenceTimezone))
    throw new BadRequestException(
      "A recurring card requires a due date and timezone",
    );
  if (input.recurrenceRule && !dueDate)
    throw new BadRequestException("A recurring card requires a due date");

  const recurrenceChanged =
    recurrenceRule !== previous.recurrenceRule ||
    recurrenceTimezone !== previous.recurrenceTimezone;
  const dueDateChanged = dueDate?.getTime() !== previous.dueDate?.getTime();
  const setAnchor =
    recurrenceChanged ||
    (recurrenceRule === "monthly" && dueDateChanged) ||
    !previous.recurrenceAnchorDate;
  const recurrenceAnchorDate = recurrenceRule
    ? setAnchor
      ? dueDate
      : previous.recurrenceAnchorDate
    : null;

  const reminderMinutes = input.dueReminderMinutes;
  const reminderCustom = input.dueReminderCustom;
  if (reminderMinutes != null && reminderCustom != null)
    throw new BadRequestException("Reminder modes are mutually exclusive");
  if (reminderCustom && !dueDate)
    throw new BadRequestException("Custom reminder requires a due date");
  if (reminderMinutes != null && (!dueDate || !dueDateHasTime))
    throw new BadRequestException("A reminder requires a due date with a time");

  let dueReminderAt = previous.dueReminderAt;
  let dueReminderMinutes = previous.dueReminderMinutes;
  let dueReminderCustom = previous.dueReminderCustom;
  const reminderTouched =
    input.dueDate !== undefined ||
    reminderMinutes !== undefined ||
    reminderCustom !== undefined;
  if (reminderTouched) {
    dueReminderCustom =
      !dueDate ||
      reminderMinutes != null ||
      (reminderMinutes === null && reminderCustom === undefined)
        ? null
        : reminderCustom === undefined
          ? previous.dueReminderCustom
          : reminderCustom;
    dueReminderMinutes =
      !dueDate ||
      !dueDateHasTime ||
      dueReminderCustom ||
      (reminderCustom === null && reminderMinutes === undefined)
        ? null
        : reminderMinutes === undefined
          ? previous.dueReminderMinutes
          : reminderMinutes;
    dueReminderAt = null;
    if (dueDate && dueReminderCustom) {
      try {
        dueReminderAt = customReminderForOccurrence(
          dueDate,
          dueDateHasTime,
          dueReminderCustom,
        );
      } catch (error) {
        throw new BadRequestException(
          error instanceof Error ? error.message : "Invalid custom reminder",
        );
      }
      if (
        !dueReminderAt &&
        !sameDayReminder(dueReminderCustom, previous.dueReminderCustom)
      )
        throw new BadRequestException("Reminder must not be after due date");
    } else if (dueDate && dueReminderMinutes != null) {
      dueReminderAt = new Date(dueDate.getTime() - dueReminderMinutes * 60_000);
    }
  }

  return {
    ...(input.dueDate !== undefined && { dueDate, dueDateHasTime }),
    ...(input.startDate !== undefined && { startDate: input.startDate }),
    ...(input.completed !== undefined && { completed: input.completed }),
    ...(recurrenceChanged ||
    recurrenceAnchorDate?.getTime() !== previous.recurrenceAnchorDate?.getTime()
      ? { recurrenceRule, recurrenceTimezone, recurrenceAnchorDate }
      : {}),
    ...(reminderTouched && {
      dueReminderAt,
      dueReminderMinutes,
      dueReminderCustom,
    }),
  };
}

let producerPromise: Promise<JobScheduler> | undefined;

export function getReminderProducer() {
  producerPromise ??= (async () => {
    const { JobScheduler, requirePostgresUrl } = await import("@kan/jobs");
    const producer = new JobScheduler({
      connectionString: requirePostgresUrl(),
      mode: "producer",
    });
    try {
      await producer.start();
      return producer;
    } catch (error) {
      await producer.stop();
      throw error;
    }
  })().catch((error: unknown) => {
    producerPromise = undefined;
    throw error;
  });
  return producerPromise;
}

export const isFutureReminder = (at?: Date | null): at is Date =>
  !!at && at.getTime() > Date.now();

export async function enqueueCardReminder(
  producer: JobScheduler,
  transaction: EnqueueJob["transaction"],
  cardPublicId: string,
  reminderAt?: Date | null,
) {
  if (!isFutureReminder(reminderAt)) return;
  await producer.enqueue({
    name: "card-due-reminder",
    data: { cardPublicId, expectedAt: reminderAt.toISOString() },
    startAfter: reminderAt,
    transaction,
  });
}
