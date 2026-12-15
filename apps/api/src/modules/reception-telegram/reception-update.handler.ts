import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReceptionInquiryService } from './reception-inquiry.service';
import { ReceptionTelegramGateway } from './reception-telegram.gateway';
import {
  FORMAT_OPTIONS,
  LEVEL_OPTIONS,
  RECEPTION_FORM_SUCCESS,
  RECEPTION_MENU_CLIENT,
  RECEPTION_SOURCE_DEFAULT,
  RECEPTION_SOURCE_YANDEX,
  RECEPTION_WELCOME,
  TYPE_OPTIONS,
} from './reception-copy';
import {
  RECEPTION_ADMIN_EMPTY,
  RECEPTION_ADMIN_HELP,
  RECEPTION_ADMIN_MENU_INTRO,
  adminStatusLabel,
} from './reception-admin-copy';
import type { ReceptionInquiryStatus } from './entities/reception-inquiry.entity';

type TgUser = { id?: number; username?: string; first_name?: string };
type TgChat = { id?: number };
type TgPhotoSize = { file_id?: string };
type TgMessage = {
  message_id?: number;
  text?: string;
  caption?: string;
  chat?: TgChat;
  from?: TgUser;
  contact?: { phone_number?: string; user_id?: number };
  photo?: TgPhotoSize[];
  document?: { file_id?: string };
  voice?: { file_id?: string };
  reply_to_message?: { message_id?: number };
};
type TgCallback = {
  id?: string;
  data?: string;
  from?: TgUser;
  message?: TgMessage;
};

const PAGE_SIZE = 5;
const CLIENT_MSG_WINDOW_MS = 60_000;
const CLIENT_MSG_LIMIT = 20;

@Injectable()
export class ReceptionUpdateHandler {
  private readonly logger = new Logger(ReceptionUpdateHandler.name);
  private readonly recentUpdateIds = new Set<number>();
  private readonly clientMessageBuckets = new Map<string, number[]>();

  constructor(
    private readonly gateway: ReceptionTelegramGateway,
    private readonly inquiries: ReceptionInquiryService,
    private readonly config: ConfigService,
  ) {}

  private allowClientMessage(userId: string): boolean {
    const now = Date.now();
    const prev = this.clientMessageBuckets.get(userId) ?? [];
    const recent = prev.filter((ts) => now - ts < CLIENT_MSG_WINDOW_MS);
    if (recent.length >= CLIENT_MSG_LIMIT) {
      this.clientMessageBuckets.set(userId, recent);
      return false;
    }
    recent.push(now);
    this.clientMessageBuckets.set(userId, recent);
    return true;
  }

  private adminIds(): Set<string> {
    const raw = this.config.get<string>('receptionTelegram.adminTelegramIds') ?? '';
    return new Set(
      raw
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
    );
  }

  private isAdmin(telegramUserId: string): boolean {
    return this.adminIds().has(telegramUserId);
  }

  async handleUpdate(update: Record<string, unknown>): Promise<void> {
    const updateId = Number(update.update_id ?? 0);
    if (updateId && this.recentUpdateIds.has(updateId)) {
      return;
    }
    if (updateId) {
      this.recentUpdateIds.add(updateId);
      if (this.recentUpdateIds.size > 2000) {
        const first = this.recentUpdateIds.values().next().value;
        if (first != null) this.recentUpdateIds.delete(first);
      }
    }

    if (update.callback_query) {
      await this.handleCallback(update.callback_query as TgCallback);
      return;
    }
    if (update.message) {
      await this.handleMessage(update.message as TgMessage);
    }
  }

  private async handleMessage(message: TgMessage): Promise<void> {
    const chatId = String(message.chat?.id ?? '');
    const userId = String(message.from?.id ?? '');
    if (!chatId || !userId) return;

    if (this.isAdmin(userId)) {
      await this.handleAdminMessage(message, userId, chatId);
      return;
    }
    await this.handleClientMessage(message, userId, chatId);
  }

