import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  ReceptionAdminMessageRefEntity,
  ReceptionAdminSessionEntity,
  ReceptionClientSessionEntity,
  ReceptionDialogEntity,
  ReceptionInquiryEntity,
  ReceptionMessageEntity,
} from './entities';
import {
  FORMAT_OPTIONS,
  LEVEL_OPTIONS,
  RECEPTION_SOURCE_DEFAULT,
  TYPE_OPTIONS,
  labelFor,
} from './reception-copy';
import {
  adminStatusLabel,
  displayOrDash,
} from './reception-admin-copy';

@Injectable()
export class ReceptionInquiryService {
  constructor(
    @InjectRepository(ReceptionInquiryEntity)
    private readonly inquiryRepo: Repository<ReceptionInquiryEntity>,
    @InjectRepository(ReceptionDialogEntity)
    private readonly dialogRepo: Repository<ReceptionDialogEntity>,
    @InjectRepository(ReceptionMessageEntity)
    private readonly messageRepo: Repository<ReceptionMessageEntity>,
    @InjectRepository(ReceptionClientSessionEntity)
    private readonly clientSessionRepo: Repository<ReceptionClientSessionEntity>,
    @InjectRepository(ReceptionAdminSessionEntity)
    private readonly adminSessionRepo: Repository<ReceptionAdminSessionEntity>,
    @InjectRepository(ReceptionAdminMessageRefEntity)
    private readonly adminMessageRefRepo: Repository<ReceptionAdminMessageRefEntity>,
  ) {}

  async getOrCreateClientSession(params: {
    telegramUserId: string;
    telegramChatId: string;
    telegramUsername?: string | null;
  }): Promise<ReceptionClientSessionEntity> {
    let row = await this.clientSessionRepo.findOne({
      where: { telegramUserId: params.telegramUserId },
    });
    if (!row) {
      row = this.clientSessionRepo.create({
        telegramUserId: params.telegramUserId,
        telegramChatId: params.telegramChatId,
        telegramUsername: params.telegramUsername ?? null,
        step: 'idle',
      });
    } else {
      row.telegramChatId = params.telegramChatId;
      row.telegramUsername = params.telegramUsername ?? row.telegramUsername;
    }
    return this.clientSessionRepo.save(row);
  }

  saveClientSession(
    session: ReceptionClientSessionEntity,
  ): Promise<ReceptionClientSessionEntity> {
    return this.clientSessionRepo.save(session);
  }

  async findOpenInquiryForUser(
    telegramUserId: string,
  ): Promise<ReceptionInquiryEntity | null> {
    return this.inquiryRepo.findOne({
      where: {
        telegramUserId,
        status: In(['new', 'active', 'awaiting_reply']),
      },
      order: { createdAt: 'DESC' },
    });
  }

  async findOpenDialogForUser(
    telegramUserId: string,
  ): Promise<ReceptionDialogEntity | null> {
    return this.dialogRepo.findOne({
      where: { telegramUserId, status: 'open' },
      order: { updatedAt: 'DESC' },
      relations: { inquiry: true },
    });
  }

  /** Prefer Postgres sequence; fall back for e2e synchronize without migration. */
  private async allocateInquiryNumber(): Promise<number> {
    try {
      await this.inquiryRepo.query(`
        CREATE SEQUENCE IF NOT EXISTS reception_inquiry_number_seq
        START WITH 1001 INCREMENT BY 1
      `);
      const rows = (await this.inquiryRepo.query(
        `SELECT nextval('reception_inquiry_number_seq') AS n`,
      )) as Array<{ n: string | number }>;
      return Number(rows[0]?.n);
    } catch {
      const raw = await this.inquiryRepo
        .createQueryBuilder('i')
        .select('COALESCE(MAX(i.inquiry_number), 1000)', 'max')
        .getRawOne<{ max: string | number }>();
      return Number(raw?.max ?? 1000) + 1;
    }
  }

