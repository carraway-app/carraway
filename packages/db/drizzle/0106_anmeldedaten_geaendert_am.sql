ALTER TABLE "benutzer" ADD COLUMN "anmeldedaten_geaendert_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mcp_oauth_code" ADD COLUMN "erstellt_am" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "sitzung" ADD COLUMN "faktor_einrichtung" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE mcp_oauth_code SET erstellt_am = ablauf - interval '120 seconds';
--> statement-breakpoint
-- Better Auth writes credentials through its adapter. Record the cutoff in that same write.
CREATE FUNCTION markiere_kontowechsel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE benutzer SET anmeldedaten_geaendert_am = clock_timestamp() WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER konto_anmeldeweg AFTER INSERT OR DELETE ON konto FOR EACH ROW
  EXECUTE FUNCTION markiere_kontowechsel();
--> statement-breakpoint
CREATE TRIGGER konto_passwort_geaendert AFTER UPDATE OF password ON konto FOR EACH ROW
  WHEN (OLD.password IS DISTINCT FROM NEW.password) EXECUTE FUNCTION markiere_kontowechsel();
--> statement-breakpoint
CREATE FUNCTION setze_anmeldedatengrenze() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.anmeldedaten_geaendert_am := clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER benutzer_faktorwechsel BEFORE UPDATE OF two_factor_enabled ON benutzer FOR EACH ROW
  WHEN (OLD.two_factor_enabled IS DISTINCT FROM NEW.two_factor_enabled) EXECUTE FUNCTION setze_anmeldedatengrenze();
--> statement-breakpoint
CREATE TRIGGER benutzer_deaktiviert BEFORE UPDATE OF aktiv ON benutzer FOR EACH ROW
  WHEN (OLD.aktiv AND NOT NEW.aktiv) EXECUTE FUNCTION setze_anmeldedatengrenze();
