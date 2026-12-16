import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import {
  JourneyAwardEntity,
  JourneyMetricKind,
  JourneySubjectType,
  JourneyTitleEntity,
  JOURNEY_STUDENT_PERIOD,
  JOURNEY_TEACHER_PERIOD,
} from './entities';
import {
  JOURNEY_TITLE_SEEDS,
  LEGACY_MONTHLY_TEACHER_TITLE_CODES,
} from './journey-catalog';

@Injectable()
export class JourneyAwardsService {
  constructor(
    @InjectRepository(JourneyTitleEntity)
    private readonly titleRepo: Repository<JourneyTitleEntity>,
    @InjectRepository(JourneyAwardEntity)
    private readonly awardRepo: Repository<JourneyAwardEntity>,
  ) {}

  /**
   * Idempotent catalog ensure:
   * - upserts active seeds (lifetime + expanded catalog)
   * - deactivates legacy monthly teacher titles (awards rows kept)
   */
  async ensureCatalog(): Promise<void> {
    for (const seed of JOURNEY_TITLE_SEEDS) {
      const existing = await this.titleRepo.findOne({ where: { code: seed.code } });
      if (existing) {
        existing.audience = seed.audience;
        existing.threshold = seed.threshold;
        existing.sortOrder = seed.sortOrder;
        existing.isActive = true;
        existing.iconKey = seed.iconKey;
        existing.title = seed.title;
        existing.description = seed.description;
        existing.category = seed.category;
        existing.rarity = seed.rarity;
        existing.isSecret = Boolean(seed.isSecret);
        existing.metricKind = seed.metricKind;
        existing.displayPriority = seed.displayPriority;
        existing.isFinancePrivate = Boolean(seed.isFinancePrivate);
        await this.titleRepo.save(existing);
        continue;
      }
      await this.titleRepo.save(
        this.titleRepo.create({
          code: seed.code,
          audience: seed.audience,
          threshold: seed.threshold,
          sortOrder: seed.sortOrder,
          isActive: true,
          iconKey: seed.iconKey,
          title: seed.title,
          description: seed.description,
          category: seed.category,
          rarity: seed.rarity,
          isSecret: Boolean(seed.isSecret),
          metricKind: seed.metricKind,
          displayPriority: seed.displayPriority,
          isFinancePrivate: Boolean(seed.isFinancePrivate),
        }),
      );
    }

    for (const code of LEGACY_MONTHLY_TEACHER_TITLE_CODES) {
      const legacy = await this.titleRepo.findOne({ where: { code } });
      if (legacy && legacy.isActive) {
        legacy.isActive = false;
        await this.titleRepo.save(legacy);
      }
    }
  }

  listActiveTitles(audience: 'teacher' | 'student'): Promise<JourneyTitleEntity[]> {
    return this.titleRepo.find({
      where: [
        { audience, isActive: true },
        { audience: 'special', isActive: true },
      ],
      order: { sortOrder: 'ASC', threshold: 'ASC' },
    });
  }

  listAllTitles(): Promise<JourneyTitleEntity[]> {
    return this.titleRepo.find({ order: { audience: 'ASC', sortOrder: 'ASC' } });
  }

  async findTitleByCode(code: string): Promise<JourneyTitleEntity> {
    const title = await this.titleRepo.findOne({ where: { code } });
    if (!title) throw new NotFoundException(`Journey title not found: ${code}`);
    return title;
  }

  async listAwards(params: {
    subjectType: JourneySubjectType;
    subjectId: string;
    periodKey?: string;
  }): Promise<JourneyAwardEntity[]> {
    return this.awardRepo.find({
      where: {
        subjectType: params.subjectType,
        subjectId: params.subjectId,
        ...(params.periodKey ? { periodKey: params.periodKey } : {}),
      },
      relations: { title: true },
      order: { awardedAt: 'DESC' },
    });
  }

  async listUnacked(params: {
    subjectType: JourneySubjectType;
    subjectId: string;
  }): Promise<JourneyAwardEntity[]> {
    return this.awardRepo.find({
      where: {
        subjectType: params.subjectType,
        subjectId: params.subjectId,
        notifiedAt: IsNull(),
      },
      relations: { title: true },
      order: { awardedAt: 'ASC' },
    });
  }

  /**
   * Quietly mark old unacked awards as notified so historical backfill / heal
   * rows do not spam the in-app «Новое достижение» dialog after every login.
   * Does not delete awards; only sets notified_at when awarded_at is older than
   * maxAgeMs (default 72h).
   */
  async ackStaleUnacked(params: {
    subjectType: JourneySubjectType;
    subjectId: string;
    maxAgeMs?: number;
  }): Promise<number> {
    const maxAgeMs = params.maxAgeMs ?? 72 * 60 * 60 * 1000;
    const cutoff = new Date(Date.now() - maxAgeMs);
    const result = await this.awardRepo
      .createQueryBuilder()
      .update(JourneyAwardEntity)
      .set({ notifiedAt: () => 'NOW()' })
      .where('subject_type = :subjectType', { subjectType: params.subjectType })
      .andWhere('subject_id = :subjectId', { subjectId: params.subjectId })
      .andWhere('notified_at IS NULL')
      .andWhere('awarded_at < :cutoff', { cutoff })
      .execute();
    return result.affected ?? 0;
  }

