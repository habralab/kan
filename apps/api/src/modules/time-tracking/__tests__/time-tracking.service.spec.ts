import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as timeTrackingRepo from "@kan/db/repository/timeTracking.repo";
import {
  assertBoardAccess,
  assertCanEdit,
  assertPermission,
  hasBoardAccess,
  hasPermission,
} from "@kan/server/utils/permissions";

import { db } from "../../../common/session.util.js";
import { TimeTrackingService } from "../time-tracking.service.js";

vi.mock("../../../common/session.util.js", () => ({ db: {} }));

vi.mock("@kan/db/repository/timeTracking.repo", () => ({
  TimeTrackingRepositoryError: class extends Error {
    constructor(public readonly code: string) {
      super(code);
    }
  },
  getBoardSettings: vi.fn(),
  updateBoardSettings: vi.fn(),
  getCardTimeTrackingContext: vi.fn(),
  getCardWorklogSummary: vi.fn(),
  getBoardCardTotals: vi.fn(),
  getTimeTrackingMemberOptions: vi.fn(),
  getBoardReportOptions: vi.fn(),
  getBoardWorklogSummary: vi.fn(),
  getBoardWorklogGroups: vi.fn(),
  listBoardWorklogs: vi.fn(),
  getActiveWorkspaceMemberForUser: vi.fn(),
  getWorklogContext: vi.fn(),
  getWorklogByPublicId: vi.fn(),
  listWorklogsByCard: vi.fn(),
  createManualWorklog: vi.fn(),
  updateWorklog: vi.fn(),
  deleteWorklog: vi.fn(),
  getActiveTimer: vi.fn(),
  startTimer: vi.fn(),
  stopTimer: vi.fn(),
  discardTimer: vi.fn(),
}));

vi.mock("@kan/server/utils/permissions", () => ({
  assertBoardAccess: vi.fn(),
  assertCanEdit: vi.fn(),
  assertPermission: vi.fn(),
  hasBoardAccess: vi.fn(() => Promise.resolve(true)),
  hasPermission: vi.fn(),
}));

const mockRepo = vi.mocked(timeTrackingRepo);
const mockAssertBoardAccess = vi.mocked(assertBoardAccess);
const mockAssertCanEdit = vi.mocked(assertCanEdit);
const mockAssertPermission = vi.mocked(assertPermission);
const mockHasPermission = vi.mocked(hasPermission);
const mockHasBoardAccess = vi.mocked(hasBoardAccess);

