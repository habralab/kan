import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  PreconditionFailedException,
} from "@nestjs/common";
import { z } from "zod";

import * as timeTrackingRepo from "@kan/db/repository/timeTracking.repo";
import {
  assertBoardAccess,
  assertCanEdit,
  assertPermission,
  hasBoardAccess,
  hasPermission,
} from "@kan/server/utils/permissions";

import type {
  CreateWorklogInputDto,
  GetCardSummaryInputDto,
  GetReportSummaryInputDto,
  ListReportWorklogsInputDto,
  ListWorklogsInputDto,
  StartTimerInputDto,
  UpdateSettingsInputDto,
  UpdateWorklogInputDto,
} from "./dto/time-tracking.dto.js";
import { db } from "../../common/session.util.js";
import { workDateSchema } from "./dto/time-tracking.dto.js";

const getCardDateRange = (input: { dateFrom?: string; dateTo?: string }) =>
  input.dateFrom && input.dateTo
    ? { dateFrom: input.dateFrom, dateTo: input.dateTo }
    : undefined;

const normalizePublicIds = (publicIds: string[] | undefined) => {
  if (!publicIds?.length) return undefined;
  return [...new Set(publicIds)];
};

const normalizeReportFilters = (filters: {
  dateFrom?: string;
  dateTo?: string;
  memberPublicIds?: string[];
  cardPublicIds?: string[];
  listPublicIds?: string[];
  labelPublicIds?: string[];
}) => ({
  ...(filters.dateFrom && filters.dateTo
    ? { dateFrom: filters.dateFrom, dateTo: filters.dateTo }
    : {}),
  memberPublicIds: normalizePublicIds(filters.memberPublicIds),
  cardPublicIds: normalizePublicIds(filters.cardPublicIds),
  listPublicIds: normalizePublicIds(filters.listPublicIds),
  labelPublicIds: normalizePublicIds(filters.labelPublicIds),
});

const normalizeComment = (comment: string | null | undefined) => {
  if (comment === undefined) return undefined;
  const normalized = comment?.trim() ?? "";
  return normalized || null;
};

const encodeCursor = (cursor: { workDate: string; id: number }) =>
  Buffer.from(JSON.stringify(cursor)).toString("base64url");

const decodeCursor = (cursor: string) => {
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    );
    return z
      .object({ workDate: workDateSchema, id: z.number().int().positive() })
      .parse(parsed);
  } catch {
    throw new BadRequestException("Invalid cursor");
  }
};

const handleRepositoryError = (error: unknown): never => {
  if (!(error instanceof timeTrackingRepo.TimeTrackingRepositoryError))
    throw error;

  if (
    error.code === "BOARD_NOT_FOUND" ||
    error.code === "CARD_NOT_FOUND" ||
    error.code === "WORKLOG_NOT_FOUND"
  )
    throw new NotFoundException(error.code);

  if (error.code === "MEMBER_NOT_FOUND")
    throw new ForbiddenException(error.code);

  if (error.code === "TIMER_CONFLICT") throw new ConflictException(error.code);

  throw new PreconditionFailedException(error.code);
};

const runRepositoryMutation = async <T>(mutation: () => Promise<T>) => {
  try {
    return await mutation();
  } catch (error) {
    return handleRepositoryError(error);
  }
};

type ListedWorklog = Awaited<
  ReturnType<typeof timeTrackingRepo.listWorklogsByCard>
>["items"][number];
type ReportWorklog = Awaited<
  ReturnType<typeof timeTrackingRepo.listBoardWorklogs>
>["items"][number];
type Worklog = NonNullable<
  Awaited<ReturnType<typeof timeTrackingRepo.getWorklogByPublicId>>
>;

const getMemberDisplayName = (
  displayName: string | null | undefined,
  email: string,
  publicId: string,
  showEmail: boolean,
) => {
  const normalizedDisplayName = displayName?.trim();
  if (normalizedDisplayName) return normalizedDisplayName;
  return showEmail ? email : `anonymous_${publicId}`;
};