  private async handleClientMessage(
    message: TgMessage,
    userId: string,
    chatId: string,
  ): Promise<void> {
    const text = String(message.text ?? '').trim();
    if (!text.startsWith('/start') && !this.allowClientMessage(userId)) {
      await this.gateway.sendMessage(
        chatId,
        'Слишком много сообщений. Подождите минуту и попробуйте снова.',
      );
      return;
    }
    const session = await this.inquiries.getOrCreateClientSession({
      telegramUserId: userId,
      telegramChatId: chatId,
      telegramUsername: message.from?.username ?? null,
    });

    if (text.startsWith('/start')) {
      const payload = text.slice('/start'.length).trim();
      this.applyStartAttribution(session, payload);
      session.step = 'idle';
      await this.inquiries.saveClientSession(session);
      await this.gateway.sendWelcomePhoto(chatId, RECEPTION_WELCOME);
      await this.gateway.sendMessage(chatId, 'Выберите действие:', {
        replyMarkup: {
          inline_keyboard: [
            [{ text: RECEPTION_MENU_CLIENT.startForm, callback_data: 'c:form' }],
            [
              {
                text: RECEPTION_MENU_CLIENT.contactAdmin,
                callback_data: 'c:chat',
              },
            ],
          ],
        },
      });
      return;
    }

    if (session.step === 'name') {
      if (!text) {
        await this.gateway.sendMessage(chatId, 'Пожалуйста, напишите ваше имя.');
        return;
      }
      session.draftName = text.slice(0, 255);
      session.step = 'phone';
      await this.inquiries.saveClientSession(session);
      await this.askPhone(chatId);
      return;
    }

    if (session.step === 'phone') {
      const phone =
        message.contact?.phone_number ||
        (text.match(/\+?\d[\d\s()-]{6,}/)?.[0] ?? '');
      if (!phone && text !== RECEPTION_MENU_CLIENT.skipComment) {
        await this.gateway.sendMessage(
          chatId,
          'Отправьте номер телефона кнопкой ниже или напишите его текстом.',
          {
            replyMarkup: {
              keyboard: [
                [{ text: '📱 Поделиться контактом', request_contact: true }],
                [{ text: RECEPTION_MENU_CLIENT.back }],
              ],
              resize_keyboard: true,
              one_time_keyboard: true,
            },
          },
        );
        return;
      }
      if (text === RECEPTION_MENU_CLIENT.back) {
        session.step = 'name';
        await this.inquiries.saveClientSession(session);
        await this.gateway.sendMessage(chatId, 'Как вас зовут?', {
          replyMarkup: { remove_keyboard: true },
        });
        return;
      }
      session.draftPhone = String(phone).slice(0, 64) || null;
      session.step = 'level';
      await this.inquiries.saveClientSession(session);
      await this.askLevel(chatId);
      return;
    }

    if (session.step === 'comment') {
      if (text === RECEPTION_MENU_CLIENT.back) {
        session.step = 'type';
        await this.inquiries.saveClientSession(session);
        await this.askType(chatId);
        return;
      }
      if (text !== RECEPTION_MENU_CLIENT.skipComment) {
        session.draftComment = text.slice(0, 2000);
      }
      await this.finishForm(session, chatId);
      return;
    }

    if (session.step === 'chatting' || session.step === 'idle') {
      if (message.photo || message.document || message.voice) {
        const dialog = await this.inquiries.findOpenDialogForUser(userId);
        if (!dialog) {
          await this.gateway.sendMessage(
            chatId,
            'Сначала оставьте заявку или нажмите «Связаться с администратором».',
            {
              replyMarkup: {
                inline_keyboard: [
                  [{ text: RECEPTION_MENU_CLIENT.startForm, callback_data: 'c:form' }],
                  [{ text: RECEPTION_MENU_CLIENT.contactAdmin, callback_data: 'c:chat' }],
                ],
              },
            },
          );
          return;
        }
        const contentType = message.photo
          ? 'photo'
          : message.document
            ? 'document'
            : 'voice';
        const photoId =
          Array.isArray(message.photo) && message.photo.length > 0
            ? message.photo[message.photo.length - 1]?.file_id ?? null
            : null;
        await this.inquiries.addMessage({
          dialogId: dialog.id,
          direction: 'inbound_client',
          contentType,
          text: message.caption || `[${contentType}]`,
          fileId:
            photoId ||
            message.document?.file_id ||
            message.voice?.file_id ||
            null,
          telegramMessageId: message.message_id ?? null,
          senderTelegramId: userId,
        });
        await this.inquiries.setInquiryStatus(dialog.inquiryId, 'awaiting_reply');
        await this.notifyAdminsNewClientMessage(dialog.id, contentType, message.caption || null);
        await this.gateway.sendMessage(chatId, 'Сообщение передано администратору.');
        return;
      }

      if (!text) return;
      const dialog = await this.inquiries.findOpenDialogForUser(userId);
      if (!dialog) {
        await this.gateway.sendMessage(
          chatId,
          'Чтобы написать администратору, нажмите кнопку ниже или заполните заявку.',
          {
            replyMarkup: {
              inline_keyboard: [
                [{ text: RECEPTION_MENU_CLIENT.startForm, callback_data: 'c:form' }],
                [{ text: RECEPTION_MENU_CLIENT.contactAdmin, callback_data: 'c:chat' }],
              ],
            },
          },
        );
        return;
      }
      await this.inquiries.addMessage({
        dialogId: dialog.id,
        direction: 'inbound_client',
        text,
        telegramMessageId: message.message_id ?? null,
        senderTelegramId: userId,
      });
      await this.inquiries.setInquiryStatus(dialog.inquiryId, 'awaiting_reply');
      await this.notifyAdminsNewClientMessage(dialog.id, 'text', text);
      await this.gateway.sendMessage(chatId, 'Сообщение передано администратору.');
    }
  }

  private applyStartAttribution(
    session: { pendingSource: string | null; pendingSourceRef: string | null },
    payload: string,
  ): void {
    if (!payload) {
      session.pendingSource = RECEPTION_SOURCE_DEFAULT;
      session.pendingSourceRef = null;
      return;
    }
    const lower = payload.toLowerCase();
    if (lower.includes('yandex') || lower.startsWith('ym_') || lower === 'maps') {
      session.pendingSource = RECEPTION_SOURCE_YANDEX;
      session.pendingSourceRef = payload.slice(0, 255);
      return;
    }
    session.pendingSource = RECEPTION_SOURCE_DEFAULT;
    session.pendingSourceRef = payload.slice(0, 255);
  }

  private async askPhone(chatId: string): Promise<void> {
    await this.gateway.sendMessage(
      chatId,
      'Укажите телефон для связи или поделитесь контактом Telegram:',
      {
        replyMarkup: {
          keyboard: [
            [{ text: '📱 Поделиться контактом', request_contact: true }],
            [{ text: RECEPTION_MENU_CLIENT.back }],
          ],
          resize_keyboard: true,
          one_time_keyboard: true,
        },
      },
    );
  }

  private async askLevel(chatId: string): Promise<void> {
    await this.gateway.sendMessage(chatId, 'Ваш уровень китайского?', {
      replyMarkup: { remove_keyboard: true },
    });
    await this.gateway.sendMessage(chatId, 'Выберите уровень:', {
      replyMarkup: {
        inline_keyboard: [
          ...LEVEL_OPTIONS.map((opt) => [
            { text: opt.label, callback_data: `c:lvl:${opt.id}` },
          ]),
          [{ text: RECEPTION_MENU_CLIENT.back, callback_data: 'c:back:phone' }],
          [{ text: RECEPTION_MENU_CLIENT.cancel, callback_data: 'c:cancel' }],
        ],
      },
    });
  }