describe("TimeTrackingService", () => {
  const user = {
    id: "00000000-0000-0000-0000-000000000001",
    name: "Test User",
    email: "test@example.com",
  };
  const service = new TimeTrackingService();
  const cardContext = {
    cardId: 11,
    cardPublicId: "card12345678",
    boardPublicId: "board1234567",
    boardId: 10,
    boardType: "regular" as const,
    workspaceId: 42,
    isArchived: false,
    settingsEnabled: true,
    showEmailsToMembers: true,
  };
  const worklog = {
    id: 1,
    publicId: "worklog12345",
    workDate: "2026-09-01",
    durationSeconds: 3600,
    comment: "Reviewed migration",
    entryMethod: "manual" as const,
    timerStartedAt: null,
    timerStoppedAt: null,
    timerTimezone: null,
    rawElapsedSeconds: null,
    createdAt: new Date("2026-09-01T10:00:00Z"),
    updatedAt: null,
    deletedAt: null,
    workspaceMember: {
      publicId: "member123456",
      email: "test@example.com",
      status: "active" as const,
      deletedAt: null,
      userId: user.id,
      user: { name: "Test User", email: "test@example.com" },
      workspace: { showEmailsToMembers: true },
    },
    card: {
      publicId: "card12345678",
      title: "Migration",
      cardNumber: 10,
      deletedAt: null,
      list: { publicId: "list12345678", name: "Doing" },
    },
    createdByUser: { name: "Test User" },
    updatedByUser: null,
  };
  const inaccessibleTimer = {
    id: 1,
    publicId: "timer1234567",
    startedAt: new Date("2026-09-01T10:00:00Z"),
    startTimezone: "Europe/Lisbon",
    comment: "Sensitive card",
    workspaceMemberId: 7,
    memberUserId: user.id,
    memberStatus: "removed" as const,
    memberDeletedAt: null,
    workspaceId: 42,
    workspaceDeletedAt: null,
    boardId: 10,
    boardType: "regular" as const,
    cardPublicId: "card12345678",
    cardTitle: "Sensitive card",
    cardNumber: 10,
    cardDeletedAt: null,
    listDeletedAt: null,
    boardPublicId: "board1234567",
    boardName: "Private board",
    boardDeletedAt: null,
    workspacePublicId: "space1234567",
    workspaceName: "Private workspace",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertCanEdit.mockResolvedValue(undefined);
    mockAssertBoardAccess.mockResolvedValue(undefined);
    mockAssertPermission.mockResolvedValue(undefined);
    mockHasBoardAccess.mockResolvedValue(true);
    mockHasPermission.mockResolvedValue(false);
    mockRepo.getCardTimeTrackingContext.mockResolvedValue(cardContext);
    mockRepo.getActiveWorkspaceMemberForUser.mockResolvedValue({
      id: 7,
      publicId: "member123456",
    });
    mockRepo.getWorklogByPublicId.mockResolvedValue(worklog);
  });

  it("hides card time entries from a workspace member outside the board", async () => {
    mockAssertBoardAccess.mockRejectedValueOnce(new NotFoundException());

    await expect(
      service.listWorklogs(user.id, {
        limit: 25,
        cardPublicId: cardContext.cardPublicId,
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(mockAssertBoardAccess).toHaveBeenCalledWith(db, user.id, {
      id: cardContext.boardId,
      workspaceId: cardContext.workspaceId,
      type: "regular",
    });
    expect(mockRepo.listWorklogsByCard).not.toHaveBeenCalled();
  });

  it("hides board reports before reading totals", async () => {
    mockRepo.getBoardSettings.mockResolvedValue({
      boardId: 10,
      workspaceId: 42,
      type: "regular",
    } as never);
    mockAssertBoardAccess.mockRejectedValueOnce(new NotFoundException());

    await expect(
      service.getBoardCardTotals(user.id, {
        boardPublicId: cardContext.boardPublicId,
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(mockRepo.getBoardCardTotals).not.toHaveBeenCalled();
  });

  it("hides worklog mutations on boards the actor cannot access", async () => {
    mockRepo.getWorklogContext.mockResolvedValue({
      boardId: 10,
      boardType: "regular",
      workspaceId: 42,
      memberUserId: user.id,
      memberStatus: "active",
      memberDeletedAt: null,
      deletedAt: null,
    });
    mockAssertBoardAccess.mockRejectedValueOnce(new NotFoundException());

    await expect(
      service.updateWorklog(user.id, {
        worklogPublicId: worklog.publicId,
        durationSeconds: 60,
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(mockRepo.updateWorklog).not.toHaveBeenCalled();
  });

  it("creates an entry for the current member with worklog:create", async () => {
    mockRepo.createManualWorklog.mockResolvedValue({
      publicId: worklog.publicId,
    } as never);

    const result = await service.createWorklog(user.id, {
      cardPublicId: cardContext.cardPublicId,
      workDate: "2026-09-01",
      durationSeconds: 3600,
      comment: "  Reviewed migration  ",
    });

    expect(mockAssertPermission).toHaveBeenCalledWith(
      db,
      user.id,
      cardContext.workspaceId,
      "worklog:create",
    );
    expect(mockRepo.createManualWorklog).toHaveBeenCalledWith(db, {
      cardPublicId: cardContext.cardPublicId,
      workspaceMemberPublicId: "member123456",
      workDate: "2026-09-01",
      durationSeconds: 3600,
      comment: "Reviewed migration",
      actorUserId: user.id,
    });
    expect(result).not.toHaveProperty("id");
    expect(result.member).not.toHaveProperty("userId");
  });

  it("requires worklog:manage when creating for another member", async () => {
    mockRepo.createManualWorklog.mockResolvedValue({
      publicId: worklog.publicId,
    } as never);

    await service.createWorklog(user.id, {
      cardPublicId: cardContext.cardPublicId,
      workspaceMemberPublicId: "another12345",
      workDate: "2026-09-01",
      durationSeconds: 60,
    });

    expect(mockAssertPermission).toHaveBeenCalledWith(
      db,
      user.id,
      cardContext.workspaceId,
      "worklog:manage",
    );
  });

  it("does not start a timer without worklog:create", async () => {
    mockAssertPermission
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ForbiddenException());

    await expect(
      service.startTimer(user.id, {
        cardPublicId: cardContext.cardPublicId,
        timezone: "UTC",
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(mockRepo.startTimer).not.toHaveBeenCalled();
  });

  it("returns only recovery-safe fields for an inaccessible timer", async () => {
    mockRepo.getActiveTimer.mockResolvedValue(inaccessibleTimer);

    const result = await service.getActiveTimer(user.id);

    expect(result).toEqual({
      publicId: "timer1234567",
      startedAt: new Date("2026-09-01T10:00:00Z"),
      startTimezone: "Europe/Lisbon",
      inaccessible: true,
    });
    expect(mockHasPermission).not.toHaveBeenCalled();
  });

  it("stops an inaccessible timer without returning protected worklog data", async () => {
    mockRepo.getActiveTimer.mockResolvedValue(inaccessibleTimer);
    mockRepo.stopTimer.mockResolvedValue({
      stopped: true,
      worklog: { publicId: worklog.publicId },
    } as never);

    const result = await service.stopTimer(user.id);

    expect(result).toEqual({ stopped: true, worklog: null });
    expect(mockRepo.getWorklogByPublicId).not.toHaveBeenCalled();
    expect(mockHasPermission).not.toHaveBeenCalled();
  });

  it("allows an inaccessible timer to be discarded without permission checks", async () => {
    mockRepo.discardTimer.mockResolvedValue({ discarded: true });

    await expect(service.discardTimer(user.id)).resolves.toEqual({
      discarded: true,
    });
    expect(mockAssertPermission).not.toHaveBeenCalled();
    expect(mockHasPermission).not.toHaveBeenCalled();
  });
});
