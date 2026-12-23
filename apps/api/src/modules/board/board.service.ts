import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";

import * as boardRepo from "@kan/db/repository/board.repo";
import * as boardLabelRepo from "@kan/db/repository/boardLabel.repo";
import * as cardRepo from "@kan/db/repository/card.repo";
import * as activityRepo from "@kan/db/repository/cardActivity.repo";
import * as cardAttachmentRepo from "@kan/db/repository/cardAttachment.repo";
import * as checklistRepo from "@kan/db/repository/checklist.repo";
import * as labelRepo from "@kan/db/repository/label.repo";
import * as listRepo from "@kan/db/repository/list.repo";
import * as timeTrackingRepo from "@kan/db/repository/timeTracking.repo";
import * as workspaceRepo from "@kan/db/repository/workspace.repo";
import { createAvatarUrlResolver } from "@kan/server/utils/avatarUrls";
import {
  assertBoardAccess,
  assertCanDelete,
  assertCanEdit,
  assertPermission,
  canSeeMemberEmails,
  filterBoardAssignable,
  hasBoardAccess,
  hasPermission,
  isWorkspaceAdmin,
  withoutEmails,
} from "@kan/server/utils/permissions";
import { colours } from "@kan/shared/constants";
import {
  convertDueDateFiltersToRanges,
  generateAttachmentUrl,
  generateSlug,
  generateUID,
} from "@kan/shared/utils";

import type { BoardCoverUrlsQueryDto } from "./dto/board.dto.js";
import { assertFound } from "../../common/assert-found.util.js";
import { badCursorAs400 } from "../../common/pagination.js";
import {
  closeBoardStreams,
  publishBoardChange,
} from "../../common/realtime.js";
import { db } from "../../common/session.util.js";
import { toJson } from "../../common/to-json.util.js";
import {
  getCardCoverPreviewKey,
  inspectStoredObject,
} from "../card/card-cover-preview.js";
import { formatCardCover } from "../card/card-cover.js";
import { serializeChecklistItem } from "../checklist/dto/checklist.dto.js";
import { parseCustomFieldFilterTokens } from "../custom-field/dto/custom-field.dto.js";
import { cloneBoardBackgroundObjects } from "./board-background-preview.js";
import { withBoardBackground } from "./board-background.js";
import { cleanBoardBackground } from "./board-background.service.js";

const withCover = <T extends Parameters<typeof formatCardCover>[0]>(
  card: T,
) => ({
  ...card,
  cover: formatCardCover(card),
});

const boardMoveBlockedMessage =
  "Boards with time entries or active timers cannot be moved between workspaces";

const getCustomFieldFilters = (tokens: string[] = []) => {
  try {
    return parseCustomFieldFilterTokens(tokens);
  } catch {
    throw new BadRequestException("Invalid custom field filters");
  }
};

@Injectable()
export class BoardService {
  async all(input: {
    workspacePublicId: string;
    type?: "regular" | "template";
    archived?: boolean;
    userId: string;
  }) {
    const { userId } = input;
    const workspace = await workspaceRepo.getByPublicId(
      db,
      input.workspacePublicId,
    );

    if (!workspace)
      throw new NotFoundException(
        `Workspace with public ID ${input.workspacePublicId} not found`,
      );

    await assertPermission(db, userId, workspace.id, "board:view");

    const isAdmin = await isWorkspaceAdmin(db, userId, workspace.id);

    const result = await boardRepo.getAllByWorkspaceId(
      db,
      workspace.id,
      userId,
      {
        type: input.type,
        archived: input.archived ?? false,
        isWorkspaceAdmin: isAdmin,
      },
    );

    return result.map(withBoardBackground);
  }