  private async askFormat(chatId: string): Promise<void> {
    await this.gateway.sendMessage(chatId, 'Формат занятий:', {
      replyMarkup: {
        inline_keyboard: [
          ...FORMAT_OPTIONS.map((opt) => [
            { text: opt.label, callback_data: `c:fmt:${opt.id}` },
          ]),
          [{ text: RECEPTION_MENU_CLIENT.back, callback_data: 'c:back:level' }],
          [{ text: RECEPTION_MENU_CLIENT.cancel, callback_data: 'c:cancel' }],
        ],
      },
    });
  }

  private async askType(chatId: string): Promise<void> {
    await this.gateway.sendMessage(chatId, 'Тип обучения:', {
      replyMarkup: {
        inline_keyboard: [
          ...TYPE_OPTIONS.map((opt) => [
            { text: opt.label, callback_data: `c:typ:${opt.id}` },
          ]),
          [{ text: RECEPTION_MENU_CLIENT.back, callback_data: 'c:back:format' }],
          [{ text: RECEPTION_MENU_CLIENT.cancel, callback_data: 'c:cancel' }],
        ],
      },
    });
  }

  private async askComment(chatId: string): Promise<void> {
    await this.gateway.sendMessage(
      chatId,
      'Дополнительный комментарий или пожелание (или нажмите «Пропустить»):',
      {
        replyMarkup: {
          keyboard: [
            [{ text: RECEPTION_MENU_CLIENT.skipComment }],
            [{ text: RECEPTION_MENU_CLIENT.back }],
          ],
          resize_keyboard: true,
          one_time_keyboard: true,
        },
      },
    );
  }

  private async finishForm(
    session: Awaited<ReturnType<ReceptionInquiryService['getOrCreateClientSession']>>,
    chatId: string,
  ): Promise<void> {
    const { inquiry } = await this.inquiries.submitInquiryFromSession(session);
    await this.gateway.sendMessage(
      chatId,
      [
        RECEPTION_FORM_SUCCESS.replace(
          'Заявка получена.',
          `Заявка #${inquiry.inquiryNumber} получена.`,
        ),
        '',
        'Можете написать сюда сообщение — оно попадёт в ту же переписку с администратором студии.',
      ].join('\n'),
      { replyMarkup: { remove_keyboard: true } },
    );
    await this.notifyAdminsNewInquiry(inquiry.id);
  }

  private async handleCallback(callback: TgCallback): Promise<void> {
    const data = String(callback.data ?? '');
    const userId = String(callback.from?.id ?? '');
    const chatId = String(callback.message?.chat?.id ?? '');
    const callbackId = String(callback.id ?? '');
    if (!userId || !chatId) return;

    if (this.isAdmin(userId)) {
      await this.handleAdminCallback(callback, userId, chatId, data);
      await this.gateway.answerCallbackQuery(callbackId);
      return;
    }

    const session = await this.inquiries.getOrCreateClientSession({
      telegramUserId: userId,
      telegramChatId: chatId,
      telegramUsername: callback.from?.username ?? null,
    });

    if (data === 'c:form') {
      const open = await this.inquiries.findOpenInquiryForUser(userId);
      if (open) {
        await this.gateway.sendMessage(
          chatId,
          `У вас уже есть активная заявка #${open.inquiryNumber}. Напишите сообщение — оно попадёт администратору.`,
        );
        session.step = 'chatting';
        session.activeInquiryId = open.id;
        await this.inquiries.saveClientSession(session);
        await this.gateway.answerCallbackQuery(callbackId);
        return;
      }
      session.step = 'name';
      await this.inquiries.saveClientSession(session);
      await this.gateway.sendMessage(chatId, 'Как вас зовут?');
      await this.gateway.answerCallbackQuery(callbackId);
      return;
    }

    if (data === 'c:chat') {
      let dialog = await this.inquiries.findOpenDialogForUser(userId);
      if (!dialog) {
        const open = await this.inquiries.findOpenInquiryForUser(userId);
        if (open) {
          dialog = await this.inquiries.ensureDialog(open);
        } else {
          await this.gateway.sendMessage(
            chatId,
            'Сначала заполните короткую заявку — так администратору будет проще помочь.',
            {
              replyMarkup: {
                inline_keyboard: [
                  [{ text: RECEPTION_MENU_CLIENT.startForm, callback_data: 'c:form' }],
                ],
              },
            },
          );
          await this.gateway.answerCallbackQuery(callbackId);
          return;
        }
      }
      session.step = 'chatting';
      session.activeInquiryId = dialog.inquiryId;
      await this.inquiries.saveClientSession(session);
      await this.gateway.sendMessage(
        chatId,
        'Напишите сообщение администратору. Ответ придёт в этот чат.',
      );
      await this.gateway.answerCallbackQuery(callbackId);
      return;
    }

    if (data === 'c:cancel') {
      session.step = 'idle';
      await this.inquiries.saveClientSession(session);
      await this.gateway.sendMessage(chatId, 'Заполнение отменено.', {
        replyMarkup: { remove_keyboard: true },
      });
      await this.gateway.answerCallbackQuery(callbackId, 'Отменено');
      return;
    }

    if (data.startsWith('c:lvl:')) {
      session.draftChineseLevel = data.slice('c:lvl:'.length);
      session.step = 'format';
      await this.inquiries.saveClientSession(session);
      await this.askFormat(chatId);
    } else if (data.startsWith('c:fmt:')) {
      session.draftLessonFormat = data.slice('c:fmt:'.length);
      session.step = 'type';
      await this.inquiries.saveClientSession(session);
      await this.askType(chatId);
    } else if (data.startsWith('c:typ:')) {
      session.draftLessonType = data.slice('c:typ:'.length);
      session.step = 'comment';
      await this.inquiries.saveClientSession(session);
      await this.askComment(chatId);
    } else if (data === 'c:back:phone') {
      session.step = 'phone';
      await this.inquiries.saveClientSession(session);
      await this.askPhone(chatId);
    } else if (data === 'c:back:level') {
      session.step = 'level';
      await this.inquiries.saveClientSession(session);
      await this.askLevel(chatId);
    } else if (data === 'c:back:format') {
      session.step = 'format';
      await this.inquiries.saveClientSession(session);
      await this.askFormat(chatId);
    }

    await this.gateway.answerCallbackQuery(callbackId);
  }

