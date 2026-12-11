/** Gemeinsamer Satz für Berichte und Belege. Die Daten stehen als Typst-Literal vor der Vorlage. */
// Die Typst-Quelle enthält das Zeichen auch bei einem eigenen Schriftenordner.
const ZEICHEN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Carraway">
  <path d="M54.034 15.609A25.5 25.5 0 1 0 54.034 48.391" fill="none" stroke="#18211d" stroke-width="6"/>
  <path d="M45.608 22.68A14.5 14.5 0 1 0 45.608 41.32" fill="none" stroke="#18211d" stroke-width="6"/>
  <circle cx="34.5" cy="32" r="6.5" fill="#096d69"/>
</svg>`;

const GRUNDLAGE = String.raw`
#let basalt = rgb("#18211d")
#let diagramm-ink = rgb("#0a0b0d")
#let diagramm-grau = rgb("#575c64")
#let diagramm-linie = rgb("#d8d5ce")
#let kalk = rgb("#edf3ec")
#let messing = rgb("#a38b59")
#let grau = rgb("#505e56")
#let linie = rgb("#d3d9d3")
#let u = 8pt
#let mono = "IBM Plex Mono"
#let anzeige = "Instrument Sans"

// Wörter eines Textes, an denen umbrochen werden darf (geschützte Leerzeichen verbinden), die längsten zuerst.
#let lange-woerter(x) = if type(x) == str {
  let w = x.split(" ").filter(s => s != "").sorted(key: s => -s.clusters().len())
  if w.len() == 0 { ("",) } else { w.slice(0, calc.min(5, w.len())) }
} else { (x,) }

// Setzt x im größten Grad aus stufen, bei dem es in breite passt: ab einzeilig-ab in einer Zeile, sonst bis
// mehrzeilig-bis so, dass jedes Wort in die Breite passt (Umbruch an Leerzeichen). Passt nichts, wird der kleinste
// Grad auf die Breite verkleinert. So bleibt jeder Inhalt in seinem Rahmen, auch bei langen Beträgen und Namen.
#let passend(x, satz, stufen, breite, einzeilig-ab: none, mehrzeilig-bis: none) = {
  let w(g, y) = measure(satz(g, y)).width
  if einzeilig-ab != none {
    let g = stufen.find(g => g >= einzeilig-ab and w(g, x) <= breite)
    if g != none { return satz(g, x) }
  }
  let woerter = lange-woerter(x)
  let kandidaten = if mehrzeilig-bis == none { stufen } else { stufen.filter(g => g <= mehrzeilig-bis) }
  let g = kandidaten.find(g => woerter.all(y => w(g, y) <= breite))
  if g != none { return satz(g, x) }
  let g = stufen.last()
  let natur = calc.max(..woerter.map(y => w(g, y)))
  let f = breite / natur * 100%
  scale(x: f, y: f, reflow: true, block(width: natur, satz(g, x)))
}

