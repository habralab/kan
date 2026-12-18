import { Module } from "@nestjs/common";

import { TimeTrackingExportController } from "./time-tracking-export.controller.js";
import { TimeTrackingController } from "./time-tracking.controller.js";
import { TimeTrackingService } from "./time-tracking.service.js";

@Module({
  controllers: [TimeTrackingController, TimeTrackingExportController],
  providers: [TimeTrackingService],
})
export class TimeTrackingModule {}