  private extractSentMessageId(result: { ok: boolean; result?: unknown }): number | null {
    if (!result.ok || !result.result || typeof result.result !== 'object') return null;
    const id = (result.result as { message_id?: number }).message_id;
    return typeof id === 'number' ? id : null;
  }

  private firstName(fullName: string | null | undefined): string {
    const parts = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
    return parts[0] || 'клиенту';
  }

  private dativeName(fullName: string | null | undefined): string {
    return this.firstName(fullName);
  }

  private async deliverAdminReply(params: {
    adminId: string;
    chatId: string;
    dialogId: string;
    message: TgMessage;
    text: string;
  }): Promise<void> {
    const dialog = await this.inquiries.findDialogById(params.dialogId);
    if (!dialog || dialog.status !== 'open') {
      await this.gateway.sendMessage(
        params.chatId,
        'Диалог закрыт или не найден. Откройте заявку снова.',
      );
      return;
    }

    const contentType = params.message.photo
      ? 'photo'
      : params.message.document
        ? 'document'
        : params.message.voice
          ? 'voice'
          : 'text';
    if (contentType !== 'text' && !params.text) {
      await this.gateway.sendMessage(
        params.chatId,
        'Сейчас можно отправить клиенту обычный текст. Вложение сохранено в истории как пометка.',
      );
    }
    const body =
      params.text ||
      (contentType === 'text' ? '' : `[Вложение: ${contentType}]`);
    if (!body) {
      await this.gateway.sendMessage(params.chatId, 'Пустое сообщение не отправлено.');
      return;
    }

    const sendResult = await this.gateway.sendMessage(dialog.telegramChatId, body);
    await this.inquiries.addMessage({
      dialogId: dialog.id,
      direction: 'outbound_admin',
      text: body,
      contentType,
      senderTelegramId: params.adminId,
      telegramMessageId: params.message.message_id ?? null,
      deliveryStatus: sendResult.ok ? 'sent' : 'failed',
    });
    await this.inquiries.setInquiryStatus(dialog.inquiryId, 'active');
    const inquiry = dialog.inquiry;
    const name = this.dativeName(inquiry?.clientName);
    const confirm = await this.gateway.sendMessage(
      params.chatId,
      sendResult.ok
        ? `✅ Сообщение отправлено ${name}${inquiry ? ` (заявка №${inquiry.inquiryNumber})` : ''}.`
        : 'Не удалось доставить сообщение клиенту. Попробуйте ещё раз.',
      {
        replyMarkup: {
          inline_keyboard: [
            [
              {
                text: '💬 Написать ещё',
                callback_data: `a:reply:${dialog.id}`,
              },
            ],
            [
              {
                text: '📋 Вернуться к заявке',
                callback_data: `a:open:${dialog.inquiryId}`,
              },
            ],
            [{ text: '🏠 Главное меню', callback_data: 'a:menu' }],
          ],
        },
      },
    );
    const confirmId = this.extractSentMessageId(confirm);
    if (confirmId != null) {
      await this.inquiries.rememberAdminMessageRef({
        adminTelegramId: params.adminId,
        telegramMessageId: confirmId,
        dialogId: dialog.id,
      });
    }
  }

  private async sendAdminMainMenu(chatId: string): Promise<void> {
    const { newCount, awaitingCount } = await this.inquiries.countMenuBadges();
    await this.gateway.sendWelcomePhoto(chatId, 'Добро пожаловать в Longhua!');
    await this.gateway.sendMessage(chatId, RECEPTION_ADMIN_MENU_INTRO, {
      replyMarkup: {
        inline_keyboard: [
          [
            {
              text: `📥 Новые заявки (${newCount})`,
              callback_data: 'a:list:new:0',
            },
          ],
          [{ text: '💬 Все обращения', callback_data: 'a:list:all:0' }],
          [
            {
              text: `⏳ Ждут моего ответа (${awaitingCount})`,
              callback_data: 'a:list:awaiting_reply:0',
            },
          ],
          [
            {
              text: '✅ Обработанные заявки',
              callback_data: 'a:list:closed:0',
            },
          ],
          [{ text: '🔍 Найти клиента', callback_data: 'a:search' }],
          [{ text: 'ℹ️ Помощь', callback_data: 'a:help' }],
        ],
      },
    });
  }

