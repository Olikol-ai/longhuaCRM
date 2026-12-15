import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Additive-only indexes from the 2026-12 security/performance audit.
 * Does NOT drop columns, tables, or data.
 */
export class AuditSecurityPerfIndexes1747900000000 implements MigrationInterface {
  name = 'AuditSecurityPerfIndexes1747900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_LESSONS_DATE"
      ON "lessons" ("date")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_LESSONS_TEACHER_DATE_STATUS"
      ON "lessons" ("teacher_id", "date", "status")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_LESSONS_TUTOR_DATE_STATUS"
      ON "lessons" ("tutor_id", "date", "status")
    `);
    // Partial unique: empty/null telegram ids stay allowed; non-empty must be unique.
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_USERS_TELEGRAM_ID_NONEMPTY"
      ON "users" ("telegram_id")
      WHERE "telegram_id" IS NOT NULL AND btrim("telegram_id") <> ''
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_USERS_TELEGRAM_ID_NONEMPTY"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_LESSONS_TUTOR_DATE_STATUS"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_LESSONS_TEACHER_DATE_STATUS"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_LESSONS_DATE"`);
  }
}
