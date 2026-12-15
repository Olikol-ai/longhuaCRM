import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { JwtPayload } from '../auth/auth.service';
import { AckNotificationsDto } from './dto/ack-notifications.dto';
import { JourneyService } from './journey.service';

@Controller('journey')
@UseGuards(JwtAuthGuard, RolesGuard)
export class JourneyMeController {
  constructor(private readonly journey: JourneyService) {}

  @Get('me')
  @Roles('teacher', 'student')
  me(@CurrentUser() user: JwtPayload) {
    return this.journey.getMyProgress(user);
  }

  @Get('me/history')
  @Roles('teacher', 'student')
  async history(@CurrentUser() user: JwtPayload) {
    const progress = await this.journey.getMyProgress(user);
    if (progress.subjectType === 'teacher') {
      return {
        subjectType: 'teacher',
        historyMonths: progress.historyMonths,
        awards: progress.awards,
      };
    }
    return {
      subjectType: 'student',
      awards: progress.awards,
    };
  }

  @Post('me/ack-notifications')
  @Roles('teacher', 'student')
  ack(@CurrentUser() user: JwtPayload, @Body() body: AckNotificationsDto) {
    return this.journey.ackMyNotifications(user, body.awardIds);
  }
}