  private async handleAdminMessage(
    message: TgMessage,
    adminId: string,
    chatId: string,
  ): Promise<void> {
    const text = String(message.text ?? '').trim();
    const session = await this.inquiries.getOrCreateAdminSession(adminId);

    if (text === '/start') {
      session.mode = 'idle';
      session.listFilter = 'new';
      session.listPage = 0;
      session.activeDialogId = null;
      await this.inquiries.saveAdminSession(session);
      await this.sendAdminMainMenu(chatId);
      return;
    }

    if (text === '/inbox' || text === '📥 Входящие' || text === '📥 Новые заявки') {
      session.mode = 'list';
      session.listFilter = 'new';
      session.listPage = 0;
      session.activeDialogId = null;
      await this.inquiries.saveAdminSession(session);
      await this.sendAdminInbox(chatId, 'new', 0);
      return;
    }

    if (session.mode === 'awaiting_search') {
      if (!text || text.startsWith('/')) {
        await this.gateway.sendMessage(
          chatId,
          'Введите имя, телефон или номер заявки.',
          {
            replyMarkup: {
              inline_keyboard: [[{ text: '🏠 Главное меню', callback_data: 'a:menu' }]],
            },
          },
        );
        return;
      }
      const rows = await this.inquiries.searchInquiries(text, 10);
      session.mode = 'list';
      await this.inquiries.saveAdminSession(session);
      if (rows.length === 0) {
        await this.gateway.sendMessage(
          chatId,
          'По вашему запросу ничего не найдено. Попробуйте проверить имя или номер телефона.',
          {
            replyMarkup: {
              inline_keyboard: [
                [{ text: '🔍 Искать снова', callback_data: 'a:search' }],
                [{ text: '🏠 Главное меню', callback_data: 'a:menu' }],
              ],
            },
          },
        );
        return;
      }
      await this.gateway.sendMessage(chatId, `Найдено: ${rows.length}. Выберите заявку:`);
      for (const inquiry of rows) {
        await this.sendInquiryListCard(chatId, adminId, inquiry.id);
      }
      await this.gateway.sendMessage(chatId, 'Готово.', {
        replyMarkup: {
          inline_keyboard: [[{ text: '🏠 Главное меню', callback_data: 'a:menu' }]],
        },
      });
      return;
    }

    if (session.mode === 'awaiting_note') {
      if (!session.activeDialogId) {
        session.mode = 'idle';
        await this.inquiries.saveAdminSession(session);
        await this.gateway.sendMessage(chatId, 'Контекст заметки потерян.');
        await this.sendAdminMainMenu(chatId);
        return;
      }
      if (!text) {
        await this.gateway.sendMessage(
          chatId,
          'Напишите заметку для себя и других администраторов. Клиент её не увидит.',
        );
        return;
      }
      await this.inquiries.addAdminNote({
        dialogId: session.activeDialogId,
        adminTelegramId: adminId,
        text,
      });
      session.mode = 'dialog';
      await this.inquiries.saveAdminSession(session);
      const dialog = await this.inquiries.findDialogById(session.activeDialogId);
      await this.gateway.sendMessage(
        chatId,
        `✅ Заметка сохранена к заявке №${dialog?.inquiry?.inquiryNumber ?? '—'}. Клиент её не увидит.`,
        {
          replyMarkup: {
            inline_keyboard: [
              [
                {
                  text: '📋 Вернуться к заявке',
                  callback_data: `a:open:${dialog?.inquiryId ?? ''}`,
                },
              ],
              [{ text: '🏠 Главное меню', callback_data: 'a:menu' }],
            ],
          },
        },
      );
      return;
    }

    if (message.reply_to_message?.message_id != null) {
      const replyDialog = await this.inquiries.findDialogByAdminReply(
        adminId,
        message.reply_to_message.message_id,
      );
      if (replyDialog && replyDialog.status === 'open') {
        session.activeDialogId = replyDialog.id;
        session.mode = 'dialog';
        await this.inquiries.saveAdminSession(session);
        await this.deliverAdminReply({
          adminId,
          chatId,
          dialogId: replyDialog.id,
          message,
          text,
        });
        return;
      }
      if (session.mode !== 'awaiting_reply') {
        await this.gateway.sendMessage(
          chatId,
          'Не удалось понять, кому ответить. Откройте заявку и нажмите «Написать клиенту».',
        );
        return;
      }
    }

    if (session.mode === 'awaiting_reply') {
      if (!session.activeDialogId) {
        session.mode = 'idle';
        await this.inquiries.saveAdminSession(session);
        await this.gateway.sendMessage(
          chatId,
          'Контекст ответа потерян. Откройте заявку снова.',
        );
        await this.sendAdminMainMenu(chatId);
        return;
      }
      await this.deliverAdminReply({
        adminId,
        chatId,
        dialogId: session.activeDialogId,
        message,
        text,
      });
      session.mode = 'dialog';
      await this.inquiries.saveAdminSession(session);
      return;
    }

    await this.gateway.sendMessage(
      chatId,
      'Откройте главное меню кнопками ниже — так удобнее работать с заявками.',
      {
        replyMarkup: {
          inline_keyboard: [[{ text: '🏠 Главное меню', callback_data: 'a:menu' }]],
        },
      },
    );
  }