#set document(title: data.titel, author: "Carraway")
#set text(font: anzeige, size: 9pt, fill: basalt, lang: data.sprache, region: if data.sprache == "de" { "DE" } else { "GB" })
#set par(leading: 0.6em)
#set page(
  paper: "a4",
  margin: (x: 6 * u, top: 10 * u, bottom: 8 * u),
  header-ascent: 2 * u,
  footer-descent: 1 * u,
  fill: white,
  background: if data.entwurf { place(center + horizon, rotate(-35deg, text(font: anzeige, weight: 700, size: 120pt, fill: basalt.transparentize(94%), tracking: 0.05em, data.t.wasserzeichen))) } else { none },
  header: [
    #grid(
      columns: (auto, 1fr),
      column-gutter: 2 * u,
      align: (left + horizon, right + horizon),
      if data.at("briefkopf", default: none) != none {
        // Briefkopf des Fonds (Mitteilungen): Name und Anschrift statt der Produktmarke.
        stack(spacing: 2pt,
          text(font: anzeige, weight: 650, size: 11pt, tracking: -0.02em, data.briefkopf.name),
          ..data.briefkopf.zeilen.map(z => text(size: 7pt, fill: grau, z)),
        )
      } else {
        grid(columns: (auto, auto), column-gutter: 4pt, align: horizon,
          image(bytes(${JSON.stringify(ZEICHEN)}), format: "svg", width: 16pt),
          text(font: anzeige, weight: 650, size: 11pt, tracking: -0.02em)[Carraway],
        )
      },
      // Lange Kopfzeilen (z. B. Dateinamen) brechen um oder werden kleiner, statt in die Marke zu laufen.
      layout(g => passend(data.kopf, (s, y) => text(font: mono, size: s, fill: grau, tracking: 0.1em, upper(y)), (7pt, 6.5pt, 6pt), g.width)),
    )
    #v(0.5 * u)
    #line(length: 100%, stroke: 2pt + messing)
  ],
  footer: context [
    #line(length: 100%, stroke: 0.5pt + linie)
    #v(0.5 * u)
    #set text(font: mono, size: 7pt, fill: grau)
    #grid(
      columns: (1fr, auto),
      [#if data.entwurf [#data.t.wasserzeichen] else [#data.t.freigegeben] · #data.t.stichtag #data.stichtag · #data.t.wissensstand #data.wissensstand],
      [#data.t.seite #counter(page).display() #data.t.von #counter(page).final().first()],
    )
  ],
)

#let beschriftung(x) = text(font: mono, size: 6.5pt, tracking: 0.12em, fill: grau, upper(x))

#let abschnitt(titel, ebene: none) = {
  v(1 * u)
  let zeile = text(font: anzeige, weight: 700, size: 13pt)[#titel]
  if ebene == none { zeile } else { heading(level: ebene, zeile) }
  v(0.5 * u)
}

// Großer Titel (Fonds, Unternehmen): Der Grad sinkt, bis das längste Wort in die Zeile passt.
#let titelzeile(x, groesse, sperrung: -0.01em) = layout(g => passend(x, (s, y) => text(font: anzeige, weight: 700, size: s, tracking: sperrung, upper(y)), (1, 0.85, 0.7, 0.6, 0.5).map(f => f * groesse), g.width))

// Kachel mit Beschriftung und Wert. Lange Werte werden schrittweise kleiner gesetzt (Beträge bleiben in einer Zeile),
// leise Werte (Status statt Zahl, z. B. „nicht definiert“) stehen kleiner und gedämpft. hoehe gleicht Kacheln einer Reihe an.
#let kachel(label, wert, hinweis: none, dunkel: false, leise: false, hoehe: auto) = block(
  fill: if dunkel { rgb("#163b33") } else { kalk },
  radius: 4pt,
  inset: (x: 1.5 * u, y: 2 * u),
  width: 100%,
  height: hoehe,
  breakable: false,
  layout(g => {
    let gedaempft = if dunkel { rgb("#b9cfc4") } else { grau }
    set text(fill: if dunkel { rgb("#eef3ee") } else { basalt })
    passend(label, (s, y) => text(font: mono, size: s, tracking: 0.12em, fill: gedaempft, upper(y)), (6.5pt, 6pt, 5.5pt), g.width)
    v(0.5 * u)
    // Mit fester Höhe steht der Wert unten: Die Werte einer Reihe teilen sich die Grundlinie.
    if hoehe != auto { v(1fr) }
    if leise {
      passend(wert, (s, y) => text(font: anzeige, size: s, fill: gedaempft, y), (10pt, 9pt, 8pt), g.width, einzeilig-ab: 8pt)
    } else {
      passend(wert, (s, y) => text(font: anzeige, weight: 700, size: s, y), (16pt, 14pt, 12pt, 11pt, 10pt, 9pt), g.width, einzeilig-ab: 11pt, mehrzeilig-bis: 12pt)
    }
    if hinweis != none {
      linebreak()
      text(size: 7pt, fill: gedaempft)[#hinweis]
    }
  }),
)

