ALTER TABLE "deals" ADD COLUMN "handoff" jsonb;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "agent_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "last_agent_event_id" text;--> statement-breakpoint
CREATE INDEX "webhook_events_agent_id_idx" ON "webhook_events" USING btree ("agent_id");