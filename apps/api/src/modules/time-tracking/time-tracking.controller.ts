import type { Response } from "express";
import {
  Body,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Res,
} from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiParam } from "@nestjs/swagger";
import { ZodResponse } from "nestjs-zod";

import type { User } from "../../common/interfaces/user.interface.js";
import { AuthenticatedController } from "../../common/decorators/authenticated-controller.decorator.js";
import { CurrentUser } from "../../common/decorators/current-user.decorator.js";
import { toJson } from "../../common/to-json.util.js";
import {
  CreateWorklogInputDto,
  CreateWorklogResponseDto,
  DeleteWorklogResponseDto,
  DiscardTimerResponseDto,
  GetActiveTimerResponseDto,
  GetBoardCardTotalsResponseDto,
  GetCardSummaryInputDto,
  GetCardSummaryResponseDto,
  GetMemberOptionsResponseDto,
  GetReportOptionsResponseDto,
  GetReportSummaryInputDto,
  GetReportSummaryResponseDto,
  GetSettingsResponseDto,
  ListReportWorklogsInputDto,
  ListReportWorklogsResponseDto,
  ListWorklogsInputDto,
  ListWorklogsResponseDto,
  StartTimerInputDto,
  StartTimerResponseDto,
  StopTimerResponseDto,
  TimeTrackingBoardParamsDto,
  TimeTrackingCardParamsDto,
  TimeTrackingWorklogParamsDto,
  UpdateSettingsInputDto,
  UpdateSettingsResponseDto,
  UpdateWorklogInputDto,
  UpdateWorklogResponseDto,
} from "./dto/time-tracking.dto.js";
import { TimeTrackingService } from "./time-tracking.service.js";

@AuthenticatedController("Time Tracking", "")
export class TimeTrackingController {
  constructor(private readonly timeTrackingService: TimeTrackingService) {}

  @Get("boards/:boardPublicId/time-tracking/settings")
  @ApiOperation({
    operationId: "timeTrackingGetSettings",
    summary: "Get board time tracking settings",
  })
  @ApiParam({ name: "boardPublicId" })
  @ZodResponse({ status: 200, type: GetSettingsResponseDto })
  async getSettings(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingBoardParamsDto,
  ) {
    return toJson(await this.timeTrackingService.getSettings(user.id, params));
  }

  @Put("boards/:boardPublicId/time-tracking/settings")
  @ApiOperation({
    operationId: "timeTrackingUpdateSettings",
    summary: "Update board time tracking settings",
  })
  @ApiParam({ name: "boardPublicId" })
  @ZodResponse({ status: 200, type: UpdateSettingsResponseDto })
  async updateSettings(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingBoardParamsDto,
    @Body() input: UpdateSettingsInputDto,
  ) {
    return toJson(
      await this.timeTrackingService.updateSettings(user.id, {
        ...input,
        ...params,
      }),
    );
  }

  @Get("cards/:cardPublicId/time-tracking/worklogs")
  @ApiOperation({
    operationId: "timeTrackingListWorklogs",
    summary: "List time entries for a card",
  })
  @ApiParam({ name: "cardPublicId" })
  @ZodResponse({ status: 200, type: ListWorklogsResponseDto })
  async listWorklogs(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingCardParamsDto,
    @Query() input: ListWorklogsInputDto,
  ) {
    return toJson(
      await this.timeTrackingService.listWorklogs(user.id, {
        ...input,
        ...params,
      }),
    );
  }

  @Get("cards/:cardPublicId/time-tracking/summary")
  @ApiOperation({
    operationId: "timeTrackingGetCardSummary",
    summary: "Get time tracking summary for a card",
  })
  @ApiParam({ name: "cardPublicId" })
  @ZodResponse({ status: 200, type: GetCardSummaryResponseDto })
  async getCardSummary(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingCardParamsDto,
    @Query() input: GetCardSummaryInputDto,
  ) {
    return toJson(
      await this.timeTrackingService.getCardSummary(user.id, {
        ...input,
        ...params,
      }),
    );
  }

  @Get("boards/:boardPublicId/time-tracking/card-totals")
  @ApiOperation({
    operationId: "timeTrackingGetBoardCardTotals",
    summary: "Get persisted time totals for board cards",
  })
  @ApiParam({ name: "boardPublicId" })
  @ZodResponse({ status: 200, type: GetBoardCardTotalsResponseDto })
  async getBoardCardTotals(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingBoardParamsDto,
  ) {
    return toJson(
      await this.timeTrackingService.getBoardCardTotals(user.id, params),
    );
  }

  @Get("cards/:cardPublicId/time-tracking/members")
  @ApiOperation({
    operationId: "timeTrackingGetMemberOptions",
    summary: "List members available for time entries",
  })
  @ApiParam({ name: "cardPublicId" })
  @ZodResponse({ status: 200, type: GetMemberOptionsResponseDto })
  async getMemberOptions(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingCardParamsDto,
  ) {
    return toJson(
      await this.timeTrackingService.getMemberOptions(user.id, params),
    );
  }