  async byId(input: {
    boardPublicId: string;
    members?: string[];
    labels?: string[];
    lists?: string[];
    customFields?: string[];
    completed?: boolean;
    viewerTimeZone?: string;
    dueDateFilters?: (
      | "overdue"
      | "today"
      | "tomorrow"
      | "next-week"
      | "next-month"
      | "no-due-date"
    )[];
    type?: "regular" | "template";
    cardView: "full" | "summary";
    userId: string;
  }) {
    const { userId } = input;
    const board = await boardRepo.getWorkspaceAndBoardIdByBoardPublicId(
      db,
      input.boardPublicId,
    );

    if (!board)
      throw new NotFoundException(
        `Board with public ID ${input.boardPublicId} not found`,
      );

    await assertPermission(db, userId, board.workspaceId, "board:view");
    await assertBoardAccess(db, userId, board);

    const dueDateFilters = input.dueDateFilters
      ? convertDueDateFiltersToRanges(
          input.dueDateFilters,
          input.viewerTimeZone,
        )
      : [];

    const result = await boardRepo.getByPublicId(
      db,
      input.boardPublicId,
      userId,
      {
        members: input.members ?? [],
        labels: input.labels ?? [],
        lists: input.lists ?? [],
        dueDate: dueDateFilters,
        completed: input.completed,
        customFields: getCustomFieldFilters(input.customFields),
        type: input.type,
        cardView: input.cardView,
      },
    );

    if (!result) {
      throw new NotFoundException(
        `Board with public ID ${input.boardPublicId} not found`,
      );
    }

    const resolveAvatarUrl = createAvatarUrlResolver();

    const workspaceWithAvatarUrls = {
      ...result.workspace,
      // Only offer people who belong on this board as assignees/filters.
      members: await Promise.all(
        (await filterBoardAssignable(db, board, result.workspace.members)).map(
          async (member) => {
            if (!member.user?.image) {
              return member;
            }

            const avatarUrl = await resolveAvatarUrl(member.user.image);
            return {
              ...member,
              user: {
                ...member.user,
                image: avatarUrl,
              },
            };
          },
        ),
      ),
    };

    const members = await Promise.all(
      result.members.map(async (member) =>
        member.user?.image
          ? {
              ...member,
              user: {
                ...member.user,
                image: await resolveAvatarUrl(member.user.image),
              },
            }
          : member,
      ),
    );

    const showEmails = await canSeeMemberEmails(db, userId, board.workspaceId);
    const lists = result.lists.map((list) => ({
      ...list,
      cards: list.cards.map((card) => ({
        ...withCover(card),
        checklists: card.checklists.map((checklist) => ({
          ...checklist,
          items: checklist.items.map((item) => ({
            ...serializeChecklistItem(item, showEmails),
            index: item.index,
          })),
        })),
      })),
    }));

    if (!showEmails)
      return toJson({
        ...withBoardBackground(result),
        lists,
        members: members.map(withoutEmails),
        workspace: {
          ...workspaceWithAvatarUrls,
          members: workspaceWithAvatarUrls.members.map(withoutEmails),
        },
      });

    return toJson({
      ...withBoardBackground(result),
      lists,
      members,
      workspace: workspaceWithAvatarUrls,
    });
  }

  async bySlug(input: {
    workspaceSlug: string;
    boardSlug: string;
    members?: string[];
    labels?: string[];
    lists?: string[];
    customFields?: string[];
    completed?: boolean;
    viewerTimeZone?: string;
    dueDateFilters?: (
      | "overdue"
      | "today"
      | "tomorrow"
      | "next-week"
      | "next-month"
      | "no-due-date"
    )[];
  }) {
    const workspace = await workspaceRepo.getBySlugWithBoards(
      db,
      input.workspaceSlug,
    );

    if (!workspace)
      throw new NotFoundException(
        `Workspace with slug ${input.workspaceSlug} not found`,
      );

    const dueDateFilters = input.dueDateFilters
      ? convertDueDateFiltersToRanges(
          input.dueDateFilters,
          input.viewerTimeZone,
        )
      : [];

    const result = await boardRepo.getBySlug(
      db,
      input.boardSlug,
      workspace.id,
      {
        members: input.members ?? [],
        labels: input.labels ?? [],
        lists: input.lists ?? [],
        dueDate: dueDateFilters,
        completed: input.completed,
        customFields: getCustomFieldFilters(input.customFields),
      },
    );

    if (!result)
      throw new NotFoundException(
        `Board with slug ${input.boardSlug} not found`,
      );

    return toJson({
      ...withBoardBackground(result),
      lists: result.lists.map((list) => ({
        ...list,
        cards: list.cards.map((card) => ({
          ...withCover(card),
          checklists: card.checklists.map((checklist) => ({
            ...checklist,
            items: checklist.items.map((item) => ({
              ...serializeChecklistItem(item, false),
              index: item.index,
            })),
          })),
        })),
      })),
    });
  }

