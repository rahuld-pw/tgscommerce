ALTER TABLE "student_profiles" DROP CONSTRAINT "student_profiles_grade";--> statement-breakpoint
ALTER TABLE "product_grades" DROP CONSTRAINT "product_grades_grade";--> statement-breakpoint
ALTER TABLE "booklists" DROP CONSTRAINT "booklists_grade";--> statement-breakpoint
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_grade" CHECK ("student_profiles"."grade" is null or "student_profiles"."grade" between -5 and 20);--> statement-breakpoint
ALTER TABLE "product_grades" ADD CONSTRAINT "product_grades_grade" CHECK ("product_grades"."grade" between -5 and 20);--> statement-breakpoint
ALTER TABLE "booklists" ADD CONSTRAINT "booklists_grade" CHECK ("booklists"."grade" between -5 and 20);