  @Get("boards/:boardPublicId/time-tracking/report/options")
  @ApiOperation({
    operationId: "timeTrackingGetReportOptions",
    summary: "Get board time report filter options",
  })
  @ApiParam({ name: "boardPublicId" })
  @ZodResponse({ status: 200, type: GetReportOptionsResponseDto })
  async getReportOptions(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingBoardParamsDto,
  ) {
    return toJson(
      await this.timeTrackingService.getReportOptions(user.id, params),
    );
  }

  @Get("boards/:boardPublicId/time-tracking/report/summary")
  @ApiOperation({
    operationId: "timeTrackingGetReportSummary",
    summary: "Get board time report summary",
  })
  @ApiParam({ name: "boardPublicId" })
  @ZodResponse({ status: 200, type: GetReportSummaryResponseDto })
  async getReportSummary(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingBoardParamsDto,
    @Query() input: GetReportSummaryInputDto,
  ) {
    return toJson(
      await this.timeTrackingService.getReportSummary(user.id, {
        ...input,
        ...params,
      }),
    );
  }

  @Get("boards/:boardPublicId/time-tracking/report/worklogs")
  @ApiOperation({
    operationId: "timeTrackingListReportWorklogs",
    summary: "List board time report entries",
  })
  @ApiParam({ name: "boardPublicId" })
  @ZodResponse({ status: 200, type: ListReportWorklogsResponseDto })
  async listReportWorklogs(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingBoardParamsDto,
    @Query() input: ListReportWorklogsInputDto,
  ) {
    return toJson(
      await this.timeTrackingService.listReportWorklogs(user.id, {
        ...input,
        ...params,
      }),
    );
  }

  @Post("cards/:cardPublicId/time-tracking/worklogs")
  @HttpCode(200)
  @ApiOperation({
    operationId: "timeTrackingCreateWorklog",
    summary: "Create a manual time entry",
  })
  @ApiParam({ name: "cardPublicId" })
  @ZodResponse({ status: 200, type: CreateWorklogResponseDto })
  async createWorklog(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingCardParamsDto,
    @Body() input: CreateWorklogInputDto,
  ) {
    return toJson(
      await this.timeTrackingService.createWorklog(user.id, {
        ...input,
        ...params,
      }),
    );
  }

  @Put("time-tracking/worklogs/:worklogPublicId")
  @ApiOperation({
    operationId: "timeTrackingUpdateWorklog",
    summary: "Update a time entry",
  })
  @ApiParam({ name: "worklogPublicId" })
  @ZodResponse({ status: 200, type: UpdateWorklogResponseDto })
  async updateWorklog(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingWorklogParamsDto,
    @Body() input: UpdateWorklogInputDto,
  ) {
    return toJson(
      await this.timeTrackingService.updateWorklog(user.id, {
        ...input,
        ...params,
      }),
    );
  }

  @Delete("time-tracking/worklogs/:worklogPublicId")
  @ApiOperation({
    operationId: "timeTrackingDeleteWorklog",
    summary: "Delete a time entry",
  })
  @ApiParam({ name: "worklogPublicId" })
  @ZodResponse({ status: 200, type: DeleteWorklogResponseDto })
  async deleteWorklog(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingWorklogParamsDto,
  ) {
    return toJson(
      await this.timeTrackingService.deleteWorklog(user.id, params),
    );
  }

  @Get("time-tracking/timer")
  @ApiOperation({
    operationId: "timeTrackingGetActiveTimer",
    summary: "Get the current user's active timer",
  })
  @ApiOkResponse({ type: GetActiveTimerResponseDto })
  async getActiveTimer(@CurrentUser() user: User, @Res() response: Response) {
    response.json(
      GetActiveTimerResponseDto.schema.parse(
        toJson(await this.timeTrackingService.getActiveTimer(user.id)),
      ),
    );
  }

  @Post("cards/:cardPublicId/time-tracking/timer")
  @HttpCode(200)
  @ApiOperation({
    operationId: "timeTrackingStartTimer",
    summary: "Start a timer for a card",
  })
  @ApiParam({ name: "cardPublicId" })
  @ZodResponse({ status: 200, type: StartTimerResponseDto })
  async startTimer(
    @CurrentUser() user: User,
    @Param() params: TimeTrackingCardParamsDto,
    @Body() input: StartTimerInputDto,
  ) {
    return toJson(
      await this.timeTrackingService.startTimer(user.id, {
        ...input,
        ...params,
      }),
    );
  }

  @Post("time-tracking/timer/stop")
  @HttpCode(200)
  @ApiOperation({
    operationId: "timeTrackingStopTimer",
    summary: "Stop the current user's active timer",
  })
  @ZodResponse({ status: 200, type: StopTimerResponseDto })
  async stopTimer(@CurrentUser() user: User) {
    return toJson(await this.timeTrackingService.stopTimer(user.id));
  }

  @Delete("time-tracking/timer")
  @ApiOperation({
    operationId: "timeTrackingDiscardTimer",
    summary: "Discard the current user's active timer",
  })
  @ZodResponse({ status: 200, type: DiscardTimerResponseDto })
  async discardTimer(@CurrentUser() user: User) {
    return toJson(await this.timeTrackingService.discardTimer(user.id));
  }
}