  async calendarChecklistItems(input: {
    boardPublicId: string;
    userId: string;
  }) {
    const board = await assertFound(
      boardRepo.getWorkspaceAndBoardIdByBoardPublicId(db, input.boardPublicId),
      "Board not found",
    );
    await assertPermission(db, input.userId, board.workspaceId, "board:view");
    await assertBoardAccess(db, input.userId, board);
    return toJson(
      await checklistRepo.getCalendarItemsByBoardPublicId(
        db,
        input.boardPublicId,
      ),
    );
  }

  async coverUrls(
    input: BoardCoverUrlsQueryDto & { boardPublicId: string; userId?: string },
  ) {
    const board = await assertFound(
      boardRepo.getCoverAccessByPublicId(db, input.boardPublicId),
      "Board not found",
    );
    if (board.visibility !== "public") {
      if (!input.userId)
        throw new UnauthorizedException("User not authenticated");
      await assertPermission(db, input.userId, board.workspaceId, "board:view");
      await assertBoardAccess(db, input.userId, board);
    }

    const attachmentPublicIds = [...new Set(input.attachmentPublicIds)];
    const widths = [...new Set(input.widths)];
    interface Variant {
      width: (typeof widths)[number];
      url: string;
    }
    const urls = Object.fromEntries<Variant[]>(
      attachmentPublicIds.map((id) => [id, []]),
    );
    const bucket = process.env.NEXT_PUBLIC_ATTACHMENTS_BUCKET_NAME;
    if (!bucket) return urls;
    const includeArchived =
      !!input.userId &&
      (await hasPermission(db, input.userId, board.workspaceId, "card:view")) &&
      (board.visibility !== "public" ||
        (await hasBoardAccess(db, input.userId, board)));
    const attachments =
      await cardAttachmentRepo.getSelectedCoverAttachmentsByBoardPublicId(db, {
        boardPublicId: input.boardPublicId,
        attachmentPublicIds,
        includeArchived,
      });
    const selected = new Set(attachments.map(({ publicId }) => publicId));

    await Promise.all(
      attachmentPublicIds.map(async (id) => {
        if (!selected.has(id)) return;
        const variants = await Promise.all(
          widths.map(async (width) => {
            const key = getCardCoverPreviewKey(id, width);
            try {
              const metadata = await inspectStoredObject(bucket, key);
              if (
                metadata?.contentType !== "image/webp" ||
                !metadata.contentLength ||
                metadata.contentLength <= 0
              )
                return null;
              const url = await generateAttachmentUrl(key);
              return url ? { width, url } : null;
            } catch {
              return null;
            }
          }),
        );
        urls[id] = variants.filter((variant) => variant !== null);
      }),
    );
    return urls;
  }