// Kacheln in Reihen zu je spalten; die Kacheln einer Reihe sind gleich hoch (die höchste gibt das Maß).
// Einträge: (label: …, wert: …) mit optional hinweis, dunkel und leise.
#let kacheln(spalten, ..eintraege) = layout(g => {
  let breite = (g.width - (spalten - 1) * u) / spalten
  let karte(e, hoehe: auto) = kachel(e.label, e.wert, hinweis: e.at("hinweis", default: none), dunkel: e.at("dunkel", default: false), leise: e.at("leise", default: false), hoehe: hoehe)
  grid(
    columns: (1fr,) * spalten,
    column-gutter: u,
    row-gutter: u,
    ..eintraege.pos().chunks(spalten).map(reihe => {
      let h = calc.max(..reihe.map(e => measure(width: breite, karte(e)).height))
      reihe.map(e => karte(e, hoehe: h))
    }).flatten(),
  )
})

#let ausrichtung-aus(a) = a.map(x => if x == "right" { right } else { left })

// Tabelle mit Spalten aus den Daten; optional ist die letzte Zeile eine Summenzeile (fett, mit Linie darüber).
// breiten: Gewicht einer Bruchspalte oder none (Breite nach Inhalt). Die Spaltenbreiten werden vorab gemessen:
// Beträge (rechtsbündig) brechen nicht um und bekommen ihre volle Breite, Textspalten mindestens ihr längstes Wort.
// Reicht der Platz nicht, wird die Tabelle schrittweise kleiner gesetzt, zuletzt brechen Beträge vor der Währung um.
#let tabelle2(kopf, zeilen, ausrichtung, breiten, summe: false) = layout(g => {
  let ausr = ausrichtung-aus(ausrichtung)
  let n = zeilen.len()
  let innen = 0.5 * u // Innenabstand bei Grad 1; wächst und schrumpft mit dem Grad
  let stil(fett) = if fett { "bold" } else { "regular" }
  let zelle(c, i, fett, f) = if ausr.at(i) == right { text(font: mono, size: 7.5pt * f, weight: stil(fett), c) } else { text(size: 8pt * f, weight: stil(fett), c) }
  let kopfzelle(k, f) = text(font: mono, size: 6.5pt * f, tracking: 0.12em, fill: grau, upper(k))
  let breite(x) = measure(x).width
  let umbrochen(c) = if type(c) == str { c.replace("\u{a0}", " ") } else { c }
  // Zahl mit höchstens einer Einheit dahinter (Betrag, Prozent, „1.234 TEUR“): bricht nicht um.
  let zahlartig(c) = type(c) == str and {
    let teile = c.split(" ")
    let vorn = if teile.len() > 1 { teile.slice(0, -1).join(" ") } else { teile.first() }
    vorn.match(regex("\\p{L}")) == none or teile.len() == 1 and c.match(regex("\\d")) != none
  }

  // Spaltenbreiten für Grad f; kappen begrenzt Textspalten nach Inhalt, umbruch erlaubt Umbruch in Beträgen.
  let plan(f, kappen, umbruch) = {
    let feste = ()
    let brueche = ()
    for i in range(kopf.len()) {
      let zellen = zeilen.enumerate().map(((r, z)) => (if umbruch { umbrochen(z.at(i)) } else { z.at(i) }, summe and r == n - 1))
      let kopf-wort = calc.max(..lange-woerter(kopf.at(i)).map(w => breite(kopfzelle(w, f))))
      let kopf-natur = breite(kopfzelle(kopf.at(i), f))
      let natur = calc.max(0pt, ..zellen.map(((c, fett)) => breite(zelle(c, i, fett, f))))
      let wort = calc.max(kopf-wort, ..zellen.map(((c, fett)) => calc.max(..lange-woerter(c).map(w => breite(zelle(w, i, fett, f))))))
      let ziffern = ausr.at(i) == right
      // Rechtsbündige Zahlen bleiben ganz; Text in solchen Spalten darf an Leerzeichen umbrechen.
      let mindest = if ziffern and not umbruch {
        calc.max(kopf-wort, ..zellen.map(((c, fett)) => if zahlartig(c) { breite(zelle(c, i, fett, f)) } else { calc.max(..lange-woerter(c).map(w => breite(zelle(w, i, fett, f)))) }))
      } else { wort }
      if breiten.at(i) == none {
        let w = if ziffern { mindest } else if kappen { calc.min(calc.max(natur, kopf-natur), calc.max(wort, 15 * u)) } else { calc.max(natur, kopf-natur) }
        feste.push((i, w + 2 * innen * f))
      } else {
        brueche.push((i, breiten.at(i), mindest + 2 * innen * f))
      }
    }
    let rest = g.width - feste.map(((_, w)) => w).sum(default: 0pt)
    let bedarf = g.width - rest + brueche.map(((_, _, m)) => m).sum(default: 0pt)
    if bedarf > g.width + 0.01pt {
      // Passt nicht: alle Spalten im Mindestmaß; der Aufrufer verkleinert dann die ganze Tabelle.
      let alle = (..feste, ..brueche.map(((i, _, m)) => (i, m)))
      return (spalten: range(kopf.len()).map(i => alle.find(((j, _)) => j == i).at(1)), f: f, umbruch: umbruch, passt: false, bedarf: bedarf)
    }
    // Bruchspalten nach Gewicht; eine Spalte, deren Anteil unter ihrem Mindestmaß läge, bekommt das Mindestmaß.
    let offen = brueche
    let fest-br = ()
    let weiter = true
    while weiter {
      let summe-g = offen.map(((_, gw, _)) => gw).sum(default: 0)
      let zu-schmal = offen.filter(((_, gw, m)) => m > rest * gw / summe-g)
      weiter = zu-schmal.len() > 0 and summe-g > 0
      if weiter {
        for (i, _, m) in zu-schmal { fest-br.push((i, m)); rest -= m }
        offen = offen.filter(((i, _, _)) => zu-schmal.all(((j, _, _)) => j != i))
      }
    }
    let spalten = range(kopf.len()).map(i => {
      let fest = (..feste, ..fest-br).find(((j, _)) => j == i)
      if fest != none { fest.at(1) } else { offen.find(((j, _, _)) => j == i).at(1) * 1fr }
    })
    (spalten: spalten, f: f, umbruch: umbruch, passt: true, bedarf: bedarf)
  }

  let varianten = ((1, false, false), (1, true, false), (0.9, true, false), (0.8, true, false), (0.7, true, false), (0.7, true, true))
  let wahl = none
  for (f, kappen, umbruch) in varianten {
    if wahl == none or not wahl.passt { wahl = plan(f, kappen, umbruch) }
  }
  // Immer noch zu breit: Grad im Verhältnis verkleinern (die Breiten wachsen linear mit dem Grad), damit die Tabelle
  // eine gewöhnliche, über Seiten umbrechende Tabelle bleibt.
  for _ in range(3) {
    if not wahl.passt { wahl = plan(wahl.f * g.width / wahl.bedarf * 0.995, true, true) }
  }

  // Kein Verkleinern der ganzen Tabelle (scale): verkleinerte Inhalte brechen nicht über Seiten um.
  table(
    columns: wahl.spalten,
    align: (col, row) => ausr.at(col),
    inset: (x: innen * wahl.f, y: innen * wahl.f),
    stroke: (x, y) => if y == 0 { (bottom: 0.75pt + basalt) } else if summe and y == n { (top: 0.75pt + basalt, bottom: 0.5pt + linie) } else { (bottom: 0.5pt + linie) },
    table.header(..kopf.map(k => kopfzelle(k, wahl.f))),
    ..zeilen.enumerate().map(((r, z)) => z.enumerate().map(((i, c)) => zelle(if wahl.umbruch { umbrochen(c) } else { c }, i, summe and r == n - 1, wahl.f))).flatten(),
  )
})

