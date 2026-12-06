import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Move extra attempt slots from assignment-wide column to per-learner rows.
 *
 * Existing assignment.extra_attempts values are copied only for individual
 * student targets (one learner). Group/course values are NOT multiplied onto
 * every member — that would invent grants that were never issued.
 */
export class AssignmentLearnerAttemptQuotas1747800000000
  implements MigrationInterface
{
  name = 'AssignmentLearnerAttemptQuotas1747800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS assessment_assignment_learner_quotas (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        assignment_id uuid NOT NULL,
        user_id uuid NOT NULL,
        extra_attempts int NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT FK_assessment_assignment_learner_quotas_assignment
          FOREIGN KEY (assignment_id)
          REFERENCES assessment_exam_assignments(id)
          ON DELETE CASCADE,
        CONSTRAINT UQ_ASSESSMENT_ASSIGNMENT_LEARNER_QUOTA
          UNIQUE (assignment_id, user_id),
        CONSTRAINT CHK_assessment_assignment_learner_quotas_extra
          CHECK (extra_attempts >= 0)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS IDX_ASSESSMENT_ASSIGNMENT_LEARNER_QUOTA_ASSIGNMENT
      ON assessment_assignment_learner_quotas (assignment_id)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS IDX_ASSESSMENT_ASSIGNMENT_LEARNER_QUOTA_USER
      ON assessment_assignment_learner_quotas (user_id)
    `);

    // Individual student assignments only: one recipient, safe 1:1 copy.
    await queryRunner.query(`
      INSERT INTO assessment_assignment_learner_quotas (
        assignment_id,
        user_id,
        extra_attempts
      )
      SELECT
        a.id,
        s.user_id,
        a.extra_attempts
      FROM assessment_exam_assignments a
      INNER JOIN students s ON s.id = a.target_id
      WHERE a.target_type = 'student'
        AND a.extra_attempts > 0
        AND s.user_id IS NOT NULL
      ON CONFLICT (assignment_id, user_id) DO UPDATE
      SET extra_attempts = GREATEST(
        assessment_assignment_learner_quotas.extra_attempts,
        EXCLUDED.extra_attempts
      ),
      updated_at = now()
    `);

    // Clear assignment-wide counters after the safe individual copy so they
    // cannot be re-read as a shared group quota. Group/course leftovers stay
    // until manually reviewed (none expected in production at ship time).
    await queryRunner.query(`
      UPDATE assessment_exam_assignments
      SET extra_attempts = 0,
          updated_at = now()
      WHERE target_type = 'student'
        AND extra_attempts > 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Best-effort restore for individual targets only.
    await queryRunner.query(`
      UPDATE assessment_exam_assignments a
      SET extra_attempts = q.extra_attempts,
          updated_at = now()
      FROM assessment_assignment_learner_quotas q
      WHERE q.assignment_id = a.id
        AND a.target_type = 'student'
        AND q.extra_attempts > 0
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS assessment_assignment_learner_quotas
    `);
  }
}
