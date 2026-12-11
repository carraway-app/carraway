// Link-Rundgang im Browser: je Rolle alle Einträge der Seitenleiste und die Links der besuchten Seiten (bis Tiefe 2), Abgleich mit der Sitemap.
// Aufruf gegen eine eigene Demo-Instanz:  DATABASE_URL=… node scripts/abnahme/link-rundgang.mjs --ausgabe VERZEICHNIS
// Aufruf gegen eine laufende Instanz:     node scripts/abnahme/link-rundgang.mjs --basis http://127.0.0.1:8787 --ausgabe VERZEICHNIS
// Weitere Angaben: --rollen vera,berta (Vorgabe: alle Rollen), --streng (auch Hinweise zählen als Fehler).
// Beschreibung, Rollen und Auswertung: docs/link-rundgang.md
import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
const HOECHSTENS_JE_ROLLE = 90;
const STARTSEITEN = ["/", "/today", "/quarter", "/documents", "/funds", "/portfolio"];
const NICHT_GEFUNDEN = "Diese Seite gibt es nicht.";
const FEHLERANSICHT = "Das hat nicht geklappt.";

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

export async function pruefeLinks({ basis, ausgabe, seiten, rollen = ROLLEN, streng = false }) {
  await mkdir(ausgabe, { recursive: true });
  const abgleich = baueAbgleich(seiten);
  const browser = await chromium.launch();
  const bericht = { basis, rollen: [], seitenImVerzeichnis: seiten.length, nichtErreicht: [], bestanden: false };
  const besucht = new Set();
  try {
    for (const rolle of rollen) bericht.rollen.push(await geheRolle(browser, basis, abgleich, rolle, besucht));
  } finally {
    await browser.close().catch(() => undefined);
  }
  // Seiten des Verzeichnisses, die keine Rolle erreicht hat (verwaist), nur Seiten der Anwendung mit eigener Adresse.
  const erreichbar = seiten.filter((s) => (s.einstieg ?? "anwendung") === "anwendung" && (s.art === "seite" || s.art === "weiche") && s.kontext !== "ohne-rahmen");
  bericht.nichtErreicht = erreichbar.filter((s) => !besucht.has(s.id)).map((s) => ({ id: s.id, name: s.name }));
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
  return zeilen.join("\n");
}

async function geheRolle(browser, basis, abgleich, rolle, besucht) {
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
    const warteschlange = STARTSEITEN.map((adr) => ({ adr, tiefe: 0 }));
    const gesehen = new Set();
    const jeArt = new Map();
    let kontoLinks = [];
    while (warteschlange.length && ergebnis.seiten.length < HOECHSTENS_JE_ROLLE) {
      const { adr, tiefe } = warteschlange.shift();
      if (gesehen.has(adr)) continue;
      gesehen.add(adr);
      aktuell = adr;
      const seite = await besuche(page, basis, adr, abgleich, ergebnis, besucht);
      if (!seite) continue;
      // Seiten, die auf die Anmeldung zurückfallen, gehören nicht zur Rolle.
      if (kontoLinks.length === 0) kontoLinks = await sammleKontomenue(page, basis);
      if (tiefe >= TIEFE) continue;
      const links = [...seite.links, ...(tiefe === 0 ? kontoLinks : [])];
      for (const l of links) {
        if (gesehen.has(l.adr) || warteschlange.some((w) => w.adr === l.adr)) continue;
        const route = abgleich(new URL(l.adr, basis).pathname);
        const schluessel = artSchluessel(l.adr, route);
        // Alle Einträge der Seitenleiste und des Kontomenüs; sonst je Seitenart nur wenige Beispiele.
        const anzahl = jeArt.get(schluessel) ?? 0;
        if (!l.leiste && anzahl >= JE_SEITENART) continue;
        jeArt.set(schluessel, anzahl + 1);
        warteschlange.push({ adr: l.adr, tiefe: tiefe + 1 });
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

/** Eine Seite öffnen, warten bis sie steht, Befunde und Links einsammeln. */
async function besuche(page, basis, adr, abgleich, ergebnis, besucht) {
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
  // Seiten im Rahmen der Anwendung ohne jeden Link im Inhalt, im Pfad und zurück: keine Verknüpfung weiterführend.
  if (info.mitRahmen && !nichtGefunden && info.imInhalt === 0 && info.imPfad === 0 && info.zurueck === 0) ergebnis.hinweise.push({ art: "sackgasse", adresse: adr, text: endadresse });
  ergebnis.seiten.push({ ...eintrag, neueFehler: ergebnis.fehler.length - vorher.fehler, neueHinweise: ergebnis.hinweise.length - vorher.hinweise });
  return { ...eintrag, links };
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

/** Der Investor-Benutzer erreicht nie die interne Anwendung: jede interne Adresse führt auf den Hinweis zum Portal. */
async function pruefeInvestor(page, basis, ergebnis, abgleich, setzeAdresse) {
  for (const adr of ["/", "/today", "/quarter", "/documents", "/funds", "/portfolio", "/contacts", "/dealflow", "/administration"]) {
    setzeAdresse(adr);
    await page.goto(`${basis}${adr}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
    await warte(250);
    const pfad = new URL(page.url()).pathname;
    const seite = abgleich(pfad);
    ergebnis.seiten.push({ adresse: adr, endadresse: pfad, routeId: seite?.id ?? null, titel: "", links: 0 });
    if (pfad !== "/portal-notice") ergebnis.fehler.push({ art: "investor-in-der-anwendung", adresse: adr, text: pfad });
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

async function mitEigenerInstanz(ausgabe, lauf) {
  if (!process.env.DATABASE_URL) throw new Error("Ohne --basis braucht der Rundgang eine eigene, befüllte Demo-Datenbank in DATABASE_URL (siehe docs/link-rundgang.md).");
  const api = "apps/api";
  const web = "apps/web";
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

async function ladeSeiten() {
  const { SEITEN } = await import(pathToFileURL(resolve("apps/web/src/sitemap.ts")).href);
  return SEITEN;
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
  const seiten = await ladeSeiten();
  const lauf = (basis) => pruefeLinks({ basis, ausgabe, seiten, rollen, streng });
  try {
    const basis = argument("--basis");
    await (basis ? lauf(basis) : mitEigenerInstanz(ausgabe, lauf));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