  async submitInquiryFromSession(
    session: ReceptionClientSessionEntity,
  ): Promise<{ inquiry: ReceptionInquiryEntity; dialog: ReceptionDialogEntity }> {
    const existing = await this.findOpenInquiryForUser(session.telegramUserId);
    if (existing) {
      const dialog =
        (await this.findOpenDialogForUser(session.telegramUserId)) ??
        (await this.ensureDialog(existing));
      return { inquiry: existing, dialog };
    }

    const inquiryNumber = await this.allocateInquiryNumber();
    const inquiry = await this.inquiryRepo.save(
      this.inquiryRepo.create({
        inquiryNumber,
        telegramUserId: session.telegramUserId,
        telegramChatId: session.telegramChatId,
        telegramUsername: session.telegramUsername,
        clientName: (session.draftName ?? '').trim() || 'Клиент',
        phone: session.draftPhone,
        chineseLevel: session.draftChineseLevel ?? 'consult',
        lessonFormat: session.draftLessonFormat ?? 'online',
        lessonType: session.draftLessonType ?? 'undecided',
        comment: session.draftComment,
        source: session.pendingSource || RECEPTION_SOURCE_DEFAULT,
        sourceRef: session.pendingSourceRef,
        status: 'new',
      }),
    );

    const dialog = await this.ensureDialog(inquiry);
    session.activeInquiryId = inquiry.id;
    session.step = 'chatting';
    session.draftName = null;
    session.draftPhone = null;
    session.draftChineseLevel = null;
    session.draftLessonFormat = null;
    session.draftLessonType = null;
    session.draftComment = null;
    await this.clientSessionRepo.save(session);

    await this.addSystemMessage(
      dialog.id,
      `Заявка #${inquiry.inquiryNumber} создана`,
    );

    return { inquiry, dialog };
  }

  async ensureDialog(
    inquiry: ReceptionInquiryEntity,
  ): Promise<ReceptionDialogEntity> {
    const existing = await this.dialogRepo.findOne({
      where: { inquiryId: inquiry.id, status: 'open' },
    });
    if (existing) return existing;
    return this.dialogRepo.save(
      this.dialogRepo.create({
        inquiryId: inquiry.id,
        telegramUserId: inquiry.telegramUserId,
        telegramChatId: inquiry.telegramChatId,
        status: 'open',
      }),
    );
  }

  async addMessage(params: {
    dialogId: string;
    direction: 'inbound_client' | 'outbound_admin' | 'system';
    text?: string | null;
    contentType?: string;
    fileId?: string | null;
    telegramMessageId?: number | null;
    senderTelegramId?: string | null;
    deliveryStatus?: string | null;
  }): Promise<ReceptionMessageEntity> {
    return this.messageRepo.save(
      this.messageRepo.create({
        dialogId: params.dialogId,
        direction: params.direction,
        text: params.text ?? null,
        contentType: params.contentType ?? 'text',
        fileId: params.fileId ?? null,
        telegramMessageId:
          params.telegramMessageId != null
            ? String(params.telegramMessageId)
            : null,
        senderTelegramId: params.senderTelegramId ?? null,
        deliveryStatus: params.deliveryStatus ?? null,
      }),
    );
  }

  addSystemMessage(dialogId: string, text: string): Promise<ReceptionMessageEntity> {
    return this.addMessage({
      dialogId,
      direction: 'system',
      text,
      contentType: 'text',
    });
  }