  async create(input: {
    name: string;
    workspacePublicId: string;
    lists: string[];
    labels: string[];
    type?: "regular" | "template";
    sourceBoardPublicId?: string;
    userId: string;
  }) {
    const { userId } = input;
    const workspace = await workspaceRepo.getByPublicId(
      db,
      input.workspacePublicId,
    );

    if (!workspace)
      throw new NotFoundException(
        `Workspace with public ID ${input.workspacePublicId} not found`,
      );

    await assertPermission(db, userId, workspace.id, "board:create");

    if (input.sourceBoardPublicId) {
      const sourceBoardInfo =
        await boardRepo.getWorkspaceAndBoardIdByBoardPublicId(
          db,
          input.sourceBoardPublicId,
        );

      if (!sourceBoardInfo || sourceBoardInfo.deletedAt)
        throw new NotFoundException(
          `Source board with public ID ${input.sourceBoardPublicId} not found`,
        );

      // Copying a board exposes all of its content, so the caller must be
      // able to see the source board.
      await assertBoardAccess(db, userId, sourceBoardInfo);

      const sourceBoard = await boardRepo.getByPublicId(
        db,
        input.sourceBoardPublicId,
        userId,
        {
          members: [],
          labels: [],
          lists: [],
          dueDate: [],
          type: sourceBoardInfo.type,
        },
      );

      if (!sourceBoard)
        throw new NotFoundException(
          `Source board with public ID ${input.sourceBoardPublicId} not found`,
        );

      const sourceWorkspace = await workspaceRepo.getByPublicId(
        db,
        sourceBoard.workspace.publicId,
      );

      if (sourceWorkspace?.id !== workspace.id)
        throw new ForbiddenException(
          `Source board does not belong to this workspace`,
        );

      let slug = generateSlug(input.name);

      const isSlugUnique = await boardRepo.isSlugUnique(db, {
        slug,
        workspaceId: workspace.id,
      });

      if (!isSlugUnique || input.type === "template")
        slug = `${slug}-${generateUID()}`;

      const publicId = generateUID();
      const sourceKey = sourceBoard.backgroundImageKey;
      const bucket = process.env.NEXT_PUBLIC_ATTACHMENTS_BUCKET_NAME;
      if (sourceKey && !bucket)
        throw new InternalServerErrorException(
          "Attachments bucket not configured",
        );
      const imageKey = sourceKey
        ? `${workspace.publicId}/board-backgrounds/${publicId}/${sourceKey.split("/").at(-1) || "background"}`
        : null;
      if (bucket && sourceKey && imageKey) {
        await cloneBoardBackgroundObjects({
          bucket,
          sourceKey,
          targetBoardPublicId: publicId,
          targetKey: imageKey,
        });
      }

      try {
        await boardRepo.createFromSnapshot(db, {
          source: sourceBoard,
          publicId,
          workspaceId: workspace.id,
          createdBy: userId,
          slug,
          name: input.name,
          type: input.type ?? "regular",
          sourceBoardId: sourceBoardInfo.id,
          backgroundColourCode: imageKey
            ? null
            : sourceBoard.backgroundColourCode,
          backgroundImageKey: imageKey,
        });
      } catch (error) {
        if (bucket && imageKey)
          await cleanBoardBackground(bucket, publicId, imageKey);
        throw error;
      }
      return this.summary(publicId);
    }

    let slug = generateSlug(input.name);

    const isSlugUnique = await boardRepo.isSlugUnique(db, {
      slug,
      workspaceId: workspace.id,
    });

    if (!isSlugUnique || input.type === "template")
      slug = `${slug}-${generateUID()}`;

    const result = await boardRepo.create(db, {
      publicId: generateUID(),
      slug,
      name: input.name,
      createdBy: userId,
      workspaceId: workspace.id,
      type: input.type,
    });

    if (!result)
      throw new InternalServerErrorException(`Failed to create board`);

    if (input.lists.length) {
      const listInputs = input.lists.map((list, index) => ({
        publicId: generateUID(),
        name: list,
        boardId: result.id,
        createdBy: userId,
        index,
      }));

      await listRepo.bulkCreate(db, listInputs);
    }

    if (input.labels.length) {
      const labelInputs = input.labels.map((label, index) => ({
        publicId: generateUID(),
        name: label,
        boardId: result.id,
        createdBy: userId,
        colourCode: colours[index % colours.length]?.code ?? "#0d9488",
      }));

      await labelRepo.bulkCreate(db, labelInputs);
    }

    return this.summary(result.publicId);
  }