  async ackNotifications(params: {
    subjectType: JourneySubjectType;
    subjectId: string;
    awardIds?: string[];
  }): Promise<number> {
    const qb = this.awardRepo
      .createQueryBuilder()
      .update(JourneyAwardEntity)
      .set({ notifiedAt: () => 'NOW()' })
      .where('subject_type = :subjectType', { subjectType: params.subjectType })
      .andWhere('subject_id = :subjectId', { subjectId: params.subjectId })
      .andWhere('notified_at IS NULL');
    if (params.awardIds?.length) {
      qb.andWhere('id IN (:...ids)', { ids: params.awardIds });
    }
    const result = await qb.execute();
    return result.affected ?? 0;
  }

  /**
   * Safe additive correction: if an award already exists but awardedAt is later
   * than a reliably computed historical crossing date, move awardedAt earlier.
   * Never deletes rows; never invents later dates.
   */
  async correctAwardedAtIfEarlier(params: {
    subjectType: JourneySubjectType;
    subjectId: string;
    periodKey: string;
    awardedAtByCode: Record<string, Date | null | undefined>;
  }): Promise<number> {
    const codes = Object.keys(params.awardedAtByCode).filter((code) => {
      const d = params.awardedAtByCode[code];
      return d instanceof Date && !Number.isNaN(d.getTime());
    });
    if (codes.length === 0) return 0;

    const existing = await this.awardRepo.find({
      where: {
        subjectType: params.subjectType,
        subjectId: params.subjectId,
        periodKey: params.periodKey,
        titleCode: In(codes),
      },
    });

    let corrected = 0;
    for (const row of existing) {
      const historical = params.awardedAtByCode[row.titleCode];
      if (!(historical instanceof Date) || Number.isNaN(historical.getTime())) {
        continue;
      }
      const current = row.awardedAt ? new Date(row.awardedAt) : null;
      if (current && !Number.isNaN(current.getTime()) && current.getTime() <= historical.getTime()) {
        continue;
      }
      row.awardedAt = historical;
      if (row.notifiedAt) {
        row.notifiedAt = historical;
      }
      await this.awardRepo.save(row);
      corrected += 1;
    }
    return corrected;
  }

  /**
   * Grant active titles for one metric_kind with threshold <= metricValue.
   * Idempotent via unique (subject, title, period).
   */
  async syncThresholdAwards(params: {
    subjectType: JourneySubjectType;
    subjectId: string;
    audience: 'teacher' | 'student';
    periodKey: string;
    metricValue: number;
    metricKind?: JourneyMetricKind;
    /**
     * Optional per-title awardedAt (historical). Keys = title codes.
     * Missing keys fall back to awardedAtDefault or now.
     */
    awardedAtByCode?: Record<string, Date | null | undefined>;
    awardedAtDefault?: Date | null;
    /** When true, mark as already notified (historical backfill — no congrats spam). */
    markNotified?: boolean;
  }): Promise<{ granted: JourneyAwardEntity[]; skipped: number }> {
    const titles = await this.listActiveTitles(params.audience);
    const eligible = titles.filter((t) => {
      if (t.metricKind === 'manual_only') return false;
      if (params.metricKind && t.metricKind !== params.metricKind) return false;
      if (!params.metricKind) {
        // Legacy callers without metricKind: only classic lesson/visit ladders.
        const legacyKinds: JourneyMetricKind[] =
          params.audience === 'teacher'
            ? ['teacher_lessons']
            : ['student_visits'];
        if (!legacyKinds.includes(t.metricKind)) return false;
      }
      return t.threshold != null && t.threshold <= params.metricValue;
    });
    if (eligible.length === 0) {
      return { granted: [], skipped: 0 };
    }

    const existing = await this.awardRepo.find({
      where: {
        subjectType: params.subjectType,
        subjectId: params.subjectId,
        periodKey: params.periodKey,
        titleCode: In(eligible.map((t) => t.code)),
      },
    });
    const have = new Set(existing.map((a) => a.titleCode));
    const granted: JourneyAwardEntity[] = [];
    let skipped = 0;

    for (const title of eligible) {
      if (have.has(title.code)) {
        skipped += 1;
        continue;
      }
      const historical = params.awardedAtByCode?.[title.code];
      const historicalOk =
        historical instanceof Date && !Number.isNaN(historical.getTime());
      const defaultOk =
        params.awardedAtDefault instanceof Date &&
        !Number.isNaN(params.awardedAtDefault.getTime());
      const awardedAt = historicalOk
        ? historical
        : defaultOk
          ? params.awardedAtDefault!
          : new Date();
      try {
        const row = await this.awardRepo.save(
          this.awardRepo.create({
            subjectType: params.subjectType,
            subjectId: params.subjectId,
            titleCode: title.code,
            periodKey: params.periodKey,
            source: 'auto',
            metricValue: Math.max(params.metricValue, title.threshold ?? 0),
            awardedAt,
            awardedByUserId: null,
            reason: null,
            notifiedAt: params.markNotified ? awardedAt : null,
          }),
        );
        granted.push(row);
      } catch {
        skipped += 1;
      }
    }
    return { granted, skipped };
  }

