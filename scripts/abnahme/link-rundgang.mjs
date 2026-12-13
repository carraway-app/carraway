// Link-Rundgang im Browser: je Rolle alle Einträge der Seitenleiste und die Links der besuchten Seiten (bis Tiefe 2), Abgleich mit der Sitemap.
// Aufruf gegen eine eigene Demo-Instanz:  DATABASE_URL=… node scripts/abnahme/link-rundgang.mjs --ausgabe VERZEICHNIS
// Aufruf gegen eine laufende Instanz:     node scripts/abnahme/link-rundgang.mjs --basis http://127.0.0.1:8787 --ausgabe VERZEICHNIS
// Weitere Angaben: --rollen vera,berta (Vorgabe: alle Rollen), --streng (auch Hinweise zählen als Fehler).
// Beschreibung, Rollen und Auswertung: docs/link-rundgang.md
import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as warte } from "node:timers/promises";
import { chromium } from "playwright-core";
import { meldeAn } from "./browser-hilfen.mjs";

/** Rollen des Rundgangs: Name des Demo-Zugangs und was die Rolle in der Rechte-Matrix darstellt. */
export const ROLLEN = [
  { zugang: "vera", rolle: "Verwalter (global)" },
  { zugang: "berta", rolle: "Bearbeiter" },
  { zugang: "bernd", rolle: "Nur Lesen (erster Fonds)" },
  { zugang: "carl", rolle: "Finanzen und Berichte am ersten Fonds, Nur Lesen am zweiten" },
  { zugang: "rita", rolle: "Nur Kontakte (kein Portfolio, kein Dealflow)" },
  { zugang: "ilse", rolle: "Investor-Benutzer (kein Zugang zur internen Anwendung)", investor: true },
  { zugang: "anonym", rolle: "Ohne Anmeldung (Anmeldeseiten, Kontrolle der 404-Erkennung)", anonym: true },
];

const TIEFE = 2;
const JE_SEITENART = 2;
const HOECHSTENS_JE_ROLLE = 320;
// Bedienelemente einer Seite, die der Rundgang zusätzlich bedient: Reiter (Rolle tab) und Menüs (aria-haspopup=menu) im Inhalt.
const HOECHSTENS_REITER = 8;
const HOECHSTENS_MENUES = 3;
// Rechenwege (Herkunft einer Kennzahl) öffnen nur einen lesenden Dialog; ihre Links führen zu eigenen Seiten (z. B. Herkunft einer Kapitalkennzahl).
const HOECHSTENS_RECHENWEGE = 2;
const STARTSEITEN = ["/", "/today", "/quarter", "/documents", "/funds", "/portfolio"];
const NICHT_GEFUNDEN = "Diese Seite gibt es nicht.";
const FEHLERANSICHT = "Das hat nicht geklappt.";
// Ansicht „Kein Zugriff“ (DE und EN): erklärt die fehlende Berechtigung, ist aber für einen angebotenen Link trotzdem ein Befund.
const KEIN_ZUGRIFF = ["Kein Zugriff für Ihre Rolle", "No access for your role"];

/** Adressmuster der Sitemap als Abgleich: spezifischere Muster (mehr feste Teile, kein Rest-Parameter) gewinnen. */
export function baueAbgleich(seiten) {
  const muster = seiten
    .filter((s) => s.art !== "rahmen" && s.art !== "wurzel")
    .map((s) => {
      const teile = s.pfad.split("/").filter(Boolean);
      const rest = teile.at(-1) === "$";
      const regex = new RegExp(`^/${teile.map((t) => (t === "$" ? ".*" : t.startsWith("$") ? "[^/]+" : t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("/")}/?$`);
      return { seite: s, regex, wert: teile.filter((t) => !t.startsWith("$")).length * 2 + (rest ? 0 : 1) };
    });
  return (pfad) => muster.filter((m) => m.regex.test(pfad)).sort((a, b) => b.wert - a.wert)[0]?.seite;
}

