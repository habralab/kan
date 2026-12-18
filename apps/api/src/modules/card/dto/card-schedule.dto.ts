import { z } from "zod";

import { cardRecurrenceRules, isValidViewerTimeZone } from "@kan/shared/utils";

const recurrenceRule = z.enum(cardRecurrenceRules);
const timezone = z
  .string()
  .max(255)
  .refine(isValidViewerTimeZone, "Invalid IANA timezone");
const reminderCustom = z.object({
  daysBefore: z.number().int().min(0).max(365),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timezone,
});
const reminderMinutes = z.number().int().min(0).max(10080);

export const cardSchedulingInput = {
  startDate: z.iso
    .datetime()
    .transform((value) => new Date(value))
    .nullable()
    .optional()
    .describe("Start date in ISO 8601, or null to clear it."),
  dueDateHasTime: z
    .boolean()
    .optional()
    .describe(
      "Include the deadline time. Supply dueDate when changing this setting.",
    ),
  recurrenceRule: recurrenceRule
    .nullable()
    .optional()
    .describe("How to advance a completed card. Use null to stop repeating."),
  recurrenceTimezone: timezone
    .nullable()
    .optional()
    .describe(
      "IANA timezone for the recurrence rule, for example Europe/Lisbon.",
    ),
  dueReminderMinutes: reminderMinutes
    .nullable()
    .optional()
    .describe(
      "Minutes before a timed deadline. Use null to clear the reminder.",
    ),
  dueReminderCustom: reminderCustom
    .nullable()
    .optional()
    .describe(
      "Send at a local time a specified number of days before the deadline. Use null to clear.",
    ),
};

export const cardScheduleFields = {
  startDate: z.iso.datetime().nullable(),
  dueDateHasTime: z.boolean(),
  completed: z.boolean(),
};

export const cardSchedulingDetailFields = {
  ...cardScheduleFields,
  recurrenceRule: recurrenceRule.nullable(),
  recurrenceTimezone: timezone.nullable(),
  dueReminderMinutes: reminderMinutes.nullable(),
  dueReminderCustom: reminderCustom.nullable(),
  dueReminderAt: z.iso.datetime().nullable(),
};
