import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  notInArray,
  or,
} from "drizzle-orm";

import type { dbClient } from "@kan/db/client";
import type { ActivityType } from "@kan/db/schema";
import { cardActivities, comments } from "@kan/db/schema";
import { generateUID } from "@kan/shared/utils";

import { listIndex } from "./list.repo";
import { afterCursor, toPage } from "./pagination";

export const getCount = async (db: dbClient) => {
  const result = await db.select({ count: count() }).from(cardActivities);

  return result[0]?.count ?? 0;
};

export const create = async (
  db: Pick<dbClient, "insert">,
  activityInput: {
    type: ActivityType;
    cardId: number;
    fromIndex?: number;
    toIndex?: number;
    fromListId?: number;
    toListId?: number;
    labelId?: number;
    workspaceMemberId?: number;
    fromTitle?: string;
    toTitle?: string;
    fromDescription?: string;
    toDescription?: string;
    createdBy: string;
    commentId?: number;
    fromComment?: string;
    toComment?: string;
    fromDueDate?: Date;
    toDueDate?: Date;
    toDueDateHasTime?: boolean;
    fromStartDate?: Date;
    toStartDate?: Date;
    sourceBoardId?: number;
    attachmentId?: number;
  },
) => {
  const [result] = await db
    .insert(cardActivities)
    .values({
      publicId: generateUID(),
      type: activityInput.type,
      cardId: activityInput.cardId,
      fromListId: activityInput.fromListId,
      toListId: activityInput.toListId,
      fromIndex: activityInput.fromIndex,
      toIndex: activityInput.toIndex,
      labelId: activityInput.labelId,
      workspaceMemberId: activityInput.workspaceMemberId,
      fromTitle: activityInput.fromTitle,
      toTitle: activityInput.toTitle,
      fromDescription: activityInput.fromDescription,
      toDescription: activityInput.toDescription,
      createdBy: activityInput.createdBy,
      commentId: activityInput.commentId,
      fromComment: activityInput.fromComment,
      toComment: activityInput.toComment,
      fromDueDate: activityInput.fromDueDate,
      toDueDate: activityInput.toDueDate,
      toDueDateHasTime: activityInput.toDueDateHasTime ?? false,
      fromStartDate: activityInput.fromStartDate,
      toStartDate: activityInput.toStartDate,
      sourceBoardId: activityInput.sourceBoardId,
      attachmentId: activityInput.attachmentId,
    })
    .returning({ id: cardActivities.id });

  return result;
};

export const bulkCreate = async (
  db: Pick<dbClient, "insert">,
  activityInputs: {
    type: ActivityType;
    cardId: number;
    fromIndex?: number;
    toIndex?: number;
    fromListId?: number;
    toListId?: number;
    labelId?: number;
    workspaceMemberId?: number;
    fromTitle?: string;
    toTitle?: string;
    fromDescription?: string;
    toDescription?: string;
    createdBy: string | null;
    createdAt?: Date;
    commentId?: number;
    toComment?: string;
    fromDueDate?: Date;
    toDueDate?: Date;
    toDueDateHasTime?: boolean;
    fromStartDate?: Date;
    toStartDate?: Date;
    sourceBoardId?: number;
    attachmentId?: number;
  }[],
) => {
  const activitiesWithPublicIds = activityInputs.map((activity) => ({
    ...activity,
    publicId: generateUID(),
  }));

  const results = await db
    .insert(cardActivities)
    .values(activitiesWithPublicIds)
    .returning({ id: cardActivities.id });

  return results;
};

const commentActivityTypes: ActivityType[] = [
  "card.updated.comment.added",
  "card.updated.comment.updated",
  "card.updated.comment.deleted",
];

export const activityFeedFilters = ["all", "activity", "comments"] as const;
export type ActivityFeedFilter = (typeof activityFeedFilters)[number];

export const getPaginatedActivities = async (
  db: dbClient,
  cardId: number,
  options: {
    limit: number;
    cursor?: string;
    order: "oldest" | "newest";
    filter?: ActivityFeedFilter;
  },
) => {
  const { limit, order, filter } = options;

  const filterCondition =
    filter === "comments"
      ? inArray(cardActivities.type, commentActivityTypes)
      : filter === "activity"
        ? notInArray(cardActivities.type, commentActivityTypes)
        : undefined;

  const validComments = await db
    .select({ id: comments.id })
    .from(comments)
    .where(and(eq(comments.cardId, cardId), isNull(comments.deletedAt)));

  const validCommentIds = validComments.map((comment) => comment.id);

  const cursorCondition = await afterCursor(
    db,
    {
      table: cardActivities,
      sort: cardActivities.createdAt,
      publicId: cardActivities.publicId,
      scope: eq(cardActivities.cardId, cardId),
      order: order === "newest" ? "desc" : "asc",
    },
    options.cursor,
  );

  const activities = await db.query.cardActivities.findMany({
    columns: {
      publicId: true,
      type: true,
      createdAt: true,
      fromIndex: true,
      toIndex: true,
      fromTitle: true,
      toTitle: true,
      fromDescription: true,
      toDescription: true,
      fromDueDate: true,
      toDueDate: true,
      toDueDateHasTime: true,
      fromStartDate: true,
      toStartDate: true,
    },
    where: and(
      eq(cardActivities.cardId, cardId),
      cursorCondition,
      filterCondition,
      or(
        isNull(cardActivities.commentId),
        inArray(cardActivities.commentId, validCommentIds),
      ),
    ),
    with: {
      fromList: {
        columns: {
          publicId: true,
          name: true,
        },
        extras: { index: listIndex.as("index") },
      },
      toList: {
        columns: {
          publicId: true,
          name: true,
        },
        extras: { index: listIndex.as("index") },
      },
      label: {
        columns: {
          publicId: true,
          name: true,
        },
      },
      member: {
        columns: {
          publicId: true,
        },
        with: {
          user: {
            columns: {
              id: true,
              name: true,
              email: true,
              image: true,
            },
          },
        },
      },
      user: {
        columns: {
          id: true,
          name: true,
          email: true,
          image: true,
        },
      },
      comment: {
        columns: {
          publicId: true,
          comment: true,
          createdBy: true,
          updatedAt: true,
          deletedAt: true,
        },
      },
      attachment: {
        columns: {
          publicId: true,
          filename: true,
          originalFilename: true,
        },
      },
    },
    orderBy:
      order === "newest"
        ? [desc(cardActivities.createdAt), desc(cardActivities.publicId)]
        : [asc(cardActivities.createdAt), asc(cardActivities.publicId)],
    limit: limit + 1,
  });

  const { items, nextCursor } = toPage(activities, limit);
  return { activities: items, nextCursor };
};

export type PaginatedActivitiesResult = Awaited<
  ReturnType<typeof getPaginatedActivities>
>;
