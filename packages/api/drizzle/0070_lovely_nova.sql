CREATE TABLE "pack_invites" (
	"id" text PRIMARY KEY NOT NULL,
	"pack_id" text NOT NULL,
	"email" text NOT NULL,
	"invited_user_id" text,
	"role" text NOT NULL,
	"invited_by_user_id" text NOT NULL,
	"token" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"responded_at" timestamp,
	CONSTRAINT "pack_invites_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "pack_members" (
	"id" text PRIMARY KEY NOT NULL,
	"pack_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"last_viewed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "pack_members_pack_user_unique" UNIQUE("pack_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "pack_sharing" (
	"pack_id" text PRIMARY KEY NOT NULL,
	"invite_token" text,
	"invite_link_role" text DEFAULT 'viewer' NOT NULL,
	"editors_can_invite" boolean DEFAULT false NOT NULL,
	"owner_last_viewed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "pack_sharing_invite_token_unique" UNIQUE("invite_token")
);
--> statement-breakpoint
ALTER TABLE "packs" ADD COLUMN "last_changed_by_user_id" text;--> statement-breakpoint
ALTER TABLE "pack_invites" ADD CONSTRAINT "pack_invites_pack_id_packs_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."packs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_invites" ADD CONSTRAINT "pack_invites_invited_user_id_users_id_fk" FOREIGN KEY ("invited_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_invites" ADD CONSTRAINT "pack_invites_invited_by_user_id_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_members" ADD CONSTRAINT "pack_members_pack_id_packs_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."packs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_members" ADD CONSTRAINT "pack_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_sharing" ADD CONSTRAINT "pack_sharing_pack_id_packs_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."packs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pack_invites_pending_pack_email_idx" ON "pack_invites" USING btree ("pack_id","email") WHERE "pack_invites"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "pack_invites_invited_user_id_idx" ON "pack_invites" USING btree ("invited_user_id");--> statement-breakpoint
CREATE INDEX "pack_invites_email_idx" ON "pack_invites" USING btree ("email");--> statement-breakpoint
CREATE INDEX "pack_members_user_id_idx" ON "pack_members" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "packs" ADD CONSTRAINT "packs_last_changed_by_user_id_users_id_fk" FOREIGN KEY ("last_changed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;