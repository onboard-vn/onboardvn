CREATE TABLE "user_areas" (
	"user_id" text PRIMARY KEY NOT NULL,
	"lat" numeric(9, 6) NOT NULL,
	"lng" numeric(9, 6) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meetup_origins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meetup_id" uuid NOT NULL,
	"user_id" text,
	"guest_name" text,
	"entered_by" text NOT NULL,
	"lat" numeric(9, 6) NOT NULL,
	"lng" numeric(9, 6) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meetup_origins_person_chk" CHECK (("meetup_origins"."user_id" is null) <> ("meetup_origins"."guest_name" is null))
);
--> statement-breakpoint
CREATE TABLE "meetup_cafe_votes" (
	"meetup_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"cafe_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meetup_cafe_votes_meetup_id_user_id_cafe_id_pk" PRIMARY KEY("meetup_id","user_id","cafe_id")
);
--> statement-breakpoint
ALTER TABLE "user_areas" ADD CONSTRAINT "user_areas_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetup_origins" ADD CONSTRAINT "meetup_origins_meetup_id_meetups_id_fk" FOREIGN KEY ("meetup_id") REFERENCES "public"."meetups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetup_origins" ADD CONSTRAINT "meetup_origins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetup_cafe_votes" ADD CONSTRAINT "meetup_cafe_votes_meetup_id_meetups_id_fk" FOREIGN KEY ("meetup_id") REFERENCES "public"."meetups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetup_cafe_votes" ADD CONSTRAINT "meetup_cafe_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetup_cafe_votes" ADD CONSTRAINT "meetup_cafe_votes_cafe_id_cafes_id_fk" FOREIGN KEY ("cafe_id") REFERENCES "public"."cafes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "meetup_origins_user_uidx" ON "meetup_origins" USING btree ("meetup_id","user_id","entered_by");--> statement-breakpoint
CREATE INDEX "meetup_cafe_votes_cafe_id_idx" ON "meetup_cafe_votes" USING btree ("cafe_id");
