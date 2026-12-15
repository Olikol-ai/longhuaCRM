import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Additive LONGHUA Journey tables + catalog seed.
 * No DROP / DELETE of existing CRM data.
 */
export class LonghuaJourneyFoundation1748200000000 implements MigrationInterface {
  name = 'LonghuaJourneyFoundation1748200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "journey_titles" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "code" varchar(64) NOT NULL,
        "audience" varchar(32) NOT NULL,
        "threshold" integer NULL,
        "sort_order" integer NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "icon_key" varchar(64) NULL,
        "title" varchar(255) NOT NULL,
        "description" text NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_journey_titles_code" UNIQUE ("code")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_journey_titles_audience_sort"
      ON "journey_titles" ("audience", "sort_order")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "journey_awards" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "subject_type" varchar(32) NOT NULL,
        "subject_id" uuid NOT NULL,
        "title_code" varchar(64) NOT NULL,
        "period_key" varchar(32) NOT NULL,
        "source" varchar(32) NOT NULL DEFAULT 'auto',
        "metric_value" integer NOT NULL DEFAULT 0,
        "awarded_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "awarded_by_user_id" uuid NULL,
        "reason" text NULL,
        "notified_at" TIMESTAMPTZ NULL,
        CONSTRAINT "UQ_journey_awards_subject_title_period"
          UNIQUE ("subject_type", "subject_id", "title_code", "period_key"),
        CONSTRAINT "FK_journey_awards_title_code"
          FOREIGN KEY ("title_code") REFERENCES "journey_titles"("code")
          ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_journey_awards_subject"
      ON "journey_awards" ("subject_type", "subject_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_journey_awards_period"
      ON "journey_awards" ("period_key")
    `);

    const seeds: Array<[string, string, number | null, number, string, string, string]> = [
      [
        'teacher_first_steps',
        'teacher',
        10,
        10,
        'seedling',
        'Первые шаги мастера',
        '10 проведённых уроков за календарный месяц',
      ],
      [
        'teacher_junior_mentor',
        'teacher',
        30,
        20,
        'mentor',
        'Младший наставник',
        '30 проведённых уроков за календарный месяц',
      ],
      [
        'teacher_jade_master',
        'teacher',
        60,
        30,
        'jade_dragon',
        'Нефритовый мастер',
        '60 проведённых уроков за календарный месяц',
      ],
      [
        'teacher_great_dragon',
        'teacher',
        100,
        40,
        'great_dragon',
        'Великий драконий наставник',
        '100 проведённых уроков за календарный месяц',
      ],
      [
        'teacher_jade_god',
        'teacher',
        250,
        50,
        'jade_god',
        'Нефритовый бог LONGHUA',
        '250 проведённых уроков за календарный месяц — легендарное достижение',
      ],
      [
        'student_first_step',
        'student',
        4,
        10,
        'panda',
        'Первый шаг',
        '4 посещённых занятия за всё время',
      ],
      [
        'student_bamboo_path',
        'student',
        8,
        20,
        'bamboo',
        'Путь бамбука',
        '8 посещённых занятий за всё время',
      ],
      [
        'student_dragon_disciple',
        'student',
        12,
        30,
        'dragon_disciple',
        'Ученик дракона',
        '12 посещённых занятий за всё время',
      ],
      [
        'student_jade_sage',
        'student',
        20,
        40,
        'jade_sage',
        'Нефритовый мудрец',
        '20 посещённых занятий за всё время',
      ],
      [
        'student_ascended_dragon',
        'student',
        50,
        50,
        'ascended_dragon',
        'Вознесённый дракон',
        '50 посещённых занятий за всё время',
      ],
      [
        'student_legend',
        'student',
        100,
        60,
        'legend',
        'Легенда LONGHUA',
        '100 посещённых занятий за всё время',
      ],
    ];

    for (const [code, audience, threshold, sortOrder, iconKey, title, description] of seeds) {
      await queryRunner.query(
        `
        INSERT INTO "journey_titles"
          ("code", "audience", "threshold", "sort_order", "is_active", "icon_key", "title", "description")
        VALUES ($1, $2, $3, $4, true, $5, $6, $7)
        ON CONFLICT ("code") DO NOTHING
        `,
        [code, audience, threshold, sortOrder, iconKey, title, description],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Soft rollback only — do not run in production.
    await queryRunner.query(`DROP TABLE IF EXISTS "journey_awards"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "journey_titles"`);
  }
}
