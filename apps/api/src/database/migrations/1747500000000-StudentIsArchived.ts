import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Soft-archive flag for school student cards without a platform user account.
 *
 * Distinct from:
 * - users.status = blocked (registered account deactivation)
 * - students.status = inactive (merge soft-delete / shells)
 *
 * Default false keeps every existing student visible as active.
 */
export class StudentIsArchived1747500000000 implements MigrationInterface {
  name = 'StudentIsArchived1747500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "students"
      ADD COLUMN IF NOT EXISTS "is_archived" boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_students_is_archived"
      ON "students" ("is_archived")
      WHERE "is_archived" = true
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_students_is_archived"`);
    await queryRunner.query(`
      ALTER TABLE "students"
      DROP COLUMN IF EXISTS "is_archived"
    `);
  }
}
