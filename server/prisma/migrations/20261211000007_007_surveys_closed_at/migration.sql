-- Migration 007: record when a published survey is closed

ALTER TABLE "surveys" ADD COLUMN "closed_at" TIMESTAMP(3);
