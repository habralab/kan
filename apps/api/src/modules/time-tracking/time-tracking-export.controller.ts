import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import {
  BadRequestException,
  ForbiddenException,
  Get,
  NotFoundException,
  Query,
  Res,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";

import * as timeTrackingRepo from "@kan/db/repository/timeTracking.repo";
import { isValidWorkDate } from "@kan/db/repository/timeTracking.utils";
import {
  assertPermission,
  hasBoardAccess,
} from "@kan/server/utils/permissions";

import type { User } from "../../common/interfaces/user.interface.js";
import { AuthenticatedController } from "../../common/decorators/authenticated-controller.decorator.js";
import { CurrentUser } from "../../common/decorators/current-user.decorator.js";
import { db } from "../../common/session.util.js";
import {
  encodeCsvRow,
  encodeTimeTrackingEntriesCsvRow,
  encodeTimeTrackingSummaryCsvRow,
  getTimeTrackingCsvMemberDisplayName,
  getTimeTrackingCsvMemberEmail,
  getTimeTrackingExportFilename,
  getTimeTrackingSourceTimestamp,
  TIME_TRACKING_DETAILED_CSV_HEADERS,
  TIME_TRACKING_ENTRIES_CSV_HEADERS,
  TIME_TRACKING_SUMMARY_CSV_HEADERS,
} from "./time-tracking-csv.js";

const EXPORT_PAGE_SIZE = 500;

const getQueryString = (value: unknown) =>
  typeof value === "string" ? value : undefined;

const getQueryStrings = (value: unknown) => {
  if (value === undefined) return undefined;
  if (typeof value === "string") return [value];
  if (Array.isArray(value) && value.every((item) => typeof item === "string"))
    return value as string[];
  throw new BadRequestException("Invalid filter identifier");
};

const deduplicate = (values: string[] | undefined) =>
  values?.length ? [...new Set(values)] : undefined;

const isExportGroupBy = (
  value: string | undefined,
): value is timeTrackingRepo.TimeTrackingExportGroupBy =>
  value === "member" ||
  value === "card" ||
  value === "list" ||
  value === "date";

type WorklogGroup = Awaited<
  ReturnType<typeof timeTrackingRepo.getBoardWorklogGroups>
>[number];

const getGroupLabel = (group: WorklogGroup) => {
  if (!group.member) return group.label;
  return getTimeTrackingCsvMemberDisplayName(group.member);
};

const getWorklogMember = (
  member: Awaited<
    ReturnType<typeof timeTrackingRepo.listBoardWorklogs>
  >["items"][number]["workspaceMember"],
) =>
  member
    ? {
        publicId: member.publicId,
        email: member.email,
        displayName: member.user?.name ?? null,
        userEmail: member.user?.email ?? null,
        showEmailsToMembers: member.workspace.showEmailsToMembers,
      }
    : null;

const getLabels = (
  row: Awaited<
    ReturnType<typeof timeTrackingRepo.listBoardWorklogs>
  >["items"][number],
) =>
  (row.card?.labels ?? [])
    .filter(({ label }) => label.deletedAt === null)
    .map(({ label }) => label);

@ApiExcludeController()
@AuthenticatedController("Time Tracking", "time-tracking")
export class TimeTrackingExportController {
  @Get("export")
  async export(
    @CurrentUser() user: User,
    @Query() query: Request["query"],
    @Res() res: Response,
  ) {
    const boardPublicId = getQueryString(query.boardPublicId);
    const dateFrom = getQueryString(query.dateFrom);
    const dateTo = getQueryString(query.dateTo);
    const profile = getQueryString(query.profile);
    const groupBy = getQueryString(query.groupBy);
    if (
      !boardPublicId ||
      boardPublicId.length !== 12 ||
      (dateFrom === undefined) !== (dateTo === undefined) ||
      (dateFrom !== undefined && !isValidWorkDate(dateFrom)) ||
      (dateTo !== undefined && !isValidWorkDate(dateTo)) ||
      (dateFrom !== undefined && dateTo !== undefined && dateFrom > dateTo) ||
      (profile !== "summary" && profile !== "entries" && profile !== "detailed")
    )
      throw new BadRequestException("Invalid export parameters");
    if (
      (profile === "summary" && !isExportGroupBy(groupBy)) ||
      (profile !== "summary" && groupBy !== undefined)
    )
      throw new BadRequestException("Invalid export grouping");

    const rawPublicIdFilters = {
      memberPublicIds: getQueryStrings(query.memberPublicIds),
      cardPublicIds: getQueryStrings(query.cardPublicIds),
      listPublicIds: getQueryStrings(query.listPublicIds),
      labelPublicIds: getQueryStrings(query.labelPublicIds),
    };
    if (
      Object.values(rawPublicIdFilters).some(
        (publicIds) =>
          publicIds !== undefined &&
          (publicIds.length > 100 ||
            publicIds.some((publicId) => publicId.length !== 12)),
      )
    )
      throw new BadRequestException("Invalid filter identifier");

    const publicIdFilters = {
      memberPublicIds: deduplicate(rawPublicIdFilters.memberPublicIds),
      cardPublicIds: deduplicate(rawPublicIdFilters.cardPublicIds),
      listPublicIds: deduplicate(rawPublicIdFilters.listPublicIds),
      labelPublicIds: deduplicate(rawPublicIdFilters.labelPublicIds),
    };

    const settings = await timeTrackingRepo.getBoardSettings(db, boardPublicId);
    if (!settings) throw new NotFoundException("Board not found");
    const board = settings;
    const member = await timeTrackingRepo.getActiveWorkspaceMemberForUser(
      db,
      board.workspaceId,
      user.id,
    );
    if (!member) throw new ForbiddenException("Permission denied");
    try {
      await assertPermission(db, user.id, board.workspaceId, "board:view");
      await assertPermission(db, user.id, board.workspaceId, "worklog:view");
    } catch {
      throw new ForbiddenException("Permission denied");
    }
    if (
      !(await hasBoardAccess(db, user.id, {
        id: board.boardId,
        workspaceId: board.workspaceId,
        type: board.type,
      }))
    )
      throw new NotFoundException("Board not found");

    const filters = {
      ...(dateFrom && dateTo ? { dateFrom, dateTo } : {}),
      ...publicIdFilters,
    };
    const summaryGroups =
      profile === "summary" && isExportGroupBy(groupBy)
        ? await timeTrackingRepo.getBoardWorklogGroups(
            db,
            board.boardId,
            filters,
            groupBy,
          )
        : null;
    const profileName =
      profile === "summary" ? `${profile}-${groupBy}` : profile;
    const filename = getTimeTrackingExportFilename({
      boardName: board.boardName,
      boardPublicId: board.boardPublicId,
      dateFrom,
      dateTo,
      profileName,
    });
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    await pipeline(Readable.from(chunks()), res).catch((error: unknown) => {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "ERR_STREAM_PREMATURE_CLOSE"
      ))
        throw error;
    });

    async function* chunks() {
      yield "\uFEFF";

      if (profile === "summary") {
        if (!isExportGroupBy(groupBy) || !summaryGroups)
          throw new Error("Validated export grouping is missing");
        yield encodeCsvRow(TIME_TRACKING_SUMMARY_CSV_HEADERS);
        for (const group of summaryGroups) {
          yield encodeTimeTrackingSummaryCsvRow({
            groupBy,
            groupLabel: getGroupLabel(group),
            durationSeconds: group.durationSeconds,
            entryCount: group.entryCount,
            boardName: board.boardName,
            boardPublicId: board.boardPublicId,
          });
        }

        return;
      }

      yield encodeCsvRow(
        profile === "entries"
          ? TIME_TRACKING_ENTRIES_CSV_HEADERS
          : TIME_TRACKING_DETAILED_CSV_HEADERS,
      );

      let cursor: timeTrackingRepo.WorklogCursor | undefined;
      do {
        const page = await timeTrackingRepo.listBoardWorklogs(db, {
          boardId: board.boardId,
          filters,
          limit: EXPORT_PAGE_SIZE,
          cursor,
        });
        const sources =
          profile === "detailed"
            ? await timeTrackingRepo.listWorklogSourcesByWorklogIds(
                db,
                page.items.map((row) => row.id),
              )
            : [];
        const sourcesByWorklogId = new Map(
          sources.map((source) => [source.worklogId, source]),
        );
        for (const row of page.items) {
          const labels = getLabels(row);
          const member = getWorklogMember(row.workspaceMember);
          const memberName = member
            ? getTimeTrackingCsvMemberDisplayName(member)
            : "Unavailable member";
          const memberEmail = member
            ? getTimeTrackingCsvMemberEmail(member)
            : null;
          if (profile === "entries") {
            yield encodeTimeTrackingEntriesCsvRow({
              workDate: row.workDate,
              durationSeconds: row.durationSeconds,
              memberName,
              memberEmail,
              boardName: board.boardName,
              boardPublicId: board.boardPublicId,
              cardName: row.card?.title ?? "Unavailable card",
              cardNumber: row.card?.cardNumber ?? null,
              listName: row.card?.list.name ?? null,
              labels: labels.map((label) => label.name).join("; "),
              comment: row.comment,
            });
            continue;
          }
          const source = sourcesByWorklogId.get(row.id);
          yield encodeCsvRow([
            row.publicId,
            row.workDate,
            row.durationSeconds,
            row.workspaceMember?.publicId,
            memberName,
            memberEmail,
            board.boardPublicId,
            board.boardName,
            row.card?.publicId,
            row.card?.title ?? "Unavailable card",
            row.card?.cardNumber,
            row.card?.list.publicId,
            row.card?.list.name,
            labels.map((label) => label.publicId).join(";"),
            labels.map((label) => label.name).join("; "),
            row.entryMethod,
            row.timerStartedAt,
            row.timerStoppedAt,
            row.timerTimezone,
            row.rawElapsedSeconds,
            row.comment,
            row.createdAt,
            row.createdByUser?.name,
            row.updatedAt,
            row.updatedByUser?.name,
            source?.provider,
            source?.externalId,
            getTimeTrackingSourceTimestamp(
              source?.sourceCreatedAt,
              source?.sourceCreatedAtRaw,
            ),
            source?.sourceTimestampTimezone,
            source?.sourceCreatedByDisplayName,
            source?.sourceCreatedByExternalMemberId,
            getTimeTrackingSourceTimestamp(
              source?.sourceUpdatedAt,
              source?.sourceUpdatedAtRaw,
            ),
            source?.sourceUpdatedByDisplayName,
            source?.sourceUpdatedByExternalMemberId,
          ]);
        }
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
    }
  }
}
