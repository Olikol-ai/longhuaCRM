import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  RECEPTION_BOT_DESCRIPTION,
  RECEPTION_BOT_DISPLAY_NAME,
  RECEPTION_BOT_SHORT_DESCRIPTION,
} from './reception-copy';
import { ReceptionTelegramGateway } from './reception-telegram.gateway';
import { ReceptionUpdateHandler } from './reception-update.handler';

@Injectable()
export class ReceptionTelegramLifecycleService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ReceptionTelegramLifecycleService.name);
  private polling = false;
  private offset = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly gateway: ReceptionTelegramGateway,
    private readonly handler: ReceptionUpdateHandler,
  ) {}

  async onModuleInit(): Promise<void> {
    const enabled = this.config.get<boolean>('receptionTelegram.enabled') ?? true;
    if (!enabled) {
      this.logger.log('Longhua Reception bot disabled (LONGHUA_RECEPTION_ENABLED=false)');
      return;
    }
    if (!this.gateway.isConfigured()) {
      this.logger.warn(
        'LONGHUA studio bot token is not set — studio bot idle; CRM Telegram bot unaffected',
      );
      return;
    }

    const mode = this.config.get<string>('receptionTelegram.mode') ?? 'webhook';
    await this.syncPublicProfile();
    await this.gateway.setMyCommands([
      { command: 'start', description: 'Начать / заявка' },
      { command: 'inbox', description: 'Входящие (только администратор)' },
    ]);

    if (mode === 'polling') {
      await this.gateway.deleteWebhook(false);
      this.polling = true;
      this.logger.log('Longhua Reception bot: polling mode');
      this.schedulePoll();
      return;
    }

    const webhookUrl = (this.config.get<string>('receptionTelegram.webhookUrl') ?? '').trim();
    const secret = (this.config.get<string>('receptionTelegram.webhookSecret') ?? '').trim();
    if (!webhookUrl) {
      this.logger.warn(
        'LONGHUA_RECEPTION_WEBHOOK_URL is empty — reception bot not registering webhook',
      );
      return;
    }
    const result = await this.gateway.setWebhook(webhookUrl, secret || undefined);
    if (!result.ok) {
      this.logger.error(
        `Reception setWebhook failed: ${result.error || result.description || 'unknown'}`,
      );
      return;
    }
    this.logger.log('Longhua Reception bot: webhook registered');
  }

  onModuleDestroy(): void {
    this.polling = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Best-effort Bot API profile sync (name / description / short description). */
  private async syncPublicProfile(): Promise<void> {
    const steps: Array<[string, Promise<{ ok?: boolean; description?: string; error?: string }>]> = [
      ['setMyName', this.gateway.setMyName(RECEPTION_BOT_DISPLAY_NAME)],
      ['setMyDescription', this.gateway.setMyDescription(RECEPTION_BOT_DESCRIPTION)],
      [
        'setMyShortDescription',
        this.gateway.setMyShortDescription(RECEPTION_BOT_SHORT_DESCRIPTION),
      ],
    ];
    for (const [method, promise] of steps) {
      try {
        const result = await promise;
        if (!result.ok) {
          this.logger.warn(
            `Reception ${method} failed: ${result.error || result.description || 'unknown'}`,
          );
        }
      } catch (error) {
        this.logger.warn(`Reception ${method} error: ${(error as Error).message}`);
      }
    }
  }

  private schedulePoll(): void {
    if (!this.polling) return;
    this.timer = setTimeout(() => {
      void this.pollOnce();
    }, 300);
  }

  private async pollOnce(): Promise<void> {
    if (!this.polling) return;
    try {
      const result = await this.gateway.getUpdates(this.offset || undefined, 25);
      if (result.ok && Array.isArray(result.result)) {
        for (const update of result.result as Array<Record<string, unknown>>) {
          const id = Number(update.update_id ?? 0);
          if (id >= this.offset) this.offset = id + 1;
          await this.handler.handleUpdate(update);
        }
      }
    } catch (error) {
      this.logger.warn(`Reception poll error: ${(error as Error).message}`);
    }
    this.schedulePoll();
  }
}
