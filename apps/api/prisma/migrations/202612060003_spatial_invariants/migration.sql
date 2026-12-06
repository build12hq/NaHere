BEGIN;

ALTER TABLE "Address" ADD CONSTRAINT address_coordinate
  CHECK ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180);
ALTER TABLE "Address" ADD CONSTRAINT postal_format
  CHECK ("postalCode" IS NULL OR "postalCode" ~ '^[0-9]{6}$');
ALTER TABLE "Entrance" ADD CONSTRAINT entrance_coordinate
  CHECK ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180);
ALTER TABLE "Landmark" ADD CONSTRAINT landmark_coordinate
  CHECK (("latitude" IS NULL AND "longitude" IS NULL) OR
    ("latitude" IS NOT NULL AND "longitude" IS NOT NULL AND
     "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180));
ALTER TABLE "ShareGrant" ADD CONSTRAINT grant_principal
  CHECK (("recipientId" IS NULL) <> ("tokenHash" IS NULL));
ALTER TABLE "Media" ADD CONSTRAINT media_subject
  CHECK (("entranceId" IS NULL) <> ("landmarkId" IS NULL));

CREATE INDEX address_geography_gist ON "Address" USING GIST ("geography");
CREATE INDEX entrance_geography_gist ON "Entrance" USING GIST ("geography");
CREATE INDEX trace_line_gist ON "RouteTrace" USING GIST ("line");
CREATE UNIQUE INDEX one_primary_entrance ON "Entrance" ("addressId") WHERE "isPrimary";
CREATE UNIQUE INDEX one_published_trace ON "RouteTrace" ("addressId","entranceId","mode")
  WHERE "publishedAt" IS NOT NULL;
CREATE UNIQUE INDEX one_unrevoked_direct_share ON "ShareGrant" ("addressId","recipientId")
  WHERE "recipientId" IS NOT NULL AND "revokedAt" IS NULL;
CREATE UNIQUE INDEX one_live_session_per_family ON "Session" ("family") WHERE "revokedAt" IS NULL;

CREATE FUNCTION ensure_primary_entrance(target uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Address" WHERE id = target AND status = 'ACTIVE')
    AND NOT EXISTS (SELECT 1 FROM "Entrance" WHERE "addressId" = target AND "isPrimary") THEN
    RAISE EXCEPTION 'Active address requires a primary entrance' USING ERRCODE = '23514';
  END IF;
END;
$$;

CREATE FUNCTION check_address_primary() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ensure_primary_entrance(NEW.id);
  RETURN NULL;
END;
$$;

CREATE FUNCTION check_entrance_primary() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM ensure_primary_entrance(OLD."addressId"); END IF;
  IF TG_OP <> 'DELETE' THEN PERFORM ensure_primary_entrance(NEW."addressId"); END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER address_requires_primary AFTER INSERT OR UPDATE ON "Address"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_address_primary();
CREATE CONSTRAINT TRIGGER entrance_requires_primary AFTER INSERT OR UPDATE OR DELETE ON "Entrance"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_entrance_primary();

COMMIT;