  async update(input: {
    boardPublicId: string;
    name?: string;
    slug?: string;
    visibility?: "public" | "private";
    favorite?: boolean;
    isArchived?: boolean;
    labelPublicIds?: string[];
    userId: string;
  }) {
    const { userId } = input;
    const board = await boardRepo.getWorkspaceAndBoardIdByBoardPublicId(
      db,
      input.boardPublicId,
    );

    if (!board)
      throw new NotFoundException(
        `Board with public ID ${input.boardPublicId} not found`,
      );

    await assertCanEdit(
      db,
      userId,
      board.workspaceId,
      "board:edit",
      board.createdBy ?? null,
    );
    await assertBoardAccess(db, userId, board);

    if (input.favorite !== undefined) {
      if (input.favorite) {
        await boardRepo.addUserFavorite(db, userId, board.id);
      } else {
        await boardRepo.removeUserFavorite(db, userId, board.id);
      }
    }

    if (input.labelPublicIds) {
      const labelsSet = await boardLabelRepo.setForBoard(db, {
        boardId: board.id,
        workspaceId: board.workspaceId,
        publicIds: input.labelPublicIds,
      });
      if (!labelsSet)
        throw new BadRequestException("One or more board labels not found");
    }

    const hasOtherUpdates =
      input.name !== undefined ||
      input.slug !== undefined ||
      input.visibility !== undefined ||
      input.isArchived !== undefined;

    if (!hasOtherUpdates) return this.summary(input.boardPublicId);

    if (input.slug) {
      const isBoardSlugAvailable = await boardRepo.isBoardSlugAvailable(
        db,
        input.slug,
        board.workspaceId,
      );

      if (!isBoardSlugAvailable) {
        throw new BadRequestException(
          `Board slug ${input.slug} is not available`,
        );
      }
    }

    const result = await boardRepo.update(db, {
      name: input.name,
      slug: input.slug,
      boardPublicId: input.boardPublicId,
      visibility: input.visibility,
      isArchived: input.isArchived,
    });

    if (!result)
      throw new InternalServerErrorException(`Failed to update board`);

    publishBoardChange(board.id);

    return this.summary(input.boardPublicId);
  }

  private async summary(boardPublicId: string) {
    return withBoardBackground(
      await assertFound(
        boardRepo.getSummaryByPublicId(db, boardPublicId),
        `Board not found`,
      ),
    );
  }

  async archivedCards(input: {
    boardPublicId: string;
    limit: number;
    query?: string;
    cursor?: string;
    userId: string;
  }) {
    const board = await boardRepo.getWorkspaceAndBoardIdByBoardPublicId(
      db,
      input.boardPublicId,
    );

    if (!board)
      throw new NotFoundException(
        `Board with public ID ${input.boardPublicId} not found`,
      );

    await assertPermission(db, input.userId, board.workspaceId, "card:view");
    await assertBoardAccess(db, input.userId, board);

    const result = await cardRepo
      .getArchivedByBoardId(db, board.id, {
        limit: input.limit,
        search: input.query,
        cursor: input.cursor,
      })
      .catch(badCursorAs400);
    return toJson({ ...result, results: result.results.map(withCover) });
  }

