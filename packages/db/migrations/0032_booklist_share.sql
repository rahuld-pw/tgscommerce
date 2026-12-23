ALTER TABLE "booklists" ADD COLUMN "share_code" text;--> statement-breakpoint
ALTER TABLE "booklists" ADD COLUMN "share_opens" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "booklists_share_code_uq" ON "booklists" USING btree ("share_code");