  private async handleAdminCallback(
    callback: TgCallback,
    adminId: string,
    chatId: string,
    data: string,
  ): Promise<void> {
    const session = await this.inquiries.getOrCreateAdminSession(adminId);

    if (data === 'a:menu') {
      session.mode = 'idle';
      session.activeDialogId = null;
      await this.inquiries.saveAdminSession(session);
      await this.sendAdminMainMenu(chatId);
      return;
    }

    if (data === 'a:help') {
      await this.gateway.sendMessage(chatId, RECEPTION_ADMIN_HELP, {
        replyMarkup: {
          inline_keyboard: [
            [{ text: 'Вернуться в главное меню', callback_data: 'a:menu' }],
          ],
        },
      });
      return;
    }

    if (data === 'a:search') {
      session.mode = 'awaiting_search';
      session.activeDialogId = null;
      await this.inquiries.saveAdminSession(session);
      await this.gateway.sendMessage(
        chatId,
        'Введите имя, телефон или номер заявки.',
        {
          replyMarkup: {
            inline_keyboard: [
              [{ text: '✖ Отмена', callback_data: 'a:cancel_input' }],
              [{ text: '🏠 Главное меню', callback_data: 'a:menu' }],
            ],
          },
        },
      );
      return;
    }

    if (data === 'a:cancel_input') {
      const dialogId = session.activeDialogId;
      session.mode = dialogId ? 'dialog' : 'idle';
      await this.inquiries.saveAdminSession(session);
      await this.gateway.sendMessage(chatId, 'Отменено.');
      if (dialogId) {
        await this.sendAdminInquiryCard(chatId, adminId, dialogId);
      } else {
        await this.sendAdminMainMenu(chatId);
      }
      return;
    }

    if (data.startsWith('a:list:')) {
      const parts = data.split(':');
      const filter = parts[2] || 'new';
      const page = Number(parts[3] || 0);
      session.mode = 'list';
      session.listFilter = filter;
      session.listPage = Number.isFinite(page) ? page : 0;
      session.activeDialogId = null;
      await this.inquiries.saveAdminSession(session);
      await this.sendAdminInbox(chatId, session.listFilter, session.listPage);
      return;
    }

    if (data.startsWith('a:open:')) {
      const inquiryId = data.slice('a:open:'.length);
      const inquiry = await this.inquiries.findInquiryById(inquiryId);
      if (!inquiry) {
        await this.gateway.sendMessage(chatId, 'Заявка не найдена.');
        return;
      }
      const dialog = await this.inquiries.ensureDialog(inquiry);
      session.mode = 'dialog';
      session.activeDialogId = dialog.id;
      await this.inquiries.saveAdminSession(session);
      if (inquiry.status === 'new') {
        await this.inquiries.setInquiryStatus(inquiry.id, 'active');
        inquiry.status = 'active';
      }
      await this.sendAdminInquiryCard(chatId, adminId, dialog.id);
      return;
    }

    if (data === 'a:reply' || data.startsWith('a:reply:')) {
      const dialogId =
        data.startsWith('a:reply:') && data.length > 'a:reply:'.length
          ? data.slice('a:reply:'.length)
          : session.activeDialogId;
      if (!dialogId) {
        await this.gateway.sendMessage(
          chatId,
          'Сначала откройте заявку. Контекст ответа не установлен.',
        );
        return;
      }
      const dialog = await this.inquiries.findDialogById(dialogId);
      if (!dialog || dialog.status !== 'open') {
        session.activeDialogId = null;
        session.mode = 'idle';
        await this.inquiries.saveAdminSession(session);
        await this.gateway.sendMessage(chatId, 'Диалог недоступен. Выберите заявку снова.');
        return;
      }
      session.activeDialogId = dialog.id;
      session.mode = 'awaiting_reply';
      await this.inquiries.saveAdminSession(session);
      const name = dialog.inquiry?.clientName || 'клиенту';
      await this.gateway.sendMessage(
        chatId,
        [
          `Вы отвечаете ${name} (заявка №${dialog.inquiry?.inquiryNumber ?? '—'}).`,
          '',
          'Напишите сообщение следующим сообщением. Оно будет отправлено именно этому клиенту.',
        ].join('\n'),
        {
          replyMarkup: {
            inline_keyboard: [
              [{ text: '✖ Отменить ответ', callback_data: 'a:cancel_input' }],
            ],
          },
        },
      );
      return;
    }

    if (data.startsWith('a:note:')) {
      const dialogId = data.slice('a:note:'.length) || session.activeDialogId;
      if (!dialogId) return;
      const dialog = await this.inquiries.findDialogById(dialogId);
      if (!dialog) {
        await this.gateway.sendMessage(chatId, 'Заявка не найдена.');
        return;
      }
      session.activeDialogId = dialog.id;
      session.mode = 'awaiting_note';
      await this.inquiries.saveAdminSession(session);
      await this.gateway.sendMessage(
        chatId,
        'Напишите заметку для себя и других администраторов. Клиент её не увидит.',
        {
          replyMarkup: {
            inline_keyboard: [
              [{ text: '✖ Отмена', callback_data: 'a:cancel_input' }],
            ],
          },
        },
      );
      return;
    }

    if (data.startsWith('a:history:')) {
      const dialogId = data.slice('a:history:'.length) || session.activeDialogId;
      if (!dialogId) return;
      session.activeDialogId = dialogId;
      session.mode = 'dialog';
      await this.inquiries.saveAdminSession(session);
      await this.sendAdminFullHistory(chatId, adminId, dialogId);
      return;
    }

    if (data.startsWith('a:status:') && !data.startsWith('a:status_set:')) {
      const inquiryId = data.slice('a:status:'.length);
      const inquiry = await this.inquiries.findInquiryById(inquiryId);
      if (!inquiry) {
        await this.gateway.sendMessage(chatId, 'Заявка не найдена.');
        return;
      }
      await this.gateway.sendMessage(
        chatId,
        `Какой статус установить для заявки №${inquiry.inquiryNumber}?`,
        {
          replyMarkup: {
            inline_keyboard: [
              [{ text: '🆕 Новая', callback_data: `a:status_set:${inquiry.id}:new` }],
              [{ text: '👀 В работе', callback_data: `a:status_set:${inquiry.id}:active` }],
              [
                {
                  text: '⏳ Ждём ответа клиента',
                  callback_data: `a:status_set:${inquiry.id}:awaiting_reply`,
                },
              ],
              [
                {
                  text: '✅ Обработана',
                  callback_data: `a:status_set:${inquiry.id}:closed`,
                },
              ],
              [
                {
                  text: '⬅️ Назад к заявке',
                  callback_data: `a:open:${inquiry.id}`,
                },
              ],
            ],
          },
        },
      );
      return;
    }

    if (data.startsWith('a:status_set:')) {
      const parts = data.split(':');
      const inquiryId = parts[2];
      const status = parts[3] as ReceptionInquiryStatus;
      const allowed: ReceptionInquiryStatus[] = [
        'new',
        'active',
        'awaiting_reply',
        'closed',
      ];
      if (!inquiryId || !allowed.includes(status)) {
        await this.gateway.sendMessage(chatId, 'Не удалось изменить статус.');
        return;
      }
      const inquiry = await this.inquiries.findInquiryById(inquiryId);
      if (!inquiry) {
        await this.gateway.sendMessage(chatId, 'Заявка не найдена.');
        return;
      }
      if (status === 'closed') {
        const dialog = await this.inquiries.ensureDialog(inquiry);
        await this.inquiries.closeDialog(dialog.id);
      } else {
        await this.inquiries.setInquiryStatus(inquiryId, status);
        await this.inquiries.ensureDialog(inquiry);
      }
      const pretty = adminStatusLabel(status).replace(/^[^\s]+\s/, '');
      await this.gateway.sendMessage(
        chatId,
        `Статус заявки №${inquiry.inquiryNumber} изменён на «${pretty}».`,
        {
          replyMarkup: {
            inline_keyboard: [
              [{ text: '📋 Открыть заявку', callback_data: `a:open:${inquiry.id}` }],
              [{ text: '🏠 Главное меню', callback_data: 'a:menu' }],
            ],
          },
        },
      );
      return;
    }

    if (data === 'a:card') {
      if (!session.activeDialogId) return;
      await this.sendAdminInquiryCard(chatId, adminId, session.activeDialogId);
      return;
    }

    if (data === 'a:close') {
      if (!session.activeDialogId) return;
      const dialog = await this.inquiries.findDialogById(session.activeDialogId);
      await this.inquiries.closeDialog(session.activeDialogId);
      session.activeDialogId = null;
      session.mode = 'list';
      await this.inquiries.saveAdminSession(session);
      await this.gateway.sendMessage(
        chatId,
        `Статус заявки №${dialog?.inquiry?.inquiryNumber ?? '—'} изменён на «Обработана».`,
      );
      await this.sendAdminInbox(chatId, session.listFilter, session.listPage);
      return;
    }

    if (data === 'a:back') {
      session.mode = 'list';
      session.activeDialogId = null;
      await this.inquiries.saveAdminSession(session);
      await this.sendAdminInbox(chatId, session.listFilter, session.listPage);
    }
  }

