import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import * as boardRepo from "@kan/db/repository/board.repo";
import * as cardRepo from "@kan/db/repository/card.repo";
import {
  boards,
  cards,
  lists,
  timeTrackingActiveTimers,
  timeTrackingWorklogs,
  workspaceMembers,
  workspaces,
} from "@kan/db/schema";

import { createTestDb, seedTestData } from "./test-db";

describe("time tracking move guards", () => {
  it.each(["worklog", "deleted worklog", "active timer"] as const)(
    "blocks a cross-board card move and a cross-workspace board move with a %s",
    async (blocker) => {
      const db = await createTestDb();
      const { user, workspace } = await seedTestData(db);
      const [member] = await db.select().from(workspaceMembers);
      const [otherWorkspace] = await db
        .insert(workspaces)
        .values({
          publicId: "wsotherspace",
          name: "Other workspace",
          slug: "other-workspace",
          createdBy: user.id,
        })
        .returning();
      const [sourceBoard, otherBoard] = await db
        .insert(boards)
        .values(
          [1, 2].map((n) => ({
            publicId: `testboard00${n}`,
            name: `Board ${n}`,
            slug: `test-board-${n}`,
            createdBy: user.id,
            workspaceId: workspace.id,
          })),
        )
        .returning();
      const [sourceList, sameBoardList, otherBoardList] = await db
        .insert(lists)
        .values(
          [sourceBoard!, sourceBoard!, otherBoard!].map((board, index) => ({
            publicId: `testlist000${index}`,
            name: `List ${index}`,
            index,
            createdBy: user.id,
            boardId: board.id,
          })),
        )
        .returning();
      const [card] = await db
        .insert(cards)
        .values({
          publicId: "testcard0001",
          title: "Original",
          listId: sourceList!.id,
          createdBy: user.id,
          position: "a0",
        })
        .returning();

      if (blocker === "active timer") {
        await db.insert(timeTrackingActiveTimers).values({
          publicId: "testtimer001",
          userId: user.id,
          workspaceMemberId: member!.id,
          boardId: sourceBoard!.id,
          cardId: card!.id,
          startedAt: new Date(),
          startTimezone: "UTC",
        });
      } else {
        await db.insert(timeTrackingWorklogs).values({
          publicId: "testworklog1",
          boardId: sourceBoard!.id,
          cardId: card!.id,
          workspaceMemberId: member!.id,
          workDate: "2026-03-01",
          durationSeconds: 60,
          entryMethod: "manual",
          deletedAt: blocker === "deleted worklog" ? new Date() : null,
        });
      }

      await expect(
        cardRepo.reorder(db, {
          cardId: card!.id,
          newListId: otherBoardList!.id,
          slot: { index: 0 },
          updates: { title: "Changed" },
        }),
      ).rejects.toBeInstanceOf(cardRepo.CardMoveBlockedByTimeTrackingError);
      expect(
        await db.query.cards.findFirst({ where: eq(cards.id, card!.id) }),
      ).toMatchObject({
        listId: sourceList!.id,
        position: "a0",
        title: "Original",
      });

      await cardRepo.reorder(db, {
        cardId: card!.id,
        newListId: sameBoardList!.id,
        slot: { index: 0 },
        updates: { title: "Same board" },
      });
      expect(
        await db.query.cards.findFirst({ where: eq(cards.id, card!.id) }),
      ).toMatchObject({ listId: sameBoardList!.id, title: "Same board" });

      await expect(
        boardRepo.moveToWorkspace(
          db,
          sourceBoard!.id,
          otherWorkspace!.id,
          user.id,
        ),
      ).resolves.toEqual({ moved: false, reason: "time_tracking_data" });
      expect(
        await db.query.boards.findFirst({
          where: eq(boards.id, sourceBoard!.id),
        }),
      ).toMatchObject({ workspaceId: workspace.id });
    },
  );
});
