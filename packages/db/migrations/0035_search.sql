CREATE TABLE "search_queries" (
	"query" text NOT NULL,
	"day" date NOT NULL,
	"searches" integer DEFAULT 0 NOT NULL,
	"zero_results" integer DEFAULT 0 NOT NULL,
	"last_results" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "search_queries_query_day_pk" PRIMARY KEY("query","day"),
	CONSTRAINT "search_queries_query" CHECK (length("search_queries"."query") between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "search_synonyms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"term" text NOT NULL,
	"synonyms" text[] NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_synonyms_term_unique" UNIQUE("term"),
	CONSTRAINT "search_synonyms_term" CHECK (length("search_synonyms"."term") between 2 and 40),
	CONSTRAINT "search_synonyms_count" CHECK (cardinality("search_synonyms"."synonyms") between 1 and 10)
);
--> statement-breakpoint
ALTER TABLE "search_synonyms" ADD CONSTRAINT "search_synonyms_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Search words and the search log (D-176): only the server reads and writes them (owner
-- connection, after an explicit permission check); admins may read through RLS.
ALTER TABLE public.search_synonyms ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_read ON public.search_synonyms FOR SELECT TO authenticated USING (app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.search_synonyms FROM anon, authenticated;--> statement-breakpoint
ALTER TABLE public.search_queries ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_read ON public.search_queries FOR SELECT TO authenticated USING (app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.search_queries FROM anon, authenticated;