const formatWorklog = (
  worklog: ListedWorklog | ReportWorklog | Worklog,
  capabilities: { canManage: boolean; canEdit: boolean; canDelete: boolean },
  userId: string,
) => {
  const own = worklog.workspaceMember?.userId === userId;
  const showEmail =
    worklog.workspaceMember?.workspace.showEmailsToMembers === true;
  const email =
    showEmail && worklog.workspaceMember
      ? (worklog.workspaceMember.user?.email ?? worklog.workspaceMember.email)
      : null;

  return {
    publicId: worklog.publicId,
    workDate: worklog.workDate,
    durationSeconds: worklog.durationSeconds,
    comment: worklog.comment,
    entryMethod: worklog.entryMethod,
    timer:
      worklog.entryMethod === "timer" &&
      worklog.timerStartedAt &&
      worklog.timerStoppedAt &&
      worklog.timerTimezone &&
      worklog.rawElapsedSeconds !== null
        ? {
            startedAt: worklog.timerStartedAt,
            stoppedAt: worklog.timerStoppedAt,
            timezone: worklog.timerTimezone,
            rawElapsedSeconds: worklog.rawElapsedSeconds,
          }
        : null,
    member: worklog.workspaceMember
      ? {
          publicId: worklog.workspaceMember.publicId,
          displayName: getMemberDisplayName(
            worklog.workspaceMember.user?.name,
            worklog.workspaceMember.email,
            worklog.workspaceMember.publicId,
            showEmail,
          ),
          email,
          status: worklog.workspaceMember.deletedAt
            ? ("removed" as const)
            : worklog.workspaceMember.status,
        }
      : null,
    card: worklog.card
      ? {
          publicId: worklog.card.publicId,
          title: worklog.card.title,
          cardNumber: worklog.card.cardNumber,
          deletedAt: worklog.card.deletedAt,
          list: {
            publicId: worklog.card.list.publicId,
            name: worklog.card.list.name,
          },
        }
      : null,
    createdAt: worklog.createdAt,
    updatedAt: worklog.updatedAt,
    createdByDisplayName: worklog.createdByUser?.name ?? null,
    updatedByDisplayName: worklog.updatedByUser?.name ?? null,
    canEdit:
      worklog.workspaceMember !== null &&
      worklog.card !== null &&
      (capabilities.canManage || (own && capabilities.canEdit)),
    canDelete: capabilities.canManage || (own && capabilities.canDelete),
  };
};

const formatReportWorklog = (
  worklog: ReportWorklog,
  capabilities: { canManage: boolean; canEdit: boolean; canDelete: boolean },
  userId: string,
) => ({
  ...formatWorklog(worklog, capabilities, userId),
  labels: (worklog.card?.labels ?? [])
    .filter(({ label }) => label.deletedAt === null)
    .map(({ label }) => ({ publicId: label.publicId, name: label.name })),
});

const formatMember = (member: {
  publicId: string;
  email: string;
  status: "invited" | "active" | "removed" | "paused";
  deletedAt?: Date | null;
  displayName: string | null;
  userEmail: string | null;
  showEmailsToMembers: boolean;
}) => ({
  publicId: member.publicId,
  displayName: getMemberDisplayName(
    member.displayName,
    member.email,
    member.publicId,
    member.showEmailsToMembers,
  ),
  email: member.showEmailsToMembers ? (member.userEmail ?? member.email) : null,
  status: member.deletedAt ? "removed" : member.status,
});

const getCapabilities = async (
  db: Parameters<typeof hasPermission>[0],
  userId: string,
  workspaceId: number,
) => {
  const [canManage, canEdit, canDelete] = await Promise.all([
    hasPermission(db, userId, workspaceId, "worklog:manage"),
    hasPermission(db, userId, workspaceId, "worklog:edit"),
    hasPermission(db, userId, workspaceId, "worklog:delete"),
  ]);
  return { canManage, canEdit, canDelete };
};