  private filterTitle(filter: string): string {
    if (filter === 'new') return '📥 Новые заявки';
    if (filter === 'awaiting_reply') return '⏳ Ждут моего ответа';
    if (filter === 'closed') return '✅ Обработанные заявки';
    if (filter === 'active') return '👀 В работе';
    return '💬 Все обращения';
  }

  private async sendInquiryListCard(
    chatId: string,
    adminId: string,
    inquiryId: string,
  ): Promise<void> {
    const inquiry = await this.inquiries.findInquiryById(inquiryId);
    if (!inquiry) return;
    const dialog = await this.inquiries.ensureDialog(inquiry);
    const sent = await this.gateway.sendMessage(
      chatId,
      this.inquiries.formatInquiryListItem(inquiry),
      {
        replyMarkup: {
          inline_keyboard: [
            [
              {
                text: 'Открыть заявку',
                callback_data: `a:open:${inquiry.id}`,
              },
            ],
          ],
        },
      },
    );
    const sentId = this.extractSentMessageId(sent);
    if (sentId != null) {
      await this.inquiries.rememberAdminMessageRef({
        adminTelegramId: adminId,
        telegramMessageId: sentId,
        dialogId: dialog.id,
      });
    }
  }

  private async sendAdminInbox(
    chatId: string,
    filter: string,
    page: number,
  ): Promise<void> {
    const { rows, total } = await this.inquiries.listInquiries({
      filter,
      page,
      pageSize: PAGE_SIZE,
    });
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const safePage = Math.min(Math.max(0, page), pages - 1);
    const emptyText =
      RECEPTION_ADMIN_EMPTY[filter as keyof typeof RECEPTION_ADMIN_EMPTY] ||
      RECEPTION_ADMIN_EMPTY.all;

    if (rows.length === 0) {
      await this.gateway.sendMessage(
        chatId,
        `${this.filterTitle(filter)}\n\n${emptyText}`,
        {
          replyMarkup: {
            inline_keyboard: [[{ text: '🏠 Главное меню', callback_data: 'a:menu' }]],
          },
        },
      );
      return;
    }

    await this.gateway.sendMessage(
      chatId,
      `${this.filterTitle(filter)}\nПоказано ${rows.length} из ${total} · страница ${safePage + 1} из ${pages}`,
    );

    for (const inquiry of rows) {
      await this.sendInquiryListCard(chatId, chatId, inquiry.id);
    }

    const nav: Array<{ text: string; callback_data: string }> = [];
    if (safePage > 0) {
      nav.push({
        text: '⬅️ Назад',
        callback_data: `a:list:${filter}:${safePage - 1}`,
      });
    }
    if (safePage + 1 < pages) {
      nav.push({
        text: '➡️ Следующие заявки',
        callback_data: `a:list:${filter}:${safePage + 1}`,
      });
    }
    await this.gateway.sendMessage(chatId, 'Куда дальше?', {
      replyMarkup: {
        inline_keyboard: [
          ...(nav.length ? [nav] : []),
          [{ text: '🏠 Главное меню', callback_data: 'a:menu' }],
        ],
      },
    });
  }

  private inquiryActionKeyboard(inquiryId: string, dialogId: string) {
    return {
      inline_keyboard: [
        [{ text: '💬 Написать клиенту', callback_data: `a:reply:${dialogId}` }],
        [{ text: '📋 Изменить статус', callback_data: `a:status:${inquiryId}` }],
        [{ text: '📝 Добавить заметку', callback_data: `a:note:${dialogId}` }],
        [{ text: '📜 История переписки', callback_data: `a:history:${dialogId}` }],
        [{ text: '⬅️ Назад к заявкам', callback_data: 'a:back' }],
        [{ text: '🏠 Главное меню', callback_data: 'a:menu' }],
      ],
    };
  }

