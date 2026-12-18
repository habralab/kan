import { createZodDto } from "nestjs-zod";
import { z } from "zod";

import {
  isValidIanaTimezone,
  isValidWorkDate,
} from "@kan/db/repository/timeTracking.utils";

export const timeTrackingSettingsSchema = z.object({
  boardPublicId: z.string(),
  enabled: z.boolean(),
  roundingIntervalSeconds: z.number().int().positive(),
  minimumDurationSeconds: z.number().int().positive(),
  activeTimerCount: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime().nullable(),
  canUpdate: z.boolean(),
});

export const timeTrackingMemberSchema = z.object({
  publicId: z.string(),
  displayName: z.string(),
  email: z.string().nullable(),
  status: z.enum(["invited", "active", "removed", "paused"]),
});

export const timeTrackingWorklogSchema = z.object({
  publicId: z.string(),
  workDate: z.string(),
  durationSeconds: z.number().int().positive(),
  comment: z.string().nullable(),
  entryMethod: z.enum(["manual", "timer", "import"]),
  timer: z
    .object({
      startedAt: z.iso.datetime(),
      stoppedAt: z.iso.datetime(),
      timezone: z.string(),
      rawElapsedSeconds: z.number().int().nonnegative(),
    })
    .nullable(),
  member: timeTrackingMemberSchema.nullable(),
  card: z
    .object({
      publicId: z.string(),
      title: z.string(),
      cardNumber: z.number().int().nullable(),
      deletedAt: z.iso.datetime().nullable(),
      list: z.object({
        publicId: z.string(),
        name: z.string(),
      }),
    })
    .nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime().nullable(),
  createdByDisplayName: z.string().nullable(),
  updatedByDisplayName: z.string().nullable(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
});

export const timeTrackingReportWorklogSchema = timeTrackingWorklogSchema.extend(
  {
    labels: z.array(
      z.object({
        publicId: z.string(),
        name: z.string(),
      }),
    ),
  },
);

export const timeTrackingReportSummarySchema = z.object({
  totalSeconds: z.number().int().nonnegative(),
  entryCount: z.number().int().nonnegative(),
  memberCount: z.number().int().nonnegative(),
  cardCount: z.number().int().nonnegative(),
  groups: z.array(
    z.object({
      publicId: z.string(),
      label: z.string(),
      durationSeconds: z.number().int().positive(),
      entryCount: z.number().int().positive(),
    }),
  ),
});

export const timeTrackingReportOptionsSchema = z.object({
  members: z.array(timeTrackingMemberSchema),
  cards: z.array(
    z.object({
      publicId: z.string(),
      title: z.string(),
      cardNumber: z.number().int().nullable(),
      listPublicId: z.string(),
    }),
  ),
  lists: z.array(z.object({ publicId: z.string(), name: z.string() })),
  labels: z.array(z.object({ publicId: z.string(), name: z.string() })),
});

export const timeTrackingActiveTimerSchema = z.union([
  z.object({
    publicId: z.string(),
    startedAt: z.iso.datetime(),
    startTimezone: z.string(),
    inaccessible: z.literal(true),
  }),
  z.object({
    publicId: z.string(),
    startedAt: z.iso.datetime(),
    startTimezone: z.string(),
    comment: z.string().nullable(),
    inaccessible: z.literal(false),
    card: z.object({
      publicId: z.string(),
      title: z.string(),
      cardNumber: z.number().int().nullable(),
    }),
    board: z.object({ publicId: z.string(), name: z.string() }),
    workspace: z.object({ publicId: z.string(), name: z.string() }),
  }),
]);

export const timeTrackingCardSummarySchema = z.object({
  totalSeconds: z.number().int().nonnegative(),
  entryCount: z.number().int().nonnegative(),
  memberTotals: z.array(
    z.object({
      member: timeTrackingMemberSchema.nullable(),
      durationSeconds: z.number().int().positive(),
      entryCount: z.number().int().positive(),
    }),
  ),
  canCreate: z.boolean(),
  canStartTimer: z.boolean(),
  canManage: z.boolean(),
});

export const timeTrackingCardTotalsSchema = z.array(
  z.object({
    cardPublicId: z.string(),
    totalSeconds: z.number().int().positive(),
  }),
);

export const timeTrackingMemberOptionsSchema = z.object({
  members: z.array(timeTrackingMemberSchema),
  canManage: z.boolean(),
  defaultMemberPublicId: z.string(),
});

const MAX_DURATION_SECONDS = 2_147_483_647;
const publicIdSchema = z.string().length(12);
export const workDateSchema = z
  .string()
  .refine(isValidWorkDate, "Invalid work date");
const timezoneSchema = z
  .string()
  .max(64)
  .refine(isValidIanaTimezone, "Invalid IANA timezone");
const durationSchema = z.number().int().positive().max(MAX_DURATION_SECONDS);
const commentSchema = z.string().max(10_000).nullable().optional();
const publicIdFilterSchema = z.preprocess(
  (value) => (value === undefined || Array.isArray(value) ? value : [value]),
  z.array(publicIdSchema).max(100).optional(),
);
const cardDateRangeShape = {
  dateFrom: workDateSchema.optional(),
  dateTo: workDateSchema.optional(),
};
const reportFilterShape = {
  ...cardDateRangeShape,
  memberPublicIds: publicIdFilterSchema,
  cardPublicIds: publicIdFilterSchema,
  listPublicIds: publicIdFilterSchema,
  labelPublicIds: publicIdFilterSchema,
};
const hasValidDateRange = (input: { dateFrom?: string; dateTo?: string }) =>
  input.dateFrom === undefined
    ? input.dateTo === undefined
    : input.dateTo !== undefined && input.dateFrom <= input.dateTo;

export class TimeTrackingCardParamsDto extends createZodDto(
  z.object({ cardPublicId: publicIdSchema }),
) {}
export class TimeTrackingBoardParamsDto extends createZodDto(
  z.object({ boardPublicId: publicIdSchema }),
) {}
export class TimeTrackingWorklogParamsDto extends createZodDto(
  z.object({ worklogPublicId: publicIdSchema }),
) {}

export class GetSettingsResponseDto extends createZodDto(
  timeTrackingSettingsSchema,
) {}

export class UpdateSettingsInputDto extends createZodDto(
  z.object({ enabled: z.boolean() }),
) {}

export class UpdateSettingsResponseDto extends createZodDto(
  timeTrackingSettingsSchema,
) {}

export class ListWorklogsInputDto extends createZodDto(
  z
    .object({
      limit: z.coerce.number().int().min(1).max(100).default(25),
      cursor: z.string().optional(),
      workspaceMemberPublicId: publicIdSchema.optional(),
      ...cardDateRangeShape,
    })
    .refine(hasValidDateRange, {
      message: "dateFrom and dateTo must form a valid range",
    }),
) {}

export class ListWorklogsResponseDto extends createZodDto(
  z.object({
    items: z.array(timeTrackingWorklogSchema),
    nextCursor: z.string().nullable(),
  }),
) {}

export class GetCardSummaryInputDto extends createZodDto(
  z
    .object({
      ...cardDateRangeShape,
    })
    .refine(hasValidDateRange, {
      message: "dateFrom and dateTo must form a valid range",
    }),
) {}

export class GetCardSummaryResponseDto extends createZodDto(
  timeTrackingCardSummarySchema,
) {}

export class GetBoardCardTotalsResponseDto extends createZodDto(
  timeTrackingCardTotalsSchema,
) {}

export class GetMemberOptionsResponseDto extends createZodDto(
  timeTrackingMemberOptionsSchema,
) {}

export class GetReportOptionsResponseDto extends createZodDto(
  timeTrackingReportOptionsSchema,
) {}

export class GetReportSummaryInputDto extends createZodDto(
  z
    .object({
      ...reportFilterShape,
      groupBy: z.enum(["member", "card", "list"]).optional(),
    })
    .refine(hasValidDateRange, {
      message: "dateFrom and dateTo must form a valid range",
    }),
) {}

export class GetReportSummaryResponseDto extends createZodDto(
  timeTrackingReportSummarySchema,
) {}

export class ListReportWorklogsInputDto extends createZodDto(
  z
    .object({
      ...reportFilterShape,
      limit: z.coerce.number().int().min(1).max(100).default(50),
      cursor: z.string().optional(),
    })
    .refine(hasValidDateRange, {
      message: "dateFrom and dateTo must form a valid range",
    }),
) {}

export class ListReportWorklogsResponseDto extends createZodDto(
  z.object({
    items: z.array(timeTrackingReportWorklogSchema),
    nextCursor: z.string().nullable(),
  }),
) {}

export class CreateWorklogInputDto extends createZodDto(
  z.object({
    workspaceMemberPublicId: publicIdSchema.optional(),
    workDate: workDateSchema,
    durationSeconds: durationSchema,
    comment: commentSchema,
  }),
) {}

export class CreateWorklogResponseDto extends createZodDto(
  timeTrackingWorklogSchema,
) {}

export class UpdateWorklogInputDto extends createZodDto(
  z
    .object({
      workspaceMemberPublicId: publicIdSchema.optional(),
      workDate: workDateSchema.optional(),
      durationSeconds: durationSchema.optional(),
      comment: commentSchema,
    })
    .refine(
      (input) =>
        input.workspaceMemberPublicId !== undefined ||
        input.workDate !== undefined ||
        input.durationSeconds !== undefined ||
        input.comment !== undefined,
      "At least one change is required",
    ),
) {}

export class UpdateWorklogResponseDto extends createZodDto(
  timeTrackingWorklogSchema,
) {}

export class DeleteWorklogResponseDto extends createZodDto(
  z.object({ publicId: z.string(), deleted: z.boolean() }),
) {}

export const GetActiveTimerResponseDto = createZodDto(
  timeTrackingActiveTimerSchema.nullable(),
);

export class StartTimerInputDto extends createZodDto(
  z.object({
    timezone: timezoneSchema,
    comment: commentSchema,
  }),
) {}

export class StartTimerResponseDto extends createZodDto(
  z.object({
    timer: timeTrackingActiveTimerSchema,
    autoStoppedWorklog: timeTrackingWorklogSchema.nullable(),
    unchanged: z.boolean(),
  }),
) {}

export class StopTimerResponseDto extends createZodDto(
  z.object({
    stopped: z.boolean(),
    worklog: timeTrackingWorklogSchema.nullable(),
  }),
) {}

export class DiscardTimerResponseDto extends createZodDto(
  z.object({ discarded: z.boolean() }),
) {}
