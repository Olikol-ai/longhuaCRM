import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ReceptionInquiryService } from './reception-inquiry.service';
import { ReceptionTelegramGateway } from './reception-telegram.gateway';

@Controller('reception')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class ReceptionCrmController {
  constructor(
    private readonly inquiries: ReceptionInquiryService,
    private readonly gateway: ReceptionTelegramGateway,
  ) {}

  @Get('inquiries')
  async list(
    @Query('status') status?: string,
    @Query('page') page?: string,
  ) {
    const filter = (status || 'new').trim() || 'new';
    const pageNum = Math.max(0, Number(page) || 0);
    const { rows, total } = await this.inquiries.listInquiries({
      filter,
      page: pageNum,
      pageSize: 20,
    });
    return {
      total,
      page: pageNum,
      items: rows,
    };
  }

  @Get('inquiries/:id')
  async detail(@Param('id') id: string) {
    const inquiry = await this.inquiries.findInquiryById(id);
    if (!inquiry) {
      return { inquiry: null, dialog: null, messages: [] };
    }
    const dialog = await this.inquiries.ensureDialog(inquiry);
    const messages = await this.inquiries.listDialogMessages(dialog.id, 100);
    return { inquiry, dialog, messages };
  }

  /** Health of reception bot config for admin UI (no secrets). */
  @Get('bot-status')
  async botStatus() {
    const configured = this.gateway.isConfigured();
    if (!configured) {
      return { configured: false, bot: null };
    }
    const me = await this.gateway.getMe();
    const result = (me.result ?? null) as { username?: string; first_name?: string } | null;
    return {
      configured: true,
      ok: me.ok === true,
      username: result?.username ?? null,
      firstName: result?.first_name ?? null,
    };
  }
}
