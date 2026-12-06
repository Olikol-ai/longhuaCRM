import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Teachers can grant one more independent attempt on an existing assignment
 * without changing the shared exam rule or prior attempt rows.
 */
export class AssignmentExtraAttempts1747700000000 implements MigrationInterface {
  name = 'AssignmentExtraAttempts1747700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE assessment_exam_assignments
      ADD COLUMN IF NOT EXISTS extra_attempts int NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE assessment_exam_assignments
      DROP COLUMN IF EXISTS extra_attempts
    `);
  }
}
