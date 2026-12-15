import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Additive: seed lifetime teacher titles; deactivate legacy monthly teacher titles.
 * Does NOT delete awards, titles, or any historical rows.
 */
export class LonghuaJourneyTeacherLifetime1748300000000 implements MigrationInterface {
  name = 'LonghuaJourneyTeacherLifetime1748300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const seeds: Array<[string, string, number, number, string, string, string]> = [
      [
        'teacher_panda_novice',
        'teacher',
        10,
        10,
        'panda_novice',
        '🐼 Панда-новичок',
        '10 проведённых занятий за всё время работы',
      ],
      [
        'teacher_brush_tamer',
        'teacher',
        100,
        20,
        'brush_tamer',
        '🥢 Укротитель кисточки',
        '100 проведённых занятий за всё время работы',
      ],
      [
        'teacher_dragon_trainer',
        'teacher',
        250,
        30,
        'dragon_trainer',
        '🐉 Дрессировщик драконов',
        '250 проведённых занятий за всё время работы',
      ],
      [
        'teacher_bamboo_keeper',
        'teacher',
        500,
        40,
        'bamboo_keeper',
        '🏮 Хранитель мудрого бамбука',
        '500 проведённых занятий за всё время работы',
      ],
      [
        'teacher_five_tones',
        'teacher',
        1000,
        50,
        'five_tones',
        '🥋 Мастер пяти тонов',
        '1 000 проведённых занятий за всё время работы',
      ],
      [
        'teacher_sky_dragon',
        'teacher',
        5000,
        60,
        'sky_dragon',
        '🐲 Повелитель небесного дракона',
        '5 000 проведённых занятий за всё время работы',
      ],
      [
        'teacher_longhua_legend',
        'teacher',
        10000,
        70,
        'longhua_legend',
        '👑 Легенда LONGHUA',
        '10 000 проведённых занятий за всё время работы',
      ],
    ];

    for (const [code, audience, threshold, sortOrder, iconKey, title, description] of seeds) {
      await queryRunner.query(
        `
        INSERT INTO "journey_titles"
          ("code", "audience", "threshold", "sort_order", "is_active", "icon_key", "title", "description")
        VALUES ($1, $2, $3, $4, true, $5, $6, $7)
        ON CONFLICT ("code") DO UPDATE SET
          "audience" = EXCLUDED."audience",
          "threshold" = EXCLUDED."threshold",
          "sort_order" = EXCLUDED."sort_order",
          "is_active" = true,
          "icon_key" = EXCLUDED."icon_key",
          "title" = EXCLUDED."title",
          "description" = EXCLUDED."description",
          "updated_at" = now()
        `,
        [code, audience, threshold, sortOrder, iconKey, title, description],
      );
    }

    await queryRunner.query(
      `
      UPDATE "journey_titles"
      SET "is_active" = false, "updated_at" = now()
      WHERE "code" IN (
        'teacher_first_steps',
        'teacher_junior_mentor',
        'teacher_jade_master',
        'teacher_great_dragon',
        'teacher_jade_god'
      )
      `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Soft rollback only — reactivate legacy monthly titles; leave lifetime seeds.
    await queryRunner.query(
      `
      UPDATE "journey_titles"
      SET "is_active" = true, "updated_at" = now()
      WHERE "code" IN (
        'teacher_first_steps',
        'teacher_junior_mentor',
        'teacher_jade_master',
        'teacher_great_dragon',
        'teacher_jade_god'
      )
      `,
    );
  }
}
