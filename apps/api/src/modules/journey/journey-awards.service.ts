import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import {
  JourneyAwardEntity,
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
   * - upserts active seeds (lifetime teacher + student)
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
      where: { audience, isActive: true },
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
   * Grant all active threshold titles with threshold <= metricValue.
   * Idempotent via unique (subject, title, period).
   */
  async syncThresholdAwards(params: {
    subjectType: JourneySubjectType;
    subjectId: string;
    audience: 'teacher' | 'student';
    periodKey: string;
    metricValue: number;
  }): Promise<{ granted: JourneyAwardEntity[]; skipped: number }> {
    const titles = await this.listActiveTitles(params.audience);
    const eligible = titles.filter(
      (t) => t.threshold != null && t.threshold <= params.metricValue,
    );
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
      try {
        const row = await this.awardRepo.save(
          this.awardRepo.create({
            subjectType: params.subjectType,
            subjectId: params.subjectId,
            titleCode: title.code,
            periodKey: params.periodKey,
            source: 'auto',
            metricValue: params.metricValue,
            awardedAt: new Date(),
            awardedByUserId: null,
            reason: null,
            notifiedAt: null,
          }),
        );
        granted.push(row);
      } catch {
        // Unique race — treat as skip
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
  }): Promise<JourneyTitleEntity> {
    const row = await this.findTitleByCode(params.code);
    if (params.threshold !== undefined) row.threshold = params.threshold;
    if (params.isActive !== undefined) row.isActive = params.isActive;
    if (params.title !== undefined) row.title = params.title.trim();
    if (params.description !== undefined) row.description = params.description;
    if (params.sortOrder !== undefined) row.sortOrder = params.sortOrder;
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
    const ordered = [...titles]
      .filter((t) => t.threshold != null)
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
      remaining: next?.threshold != null ? Math.max(0, next.threshold - metricValue) : null,
    };
  }
}
