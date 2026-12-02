"use strict";
/* Übungsgenerator: erzeugt Notenlese-Übungen nach musikalischen Regeln – Tonleitern,
   Muster (Sequenzen), Intervalle, Dreiklänge, Akkordfolgen, Bassschlüssel-Bereiche,
   beide Hände – und schreibt sie als MusicXML. Das ist derselbe Weg wie ein
   geladenes Stück (musicxml.js → Spielmodell, OSMD → Notenblatt), daher keine
   zweite Notendarstellung und keine temporären Dateien (nur ein Text im Speicher).

   Auftrag (ChatGPT-Gespräch 2026-12-02, 9:02): „nicht einfach zufällige Noten, sondern
   Noten einer Harmonie, damit es angenehm klingt“; Tonleitern (C-Dur, d-Moll …),
   dann Akkorde und „angenehme Akkordfolgen“; „besonders ein Trainer für den
   Bassschlüssel“ – über und unter dem System wird oft nicht sicher gelesen.

   Tonhöhen werden diatonisch geführt: dn = Oktave·7 + Stammton (C=0 … H=6), die
   Vorzeichen kommen aus der Tonart. So stimmen Schreibweise (Fis statt Ges) und
   Dreiklangsgeschlecht von selbst; Moll ist natürliches Moll.
*/
const Uebungen = (() => {
  const BUCHST = ["C", "D", "E", "F", "G", "A", "B"];          // MusicXML-Stammtöne (B = H)
  const HALB = [0, 2, 4, 5, 7, 9, 11];
  const KREUZ = ["F", "C", "G", "D", "A", "E", "B"], BE = ["B", "E", "A", "D", "G", "C", "F"];
  // Tonarten: Vorzeichenzahl, Grundton (dn in Oktave 0), Geschlecht
  const TONARTEN = {
    "C": { fifths: 0, ton: 0, mode: "major", name: "C-Dur" },   "G": { fifths: 1, ton: 4, mode: "major", name: "G-Dur" },
    "D": { fifths: 2, ton: 1, mode: "major", name: "D-Dur" },   "F": { fifths: -1, ton: 3, mode: "major", name: "F-Dur" },
    "Bb": { fifths: -2, ton: 6, mode: "major", name: "B-Dur" },
    "a": { fifths: 0, ton: 5, mode: "minor", name: "a-Moll" },  "e": { fifths: 1, ton: 2, mode: "minor", name: "e-Moll" },
    "d": { fifths: -1, ton: 1, mode: "minor", name: "d-Moll" },
  };
  const DEUTSCH = { C: "C", D: "D", E: "E", F: "F", G: "G", A: "A", B: "H" };

  const alterIn = (buchst, fifths) =>
    fifths > 0 ? (KREUZ.slice(0, fifths).includes(buchst) ? 1 : 0) : (BE.slice(0, -fifths).includes(buchst) ? -1 : 0);
  const dnAus = name => {                                   // "C4", "B2" (MusicXML-Buchstaben)
    const m = /^([A-G])(-?\d)$/.exec(name); return (+m[2]) * 7 + BUCHST.indexOf(m[1]);
  };
  const midiAus = (dn, fifths) => {
    const o = Math.floor(dn / 7), b = ((dn % 7) + 7) % 7;
    return (o + 1) * 12 + HALB[b] + alterIn(BUCHST[b], fifths);
  };
  const tonName = (dn, fifths) => {
    const b = ((dn % 7) + 7) % 7, a = alterIn(BUCHST[b], fifths), o = Math.floor(dn / 7);
    let n = DEUTSCH[BUCHST[b]];
    if (a > 0) n += "is"; else if (a < 0) n = n === "H" ? "B" : n === "E" ? "Es" : n === "A" ? "As" : n + "es";
    return n + o;
  };

  /* Zufall mit Startwert: dieselbe Lektion ist beim „Nochmal“ neu, aber reproduzierbar testbar. */
  function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e6) / 1e6; }; }
  const wahl = (r, xs, ws) => {
    const sum = ws.reduce((a, b) => a + b, 0); let x = r() * sum;
    for (let i = 0; i < xs.length; i++) { x -= ws[i]; if (x <= 0) return xs[i]; }
    return xs[xs.length - 1];
  };

  /* ---------------------------------------------------------------- Bausteine
     Ein Schritt = [{dn, staff}] (staff 1 = oben/Violin-, 2 = unten/Bassschlüssel). */
  const ein = (dn, staff = 1) => [{ dn, staff }];
  const zus = (dns, staff = 1) => dns.map(dn => ({ dn, staff }));

  function tonleiter(ton, umfang = 8, richtung = "aufab", staff = 1) {
    const auf = [...Array(umfang).keys()].map(i => ton + i);
    const r = richtung === "auf" ? auf : richtung === "ab" ? auf.slice().reverse() : auf.concat(auf.slice(0, -1).reverse());
    return r.map(dn => ein(dn, staff));
  }
  /* Sequenz: dasselbe Motiv (Stufen relativ) auf aufeinanderfolgenden Stufen. */
  function sequenz(ton, motiv, stufen, staff = 1) {
    const r = [];
    for (const s of stufen) for (const m of motiv) r.push(ein(ton + s + m, staff));
    return r;
  }
  /* Melodischer Weg durch eine Tonmenge: meist Schritte, manchmal Terzen, selten
     größer; keine Tonwiederholung; schwache Töne (gewicht > 1) häufiger; endet auf
     dem Grundton, wenn er in der Menge liegt. */
  function weg(r, menge, n, opt = {}) {
    const ms = [...new Set(menge)].sort((a, b) => a - b);
    const gew = opt.gewicht || (() => 1);
    let i = opt.start !== undefined ? Math.max(0, ms.indexOf(opt.start)) : Math.floor(r() * ms.length);
    const out = [ms[i]];
    while (out.length < n) {
      const kand = [], ws = [];
      for (let j = 0; j < ms.length; j++) {
        if (j === i) continue;
        const d = Math.abs(j - i);
        const w = (d === 1 ? 6 : d === 2 ? 3 : d === 3 ? 1 : opt.sprung ? 0.6 : 0.05) * gew(ms[j]);
        if (out.length >= 2 && ms[j] === out[out.length - 2] && d > 1) continue;   // kein Hin-und-her-Sprung
        kand.push(j); ws.push(w);
      }
      i = wahl(r, kand, ws); out.push(ms[i]);
    }
    if (opt.ende !== undefined && ms.includes(opt.ende) && out[out.length - 1] !== opt.ende) out.push(opt.ende);
    return out.map(dn => ein(dn, opt.staff || 1));
  }
  const dreiklang = (ton, stufe) => [ton + stufe, ton + stufe + 2, ton + stufe + 4];
  /* Dreiklang in enger Lage nahe an einer Bezugshöhe (Stimmführung bei Akkordwechseln). */
  function lageNahe(ton, stufe, bezug) {
    const g = dreiklang(ton, stufe);
    let best = null;
    for (let okt = -14; okt <= 14; okt += 7) for (let inv = 0; inv < 3; inv++) {
      const t = g.map((d, i) => d + okt + (i < inv ? 7 : 0)).sort((a, b) => a - b);
      const abst = Math.abs(t.reduce((a, b) => a + b, 0) / 3 - bezug);
      if (!best || abst < best.abst) best = { t, abst };
    }
    return best.t;
  }

  /* ---------------------------------------------------------------- Rezepte
     cfg aus der Lektion (kurs.js); liefert { schritte, tonart, schluessel, zusammen }. */
  function erzeugen(cfg, seed = 1, gewicht) {
    const r = rng(seed), T = TONARTEN[cfg.tonart || "C"], f = T.fifths;
    const lage = cfg.lage !== undefined ? dnAus(cfg.lage) : 4 * 7;            // Grundton-Oktave (Standard: C4)
    const ton = Math.floor(lage / 7) * 7 + T.ton;
    const gw = gewicht ? dn => gewicht(midiAus(dn, f), cfg.schluessel === "F" ? "F" : "G") : undefined;
    let s = [];
    const st = cfg.schluessel === "F" ? 2 : 1;                                // Bassschlüssel allein: System 2
    switch (cfg.art) {
      case "toene": {                                                          // Tonvorrat als Namen, melodischer Weg
        const menge = cfg.toene.map(dnAus);
        if (cfg.muster === "aufab") s = menge.concat(menge.slice(0, -1).reverse()).map(d => ein(d, st));
        else s = weg(r, menge, cfg.anzahl || 16, { gewicht: gw, staff: st, ende: menge.includes(ton) ? ton : undefined, sprung: cfg.sprung });
        break;
      }
      case "bereich": {                                                        // alle leitereigenen Töne zwischen zwei Grenzen
        const lo = dnAus(cfg.von), hi = dnAus(cfg.bis), menge = [];
        for (let d = lo; d <= hi; d++) menge.push(d);
        s = weg(r, menge, cfg.anzahl || 16, { gewicht: gw, staff: st, sprung: cfg.sprung });
        break;
      }
      case "tonleiter": s = tonleiter(ton, cfg.umfang || 8, cfg.richtung || "aufab", st); break;
      case "sequenz": s = sequenz(ton, cfg.motiv, cfg.stufen, st); break;
      case "intervall": {                                                      // je Stufe Grundton + Intervall
        const ints = cfg.intervalle, stufen = cfg.stufen || [0, 1, 2, 3, 4, 3, 2, 1];
        stufen.forEach((sf, i) => {
          const iv = ints[i % ints.length] - 1;                                  // 3 = Terz → 2 Stufen
          const a = ton + sf, b = a + iv;
          if (cfg.zusammen) s.push(zus([a, b], st)); else s.push(ein(a, st), ein(b, st));
        });
        break;
      }
      case "dreiklaenge": {
        for (const sf of cfg.stufen) {
          const d = dreiklang(ton, sf);
          if (cfg.form === "gebrochen" || cfg.form === "beides") s.push(...d.map(x => ein(x, st)));
          if (cfg.form === "zusammen" || cfg.form === "beides") s.push(zus(d, st));
        }
        break;
      }
      case "folge": {                                                          // Akkordfolge, optional mit Basston links
        let bezug = ton + 2;
        for (let w = 0; w < (cfg.wdh || 2); w++) for (const sf of cfg.stufen) {
          const d = cfg.umkehrungen ? lageNahe(ton, sf, bezug) : dreiklang(ton, sf);
          bezug = d.reduce((a, b) => a + b, 0) / 3;
          const schritt = zus(d, 1);
          if (cfg.bass) schritt.push({ dn: ton - 7 + sf - (sf >= 4 ? 7 : 0), staff: 2 });
          s.push(schritt);
        }
        s.push(cfg.bass ? [...zus(dreiklang(ton, 0), 1), { dn: ton - 7, staff: 2 }] : zus(dreiklang(ton, 0), 1));
        break;
      }
      case "haende": {                                                         // beide Hände im Klaviersystem
        const rh = ton, lh = ton - 7;                                            // rechts ab C4, links ab C3
        const fuenf = [0, 1, 2, 3, 4];
        if (cfg.form === "rechts") s = weg(r, fuenf.map(x => rh + x), 12, { gewicht: gw, staff: 1, ende: rh });
        else if (cfg.form === "links") s = weg(r, fuenf.map(x => lh + x), 12, { gewicht: gw, staff: 2, ende: lh });
        else if (cfg.form === "wechsel") {                                      // Basston links, dann Melodie rechts
          for (const sf of [0, 3, 4, 0]) { s.push(ein(lh + sf, 2)); s.push(...dreiklang(rh, sf).map(x => ein(x, 1))); }
        } else if (cfg.form === "gleichzeitig") {                               // Basston + Melodieton zugleich
          // Basston = Grundton eines Dreiklangs (I, V, IV), der den Melodieton enthält
          const mel = weg(r, fuenf.map(x => rh + x), 12, { staff: 1, start: rh, ende: rh });
          let vorher = -1;
          mel.forEach(m => {
            const stufe = (((m[0].dn - rh) % 7) + 7) % 7;
            const passt = [0, 4, 3].filter(sf => [0, 2, 4].some(i => (sf + i) % 7 === stufe));
            const sf = passt.find(x => x !== vorher) ?? passt[0];
            vorher = sf;
            s.push([...m, { dn: lh + sf - (sf >= 4 ? 7 : 0), staff: 2 }]);
          });
        } else if (cfg.form === "akkordlinks") {                                // Akkord links, Melodie rechts
          for (const sf of [0, 3, 4, 0]) {
            const akk = lageNahe(ton - 7, sf, lh + 2);
            const melodie = dreiklang(rh, sf);
            s.push([...zus(akk, 2), { dn: melodie[0], staff: 1 }], ein(melodie[1], 1), ein(melodie[2], 1));
          }
        } else if (cfg.form === "phrase") {                                     // kurze Phrase: Kadenz mit Melodie
          const plan = [[0, [4, 2]], [3, [5, 3]], [4, [4, 6]], [0, [7, 4]]];
          for (const [sf, mel] of plan) {
            s.push([{ dn: rh + mel[0], staff: 1 }, { dn: lh + sf - (sf >= 4 ? 7 : 0), staff: 2 }]);
            s.push(ein(rh + mel[1], 1));
          }
        }
        break;
      }
      default: throw new Error("unbekannte Übungsart " + cfg.art);
    }
    const sys = cfg.art === "haende" || cfg.art === "folge" && cfg.bass ? "GF" : cfg.schluessel === "F" ? "F" : "G";
    return { schritte: s, fifths: f, mode: T.mode, schluessel: sys, zusammen: cfg.zusammen !== false, tonart: T.name };
  }

  /* ---------------------------------------------------------------- MusicXML
     Viertelnoten, 4/4; Akkorde als <chord/>; Klaviersystem mit backup. */
  function musicxml(u, titel = "Übung") {
    const sys = u.schluessel, zwei = sys === "GF";
    const proTakt = 4, takte = [];
    for (let i = 0; i < u.schritte.length; i += proTakt) takte.push(u.schritte.slice(i, i + proTakt));
    const esc = t => t.replace(/[<&>]/g, c => ({ "<": "&lt;", "&": "&amp;", ">": "&gt;" })[c]);
    const note = (n, chord, staff) => {
      const o = Math.floor(n.dn / 7), b = ((n.dn % 7) + 7) % 7, a = alterIn(BUCHST[b], u.fifths);
      return `<note>${chord ? "<chord/>" : ""}<pitch><step>${BUCHST[b]}</step>${a ? `<alter>${a}</alter>` : ""}<octave>${o}</octave></pitch>` +
             `<duration>1</duration><voice>${staff}</voice><type>quarter</type><staff>${staff}</staff></note>`;
    };
    const pause = (staff, d = 1) => `<note><rest/><duration>${d}</duration><voice>${staff}</voice><type>${d === 1 ? "quarter" : d === 2 ? "half" : d === 3 ? "half" : "whole"}</type>${d === 3 ? "<dot/>" : ""}<staff>${staff}</staff></note>`;
    const L = [];
    L.push('<?xml version="1.0" encoding="UTF-8"?>',
      '<score-partwise version="4.0">', `<work><work-title>${esc(titel)}</work-title></work>`,
      '<part-list><score-part id="P1"><part-name>Klavier</part-name></score-part></part-list>', '<part id="P1">');
    takte.forEach((t, mi) => {
      L.push(`<measure number="${mi + 1}">`);
      if (mi === 0) {
        const clefs = zwei ? '<clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>'
                           : sys === "F" ? "<clef><sign>F</sign><line>4</line></clef>" : "<clef><sign>G</sign><line>2</line></clef>";
        L.push(`<attributes><divisions>1</divisions><key><fifths>${u.fifths}</fifths><mode>${u.mode}</mode></key>` +
               `<time><beats>4</beats><beat-type>4</beat-type></time>${zwei ? "<staves>2</staves>" : ""}${clefs}</attributes>`,
               '<direction placement="above"><direction-type><words> </words></direction-type><sound tempo="60"/></direction>');
      }
      const systeme = zwei ? [1, 2] : [sys === "F" ? 2 : 1];
      systeme.forEach((staff, si) => {
        if (si) L.push(`<backup><duration>${t.length}</duration></backup>`);
        const xmlStaff = zwei ? staff : 1;
        for (const schritt of t) {
          const ns = schritt.filter(n => (zwei ? n.staff === staff : true)).sort((a, b) => a.dn - b.dn);
          if (!ns.length) { L.push(pause(xmlStaff)); continue; }
          ns.forEach((n, i) => L.push(note(n, i > 0, xmlStaff)));
        }
        if (t.length < proTakt) L.push(pause(xmlStaff, proTakt - t.length));
      });
      if (mi === takte.length - 1) L.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>');
      L.push("</measure>");
    });
    L.push("</part>", "</score-partwise>");
    return L.join("\n");
  }

  return { erzeugen, musicxml, TONARTEN, tonName, dnAus, midiAus, _rng: rng };
})();
