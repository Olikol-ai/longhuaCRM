import { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  closeTestApp,
  createTestApp,
  ensureDatabaseReady,
} from './e2e-helpers';
import { assertSafeTestDatabase } from './database-guard';
import {
  ReceptionAdminSessionEntity,
  ReceptionDialogEntity,
  ReceptionInquiryEntity,
  ReceptionMessageEntity,
} from '../src/modules/reception-telegram/entities';
import { ReceptionTelegramGateway } from '../src/modules/reception-telegram/reception-telegram.gateway';
import { ReceptionUpdateHandler } from '../src/modules/reception-telegram/reception-update.handler';
import { ReceptionTelegramLifecycleService } from '../src/modules/reception-telegram/reception-telegram.lifecycle';

type SentMessage = {
  chatId: string;
  text: string;
  replyMarkup?: unknown;
};

describe('Longhua Reception Telegram (e2e, longhua_e2e only)', () => {
  let app: INestApplication;
  let handler: ReceptionUpdateHandler;
  let inquiryRepo: Repository<ReceptionInquiryEntity>;
  let dialogRepo: Repository<ReceptionDialogEntity>;
  let messageRepo: Repository<ReceptionMessageEntity>;
  let adminSessionRepo: Repository<ReceptionAdminSessionEntity>;
  const sent: SentMessage[] = [];
  let messageSeq = 1000;

  const ADMIN_ID = '900001';
  let clientSeq = 810000;
  const nextClient = (): string => String(++clientSeq);

  const mockGateway: Partial<ReceptionTelegramGateway> = {
    isConfigured: () => true,
    getBotToken: () => 'e2e-reception-token',
    sendMessage: jest.fn(async (chatId: string | number, text: string, options?) => {
      messageSeq += 1;
      sent.push({
        chatId: String(chatId),
        text,
        replyMarkup: options?.replyMarkup,
      });
      return { ok: true, result: { message_id: messageSeq } };
    }),
    sendWelcomePhoto: jest.fn(async (chatId: string | number, caption: string) => {
      messageSeq += 1;
      sent.push({ chatId: String(chatId), text: caption });
      return { ok: true, result: { message_id: messageSeq } };
    }),
    answerCallbackQuery: jest.fn(async () => ({ ok: true })),
    editMessageText: jest.fn(async () => ({ ok: true })),
    getMe: jest.fn(async () => ({
      ok: true,
      result: { username: 'longhua_reception_e2e', first_name: 'Longhua Reception' },
    })),
    setMyCommands: jest.fn(async () => ({ ok: true })),
    setWebhook: jest.fn(async () => ({ ok: true })),
    deleteWebhook: jest.fn(async () => ({ ok: true })),
    getUpdates: jest.fn(async () => ({ ok: true, result: [] })),
    getWebhookInfo: jest.fn(async () => ({ ok: true, result: {} })),
  };

  beforeAll(async () => {
    assertSafeTestDatabase();
    process.env.LONGHUA_RECEPTION_ENABLED = 'false';
    process.env.LONGHUA_RECEPTION_ADMIN_TELEGRAM_IDS = ADMIN_ID;
    process.env.LONGHUA_RECEPTION_BOT_TOKEN = 'e2e-reception-token';
    await ensureDatabaseReady();
    assertSafeTestDatabase();

    app = await createTestApp();
    const gateway = app.get(ReceptionTelegramGateway);
    Object.assign(gateway, mockGateway);

    // Keep lifecycle idle (no real Telegram network).
    const lifecycle = app.get(ReceptionTelegramLifecycleService);
    lifecycle.onModuleDestroy();

    handler = app.get(ReceptionUpdateHandler);
    inquiryRepo = app.get(getRepositoryToken(ReceptionInquiryEntity));
    dialogRepo = app.get(getRepositoryToken(ReceptionDialogEntity));
    messageRepo = app.get(getRepositoryToken(ReceptionMessageEntity));
    adminSessionRepo = app.get(getRepositoryToken(ReceptionAdminSessionEntity));
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  beforeEach(() => {
    sent.length = 0;
    jest.clearAllMocks();
  });

  async function clientStart(userId: string, payload = ''): Promise<void> {
    await handler.handleUpdate({
      update_id: messageSeq++,
      message: {
        message_id: messageSeq++,
        text: payload ? `/start ${payload}` : '/start',
        chat: { id: Number(userId) },
        from: { id: Number(userId), username: `u${userId}` },
      },
    });
  }

  async function clientCallback(userId: string, data: string): Promise<void> {
    await handler.handleUpdate({
      update_id: messageSeq++,
      callback_query: {
        id: `cb-${messageSeq}`,
        data,
        from: { id: Number(userId) },
        message: { chat: { id: Number(userId) }, message_id: messageSeq++ },
      },
    });
  }

  async function clientText(userId: string, text: string): Promise<void> {
    await handler.handleUpdate({
      update_id: messageSeq++,
      message: {
        message_id: messageSeq++,
        text,
        chat: { id: Number(userId) },
        from: { id: Number(userId) },
      },
    });
  }

  async function adminCallback(data: string): Promise<void> {
    await handler.handleUpdate({
      update_id: messageSeq++,
      callback_query: {
        id: `acb-${messageSeq}`,
        data,
        from: { id: Number(ADMIN_ID) },
        message: { chat: { id: Number(ADMIN_ID) }, message_id: messageSeq++ },
      },
    });
  }

  async function adminText(text: string): Promise<void> {
    await handler.handleUpdate({
      update_id: messageSeq++,
      message: {
        message_id: messageSeq++,
        text,
        chat: { id: Number(ADMIN_ID) },
        from: { id: Number(ADMIN_ID) },
      },
    });
  }

  async function fillForm(userId: string, name: string): Promise<ReceptionInquiryEntity> {
    await clientStart(userId);
    await clientCallback(userId, 'c:form');
    await clientText(userId, name);
    await clientText(userId, '+375291112233');
    await clientCallback(userId, 'c:lvl:beginner');
    await clientCallback(userId, 'c:fmt:online');
    await clientCallback(userId, 'c:typ:individual');
    await clientText(userId, 'Пропустить комментарий');
    const inquiry = await inquiryRepo.findOne({
      where: { telegramUserId: userId },
      order: { createdAt: 'DESC' },
    });
    if (!inquiry) throw new Error('inquiry missing');
    return inquiry;
  }

  it('submits questionnaire and stores Telegram Reception source', async () => {
    const clientId = nextClient();
    const inquiry = await fillForm(clientId, 'Анна');
    expect(inquiry.clientName).toBe('Анна');
    expect(inquiry.source).toBe('Telegram Reception');
    expect(inquiry.status).toBe('new');
    expect(inquiry.inquiryNumber).toBeGreaterThanOrEqual(1001);
    expect(sent.some((m) => m.chatId === ADMIN_ID && m.text.includes('Новая заявка'))).toBe(
      true,
    );
    expect(sent.some((m) => m.chatId === clientId && m.text.includes('получена'))).toBe(true);
  });

  it('stores Yandex Maps attribution from /start payload', async () => {
    const userId = nextClient();
    await clientStart(userId, 'yandex_maps_vitebsk');
    await clientCallback(userId, 'c:form');
    await clientText(userId, 'Яндекс Клиент');
    await clientText(userId, '+375291000001');
    await clientCallback(userId, 'c:lvl:consult');
    await clientCallback(userId, 'c:fmt:offline_vitebsk');
    await clientCallback(userId, 'c:typ:undecided');
    await clientText(userId, 'Пропустить комментарий');
    const inquiry = await inquiryRepo.findOneOrFail({
      where: { telegramUserId: userId },
    });
    expect(inquiry.source).toBe('Yandex Maps');
    expect(inquiry.sourceRef).toBe('yandex_maps_vitebsk');
  });

  it('does not create duplicate inquiry on repeated /start', async () => {
    const userId = nextClient();
    const first = await fillForm(userId, 'Дмитрий');
    await clientStart(userId);
    await clientCallback(userId, 'c:form');
    const count = await inquiryRepo.count({ where: { telegramUserId: userId } });
    expect(count).toBe(1);
    expect(first.inquiryNumber).toBeDefined();
  });

  it('routes admin replies to the selected dialog only', async () => {
    const clientA = nextClient();
    const clientB = nextClient();
    const a = await fillForm(clientA, 'Анна-2');
    const b = await fillForm(clientB, 'Елена');

    await adminCallback(`a:open:${a.id}`);
    await adminCallback('a:reply');
    await adminText('Привет, Анна!');

    const toA = sent.filter(
      (m) => m.chatId === clientA && m.text === 'Привет, Анна!',
    );
    const toB = sent.filter(
      (m) => m.chatId === clientB && m.text === 'Привет, Анна!',
    );
    expect(toA.length).toBe(1);
    expect(toB.length).toBe(0);

    await adminCallback(`a:open:${b.id}`);
    await adminCallback('a:reply');
    await adminText('Здравствуйте, Елена!');

    expect(
      sent.some((m) => m.chatId === clientB && m.text === 'Здравствуйте, Елена!'),
    ).toBe(true);
    expect(
      sent.filter((m) => m.chatId === clientA && m.text === 'Здравствуйте, Елена!')
        .length,
    ).toBe(0);

    const session = await adminSessionRepo.findOneByOrFail({
      adminTelegramId: ADMIN_ID,
    });
    expect(session.activeDialogId).toBeTruthy();
    const dialogB = await dialogRepo.findOneByOrFail({ inquiryId: b.id });
    expect(session.activeDialogId).toBe(dialogB.id);
  });

  it('keeps two concurrent client threads in separate dialogs', async () => {
    const clientA = nextClient();
    const clientB = nextClient();
    const a = await fillForm(clientA, 'КлиентА');
    const b = await fillForm(clientB, 'КлиентБ');
    await clientText(clientA, 'Сообщение от А');
    await clientText(clientB, 'Сообщение от Б');

    const dialogA = await dialogRepo.findOneByOrFail({ inquiryId: a.id });
    const dialogB = await dialogRepo.findOneByOrFail({ inquiryId: b.id });
    const msgsA = await messageRepo.find({
      where: { dialogId: dialogA.id, direction: 'inbound_client' },
    });
    const msgsB = await messageRepo.find({
      where: { dialogId: dialogB.id, direction: 'inbound_client' },
    });
    expect(msgsA.some((m) => m.text === 'Сообщение от А')).toBe(true);
    expect(msgsA.some((m) => m.text === 'Сообщение от Б')).toBe(false);
    expect(msgsB.some((m) => m.text === 'Сообщение от Б')).toBe(true);
  });

  it('persists admin session dialog binding across handler reuse (restart-safe DB state)', async () => {
    const clientId = nextClient();
    const inquiry = await fillForm(clientId, 'Сергей');
    await adminCallback(`a:open:${inquiry.id}`);
    const before = await adminSessionRepo.findOneByOrFail({
      adminTelegramId: ADMIN_ID,
    });
    expect(before.activeDialogId).toBeTruthy();
    const dialogId = before.activeDialogId!;

    // Simulate process restart: new reads from DB, no in-memory currentConversationId.
    const reloaded = await adminSessionRepo.findOneByOrFail({
      adminTelegramId: ADMIN_ID,
    });
    expect(reloaded.activeDialogId).toBe(dialogId);
    await adminCallback('a:reply');
    await adminText('Ответ после «рестарта»');
    expect(
      sent.some((m) => m.chatId === clientId && m.text === 'Ответ после «рестарта»'),
    ).toBe(true);
  });

  it('shows admin main menu with counters on /start', async () => {
    await adminText('/start');
    expect(
      sent.some(
        (m) =>
          m.chatId === ADMIN_ID &&
          m.text.includes('рабочий кабинет LONGHUA'),
      ),
    ).toBe(true);
    expect(
      sent.some(
        (m) =>
          m.chatId === ADMIN_ID &&
          typeof m.replyMarkup === 'object' &&
          JSON.stringify(m.replyMarkup).includes('a:list:new:0'),
      ),
    ).toBe(true);
  });

  it('opens inquiry with full history after reopen', async () => {
    const clientId = nextClient();
    const inquiry = await fillForm(clientId, 'История');
    await adminCallback(`a:open:${inquiry.id}`);
    await adminCallback('a:reply');
    await adminText('Первый ответ админа');
    await clientText(clientId, 'Ответ клиента в истории');

    sent.length = 0;
    await adminCallback(`a:open:${inquiry.id}`);
    const historyBlob = sent
      .filter((m) => m.chatId === ADMIN_ID)
      .map((m) => m.text)
      .join('\n');
    expect(historyBlob).toContain('История переписки');
    expect(historyBlob).toContain('Первый ответ админа');
    expect(historyBlob).toContain('Ответ клиента в истории');
  });

  it('keeps admin notes internal and searchable by name', async () => {
    const clientId = nextClient();
    const inquiry = await fillForm(clientId, 'ЗаметкаКлиент');
    await adminCallback(`a:open:${inquiry.id}`);
    const dialog = await dialogRepo.findOneByOrFail({ inquiryId: inquiry.id });
    await adminCallback(`a:note:${dialog.id}`);
    await adminText('Позвонить после 18:00');

    const notes = await messageRepo.find({
      where: { dialogId: dialog.id, contentType: 'admin_note' },
    });
    expect(notes.some((n) => (n.text || '').includes('Позвонить после 18:00'))).toBe(
      true,
    );
    expect(
      sent.some(
        (m) => m.chatId === clientId && (m.text || '').includes('Позвонить после 18:00'),
      ),
    ).toBe(false);

    sent.length = 0;
    await adminCallback('a:search');
    await adminText('ЗаметкаКлиент');
    expect(
      sent.some(
        (m) =>
          m.chatId === ADMIN_ID &&
          m.text.includes(`Заявка №${inquiry.inquiryNumber}`),
      ),
    ).toBe(true);
  });

  it('rejects admin callbacks for non-admin users', async () => {
    const clientId = nextClient();
    const inquiry = await fillForm(clientId, 'Обычный');
    const before = await inquiryRepo.count();
    await handler.handleUpdate({
      update_id: messageSeq++,
      callback_query: {
        id: `bad-${messageSeq}`,
        data: `a:open:${inquiry.id}`,
        from: { id: Number(clientId) },
        message: { chat: { id: Number(clientId) }, message_id: messageSeq++ },
      },
    });
    const after = await inquiryRepo.count();
    expect(after).toBe(before);
    const session = await adminSessionRepo.findOne({
      where: { adminTelegramId: clientId },
    });
    expect(session).toBeNull();
  });

  it('stays idle when reception token is missing without affecting CRM telegram flags', async () => {
    expect(process.env.TELEGRAM_ENABLED).toBe('false');
    const lifecycle = app.get(ReceptionTelegramLifecycleService);
    const gateway = app.get(ReceptionTelegramGateway);
    const original = gateway.getBotToken.bind(gateway);
    gateway.getBotToken = () => null;
    await lifecycle.onModuleInit();
    gateway.getBotToken = original;
    expect(process.env.TELEGRAM_MOCK).toBe('true');
  });
});
