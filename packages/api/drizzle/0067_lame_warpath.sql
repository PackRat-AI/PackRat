CREATE INDEX "pack_items_pack_id_deleted_idx" ON "pack_items" USING btree ("pack_id","deleted");--> statement-breakpoint
CREATE INDEX "pack_template_items_template_id_deleted_idx" ON "pack_template_items" USING btree ("pack_template_id","deleted");--> statement-breakpoint
CREATE INDEX "weight_history_user_id_idx" ON "weight_history" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "packs_user_id_deleted_idx" ON "packs" USING btree ("user_id","deleted");--> statement-breakpoint
CREATE INDEX "trips_user_id_deleted_created_at_idx" ON "trips" USING btree ("user_id","deleted","created_at");