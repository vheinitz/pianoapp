"use strict";
/* Seite KI: Prompt erzeugen → in eine beliebige KI einfügen → JSON-Antwort einlesen
   → prüfen → Vorschläge einzeln annehmen → die App setzt sie ohne KI um.

   Auftrag des Auftraggebers (2026-12-03): „Die app bildet nur ein Prompt an KI.
   diesen Prompt kann ma per c&p in chatgpt o.ä. eingeben. Dieser prompt
   beschreibt worum es geht wie man die daten interpretiert und json format für
   die antwort, dann enthält die Daten (fehlerstatistik, lernfortschritt, etc).
   KI macht einen lehrvorschlag, übungen, einschätzungen usw und übergibt im
   definierten json format zurück. Die App importiert es und setzt um aber schon
   programtechnisch ohne ki.“ – erprobt in RoboCode und einem Vokabeltrainer.
   Transport: Kopieren/Einfügen; am PC zusätzlich ein Link chatgpt.com/?q=…
   (nur solange die URL kurz genug ist); auf dem Handy „Teilen“ an die KI-App
   und später Einlesen aus der Zwischenablage.

   Die App schickt nichts selbst ins Internet; der Name der/des Lernenden steht
   nicht im Prompt. Antwortformat: "pianoapp.ki/1" (siehe SCHEMA unten); jede
   Übung wird gegen das Stück geprüft (gibt es die Takte, ist sie spielbar).
*/
const KI = (() => {
  const box = el.seiteKi;
  const FORMAT = "pianoapp.ki/1";
  const TYPEN = {
    takte:        "Takte des Stücks üben (Schleife, Tempo, Hand)",
    artikulation: "Takte des Stücks mit vorgegebener Artikulation (legato/staccato) üben",
    tonleiter:    "Tonleiter (erzeugt)",
    arpeggio:     "gebrochener Akkord / Arpeggio (erzeugt)",
    akkordfolge:  "Akkordfolge als Griffe (erzeugt)",
    rhythmus:     "Rhythmusmuster auf einem Ton (erzeugt)",
    toene:        "freie Tonfolge, z. B. ein Sprung oder ein Lauf in Rhythmusvarianten (erzeugt)",
  };
  const css = document.createElement("style");
  css.textContent = `
    #seiteKi textarea { width:100%; box-sizing:border-box; background:#111; color:#ddd; border:1px solid #444; border-radius:6px; font:12px/1.4 monospace; padding:8px; }
    #seiteKi .ue { border-left:3px solid #555; padding:6px 10px; margin:6px 0; background:#1c1c1c; border-radius:0 6px 6px 0; }
    #seiteKi .ue.ok { border-color:#338ced; } #seiteKi .ue.an { border-color:#4caf50; } #seiteKi .ue.ab { opacity:.5; } #seiteKi .ue.fehler { border-color:#c0392b; }
    #seiteKi .ue .t { font-weight:600; } #seiteKi .warn { color:#e8a33c; font-size:12px; }`;
  document.head.append(css);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  /* ------------------------------------------------------------ Prompt */
  const EN = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  const EN_B = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const ton = (p, flats) => (flats ? EN_B : EN)[p % 12] + (Math.floor(p / 12) - 1);
  const zahl = x => +x.toFixed(3);
  /* Notentext kompakt: je Takt und Hand Einsätze „Ton(Dauer in Vierteln)“, Akkorde in [ ] */
  function notentext(song, maxTakte) {
    const flats = (song.fifths || 0) < 0, zeilen = [];
    const N = Math.min(song.measures.length - 1, maxTakte);
    for (let mi = 0; mi < N; mi++) {
      const m = song.measures[mi], teile = [];
      song.groups.forEach((g, gi) => {
        const ns = song.notes.filter(n => n.mi === mi && n.g === gi);
        if (!ns.length) return;
        const on = [];
        for (const n of ns) { const o = on[on.length - 1]; if (o && Math.abs(n.q - o.q) < 1 / 96) o.ns.push(n); else on.push({ q: n.q, rel: n.rel, ns: [n] }); }
        teile.push((gi === 0 ? "R" : gi === 1 ? "L" : g.name) + ": " + on.map(o => {
          const d = zahl(Math.max(...o.ns.map(n => n.q1 - n.q)));
          const t = o.ns.map(n => ton(n.pitch, flats)).join(" ");
          return `${zahl(o.rel)}:${o.ns.length > 1 ? "[" + t + "]" : t}/${d}`;
        }).join(" "));
      });
      zeilen.push(`T${mi + 1} (${m.num}/${m.den})  ` + (teile.join("  |  ") || "Pause"));
    }
    return { text: zeilen.join("\n"), gekuerzt: N < song.measures.length - 1 };
  }
  function daten(song) {
    const ph = Tutor.phrasen(), d = Lerner.daten(), sb = Analyse.steckbrief(song, ph), E = Lerner.einstellungen();
    const gemessen = d.versuche.filter(v => v.ergebnis && v.ergebnis.zaehler && v.modus !== "finden");
    const sum = {}; for (const v of gemessen) for (const [k, n] of Object.entries(v.ergebnis.zaehler)) sum[k] = (sum[k] || 0) + n;
    const proTakt = {};
    for (const n of song.notes) { const s = d.noten[n.k]; if (!s) continue; const t = proTakt[n.mi + 1] || (proTakt[n.mi + 1] = { gespielt: 0, fehler: 0, arten: {} });
      t.gespielt += s.n; t.fehler += s.n - s.ok; for (const [k, c] of Object.entries(s.f)) t.arten[k] = (t.arten[k] || 0) + c; }
    const wieder = song.notes.filter(n => d.noten[n.k] && d.noten[n.k].fs.length >= 2).slice(0, 30)
      .map(n => ({ takt: n.mi + 1, hand: song.groups[n.g].name, ton: ton(n.pitch, (song.fifths || 0) < 0), fehler: d.noten[n.k].f, sitzungen: d.noten[n.k].fs.length, letzte: d.noten[n.k].zuletzt.join("") }));
    const st = new Map(sb.schwierigkeit.map(s => [s.pid, s.stufe]));
    return {
      stueck: { titel: Lerner.titel(), tonart: sb.tonart, takt: sb.takte, tempo_bpm: sb.tempo, takte: sb.taktanzahl, dauer_s: sb.dauerS, haende: sb.haende },
      steckbrief: { akkorde: sb.akkorde.slice(0, 15).map(a => ({ name: a.name, anzahl: a.anzahl, erster_takt: a.takt })), akkordwechsel: sb.akkordwechsel.slice(0, 10),
        spruenge: sb.spruenge.slice(0, 20).map(s => ({ takt: s.takt, hand: song.groups[s.g].name })), schnelle_laeufe: sb.laeufe.slice(0, 20).map(l => ({ takte: [l.takt0, l.takt1], hand: song.groups[l.g].name, noten: l.noten })),
        rhythmus: sb.rhythmus, haende_unabhaengig_takte: sb.unabhaengig },
      phrasen: ph.map(p => { const P = Lerner.phrase(p.pid); return { nr: p.i + 1, takte: [p.takt0, p.takt1], schwierigkeit_1_5: st.get(p.pid), stufe: P.stufe, stufe_name: Lerner.STUFEN[P.stufe], tempo_prozent: Math.round(P.tempo),
        versuche: gemessen.filter(v => v.phrase === p.pid).length, sauber: gemessen.filter(v => v.phrase === p.pid && v.ergebnis.sauber).length }; }),
      lernstand: { lernweg: d.plan.weg, sitzungen: new Set(d.versuche.map(v => v.sitzung)).size, versuche: d.versuche.length, zuletzt_geuebt: d.zuletzt,
        eingabe: Geraete.midiOk() ? "USB-MIDI-Klavier" : Geraete.mikOk() ? "Mikrofon (akustisches Klavier)" : "unbekannt" },
      fehler_summe: sum, fehler_je_takt: proTakt, wiederkehrende_fehler: wieder,
      letzte_versuche: d.versuche.slice(-25).map(v => ({ takte: v.takte, rolle: v.rolle, hilfe: v.hilfe, tempo: v.tempo, hand: v.hand, ergebnis: v.ergebnis })),
      tutor_einstellungen: { toleranz_anteil_schlag: E.toleranz.slice(1), mindesttempo_prozent: E.tempoZiel.slice(1) },
    };
  }
  const SCHEMA = `{
  "format": "${FORMAT}",
  "einschaetzung": "3–8 Sätze: Charakter und Anforderungen des Stücks, Stand der/des Lernenden, worauf es jetzt ankommt",
  "lernweg": "reihe | schwer | rueck | ki   (ki = Reihenfolge nach deinen schwerpunkte)",
  "schwerpunkte": [ { "takte": [5, 8], "hand": "rechts | links | beide", "grund": "warum diese Stelle", "prioritaet": 1 } ],
  "uebungen": [
    { "id": "u1", "typ": "takte", "titel": "kurz", "zweck": "was sie bewirkt", "takte": [5, 6], "hand": "rechts", "tempo_prozent": 60, "wiederholungen": 4 },
    { "id": "u2", "typ": "artikulation", "titel": "…", "zweck": "…", "takte": [1, 4], "hand": "beide", "art": "legato | staccato", "tempo_prozent": 70, "wiederholungen": 3 },
    { "id": "u3", "typ": "tonleiter", "titel": "…", "zweck": "…", "grundton": "G", "geschlecht": "dur | moll", "oktaven": 1, "hand": "rechts | links | beide", "tempo_bpm": 60, "wiederholungen": 3 },
    { "id": "u4", "typ": "arpeggio", "titel": "…", "zweck": "…", "akkord": "Am", "oktaven": 1, "hand": "rechts", "tempo_bpm": 60, "wiederholungen": 3 },
    { "id": "u5", "typ": "akkordfolge", "titel": "…", "zweck": "…", "akkorde": ["C", "G", "Am", "F"], "hand": "links", "lage": "C3", "schlaege_je_akkord": 2, "tempo_bpm": 60, "wiederholungen": 3 },
    { "id": "u6", "typ": "rhythmus", "titel": "…", "zweck": "…", "muster": [1, 0.5, 0.5, 1, 1], "ton": "C4", "hand": "rechts", "tempo_bpm": 60, "wiederholungen": 4 },
    { "id": "u7", "typ": "toene", "titel": "…", "zweck": "…", "toene": ["C3", "C4+E4+G4", "-", "G2"], "dauern": [1, 1, 1, 1], "hand": "links", "tempo_bpm": 60, "wiederholungen": 4 }
  ],
  "hinweise": [ "kurze praktische Tipps (Fingersatz, Handhaltung, Zählen …)" ]
}`;
  function prompt(art, wunsch) {
    const song = S.song, nt = notentext(song, 160), D = daten(song);
    const aufgabe = art === "werk"
      ? `Analysiere das Stück, bevor (oder während) es geübt wird: Aufbau, schwierige Stellen und was sie schwierig macht, sinnvolle Reihenfolge zum Lernen, und vorbereitende Übungen (Tonleitern, Akkorde, Arpeggien, Rhythmen der Tonart und der vorkommenden Griffe) sowie gezielte Takt-Übungen.`
      : `Werte die Übe-Daten aus: Wo liegen die eigentlichen Probleme (wiederkehrende Fehler, Fehlerarten, Stellen), was ist die wahrscheinliche Ursache, wie sollte weiter geübt werden – mit konkreten, kurzen Übungen.`;
    return `Du bist eine erfahrene Klavierlehrerin bzw. ein erfahrener Klavierlehrer. Antworte auf Deutsch.

## Worum es geht
Eine Klavier-Übe-App (Web-App, offline) begleitet eine lernende Person beim Üben eines Stücks. Sie misst jeden Durchgang (Tonhöhe, Einsatzzeit, bei USB-Klavier auch Loslassen) und führt ein Lernermodell. Du bekommst unten den Notentext und die Daten. Deine Antwort wird von der App automatisch eingelesen und – nach Bestätigung durch die lernende Person – ohne KI umgesetzt. Darum muss sie exakt dem Format entsprechen.

## Deine Aufgabe
${aufgabe}${wunsch ? `\nWunsch der lernenden Person: ${wunsch}` : ""}

## Wie die Daten zu lesen sind
- Takte sind ab 1 gezählt. Notentext je Takt: "T5 (4/4)  R: 0:E4/0.5 0.5:[C4 E4 G4]/1  |  L: …" = Takt 5, rechte Hand: auf Schlag-Position 0 (in Vierteln ab Taktbeginn) E4 mit Dauer 0,5 Viertel (Achtel), auf 0,5 ein Akkord C4-E4-G4, ein Viertel lang. R = rechte, L = linke Hand. Tonnamen in englischer Schreibweise (B = deutsches H, Bb = deutsches B), C4 = eingestrichenes c (MIDI 60).
- Phrasen: Abschnitte, in denen geübt wird. "stufe" = Beherrschungsstufe 1 Kennenlernen, 2 Erarbeiten, 3 Sicher, 4 Gefestigt, 5 Beherrscht. "tempo_prozent" = aktuelles Übe-Tempo in % des Originaltempos.
- Fehlerklassen: sub = Substitution (falscher Ton statt des richtigen), aus = Auslassung, ein = Einfügung (zusätzlicher Ton), frueh/spaet = Einsatz zu früh/zu spät (Timing, relativ zum Schlag), dauer = Ton zu kurz gehalten, stock = Stockung (Fluss unterbrochen). sub und ein erkennt nur das USB-Klavier, nicht das Mikrofon.
- fehler_je_takt: gespielt = Anzahl gespielter Töne in diesem Takt über alle Versuche, fehler = davon mit Fehler. wiederkehrende_fehler: Note mit Fehlern in mindestens 2 Sitzungen; "letzte" = letzte Versuche an dieser Note (1 = richtig, 0 = Fehler).
- Nicht messbar sind: Fingersatz, Handhaltung, Klangqualität – darüber nur Vermutungen äußern und als solche kennzeichnen.
- Wenig oder keine Übe-Daten heißt: noch nicht geübt – dann nur aus dem Notentext urteilen.

## Antwortformat
Antworte NUR mit einem JSON-Objekt in einem \`\`\`json-Codeblock, ohne weiteren Text davor oder danach. Felder, die nicht passen, weglassen. Höchstens 8 Übungen, jede in 2–5 Minuten machbar. "takte" bei Übungen müssen im Stück existieren (1–${song.measures.length - 1}). Akkordnamen englisch: C, Cm, C7, Cmaj7, Cm7, Cdim, Caug, Csus4, Csus2, mit # oder b (z. B. F#m, Bb). Zulässige Übungstypen: ${Object.keys(TYPEN).join(", ")}.
${SCHEMA}

## Daten
\`\`\`json
${JSON.stringify(D, null, 1)}
\`\`\`

## Notentext${nt.gekuerzt ? " (gekürzt auf die ersten 160 Takte)" : ""}
\`\`\`
${nt.text}
\`\`\`
`;
  }

  /* ------------------------------------------------------------ Antwort prüfen */
  function jsonAus(text) {
    const m = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
    let s = m ? m[1] : text;
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a < 0 || b < a) throw new Error("kein JSON-Objekt gefunden");
    s = s.slice(a, b + 1).replace(/[“”]/g, '"');
    return JSON.parse(s);
  }
  const HAND = { rechts: [0], links: [1], beide: [0, 1] };
  const tonAus = t => { const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(String(t || "").trim()); if (!m) return null;
    return (+m[3] + 1) * 12 + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0); };
  /* Prüft eine Übung; → { fehler: [...], warn: [...], schritte? } (schritte = erzeugte Noten) */
  function pruefen(u, song) {
    const f = [], w = [], N = song.measures.length - 1;
    if (!TYPEN[u.typ]) { f.push(`unbekannter Typ „${u.typ}“`); return { fehler: f, warn: w }; }
    if (u.hand && !HAND[u.hand]) f.push(`Hand „${u.hand}“ unbekannt`);
    if (HAND[u.hand || "beide"].some(g => g >= song.groups.length) && (u.typ === "takte" || u.typ === "artikulation")) w.push("das Stück hat nur eine Hand – es wird diese geübt");
    const wdh = u.wiederholungen ?? 3; if (!(wdh >= 1 && wdh <= 20)) f.push("wiederholungen muss 1–20 sein");
    if (u.typ === "takte" || u.typ === "artikulation") {
      const t = u.takte;
      if (!Array.isArray(t) || t.length !== 2 || !(t[0] >= 1 && t[1] >= t[0] && t[1] <= N)) f.push(`Takte ${JSON.stringify(t)} gibt es nicht (Stück: 1–${N})`);
      const tp = u.tempo_prozent ?? 70; if (!(tp >= 20 && tp <= 150)) f.push("tempo_prozent muss 20–150 sein");
      if (u.typ === "artikulation" && !["legato", "staccato"].includes(u.art)) f.push("art muss legato oder staccato sein");
      return { fehler: f, warn: w };
    }
    const bpm = u.tempo_bpm ?? 60; if (!(bpm >= 20 && bpm <= 200)) f.push("tempo_bpm muss 20–200 sein");
    const hand = HAND[u.hand || "rechts"] || [0];
    const basis = { 0: 60, 1: 48 };
    let schritte = [];                                // [{ps: [{p, staff}], d}] d in Vierteln
    if (u.typ === "tonleiter") {
      const r = Analyse.akkordToene((u.grundton || "") + (u.geschlecht === "moll" ? "m" : ""), 0);
      if (!r) f.push(`Grundton „${u.grundton}“ unbekannt`);
      else {
        const okt = clamp(u.oktaven || 1, 1, 3), moll = u.geschlecht === "moll";
        const stufen = moll ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];   // natürliches Moll
        const auf = []; for (let o = 0; o < okt; o++) for (const s of stufen) auf.push(o * 12 + s); auf.push(okt * 12);
        const folge = auf.concat(auf.slice(0, -1).reverse());
        for (const x of folge) schritte.push({ ps: hand.map(g => ({ p: basis[g] - 12 * (g === 1 && okt > 1 ? 1 : 0) + ((r[0] % 12) + 12) % 12 - (((r[0] % 12) + 12) % 12 > 6 ? 12 : 0) + x, staff: g + 1 })), d: 1 });
      }
    } else if (u.typ === "arpeggio") {
      const r = Analyse.akkordToene(u.akkord, 0);
      if (!r) f.push(`Akkord „${u.akkord}“ unbekannt`);
      else {
        const okt = clamp(u.oktaven || 1, 1, 3), rel = r.map(p => p - r[0]), root = ((r[0] % 12) + 12) % 12, b = root > 6 ? root - 12 : root;
        const auf = []; for (let o = 0; o < okt; o++) for (const x of rel) auf.push(o * 12 + x); auf.push(okt * 12);
        const folge = auf.concat(auf.slice(0, -1).reverse());
        for (const x of folge) schritte.push({ ps: hand.map(g => ({ p: basis[g] + b + x, staff: g + 1 })), d: 0.5 });
      }
    } else if (u.typ === "akkordfolge") {
      if (!Array.isArray(u.akkorde) || !u.akkorde.length || u.akkorde.length > 16) f.push("akkorde: Liste mit 1–16 Akkorden");
      else {
        const lage = tonAus(u.lage) ?? (hand[0] === 1 ? 48 : 60), sch = clamp(u.schlaege_je_akkord || 2, 1, 4);
        let vor = null;
        for (const a of u.akkorde) {
          const t = Analyse.akkordToene(a, lage);
          if (!t) { f.push(`Akkord „${a}“ unbekannt`); continue; }
          // Stimmführung: Umkehrung mit der kleinsten Bewegung zum vorigen Griff
          let best = t;
          if (vor) { let bd = Infinity; for (let inv = 0; inv < t.length; inv++) for (const sh of [-12, 0]) {
            const c = t.map((p, i) => p + (i < inv ? 12 : 0) + sh).sort((x, y) => x - y);
            const dd = c.reduce((s, p, i) => s + Math.abs(p - (vor[i] ?? vor[vor.length - 1])), 0);
            if (dd < bd && c[0] >= lage - 7) { bd = dd; best = c; } } }
          vor = best;
          if (best[best.length - 1] - best[0] > 12) w.push(`${a}: Griff größer als eine Oktave`);
          schritte.push({ ps: best.map(p => ({ p, staff: (hand[0] ?? 0) + 1 })), d: sch });
        }
      }
    } else if (u.typ === "toene") {               // Töne "C4", Griffe "C4+E4+G4", Pause "-"; dauern in Vierteln, zyklisch
      if (!Array.isArray(u.toene) || !u.toene.length || u.toene.length > 64) f.push("toene: Liste mit 1–64 Tönen");
      else {
        const ds = Array.isArray(u.dauern) && u.dauern.length ? u.dauern : [1];
        if (ds.some(x => !(x > 0 && x <= 4))) f.push("dauern: Werte in Vierteln, 0 < d ≤ 4");
        u.toene.forEach((t, i) => {
          const ps = String(t).trim() === "-" ? [] : String(t).split("+").map(tonAus);
          if (ps.some(p => p === null)) { f.push(`Ton „${t}“ unbekannt`); return; }
          const st = p => u.hand === "links" ? 2 : u.hand === "beide" ? (p < 60 ? 2 : 1) : 1;
          schritte.push({ ps: ps.map(p => ({ p, staff: st(p) })), d: ds[i % ds.length] });
        });
      }
    } else if (u.typ === "rhythmus") {
      const p = tonAus(u.ton || "C4");
      if (p === null) f.push(`Ton „${u.ton}“ unbekannt`);
      if (!Array.isArray(u.muster) || !u.muster.length || u.muster.length > 32 || u.muster.some(x => ![0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4].includes(Math.abs(x)) && !(Math.abs(x * 3 - Math.round(x * 3)) < 1e-6)))
        f.push("muster: Liste von Dauern in Vierteln (0.25 … 4; negativ = Pause)");
      else if (p !== null) for (const x of u.muster) schritte.push({ ps: x > 0 ? [{ p, staff: (hand[0] ?? 0) + 1 }] : [], d: Math.abs(x) });
    }
    for (const s of schritte) for (const n of s.ps) if (n.p < 21 || n.p > 108) { f.push("Töne außerhalb der Klaviatur"); break; }
    return { fehler: [...new Set(f)], warn: [...new Set(w)], schritte };
  }

  /* erzeugte Übung → MusicXML (4/4 oder passend; Dauer in Vierteln, divisions 12) */
  function uebungXml(u, schritte, fifths) {
    const DIV = 12, TAKT = 4 * DIV;
    const flats = fifths < 0;
    const STEP = flats ? ["C", "D", "D", "E", "E", "F", "G", "G", "A", "A", "B", "B"] : ["C", "C", "D", "D", "E", "F", "F", "G", "G", "A", "A", "B"];
    const ALT = flats ? [0, -1, 0, -1, 0, 0, -1, 0, -1, 0, -1, 0] : [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
    const TYP = [[48, "whole"], [36, "half", 1], [24, "half"], [18, "quarter", 1], [12, "quarter"], [9, "eighth", 1], [6, "eighth"], [4, "eighth"], [3, "16th"], [2, "16th"]];
    const staves = new Set(schritte.flatMap(s => s.ps.map(n => n.staff))); const zwei = staves.has(2) && (staves.has(1) || true);
    const proStaff = s => [1, 2].filter(x => zwei || x === 1).map(st => ({ st, ev: s }));
    const takte = []; let cur = [], pos = 0;
    for (const s of schritte) {
      let d = Math.round(s.d * DIV);
      while (d > 0) { const rest = TAKT - pos, x = Math.min(d, rest); cur.push({ ps: s.ps, d: x, bind: d > x }); pos += x; d -= x; if (pos === TAKT) { takte.push(cur); cur = []; pos = 0; } }
    }
    if (cur.length) { cur.push({ ps: [], d: TAKT - pos }); takte.push(cur); }
    const typ = d => { const t = TYP.find(t => t[0] <= d) || TYP[TYP.length - 1]; return `<type>${t[1]}</type>${t[2] ? "<dot/>" : ""}${d === 4 || d === 8 ? '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>' : ""}`; };
    const esc2 = t => String(t).replace(/[<&>]/g, c => ({ "<": "&lt;", "&": "&amp;", ">": "&gt;" })[c]);
    const L = ['<?xml version="1.0" encoding="UTF-8"?>', '<score-partwise version="4.0">', `<work><work-title>${esc2(u.titel || "Übung")}</work-title></work>`,
      '<part-list><score-part id="P1"><part-name>Klavier</part-name></score-part></part-list>', '<part id="P1">'];
    takte.forEach((t, mi) => {
      L.push(`<measure number="${mi + 1}">`);
      if (mi === 0) L.push(`<attributes><divisions>${DIV}</divisions><key><fifths>${fifths}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>` +
        (zwei ? '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>' : '<clef><sign>G</sign><line>2</line></clef>') + "</attributes>",
        `<direction placement="above"><direction-type><words>${esc2(u.art || "")}</words></direction-type><sound tempo="${clamp(u.tempo_bpm || 60, 20, 200)}"/></direction>`);
      [1, 2].filter(st => zwei || st === 1).forEach((st, si) => {
        if (si) L.push(`<backup><duration>${TAKT}</duration></backup>`);
        for (const e of t) {
          const ns = e.ps.filter(n => (zwei ? n.staff === st : true)).sort((a, b) => a.p - b.p);
          if (!ns.length) { L.push(`<note><rest/><duration>${e.d}</duration><voice>${st}</voice>${typ(e.d)}${zwei ? `<staff>${st}</staff>` : ""}</note>`); continue; }
          ns.forEach((n, i) => L.push(`<note>${i ? "<chord/>" : ""}<pitch><step>${STEP[n.p % 12]}</step>${ALT[n.p % 12] ? `<alter>${ALT[n.p % 12]}</alter>` : ""}<octave>${Math.floor(n.p / 12) - 1}</octave></pitch>` +
            `<duration>${e.d}</duration><voice>${st}</voice>${typ(e.d)}${zwei ? `<staff>${st}</staff>` : ""}</note>`));
        }
      });
      if (mi === takte.length - 1) L.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>');
      L.push("</measure>");
    });
    L.push("</part>", "</score-partwise>");
    return L.join("\n");
  }

  /* ------------------------------------------------------------ Umsetzen */
  const K = { vorher: null, antwort: null, geprueft: null };
  function zumStueck() {
    if (window.Lesen && Lesen.aktiv()) Lesen.stopp();
    if (K.vorher) { const v = K.vorher; K.vorher = null; stueckLaden(v.text, v.name); }
  }
  async function ausfuehren(u) {
    if (window.Tutor && Tutor.laeuft()) Tutor.stopp();
    const song = K.vorher ? null : S.song;
    if (u.typ === "takte" || u.typ === "artikulation") {
      zumStueck();
      Seiten.zeigen("ueben");
      const s = S.song, gs = (HAND[u.hand || "beide"] || [0, 1]).filter(g => g < s.groups.length);
      s.groups.forEach((g, i) => g.mode = gs.includes(i) ? "show" : "play"); buildHands();
      el.loopA.value = u.takte[0]; el.loopB.value = u.takte[1]; S.loop = true; el.loop.classList.add("on");
      el.reps.value = u.wiederholungen ?? 3; setSpeed(clamp(u.tempo_prozent ?? 70, 20, 150));
      seek(s.measures[u.takte[0] - 1].start); save();
      banner(`${u.titel || "Übung"}${u.typ === "artikulation" ? " – " + u.art : ""}: T. ${u.takte[0]}–${u.takte[1]}, ${u.wiederholungen ?? 3}×, Tempo ${u.tempo_prozent ?? 70} % – Leertaste startet`);
      setTimeout(() => banner(""), 4000);
      return;
    }
    const r = pruefen(u, S.song);
    if (r.fehler.length) { alertBanner(r.fehler[0]); return; }
    if (!K.vorher && S.song && !S.song.lektion) K.vorher = { text: S.stueckText, name: S.stueckName };
    const wdh = clamp(u.wiederholungen ?? 3, 1, 20);
    const xml = uebungXml(u, r.schritte, song ? (song.fifths || 0) : 0);
    Seiten.zeigen("ueben");
    if (S.ansicht !== "noten") ansichtSetzen("noten");
    if (!stueckLaden(xml, u.titel || "Übung", { lektion: true, zoom: 1.4 })) return;
    S.song.lektion = "ki:" + u.id;
    for (let i = 0; i < wdh; i++) {
      banner(`${u.titel || "Übung"} – Durchgang ${i + 1}/${wdh}`); setTimeout(() => banner(""), 1500);
      const e = await Lesen.start(S.song, { groups: S.song.groups.map((g, j) => j), hilfe: 0, zusammen: true });
      if (!e || e.abgebrochen) break;
    }
    const d = Lerner.daten(); if (d) { const x = (d.plan.uebungen || []).find(x => x.id === u.id); if (x) { x.gemacht = (x.gemacht || 0) + 1; Lerner.speichern(); } }
    banner("Übung beendet – „Zurück zum Stück“ auf der Seite KI"); setTimeout(() => banner(""), 2500);
  }

  /* ------------------------------------------------------------ Seite */
  function zeigen() {
    const d = window.Lerner && Lerner.daten();
    if (!d || (!S.song && !K.vorher)) { box.innerHTML = `<h2>KI-Berater</h2><p class="klein">Erst ein Stück (MusicXML) laden.</p>`; return; }
    const lektion = S.song && S.song.lektion;
    const plan = d.plan, ki = plan.ki;
    let h = `<h2>KI-Berater</h2>
      ${K.vorher ? `<div class="karte zeile"><span>Gerade läuft eine erzeugte Übung.</span><button id="kiZurueck">Zurück zum Stück</button></div>` : ""}
      <div class="karte"><h3 style="margin-top:0">1. Prompt erzeugen</h3>
        <div class="zeile"><span class="seg" id="kiArt"><button data-a="werk" class="on">Werk analysieren &amp; vorbereiten</button><button data-a="rat">Rat aus der Übe-Statistik</button></span></div>
        <div class="zeile"><input id="kiWunsch" style="flex:1" placeholder="optional: eigene Frage oder Wunsch, z. B. „nur linke Hand“ oder „ich habe 15 Minuten am Tag“"></div>
        <div class="zeile"><button id="kiKopieren" ${lektion ? "disabled" : ""}>📋 Prompt kopieren</button><button id="kiOeffnen" ${lektion ? "disabled" : ""} title="ChatGPT mit dem Prompt öffnen (nur bei kurzem Prompt)">↗ in ChatGPT öffnen</button>
          <button id="kiTeilen" ${navigator.share ? "" : "hidden"}>Teilen…</button><span id="kiLaenge" class="klein"></span></div>
        <details><summary class="klein">Prompt ansehen</summary><textarea id="kiPrompt" rows="14" readonly></textarea></details>
        <div class="klein">Die App sendet nichts selbst. Du fügst den Prompt in eine KI deiner Wahl ein (ChatGPT, Claude, Gemini …). Der Name der/des Lernenden steht nicht darin.</div>
      </div>
      <div class="karte"><h3 style="margin-top:0">2. Antwort einlesen</h3>
        <textarea id="kiAntwort" rows="6" placeholder="Antwort der KI hier einfügen (der ganze Text oder nur der JSON-Block)"></textarea>
        <div class="zeile"><button id="kiPruefen">Prüfen</button><button id="kiAblage" title="Text aus der Zwischenablage lesen">📥 aus Zwischenablage</button><span id="kiMeldung" class="klein"></span></div>
      </div>
      <div id="kiErgebnis"></div>`;
    if (ki) h += `<div class="karte"><h3 style="margin-top:0">Übernommener Vorschlag (${new Date(ki.zeit).toLocaleDateString("de-DE")})</h3>
        <p>${esc(ki.einschaetzung || "")}</p>${(ki.hinweise || []).length ? `<ul>${ki.hinweise.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
        ${(plan.schwerpunkte || []).length ? `<div class="lbl">Schwerpunkte</div><ul>${plan.schwerpunkte.map(s => `<li>T. ${s.takte[0]}–${s.takte[1]} (${esc(s.hand || "beide")}): ${esc(s.grund || "")}</li>`).join("")}</ul>` : ""}</div>`;
    const an = (plan.uebungen || []).filter(u => u.angenommen);
    if (an.length) h += `<div class="karte"><h3 style="margin-top:0">Angenommene Übungen</h3>${an.map(u => `<div class="ue an"><span class="t">${esc(u.titel || u.typ)}</span> <span class="klein">${esc(TYPEN[u.typ] || u.typ)}${u.gemacht ? ` · ${u.gemacht}× gemacht` : ""}</span>
        <div class="klein">${esc(u.zweck || "")}</div><div class="zeile"><button data-run="${esc(u.id)}" ${lektion && (u.typ === "takte" || u.typ === "artikulation") && !K.vorher ? "disabled" : ""}>▶ ausführen</button><button data-weg="${esc(u.id)}">entfernen</button></div></div>`).join("")}</div>`;
    box.innerHTML = h;
    const $ = id => box.querySelector("#" + id);
    let art = "werk";
    const neu = () => { if (lektion && !K.vorher) return ""; const song = S.song; if (!song || song.lektion) return $("kiPrompt").value; const p = prompt(art, $("kiWunsch").value.trim()); $("kiPrompt").value = p;
      const url = "https://chatgpt.com/?q=" + encodeURIComponent(p);
      $("kiLaenge").textContent = `${p.length.toLocaleString("de-DE")} Zeichen` + (url.length > 8000 ? " – zu lang für den Link, bitte kopieren" : "");
      $("kiOeffnen").disabled = url.length > 8000; return p; };
    if (S.song && !S.song.lektion) neu();
    $("kiArt").querySelectorAll("button").forEach(b => b.onclick = () => { art = b.dataset.a; $("kiArt").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); neu(); });
    $("kiWunsch").onkeydown = e => e.stopPropagation();
    $("kiWunsch").onchange = neu;
    $("kiKopieren").onclick = async () => { const p = neu(); try { await navigator.clipboard.writeText(p); $("kiMeldung").textContent = ""; alertBanner("Prompt kopiert – jetzt in die KI einfügen"); }
      catch (e) { box.querySelector("details").open = true; $("kiPrompt").select(); alertBanner("Kopieren nicht erlaubt – Text ist markiert, Strg+C"); } };
    $("kiOeffnen").onclick = () => window.open("https://chatgpt.com/?q=" + encodeURIComponent(neu()), "_blank", "noopener");
    $("kiTeilen").onclick = () => navigator.share({ title: "Klavier – KI-Prompt", text: neu() }).catch(() => {});
    $("kiAntwort").onkeydown = e => e.stopPropagation();
    $("kiPruefen").onclick = () => einlesen($("kiAntwort").value);
    $("kiAblage").onclick = async () => { try { const t = await navigator.clipboard.readText(); $("kiAntwort").value = t; einlesen(t); } catch (e) { alertBanner("Zwischenablage nicht lesbar – bitte mit Strg+V einfügen"); } };
    if ($("kiZurueck")) $("kiZurueck").onclick = () => { zumStueck(); zeigen(); };
    box.querySelectorAll("[data-run]").forEach(b => b.onclick = () => ausfuehren(plan.uebungen.find(u => u.id === b.dataset.run)));
    box.querySelectorAll("[data-weg]").forEach(b => b.onclick = () => { plan.uebungen = plan.uebungen.filter(u => u.id !== b.dataset.weg); Lerner.speichern(); zeigen(); });
    if (K.geprueft) ergebnisZeigen();
  }
  function einlesen(text) {
    const m = box.querySelector("#kiMeldung");
    const song = K.vorher ? null : S.song;
    if (!song) { m.textContent = "Erst zurück zum Stück."; return; }
    let o;
    try { o = jsonAus(text); } catch (e) { m.textContent = "Nicht lesbar: " + e.message; K.geprueft = null; ergebnisZeigen(); return; }
    const warn = [];
    if (o.format !== FORMAT) warn.push(`Format „${o.format || "fehlt"}“ statt „${FORMAT}“ – wird trotzdem versucht`);
    const N = song.measures.length - 1;
    const sp = (Array.isArray(o.schwerpunkte) ? o.schwerpunkte : []).filter(s => Array.isArray(s.takte) && s.takte[0] >= 1 && s.takte[1] >= s.takte[0] && s.takte[1] <= N);
    if (Array.isArray(o.schwerpunkte) && sp.length < o.schwerpunkte.length) warn.push(`${o.schwerpunkte.length - sp.length} Schwerpunkt(e) mit ungültigen Takten verworfen`);
    const ue = (Array.isArray(o.uebungen) ? o.uebungen : []).slice(0, 12).map((u, i) => ({ ...u, id: String(u.id || "u" + (i + 1)) + "-" + Date.now().toString(36), pr: pruefen(u, song), wahl: null }));
    K.geprueft = { o, sp, ue, warn, lernweg: ["reihe", "schwer", "rueck", "ki"].includes(o.lernweg) ? o.lernweg : null };
    m.textContent = `gelesen: ${ue.length} Übungen, ${sp.length} Schwerpunkte`;
    ergebnisZeigen();
  }
  function ergebnisZeigen() {
    const z = box.querySelector("#kiErgebnis"); if (!z) return;
    const g = K.geprueft; if (!g) { z.innerHTML = ""; return; }
    const o = g.o;
    z.innerHTML = `<div class="karte"><h3 style="margin-top:0">3. Vorschlag prüfen und annehmen</h3>
      ${g.warn.map(w => `<div class="warn">⚠ ${esc(w)}</div>`).join("")}
      ${o.einschaetzung ? `<p>${esc(o.einschaetzung)}</p>` : ""}
      ${(o.hinweise || []).length ? `<ul>${o.hinweise.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      ${g.sp.length ? `<label class="zeile"><input type="checkbox" id="kiSp" checked> Schwerpunkte übernehmen: ${g.sp.map(s => `T. ${s.takte[0]}–${s.takte[1]}`).join(", ")}</label>` : ""}
      ${g.lernweg ? `<label class="zeile"><input type="checkbox" id="kiWeg" checked> Lernweg „${esc(g.lernweg)}“ übernehmen</label>` : ""}
      ${g.ue.map((u, i) => {
        const ok = !u.pr.fehler.length;
        return `<div class="ue ${!ok ? "fehler" : u.wahl === true ? "an" : u.wahl === false ? "ab" : "ok"}"><span class="t">${esc(u.titel || u.typ)}</span> <span class="klein">${esc(TYPEN[u.typ] || u.typ)}</span>
          <div class="klein">${esc(u.zweck || "")}</div>
          <div class="klein">${esc(beschreibung(u))}</div>
          ${u.pr.fehler.map(f => `<div class="warn" style="color:#e57373">✗ ${esc(f)}</div>`).join("")}${u.pr.warn.map(f => `<div class="warn">⚠ ${esc(f)}</div>`).join("")}
          <div class="zeile">${ok ? `<button data-an="${i}" class="${u.wahl === true ? "on" : ""}">✓ annehmen</button><button data-ab="${i}" class="${u.wahl === false ? "on" : ""}">✗ ablehnen</button>` : `<span class="klein">nicht ausführbar – wird nicht übernommen</span>`}</div></div>`;
      }).join("")}
      <div class="zeile"><button id="kiAlle">alle gültigen annehmen</button><button id="kiUebernehmen">Übernehmen</button></div></div>`;
    z.querySelectorAll("[data-an]").forEach(b => b.onclick = () => { g.ue[+b.dataset.an].wahl = true; ergebnisZeigen(); });
    z.querySelectorAll("[data-ab]").forEach(b => b.onclick = () => { g.ue[+b.dataset.ab].wahl = false; ergebnisZeigen(); });
    z.querySelector("#kiAlle").onclick = () => { g.ue.forEach(u => { if (!u.pr.fehler.length && u.wahl === null) u.wahl = true; }); ergebnisZeigen(); };
    z.querySelector("#kiUebernehmen").onclick = () => {
      const d = Lerner.daten(), plan = d.plan;
      plan.ki = { zeit: new Date().toISOString(), einschaetzung: o.einschaetzung || "", hinweise: Array.isArray(o.hinweise) ? o.hinweise.map(String).slice(0, 20) : [] };
      if (z.querySelector("#kiSp") && z.querySelector("#kiSp").checked) plan.schwerpunkte = g.sp.map(s => ({ takte: s.takte, hand: s.hand, grund: String(s.grund || ""), prioritaet: s.prioritaet }));
      if (z.querySelector("#kiWeg") && z.querySelector("#kiWeg").checked) plan.weg = g.lernweg === "ki" && !(plan.schwerpunkte || []).length ? plan.weg : g.lernweg;
      plan.uebungen = (plan.uebungen || []).concat(g.ue.filter(u => u.wahl === true && !u.pr.fehler.length).map(u => { const { pr, wahl, ...rest } = u; return { ...rest, quelle: "ki", angenommen: true }; }));
      Lerner.speichern(); K.geprueft = null; box.querySelector("#kiAntwort").value = "";
      alertBanner("Übernommen"); zeigen();
    };
  }
  function beschreibung(u) {
    const h = u.hand ? ", " + u.hand : "", w = `, ${u.wiederholungen ?? 3}×`;
    switch (u.typ) {
      case "takte": return `Takte ${u.takte && u.takte.join("–")}${h}, Tempo ${u.tempo_prozent ?? 70} %${w}`;
      case "artikulation": return `Takte ${u.takte && u.takte.join("–")} ${u.art || ""}${h}, Tempo ${u.tempo_prozent ?? 70} %${w}`;
      case "tonleiter": return `${u.grundton}-${u.geschlecht === "moll" ? "Moll" : "Dur"}, ${u.oktaven || 1} Oktave(n)${h}, ♩ = ${u.tempo_bpm ?? 60}${w}`;
      case "arpeggio": return `${Analyse.deAkkord(u.akkord)}, ${u.oktaven || 1} Oktave(n)${h}, ♩ = ${u.tempo_bpm ?? 60}${w}`;
      case "akkordfolge": return `${(u.akkorde || []).map(Analyse.deAkkord).join(" – ")}${h}, je ${u.schlaege_je_akkord || 2} Schläge, ♩ = ${u.tempo_bpm ?? 60}${w}`;
      case "toene": return `${(u.toene || []).slice(0, 8).join(" ")}${(u.toene || []).length > 8 ? " …" : ""}${h}, ♩ = ${u.tempo_bpm ?? 60}${w}`;
      case "rhythmus": return `Muster ${(u.muster || []).join(" ")} auf ${u.ton || "C4"}${h}, ♩ = ${u.tempo_bpm ?? 60}${w}`;
    }
    return "";
  }

  Seiten.beiZeigen("ki", zeigen);
  window.addEventListener("stueck", e => { if (!e.detail.lektion) { K.vorher = null; K.geprueft = null; } });
  return { zeigen, prompt, pruefen, jsonAus, einlesen, uebungXml, ausfuehren, zumStueck, beschreibung, FORMAT };
})();
window.KI = KI;