  async grantManual(params: {
    subjectType: JourneySubjectType;
    subjectId: string;
    titleCode: string;
    periodKey?: string | null;
    metricValue?: number;
    reason: string;
    awardedByUserId: string;
  }): Promise<JourneyAwardEntity> {
    const reason = params.reason?.trim();
    if (!reason) {
      throw new BadRequestException('Manual award requires a reason');
    }
    const title = await this.findTitleByCode(params.titleCode);
    const periodKey =
      params.periodKey?.trim() ||
      (params.subjectType === 'student'
        ? JOURNEY_STUDENT_PERIOD
        : JOURNEY_TEACHER_PERIOD);

    const existing = await this.awardRepo.findOne({
      where: {
        subjectType: params.subjectType,
        subjectId: params.subjectId,
        titleCode: title.code,
        periodKey,
      },
    });
    if (existing) {
      throw new BadRequestException('Award already exists for this period');
    }

    return this.awardRepo.save(
      this.awardRepo.create({
        subjectType: params.subjectType,
        subjectId: params.subjectId,
        titleCode: title.code,
        periodKey,
        source: 'manual',
        metricValue: params.metricValue ?? 0,
        awardedAt: new Date(),
        awardedByUserId: params.awardedByUserId,
        reason,
        notifiedAt: null,
      }),
    );
  }

  async updateTitle(params: {
    code: string;
    threshold?: number | null;
    isActive?: boolean;
    title?: string;
    description?: string | null;
    sortOrder?: number;
    category?: JourneyTitleEntity['category'];
    rarity?: JourneyTitleEntity['rarity'];
    isSecret?: boolean;
    metricKind?: JourneyMetricKind;
    displayPriority?: number;
    isFinancePrivate?: boolean;
    iconKey?: string | null;
  }): Promise<JourneyTitleEntity> {
    const row = await this.findTitleByCode(params.code);
    if (params.threshold !== undefined) row.threshold = params.threshold;
    if (params.isActive !== undefined) row.isActive = params.isActive;
    if (params.title !== undefined) row.title = params.title.trim();
    if (params.description !== undefined) row.description = params.description;
    if (params.sortOrder !== undefined) row.sortOrder = params.sortOrder;
    if (params.category !== undefined) row.category = params.category;
    if (params.rarity !== undefined) row.rarity = params.rarity;
    if (params.isSecret !== undefined) row.isSecret = params.isSecret;
    if (params.metricKind !== undefined) row.metricKind = params.metricKind;
    if (params.displayPriority !== undefined) {
      row.displayPriority = params.displayPriority;
    }
    if (params.isFinancePrivate !== undefined) {
      row.isFinancePrivate = params.isFinancePrivate;
    }
    if (params.iconKey !== undefined) row.iconKey = params.iconKey;
    return this.titleRepo.save(row);
  }

  resolveProgress(
    titles: JourneyTitleEntity[],
    metricValue: number,
  ): {
    currentTitle: JourneyTitleEntity | null;
    nextTitle: JourneyTitleEntity | null;
    remaining: number | null;
  } {
    // Hero current/next uses the original lifetime ladder only (not filler thresholds).
    const careerCodes = new Set([
      'teacher_panda_novice',
      'teacher_brush_tamer',
      'teacher_dragon_trainer',
      'teacher_bamboo_keeper',
      'teacher_five_tones',
      'teacher_sky_dragon',
      'teacher_longhua_legend',
      'student_first_step',
      'student_bamboo_path',
      'student_dragon_disciple',
      'student_jade_sage',
      'student_ascended_dragon',
      'student_legend',
    ]);
    const ordered = [...titles]
      .filter(
        (t) =>
          t.threshold != null &&
          careerCodes.has(t.code) &&
          (t.metricKind === 'teacher_lessons' ||
            t.metricKind === 'student_visits'),
      )
      .sort((a, b) => (a.threshold ?? 0) - (b.threshold ?? 0));
    let current: JourneyTitleEntity | null = null;
    let next: JourneyTitleEntity | null = null;
    for (const title of ordered) {
      if ((title.threshold ?? 0) <= metricValue) {
        current = title;
      } else {
        next = title;
        break;
      }
    }
    return {
      currentTitle: current,
      nextTitle: next,
      remaining:
        next?.threshold != null
          ? Math.max(0, next.threshold - metricValue)
          : null,
    };
  }
}
