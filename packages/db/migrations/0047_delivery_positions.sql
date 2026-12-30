CREATE TABLE "delivery_positions" (
	"shipment_id" uuid PRIMARY KEY NOT NULL,
	"agent_id" uuid NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"accuracy_m" integer,
	"recorded_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "delivery_positions" ADD CONSTRAINT "delivery_positions_shipment_id_shipments_id_fk" FOREIGN KEY ("shipment_id") REFERENCES "public"."shipments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_positions" ADD CONSTRAINT "delivery_positions_agent_id_profiles_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Live tracking (D-205): written and read by the server on the owner connection only, after it
-- checks the agent (writes) or the order's customer (reads). No access for shop roles.
ALTER TABLE public.delivery_positions ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON public.delivery_positions FROM anon, authenticated;
