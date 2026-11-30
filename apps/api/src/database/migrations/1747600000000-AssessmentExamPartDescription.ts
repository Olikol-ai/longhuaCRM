import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Exam generation parts (blocks) need an optional description/instruction
 * shown once to students before the part's questions.
 */
export class AssessmentExamPartDescription1747600000000
  implements MigrationInterface
{
  name = 'AssessmentExamPartDescription1747600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE assessment_exam_parts
      ADD COLUMN IF NOT EXISTS description text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE assessment_exam_parts
      DROP COLUMN IF EXISTS description
    `);
  }
}