const requireActiveWorkspaceMember = async (
  db: Parameters<typeof hasPermission>[0],
  workspaceId: number,
  userId: string,
) => {
  const member = await timeTrackingRepo.getActiveWorkspaceMemberForUser(
    db,
    workspaceId,
    userId,
  );
  if (!member) throw new ForbiddenException("MEMBER_NOT_FOUND");
  return member;
};

const assertTrackingBoardAccess = (
  db: Parameters<typeof assertBoardAccess>[0],
  userId: string,
  board: { boardId: number; workspaceId: number; type: string },
) =>
  assertBoardAccess(db, userId, {
    id: board.boardId,
    workspaceId: board.workspaceId,
    type: board.type,
  });

const assertTrackingCardAccess = (
  db: Parameters<typeof assertBoardAccess>[0],
  userId: string,
  card: { boardId: number; workspaceId: number; boardType: string },
) =>
  assertTrackingBoardAccess(db, userId, {
    boardId: card.boardId,
    workspaceId: card.workspaceId,
    type: card.boardType,
  });

const getReportBoardContext = async (
  db: Parameters<typeof hasPermission>[0],
  userId: string,
  boardPublicId: string,
) => {
  const board = await timeTrackingRepo.getBoardSettings(db, boardPublicId);
  if (!board) throw new NotFoundException("BOARD_NOT_FOUND");
  await requireActiveWorkspaceMember(db, board.workspaceId, userId);
  await assertPermission(db, userId, board.workspaceId, "board:view");
  await assertTrackingBoardAccess(db, userId, board);
  await assertPermission(db, userId, board.workspaceId, "worklog:view");
  return board;
};

const canAccessTimerMetadata = async (
  db: Parameters<typeof hasPermission>[0],
  userId: string,
  timer: NonNullable<
    Awaited<ReturnType<typeof timeTrackingRepo.getActiveTimer>>
  >,
) =>
  timer.memberUserId === userId &&
  timer.memberStatus === "active" &&
  timer.memberDeletedAt === null &&
  timer.workspaceDeletedAt === null &&
  timer.boardDeletedAt === null &&
  timer.listDeletedAt === null &&
  timer.cardDeletedAt === null &&
  (await hasPermission(db, userId, timer.workspaceId, "board:view")) &&
  (await hasBoardAccess(db, userId, {
    id: timer.boardId,
    workspaceId: timer.workspaceId,
    type: timer.boardType,
  }));

const getVisibleTimer = async (
  db: Parameters<typeof hasPermission>[0],
  userId: string,
) => {
  const timer = await timeTrackingRepo.getActiveTimer(db, userId);
  if (!timer) return null;

  const hasAccess = await canAccessTimerMetadata(db, userId, timer);

  if (!hasAccess)
    return {
      publicId: timer.publicId,
      startedAt: timer.startedAt,
      startTimezone: timer.startTimezone,
      inaccessible: true as const,
    };

  return {
    publicId: timer.publicId,
    startedAt: timer.startedAt,
    startTimezone: timer.startTimezone,
    comment: timer.comment,
    inaccessible: false as const,
    card: {
      publicId: timer.cardPublicId,
      title: timer.cardTitle,
      cardNumber: timer.cardNumber,
    },
    board: { publicId: timer.boardPublicId, name: timer.boardName },
    workspace: {
      publicId: timer.workspacePublicId,
      name: timer.workspaceName,
    },
  };
};

const getWorklogOrThrow = async (
  db: Parameters<typeof hasPermission>[0],
  publicId: string,
) => {
  const worklog = await timeTrackingRepo.getWorklogByPublicId(db, publicId);
  if (!worklog || worklog.deletedAt)
    throw new NotFoundException("WORKLOG_NOT_FOUND");
  return worklog;
};