// Tabelle mit Ausrichtung als Werte (left/right) und Spalten als auto/1fr; gesetzt wie tabelle2.
#let tabelle(kopf, zeilen, ausrichtung, spalten) = tabelle2(kopf, zeilen, ausrichtung.map(a => if a == right { "right" } else { "left" }), spalten.map(s => if s == auto { none } else { s / 1fr }))

#let absaetze(liste) = for a in liste [#a #parbreak()]

#let balken(werte, hoehe: 12 * u) = {
  if werte.len() == 0 { return }
  let m = calc.max(..werte.map(w => w.v))
  grid(
    columns: werte.map(_ => 1fr),
    column-gutter: 0.5 * u,
    ..werte.map(w => block(height: hoehe + 5 * u, width: 100%, align(bottom + center, stack(
      dir: ttb,
      spacing: 3pt,
      text(font: mono, size: 6pt, fill: grau)[#w.beschriftung],
      rect(width: 100%, height: if m > 0 { calc.max(1pt, hoehe * w.v / m) } else { 1pt }, fill: if w.letzte { diagramm-ink } else { rgb("#9a9ea5") }),
      text(font: mono, size: 6pt, fill: grau)[#w.etikett],
    )))),
  )
}

#let herkunftsliste(eintraege) = for e in eintraege {
  block(breakable: false, width: 100%, inset: (y: 0.5 * u), stroke: (bottom: 0.5pt + linie), {
    grid(
      columns: (1fr, auto),
      text(font: anzeige, weight: 700, size: 10pt)[#e.name],
      text(font: mono, size: 9pt)[#e.wert],
    )
    v(0.25 * u)
    for s in e.schritte {
      grid(
        columns: (1.5 * u, 1fr, auto),
        text(font: mono, size: 7.5pt, fill: grau)[#s.zeichen],
        text(size: 8pt)[#s.bezeichnung],
        text(font: mono, size: 7.5pt)[#s.wert],
      )
    }
  })
}
`;

export const QUARTALSBERICHT = String.raw`
#titelzeile(data.organisation, 26pt)
#text(size: 10pt, fill: grau)[#data.untertitel]
#v(2 * u)
#kacheln(3, ..data.kacheln)
#let sektionen = (
  bewertungsverlauf: () => [
    #abschnitt(data.t.quartalsbericht.bewertungsverlauf)
    #if data.balken.len() == 0 [#text(fill: grau)[#data.t.quartalsbericht.keinVerlauf]] else [#balken(data.balken)]
  ],
  vorgaenge: () => [
    #abschnitt(data.vorgaengeTitel)
    #if data.vorgaenge.len() == 0 [#text(fill: grau)[#data.t.quartalsbericht.keineVorgaenge]] else [
      #tabelle(data.vorgaengeKopf, data.vorgaenge, (left, left, right, left), (auto, auto, auto, 1fr))
      #if data.weitere != "" [#text(size: 7.5pt, fill: grau)[#data.weitere]]
    ]
  ],
  unternehmenskennzahlen: () => [
    #abschnitt(data.t.quartalsbericht.unternehmenskennzahlen)
    #if data.unternehmenskennzahlen.len() == 0 [#text(fill: grau)[#data.t.quartalsbericht.keineUnternehmenskennzahlen]] else [
      #tabelle(data.unternehmenskennzahlenKopf, data.unternehmenskennzahlen, (left, left, right, right, right), (1fr, auto, auto, auto, auto))
      #text(size: 7pt, fill: grau)[#data.t.quartalsbericht.unternehmenskennzahlenHinweis]
    ]
  ],
)
#for k in data.abschnitte { sektionen.at(k)() }
#v(1fr)
#block(width: 100%, breakable: false, inset: (y: 1 * u), stroke: (top: 0.5pt + linie), {
  set text(size: 7pt, fill: grau)
  text(font: mono, size: 6.5pt, tracking: 0.12em)[#upper(data.t.quartalsbericht.herkunft)]
  linebreak()
  data.t.quartalsbericht.herkunftText
  linebreak()
  data.t.quartalsbericht.multipleRechnung + ": " + data.multipleRechnung
  linebreak()
  data.t.quartalsbericht.irrRechnung
})
`;

export const FONDSBERICHT = String.raw`
// Die Überschriften behalten die Abstände und Typografie der Vorlage.
#show heading: it => it.body

#v(6 * u)
#beschriftung(data.t.fondsbericht.titel)
#v(1 * u)
#heading(level: 1, titelzeile(data.fonds, 44pt, sperrung: -0.02em))
#v(1 * u)
#text(size: 13pt, fill: grau)[#data.untertitel]
#v(4 * u)
#kacheln(2,
  (label: data.t.stichtag, wert: data.stichtag),
  (label: data.t.wissensstand, wert: data.wissensstand),
  (label: data.t.kennzahlen.zeichnungskapital, wert: data.zeichnungskapital),
  (label: data.t.fondsbericht.anzahlBeteiligungen, wert: data.anzahlBeteiligungen),
)
#v(4 * u)
#if data.entwurf [#text(size: 9pt, fill: grau)[#data.t.entwurfHinweis]]
#pagebreak()

