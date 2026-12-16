import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager, FindOptionsWhere } from 'typeorm';
import { StudentAccessService } from '../../common/access/student-access.service';
import { JwtPayload } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { EnrollmentEntity } from '../courses/entities/enrollment.entity';
import { CourseTemplateEntity } from '../courses/entities/course-template.entity';
import { StudentEntity } from '../students/entities/student.entity';
import { JourneySyncService } from '../journey/journey-sync.service';
import { PaymentEntity } from './entities/payment.entity';
import { ShopItemEntity } from './entities/shop-item.entity';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { CreateShopItemDto } from './dto/create-shop-item.dto';
import { UpdatePaymentDto } from './dto/update-payment.dto';
import { UpdateShopItemDto } from './dto/update-shop-item.dto';
import { PaymentsRepository } from './payments.repository';
import { StudentBalanceLedgerService } from '../student-balances/student-balance-ledger.service';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly repository: PaymentsRepository,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly studentAccess: StudentAccessService,
    private readonly ledger: StudentBalanceLedgerService,
    @Optional() private readonly journeySync?: JourneySyncService,
  ) {}

  private async notifyJourneyPayment(
    studentId: string | null | undefined,
  ): Promise<void> {
    if (!studentId || !this.journeySync) return;
    await this.journeySync.afterPaymentPaid(studentId);
  }

  async findAllPayments(actor: JwtPayload): Promise<PaymentEntity[]> {
    const where = await this.studentAccess.scopePaymentFilter(actor, {});
    return this.repository.filterPayments(where as FindOptionsWhere<PaymentEntity>);
  }

  async findPaymentById(actor: JwtPayload, id: string): Promise<PaymentEntity> {
    const row = await this.repository.findPaymentById(id);
    if (!row) {
      throw new NotFoundException('Payment not found');
    }
    await this.studentAccess.assertCanReadPayment(actor, row.studentId);
    return row;
  }

  async createPayment(
    actor: JwtPayload,
    dto: CreatePaymentDto,
  ): Promise<PaymentEntity> {
    await this.studentAccess.assertCanWritePayment(actor, dto.studentId);

    const saved = await this.dataSource.transaction(async (manager) => {
      const student = await manager.getRepository(StudentEntity).findOne({
        where: { id: dto.studentId },
      });
      if (!student) {
        throw new NotFoundException('Student not found');
      }

      const shopItem = dto.shopItemId
        ? await manager.getRepository(ShopItemEntity).findOne({
            where: { id: dto.shopItemId },
          })
        : null;

      const lessonsAdded =
        dto.lessonsAdded ?? (shopItem?.type === 'package' ? shopItem.lessonsCount : 0);
      const status = dto.status ?? 'paid';
      const now = new Date();
      const paymentDate = dto.paymentDate ?? now.toISOString().split('T')[0];

      const paymentRepo = manager.getRepository(PaymentEntity);
      const row = await paymentRepo.save(
        paymentRepo.create({
          ...dto,
          lessonsAdded,
          status,
          paymentDate,
          paidAt: status === 'paid' ? now : null,
        }),
      );

      if (await this.shouldApplyBalance(manager, row)) {
        const result = await this.applyBalanceDelta(
          manager,
          dto.studentId,
          lessonsAdded,
          row.id,
          StudentBalanceLedgerService.paymentCreditKey(row.id, 'apply'),
          `manual payment ${row.id}`,
          actor.sub ?? null,
        );
        if (result.applied) {
          await this.audit.log({
            action: 'lesson_balance_change',
            entityType: 'Student',
            entityId: dto.studentId,
            summary: `manual payment ${row.id}: balance ${result.balanceBefore} → ${result.balanceAfter}`,
          });
        }
      }

      return row;
    });
    if (saved.status === 'paid') {
      await this.notifyJourneyPayment(saved.studentId);
    }
    return saved;
  }

  async updatePayment(
    actor: JwtPayload,
    id: string,
    dto: UpdatePaymentDto,
  ): Promise<PaymentEntity> {
    const previousStatus = await this.repository
      .findPaymentById(id)
      .then((r) => r?.status);
    const saved = await this.dataSource.transaction(async (manager) => {
      const paymentRepo = manager.getRepository(PaymentEntity);
      const row = await paymentRepo
        .createQueryBuilder('payment')
        .setLock('pessimistic_write')
        .where('payment.id = :id', { id })
        .getOne();
      if (!row) {
        throw new NotFoundException('Payment not found');
      }

      await this.studentAccess.assertCanWritePayment(actor, row.studentId);
      if (dto.studentId && dto.studentId !== row.studentId) {
        await this.studentAccess.assertCanWritePayment(actor, dto.studentId);
      }

      const previousLessons = row.lessonsAdded ?? 0;
      const wasBalanceApplied = await this.shouldApplyBalance(manager, row);

      if (
        dto.studentId &&
        dto.studentId !== row.studentId &&
        wasBalanceApplied
      ) {
        throw new BadRequestException(
          'Cannot reassign student on a payment that already credited lesson balance',
        );
      }

      if (
        dto.shopItemId &&
        dto.shopItemId !== row.shopItemId &&
        wasBalanceApplied
      ) {
        throw new BadRequestException(
          'Cannot change shop item on a payment that already credited lesson balance',
        );
      }

      Object.assign(row, dto);
      if (dto.status === 'paid' && !row.paidAt) {
        row.paidAt = new Date();
      }
      const next = await paymentRepo.save(row);
      const nowApplies = await this.shouldApplyBalance(manager, next);

      if (wasBalanceApplied || nowApplies) {
        const previousEffect = wasBalanceApplied ? previousLessons : 0;
        const nextEffect = nowApplies ? (next.lessonsAdded ?? 0) : 0;
        const delta = nextEffect - previousEffect;
        if (delta !== 0 && next.studentId) {
          await this.applyBalanceDelta(
            manager,
            next.studentId,
            delta,
            next.id,
            StudentBalanceLedgerService.paymentDeltaKey(
              next.id,
              `${previousEffect}->${nextEffect}`,
            ),
            `payment revise ${next.id}: ${previousEffect}→${nextEffect}`,
            actor.sub ?? null,
          );
        }
      }

      return next;
    });
    if (saved.status === 'paid' && previousStatus !== 'paid') {
      await this.notifyJourneyPayment(saved.studentId);
    }
    return saved;
  }

  async deletePayment(actor: JwtPayload, id: string): Promise<void> {
    if (!this.studentAccess.isAdmin(actor)) {
      throw new ForbiddenException('Only administrators can delete payments');
    }

    await this.dataSource.transaction(async (manager) => {
      const paymentRepo = manager.getRepository(PaymentEntity);
      const row = await paymentRepo
        .createQueryBuilder('payment')
        .setLock('pessimistic_write')
        .where('payment.id = :id', { id })
        .getOne();
      if (!row) {
        throw new NotFoundException('Payment not found');
      }

      if (row.studentId && (await this.shouldApplyBalance(manager, row))) {
        const lessons = row.lessonsAdded ?? 0;
        if (lessons !== 0) {
          await this.applyBalanceDelta(
            manager,
            row.studentId,
            -lessons,
            row.id,
            StudentBalanceLedgerService.paymentDeltaKey(row.id, 'delete'),
            `payment delete ${row.id}`,
            actor.sub ?? null,
          );
        }
      }

      await paymentRepo.delete({ id });
    });
  }

  async filterPayments(
    actor: JwtPayload,
    where: Record<string, unknown>,
  ): Promise<PaymentEntity[]> {
    const scoped = await this.studentAccess.scopePaymentFilter(actor, where);
    return this.repository.filterPayments(scoped as FindOptionsWhere<PaymentEntity>);
  }

  findAllShopItems(): Promise<ShopItemEntity[]> {
    return this.repository.findAllShopItems();
  }

  async findShopItemById(id: string): Promise<ShopItemEntity> {
    const row = await this.repository.findShopItemById(id);
    if (!row) {
      throw new NotFoundException('Shop item not found');
    }
    return row;
  }

  createShopItem(dto: CreateShopItemDto): Promise<ShopItemEntity> {
    return this.repository.saveShopItem(dto);
  }

  async updateShopItem(id: string, dto: UpdateShopItemDto): Promise<ShopItemEntity> {
    const row = await this.repository.updateShopItem(id, dto);
    if (!row) {
      throw new NotFoundException('Shop item not found');
    }
    return row;
  }

  async deleteShopItem(id: string): Promise<void> {
    await this.findShopItemById(id);
    await this.repository.deleteShopItem(id);
  }

  filterShopItems(where: Record<string, unknown>): Promise<ShopItemEntity[]> {
    return this.repository.filterShopItems(where as FindOptionsWhere<ShopItemEntity>);
  }

  isCoursePayment(shopItem: ShopItemEntity | null | undefined): boolean {
    return shopItem?.type === 'course';
  }

  isPackagePayment(shopItem: ShopItemEntity | null | undefined): boolean {
    return shopItem?.type === 'package';
  }

  async markPaidFromWebhook(params: {
    orderNumber: string;
    externalOrderId: string;
    comment: string;
  }): Promise<{
    applied: boolean;
    alreadyPaid?: boolean;
    notFound?: boolean;
    paymentId?: string;
    student?: StudentEntity;
    lessonsAdded?: number;
    shopItem?: ShopItemEntity | null;
    amount?: number;
  }> {
    const result = await this.dataSource.transaction(async (manager) => {
      const paymentRepo = manager.getRepository(PaymentEntity);
      const studentRepo = manager.getRepository(StudentEntity);
      const shopItemRepo = manager.getRepository(ShopItemEntity);
      const enrollmentRepo = manager.getRepository(EnrollmentEntity);

      const row = await paymentRepo
        .createQueryBuilder('payment')
        .setLock('pessimistic_write')
        .where('payment.order_number = :orderNumber', { orderNumber: params.orderNumber })
        .getOne();

      if (!row) {
        return { applied: false, notFound: true };
      }

      const shopItem = row.shopItemId
        ? await shopItemRepo.findOne({ where: { id: row.shopItemId } })
        : null;

      if (row.status === 'paid') {
        const student = row.studentId
          ? await studentRepo.findOne({ where: { id: row.studentId } })
          : null;
        return {
          applied: true,
          alreadyPaid: true,
          paymentId: row.id,
          student: student ?? undefined,
          lessonsAdded: row.lessonsAdded ?? 0,
          shopItem,
          amount: Number(row.amount),
        };
      }

      // Terminal / non-payable states must not be reopened by a replayed webhook.
      // Only pending (and failed init retries) may transition to paid.
      if (row.status !== 'pending' && row.status !== 'failed') {
        await this.audit.log({
          action: 'payment_webhook_ignored',
          entityType: 'Payment',
          entityId: row.id,
          summary: `order ${params.orderNumber} webhook ignored: status=${row.status}`,
        });
        return {
          applied: false,
          paymentId: row.id,
          shopItem,
          amount: Number(row.amount),
        };
      }

      row.status = 'paid';
      row.paidAt = new Date();
      row.externalId = params.externalOrderId;
      row.notes = params.comment;
      await paymentRepo.save(row);

      await this.audit.log({
        action: 'payment_webhook',
        entityType: 'Payment',
        entityId: row.id,
        summary: `order ${params.orderNumber} paid via webhook`,
      });

      const student = row.studentId
        ? await studentRepo.findOne({ where: { id: row.studentId } })
        : null;
      if (!student) {
        return { applied: true, paymentId: row.id, shopItem };
      }

      if (this.isPackagePayment(shopItem)) {
        const lessonsAdded = row.lessonsAdded ?? 0;
        const credit = await this.applyBalanceDelta(
          manager,
          student.id,
          lessonsAdded,
          row.id,
          StudentBalanceLedgerService.paymentCreditKey(row.id, 'apply'),
          `webhook package ${row.id}`,
          null,
        );
        const refreshed = await studentRepo.findOne({ where: { id: student.id } });
        if (credit.applied) {
          await this.audit.log({
            action: 'lesson_balance_change',
            entityType: 'Student',
            entityId: student.id,
            summary: `webhook ${row.id}: balance ${credit.balanceBefore} → ${credit.balanceAfter}`,
          });
        }
        return {
          applied: true,
          paymentId: row.id,
          student: refreshed ?? student,
          lessonsAdded,
          shopItem,
          amount: Number(row.amount),
        };
      }

      if (this.isCoursePayment(shopItem) && row.studentId) {
        const marker = `payment:${row.id}`;
        const existing = await enrollmentRepo.findOne({
          where: { studentId: row.studentId, notes: marker },
        });

        if (!existing) {
          const template = shopItem?.courseTemplateId
            ? await manager.getRepository(CourseTemplateEntity).findOne({
                where: { id: shopItem.courseTemplateId },
              })
            : null;

          await enrollmentRepo.save(
            enrollmentRepo.create({
              id: randomUUID(),
              studentId: row.studentId,
              courseTemplateId: shopItem?.courseTemplateId ?? null,
              courseName: template?.name ?? shopItem?.name ?? 'Курс',
              totalLessons: template?.totalLessons ?? 35,
              completedLessons: 0,
              status: 'active',
              startDate: new Date().toISOString().split('T')[0],
              notes: marker,
            }),
          );
        }

        return {
          applied: true,
          paymentId: row.id,
          student,
          shopItem,
          amount: Number(row.amount),
        };
      }

      const fallbackLessons = row.lessonsAdded ?? 0;
      if (fallbackLessons > 0) {
        const credit = await this.applyBalanceDelta(
          manager,
          student.id,
          fallbackLessons,
          row.id,
          StudentBalanceLedgerService.paymentCreditKey(row.id, 'apply'),
          `webhook fallback ${row.id}`,
          null,
        );
        const refreshed = await studentRepo.findOne({ where: { id: student.id } });
        if (credit.applied) {
          await this.audit.log({
            action: 'lesson_balance_change',
            entityType: 'Student',
            entityId: student.id,
            summary: `webhook ${row.id}: balance ${credit.balanceBefore} → ${credit.balanceAfter}`,
          });
        }
        return {
          applied: true,
          paymentId: row.id,
          student: refreshed ?? student,
          lessonsAdded: fallbackLessons,
          shopItem,
          amount: Number(row.amount),
        };
      }

      return { applied: true, paymentId: row.id, shopItem, student };
    });
    if (result.applied && !result.alreadyPaid && result.student?.id) {
      await this.notifyJourneyPayment(result.student.id);
    }
    return result;
  }

  private async shouldApplyBalance(
    manager: EntityManager,
    payment: PaymentEntity,
  ): Promise<boolean> {
    if (payment.status !== 'paid') {
      return false;
    }
    if (!payment.shopItemId) {
      return (payment.lessonsAdded ?? 0) > 0;
    }
    const shopItem = await manager.getRepository(ShopItemEntity).findOne({
      where: { id: payment.shopItemId },
    });
    return shopItem?.type === 'package';
  }

  private async applyBalanceDelta(
    manager: EntityManager,
    studentId: string,
    delta: number,
    paymentId: string,
    idempotencyKey: string,
    description: string,
    createdByUserId: string | null,
  ) {
    if (delta === 0) {
      const student = await manager.getRepository(StudentEntity).findOne({
        where: { id: studentId },
      });
      if (!student) {
        throw new NotFoundException('Student not found');
      }
      const bal = student.lessonBalance ?? 0;
      return { applied: false, balanceBefore: bal, balanceAfter: bal };
    }
    return this.ledger.apply(
      {
        studentId,
        delta,
        operationType: delta > 0 ? 'credit' : 'debit',
        sourceType: 'payment',
        sourceId: paymentId,
        idempotencyKey,
        description,
        createdByUserId,
      },
      manager,
    );
  }
}
