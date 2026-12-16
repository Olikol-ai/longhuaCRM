import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, Repository } from 'typeorm';
import { TelegramService } from '../telegram/telegram.service';
import { UserEntity } from '../users/entities/user.entity';
import { StudentEntity } from '../students/entities/student.entity';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import {
  JourneyAwardEntity,
  JourneyNotificationOutboxEntity,
  JourneyOutboxStatus,
} from './entities';

const RARITY_RU: Record<string, string> = {
  common: 'Обычное',
  rare: 'Редкое',
  epic: 'Эпическое',
  legendary: 'Легендарное',
};

@Injectable()
export class JourneyNotifyService {
  private readonly logger = new Logger(JourneyNotifyService.name);

  constructor(
    @InjectRepository(JourneyNotificationOutboxEntity)
    private readonly outboxRepo: Repository<JourneyNotificationOutboxEntity>,
    @InjectRepository(JourneyAwardEntity)
    private readonly awardRepo: Repository<JourneyAwardEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(StudentEntity)
    private readonly studentRepo: Repository<StudentEntity>,
    @InjectRepository(TeacherEntity)
    private readonly teacherRepo: Repository<TeacherEntity>,
    private readonly telegram: TelegramService,
  ) {}

  async enqueueAwards(awardIds: string[]): Promise<void> {
    for (const awardId of awardIds) {
      const existing = await this.outboxRepo.findOne({ where: { awardId } });
      if (existing) continue;
      try {
        await this.outboxRepo.save(
          this.outboxRepo.create({
            awardId,
            status: 'pending',
            attempts: 0,
            lastError: null,
            nextAttemptAt: new Date(),
            sentAt: null,
          }),
        );
      } catch {
        // unique race
      }
    }
  }

  async processPending(limit = 20): Promise<number> {
    const now = new Date();
    const rows = await this.outboxRepo.find({
      where: [
        { status: 'pending' as JourneyOutboxStatus, nextAttemptAt: LessThanOrEqual(now) },
        { status: 'failed' as JourneyOutboxStatus, nextAttemptAt: LessThanOrEqual(now) },
      ],
      order: { createdAt: 'ASC' },
      take: limit,
    });
    if (rows.length === 0) return 0;

    const awards = await this.awardRepo.find({
      where: { id: In(rows.map((r) => r.awardId)) },
      relations: { title: true },
    });
    const byId = new Map(awards.map((a) => [a.id, a]));

    // Group by subject for combined messages
    const bySubject = new Map<string, JourneyNotificationOutboxEntity[]>();
    for (const row of rows) {
      const award = byId.get(row.awardId);
      if (!award) continue;
      const key = `${award.subjectType}:${award.subjectId}`;
      const list = bySubject.get(key) ?? [];
      list.push(row);
      bySubject.set(key, list);
    }

    let processed = 0;
    for (const [key, subjectRows] of bySubject) {
      const [subjectType, subjectId] = key.split(':');
      const telegramId = await this.resolveTelegramId(
        subjectType as 'teacher' | 'student',
        subjectId,
      );
      const subjectAwards = subjectRows
        .map((r) => byId.get(r.awardId))
        .filter((a): a is JourneyAwardEntity => Boolean(a));

      if (!telegramId) {
        for (const row of subjectRows) {
          row.status = 'skipped';
          row.lastError = 'Ожидает привязки Telegram';
          row.attempts += 1;
          row.nextAttemptAt = null;
          await this.outboxRepo.save(row);
          processed += 1;
        }
        continue;
      }

      const text = this.formatMessage(subjectAwards);
      try {
        const result = await this.telegram.sendMessage(telegramId, text);
        if (!result?.ok) {
          const message =
            result?.description ||
            result?.error ||
            'Telegram API отклонил отправку';
          throw new Error(String(message));
        }
        const sentAt = new Date();
        for (const row of subjectRows) {
          row.status = 'sent';
          row.sentAt = sentAt;
          row.attempts += 1;
          row.lastError = null;
          row.nextAttemptAt = null;
          await this.outboxRepo.save(row);
          processed += 1;
        }
      } catch (error) {
        const message = (error as Error).message || 'Telegram send failed';
        this.logger.warn(`Journey Telegram notify failed: ${message}`);
        for (const row of subjectRows) {
          row.status = 'failed';
          row.attempts += 1;
          row.lastError = message;
          row.nextAttemptAt = new Date(
            Date.now() + Math.min(60, 5 * row.attempts) * 60_000,
          );
          await this.outboxRepo.save(row);
          processed += 1;
        }
      }
    }
    return processed;
  }