function adresse(basis, href) {
  try {
    const url = new URL(href, basis);
    if (url.origin !== new URL(basis).origin) return null;
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/excel-addin/")) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}

const artSchluessel = (pfad, seite) => {
  const url = new URL(pfad, "http://x");
  const merkmale = ["tab", "objekt", "bereich", "ansicht", "unter", "section", "object", "subtab"].map((k) => url.searchParams.get(k)).filter(Boolean);
  return `${seite?.id ?? "?"}?${merkmale.join("&")}`;
};

export async function pruefeLinks({ basis, ausgabe, seiten, rollen = ROLLEN, streng = false, vorbereiten = false }) {
  await mkdir(ausgabe, { recursive: true });
  const abgleich = baueAbgleich(seiten);
  const browser = await chromium.launch();
  const bericht = { basis, rollen: [], seitenImVerzeichnis: seiten.length, nichtErreicht: [], nurWeiterleitung: [], bestanden: false };
  const besucht = new Set();
  try {
    if (vorbereiten) bericht.vorbereitet = await bereiteDatenVor(browser, basis);
    for (const rolle of rollen) {
      const zusatz = rolle.zugang === "vera" ? bericht.vorbereitet?.startseiten : undefined;
      bericht.rollen.push(await geheRolle(browser, basis, abgleich, rolle, besucht, zusatz));
    }
  } finally {
    await browser.close().catch(() => undefined);
  }
  // Seiten des Verzeichnisses, die keine Rolle erreicht hat (verwaist), nur Seiten der Anwendung mit eigener Adresse.
  const erreichbar = seiten.filter((s) => (s.einstieg ?? "anwendung") === "anwendung" && (s.art === "seite" || s.art === "weiche") && s.kontext !== "ohne-rahmen");
  // Frühere Adressen (Weichen ohne eigenen Link) erreicht nur eine Weiterleitung: eigene Liste, kein Hinweis.
  const nichtBesucht = erreichbar.filter((s) => !besucht.has(s.id)).map((s) => ({ id: s.id, name: s.name, art: s.art }));
  bericht.nurWeiterleitung = nichtBesucht.filter((s) => s.art === "weiche").map(({ id, name }) => ({ id, name }));
  bericht.nichtErreicht = nichtBesucht.filter((s) => s.art !== "weiche").map(({ id, name }) => ({ id, name }));
  const fehler = bericht.rollen.flatMap((r) => r.fehler);
  const hinweise = bericht.rollen.flatMap((r) => r.hinweise).length + bericht.nichtErreicht.length;
  bericht.zusammenfassung = {
    rollen: bericht.rollen.length,
    seiten: bericht.rollen.reduce((n, r) => n + r.seiten.length, 0),
    fehler: fehler.length,
    hinweise,
  };
  bericht.bestanden = fehler.length === 0 && (!streng || hinweise === 0);
  await writeFile(join(ausgabe, "link-rundgang.json"), JSON.stringify(bericht, null, 2) + "\n");
  console.log(zusammenfassung(bericht));
  if (!bericht.bestanden) throw new Error(`Link-Rundgang mit Befunden (${join(ausgabe, "link-rundgang.json")})`);
  return bericht;
}

function zusammenfassung(b) {
  const zeilen = [`Link-Rundgang: ${b.zusammenfassung.seiten} Seitenaufrufe in ${b.zusammenfassung.rollen} Rollen, ${b.zusammenfassung.fehler} Fehler, ${b.zusammenfassung.hinweise} Hinweise`];
  for (const r of b.rollen) {
    zeilen.push(`- ${r.zugang} (${r.rolle}): ${r.seiten.length} Seiten, ${r.fehler.length} Fehler, ${r.hinweise.length} Hinweise`);
    for (const f of r.fehler) zeilen.push(`    FEHLER ${f.art}: ${f.adresse} ${f.text ?? ""}`.trimEnd());
    for (const h of r.hinweise) zeilen.push(`    Hinweis ${h.art}: ${h.adresse} ${h.text ?? ""}`.trimEnd());
  }
  if (b.nichtErreicht.length) zeilen.push(`Von keiner Rolle erreicht: ${b.nichtErreicht.map((s) => s.id).join(", ")}`);
  if (b.nurWeiterleitung.length) zeilen.push(`Frühere Adressen (nur Weiterleitung, kein Befund): ${b.nurWeiterleitung.map((s) => s.id).join(", ")}`);
  return zeilen.join("\n");
}

async function geheRolle(browser, basis, abgleich, rolle, besucht, zusatz = []) {
  const ergebnis = { zugang: rolle.zugang, rolle: rolle.rolle, seiten: [], fehler: [], hinweise: [] };
  const context = await browser.newContext({ locale: "de-DE", viewport: { width: 1440, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
  context.setDefaultTimeout(10000);
  context.setDefaultNavigationTimeout(15000);
  await context.addInitScript(() => localStorage.setItem("carraway.sprache", "de"));
  const page = await context.newPage();
  let aktuell = "Anmeldung";
  const meldung = (liste, art, text) => ergebnis[liste].push({ art, adresse: aktuell, ...(text ? { text } : {}) });
  // Ohne Sitzung fragt die Oberfläche /api/v1/me und bekommt erwartungsgemäß 401.
  const ohneSitzung = (url) => (rolle.anonym || page.url() === `${basis}/sign-in`) && url === `${basis}/api/v1/me`;
  page.on("console", (m) => {
    if (ohneSitzung(m.location().url) && m.text().startsWith("Failed to load resource: the server responded with a status of 401")) return;
    if (m.type() === "error") meldung("fehler", "konsole", m.text().slice(0, 300));
  });
  page.on("pageerror", (e) => meldung("fehler", "seitenfehler", e.message.slice(0, 300)));
  page.on("requestfailed", (r) => {
    const f = r.failure()?.errorText;
    // Beim Wechsel einer Seite bricht Chromium ausstehende Abrufe des alten Dokuments ab.
    if (f !== "net::ERR_ABORTED") meldung("fehler", "anfrage-fehlgeschlagen", `${f} ${new URL(r.url()).pathname}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && !(r.status() === 401 && ohneSitzung(r.url()))) meldung("hinweise", "antwort-fehlerstatus", `${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  try {
    if (rolle.anonym) {
      await pruefeAnonym(page, basis, ergebnis, abgleich, (a) => (aktuell = a), besucht);
      return ergebnis;
    }
    await meldeAn(page, rolle.zugang, { basis });
    if (rolle.investor) {
      await pruefeInvestor(page, basis, ergebnis, abgleich, (a) => (aktuell = a));
      return ergebnis;
    }
    const warteschlange = [...STARTSEITEN, ...zusatz].map((adr) => ({ adr, tiefe: 0 }));
    const gesehen = new Set();
    // Seiten, deren Reiter und Menüs schon bedient sind (je Seite der Sitemap einmal, auch wenn sie für mehrere Fonds oder Datensätze offen ist).
    const bedient = new Set();
    const jeArt = new Map();
    let kontoLinks = [];
    while (warteschlange.length && ergebnis.seiten.length < HOECHSTENS_JE_ROLLE) {
      const { adr, tiefe } = warteschlange.shift();
      if (gesehen.has(adr)) continue;
      gesehen.add(adr);
      aktuell = adr;
      // Reiter und Menüs bis eine Ebene unter der Tiefe: Was sie freilegen, wird besucht, aber nicht weiter verfolgt.
      const seite = await besuche(page, basis, adr, abgleich, ergebnis, besucht, tiefe <= TIEFE ? bedient : undefined);
      if (!seite) continue;
      // Seiten, die auf die Anmeldung zurückfallen, gehören nicht zur Rolle.
      if (kontoLinks.length === 0) kontoLinks = await sammleKontomenue(page, basis);
      if (tiefe > TIEFE) continue;
      const links = [...seite.links.filter((l) => tiefe < TIEFE || l.bedienelement), ...(tiefe === 0 ? kontoLinks : [])];
      for (const l of links) {
        if (gesehen.has(l.adr) || warteschlange.some((w) => w.adr === l.adr)) continue;
        const route = abgleich(new URL(l.adr, basis).pathname);
        const schluessel = artSchluessel(l.adr, route);
        // Alle Einträge der Seitenleiste und des Kontomenüs; sonst je Seitenart nur wenige Beispiele.
        const anzahl = jeArt.get(schluessel) ?? 0;
        if (!l.leiste && anzahl >= JE_SEITENART) continue;
        jeArt.set(schluessel, anzahl + 1);
        // Einträge der Seitenleiste sind von jeder Seite aus einen Klick entfernt: sie zählen höchstens als Tiefe 1.
        warteschlange.push({ adr: l.adr, tiefe: l.leiste ? Math.min(tiefe + 1, 1) : tiefe + 1 });
      }
    }
    for (const s of ergebnis.seiten) if (s.routeId === null) meldung("fehler", "unbekannte-route", s.endadresse);
  } catch (e) {
    meldung("fehler", "abbruch", String(e.message ?? e).slice(0, 300));
  } finally {
    await context.close().catch(() => undefined);
  }
  return ergebnis;
}

/**
 * Ein Kontaktvorschlag für den Zugang `vera`. Vorschläge entstehen nur aus dem Abgleich eines Postfachs, die API legt keine an: Deshalb direkt in der
 * eigenen Demo-Datenbank, mit erfundener Adresse und einer Verbindung ohne gültigen Zugang, die nie abgeglichen wird.
 */
async function legeKontaktVorschlagAn(datenbankUrl) {
  const { Client } = createRequire(new URL("../../packages/db/package.json", import.meta.url))("pg");
  const client = new Client({ connectionString: datenbankUrl });
  await client.connect();
  try {
    const { rows } = await client.query(`
      WITH nutzer AS (SELECT id FROM benutzer WHERE lower(email) LIKE 'vera@%' LIMIT 1),
      verbindung AS (
        INSERT INTO postfach_verbindung (benutzer_id, bereich, anbieter, zugang_verschluesselt, naechster_abgleich_am)
        SELECT id, 'mail', 'imap', 'ohne-zugang', now() + interval '1 year' FROM nutzer
        ON CONFLICT (benutzer_id, bereich) DO NOTHING
      ),
      vorschlag AS (
        INSERT INTO kontakt_vorschlag (adresse, name) SELECT 'kim.beispiel@rundgang.example', 'Kim Beispiel' FROM nutzer
        ON CONFLICT (adresse) DO NOTHING RETURNING id
      )
      INSERT INTO kontakt_vorschlag_quelle (vorschlag_id, benutzer_id, bereich) SELECT vorschlag.id, nutzer.id, 'mail' FROM vorschlag, nutzer
      RETURNING vorschlag_id`);
    return rows.length;
  } finally {
    await client.end();
  }
}

/**
 * Mit `--vorbereiten` (nur gegen eine eigene Demo-Datenbank): legt als Verwalter die Datensätze an, die die Demo-Daten nicht enthalten, damit ihre Seiten
 * erreicht werden: Dokument, Übernahmelauf, Bericht, Zinslauf und Beleg (über die API) sowie einen Kontaktvorschlag (siehe oben).
 */
async function bereiteDatenVor(browser, basis) {
  const context = await browser.newContext({ locale: "de-DE" });
  const page = await context.newPage();
  const angelegt = {};
  try {
    await meldeAn(page, "vera", { basis });
    const kopf = { Origin: basis };
    const fonds = await (await page.request.get(`${basis}/api/v1/funds`)).json();
    const fondsId = (fonds.data ?? fonds.daten ?? fonds)[0]?.id;
    if (!fondsId) throw new Error("kein Fonds in den Demo-Daten");
    // Kleinstes gültiges PDF (eine leere Seite), erfunden.
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
    const dok = await page.request.post(`${basis}/api/v1/documents`, {
      headers: kopf,
      multipart: { file: { name: "rundgang-beispiel.pdf", mimeType: "application/pdf", buffer: pdf }, targets: JSON.stringify([{ type: "fund", id: fondsId }]), classification: "other_document", confidential: "false" },
    });
    angelegt.dokument = dok.status();
    const vorlage = await page.request.get(`${basis}/api/v1/import/template?sprache=de`);
    const lauf = await page.request.post(`${basis}/api/v1/import/runs`, {
      headers: kopf,
      multipart: { file: { name: "rundgang-vorlage.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: await vorlage.body() } },
    });
    angelegt.uebernahmelauf = lauf.status();

    const stichtag = letztesQuartalsende();
    const bericht = await page.request.post(`${basis}/api/v1/reports`, { headers: kopf, data: { reportType: "fund_report", fundId: fondsId, asOf: stichtag } });
    angelegt.bericht = bericht.status();
    // Ein Zinslauf und ein Beleg je Lauf: am ersten Fonds, dessen Darlehen Zinspositionen ergeben.
    for (const f of fonds.data ?? fonds.daten ?? fonds) {
      const zinslauf = await page.request.post(`${basis}/api/v1/interest-runs`, { headers: kopf, data: { fundId: f.id, asOf: stichtag } });
      angelegt.zinslauf = zinslauf.status();
      if (!zinslauf.ok()) continue;
      const { id } = await zinslauf.json();
      const beleg = await page.request.post(`${basis}/api/v1/vouchers`, { headers: kopf, data: { type: "interest_posting", referenceType: "interest_run", referenceId: id } });
      angelegt.beleg = beleg.status();
      if (!beleg.ok()) continue;
      // Die Listen liegen zwei Klicks unter dem Start, ihre Einzelseiten damit außerhalb der Tiefe: als zusätzliche Startseiten besuchen.
      angelegt.startseiten = ["/reports", `/funds/${f.id}/interest-runs`, `/funds/${f.id}/vouchers`];
      break;
    }
    angelegt.kontaktvorschlag = await legeKontaktVorschlagAn(process.env.DATABASE_URL);
  } catch (e) {
    angelegt.fehler = String(e.message ?? e).slice(0, 300);
  } finally {
    await context.close().catch(() => undefined);
  }
  console.log(`Vorbereitung: ${JSON.stringify(angelegt)}`);
  return angelegt;
}

/** Das letzte abgeschlossene Quartalsende als Datum (JJJJ-MM-TT). */
function letztesQuartalsende(heute = new Date()) {
  return new Date(Date.UTC(heute.getUTCFullYear(), Math.floor(heute.getUTCMonth() / 3) * 3, 0)).toISOString().slice(0, 10);
}

/** Eine Seite öffnen, warten bis sie steht, Befunde und Links einsammeln. */
async function besuche(page, basis, adr, abgleich, ergebnis, besucht, bedient) {
  const vorher = { fehler: ergebnis.fehler.length, hinweise: ergebnis.hinweise.length };
  try {
    await page.goto(`${basis}${adr}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
    await page.locator("main h1, main [role=alert], .app-auth h1, h1").first().waitFor({ timeout: 8000 }).catch(() => undefined);
    await warte(250);
  } catch (e) {
    ergebnis.fehler.push({ art: "nicht-geladen", adresse: adr, text: String(e.message).slice(0, 200) });
    return null;
  }
  const url = new URL(page.url());
  const endadresse = url.pathname + url.search;
  const seite = abgleich(url.pathname);
  const info = await page.evaluate(() => {
    const text = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
    const hrefs = (wurzel) => [...wurzel.querySelectorAll("a[href]")].map((a) => ({ href: a.getAttribute("href") ?? "", download: a.hasAttribute("download"), leiste: !!a.closest("nav") && !a.closest("main") }));
    return {
      titel: text(document.querySelector("main h1, h1")),
      text: document.body.innerText,
      links: hrefs(document),
      imInhalt: document.querySelectorAll("main a[href]").length,
      imPfad: document.querySelectorAll('header nav a[href], nav[aria-label="Pfad"] a[href]').length,
      // Rückweg im Objekt oder der Fonds-Umschalter oben in der Leiste (Entscheidung 530): beide führen von der Seite weg.
      zurueck: document.querySelectorAll(".app-kontext__zurueck, .app-kontext--fonds").length,
      mitRahmen: !!document.querySelector("main#inhalt"),
    };
  });
  const nichtGefunden = info.text.includes(NICHT_GEFUNDEN) || (seite === undefined) || seite?.id === "/$";
  const fehleransicht = info.text.includes(FEHLERANSICHT);
  const keinZugriff = KEIN_ZUGRIFF.some((t) => info.text.includes(t));
  const links = [];
  for (const l of info.links) {
    const a = adresse(basis, l.href);
    if (a && !l.download && !links.some((x) => x.adr === a)) links.push({ adr: a, leiste: l.leiste });
  }
  // Als erreicht zählt die angeforderte und die Seite, auf der sie endet (Weichen leiten weiter).
  for (const pfad of [new URL(adr, basis).pathname, url.pathname]) {
    const route = abgleich(pfad);
    if (route && route.id !== "/$" && !nichtGefunden) besucht.add(route.id);
  }
  const eintrag = { adresse: adr, endadresse, routeId: nichtGefunden ? null : seite?.id ?? null, titel: info.titel, links: links.length };
  if (nichtGefunden) ergebnis.fehler.push({ art: "nicht-gefunden", adresse: adr, text: endadresse });
  if (fehleransicht) ergebnis.fehler.push({ art: "fehleransicht", adresse: adr, text: info.titel });
  // Die festen Startseiten besucht der Rundgang für jede Rolle, auch ohne dass sie ihr angeboten werden: dort ist die Ansicht nur ein Hinweis.
  // Der Wächter der Seite wirft dort `forbidden`, den der Router in der Konsole meldet: auf einer festen Startseite erwartet, also ebenfalls nur ein Hinweis.
  if (keinZugriff && STARTSEITEN.includes(adr)) {
    for (let i = ergebnis.fehler.length - 1; i >= vorher.fehler; i--) {
      const f = ergebnis.fehler[i];
      if (f.art === "konsole" && f.text?.startsWith("ApiFehler: forbidden")) ergebnis.hinweise.push(...ergebnis.fehler.splice(i, 1).map((x) => ({ ...x, art: "konsole-kein-zugriff-startseite" })));
    }
  }
  if (keinZugriff) (STARTSEITEN.includes(adr) ? ergebnis.hinweise : ergebnis.fehler).push({ art: STARTSEITEN.includes(adr) ? "kein-zugriff-startseite" : "kein-zugriff", adresse: adr, text: endadresse });
  // Seiten im Rahmen der Anwendung ohne jeden Link im Inhalt, im Pfad und zurück: keine Verknüpfung weiterführend.
  if (info.mitRahmen && !nichtGefunden && info.imInhalt === 0 && info.imPfad === 0 && info.zurueck === 0) ergebnis.hinweise.push({ art: "sackgasse", adresse: adr, text: endadresse });
  ergebnis.seiten.push({ ...eintrag, neueFehler: ergebnis.fehler.length - vorher.fehler, neueHinweise: ergebnis.hinweise.length - vorher.hinweise });
  // Seiten, die nur über Reiter oder Menüeinträge erreichbar sind: Reiter anklicken, Menüs öffnen und die Adressen dahinter mitnehmen.
  if (bedient && seite && !bedient.has(seite.id) && !nichtGefunden && !keinZugriff && !fehleransicht) {
    bedient.add(seite.id);
    for (const l of await sammleBedienelemente(page, basis, endadresse)) if (!links.some((x) => x.adr === l.adr)) links.push(l);
  }
  return { ...eintrag, links };
}

/**
 * Klickt die Reiter (`role=tab`) im Inhalt der Seite nacheinander an und öffnet ihre Menüs (`aria-haspopup=menu`). Verlinkte Menüeinträge der Seite (nicht der Zeilen) und die
 * Adresse nach einem Reiterwechsel, die auf eine andere Seite führt, gelten als Link der Seite (`bedienelement`, wird auch auf der letzten Ebene verfolgt); Links, die
 * ein Reiter einblendet, kommen als gewöhnliche Links hinzu. Einträge ohne Adresse (Schaltflächen, die einen Dialog öffnen) bleiben außen vor. Die Seite steht danach wieder auf `endadresse`.
 */
export async function sammleBedienelemente(page, basis, endadresse) {
  const gefunden = [];
  const merke = (href, { leiste = false, bedienelement = true, nurAndererPfad = false } = {}) => {
    const a = adresse(basis, href);
    if (!a || a === endadresse || gefunden.some((x) => x.adr === a)) return;
    // Ein Reiter, der nur die Suche ändert, bleibt auf derselben Seite der Sitemap: kein eigener Besuch.
    if (nurAndererPfad && new URL(a, basis).pathname === new URL(endadresse, basis).pathname) return;
    gefunden.push({ adr: a, leiste, bedienelement });
  };
  const aktuelleAdresse = () => {
    const u = new URL(page.url());
    return u.pathname + u.search;
  };
  const zurueck = async () => {
    if (aktuelleAdresse() === endadresse) return;
    await page.goto(`${basis}${endadresse}`, { waitUntil: "domcontentloaded" });
    await page.locator("main h1, h1").first().waitFor({ timeout: 8000 }).catch(() => undefined);
  };
  try {
    // Nur Menüs der Seite, nicht die Zeilenmenüs von Tabellen und Listen (sie führen zu denselben Seitenarten wie die Links der Zeilen).
    const menues = page.locator('main [aria-haspopup="menu"]:not([role=row] *):not(table *):not(li *)');
    for (let i = 0; i < Math.min(await menues.count(), HOECHSTENS_MENUES); i++) {
      try {
        await menues.nth(i).click({ timeout: 3000 });
        const hrefs = await page.locator('[role="menu"] a[href], [role="menuitem"][href]').evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
        for (const h of hrefs) merke(h);
        await page.keyboard.press("Escape");
      } catch {
        await page.keyboard.press("Escape").catch(() => undefined);
      }
    }
    const rechenwege = page.locator("main button.cw-kennzahl--rechenweg, main button.cw-kennzahl__rechenweg");
    for (let i = 0; i < Math.min(await rechenwege.count(), HOECHSTENS_RECHENWEGE); i++) {
      try {
        await rechenwege.nth(i).click({ timeout: 3000 });
        await page.locator("[role=dialog] a[href]").first().waitFor({ timeout: 4000 }).catch(() => undefined);
        const hrefs = await page.locator("[role=dialog] a[href]").evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
        for (const h of hrefs) merke(h);
        await page.keyboard.press("Escape");
      } catch {
        await page.keyboard.press("Escape").catch(() => undefined);
      }
    }
    const reiter = page.locator("main [role=tab]");
    const anzahl = Math.min(await reiter.count(), HOECHSTENS_REITER);
    for (let i = 0; i < anzahl; i++) {
      try {
        const tab = page.locator("main [role=tab]").nth(i);
        if ((await tab.getAttribute("aria-selected")) === "true") continue;
        await tab.click({ timeout: 3000 });
        await warte(300);
        merke(aktuelleAdresse(), { nurAndererPfad: true });
        const hrefs = await page.locator("main a[href]").evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
        for (const h of hrefs) merke(h, { bedienelement: false });
        await zurueck();
      } catch {
        await zurueck().catch(() => undefined);
      }
    }
  } catch {
    // Eine Seite, die sich nicht bedienen lässt, bleibt bei den Links, die der Rundgang schon hat.
  }
  await zurueck().catch(() => undefined);
  return gefunden;
}

async function sammleKontomenue(page, basis) {
  try {
    const knopf = page.getByRole("button", { name: /^(Konto|Account)/ }).first();
    if (!(await knopf.count())) return [];
    await knopf.click({ timeout: 3000 });
    const hrefs = await page.locator('[role="menu"] a[href], [role="menuitem"][href]').evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
    await page.keyboard.press("Escape");
    return hrefs.map((h) => adresse(basis, h)).filter(Boolean).map((adr) => ({ adr, leiste: true }));
  } catch {
    return [];
  }
}

/**
 * Ohne Sitzung: die offenen Seiten laden ohne Fehler. Kontrolle der Erkennung: eine unbekannte Adresse muss als „nicht gefunden“ erkannt werden;
 * sonst wäre ein grüner Lauf nichts wert.
 */
async function pruefeAnonym(page, basis, ergebnis, abgleich, setzeAdresse, besucht) {
  for (const adr of ["/sign-in", "/forgot-password", "/set-password", "/gibt-es-nicht-kontrolle"]) {
    setzeAdresse(adr);
    await besuche(page, basis, adr, abgleich, ergebnis, besucht);
    if (adr !== "/gibt-es-nicht-kontrolle") continue;
    // Die Kontrolle ist erwartet: aus dem Fehler wird ein Eintrag der Kontrolle, schlägt sie nicht an, ist das ein Fehler.
    const index = ergebnis.fehler.findIndex((f) => f.art === "nicht-gefunden" && f.adresse === adr);
    if (index < 0) ergebnis.fehler.push({ art: "kontrolle-404-nicht-erkannt", adresse: adr });
    else {
      ergebnis.fehler.splice(index, 1);
      ergebnis.kontrollen = [{ adresse: adr, erkannt: "nicht gefunden" }];
    }
  }
}

/** Der Investor-Benutzer erreicht nie die interne Anwendung: jede interne Adresse führt auf den Hinweis zum Portal (Kern) bzw. ins LP-Portal (voll). */
async function pruefeInvestor(page, basis, ergebnis, abgleich, setzeAdresse) {
  for (const adr of ["/", "/today", "/quarter", "/documents", "/funds", "/portfolio", "/contacts", "/dealflow", "/administration"]) {
    setzeAdresse(adr);
    await page.goto(`${basis}${adr}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
    await warte(250);
    const pfad = new URL(page.url()).pathname;
    const seite = abgleich(pfad);
    ergebnis.seiten.push({ adresse: adr, endadresse: pfad, routeId: seite?.id ?? null, titel: "", links: 0 });
    // Im Kern der Hinweis zum Portal, in der Variante voll das LP-Portal selbst (eigener Einstieg unter /portal).
    if (pfad !== "/portal-notice" && pfad !== "/portal" && !pfad.startsWith("/portal/")) ergebnis.fehler.push({ art: "investor-in-der-anwendung", adresse: adr, text: pfad });
  }
}

// --- Start einer eigenen Demo-Instanz (wie die Browser-Abnahme) -----------------------------------------------------------------------

async function freierPort(host) {
  return new Promise((ok, fehler) => {
    const socket = createServer();
    socket.once("error", fehler);
    socket.listen(0, host, () => {
      const { port } = socket.address();
      socket.close((e) => (e ? fehler(e) : ok(port)));
    });
  });
}

async function mitEigenerInstanz(ausgabe, lauf, voll = false) {
  if (!process.env.DATABASE_URL) throw new Error("Ohne --basis braucht der Rundgang eine eigene, befüllte Demo-Datenbank in DATABASE_URL (siehe docs/link-rundgang.md).");
  // Mit --voll die Instanz der Variante voll (API und Oberfläche mit Erweiterungen, alle Module ohne CARRAWAY_MODULES).
  const api = voll ? "ee/api" : "apps/api";
  const web = voll ? "ee/web" : "apps/web";
  for (const datei of [join(api, "dist/server.js"), join(web, "dist/index.html")]) {
    if (!existsSync(datei)) throw new Error(`${datei} fehlt: erst bauen (pnpm --filter … build, siehe docs/link-rundgang.md).`);
  }
  const host = "127.0.0.1";
  const port = await freierPort(host);
  const basis = `http://${host}:${port}`;
  const ablage = await mkdtemp(join(tmpdir(), "carraway-links-"));
  const logPfad = join(ausgabe, "api.log");
  const log = openSync(logPfad, "w");
  const server = spawn(process.execPath, ["dist/server.js"], {
    cwd: api,
    env: {
      ...process.env,
      API_HOST: host,
      PORT: String(port),
      APP_ORIGIN: basis,
      WEB_AUSLIEFERN: "1",
      WEB_VERZEICHNIS: resolve(web, "dist"),
      MIGRATIONEN_VERZEICHNIS: resolve("packages/db/drizzle"),
      STORAGE_DIR: ablage,
      CARRAWAY_UMGEBUNG: "demo",
      LOG_STUFE: "info",
    },
    stdio: ["ignore", log, log],
  });
  closeSync(log);
  let beendet = false;
  server.once("exit", () => (beendet = true));
  const beenden = async () => {
    if (!beendet) server.kill("SIGTERM");
    const frist = setTimeout(() => server.kill("SIGKILL"), 12000);
    try {
      while (!beendet) await warte(100);
    } finally {
      clearTimeout(frist);
      await rm(ablage, { recursive: true, force: true });
    }
  };
  const frist = Date.now() + 30000;
  let bereit = false;
  while (!beendet && Date.now() < frist) {
    if ((await readFile(logPfad, "utf8")).includes('"meldung":"API gestartet"')) {
      bereit = await fetch(`${basis}/api/v1/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false);
    }
    if (bereit) break;
    await warte(250);
  }
  if (!bereit) {
    await beenden();
    throw new Error(`Demo-Instanz unter ${basis} nicht bereit, siehe ${logPfad}`);
  }
  console.log(`Demo-Instanz unter ${basis}`);
  try {
    return await lauf(basis);
  } finally {
    await beenden();
  }
}

/** Die Sitemap des Kerns; mit `--voll` zusätzlich die Seiten der Erweiterungen (Instanz der Variante voll). */
async function ladeSeiten(mitErweiterungen) {
  const { SEITEN } = await import(pathToFileURL(resolve("apps/web/src/sitemap.ts")).href);
  if (!mitErweiterungen) return SEITEN;
  const { SEITEN_ERWEITERUNGEN } = await import(pathToFileURL(resolve("ee/web/src/sitemap.ts")).href);
  return [...SEITEN, ...SEITEN_ERWEITERUNGEN];
}

function argument(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const streng = process.argv.includes("--streng");
  const ausgabe = resolve(argument("--ausgabe") ?? "link-rundgang-ausgabe");
  await mkdir(ausgabe, { recursive: true });
  const gewaehlt = argument("--rollen")?.split(",");
  const rollen = gewaehlt ? ROLLEN.filter((r) => gewaehlt.includes(r.zugang)) : ROLLEN;
  const seiten = await ladeSeiten(process.argv.includes("--voll"));
  const lauf = (basis) => pruefeLinks({ basis, ausgabe, seiten, rollen, streng, vorbereiten: process.argv.includes("--vorbereiten") });
  try {
    const basis = argument("--basis");
    // Die Vorbereitung schreibt Daten: nur in die eigene, frisch angelegte Demo-Instanz, nie in eine laufende.
    if (basis && process.argv.includes("--vorbereiten")) throw new Error("--vorbereiten nur ohne --basis (eigene Demo-Instanz).");
    await (basis ? lauf(basis) : mitEigenerInstanz(ausgabe, lauf, process.argv.includes("--voll")));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