#let sektionen = (
  kennzahlen: () => [
    #abschnitt(data.t.fondsbericht.kennzahlen, ebene: 2)
    #kacheln(4, ..data.kacheln)
  ],
  portfolio: () => [
    #abschnitt(data.t.fondsbericht.portfolio, ebene: 2)
    #tabelle2(data.portfolioKopf, data.portfolio, data.portfolioAusrichtung, data.portfolioBreiten)
    #v(0.5 * u)
    #for h in data.portfolioHinweise [#text(size: 7pt, fill: grau)[#h] #linebreak()]
  ],
  realisierungen: () => [
    #abschnitt(data.t.fondsbericht.realisierungen, ebene: 2)
    #if data.realisierungen.len() == 0 [#text(fill: grau)[#data.t.fondsbericht.keineRealisierungen]] else [
      #tabelle(data.realisierungenKopf, data.realisierungen, (left, left, right, right, right), (1fr, auto, auto, auto, auto))
    ]
  ],
  herkunft: () => [
    #pagebreak(weak: true)
    #abschnitt(data.t.fondsbericht.herkunft, ebene: 2)
    #text(size: 8pt, fill: grau)[#data.t.fondsbericht.herkunftEinleitung]
    #v(1 * u)
    #herkunftsliste(data.herkunft)
  ],
)
#for k in data.abschnitte { sektionen.at(k)() }
`;

export const LP_BERICHT = String.raw`
#v(6 * u)
#beschriftung(data.t.lp.titel)
#v(1 * u)
#titelzeile(data.fonds, 44pt, sperrung: -0.02em)
#v(1 * u)
#text(size: 13pt, fill: grau)[#data.untertitel]
#v(4 * u)
#kacheln(2,
  (label: data.t.stichtag, wert: data.stichtag),
  (label: data.t.wissensstand, wert: data.wissensstand),
  (label: data.t.kennzahlen.zeichnungskapital, wert: data.zeichnungskapital),
  (label: data.t.fondsbericht.anzahlBeteiligungen, wert: data.anzahlBeteiligungen),
)
#v(4 * u)
#if data.entwurf [#text(size: 9pt, fill: grau)[#data.t.entwurfHinweis]]
#pagebreak()

