-- AlterTable: add last_activity_at with backfill from created_at
ALTER TABLE "sessions" ADD COLUMN "last_activity_at" TIMESTAMP(3);

UPDATE "sessions" SET "last_activity_at" = "created_at";

ALTER TABLE "sessions" ALTER COLUMN "last_activity_at" SET NOT NULL;
ALTER TABLE "sessions" ALTER COLUMN "last_activity_at" SET DEFAULT CURRENT_TIMESTAMP;
