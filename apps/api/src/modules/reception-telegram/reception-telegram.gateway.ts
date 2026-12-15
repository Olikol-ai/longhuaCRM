import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream, existsSync } from 'fs';
import { join } from 'path';
import { createTimeoutSignal } from '../../common/http/fetch-with-timeout';

export type ReceptionReplyMarkup =
  | { inline_keyboard: Array<Array<{ text: string; callback_data?: string; url?: string }>> }
  | {
      keyboard: Array<Array<{ text: string; request_contact?: boolean }>>;
      resize_keyboard?: boolean;
      one_time_keyboard?: boolean;
    }
  | { remove_keyboard: true };

export type ReceptionApiResult = {
  ok: boolean;
  error?: string;
  description?: string;
  result?: unknown;
};

@Injectable()
export class ReceptionTelegramGateway {
  private readonly logger = new Logger(ReceptionTelegramGateway.name);

  constructor(private readonly config: ConfigService) {}

  getBotToken(): string | null {
    const token = (this.config.get<string>('receptionTelegram.botToken') ?? '').trim();
    return token || null;
  }

  isConfigured(): boolean {
    return Boolean(this.getBotToken());
  }

  private async call(
    method: string,
    body?: Record<string, unknown>,
    options?: { timeoutMs?: number },
  ): Promise<ReceptionApiResult> {
    const botToken = this.getBotToken();
    if (!botToken) {
      return { ok: false, error: 'LONGHUA_RECEPTION_BOT_TOKEN not set' };
    }
    const timeoutMs = options?.timeoutMs ?? 15_000;
    const signal = createTimeoutSignal(timeoutMs);
    try {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal,
      });
      return (await res.json()) as ReceptionApiResult;
    } catch (error) {
      const message = (error as Error).message || 'Telegram request failed';
      this.logger.error(`Reception Telegram ${method} failed: ${message}`);
      return { ok: false, error: message };
    }
  }

  sendMessage(
    chatId: string | number,
    text: string,
    options?: { replyMarkup?: ReceptionReplyMarkup; parseMode?: 'HTML' },
  ): Promise<ReceptionApiResult> {
    const payload: Record<string, unknown> = { chat_id: chatId, text };
    if (options?.replyMarkup) payload.reply_markup = options.replyMarkup;
    if (options?.parseMode) payload.parse_mode = options.parseMode;
    return this.call('sendMessage', payload);
  }

  editMessageText(
    chatId: string | number,
    messageId: number,
    text: string,
    options?: { replyMarkup?: ReceptionReplyMarkup },
  ): Promise<ReceptionApiResult> {
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      message_id: messageId,
      text,
    };
    if (options?.replyMarkup) payload.reply_markup = options.replyMarkup;
    return this.call('editMessageText', payload);
  }

  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<ReceptionApiResult> {
    return this.call('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      text: text || undefined,
    });
  }

  getMe(): Promise<ReceptionApiResult> {
    return this.call('getMe');
  }

  getWebhookInfo(): Promise<ReceptionApiResult> {
    return this.call('getWebhookInfo');
  }

  setWebhook(url: string, secretToken?: string): Promise<ReceptionApiResult> {
    const payload: Record<string, unknown> = {
      url,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: false,
    };
    if (secretToken) payload.secret_token = secretToken;
    return this.call('setWebhook', payload);
  }

  deleteWebhook(dropPendingUpdates = false): Promise<ReceptionApiResult> {
    return this.call('deleteWebhook', { drop_pending_updates: dropPendingUpdates });
  }

  getUpdates(offset?: number, timeoutSeconds = 25): Promise<ReceptionApiResult> {
    return this.call(
      'getUpdates',
      {
        offset,
        timeout: timeoutSeconds,
        allowed_updates: ['message', 'callback_query'],
      },
      { timeoutMs: (timeoutSeconds + 15) * 1000 },
    );
  }

  setMyCommands(
    commands: Array<{ command: string; description: string }>,
  ): Promise<ReceptionApiResult> {
    return this.call('setMyCommands', { commands });
  }

  setMyName(name: string): Promise<ReceptionApiResult> {
    return this.call('setMyName', { name });
  }

  getMyName(): Promise<ReceptionApiResult> {
    return this.call('getMyName');
  }

  setMyDescription(description: string): Promise<ReceptionApiResult> {
    return this.call('setMyDescription', { description });
  }

  getMyDescription(): Promise<ReceptionApiResult> {
    return this.call('getMyDescription');
  }

  setMyShortDescription(shortDescription: string): Promise<ReceptionApiResult> {
    return this.call('setMyShortDescription', { short_description: shortDescription });
  }

  getMyShortDescription(): Promise<ReceptionApiResult> {
    return this.call('getMyShortDescription');
  }

  /**
   * Welcome art for Reception bot /start (client + admin).
   * Prefer brand welcome JPG; fall back to CRM icon PNG; then caption-only text.
   */
  async sendWelcomePhoto(chatId: string | number, caption: string): Promise<ReceptionApiResult> {
    const botToken = this.getBotToken();
    if (!botToken) {
      return { ok: false, error: 'LONGHUA_RECEPTION_BOT_TOKEN not set' };
    }
    const candidates = [
      join(process.cwd(), 'public/brand/reception-welcome.jpg'),
      join(process.cwd(), '../../public/brand/reception-welcome.jpg'),
      join(__dirname, '../../../../../public/brand/reception-welcome.jpg'),
      join(process.cwd(), 'assets/reception/reception-welcome.jpg'),
      join(__dirname, '../../../assets/reception/reception-welcome.jpg'),
      '/opt/longhuaCRM/public/brand/reception-welcome.jpg',
      '/opt/longhuaCRM/apps/api/assets/reception/reception-welcome.jpg',
      join(process.cwd(), 'public/icons/icon-512.png'),
      '/opt/longhuaCRM/public/icons/icon-512.png',
    ];
    const imagePath = candidates.find((path) => existsSync(path));
    if (!imagePath) {
      return this.sendMessage(chatId, caption);
    }

    const isJpeg = imagePath.toLowerCase().endsWith('.jpg') || imagePath.toLowerCase().endsWith('.jpeg');
    const filename = isJpeg ? 'reception-welcome.jpg' : 'longhua-logo.png';
    const mime = isJpeg ? 'image/jpeg' : 'image/png';

    try {
      const form = new FormData();
      form.append('chat_id', String(chatId));
      // Telegram caption limit is 1024; keep welcome short.
      form.append('caption', caption.slice(0, 1024));
      const blob = await this.fileToBlob(imagePath, mime);
      form.append('photo', blob, filename);
      const res = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
        method: 'POST',
        body: form,
        signal: createTimeoutSignal(20_000),
      });
      return (await res.json()) as ReceptionApiResult;
    } catch (error) {
      this.logger.warn(`sendWelcomePhoto failed: ${(error as Error).message}`);
      return this.sendMessage(chatId, caption);
    }
  }

  private async fileToBlob(path: string, mimeType: string): Promise<Blob> {
    const stream = createReadStream(path);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return new Blob([Buffer.concat(chunks)], { type: mimeType });
  }
}
