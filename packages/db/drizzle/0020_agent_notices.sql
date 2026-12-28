CREATE TABLE "agent_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"action" text NOT NULL,
	"event_id" uuid NOT NULL,
	"phone" text,
	"requested_at" timestamp with time zone NOT NULL,
	"requested_by" text,
	"requested_by_name" text,
	"renewal" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'pendente' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"last_error" text,
	"renew_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "webhook_url" text;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "webhook_secret_encrypted" text;--> statement-breakpoint
ALTER TABLE "agent_notices" ADD CONSTRAINT "agent_notices_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_notices" ADD CONSTRAINT "agent_notices_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_notices" ADD CONSTRAINT "agent_notices_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_notices_conversation_id_key" ON "agent_notices" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "agent_notices_organization_id_idx" ON "agent_notices" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "agent_notices_agent_id_idx" ON "agent_notices" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "agent_notices_due_idx" ON "agent_notices" USING btree ("status","next_attempt_at");--> statement-breakpoint
SELECT nexo_enable_rls('agent_notices');
