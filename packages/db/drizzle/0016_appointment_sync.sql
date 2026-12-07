ALTER TABLE "appointments" ADD COLUMN "google_event_id" text;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "google_calendar_id" text;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "google_user_id" text;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "sync_status" text;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "sync_error" text;--> statement-breakpoint
CREATE INDEX "appointments_google_event_id_idx" ON "appointments" USING btree ("google_event_id");