  private async sendAdminInquiryCard(
    chatId: string,
    adminId: string,
    dialogId: string,
  ): Promise<void> {
    const dialog = await this.inquiries.findDialogById(dialogId);
    if (!dialog?.inquiry) {
      await this.gateway.sendMessage(chatId, 'Заявка не найдена.');
      return;
    }
    const inquiry = dialog.inquiry;
    const sent = await this.gateway.sendMessage(
      chatId,
      this.inquiries.formatInquiryCard(inquiry),
      {
        replyMarkup: this.inquiryActionKeyboard(inquiry.id, dialog.id),
      },
    );
    const sentId = this.extractSentMessageId(sent);
    if (sentId != null) {
      await this.inquiries.rememberAdminMessageRef({
        adminTelegramId: adminId,
        telegramMessageId: sentId,
        dialogId,
      });
    }

    await this.sendAdminFullHistory(chatId, adminId, dialogId, {
      withActions: false,
      header: '📜 История переписки с клиентом:',
    });
  }

  private chunkTelegramText(text: string, maxLen = 3500): string[] {
    if (text.length <= maxLen) return [text];
    const parts: string[] = [];
    let rest = text;
    while (rest.length > maxLen) {
      let cut = rest.lastIndexOf('\n', maxLen);
      if (cut < maxLen * 0.5) cut = maxLen;
      parts.push(rest.slice(0, cut));
      rest = rest.slice(cut).replace(/^\n+/, '');
    }
    if (rest) parts.push(rest);
    return parts;
  }

  private async sendAdminFullHistory(
    chatId: string,
    adminId: string,
    dialogId: string,
    options?: { withActions?: boolean; header?: string },
  ): Promise<void> {
    const dialog = await this.inquiries.findDialogById(dialogId);
    if (!dialog?.inquiry) {
      await this.gateway.sendMessage(chatId, 'История недоступна.');
      return;
    }
    const messages = await this.inquiries.listAllDialogMessages(dialogId);
    const body =
      messages.length === 0
        ? 'Пока сообщений нет.'
        : messages.map((row) => this.inquiries.formatHistoryLine(row)).join('\n');
    const header =
      options?.header ??
      `📜 История переписки · заявка №${dialog.inquiry.inquiryNumber} · ${dialog.inquiry.clientName}`;
    const chunks = this.chunkTelegramText(`${header}\n\n${body}`);
    for (let i = 0; i < chunks.length; i += 1) {
      const isLast = i === chunks.length - 1;
      const sent = await this.gateway.sendMessage(
        chatId,
        chunks[i],
        isLast && options?.withActions !== false
          ? {
              replyMarkup: this.inquiryActionKeyboard(
                dialog.inquiry.id,
                dialog.id,
              ),
            }
          : undefined,
      );
      const sentId = this.extractSentMessageId(sent);
      if (sentId != null) {
        await this.inquiries.rememberAdminMessageRef({
          adminTelegramId: adminId,
          telegramMessageId: sentId,
          dialogId,
        });
      }
    }
  }

  private async notifyAdminsNewInquiry(inquiryId: string): Promise<void> {
    const inquiry = await this.inquiries.findInquiryById(inquiryId);
    if (!inquiry) return;
    const dialog = await this.inquiries.ensureDialog(inquiry);
    for (const adminId of this.adminIds()) {
      const sent = await this.gateway.sendMessage(
        adminId,
        `🆕 Новая заявка\n\n${this.inquiries.formatInquiryListItem(inquiry)}`,
        {
          replyMarkup: {
            inline_keyboard: [
              [{ text: 'Открыть заявку', callback_data: `a:open:${inquiry.id}` }],
              [{ text: '📥 Новые заявки', callback_data: 'a:list:new:0' }],
              [{ text: '🏠 Главное меню', callback_data: 'a:menu' }],
            ],
          },
        },
      );
      const sentId = this.extractSentMessageId(sent);
      if (sentId != null) {
        await this.inquiries.rememberAdminMessageRef({
          adminTelegramId: adminId,
          telegramMessageId: sentId,
          dialogId: dialog.id,
        });
      }
    }
  }

  private async notifyAdminsNewClientMessage(
    dialogId: string,
    contentType: string,
    previewText?: string | null,
  ): Promise<void> {
    const dialog = await this.inquiries.findDialogById(dialogId);
    if (!dialog?.inquiry) return;
    const name = dialog.inquiry.clientName || 'клиента';
    const first = this.firstName(name);
    const preview =
      previewText?.trim() ||
      (contentType === 'text' ? '' : `[${contentType}]`);
    for (const adminId of this.adminIds()) {
      const sent = await this.gateway.sendMessage(
        adminId,
        [
          `💬 Новое сообщение от ${name}`,
          '',
          `Заявка №${dialog.inquiry.inquiryNumber}`,
          '',
          'Сообщение:',
          preview || '—',
          '',
          'Нажмите кнопку ниже, чтобы ответить.',
        ].join('\n'),
        {
          replyMarkup: {
            inline_keyboard: [
              [
                {
                  text: `Ответить ${first}`,
                  callback_data: `a:reply:${dialog.id}`,
                },
              ],
              [
                {
                  text: 'Открыть заявку',
                  callback_data: `a:open:${dialog.inquiry.id}`,
                },
              ],
            ],
          },
        },
      );
      const sentId = this.extractSentMessageId(sent);
      if (sentId != null) {
        await this.inquiries.rememberAdminMessageRef({
          adminTelegramId: adminId,
          telegramMessageId: sentId,
          dialogId,
        });
      }
    }
  }
}
