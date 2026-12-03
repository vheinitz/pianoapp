"use strict";
/* Analyse: (1) Fehleranalyse eines gespielten Durchgangs gegen die Partitur,
   (2) Vorschlag für Phrasengrenzen, (3) Steckbrief eines Werks (ohne KI),
   (4) Hilfen rund um MusicXML (Ausschnitt, Fingersatz zurückschreiben, Akkorde).

   Auftrag (ChatGPT-Gespräch 2026-12-03, 8:30, vom Auftraggeber übergeben):
   „распознать неправильно это можно по неправильной ноте или по неправильному
   темпу“; „в профессиональной литературе … как классифицируются ошибки у
   учеников … и по этой терминологии“; „есть какая-нибудь система разбивания на
   фразы“; „сначала ты смотришь на содержание, сложные слова …“ (Werk vorab
   kennenlernen: Steckbrief, Schwierigkeitskarte).

   Fehlerklassen (Palmer & van de Sande 1993, Repp 1996; Übersicht: systematische
   Reviews zu Performance-Assessment-Systemen): Tonhöhe – Substitution (anderer
   Ton), Auslassung, Einfügung (zusätzlicher Ton); Zeit – Einsatz zu früh / zu
   spät (Timing, bezogen auf den Schlag), Dauer (zu kurz gehalten), Stockung
   (Fluss unterbrochen); dazu für den ganzen Durchgang Tempoverhältnis und
   mittlerer Versatz. Tempo ≠ Timing: wer gleichmäßig langsamer spielt, hat
   kein Timing-Problem – hier läuft das Notenbild aber im eingestellten Tempo
   mit, darum zählt der Einsatz absolut zum Notenbild.
   Was MIDI misst und was nicht, steht in MESSART (für die Statistik).

   Phrasengrenzen: LBDM (Local Boundary Detection Model, Cambouropoulos 2001)
   über Tonhöhenintervall, Einsatzabstand und Pause; dazu eine Vorliebe für
   Phrasen um 4 Takte und für Grenzen am Taktanfang. Das ist ein Vorschlag mit
   Sicherheitswert – die Grenzen setzt am Ende der Mensch im Editor.
*/
const Analyse = (() => {
  const KLASSEN = {
    sub:   { name: "Substitution", lang: "falscher Ton statt des richtigen", gruppe: "Tonhöhe" },
    aus:   { name: "Auslassung", lang: "Ton fehlt", gruppe: "Tonhöhe" },
    ein:   { name: "Einfügung", lang: "zusätzlicher Ton", gruppe: "Tonhöhe" },
    frueh: { name: "zu früh", lang: "Einsatz vor dem Schlag", gruppe: "Timing" },
    spaet: { name: "zu spät", lang: "Einsatz nach dem Schlag", gruppe: "Timing" },
    dauer: { name: "Dauer", lang: "Ton zu kurz gehalten", gruppe: "Dauer" },
    stock: { name: "Stockung", lang: "Fluss unterbrochen (Zögern, Anhalten)", gruppe: "Fluss" },
  };
  const MESSART = {
    gemessen: ["Tonhöhe (welche Taste)", "Einsatzzeit", "Loslassen / Dauer (nur USB-Klavier)", "Anschlagstärke (Velocity, nur USB-Klavier)"],
    abgeleitet: ["Stockung (aus Einsatzabständen)", "Tempo und Tempostabilität", "Artikulation legato/staccato (aus Dauer und Abstand)", "Wiederkehrende Fehler (über Sitzungen)"],
    nicht: ["welcher Finger tatsächlich gespielt hat", "Handhaltung, Spannung, Bewegung", "Klangqualität und Ausdruck im engeren Sinn"],
  };
  const TONHOEHE = ["sub", "aus", "ein"];
  const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };

  /* soll: [{k, p, t, ende?}] auf der AudioContext-Uhr (bereits im gespielten Tempo),
     ist: Anschläge [{p, t, ende?}], opt: { schlag (s je Schlag im gespielten Tempo),
     tol (Anteil eines Schlags), mikrofon (keine falschen Töne erkennbar), dauer (prüfen) }.
     → { notes: [{k, p, t, fehler: [...], dt, ist?}], einf: [{p, t, k}], zaehler, quote, … , sauber } */
  function vergleich(soll, ist, opt = {}) {
    const schlag = opt.schlag || 0.5, tol = (opt.tol ?? 0.2) * schlag;
    const fenster = Math.max(0.25, 0.75 * schlag);
    const notes = soll.map(n => ({ ...n, fehler: [], dt: null, ist: null })).sort((a, b) => a.t - b.t || a.p - b.p);
    const ev = ist.map(e => ({ ...e, belegt: false }));
    // 1. gleiche Tonhöhe, engste Paare zuerst
    const paare = [];
    notes.forEach((n, i) => ev.forEach((e, j) => { const dt = e.t - n.t; if (e.p === n.p && Math.abs(dt) <= fenster) paare.push([Math.abs(dt), i, j, dt]); }));
    paare.sort((a, b) => a[0] - b[0]);
    for (const [, i, j, dt] of paare) if (!notes[i].ist && !ev[j].belegt) { notes[i].ist = ev[j]; notes[i].dt = dt; ev[j].belegt = true; }
    // 2. übrige Soll-Töne: ein freier Anschlag in der Nähe = Substitution (nur MIDI), sonst Auslassung
    const t0 = notes.length ? notes[0].t - fenster : 0, t1 = notes.length ? notes[notes.length - 1].t + fenster : 0;
    for (const n of notes) {
      if (n.ist) continue;
      let best = null;
      if (!opt.mikrofon) for (const e of ev) if (!e.belegt && Math.abs(e.t - n.t) <= fenster && (!best || Math.abs(e.t - n.t) < Math.abs(best.t - n.t))) best = e;
      if (best) { best.belegt = true; n.fehler.push("sub"); n.statt = best.p; n.dtSub = best.t - n.t; }
      else n.fehler.push("aus");
    }
    // 3. übrige Anschläge im Zeitraum = Einfügungen (der nächsten Soll-Note zugeordnet)
    const einf = [];
    if (!opt.mikrofon) for (const e of ev) if (!e.belegt && e.t >= t0 && e.t <= t1) {
      let k = null, d = Infinity;
      for (const n of notes) if (Math.abs(n.t - e.t) < d) { d = Math.abs(n.t - e.t); k = n; }
      einf.push({ p: e.p, t: e.t, k: k ? k.k : null });
      if (k && !k.fehler.includes("ein")) k.fehler.push("ein");
    }
    // 4. Timing und Dauer der getroffenen Töne
    for (const n of notes) {
      if (!n.ist) continue;
      if (n.dt < -tol) n.fehler.push("frueh"); else if (n.dt > tol) n.fehler.push("spaet");
      if (opt.dauer && n.ende && n.ist.ende) {
        const soll = n.ende - n.t, gespielt = n.ist.ende - n.ist.t;
        if (soll >= 0.3 && gespielt < 0.5 * soll) n.fehler.push("dauer");
      }
    }
    // 5. Stockung: Abstand zwischen zwei Akkorden deutlich länger als notiert
    const akk = [];
    for (const n of notes) { const c = akk[akk.length - 1]; if (c && n.t - c.t < 0.03) c.ns.push(n); else akk.push({ t: n.t, ns: [n] }); }
    const istZeit = c => { const ts = c.ns.filter(n => n.ist || n.dtSub !== undefined).map(n => n.ist ? n.ist.t : n.t + n.dtSub); return ts.length ? Math.min(...ts) : null; };
    for (let i = 1; i < akk.length; i++) {
      const a = istZeit(akk[i - 1]), b = istZeit(akk[i]);
      if (a === null || b === null) continue;
      if ((b - a) - (akk[i].t - akk[i - 1].t) > Math.max(0.35, 0.9 * schlag)) for (const n of akk[i].ns) if (!n.fehler.includes("stock")) n.fehler.push("stock");
    }
    // Zusammenfassung
    const z = Object.fromEntries(Object.keys(KLASSEN).map(k => [k, 0]));
    for (const n of notes) for (const f of n.fehler) if (f !== "ein") z[f]++;
    z.ein = einf.length;
    const hits = notes.filter(n => n.ist);
    let tempoVerh = null;
    if (hits.length >= 4) {                          // Steigung Ist-Zeit über Soll-Zeit
      const xs = hits.map(n => n.t), ys = hits.map(n => n.ist.t);
      const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
      let sxy = 0, sxx = 0; xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
      if (sxx > 0) tempoVerh = +(sxx / sxy).toFixed(3);   // > 1: schneller als vorgegeben
    }
    const legato = hits.map((n, i) => { const nx = notes.find(m => m.t > n.t + 0.03 && m.g === n.g); return n.ist.ende && nx ? (n.ist.ende - n.ist.t) / (nx.t - n.t) : null; }).filter(x => x !== null);
    const tonFehler = z.sub + z.aus + z.ein;
    return {
      notes, einf, zaehler: z, akkorde: akk.length,
      erwartet: notes.length, getroffen: hits.length,
      quote: notes.length ? hits.length / notes.length : 0,
      tonQuote: notes.length ? Math.max(0, notes.length - z.sub - z.aus) / notes.length : 0,
      timingMs: hits.length ? Math.round(1000 * med(hits.map(n => Math.abs(n.dt)))) : null,
      versatzMs: hits.length ? Math.round(1000 * med(hits.map(n => n.dt))) : null,
      tempoVerh, artikulation: legato.length ? +med(legato).toFixed(2) : null,
      tonFehler, zeitFehler: z.frueh + z.spaet,
      sauber: tonFehler === 0 && z.frueh + z.spaet === 0 && z.stock === 0 && (!opt.dauer || z.dauer === 0),
    };
  }

  /* Schwachstellen eines Durchgangs: zusammenhängende Akkord-Bereiche mit Fehlern
     (Lücke ≤ 1 Akkord wird überbrückt). nurTon: nur Tonhöhen- und Flussfehler.
     → [{c0, c1, ks: [k…], arten: Set}] (Akkordindizes in r.notes-Reihenfolge) */
  function schwachstellen(r, nurTon) {
    const akk = [];
    for (const n of r.notes) { const c = akk[akk.length - 1]; if (c && n.t - c.t < 0.03) c.push(n); else akk.push([n]); }
    const zaehlt = f => !nurTon || TONHOEHE.includes(f) || f === "stock";
    const bad = akk.map(c => c.some(n => n.fehler.some(zaehlt)));
    const out = [];
    for (let i = 0; i < akk.length; i++) {
      if (!bad[i]) continue;
      const last = out[out.length - 1];
      if (last && i - last.c1 <= 2) last.c1 = i; else out.push({ c0: i, c1: i });
    }
    for (const s of out) {
      s.ks = []; s.arten = new Set();
      for (let i = s.c0; i <= s.c1; i++) for (const n of akk[i]) { s.ks.push(n.k); n.fehler.forEach(f => s.arten.add(f)); }
    }
    return out;
  }

  /* ------------------------------------------------------- Phrasengrenzen */
  /* Einsatzzeitpunkte (alle Hände) mit oberstem Ton; → [{q, i, sicher}] Phrasenanfänge */
  function phrasenVorschlag(song) {
    const on = [];
    for (const n of song.notes) {
      const o = on[on.length - 1];
      if (o && n.q - o.q < 1 / 48) { o.p = Math.max(o.p, n.pitch); o.ende = Math.max(o.ende, n.q1); }
      else on.push({ q: n.q, p: n.pitch, ende: n.q1 });
    }
    if (on.length < 3) return [{ q: on.length ? on[0].q : 0, sicher: 1 }];
    // Profile zwischen Einsatz i und i+1
    const N = on.length - 1;
    const prof = { p: [], ioi: [], pause: [] };
    for (let i = 0; i < N; i++) {
      prof.p.push(Math.abs(on[i + 1].p - on[i].p));
      prof.ioi.push(on[i + 1].q - on[i].q);
      const endeBis = Math.max(...on.slice(Math.max(0, i - 8), i + 1).map(x => x.ende));
      prof.pause.push(Math.max(0, on[i + 1].q - endeBis));
    }
    const r = (a, b) => a + b > 0 ? Math.abs(a - b) / (a + b) : 0;
    const staerke = x => {
      const s = x.map((v, i) => v * ((i > 0 ? r(x[i - 1], v) : 0) + (i < x.length - 1 ? r(v, x[i + 1]) : 0)));
      const m = Math.max(...s, 1e-9); return s.map(v => v / m);
    };
    const sp = staerke(prof.p), si = staerke(prof.ioi), sr = staerke(prof.pause);
    const B = sp.map((_, i) => 0.25 * sp[i] + 0.5 * si[i] + 0.25 * sr[i]);   // Grenze vor Einsatz i+1
    // Taktanfang: kleiner Bonus
    const ms = song.measures, amTakt = q => ms.some(m => Math.abs(m.q - q) < 1 / 48);
    const takt = q => Math.max(0, lowerBound(ms, q + 1e-6, m => m.q) - 1);
    const viertakt = i => { const t = takt(on[i].q); const t4 = Math.min(ms.length - 1, t + 4); return Math.max(1, ms[t4].q - ms[t].q); };
    // DP: beste Folge von Phrasenanfängen (Einsatzindizes), Ziel ≈ 4 Takte
    const best = new Array(on.length + 1).fill(-Infinity), von = new Array(on.length + 1).fill(-1);
    best[0] = 0;
    const lohn = j => j === 0 || j === on.length ? 0 : B[j - 1] + (amTakt(on[j].q) ? 0.35 : 0);
    const endQ = song.measures[ms.length - 1].q;
    for (let j = 1; j <= on.length; j++) {
      const qj = j < on.length ? on[j].q : endQ;
      for (let i = j - 1; i >= 0; i--) {
        const L = viertakt(i), len = qj - on[i].q;
        if (len > 3 * L) break;
        const v = best[i] + lohn(j) - 1.2 * ((len - L) / L) ** 2;
        if (v > best[j]) { best[j] = v; von[j] = i; }
      }
    }
    const starts = [];
    for (let j = on.length; j > 0; j = von[j]) { if (von[j] < 0) break; starts.unshift(von[j]); }
    return starts.map(i => ({ q: on[i].q, sicher: i === 0 ? 1 : +Math.min(1, B[i - 1] + (amTakt(on[i].q) ? 0.2 : 0)).toFixed(2) }));
  }
  /* Phrasen eines Stücks aus Grenzen (Vierteln). → [{pid, i, q0, q1, t0, t1, takt0, takt1}] */
  function phrasen(song, grenzen) {
    const ms = song.measures, endQ = ms[ms.length - 1].q;
    const qs = [...new Set((grenzen && grenzen.length ? grenzen : [song.notes[0].q]).map(q => Math.round(q * 48) / 48))].sort((a, b) => a - b);
    if (qs[0] > song.notes[0].q + 1e-6) qs.unshift(song.notes[0].q);
    const takt = q => Math.max(1, lowerBound(ms, q + 1e-6, m => m.q));
    return qs.map((q0, i) => {
      const q1 = i + 1 < qs.length ? qs[i + 1] : endQ;
      return { pid: "p" + Math.round(q0 * 48), i, q0, q1, t0: song.q2s(q0), t1: song.q2s(q1), takt0: takt(q0), takt1: takt(q1 - 1e-6) };
    });
  }

  /* ------------------------------------------------------- Akkorde */
  const PC_EN = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  const PC_EN_B = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const SCHABLONEN = [
    { s: [0, 4, 7], suf: "" }, { s: [0, 3, 7], suf: "m" }, { s: [0, 3, 6], suf: "dim" }, { s: [0, 4, 8], suf: "aug" },
    { s: [0, 4, 7, 10], suf: "7" }, { s: [0, 4, 7, 11], suf: "maj7" }, { s: [0, 3, 7, 10], suf: "m7" },
    { s: [0, 3, 6, 10], suf: "m7b5" }, { s: [0, 5, 7], suf: "sus4" }, { s: [0, 2, 7], suf: "sus2" },
  ];
  /* Tonklassen → Akkordname in englischer Schreibweise (C, F#m, Bb7 – B = H), sonst null */
  function akkordName(pcs, flats) {
    const set = [...new Set(pcs.map(p => ((p % 12) + 12) % 12))].sort((a, b) => a - b);
    if (set.length < 3) return null;
    for (const t of SCHABLONEN) if (t.s.length === set.length)
      for (const root of set) {
        const rel = set.map(p => (p - root + 12) % 12).sort((a, b) => a - b);
        if (rel.every((v, i) => v === t.s[i])) return (flats ? PC_EN_B : PC_EN)[root] + t.suf;
      }
    return null;
  }
  /* Akkordname → MIDI-Töne in enger Lage um basis (Grundstellung). null bei Unbekanntem. */
  function akkordToene(name, basis = 60) {
    const m = /^([A-Ga-g])([#b]?)(.*)$/.exec(String(name).trim());
    if (!m) return null;
    let root = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
    let suf = m[3].replace(/^min$|^-$/, "m").replace(/^maj$|^M$/, "");
    const t = SCHABLONEN.find(t => t.suf === suf);
    if (!t) return null;
    root = ((root % 12) + 12) % 12;
    let r = basis - ((basis % 12) - root + 12) % 12;
    if (basis - r > 6) r += 12;                       // Grundton dem Bezugston am nächsten
    return t.s.map(i => r + i);
  }
  /* englischer Akkordname → deutsch (B → H, Bb → B, Eb → Es …) für die Anzeige */
  function deAkkord(name) {
    if (!name) return "";
    return name.replace(/^([A-G])([#b]?)/, (_, l, a) => {
      if (l === "B") return a === "b" ? "B" : a === "#" ? "His" : "H";
      if (a === "#") return l + "is";
      if (a === "b") return l === "E" ? "Es" : l === "A" ? "As" : l + "es";
      return l;
    }).replace(/m7b5$/, "m7♭5");
  }

  /* ------------------------------------------------------- Steckbrief */
  const DE = ["C", "Cis", "D", "Es", "E", "F", "Fis", "G", "As", "A", "B", "H"];
  const DUR = ["Ces", "Ges", "Des", "As", "Es", "B", "F", "C", "G", "D", "A", "E", "H", "Fis", "Cis"];
  const MOLL = ["as", "es", "b", "f", "c", "g", "d", "a", "e", "h", "fis", "cis", "gis", "dis", "ais"];
  const notenName = p => DE[p % 12] + (Math.floor(p / 12) - 1);
  function tonart(song) {
    const f = clamp(song.fifths || 0, -7, 7);
    let moll = song.moll;
    if (!moll) {                         // Schlusston/Bass als Hinweis: endet auf der Moll-Tonika?
      const letzte = song.notes.filter(n => n.start >= song.duration - 2);
      const bass = letzte.length ? Math.min(...letzte.map(n => n.pitch)) % 12 : null;
      const mollTonika = (9 + 7 * f + 120) % 12, durTonika = (7 * f + 120) % 12;
      if (bass === mollTonika && bass !== durTonika) moll = true;
    }
    return moll ? MOLL[f + 7] + "-Moll" : DUR[f + 7] + "-Dur";
  }
  /* Steckbrief: Kennzahlen, Akkorde, Sprünge, schnelle Läufe, Rhythmus, Schwierigkeit je Phrase. */
  function steckbrief(song, ph) {
    const gs = song.groups.map((g, i) => i);
    const proHand = gs.map(g => song.notes.filter(n => n.g === g));
    // Akkorde: gemeinsame Einsätze (alle Hände) + zu dieser Zeit klingende Töne
    const ons = [];
    for (const n of song.notes) { const o = ons[ons.length - 1]; if (o && n.start - o.t < 0.03) o.ns.push(n); else ons.push({ t: n.start, q: n.q, mi: n.mi, ns: [n] }); }
    const akkorde = new Map(), folge = [], folgeTakt = [];   // folgeTakt: Takt je Eintrag der Folge (Übungskatalog, 2026-12-03)
    for (const o of ons) {
      const klingt = song.notes.filter(n => n.start <= o.t + 0.03 && n.end > o.t + 0.05).map(n => n.pitch);
      const name = akkordName(klingt, song.flats);
      if (!name) continue;
      if (!akkorde.has(name)) akkorde.set(name, { name, anzahl: 0, takt: o.mi + 1 });
      akkorde.get(name).anzahl++;
      if (folge[folge.length - 1] !== name) folge.push(name);
    }
    // Harmonie je Takthälfte (auch gebrochene Begleitung, Easy-Piano: Bass + Melodie) aus allen
    // dort klingenden Tonklassen; bei 4+ Tonklassen je einen Durchgangston weglassen
    {  // seit 2026-12-03 immer: auch klingende Melodietöne an einem Einsatz ergaben Scheinakkorde (sus4)
      akkorde.clear(); folge.length = 0;
      for (let mi = 0; mi < song.measures.length - 1; mi++) {
        const m = song.measures[mi], mitte = m.start + (song.measures[mi + 1].start - m.start) / 2;
        for (const [a, b] of [[m.start, mitte], [mitte, song.measures[mi + 1].start]]) {
          const klingt = song.notes.filter(n => n.start < b - 0.02 && n.end > a + 0.02);
          if (!klingt.length) continue;
          const pcs = [...new Set(klingt.map(n => n.pitch % 12))], bass = Math.min(...klingt.map(n => n.pitch)) % 12;
          // Kandidaten: alle Tonklassen oder ohne einen Durchgangston; bevorzugt Grundton im Bass, dann Dreiklang
          const kand = [pcs, ...(pcs.length >= 4 ? pcs.map(w => pcs.filter(x => x !== w)) : [])]
            .map(set => ({ set, name: akkordName(set, song.flats) })).filter(c => c.name);
          const grund = c => (akkordToene(c.name, 60)[0] % 12) === bass;
          const rang = c => SCHABLONEN.findIndex(t => c.name.endsWith(t.suf) && t.suf === c.name.replace(/^[A-G][#b]?/, ""));   // Dur, Moll vor sus …
          kand.sort((x, y) => grund(y) - grund(x) || rang(x) - rang(y));
          const name = kand.length ? kand[0].name : null;
          if (!name) continue;
          if (!akkorde.has(name)) akkorde.set(name, { name, anzahl: 0, takt: mi + 1 });
          akkorde.get(name).anzahl++;
          if (folge[folge.length - 1] !== name) { folge.push(name); folgeTakt.push(mi + 1); }
        }
      }
    }
    const wechsel = new Map(), wechselStellen = [];
    for (let i = 1; i < folge.length; i++) {
      const k = folge[i - 1] + " → " + folge[i]; wechsel.set(k, (wechsel.get(k) || 0) + 1);
      wechselStellen.push({ von: folge[i - 1], nach: folge[i], takt0: folgeTakt[i - 1], takt: folgeTakt[i] });
    }
    // Sprünge (> Oktave) und schnelle Läufe je Hand (≥ 4 Einsätze mit < 0,18 s Abstand)
    const spruenge = [], laeufe = [];
    proHand.forEach((ns, g) => {
      const on = []; for (const n of ns) { const o = on[on.length - 1]; if (o && n.start - o.t < 0.03) o.p = g === 0 ? Math.max(o.p, n.pitch) : Math.min(o.p, n.pitch); else on.push({ t: n.start, p: n.pitch, mi: n.mi }); }
      for (let i = 1; i < on.length; i++) if (Math.abs(on[i].p - on[i - 1].p) > 12 && on[i].t - on[i - 1].t < 1.0)
        spruenge.push({ g, takt: on[i].mi + 1, von: on[i - 1].p, nach: on[i].p });
      let a = 0;
      for (let i = 1; i <= on.length; i++) {
        if (i < on.length && on[i].t - on[i - 1].t < 0.18) continue;
        if (i - a >= 4) laeufe.push({ g, takt0: on[a].mi + 1, takt1: on[i - 1].mi + 1, noten: i - a });
        a = i;
      }
    });
    // Rhythmus: Synkopen (Einsatz zwischen den Schlägen, über den nächsten Schlag gehalten), Triolen, Punktierungen
    let synkopen = 0, triolen = 0, punktiert = 0;
    const synTakte = new Set(), triTakte = new Set();
    for (const n of song.notes) {
      const r = n.rel, frac = r - Math.floor(r + 1e-6);
      const durQ = n.q1 - n.q;
      if (frac > 0.05 && Math.floor(r + 1e-6) < Math.floor(r + durQ - 1e-6)) { synkopen++; synTakte.add(n.mi + 1); }
      if (Math.abs(frac * 3 - Math.round(frac * 3)) < 0.02 && Math.abs(frac * 2 - Math.round(frac * 2)) > 0.1) { triolen++; triTakte.add(n.mi + 1); }
      if ([0.75, 1.5, 3].some(d => Math.abs(durQ - d) < 0.02)) punktiert++;
    }
    // beide Hände gleichzeitig mit verschiedenem Rhythmus: Takte, in denen sich die Einsatzmuster unterscheiden
    let unabhaengig = 0; const unabhTakte = [];
    if (gs.length >= 2) for (let mi = 0; mi < song.measures.length - 1; mi++) {
      const muster = gs.slice(0, 2).map(g => new Set(proHand[g].filter(n => n.mi === mi).map(n => Math.round(n.rel * 12))));
      if (muster[0].size && muster[1].size) {
        const gleich = [...muster[0]].filter(x => muster[1].has(x)).length;
        if (gleich < 0.6 * Math.min(muster[0].size, muster[1].size)) { unabhaengig++; unabhTakte.push(mi + 1); }
      }
    }
    // Schwierigkeit je Phrase (1–5): Dichte, Sprünge, Akkordgriffe, Vorzeichen außerhalb der Tonart, Handunabhängigkeit
    const leiter = new Set([0, 2, 4, 5, 7, 9, 11].map(x => (x + 7 * (song.fifths || 0) + 120) % 12));
    const roh = (ph || []).map(p => {
      const ns = song.notes.filter(n => n.q >= p.q0 - 1e-6 && n.q < p.q1 - 1e-6);
      const dauer = Math.max(0.5, p.t1 - p.t0);
      const dichte = ns.length / dauer;
      const spr = spruenge.filter(s => s.takt >= p.takt0 && s.takt <= p.takt1).length;
      const griffe = (() => { let c = 0; const on = new Map(); for (const n of ns) { const k = n.g + "|" + Math.round(n.q * 48); on.set(k, (on.get(k) || 0) + 1); } for (const v of on.values()) if (v >= 3) c++; return c; })();
      const fremd = ns.filter(n => !leiter.has(n.pitch % 12)).length / Math.max(1, ns.length);
      return { p, wert: dichte * 0.5 + spr * 0.6 + griffe * 0.15 + fremd * 4 };
    });
    const mx = Math.max(...roh.map(r => r.wert), 1e-9), mn = Math.min(...roh.map(r => r.wert), 0);
    const schwierigkeit = roh.map(r => ({ pid: r.p.pid, stufe: 1 + Math.round(4 * (r.wert - mn) / Math.max(1e-9, mx - mn)) }));
    const takte = [...new Set(song.measures.slice(0, -1).map(m => m.num + "/" + m.den))];
    return {
      titel: song.titel, tonart: tonart(song), takte, tempo: Math.round(song.tempo || 0),
      dauerS: Math.round(song.duration), taktanzahl: song.measures.length - 1,
      haende: song.groups.map((g, i) => ({ name: g.name, noten: proHand[i].length,
        tief: proHand[i].length ? notenName(Math.min(...proHand[i].map(n => n.pitch))) : "", hoch: proHand[i].length ? notenName(Math.max(...proHand[i].map(n => n.pitch))) : "" })),
      phrasen: (ph || []).length,
      akkorde: [...akkorde.values()].sort((a, b) => b.anzahl - a.anzahl),
      akkordwechsel: [...wechsel.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n), wechselStellen,
      spruenge, laeufe, rhythmus: { synkopen, synTakte: [...synTakte], triolen, triTakte: [...triTakte], punktiert },
      unabhaengig, unabhTakte, schwierigkeit,
    };
  }

  /* ------------------------------------------------------- MusicXML-Hilfen */
  /* Ausschnitt Takte a..b (1-basiert) als eigenständige MusicXML: im ersten Takt
     die bis dahin gültigen Attribute (Divisions, Tonart, Takt, Schlüssel). */
  function ausschnittXml(text, a, b) {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    for (const part of doc.querySelectorAll("part")) {
      const ms = [...part.children].filter(c => c.tagName === "measure");
      const gelten = {};                                // tagName → letztes Element (divisions, key, time, staves, clef je Nummer)
      ms.forEach((m, i) => {
        if (i < a - 1) {
          for (const at of m.querySelectorAll(":scope > attributes")) for (const c of at.children) {
            const k = c.tagName + (c.getAttribute("number") ? "#" + c.getAttribute("number") : "");
            gelten[k] = c.cloneNode(true);
          }
          m.remove();
        } else if (i > b - 1) m.remove();
      });
      const erster = [...part.children].find(c => c.tagName === "measure");
      if (!erster) continue;
      let at = erster.querySelector(":scope > attributes");
      if (!at) { at = doc.createElement("attributes"); erster.insertBefore(at, erster.firstChild); }
      const reihe = ["divisions", "key", "time", "staves", "clef"];
      for (const name of reihe) for (const [k, c] of Object.entries(gelten))
        if (k.split("#")[0] === name && ![...at.children].some(x => x.tagName === c.tagName && (x.getAttribute("number") || "") === (c.getAttribute("number") || ""))) {
          const nach = [...at.children].find(x => reihe.indexOf(x.tagName) > reihe.indexOf(name));
          at.insertBefore(c, nach || null);
        }
      for (const pr of part.querySelectorAll("print")) pr.remove();
    }
    return new XMLSerializer().serializeToString(doc);
  }
  /* Fingersatz (k → 1–5) in die MusicXML schreiben (n.xi = Index des <note>-Elements). */
  function fingersatzSchreiben(text, song, finger) {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    const alle = [...doc.querySelectorAll("part > measure > note")];
    for (const n of song.notes) {
      const el = alle[n.xi]; if (!el) continue;
      for (const f of el.querySelectorAll("notations > technical > fingering")) f.remove();
      const f = finger[n.k];
      if (!f) continue;
      let no = el.querySelector(":scope > notations");
      if (!no) { no = doc.createElement("notations"); el.insertBefore(no, el.querySelector(":scope > lyric") || el.querySelector(":scope > play") || null); }
      let te = no.querySelector(":scope > technical");
      if (!te) { te = doc.createElement("technical"); no.append(te); }
      const fe = doc.createElement("fingering"); fe.textContent = String(f);
      fe.setAttribute("placement", n.staff % 2 === 0 ? "above" : "below");
      te.append(fe);
    }
    return new XMLSerializer().serializeToString(doc);
  }

  return { KLASSEN, MESSART, TONHOEHE, vergleich, schwachstellen, phrasenVorschlag, phrasen,
           akkordName, akkordToene, deAkkord, notenName, tonart, steckbrief, ausschnittXml, fingersatzSchreiben };
})();
window.Analyse = Analyse;
