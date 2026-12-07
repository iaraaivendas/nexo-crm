CREATE TABLE "whatsapp_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"instance_name" text NOT NULL,
	"phone" text,
	"profile_name" text,
	"status" text DEFAULT 'disconnected' NOT NULL,
	"last_event_at" timestamp with time zone,
	"apikey_encrypted" text
);
--> statement-breakpoint
ALTER TABLE "whatsapp_connections" ADD CONSTRAINT "whatsapp_connections_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "whatsapp_connections_organization_id_idx" ON "whatsapp_connections" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_connections_instance_name_uq" ON "whatsapp_connections" USING btree ("instance_name");--> statement-breakpoint
SELECT nexo_enable_rls('whatsapp_connections');
