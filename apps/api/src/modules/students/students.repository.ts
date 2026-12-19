import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository, SelectQueryBuilder } from 'typeorm';
import { UserEntity } from '../users/entities/user.entity';
import { StudentEntity } from './entities/student.entity';

/** Active students whose stored lesson_balance is at or below this threshold. */
export const LOW_LESSON_BALANCE_THRESHOLD = 2;

@Injectable()
export class StudentsRepository {
  constructor(
    @InjectRepository(StudentEntity)
    private readonly repo: Repository<StudentEntity>,
  ) {}

  findAll(): Promise<StudentEntity[]> {
    return this.repo.find();
  }

  findById(id: string): Promise<StudentEntity | null> {
    return this.repo.findOne({ where: { id } });
  }

  /**
   * School students who currently belong in low-balance widgets.
   *
   * Eligibility is the CRM user/account model, not lesson attendance:
   * - student card status is `active`
   * - card is not soft-archived
   * - card is not a merged leftover
   * - no-account cards stay eligible (they have no users.status)
   * - registered students must have users.role = student and users.status = active
   *
   * Blocked accounts keep students.status = active, so filtering only the
   * student card would still count people who no longer work with the school.
   */
  private eligibleLowBalanceQuery(
    maxBalance: number,
  ): SelectQueryBuilder<StudentEntity> {
    return this.repo
      .createQueryBuilder('s')
      .leftJoin(UserEntity, 'u', 'u.id = s.user_id')
      .where('s.status = :studentStatus', { studentStatus: 'active' })
      .andWhere('s.is_archived = false')
      .andWhere('s.merged_into_student_id IS NULL')
      .andWhere('s.lesson_balance <= :maxBalance', { maxBalance })
      .andWhere(
        '(s.user_id IS NULL OR (u.role = :studentRole AND u.status = :userStatus))',
        { studentRole: 'student', userStatus: 'active' },
      );
  }

  /**
   * Uses persisted Student.lessonBalance (updated by StudentBalanceService).
   * Does not recompute balance from lessons.
   */
  findActiveWithLowBalance(
    maxBalance: number = LOW_LESSON_BALANCE_THRESHOLD,
  ): Promise<StudentEntity[]> {
    return this.eligibleLowBalanceQuery(maxBalance)
      .orderBy('s.lesson_balance', 'ASC')
      .addOrderBy('s.name', 'ASC')
      .getMany();
  }

  countActive(): Promise<number> {
    return this.repo.count({ where: { status: 'active', isArchived: false } });
  }

  /**
   * Admin dashboard KPI: same WHERE as findActiveWithLowBalance.
   * Count is computed in SQL so the home banner matches GET /students/low-balance.
   */
  countActiveWithLowBalance(
    maxBalance: number = LOW_LESSON_BALANCE_THRESHOLD,
  ): Promise<number> {
    return this.eligibleLowBalanceQuery(maxBalance).getCount();
  }

  /** Active students with a birthday set (for dashboard upcoming birthdays). */
  findActiveWithBirthday(): Promise<StudentEntity[]> {
    return this.repo
      .createQueryBuilder('s')
      .where('s.status = :status', { status: 'active' })
      .andWhere('s.is_archived = false')
      .andWhere('s.birthday IS NOT NULL')
      .orderBy('s.name', 'ASC')
      .getMany();
  }

  save(entity: Partial<StudentEntity>): Promise<StudentEntity> {
    return this.repo.save(this.repo.create(entity));
  }

  async update(id: string, data: Partial<StudentEntity>): Promise<StudentEntity | null> {
    await this.repo.update({ id }, data);
    return this.findById(id);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete({ id });
  }

  filter(where: FindOptionsWhere<StudentEntity>): Promise<StudentEntity[]> {
    return this.repo.find({ where });
  }
}