@Injectable()
export class TimeTrackingService {
  async getSettings(userId: string, input: { boardPublicId: string }) {
    const settings = await timeTrackingRepo.getBoardSettings(
      db,
      input.boardPublicId,
    );
    if (!settings) throw new NotFoundException("BOARD_NOT_FOUND");
    await requireActiveWorkspaceMember(db, settings.workspaceId, userId);
    await assertPermission(db, userId, settings.workspaceId, "board:view");
    await assertTrackingBoardAccess(db, userId, settings);
    const canUpdate = await hasPermission(
      db,
      userId,
      settings.workspaceId,
      "board:edit",
    );
    return {
      ...settings,
      canUpdate: canUpdate || settings.createdBy === userId,
    };
  }

  async updateSettings(
    userId: string,
    input: UpdateSettingsInputDto & { boardPublicId: string },
  ) {
    const current = await timeTrackingRepo.getBoardSettings(
      db,
      input.boardPublicId,
    );
    if (!current) throw new NotFoundException("BOARD_NOT_FOUND");
    await requireActiveWorkspaceMember(db, current.workspaceId, userId);
    await assertPermission(db, userId, current.workspaceId, "board:view");
    await assertTrackingBoardAccess(db, userId, current);
    await assertCanEdit(
      db,
      userId,
      current.workspaceId,
      "board:edit",
      current.createdBy,
    );
    try {
      await timeTrackingRepo.updateBoardSettings(db, {
        ...input,
        actorUserId: userId,
      });
    } catch (error) {
      handleRepositoryError(error);
    }
    const settings = await timeTrackingRepo.getBoardSettings(
      db,
      input.boardPublicId,
    );
    if (!settings) throw new NotFoundException("BOARD_NOT_FOUND");
    return { ...settings, canUpdate: true };
  }

  async listWorklogs(
    userId: string,
    input: ListWorklogsInputDto & { cardPublicId: string },
  ) {
    const card = await timeTrackingRepo.getCardTimeTrackingContext(
      db,
      input.cardPublicId,
    );
    if (!card) throw new NotFoundException("CARD_NOT_FOUND");
    await requireActiveWorkspaceMember(db, card.workspaceId, userId);
    await assertPermission(db, userId, card.workspaceId, "board:view");
    await assertTrackingCardAccess(db, userId, card);
    await assertPermission(db, userId, card.workspaceId, "worklog:view");
    const [result, capabilities] = await Promise.all([
      timeTrackingRepo.listWorklogsByCard(db, {
        cardPublicId: input.cardPublicId,
        limit: input.limit,
        cursor: input.cursor ? decodeCursor(input.cursor) : undefined,
        workspaceMemberPublicId: input.workspaceMemberPublicId,
        ...getCardDateRange(input),
      }),
      getCapabilities(db, userId, card.workspaceId),
    ]);
    return {
      items: result.items.map((item) =>
        formatWorklog(item, capabilities, userId),
      ),
      nextCursor: result.nextCursor ? encodeCursor(result.nextCursor) : null,
    };
  }

