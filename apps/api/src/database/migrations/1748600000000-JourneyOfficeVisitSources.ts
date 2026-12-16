import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Additive: studio visit source tracking (manual admin vs offline lesson).
 * No DROP / DELETE / data loss. Existing rows become source=manual.
 */
export class JourneyOfficeVisitSources1748600000000
  implements MigrationInterface
{
  name = 'JourneyOfficeVisitSources1748600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "journey_office_visits"
      ADD COLUMN IF NOT EXISTS "source" varchar(16) NOT NULL DEFAULT 'manual'
    `);
    await queryRunner.query(`
      ALTER TABLE "journey_office_visits"
      ADD COLUMN IF NOT EXISTS "lesson_id" uuid NULL
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'FK_journey_office_visits_lesson'
        ) THEN
          ALTER TABLE "journey_office_visits"
          ADD CONSTRAINT "FK_journey_office_visits_lesson"
          FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id")
          ON DELETE SET NULL;
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      ALTER TABLE "journey_office_visits"
      ALTER COLUMN "confirmed_by_user_id" DROP NOT NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_journey_office_visits_user_lesson"
      ON "journey_office_visits" ("user_id", "lesson_id")
      WHERE "lesson_id" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_journey_office_visits_lesson"
      ON "journey_office_visits" ("lesson_id")
      WHERE "lesson_id" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_journey_office_visits_source"
      ON "journey_office_visits" ("source")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Non-destructive down: keep columns; only drop additive indexes/constraints we added.
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_journey_office_visits_source"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_journey_office_visits_lesson"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_journey_office_visits_user_lesson"`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'FK_journey_office_visits_lesson'
        ) THEN
          ALTER TABLE "journey_office_visits"
          DROP CONSTRAINT "FK_journey_office_visits_lesson";
        END IF;
      END $$;
    `);
    // Do not DROP COLUMN / restore NOT NULL — avoids data loss on rollback.
  }
}
