-- Dieselbe Normalisierung für Kontaktdaten, Anmeldung und Sitzungswiderruf.
CREATE FUNCTION public.unternehmen_portal_email(adresse text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog
AS $$
  SELECT lower(btrim(adresse, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'));
$$;
--> statement-breakpoint
-- Die Sitzung endet auch, wenn Stammdaten außerhalb des Portals geändert werden.
CREATE FUNCTION public.unternehmen_portal_sitzungen_beenden() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  DELETE FROM public.unternehmen_sitzung AS sitzung
    USING public.unternehmen_zugang AS zugang
    WHERE sitzung.zugang_id = zugang.id
      AND CASE TG_TABLE_NAME
        WHEN 'person' THEN zugang.person_id = OLD.id
        WHEN 'beteiligung' THEN zugang.beteiligung_id = OLD.id
        WHEN 'organisation' THEN zugang.organisation_id = OLD.id
        ELSE false
      END;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER unternehmen_portal_person_geaendert
AFTER UPDATE OF email, organisation_id, archiviert_am, zusammengefuehrt_in ON public.person
FOR EACH ROW WHEN (
  public.unternehmen_portal_email(OLD.email) IS DISTINCT FROM public.unternehmen_portal_email(NEW.email)
  OR OLD.organisation_id IS DISTINCT FROM NEW.organisation_id
  OR OLD.archiviert_am IS DISTINCT FROM NEW.archiviert_am
  OR OLD.zusammengefuehrt_in IS DISTINCT FROM NEW.zusammengefuehrt_in
)
EXECUTE FUNCTION public.unternehmen_portal_sitzungen_beenden();
--> statement-breakpoint
CREATE TRIGGER unternehmen_portal_beteiligung_geaendert
AFTER UPDATE OF organisation_id, fonds_id ON public.beteiligung
FOR EACH ROW WHEN (
  OLD.organisation_id IS DISTINCT FROM NEW.organisation_id OR OLD.fonds_id IS DISTINCT FROM NEW.fonds_id
)
EXECUTE FUNCTION public.unternehmen_portal_sitzungen_beenden();
--> statement-breakpoint
CREATE TRIGGER unternehmen_portal_organisation_geaendert
AFTER UPDATE OF archiviert_am, zusammengefuehrt_in ON public.organisation
FOR EACH ROW WHEN (
  OLD.archiviert_am IS DISTINCT FROM NEW.archiviert_am OR OLD.zusammengefuehrt_in IS DISTINCT FROM NEW.zusammengefuehrt_in
)
EXECUTE FUNCTION public.unternehmen_portal_sitzungen_beenden();
--> statement-breakpoint
-- Codes aus der vorherigen Fassung haben keine Anforderungskennung.
DELETE FROM public.verifizierung WHERE starts_with(identifier, 'company-portal:');
