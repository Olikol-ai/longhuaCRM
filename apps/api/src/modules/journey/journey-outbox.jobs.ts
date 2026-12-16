import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { JourneyNotifyService } from './journey-notify.service';

/**
 * Automatic Journey Telegram outbox drain.
 * Uses the shared CRM TelegramService / TELEGRAM_BOT_TOKEN — never the Reception bot.
 */
@Injectable()
export class JourneyOutboxJobsService {
  private readonly logger = new Logger(JourneyOutboxJobsService.name);
  private running = false;

  constructor(private readonly notify: JourneyNotifyService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async drainOutbox(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const settled = await this.notify.settleHistoricalPending(100);
      if (settled > 0) {
        this.logger.log(`Settled ${settled} historical Journey outbox row(s)`);
      }
      const processed = await this.notify.processPending(40);
      if (processed > 0) {
        this.logger.log(`Processed ${processed} Journey outbox row(s)`);
      }
    } catch (error) {
      this.logger.warn(
        `Journey outbox cron failed: ${(error as Error).message}`,
      );
    } finally {
      this.running = false;
    }
  }
}