  async getCardSummary(
    userId: string,
    input: GetCardSummaryInputDto & { cardPublicId: string },
  ) {
    const card = await timeTrackingRepo.getCardTimeTrackingContext(
      db,
      input.cardPublicId,
    );
    if (!card) throw new NotFoundException("CARD_NOT_FOUND");
    await requireActiveWorkspaceMember(db, card.workspaceId, userId);
    await assertPermission(db, userId, card.workspaceId, "board:view");
    await assertTrackingCardAccess(db, userId, card);
    await assertPermission(db, userId, card.workspaceId, "worklog:view");
    const [summary, canCreate, canManage] = await Promise.all([
      timeTrackingRepo.getCardWorklogSummary(
        db,
        card.cardId,
        getCardDateRange(input),
      ),
      hasPermission(db, userId, card.workspaceId, "worklog:create"),
      hasPermission(db, userId, card.workspaceId, "worklog:manage"),
    ]);
    return {
      totalSeconds: summary.totalSeconds,
      entryCount: summary.entryCount,
      memberTotals: summary.memberTotals.map((member) => ({
        member:
          member.memberPublicId &&
          member.memberEmail &&
          member.memberStatus &&
          member.showEmailsToMembers !== null
            ? formatMember({
                publicId: member.memberPublicId,
                email: member.memberEmail,
                status: member.memberStatus,
                deletedAt: member.memberDeletedAt,
                displayName: member.memberDisplayName,
                userEmail: member.userEmail,
                showEmailsToMembers: member.showEmailsToMembers,
              })
            : null,
        durationSeconds: member.durationSeconds,
        entryCount: member.entryCount,
      })),
      canCreate:
        (canCreate || canManage) &&
        card.settingsEnabled === true &&
        !card.isArchived,
      canStartTimer:
        canCreate && card.settingsEnabled === true && !card.isArchived,
      canManage,
    };
  }

  async getBoardCardTotals(userId: string, input: { boardPublicId: string }) {
    const board = await getReportBoardContext(db, userId, input.boardPublicId);
    return timeTrackingRepo.getBoardCardTotals(db, board.boardId);
  }

  async getMemberOptions(userId: string, input: { cardPublicId: string }) {
    const card = await timeTrackingRepo.getCardTimeTrackingContext(
      db,
      input.cardPublicId,
    );
    if (!card) throw new NotFoundException("CARD_NOT_FOUND");
    const currentMember = await requireActiveWorkspaceMember(
      db,
      card.workspaceId,
      userId,
    );
    await assertPermission(db, userId, card.workspaceId, "board:view");
    await assertTrackingCardAccess(db, userId, card);
    const [canCreate, canManage] = await Promise.all([
      hasPermission(db, userId, card.workspaceId, "worklog:create"),
      hasPermission(db, userId, card.workspaceId, "worklog:manage"),
    ]);
    if (!canCreate && !canManage) throw new ForbiddenException();
    const members = await timeTrackingRepo.getTimeTrackingMemberOptions(
      db,
      card.workspaceId,
    );
    return {
      members: members
        .filter((member) => canManage || member.userId === userId)
        .map(formatMember),
      canManage,
      defaultMemberPublicId: currentMember.publicId,
    };
  }

  async getReportOptions(userId: string, input: { boardPublicId: string }) {
    const board = await getReportBoardContext(db, userId, input.boardPublicId);
    const options = await timeTrackingRepo.getBoardReportOptions(
      db,
      board.boardId,
    );
    return {
      ...options,
      members: options.members.map(formatMember),
    };
  }

  async getReportSummary(
    userId: string,
    input: GetReportSummaryInputDto & { boardPublicId: string },
  ) {
    const board = await getReportBoardContext(db, userId, input.boardPublicId);
    const { boardPublicId: _boardPublicId, groupBy, ...rawFilters } = input;
    const filters = normalizeReportFilters(rawFilters);
    const [summary, groups] = await Promise.all([
      timeTrackingRepo.getBoardWorklogSummary(db, board.boardId, filters),
      groupBy
        ? timeTrackingRepo.getBoardWorklogGroups(
            db,
            board.boardId,
            filters,
            groupBy,
          )
        : [],
    ]);
    return {
      ...summary,
      groups: groups.map((group) => ({
        publicId: group.publicId,
        label: group.member
          ? formatMember(group.member).displayName
          : group.label,
        durationSeconds: group.durationSeconds,
        entryCount: group.entryCount,
      })),
    };
  }