#let freitext(k) = () => {
  let f = data.freitexte.at(k)
  if f.absaetze.len() > 0 or data.entwurf {
    abschnitt(f.titel)
    if f.absaetze.len() == 0 { text(fill: grau)[#data.t.lp.keinText] } else { absaetze(f.absaetze) }
  }
}

#let sektionen = (
  vorwort: freitext("vorwort"),
  marktumfeld: freitext("marktumfeld"),
  ausblick: freitext("ausblick"),
  kennzahlen: () => [
    #abschnitt(data.t.fondsbericht.kennzahlen)
    #kacheln(4, ..data.kacheln)
  ],
  kapitalkonten: () => [
    #abschnitt(data.t.lp.kapitalkonten)
    #text(size: 8pt, fill: grau)[#data.kapitalkontenHinweis]
    #v(0.5 * u)
    #if data.zahlungen.len() > 0 [#tabelle2(data.zahlungenKopf, data.zahlungen, ("left", "right", "right", "right", "right"), (1, none, none, none, none))]
    #tabelle2(data.kapitalkontenKopf, data.kapitalkonten, data.kapitalkontenAusrichtung, data.kapitalkontenBreiten, summe: data.kapitalkontenSumme)
  ],
  portfolio: () => [
    #abschnitt(data.t.fondsbericht.portfolio)
    #tabelle2(data.portfolioKopf, data.portfolio, data.portfolioAusrichtung, data.portfolioBreiten)
    #v(0.5 * u)
    #for h in data.portfolioHinweise [#text(size: 7pt, fill: grau)[#h] #linebreak()]
  ],
  realisierungen: () => [
    #abschnitt(data.t.fondsbericht.realisierungen)
    #if data.realisierungen.len() == 0 [#text(fill: grau)[#data.t.fondsbericht.keineRealisierungen]] else [
      #tabelle(data.realisierungenKopf, data.realisierungen, (left, left, right, right, right), (1fr, auto, auto, auto, auto))
    ]
  ],
  bewertung: () => [
    #abschnitt(data.t.lp.bewertung)
    #text(size: 8pt, fill: grau)[#data.t.lp.bewertungHinweis]
    #v(0.5 * u)
    #tabelle2(data.bewertungKopf, data.bewertung, data.bewertungAusrichtung, data.bewertungBreiten, summe: true)
  ],
  herkunft: () => [
    #pagebreak(weak: true)
    #abschnitt(data.t.fondsbericht.herkunft)
    #text(size: 8pt, fill: grau)[#data.t.fondsbericht.herkunftEinleitung]
    #v(1 * u)
    #herkunftsliste(data.herkunft)
  ],
)
#for k in data.abschnitte { sektionen.at(k)() }
`;

export const LISTE = String.raw`
#set page(flipped: true)
#beschriftung(data.kopf)
#v(0.5 * u)
#text(font: anzeige, weight: 700, size: 26pt, tracking: -0.01em)[#upper(data.titelText)]
#linebreak()
#text(size: 10pt, fill: grau)[#data.untertitel]
#v(1 * u)
#kacheln(3,
  (label: data.t.fonds, wert: data.fonds),
  (label: data.t.stichtag, wert: data.stichtag),
  (label: data.t.betraegeIn, wert: data.einheit),
)
#v(1 * u)
#if data.zeilen.len() == 0 [#text(fill: grau)[#data.keine]] else [
  #tabelle2(data.spaltenKopf, data.zeilen, data.ausrichtung, data.breiten, summe: true)
  #v(0.5 * u)
  #for h in data.hinweise [#text(size: 7pt, fill: grau)[#h] #linebreak()]
]
`;

export const GREMIENVORLAGE = String.raw`
#beschriftung(data.t.gremien.titel)
#v(0.5 * u)
#text(font: anzeige, weight: 700, size: 26pt, tracking: -0.01em)[#upper(data.t.gremien.titel)]
#linebreak()
#text(size: 10pt, fill: grau)[#data.untertitel]
#v(1 * u)
#kacheln(2,
  (label: data.t.gremien.anzahl, wert: data.anzahl),
  (label: data.t.stichtag, wert: data.stichtag),
)
#v(1 * u)

