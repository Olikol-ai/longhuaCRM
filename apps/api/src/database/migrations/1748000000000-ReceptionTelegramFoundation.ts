import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Additive Longhua Reception tables only.
 * No DROP / DELETE / truncate of existing CRM data.
 */
export class ReceptionTelegramFoundation1748000000000 implements MigrationInterface {
  name = 'ReceptionTelegramFoundation1748000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE SEQUENCE IF NOT EXISTS reception_inquiry_number_seq
      START WITH 1001 INCREMENT BY 1
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reception_inquiries" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "inquiry_number" integer NOT NULL DEFAULT nextval('reception_inquiry_number_seq'),
        "telegram_user_id" varchar(64) NOT NULL,
        "telegram_chat_id" varchar(64) NOT NULL,
        "telegram_username" varchar(128) NULL,
        "client_name" varchar(255) NOT NULL,
        "phone" varchar(64) NULL,
        "chinese_level" varchar(64) NOT NULL,
        "lesson_format" varchar(64) NOT NULL,
        "lesson_type" varchar(64) NOT NULL,
        "comment" text NULL,
        "source" varchar(128) NOT NULL DEFAULT 'Telegram Reception',
        "source_ref" varchar(255) NULL,
        "status" varchar(32) NOT NULL DEFAULT 'new',
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_reception_inquiries_number" UNIQUE ("inquiry_number")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reception_inquiries_telegram_user"
      ON "reception_inquiries" ("telegram_user_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reception_inquiries_status"
      ON "reception_inquiries" ("status")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reception_dialogs" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "inquiry_id" uuid NOT NULL
          REFERENCES "reception_inquiries"("id") ON DELETE RESTRICT,
        "telegram_user_id" varchar(64) NOT NULL,
        "telegram_chat_id" varchar(64) NOT NULL,
        "status" varchar(32) NOT NULL DEFAULT 'open',
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reception_dialogs_inquiry"
      ON "reception_dialogs" ("inquiry_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reception_dialogs_telegram_user_status"
      ON "reception_dialogs" ("telegram_user_id", "status")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reception_messages" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "dialog_id" uuid NOT NULL
          REFERENCES "reception_dialogs"("id") ON DELETE RESTRICT,
        "direction" varchar(32) NOT NULL,
        "content_type" varchar(32) NOT NULL DEFAULT 'text',
        "text" text NULL,
        "file_id" varchar(255) NULL,
        "telegram_message_id" bigint NULL,
        "sender_telegram_id" varchar(64) NULL,
        "delivery_status" varchar(32) NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reception_messages_dialog_created"
      ON "reception_messages" ("dialog_id", "created_at")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reception_client_sessions" (
        "telegram_user_id" varchar(64) PRIMARY KEY,
        "telegram_chat_id" varchar(64) NOT NULL,
        "telegram_username" varchar(128) NULL,
        "step" varchar(64) NOT NULL DEFAULT 'idle',
        "draft_name" varchar(255) NULL,
        "draft_phone" varchar(64) NULL,
        "draft_chinese_level" varchar(64) NULL,
        "draft_lesson_format" varchar(64) NULL,
        "draft_lesson_type" varchar(64) NULL,
        "draft_comment" text NULL,
        "pending_source" varchar(128) NULL,
        "pending_source_ref" varchar(255) NULL,
        "active_inquiry_id" uuid NULL
          REFERENCES "reception_inquiries"("id") ON DELETE SET NULL,
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reception_admin_sessions" (
        "admin_telegram_id" varchar(64) PRIMARY KEY,
        "active_dialog_id" uuid NULL
          REFERENCES "reception_dialogs"("id") ON DELETE SET NULL,
        "mode" varchar(64) NOT NULL DEFAULT 'idle',
        "list_filter" varchar(32) NOT NULL DEFAULT 'new',
        "list_page" integer NOT NULL DEFAULT 0,
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    /** Maps admin-chat Telegram message_id → dialog for Reply routing. */
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reception_admin_message_refs" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "admin_telegram_id" varchar(64) NOT NULL,
        "telegram_message_id" bigint NOT NULL,
        "dialog_id" uuid NOT NULL
          REFERENCES "reception_dialogs"("id") ON DELETE RESTRICT,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_reception_admin_msg_refs"
          UNIQUE ("admin_telegram_id", "telegram_message_id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reception_admin_msg_refs_dialog"
      ON "reception_admin_message_refs" ("dialog_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Soft rollback only drops Reception tables created by this migration.
    // Never touches core CRM tables. Do not run in production.
    await queryRunner.query(`DROP TABLE IF EXISTS "reception_admin_message_refs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "reception_admin_sessions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "reception_client_sessions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "reception_messages"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "reception_dialogs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "reception_inquiries"`);
    await queryRunner.query(`DROP SEQUENCE IF EXISTS reception_inquiry_number_seq`);
  }
}
