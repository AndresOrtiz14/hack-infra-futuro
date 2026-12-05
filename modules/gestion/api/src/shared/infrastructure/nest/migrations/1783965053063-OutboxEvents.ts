import { MigrationInterface, QueryRunner } from "typeorm";

export class OutboxEvents1783965053063 implements MigrationInterface {
    name = 'OutboxEvents1783965053063'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "outbox_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "tenant_id" character varying(100) NOT NULL, "aggregate_id" uuid NOT NULL, "event_name" character varying(100) NOT NULL, "payload" jsonb NOT NULL, "occurred_on" TIMESTAMP WITH TIME ZONE NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "published_at" TIMESTAMP WITH TIME ZONE, "attempts" integer NOT NULL DEFAULT '0', "last_error" text, CONSTRAINT "PK_6689a16c00d09b8089f6237f1d2" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_0b8db7f8d0be492172e61848e2" ON "outbox_events"  ("published_at") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_0b8db7f8d0be492172e61848e2"`);
        await queryRunner.query(`DROP TABLE "outbox_events"`);
    }

}