  async listInquiries(params: {
    filter: string;
    page: number;
    pageSize?: number;
  }): Promise<{ rows: ReceptionInquiryEntity[]; total: number }> {
    const pageSize = params.pageSize ?? 5;
    const page = Math.max(0, params.page);
    const where =
      params.filter === 'all'
        ? {}
        : params.filter === 'active'
          ? { status: In(['active', 'awaiting_reply'] as const) }
          : params.filter === 'awaiting_reply'
            ? { status: 'awaiting_reply' as const }
            : params.filter === 'closed'
              ? { status: 'closed' as const }
              : { status: 'new' as const };

    const [rows, total] = await this.inquiryRepo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: page * pageSize,
      take: pageSize,
    });
    return { rows, total };
  }

  findInquiryById(id: string): Promise<ReceptionInquiryEntity | null> {
    return this.inquiryRepo.findOne({ where: { id } });
  }

  findDialogById(id: string): Promise<ReceptionDialogEntity | null> {
    return this.dialogRepo.findOne({
      where: { id },
      relations: { inquiry: true },
    });
  }

  async listDialogMessages(
    dialogId: string,
    limit = 20,
  ): Promise<ReceptionMessageEntity[]> {
    const rows = await this.messageRepo.find({
      where: { dialogId },
      order: { createdAt: 'DESC' },
      take: limit,
    });
    return rows.reverse();
  }

  /** Full chronological history for admin reopen (no silent truncation). */
  async listAllDialogMessages(
    dialogId: string,
  ): Promise<ReceptionMessageEntity[]> {
    return this.messageRepo.find({
      where: { dialogId },
      order: { createdAt: 'ASC' },
    });
  }

  async countInquiriesByFilter(
    filter: string,
  ): Promise<number> {
    const where =
      filter === 'all'
        ? {}
        : filter === 'active'
          ? { status: In(['active', 'awaiting_reply'] as const) }
          : filter === 'awaiting_reply'
            ? { status: 'awaiting_reply' as const }
            : filter === 'closed'
              ? { status: 'closed' as const }
              : { status: 'new' as const };
    return this.inquiryRepo.count({ where });
  }

  async countMenuBadges(): Promise<{ newCount: number; awaitingCount: number }> {
    const [newCount, awaitingCount] = await Promise.all([
      this.countInquiriesByFilter('new'),
      this.countInquiriesByFilter('awaiting_reply'),
    ]);
    return { newCount, awaitingCount };
  }

  async searchInquiries(
    query: string,
    limit = 10,
  ): Promise<ReceptionInquiryEntity[]> {
    const q = query.trim();
    if (!q) return [];
    const qb = this.inquiryRepo
      .createQueryBuilder('i')
      .orderBy('i.created_at', 'DESC')
      .take(limit);

    const asNumber = Number(q.replace(/^#/, ''));
    if (Number.isFinite(asNumber) && /^\d+$/.test(q.replace(/^#/, ''))) {
      qb.where('i.inquiry_number = :num', { num: asNumber });
    } else {
      qb.where(
        `(i.client_name ILIKE :like OR COALESCE(i.phone, '') ILIKE :like OR COALESCE(i.telegram_username, '') ILIKE :like)`,
        { like: `%${q}%` },
      );
    }
    return qb.getMany();
  }

  async addAdminNote(params: {
    dialogId: string;
    adminTelegramId: string;
    text: string;
  }): Promise<ReceptionMessageEntity> {
    return this.addMessage({
      dialogId: params.dialogId,
      direction: 'system',
      contentType: 'admin_note',
      text: `📝 Заметка: ${params.text.trim()}`,
      senderTelegramId: params.adminTelegramId,
    });
  }

  async setInquiryStatus(
    inquiryId: string,
    status: ReceptionInquiryEntity['status'],
  ): Promise<void> {
    await this.inquiryRepo.update({ id: inquiryId }, { status });
  }

  async closeDialog(dialogId: string): Promise<void> {
    const dialog = await this.findDialogById(dialogId);
    if (!dialog) return;
    dialog.status = 'closed';
    await this.dialogRepo.save(dialog);
    await this.setInquiryStatus(dialog.inquiryId, 'closed');
  }

  async getOrCreateAdminSession(
    adminTelegramId: string,
  ): Promise<ReceptionAdminSessionEntity> {
    let row = await this.adminSessionRepo.findOne({
      where: { adminTelegramId },
    });
    if (!row) {
      row = this.adminSessionRepo.create({
        adminTelegramId,
        mode: 'idle',
        listFilter: 'new',
        listPage: 0,
        activeDialogId: null,
      });
    }
    return this.adminSessionRepo.save(row);
  }

  saveAdminSession(
    session: ReceptionAdminSessionEntity,
  ): Promise<ReceptionAdminSessionEntity> {
    return this.adminSessionRepo.save(session);
  }

  async rememberAdminMessageRef(params: {
    adminTelegramId: string;
    telegramMessageId: number | string;
    dialogId: string;
  }): Promise<void> {
    await this.adminMessageRefRepo.save(
      this.adminMessageRefRepo.create({
        adminTelegramId: params.adminTelegramId,
        telegramMessageId: String(params.telegramMessageId),
        dialogId: params.dialogId,
      }),
    );
  }

  findDialogByAdminReply(
    adminTelegramId: string,
    replyToMessageId: number | string,
  ): Promise<ReceptionDialogEntity | null> {
    return this.adminMessageRefRepo
      .findOne({
        where: {
          adminTelegramId,
          telegramMessageId: String(replyToMessageId),
        },
      })
      .then(async (ref) => {
        if (!ref) return null;
        return this.findDialogById(ref.dialogId);
      });
  }

  formatInquiryListItem(inquiry: ReceptionInquiryEntity): string {
    const username = inquiry.telegramUsername
      ? `@${inquiry.telegramUsername.replace(/^@/, '')}`
      : null;
    return [
      `Заявка №${inquiry.inquiryNumber}`,
      '',
      `👤 ${displayOrDash(inquiry.clientName)}`,
      `📚 ${labelFor(LEVEL_OPTIONS, inquiry.chineseLevel)}`,
      `🏫 Формат: ${labelFor(FORMAT_OPTIONS, inquiry.lessonFormat)}`,
      `👥 Занятия: ${labelFor(TYPE_OPTIONS, inquiry.lessonType)}`,
      username ? `📱 Контакт: Telegram ${username}` : `📱 Контакт: ${displayOrDash(inquiry.phone)}`,
      `${adminStatusLabel(inquiry.status)}`,
    ].join('\n');
  }

  formatInquiryCard(inquiry: ReceptionInquiryEntity): string {
    const username = inquiry.telegramUsername
      ? `@${inquiry.telegramUsername.replace(/^@/, '')}`
      : 'Не указано';
    return [
      `Заявка №${inquiry.inquiryNumber}`,
      '',
      `👤 Имя: ${displayOrDash(inquiry.clientName)}`,
      `📞 Телефон: ${displayOrDash(inquiry.phone)}`,
      `💬 Telegram: ${username}`,
      `📚 Уровень китайского: ${labelFor(LEVEL_OPTIONS, inquiry.chineseLevel)}`,
      `🏫 Формат: ${labelFor(FORMAT_OPTIONS, inquiry.lessonFormat)}`,
      `👥 Тип занятий: ${labelFor(TYPE_OPTIONS, inquiry.lessonType)}`,
      `📝 Пожелания: ${displayOrDash(inquiry.comment)}`,
      '',
      `Статус: ${adminStatusLabel(inquiry.status)}.`,
    ].join('\n');
  }

  formatHistoryLine(row: ReceptionMessageEntity): string {
    const when = row.createdAt
      ? new Date(row.createdAt).toLocaleString('ru-RU', {
          timeZone: 'Europe/Minsk',
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    if (row.contentType === 'admin_note' || (row.text || '').startsWith('📝 Заметка:')) {
      return `${when} · 📝 ${row.text || 'Заметка'}`;
    }
    const who =
      row.direction === 'inbound_client'
        ? 'Клиент'
        : row.direction === 'outbound_admin'
          ? 'Админ'
          : 'Система';
    return `${when} · ${who}: ${row.text || `[${row.contentType}]`}`;
  }
}
