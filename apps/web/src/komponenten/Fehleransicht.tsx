import { useParams, useRouter } from "@tanstack/react-router";
import { Button, Hinweis } from "@carraway/ui";
import { ZustandSeitenkopf } from "./Skelett";
import { fondsListe } from "../api/abfragen-kern";
import { ApiFehler } from "../api/client";
import { useT } from "../i18n";
import { istKeinZugriff, KeinZugriff } from "./KeinZugriff";

/** Zeigt den übersetzten Text zum API-Fehlercode; unbekannte Codes fallen auf die allgemeine Meldung zurück. */
export function Fehleransicht({ error, reset, mitFondsTitel }: { error: unknown; reset?: () => void; mitFondsTitel?: boolean }) {
  const t = useT();
  const router = useRouter();
  const { fundId } = useParams({ strict: false });
  const titel = mitFondsTitel
    ? router.options.context.queryClient.getQueryData(fondsListe().queryKey)?.find((fonds) => fonds.id === fundId)?.name ?? t.nav.fonds
    : undefined;
  if (istKeinZugriff(error)) return <KeinZugriff />;
  const meldung = error instanceof ApiFehler && Object.hasOwn(t.fehler, error.code)
    ? t.fehler[error.code as keyof typeof t.fehler]
    : t.fehler.unbekannt;
  return (
    <div className="app-seite">
      {titel ? <ZustandSeitenkopf titel={titel} /> : null}
      <Hinweis variante="fehler" titel={t.fehler.titel}>
        {meldung}
      </Hinweis>
      <div>
        <Button
          variante="sekundaer"
          onClick={() => {
            reset?.();
            void router.invalidate();
          }}
        >
          {t.gemeinsam.erneutVersuchen}
        </Button>
      </div>
    </div>
  );
}
