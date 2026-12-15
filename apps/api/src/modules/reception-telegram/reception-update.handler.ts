import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReceptionInquiryService } from './reception-inquiry.service';
import { ReceptionTelegramGateway } from './reception-telegram.gateway';
import {
  FORMAT_OPTIONS,
  LEVEL_OPTIONS,
  RECEPTION_MENU_CLIENT,
  RECEPTION_SOURCE_DEFAULT,
  RECEPTION_SOURCE_YANDEX,
  RECEPTION_WELCOME,
  TYPE_OPTIONS,
} from './reception-copy';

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
        await this.notifyAdminsNewClientMessage(dialog.id, contentType);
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
      await this.notifyAdminsNewClientMessage(dialog.id, 'text');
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
        `✅ Спасибо! Заявка #${inquiry.inquiryNumber} получена.`,
        'Администратор Longhua свяжется с вами.',
        '',
        'Можете написать сюда сообщение — оно попадёт в ту же переписку.',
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
        'Диалог закрыт или не найден. Выберите обращение снова.',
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
        'Пока поддерживается текстовый ответ клиенту. Вложение сохранено в истории как пометка.',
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
    const confirm = await this.gateway.sendMessage(
      params.chatId,
      sendResult.ok
        ? `✅ Отправлено в диалог #${inquiry?.inquiryNumber ?? '—'} (${inquiry?.clientName ?? 'клиент'}).`
        : 'Не удалось доставить сообщение клиенту. Контекст диалога сохранён — попробуйте ещё раз.',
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

  private async handleAdminMessage(
    message: TgMessage,
    adminId: string,
    chatId: string,
  ): Promise<void> {
    const text = String(message.text ?? '').trim();
    const session = await this.inquiries.getOrCreateAdminSession(adminId);

    if (text === '/start' || text === '/inbox' || text === '📥 Входящие') {
      session.mode = 'list';
      session.listFilter = 'new';
      session.listPage = 0;
      session.activeDialogId = null;
      await this.inquiries.saveAdminSession(session);
      await this.sendAdminInbox(chatId, session.listFilter, session.listPage);
      return;
    }

    // Telegram Reply → resolve dialog from remembered admin-chat message ids.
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
          'Не удалось сопоставить Reply с диалогом. Откройте обращение и нажмите «Ответить».',
        );
        return;
      }
    }

    if (session.mode === 'awaiting_reply') {
      if (!session.activeDialogId) {
        session.mode = 'list';
        await this.inquiries.saveAdminSession(session);
        await this.gateway.sendMessage(
          chatId,
          'Контекст ответа потерян. Выберите диалог заново.',
        );
        await this.sendAdminInbox(chatId, session.listFilter, session.listPage);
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
      'Команды администратора Longhua Reception:\n/inbox — входящие обращения\nОткройте диалог кнопкой и нажмите «Ответить».',
    );
  }

  private async handleAdminCallback(
    callback: TgCallback,
    adminId: string,
    chatId: string,
    data: string,
  ): Promise<void> {
    const session = await this.inquiries.getOrCreateAdminSession(adminId);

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
        await this.gateway.sendMessage(chatId, 'Обращение не найдено.');
        return;
      }
      const dialog = await this.inquiries.ensureDialog(inquiry);
      session.mode = 'dialog';
      session.activeDialogId = dialog.id;
      await this.inquiries.saveAdminSession(session);
      if (inquiry.status === 'new') {
        await this.inquiries.setInquiryStatus(inquiry.id, 'active');
      }
      await this.sendAdminDialogView(chatId, dialog.id);
      return;
    }

    if (data === 'a:reply') {
      if (!session.activeDialogId) {
        await this.gateway.sendMessage(
          chatId,
          'Сначала откройте диалог. Контекст ответа не выбран.',
        );
        return;
      }
      const dialog = await this.inquiries.findDialogById(session.activeDialogId);
      if (!dialog || dialog.status !== 'open') {
        session.activeDialogId = null;
        session.mode = 'list';
        await this.inquiries.saveAdminSession(session);
        await this.gateway.sendMessage(chatId, 'Диалог недоступен. Выберите снова.');
        return;
      }
      session.mode = 'awaiting_reply';
      await this.inquiries.saveAdminSession(session);
      await this.gateway.sendMessage(
        chatId,
        `✍️ Режим ответа: диалог #${dialog.inquiry?.inquiryNumber ?? '—'} — ${dialog.inquiry?.clientName ?? 'клиент'}.\nНапишите сообщение. Оно уйдёт только этому клиенту.`,
      );
      return;
    }

    if (data === 'a:card') {
      if (!session.activeDialogId) return;
      const dialog = await this.inquiries.findDialogById(session.activeDialogId);
      if (!dialog?.inquiry) return;
      await this.gateway.sendMessage(
        chatId,
        this.inquiries.formatInquiryCard(dialog.inquiry),
      );
      return;
    }

    if (data === 'a:close') {
      if (!session.activeDialogId) return;
      await this.inquiries.closeDialog(session.activeDialogId);
      session.activeDialogId = null;
      session.mode = 'list';
      await this.inquiries.saveAdminSession(session);
      await this.gateway.sendMessage(chatId, 'Диалог закрыт.');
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
    const safePage = Math.min(page, pages - 1);
    const header = [
      '📥 Longhua Reception — входящие',
      `Фильтр: ${filter} · стр. ${safePage + 1}/${pages} · всего ${total}`,
    ].join('\n');

    const keyboard: Array<Array<{ text: string; callback_data: string }>> = [
      [
        { text: 'Новые', callback_data: 'a:list:new:0' },
        { text: 'Активные', callback_data: 'a:list:active:0' },
      ],
      [
        { text: 'Ждут ответа', callback_data: 'a:list:awaiting_reply:0' },
        { text: 'Закрытые', callback_data: 'a:list:closed:0' },
      ],
      [{ text: 'Все', callback_data: 'a:list:all:0' }],
    ];

    if (rows.length === 0) {
      await this.gateway.sendMessage(chatId, `${header}\n\nПока пусто.`, {
        replyMarkup: { inline_keyboard: keyboard },
      });
      return;
    }

    for (const inquiry of rows) {
      const dialog = await this.inquiries.ensureDialog(inquiry);
      const sent = await this.gateway.sendMessage(
        chatId,
        this.inquiries.formatInquiryCard(inquiry),
        {
          replyMarkup: {
            inline_keyboard: [
              [
                {
                  text: 'Открыть диалог',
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
          adminTelegramId: chatId,
          telegramMessageId: sentId,
          dialogId: dialog.id,
        });
      }
    }

    const nav: Array<{ text: string; callback_data: string }> = [];
    if (safePage > 0) {
      nav.push({
        text: '← Пред.',
        callback_data: `a:list:${filter}:${safePage - 1}`,
      });
    }
    if (safePage + 1 < pages) {
      nav.push({
        text: 'След. →',
        callback_data: `a:list:${filter}:${safePage + 1}`,
      });
    }
    await this.gateway.sendMessage(chatId, 'Навигация:', {
      replyMarkup: {
        inline_keyboard: [nav.length ? nav : [{ text: 'Обновить', callback_data: `a:list:${filter}:0` }], ...keyboard],
      },
    });
  }

  private async sendAdminDialogView(chatId: string, dialogId: string): Promise<void> {
    const dialog = await this.inquiries.findDialogById(dialogId);
    if (!dialog?.inquiry) {
      await this.gateway.sendMessage(chatId, 'Диалог не найден.');
      return;
    }
    const messages = await this.inquiries.listDialogMessages(dialogId, 15);
    const history = messages
      .map((row) => {
        const who =
          row.direction === 'inbound_client'
            ? 'Клиент'
            : row.direction === 'outbound_admin'
              ? 'Админ'
              : 'Система';
        return `${who}: ${row.text || `[${row.contentType}]`}`;
      })
      .join('\n');

    const sent = await this.gateway.sendMessage(
      chatId,
      [
        `💬 Диалог #${dialog.inquiry.inquiryNumber} — ${dialog.inquiry.clientName}`,
        '',
        history || 'Сообщений пока нет.',
      ].join('\n'),
      {
        replyMarkup: {
          inline_keyboard: [
            [{ text: 'Ответить', callback_data: 'a:reply' }],
            [{ text: 'Анкету', callback_data: 'a:card' }],
            [
              { text: 'Назад к обращениям', callback_data: 'a:back' },
              { text: 'Закрыть диалог', callback_data: 'a:close' },
            ],
          ],
        },
      },
    );
    const sentId = this.extractSentMessageId(sent);
    if (sentId != null) {
      await this.inquiries.rememberAdminMessageRef({
        adminTelegramId: chatId,
        telegramMessageId: sentId,
        dialogId,
      });
    }
  }

  private async notifyAdminsNewInquiry(inquiryId: string): Promise<void> {
    const inquiry = await this.inquiries.findInquiryById(inquiryId);
    if (!inquiry) return;
    const dialog = await this.inquiries.ensureDialog(inquiry);
    for (const adminId of this.adminIds()) {
      const sent = await this.gateway.sendMessage(
        adminId,
        `🆕 Новая заявка\n\n${this.inquiries.formatInquiryCard(inquiry)}`,
        {
          replyMarkup: {
            inline_keyboard: [
              [{ text: 'Открыть диалог', callback_data: `a:open:${inquiry.id}` }],
              [{ text: 'Все новые', callback_data: 'a:list:new:0' }],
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
  ): Promise<void> {
    const dialog = await this.inquiries.findDialogById(dialogId);
    if (!dialog?.inquiry) return;
    for (const adminId of this.adminIds()) {
      const sent = await this.gateway.sendMessage(
        adminId,
        `💬 Новое сообщение в #${dialog.inquiry.inquiryNumber} (${dialog.inquiry.clientName}) · ${contentType}`,
        {
          replyMarkup: {
            inline_keyboard: [
              [{ text: 'Открыть диалог', callback_data: `a:open:${dialog.inquiry.id}` }],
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