  async listReportWorklogs(
    userId: string,
    input: ListReportWorklogsInputDto & { boardPublicId: string },
  ) {
    const board = await getReportBoardContext(db, userId, input.boardPublicId);
    const {
      boardPublicId: _boardPublicId,
      limit,
      cursor,
      ...rawFilters
    } = input;
    const filters = normalizeReportFilters(rawFilters);
    const [result, capabilities] = await Promise.all([
      timeTrackingRepo.listBoardWorklogs(db, {
        boardId: board.boardId,
        filters,
        limit,
        cursor: cursor ? decodeCursor(cursor) : undefined,
      }),
      getCapabilities(db, userId, board.workspaceId),
    ]);
    return {
      items: result.items.map((item) =>
        formatReportWorklog(item, capabilities, userId),
      ),
      nextCursor: result.nextCursor ? encodeCursor(result.nextCursor) : null,
    };
  }

  async createWorklog(
    userId: string,
    input: CreateWorklogInputDto & { cardPublicId: string },
  ) {
    const card = await timeTrackingRepo.getCardTimeTrackingContext(
      db,
      input.cardPublicId,
    );
    if (!card) throw new NotFoundException("CARD_NOT_FOUND");
    await assertPermission(db, userId, card.workspaceId, "board:view");
    await assertTrackingCardAccess(db, userId, card);
    const member = await requireActiveWorkspaceMember(
      db,
      card.workspaceId,
      userId,
    );
    const targetMemberPublicId =
      input.workspaceMemberPublicId ?? member.publicId;
    if (targetMemberPublicId === member.publicId)
      await assertPermission(db, userId, card.workspaceId, "worklog:create");
    else await assertPermission(db, userId, card.workspaceId, "worklog:manage");
    let created;
    try {
      created = await timeTrackingRepo.createManualWorklog(db, {
        cardPublicId: input.cardPublicId,
        workspaceMemberPublicId: targetMemberPublicId,
        workDate: input.workDate,
        durationSeconds: input.durationSeconds,
        comment: normalizeComment(input.comment) ?? null,
        actorUserId: userId,
      });
    } catch (error) {
      handleRepositoryError(error);
    }
    if (!created) throw new InternalServerErrorException();
    const [worklog, capabilities] = await Promise.all([
      getWorklogOrThrow(db, created.publicId),
      getCapabilities(db, userId, card.workspaceId),
    ]);
    return formatWorklog(worklog, capabilities, userId);
  }

  async updateWorklog(
    userId: string,
    input: UpdateWorklogInputDto & { worklogPublicId: string },
  ) {
    const context = await timeTrackingRepo.getWorklogContext(
      db,
      input.worklogPublicId,
    );
    if (!context || context.deletedAt)
      throw new NotFoundException("WORKLOG_NOT_FOUND");
    await requireActiveWorkspaceMember(db, context.workspaceId, userId);
    await assertPermission(db, userId, context.workspaceId, "board:view");
    await assertTrackingCardAccess(db, userId, context);
    const capabilities = await getCapabilities(db, userId, context.workspaceId);
    const own = context.memberUserId === userId;
    if (!capabilities.canManage && !(own && capabilities.canEdit))
      throw new ForbiddenException();
    if (input.workspaceMemberPublicId && !capabilities.canManage) {
      const member = await timeTrackingRepo.getActiveWorkspaceMemberForUser(
        db,
        context.workspaceId,
        userId,
      );
      if (!member || member.publicId !== input.workspaceMemberPublicId)
        throw new ForbiddenException();
    }
    try {
      await timeTrackingRepo.updateWorklog(db, {
        worklogPublicId: input.worklogPublicId,
        workspaceId: context.workspaceId,
        workspaceMemberPublicId: input.workspaceMemberPublicId,
        workDate: input.workDate,
        durationSeconds: input.durationSeconds,
        comment: normalizeComment(input.comment),
        actorUserId: userId,
        expectedMemberUserId: capabilities.canManage ? undefined : userId,
      });
    } catch (error) {
      handleRepositoryError(error);
    }
    const worklog = await getWorklogOrThrow(db, input.worklogPublicId);
    return formatWorklog(worklog, capabilities, userId);
  }

