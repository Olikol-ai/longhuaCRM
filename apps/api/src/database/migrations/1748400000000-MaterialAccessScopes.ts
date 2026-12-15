import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * User-level material access scope (`all`) so new materials are covered
 * without snapshotting every material_access row.
 */
export class MaterialAccessScopes1748400000000 implements MigrationInterface {
  name = 'MaterialAccessScopes1748400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "material_access_scopes" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "scope" varchar(16) NOT NULL,
        "granted_by_role" varchar(16) NOT NULL DEFAULT 'ADMIN',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_material_access_scopes_user" UNIQUE ("user_id"),
        CONSTRAINT "CHK_material_access_scopes_scope"
          CHECK ("scope" IN ('all'))
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_material_access_scopes_user"
      ON "material_access_scopes" ("user_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "material_access_scopes"`);
  }
}
