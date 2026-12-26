CREATE TABLE "imported_plays" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"source_play_id" text NOT NULL,
	"bgg_play_id" integer,
	"game_name" text NOT NULL,
	"game_bgg_id" integer,
	"release_year" smallint,
	"played_at" timestamp with time zone NOT NULL,
	"duration_minutes" integer,
	"quantity" smallint DEFAULT 1 NOT NULL,
	"location" text,
	"players" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bgg_play_syncs" (
	"user_id" text PRIMARY KEY NOT NULL,
	"bgg_username" text NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"last_synced_at" timestamp with time zone,
	"error" text
);
--> statement-breakpoint
ALTER TABLE "imported_plays" ADD CONSTRAINT "imported_plays_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bgg_play_syncs" ADD CONSTRAINT "bgg_play_syncs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "imported_plays_user_source_uidx" ON "imported_plays" USING btree ("user_id","source","source_play_id");--> statement-breakpoint
CREATE INDEX "imported_plays_user_played_idx" ON "imported_plays" USING btree ("user_id","played_at");