  async deleteWorklog(userId: string, input: { worklogPublicId: string }) {
    const context = await timeTrackingRepo.getWorklogContext(
      db,
      input.worklogPublicId,
    );
    if (!context) throw new NotFoundException("WORKLOG_NOT_FOUND");
    await requireActiveWorkspaceMember(db, context.workspaceId, userId);
    await assertPermission(db, userId, context.workspaceId, "board:view");
    await assertTrackingCardAccess(db, userId, context);
    const capabilities = await getCapabilities(db, userId, context.workspaceId);
    const own = context.memberUserId === userId;
    if (!capabilities.canManage && !(own && capabilities.canDelete))
      throw new ForbiddenException();
    return runRepositoryMutation(() =>
      timeTrackingRepo.deleteWorklog(db, {
        ...input,
        workspaceId: context.workspaceId,
        actorUserId: userId,
        expectedMemberUserId: capabilities.canManage ? undefined : userId,
      }),
    );
  }

  async getActiveTimer(userId: string) {
    return getVisibleTimer(db, userId);
  }

  async startTimer(
    userId: string,
    input: StartTimerInputDto & { cardPublicId: string },
  ) {
    const card = await timeTrackingRepo.getCardTimeTrackingContext(
      db,
      input.cardPublicId,
    );
    if (!card) throw new NotFoundException("CARD_NOT_FOUND");
    await requireActiveWorkspaceMember(db, card.workspaceId, userId);
    await assertPermission(db, userId, card.workspaceId, "board:view");
    await assertTrackingCardAccess(db, userId, card);
    await assertPermission(db, userId, card.workspaceId, "worklog:create");
    const result = await runRepositoryMutation(() =>
      timeTrackingRepo.startTimer(db, {
        userId,
        cardPublicId: input.cardPublicId,
        timezone: input.timezone,
        comment: normalizeComment(input.comment) ?? null,
      }),
    );
    const timer = await getVisibleTimer(db, userId);
    if (!timer) throw new InternalServerErrorException();
    let autoStoppedWorklog = null;
    if (result.autoStoppedWorklog) {
      const worklogContext = await timeTrackingRepo.getWorklogContext(
        db,
        result.autoStoppedWorklog.publicId,
      );
      if (
        worklogContext &&
        (await timeTrackingRepo.getActiveWorkspaceMemberForUser(
          db,
          worklogContext.workspaceId,
          userId,
        )) &&
        (await hasPermission(
          db,
          userId,
          worklogContext.workspaceId,
          "board:view",
        )) &&
        (await hasBoardAccess(db, userId, {
          id: worklogContext.boardId,
          workspaceId: worklogContext.workspaceId,
          type: worklogContext.boardType,
        }))
      ) {
        const [worklog, capabilities] = await Promise.all([
          getWorklogOrThrow(db, result.autoStoppedWorklog.publicId),
          getCapabilities(db, userId, worklogContext.workspaceId),
        ]);
        autoStoppedWorklog = formatWorklog(worklog, capabilities, userId);
      }
    }
    return { timer, autoStoppedWorklog, unchanged: result.unchanged };
  }

  async stopTimer(userId: string) {
    const active = await timeTrackingRepo.getActiveTimer(db, userId);
    const result = await timeTrackingRepo.stopTimer(db, {
      userId,
    });
    if (!result.worklog || !active)
      return { stopped: result.stopped, worklog: null };
    const canView = await canAccessTimerMetadata(db, userId, active);
    if (!canView) return { stopped: true, worklog: null };
    const worklog = await getWorklogOrThrow(db, result.worklog.publicId);
    const capabilities = await getCapabilities(db, userId, active.workspaceId);
    return {
      stopped: true,
      worklog: formatWorklog(worklog, capabilities, userId),
    };
  }

  async discardTimer(userId: string) {
    return timeTrackingRepo.discardTimer(db, userId);
  }
}