  async delete(input: { boardPublicId: string; userId: string }) {
    const { userId } = input;
    const board = await boardRepo.getWithListIdsByPublicId(
      db,
      input.boardPublicId,
    );

    if (!board)
      throw new NotFoundException(
        `Board with public ID ${input.boardPublicId} not found`,
      );

    await assertCanDelete(
      db,
      userId,
      board.workspaceId,
      "board:delete",
      board.createdBy ?? null,
    );
    await assertBoardAccess(db, userId, board);

    const listIds = board.lists.map((list) => list.id);

    const deletedAt = new Date();

    await boardRepo.softDelete(db, {
      boardId: board.id,
      deletedAt,
      deletedBy: userId,
    });

    if (listIds.length) {
      const deletedLists = await listRepo.softDeleteAllByBoardId(db, {
        boardId: board.id,
        deletedAt,
        deletedBy: userId,
      });

      if (!Array.isArray(deletedLists)) {
        throw new InternalServerErrorException(`Failed to delete lists`);
      }

      const deletedCards = await cardRepo.softDeleteAllByListIds(db, {
        listIds,
        deletedAt,
        deletedBy: userId,
      });

      if (!Array.isArray(deletedCards)) {
        throw new InternalServerErrorException(`Failed to delete cards`);
      }

      if (deletedCards.length) {
        const activities = deletedCards.map((card) => ({
          type: "card.deleted" as const,
          createdBy: userId,
          cardId: card.id,
        }));

        await activityRepo.bulkCreate(db, activities);
      }
    }

    publishBoardChange(board.id);

    return { success: true };
  }

  async move(input: {
    boardPublicId: string;
    targetWorkspacePublicId: string;
    userId: string;
  }) {
    const { userId } = input;
    const board = await boardRepo.getBoardForMove(db, input.boardPublicId);

    if (!board)
      throw new NotFoundException(
        `Board with public ID ${input.boardPublicId} not found`,
      );

    if (board.type === "template")
      throw new BadRequestException(
        `Templates cannot be moved between workspaces`,
      );

    if (board.isArchived)
      throw new BadRequestException(
        `Archived boards cannot be moved. Unarchive the board first.`,
      );

    await assertCanEdit(
      db,
      userId,
      board.workspaceId,
      "board:edit",
      board.createdBy ?? null,
    );
    await assertBoardAccess(db, userId, board);

    const { hasWorklogs, hasActiveTimers } =
      await timeTrackingRepo.getBoardTimeTrackingMoveBlockers(db, board.id);

    if (hasWorklogs || hasActiveTimers)
      throw new ConflictException(boardMoveBlockedMessage);

    // getByPublicId doesn't filter soft-deleted workspaces, so check deletedAt here.
    const targetWorkspace = await workspaceRepo.getByPublicId(
      db,
      input.targetWorkspacePublicId,
    );

    if (!targetWorkspace || targetWorkspace.deletedAt)
      throw new NotFoundException(`Target workspace not found`);

    if (targetWorkspace.id === board.workspaceId)
      throw new BadRequestException(`Board is already in this workspace`);

    await assertPermission(db, userId, targetWorkspace.id, "board:create");

    let slug = board.slug;

    const isSlugAvailable = await boardRepo.isBoardSlugAvailable(
      db,
      slug,
      targetWorkspace.id,
    );

    if (!isSlugAvailable) {
      slug = `${slug}-${generateUID()}`;
    }

    const moveResult = await boardRepo.moveToWorkspace(
      db,
      board.id,
      targetWorkspace.id,
      userId,
      slug,
    );

    if (!moveResult.moved) throw new ConflictException(boardMoveBlockedMessage);

    publishBoardChange(board.id);
    // People who aren't in the new workspace lose access.
    closeBoardStreams({ boardId: board.id });

    return { success: true };
  }

  async checkSlugAvailability(input: {
    boardPublicId: string;
    boardSlug: string;
  }) {
    const board = await boardRepo.getWorkspaceAndBoardIdByBoardPublicId(
      db,
      input.boardPublicId,
    );

    if (!board)
      throw new NotFoundException(
        `Board with public ID ${input.boardPublicId} not found`,
      );

    const isBoardSlugAvailable = await boardRepo.isBoardSlugAvailable(
      db,
      input.boardSlug,
      board.workspaceId,
    );

    return { isAvailable: isBoardSlugAvailable };
  }
}
