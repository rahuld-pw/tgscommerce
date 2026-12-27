CREATE TABLE "birthday_treats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_profile_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"year" smallint NOT NULL,
	"coupon_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "student_profiles" ADD COLUMN "birth_date" date;--> statement-breakpoint
ALTER TABLE "birthday_treats" ADD CONSTRAINT "birthday_treats_student_profile_id_student_profiles_id_fk" FOREIGN KEY ("student_profile_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "birthday_treats" ADD CONSTRAINT "birthday_treats_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "birthday_treats" ADD CONSTRAINT "birthday_treats_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "birthday_treats_child_year_uq" ON "birthday_treats" USING btree ("student_profile_id","year");--> statement-breakpoint
CREATE INDEX "birthday_treats_user_idx" ON "birthday_treats" USING btree ("user_id");--> statement-breakpoint
-- Birthday treats (D-190): parents read their own; the job writes on the owner connection.
ALTER TABLE public.birthday_treats ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_read ON public.birthday_treats FOR SELECT TO authenticated USING (user_id = auth.uid());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.birthday_treats FROM anon, authenticated;
