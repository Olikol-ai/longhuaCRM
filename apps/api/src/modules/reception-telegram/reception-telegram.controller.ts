import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Logger,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReceptionTelegramGateway } from './reception-telegram.gateway';
import { ReceptionUpdateHandler } from './reception-update.handler';

@Controller('reception-telegram')
export class ReceptionTelegramController {
  private readonly logger = new Logger(ReceptionTelegramController.name);

  constructor(
    private readonly config: ConfigService,
    private readonly gateway: ReceptionTelegramGateway,
    private readonly handler: ReceptionUpdateHandler,
  ) {}

  @Post('webhook')
  @HttpCode(200)
  async webhook(
    @Body() body: Record<string, unknown>,
    @Headers('x-telegram-bot-api-secret-token') secretToken?: string,
  ): Promise<{ ok: true }> {
    if (!this.gateway.isConfigured()) {
      this.logger.warn('Reception webhook called but bot token is not configured');
      return { ok: true };
    }

    const expected = (this.config.get<string>('receptionTelegram.webhookSecret') ?? '').trim();
    if (expected && secretToken !== expected) {
      throw new UnauthorizedException('Invalid Reception webhook secret');
    }

    try {
      await this.handler.handleUpdate(body);
    } catch (error) {
      this.logger.error(
        `Reception update failed: ${(error as Error).message}`,
        (error as Error).stack,
      );
    }
    return { ok: true };
  }
}
