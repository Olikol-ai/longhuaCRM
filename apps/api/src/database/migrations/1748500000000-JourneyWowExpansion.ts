import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Additive LONGHUA Journey expansion: categories/rarity/secrets, streaks,
 * office visits, Telegram outbox, schedule cancel/reschedule events (no initiator),
 * homework overdue stamp, teacher hire_date.
 * No DROP of business data / DELETE / TRUNCATE.
 */
export class JourneyWowExpansion1748500000000 implements MigrationInterface {
  name = 'JourneyWowExpansion1748500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "journey_titles"
        ADD COLUMN IF NOT EXISTS "category" varchar(32) NOT NULL DEFAULT 'teachers',
        ADD COLUMN IF NOT EXISTS "rarity" varchar(16) NOT NULL DEFAULT 'common',
        ADD COLUMN IF NOT EXISTS "is_secret" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "metric_kind" varchar(64) NOT NULL DEFAULT 'teacher_lessons',
        ADD COLUMN IF NOT EXISTS "display_priority" int NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "is_finance_private" boolean NOT NULL DEFAULT false
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "journey_streaks" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "subject_type" varchar(32) NOT NULL,
        "subject_id" uuid NOT NULL,
        "streak_kind" varchar(64) NOT NULL,
        "current_count" int NOT NULL DEFAULT 0,
        "best_count" int NOT NULL DEFAULT 0,
        "started_at" timestamptz,
        "last_event_at" timestamptz,
        "broken_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_journey_streaks_subject_kind"
          UNIQUE ("subject_type", "subject_id", "streak_kind")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_journey_streaks_subject"
      ON "journey_streaks" ("subject_type", "subject_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "journey_office_visits" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "visited_at" timestamptz NOT NULL,
        "confirmed_by_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "comment" text,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_journey_office_visits_user"
      ON "journey_office_visits" ("user_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "journey_notification_outbox" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "award_id" uuid NOT NULL REFERENCES "journey_awards"("id") ON DELETE CASCADE,
        "status" varchar(16) NOT NULL DEFAULT 'pending',
        "attempts" int NOT NULL DEFAULT 0,
        "last_error" text,
        "next_attempt_at" timestamptz,
        "sent_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_journey_notification_outbox_award" UNIQUE ("award_id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_journey_notification_outbox_status"
      ON "journey_notification_outbox" ("status", "next_attempt_at")
    `);

    // Cancel and reschedule are separate event types. No initiator_role —
    // achievements do not depend on who clicked cancel/reschedule.
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "lesson_schedule_events" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "lesson_id" uuid NOT NULL REFERENCES "lessons"("id") ON DELETE CASCADE,
        "event_type" varchar(16) NOT NULL,
        "occurred_at" timestamptz NOT NULL,
        "scheduled_start_at" timestamptz,
        "student_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_lesson_schedule_events_type"
          CHECK ("event_type" IN ('cancel', 'reschedule'))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_lesson_schedule_events_lesson"
      ON "lesson_schedule_events" ("lesson_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_lesson_schedule_events_student_type"
      ON "lesson_schedule_events" ("student_id", "event_type")
    `);

    // Durable overdue stamp: once set, never cleared even if HW is later submitted.
    await queryRunner.query(`
      ALTER TABLE "homework_assignments"
        ADD COLUMN IF NOT EXISTS "became_overdue_at" timestamptz
    `);

    await queryRunner.query(`
      ALTER TABLE "teachers"
        ADD COLUMN IF NOT EXISTS "hire_date" date
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "teachers" DROP COLUMN IF EXISTS "hire_date"`);
    await queryRunner.query(
      `ALTER TABLE "homework_assignments" DROP COLUMN IF EXISTS "became_overdue_at"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "lesson_schedule_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "lesson_reschedule_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "journey_notification_outbox"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "journey_office_visits"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "journey_streaks"`);
    await queryRunner.query(`
      ALTER TABLE "journey_titles"
        DROP COLUMN IF EXISTS "is_finance_private",
        DROP COLUMN IF EXISTS "display_priority",
        DROP COLUMN IF EXISTS "metric_kind",
        DROP COLUMN IF EXISTS "is_secret",
        DROP COLUMN IF EXISTS "rarity",
        DROP COLUMN IF EXISTS "category"
    `);
  }
}
