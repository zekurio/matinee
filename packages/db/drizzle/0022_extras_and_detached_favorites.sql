CREATE TABLE "detached_favorite" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title_kind" text NOT NULL,
	"keys" text[] NOT NULL,
	"season_number" integer,
	"favorited_at" timestamp with time zone NOT NULL,
	"detached_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "media_item" ADD COLUMN "extra" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "detached_favorite" ADD CONSTRAINT "detached_favorite_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "detached_favorite_keys_idx" ON "detached_favorite" USING gin ("keys");--> statement-breakpoint
CREATE INDEX "detached_favorite_detached_idx" ON "detached_favorite" USING btree ("detached_at");--> statement-breakpoint
-- Mark the extras scans grouped before, as assignTitles does, so nobody
-- needs a rescan: in a movie library, a file whose folder is an extras
-- folder with a movie's folder above; in a show library, a file with an
-- extras folder anywhere below the show's. Only the files that become
-- extras are written. Keep the names in step with EXTRAS in
-- apps/server/src/library/extras.ts.
WITH "names" AS (
  SELECT ARRAY['behind the scenes', 'deleted scenes', 'extras', 'featurettes', 'interviews', 'other', 'sample', 'samples', 'scenes', 'shorts', 'trailers'] AS "names"
),
"files" AS (
  SELECT m."id", l."kind", p."parts", cardinality(p."parts") AS "n"
  FROM "media_item" AS m
  INNER JOIN "library" AS l ON l."id" = m."library_id"
  CROSS JOIN LATERAL string_to_array(m."relative_path", '/') AS p("parts")
  WHERE m."relative_path" LIKE '%/%/%'
)
UPDATE "media_item" SET "extra" = true
WHERE "id" IN (
  SELECT f."id" FROM "files" AS f, "names" AS x
  WHERE (
    f."kind" = 'movies'
    AND lower(f."parts"[f."n" - 1]) = ANY (x."names")
    AND EXISTS (
      SELECT 1 FROM unnest(f."parts"[1:f."n" - 1]) AS part
      WHERE lower(part) <> ALL (x."names")
    )
  ) OR (
    f."kind" = 'shows'
    AND EXISTS (
      SELECT 1 FROM unnest(f."parts"[2:f."n" - 1]) AS part
      WHERE lower(part) = ANY (x."names")
    )
  )
);
