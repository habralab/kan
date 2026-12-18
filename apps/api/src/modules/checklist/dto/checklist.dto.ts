import { createZodDto } from "nestjs-zod";
import { z } from "zod";

import { memberStatuses } from "@kan/db/schema";
import { stripHtml } from "@kan/shared/utils";

export const ChecklistResponseSchema = z.object({
  publicId: z.string(),
  name: z.string(),
});

export const CreateChecklistSchema = z.object({
  name: z.string().min(1).max(255).describe("Checklist name."),
});

export class CreateChecklistDto extends createZodDto(CreateChecklistSchema) {}

export const UpdateChecklistSchema = z.object({
  name: z.string().min(1).max(255).describe("New checklist name."),
});

export class UpdateChecklistDto extends createZodDto(UpdateChecklistSchema) {}

export const DeleteChecklistResponseSchema = z.object({
  success: z.boolean(),
});

export class DeleteChecklistResponseDto extends createZodDto(
  DeleteChecklistResponseSchema,
) {}

const checklistItemAssigneeSchema = z.object({
  publicId: z.string(),
  email: z.string().optional(),
  status: z.enum(memberStatuses),
  user: z.object({ name: z.string().nullable() }).nullable(),
});

export const ChecklistItemResponseSchema = z.object({
  publicId: z.string(),
  title: z.string(),
  completed: z.boolean(),
  dueDate: z.iso.datetime().nullable(),
  dueDateHasTime: z.boolean(),
  assignee: checklistItemAssigneeSchema.nullable(),
});

export const serializeChecklistItem = (
  item: Omit<
    z.infer<typeof ChecklistItemResponseSchema>,
    "dueDate" | "assignee"
  > & {
    dueDate: Date | null;
    assignee?: z.infer<typeof checklistItemAssigneeSchema> | null;
  },
  showEmails: boolean,
): z.infer<typeof ChecklistItemResponseSchema> => {
  const { publicId, title, completed, dueDate, dueDateHasTime, assignee } =
    item;
  return {
    publicId,
    title,
    completed,
    dueDate: dueDate?.toISOString() ?? null,
    dueDateHasTime,
    assignee: assignee
      ? {
          publicId: assignee.publicId,
          ...(showEmails ? { email: assignee.email } : {}),
          status: assignee.status,
          user: assignee.user,
        }
      : null,
  };
};

export class ChecklistItemResponseDto extends createZodDto(
  ChecklistItemResponseSchema,
) {}

export const ChecklistDetailResponseSchema = ChecklistResponseSchema.extend({
  cardPublicId: z.string(),
  items: z.array(
    ChecklistItemResponseSchema.extend({
      index: z.number().describe("Zero-based position in the checklist."),
    }),
  ),
});

export class ChecklistDetailResponseDto extends createZodDto(
  ChecklistDetailResponseSchema,
) {}

export const CreateChecklistItemSchema = z.object({
  title: z
    .string()
    .min(1)
    .max(500)
    .transform(stripHtml)
    .describe("Checklist item text."),
});

export class CreateChecklistItemDto extends createZodDto(
  CreateChecklistItemSchema,
) {}

export const UpdateChecklistItemSchema = z.object({
  title: z
    .string()
    .min(1)
    .max(500)
    .transform(stripHtml)
    .optional()
    .describe("New checklist item text."),
  completed: z.boolean().optional().describe("Whether the item is done."),
  dueDate: z.iso
    .datetime()
    .transform((value) => new Date(value))
    .nullable()
    .optional()
    .describe("The item's due date in ISO 8601, or null to clear it."),
  dueDateHasTime: z
    .boolean()
    .optional()
    .describe("Whether the due date specifies a time. Requires dueDate."),
  assigneePublicId: z
    .string()
    .length(12)
    .nullable()
    .optional()
    .describe("Public ID of a workspace member, or null to unassign."),
  index: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Zero-based position within the checklist."),
  afterItemPublicId: z
    .string()
    .min(12)
    .optional()
    .describe("Put the item straight after this item. Use instead of index."),
  beforeItemPublicId: z
    .string()
    .min(12)
    .optional()
    .describe("Put the item straight before this item. Use instead of index."),
});

export class UpdateChecklistItemDto extends createZodDto(
  UpdateChecklistItemSchema,
) {}
