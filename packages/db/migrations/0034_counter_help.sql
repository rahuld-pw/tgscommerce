CREATE TABLE "help_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"author_id" uuid,
	"from_staff" boolean DEFAULT false NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "help_messages_body" CHECK (length("help_messages"."body") between 1 and 2000)
);
--> statement-breakpoint
CREATE TABLE "help_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_no" text NOT NULL,
	"order_id" uuid NOT NULL,
	"shipment_id" uuid,
	"user_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"topic" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_reply_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "help_requests_request_no_unique" UNIQUE("request_no"),
	CONSTRAINT "help_requests_topic" CHECK ("help_requests"."topic" in ('missing_item', 'wrong_item', 'damaged', 'late', 'payment', 'other')),
	CONSTRAINT "help_requests_status" CHECK ("help_requests"."status" in ('open', 'answered', 'resolved'))
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "channel" text DEFAULT 'online' NOT NULL;--> statement-breakpoint
ALTER TABLE "help_messages" ADD CONSTRAINT "help_messages_request_id_help_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."help_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "help_messages" ADD CONSTRAINT "help_messages_author_id_profiles_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "help_requests" ADD CONSTRAINT "help_requests_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "help_requests" ADD CONSTRAINT "help_requests_shipment_id_shipments_id_fk" FOREIGN KEY ("shipment_id") REFERENCES "public"."shipments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "help_requests" ADD CONSTRAINT "help_requests_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "help_requests" ADD CONSTRAINT "help_requests_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "help_requests" ADD CONSTRAINT "help_requests_resolved_by_profiles_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "help_messages_request_idx" ON "help_messages" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE INDEX "help_requests_location_status_idx" ON "help_requests" USING btree ("location_id","status","last_message_at");--> statement-breakpoint
CREATE INDEX "help_requests_user_idx" ON "help_requests" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "help_requests_order_idx" ON "help_requests" USING btree ("order_id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_channel" CHECK ("orders"."channel" in ('online', 'counter'));--> statement-breakpoint
-- Help requests (D-174): the customer reads their own; staff of the answering store and admins
-- read them all; messages follow their request. Only the server writes.
ALTER TABLE public.help_requests ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_read ON public.help_requests FOR SELECT TO authenticated
  USING (user_id = auth.uid());--> statement-breakpoint
CREATE POLICY store_read ON public.help_requests FOR SELECT TO authenticated
  USING (location_id = ANY (app.staff_locations()) OR app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.help_requests FROM anon, authenticated;--> statement-breakpoint
ALTER TABLE public.help_messages ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY request_read ON public.help_messages FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.help_requests r WHERE r.id = request_id));--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.help_messages FROM anon, authenticated;