  /**
   * Historical backfill enqueued Telegram rows while awards were already marked
   * notified for the UI. Never spam users — settle those rows as skipped.
   * Safe / additive: no deletes.
   */
  async settleHistoricalPending(limit = 100): Promise<number> {
    const rows = await this.outboxRepo.find({
      where: { status: 'pending' as JourneyOutboxStatus },
      relations: { award: true },
      order: { createdAt: 'ASC' },
      take: limit,
    });
    let n = 0;
    for (const row of rows) {
      const award = row.award;
      if (!award?.notifiedAt) continue;
      if ((row.attempts || 0) > 0) continue;
      row.status = 'skipped';
      row.lastError = 'Историческое начисление — Telegram не отправляется';
      row.attempts = Math.max(1, row.attempts || 0);
      row.nextAttemptAt = null;
      await this.outboxRepo.save(row);
      n += 1;
    }
    return n;
  }

  /** Re-queue skipped rows when user links Telegram. */
  async requeueSkippedForUser(userId: string): Promise<number> {
    const teacher = await this.teacherRepo.findOne({ where: { userId } });
    const student = await this.studentRepo.findOne({ where: { userId } });
    const subjects: Array<{ type: 'teacher' | 'student'; id: string }> = [];
    if (teacher) subjects.push({ type: 'teacher', id: teacher.id });
    if (student) subjects.push({ type: 'student', id: student.id });
    if (subjects.length === 0) return 0;

    let n = 0;
    for (const subject of subjects) {
      const awards = await this.awardRepo.find({
        where: { subjectType: subject.type, subjectId: subject.id },
        select: ['id'],
      });
      if (!awards.length) continue;
      const skipped = await this.outboxRepo.find({
        where: {
          awardId: In(awards.map((a) => a.id)),
          status: 'skipped',
        },
      });
      for (const row of skipped) {
        // Do not re-queue historical backfill skips.
        if (/историческ/i.test(String(row.lastError || ''))) continue;
        row.status = 'pending';
        row.nextAttemptAt = new Date();
        row.lastError = null;
        await this.outboxRepo.save(row);
        n += 1;
      }
    }
    return n;
  }

  async listOutbox(limit = 50): Promise<
    Array<
      JourneyNotificationOutboxEntity & {
        displayStatus: string;
        awardTitle: string | null;
        titleCode: string | null;
        subjectType: string | null;
      }
    >
  > {
    const rows = await this.outboxRepo.find({
      order: { updatedAt: 'DESC' },
      take: limit,
      relations: { award: { title: true } },
    });
    return rows.map((row) => {
      const displayStatus = this.displayStatusFor(row);
      return Object.assign(row, {
        displayStatus,
        awardTitle: row.award?.title?.title ?? null,
        titleCode: row.award?.titleCode ?? null,
        subjectType: row.award?.subjectType ?? null,
      });
    });
  }

  private displayStatusFor(row: JourneyNotificationOutboxEntity): string {
    if (row.status === 'sent') return 'Отправлено';
    if (row.status === 'failed') return 'Ошибка отправки';
    if (row.status === 'pending') return 'Ожидает отправки';
    if (row.status === 'skipped') {
      const err = String(row.lastError || '');
      if (/привязк|не привязан/i.test(err)) return 'Ожидает привязки Telegram';
      if (/историческ/i.test(err)) return 'Пропущено (история)';
      return 'Пропущено';
    }
    return row.status;
  }

  private async resolveTelegramId(
    subjectType: 'teacher' | 'student',
    subjectId: string,
  ): Promise<string | null> {
    if (subjectType === 'teacher') {
      const teacher = await this.teacherRepo.findOne({ where: { id: subjectId } });
      if (teacher?.telegramId) return teacher.telegramId;
      if (teacher?.userId) {
        const user = await this.userRepo.findOne({ where: { id: teacher.userId } });
        return user?.telegramId || null;
      }
      return null;
    }
    const student = await this.studentRepo.findOne({ where: { id: subjectId } });
    if (student?.telegramId) return student.telegramId;
    if (student?.userId) {
      const user = await this.userRepo.findOne({ where: { id: student.userId } });
      return user?.telegramId || null;
    }
    return null;
  }

  private formatMessage(awards: JourneyAwardEntity[]): string {
    if (awards.length === 1) {
      const a = awards[0];
      const title = a.title;
      const rarity = RARITY_RU[title?.rarity || 'common'] || 'Обычное';
      return [
        '🏆 НОВОЕ ДОСТИЖЕНИЕ!',
        '',
        `🐉 «${title?.title || a.titleCode}»`,
        '',
        title?.description || '',
        '',
        `Редкость: ${rarity}.`,
        '',
        'Достижение получено. Путь LONGHUA продолжается!',
      ]
        .filter((line) => line !== undefined)
        .join('\n');
    }
    const lines = ['🏆 НОВЫЕ ДОСТИЖЕНИЯ!', ''];
    for (const a of awards) {
      const rarity = RARITY_RU[a.title?.rarity || 'common'] || 'Обычное';
      lines.push(`🐉 «${a.title?.title || a.titleCode}» (${rarity})`);
    }
    lines.push('', 'Достижения получены. Путь LONGHUA продолжается!');
    return lines.join('\n');
  }
}