#let sektionen = (
  deals: () => [
    #if data.deals.len() == 0 [#text(fill: grau)[#data.t.gremien.keineDeals]]
    #for d in data.deals {
      block(breakable: false, width: 100%, fill: kalk, radius: 4pt, inset: 2 * u, below: u, {
        grid(
          columns: (1fr, auto),
          text(font: anzeige, weight: 700, size: 12pt)[#d.titel],
          text(font: mono, size: 8pt)[#d.ticket],
        )
        v(0.25 * u)
        beschriftung(data.t.gremien.eckdaten)
        v(0.25 * u)
        grid(columns: (auto, 1fr, auto, 1fr), column-gutter: u, row-gutter: 0.25 * u,
          ..d.eckdaten.map(e => (text(size: 7pt, fill: grau)[#e.at(0)], text(size: 8pt)[#e.at(1)])).flatten())
        v(0.5 * u)
        beschriftung(data.t.gremien.beschlussvorschlag)
        v(0.25 * u)
        if d.vorschlag == none {
          text(size: 8pt, fill: grau)[#data.t.gremien.keinVorschlag]
        } else {
          text(size: 8pt)[#d.vorschlag.text]
          if d.vorschlag.hinweis != "" { linebreak(); text(size: 7pt, fill: grau)[#d.vorschlag.hinweis] }
        }
        v(0.5 * u)
        beschriftung(data.t.gremien.beschluesse)
        v(0.25 * u)
        if d.beschluesse.len() == 0 {
          text(size: 8pt, fill: grau)[#data.t.gremien.keinBeschluss]
        } else {
          for b in d.beschluesse {
            text(size: 8pt)[#b.text]
            linebreak()
          }
        }
        v(0.5 * u)
        beschriftung(data.t.gremien.aktivitaeten)
        v(0.25 * u)
        if d.aktivitaeten.len() == 0 {
          text(size: 8pt, fill: grau)[#data.t.gremien.keineAktivitaeten]
        } else {
          for a in d.aktivitaeten {
            text(size: 8pt)[#a]
            linebreak()
          }
          if d.weitere != "" { text(size: 7pt, fill: grau)[#d.weitere] }
        }
      })
    }
  ],
  beschluesse: () => [
    #abschnitt(data.zeitraumTitel)
    #if data.beschluesse.len() == 0 [#text(fill: grau)[#data.t.gremien.keineBeschluesseImZeitraum]] else [
      #tabelle2(data.beschluesseKopf, data.beschluesse, data.beschluesseAusrichtung, data.beschluesseBreiten)
    ]
  ],
)
#for k in data.abschnitte { sektionen.at(k)() }
`;

export const PAI_ERKLAERUNG = String.raw`
#set page(flipped: true)
#beschriftung(data.kopf)
#v(0.5 * u)
#text(font: anzeige, weight: 700, size: 20pt, tracking: -0.01em)[#upper(data.titelText)]
#linebreak()
#text(size: 10pt, fill: grau)[#data.untertitel]
#v(1 * u)
#kacheln(4,
  (label: data.t.fonds, wert: data.fonds),
  (label: data.t.pai.berichtsjahr, wert: data.jahr),
  (label: data.t.pai.einordnung, wert: data.einordnung),
  (label: data.t.pai.katalog, wert: data.katalog),
)
#v(0.5 * u)
#if data.entwurf [#text(size: 8pt, fill: grau)[#data.t.pai.hinweisEntwurf]]

#let sektionen = (
  vorbemerkung: () => [
    #abschnitt(data.t.pai.vorbemerkung)
    #if data.vorbemerkung.len() == 0 [#text(fill: grau)[#data.t.pai.keinText]] else [#absaetze(data.vorbemerkung)]
  ],
  tabelle: () => [
    #for g in data.gruppen [
      #abschnitt(g.titel)
      #tabelle2(data.tabellenKopf, g.zeilen, data.ausrichtung, data.breiten)
    ]
    #v(0.5 * u)
    #text(size: 7.5pt, fill: grau)[#data.t.pai.hinweisBerechnung #data.t.pai.hinweisAbdeckung]
  ],
  befunde: () => [
    #abschnitt(data.t.pai.befunde)
    #if data.befunde.len() == 0 [#text(fill: grau)[#data.t.pai.keineBefunde]] else [
      #for b in data.befunde [#text(size: 8pt)[• #b] #linebreak()]
    ]
  ],
  herkunft: () => [
    #pagebreak(weak: true)
    #abschnitt(data.t.pai.herkunft)
    #herkunftsliste(data.herkunft)
  ],
)
#for k in data.abschnitte { sektionen.at(k)() }
`;

export const MIT_GRUNDLAGE = (vorlage: string) => `${GRUNDLAGE}\n${vorlage}`;
