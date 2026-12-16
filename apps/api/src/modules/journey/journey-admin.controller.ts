import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { JwtPayload } from '../auth/auth.service';
import { ManualAwardDto } from './dto/manual-award.dto';
import { CreateOfficeVisitDto } from './dto/office-visit.dto';
import { UpdateJourneyTitleDto } from './dto/update-journey-title.dto';
import { JourneyService } from './journey.service';

@Controller('journey/admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class JourneyAdminController {
  constructor(private readonly journey: JourneyService) {}

  @Get('overview')
  overview() {
    return this.journey.adminOverview();
  }

  @Get('teachers/:id')
  teacher(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.journey.getTeacherProgress(user, id);
  }

  @Get('students/:id')
  student(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.journey.getStudentProgress(user, id);
  }

  @Post('manual-award')
  manualAward(@CurrentUser() user: JwtPayload, @Body() body: ManualAwardDto) {
    return this.journey.grantManual(user, body);
  }

  @Get('titles')
  titles() {
    return this.journey.listTitles();
  }

  @Patch('titles/:code')
  updateTitle(@Param('code') code: string, @Body() body: UpdateJourneyTitleDto) {
    return this.journey.updateTitle(code, body);
  }

  @Post('backfill')
  backfill(@Query('dryRun') dryRun?: string) {
    const isDry =
      dryRun === undefined ||
      dryRun === '' ||
      dryRun === '1' ||
      dryRun === 'true';
    return this.journey.runBackfill(isDry);
  }

  @Post('office-visits')
  createOfficeVisit(
    @CurrentUser() user: JwtPayload,
    @Body() body: CreateOfficeVisitDto,
  ) {
    return this.journey.recordOfficeVisit(user, body);
  }

  @Get('office-visits')
  listOfficeVisits(@Query('limit') limit?: string) {
    const n = limit ? Number(limit) : 50;
    return this.journey.listOfficeVisits(Number.isFinite(n) ? n : 50);
  }

  @Get('outbox')
  listOutbox(@Query('limit') limit?: string) {
    const n = limit ? Number(limit) : 50;
    return this.journey.listOutbox(Number.isFinite(n) ? n : 50);
  }

  @Post('outbox/process')
  processOutbox(@Query('limit') limit?: string) {
    const n = limit ? Number(limit) : 20;
    return this.journey.processOutbox(Number.isFinite(n) ? n : 20).then(
      (processed) => ({ processed }),
    );
  }
}
