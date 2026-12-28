ALTER TABLE "whatsapp_connections" ADD COLUMN "provider" text DEFAULT 'evolution' NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_connections" ADD COLUMN "credentials_encrypted" text;--> statement-breakpoint
ALTER TABLE "whatsapp_connections" ADD COLUMN "webhook_secret_encrypted" text;