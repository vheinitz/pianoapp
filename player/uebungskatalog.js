"use strict";
/* Übungskatalog: zu jeder schwierigen Stelle eines Stücks eine gestufte Folge von Übungen,
   dazu allgemeine Aufgaben je Kompetenz und Stufe (Einstufungstest, Vorübungen).
   Alle Übungen haben das Format der KI-Antwort ("pianoapp.ki/1", siehe ki.js) und laufen
   als gemessene Übung (Tutor.uebung: Einzähler, Metronom, Fehleranalyse) – ohne KI.

   Auftrag (ChatGPT-Gespräch 2026-12-03, 18:34, vom Auftraggeber übergeben): „он нашел какие
   аккорды, нашел какие-то сложные места … и вот по каждой сложности вот набор упражнений для
   быстрого изучения этого произведения он ещё не предлагает“; Übungen als Schablonen, „куда
   код подставляет конкретные ноты, такты, темп и руку из MusicXML“.

   Zwei Quellen, ein Katalog (ChatGPT ebenda): Stellen aus der Werkanalyse (vorbeugend, Seite
   Werk) und Stellen aus dem eigenen Spiel (wiederkehrende Fehler, Seite Statistik).
   Bewährte Verfahren der Klaviermethodik, die hier als Schablonen stehen:
   - Akkordwechsel: Griffe einzeln → Wechsel hin und her → im Takt → Stelle im Stück.
   - Sprung: Zielton allein ansteuern (Sprung isoliert) → schneller → mit Umgebung.
   - Lauf: langsam → Rhythmisieren (punktiert lang–kurz und kurz–lang) → Tempo steigern.
   - Rhythmus: Rhythmus auf einem Ton (ohne Tonhöhen) → Stelle mit Metronom.
   - Zusammenspiel: Hände getrennt → zusammen langsam → Tempo steigern.
*/
const Katalog = (() => {
  const EN = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  const en = p => EN[((p % 12) + 12) % 12] + (Math.floor(p / 12) - 1);
  const HANDNAME = ["rechts", "links"];
  let nr = 0;
  const id = () => "k" + (++nr);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  /* zusammenhängende Takte zu Bereichen (höchstens 4 Takte) */
  function bereiche(takte) {
    const t = [...new Set(takte)].sort((a, b) => a - b), r = [];
    for (const x of t) { const l = r[r.length - 1]; if (l && x === l[1] + 1 && x - l[0] < 4) l[1] = x; else r.push([x, x]); }
    return r;
  }
  /* Einsätze einer Hand (oberster Ton rechts, unterster links) */
  function einsaetze(song, g, takt0, takt1) {
    const on = [];
    for (const n of song.notes) {
      if (n.g !== g || n.mi + 1 < takt0 || n.mi + 1 > takt1) continue;
      const o = on[on.length - 1];
      if (o && n.start - o.t < 0.03) o.p = g === 0 ? Math.max(o.p, n.pitch) : Math.min(o.p, n.pitch);
      else on.push({ t: n.start, q: n.q, p: n.pitch, mi: n.mi });
    }
    return on;
  }

  /* ------------------------------------------------ Stellen aus der Werkanalyse */
  function stellen(song, sb) {
    const S2 = [], zwei = song.groups.length > 1;
    // Akkordwechsel: die häufigsten verschiedenen Paare
    const paare = new Map();
    // A→B und B→A sind derselbe Wechsel (geübt wird hin und her)
    for (const w of sb.wechselStellen || []) { const k = [w.von, w.nach].sort().join("↔"); if (!paare.has(k)) paare.set(k, { ...w, takte: [] }); paare.get(k).takte.push(w.takt); }
    [...paare.values()].sort((a, b) => b.takte.length - a.takte.length).slice(0, 4).forEach(w => S2.push({
      art: "akkordwechsel", komp: "akkorde", takte: [Math.max(1, w.takt - (w.takt0 < w.takt ? 1 : 0)), w.takt],
      titel: `Akkordwechsel ${Analyse.deAkkord(w.von)} ↔ ${Analyse.deAkkord(w.nach)}`,
      grund: `${w.takte.length}× im Stück (T. ${w.takte.slice(0, 6).join(", ")}${w.takte.length > 6 ? " …" : ""})`, daten: w, hand: zwei ? "links" : "rechts" }));
    // Sprünge
    const gesehen = new Set();
    for (const s of sb.spruenge) {
      const k = s.g + "|" + s.takt; if (gesehen.has(k)) continue; gesehen.add(k);
      if (gesehen.size > 4) break;
      S2.push({ art: "sprung", komp: "spruenge", takte: [Math.max(1, s.takt - 1), s.takt], hand: HANDNAME[s.g] || "rechts",
        titel: `Sprung ${Analyse.notenName(s.von)} → ${Analyse.notenName(s.nach)}`, grund: `T. ${s.takt}, ${song.groups[s.g].name}, ${Math.abs(s.nach - s.von)} Halbtöne`, daten: s });
    }
    // Läufe
    for (const l of sb.laeufe.slice(0, 4)) S2.push({ art: "lauf", komp: "laeufe", takte: [l.takt0, l.takt1], hand: HANDNAME[l.g] || "rechts",
      titel: `Lauf T. ${l.takt0}${l.takt1 > l.takt0 ? "–" + l.takt1 : ""}`, grund: `${song.groups[l.g].name}, ${l.noten} schnelle Töne`, daten: l });
    // Rhythmus
    const rt = bereiche([...sb.rhythmus.synTakte, ...sb.rhythmus.triTakte]).slice(0, 3);
    for (const [a, b] of rt) {
      const syn = sb.rhythmus.synTakte.some(t => t >= a && t <= b), tri = sb.rhythmus.triTakte.some(t => t >= a && t <= b);
      S2.push({ art: "rhythmus", komp: "rhythmus", takte: [a, b], hand: "rechts", titel: `Rhythmus T. ${a}${b > a ? "–" + b : ""}`,
        grund: [syn ? "Synkopen" : "", tri ? "Triolen" : ""].filter(Boolean).join(", "), daten: { a, b } });
    }
    // Zusammenspiel der Hände
    for (const [a, b] of bereiche(sb.unabhTakte || []).slice(0, 3))
      S2.push({ art: "koordination", komp: "koordination", takte: [a, b], hand: "beide", titel: `Hände zusammen T. ${a}${b > a ? "–" + b : ""}`,
        grund: "beide Hände mit verschiedenem Rhythmus", daten: { a, b } });
    return S2;
  }

  /* ------------------------------------------------ Stellen aus dem eigenen Spiel */
  /* wiederkehrende Fehler (in ≥ 2 Sitzungen) oder Trefferquote < 60 % bei ≥ 3 Versuchen */
  function stellenAusSpiel(song) {
    const d = Lerner.daten(); if (!d) return [];
    const byK = new Map(song.notes.map(n => [n.k, n]));
    const schlecht = Object.entries(d.noten).filter(([k, s]) => byK.has(+k) || byK.has(k)).filter(([k, s]) => s.fs.length >= 2 || (s.n >= 3 && s.ok / s.n < 0.6));
    const proTakt = new Map();
    for (const [k, s] of schlecht) {
      const n = byK.get(+k) || byK.get(k), t = n.mi + 1;
      const e = proTakt.get(t) || { n: 0, f: {}, g: new Set() };
      e.n++; e.g.add(n.g); for (const [c, x] of Object.entries(s.f)) e.f[c] = (e.f[c] || 0) + x;
      proTakt.set(t, e);
    }
    return bereiche([...proTakt.keys()]).map(([a, b]) => {
      const f = {}, gs = new Set(); let n = 0;
      for (let t = a; t <= b; t++) { const e = proTakt.get(t); if (!e) continue; n += e.n; e.g.forEach(g => gs.add(g)); for (const [c, x] of Object.entries(e.f)) f[c] = (f[c] || 0) + x; }
      const haupt = Object.entries(f).sort((x, y) => y[1] - x[1])[0];
      const komp = window.Kompetenz ? Kompetenz.ursacheFuerTakte(song, a, b, haupt ? haupt[0] : "sub") : "notenlesenG";
      return { art: "spiel", komp, takte: [a, b], hand: gs.size > 1 ? "beide" : HANDNAME[[...gs][0]] || "rechts", gewicht: n,
        titel: `T. ${a}${b > a ? "–" + b : ""}: wiederkehrende Fehler`, grund: `${n} Töne, meist ${haupt ? Analyse.KLASSEN[haupt[0]].name : "–"}`, daten: { f } };
    }).sort((x, y) => y.gewicht - x.gewicht).slice(0, 5);
  }

  /* ------------------------------------------------ Übungen zu einer Stelle */
  const takte = (s, titel, tempo, hand, wdh = 3) => ({ id: id(), typ: "takte", titel, takte: s.takte.slice(), tempo_prozent: tempo, hand: hand || s.hand, wiederholungen: wdh });
  function uebungen(s, song) {
    const d = s.daten, U = [];
    if (s.art === "akkordwechsel") {
      U.push({ id: id(), typ: "akkordfolge", titel: "Griffe einzeln", akkorde: [d.von, d.nach], schlaege_je_akkord: 4, hand: s.hand, tempo_bpm: 50, wiederholungen: 3 });
      U.push({ id: id(), typ: "akkordfolge", titel: "Wechsel hin und her", akkorde: [d.von, d.nach, d.von, d.nach, d.von, d.nach], schlaege_je_akkord: 2, hand: s.hand, tempo_bpm: 60, wiederholungen: 3 });
      U.push({ id: id(), typ: "akkordfolge", titel: "Wechsel im Takt", akkorde: [d.von, d.nach, d.von, d.nach, d.von, d.nach, d.von, d.nach], schlaege_je_akkord: 1, hand: s.hand, tempo_bpm: 72, wiederholungen: 3 });
      U.push(takte(s, "Stelle langsam", 60, "beide"), takte(s, "Stelle im Tempo", 100, "beide"));
    } else if (s.art === "sprung") {
      const t = []; for (let i = 0; i < 4; i++) t.push(en(d.von), en(d.nach));
      U.push({ id: id(), typ: "toene", titel: "Sprung allein", toene: t, dauern: [1], hand: s.hand, tempo_bpm: 50, wiederholungen: 3 });
      U.push({ id: id(), typ: "toene", titel: "Sprung schneller", toene: t, dauern: [0.5], hand: s.hand, tempo_bpm: 60, wiederholungen: 3 });
      U.push(takte(s, "mit Umgebung langsam", 60), takte(s, "mit Umgebung im Tempo", 100));
    } else if (s.art === "lauf") {
      const t = einsaetze(song, d.g, d.takt0, d.takt1).slice(0, 32).map(o => en(o.p));
      U.push(takte(s, "langsam", 50));
      if (t.length >= 4) {
        const gerade = t.length % 2 ? t.concat(t[t.length - 1]) : t;
        U.push({ id: id(), typ: "toene", titel: "Rhythmisiert lang–kurz", toene: gerade, dauern: [0.75, 0.25], hand: s.hand, tempo_bpm: 60, wiederholungen: 3 });
        U.push({ id: id(), typ: "toene", titel: "Rhythmisiert kurz–lang", toene: gerade, dauern: [0.25, 0.75], hand: s.hand, tempo_bpm: 60, wiederholungen: 3 });
      }
      U.push(takte(s, "80 %", 80), takte(s, "im Tempo", 100));
    } else if (s.art === "rhythmus") {
      const g = 0, on = einsaetze(song, g, d.a, d.b), ende = song.measures[d.b] ? song.measures[d.b].q : null;
      const dauern = on.map((o, i) => +(((i + 1 < on.length ? on[i + 1].q : ende ?? o.q + 1) - o.q)).toFixed(3)).filter(x => x > 0).map(x => Math.min(4, x)).slice(0, 32);
      if (dauern.length) U.push({ id: id(), typ: "toene", titel: "Rhythmus auf einem Ton", toene: dauern.map(() => "C4"), dauern, hand: "rechts", tempo_bpm: Math.min(72, Math.round((song.tempo || 80) * 0.7)), wiederholungen: 3 });
      U.push(takte(s, "Stelle langsam (Metronom)", 60), takte(s, "im Tempo", 100));
    } else if (s.art === "koordination") {
      U.push(takte(s, "rechte Hand allein", 70, "rechts"), takte(s, "linke Hand allein", 70, "links"),
             takte(s, "beide langsam", 50, "beide"), takte(s, "beide 80 %", 80, "beide"), takte(s, "beide im Tempo", 100, "beide"));
    } else {                                        // Stelle aus dem Spiel
      if (s.hand === "beide" && song.groups.length > 1) U.push(takte(s, "rechte Hand allein", 60, "rechts"), takte(s, "linke Hand allein", 60, "links"));
      U.push(takte(s, "langsam", 60), takte(s, "80 %", 80), takte(s, "im Tempo", 100));
    }
    return U;
  }

  /* ------------------------------------------------ Aufgaben je Kompetenz und Stufe 1–5 */
  /* Stufen sind Schwierigkeitsstufen der Aufgabe (nicht des Menschen): dieselbe Skala gilt
     für Einstufungstest, Vorübungen und die Anforderungen eines Stücks (kompetenz.js). */
  const WEISS = [0, 2, 4, 5, 7, 9, 11];
  const weissIn = (lo, hi) => { const r = []; for (let p = lo; p <= hi; p++) if (WEISS.includes(p % 12)) r.push(p); return r; };
  function lesen(seed, lo, hi, maxSchritt, chrom, links) {
    const r = Uebungen._rng(seed), menge = chrom ? Array.from({ length: hi - lo + 1 }, (_, i) => lo + i) : weissIn(lo, hi);
    let i = Math.floor(menge.length / 2); const t = [];
    for (let k = 0; k < 8; k++) {
      t.push(en(menge[i]));
      const sch = 1 + Math.floor(r() * (chrom ? Math.round(maxSchritt * 1.7) : maxSchritt));   // chromatisch: Schritte in Halbtönen
      let dir = r() < 0.5 ? -1 : 1; if (i + dir * sch < 0 || i + dir * sch >= menge.length) dir = -dir;
      i = clamp(i + dir * sch, 0, menge.length - 1);
    }
    return { typ: "toene", toene: t, dauern: [1], hand: links ? "links" : "rechts" };
  }
  const AUFGABEN = {
    notenlesenG: (s, seed) => ({ ...lesen(seed, ...[[60, 67, 1], [60, 72, 2], [57, 76, 4], [53, 81, 5], [53, 84, 5]][s - 1], s === 5, false), tempo_bpm: s <= 2 ? 50 : 60 }),
    notenlesenF: (s, seed) => ({ ...lesen(seed, ...[[48, 55, 1], [48, 60, 2], [41, 60, 4], [36, 64, 5], [36, 64, 5]][s - 1], s === 5, true), tempo_bpm: s <= 2 ? 50 : 60 }),
    rhythmus: s => ({ typ: "rhythmus", ton: "C4", hand: "rechts", tempo_bpm: 60, muster: [
      [1, 1, 2, 1, 1, 2], [1, 0.5, 0.5, 1, 1, 0.5, 0.5, 0.5, 0.5, 2], [1.5, 0.5, 1, 1, 1.5, 0.5, 2],
      [0.5, 1, 0.5, 1, 1, 0.5, 1, 0.5, 2], [1 / 3, 1 / 3, 1 / 3, 1, 0.25, 0.25, 0.5, 1, 2]][s - 1] }),
    akkorde: s => ({ typ: "akkordfolge", hand: "rechts", ...[
      { akkorde: ["C", "F", "C", "G"], schlaege_je_akkord: 4, tempo_bpm: 60 },
      { akkorde: ["C", "Am", "F", "G"], schlaege_je_akkord: 2, tempo_bpm: 60 },
      { akkorde: ["C", "Em", "Am", "Dm", "G", "C"], schlaege_je_akkord: 2, tempo_bpm: 80 },
      { akkorde: ["C", "Am", "Dm", "G7", "C"], schlaege_je_akkord: 1, tempo_bpm: 72 },
      { akkorde: ["Cmaj7", "Am7", "Dm7", "G7", "Em7", "A7", "Dm7", "G7"], schlaege_je_akkord: 1, tempo_bpm: 90 }][s - 1] }),
    spruenge: s => { const [a, b, d, bpm] = [[60, 67, 1, 60], [60, 72, 1, 60], [60, 76, 1, 60], [60, 84, 1, 60], [60, 84, 0.5, 72]][s - 1];
      const t = []; for (let i = 0; i < 4; i++) t.push(en(a), en(b)); return { typ: "toene", toene: t, dauern: [d], hand: "rechts", tempo_bpm: bpm }; },
    laeufe: s => { const [d, bpm] = [[1, 60], [0.5, 60], [0.5, 84], [0.25, 60], [0.25, 80]][s - 1];
      const f = ["C4", "D4", "E4", "F4", "G4", "F4", "E4", "D4"], t = d < 0.5 ? f.concat(f) : f;
      return { typ: "toene", toene: t.concat("C4"), dauern: [d], hand: "rechts", tempo_bpm: bpm }; },
    koordination: s => ({ typ: "toene", hand: "beide", ...[
      { toene: ["C3+C4", "D3+D4", "E3+E4", "F3+F4", "G3+G4", "F3+F4", "E3+E4", "D3+D4", "C3+C4"], dauern: [1], tempo_bpm: 60 },
      { toene: ["C3+C4", "B2+D4", "A2+E4", "G2+F4", "F2+G4", "G2+F4", "A2+E4", "B2+D4", "C3+C4"], dauern: [1], tempo_bpm: 60 },
      { toene: ["C3+E3+G3+E4", "C3+E3+G3+F4", "B2+D3+G3+G4", "B2+D3+G3+D4", "A2+C3+F3+F4", "A2+C3+F3+A4", "B2+D3+G3+G4", "C3+E3+G3+C4"], dauern: [1], tempo_bpm: 60 },
      { toene: ["C3+E4", "F4", "G3+G4", "E4", "F3+A4", "G4", "G3+F4", "D4", "C3+C4"], dauern: [1], tempo_bpm: 66 },
      { toene: ["C3+E4", "F4", "G3+G4", "A4", "F3+G4", "F4", "G3+E4", "D4", "C3+E4", "G4", "A3+C5", "B4", "F3+A4", "G4", "G3+F4", "D4", "C3+C4"], dauern: [0.5], tempo_bpm: 72 }][s - 1] }),
  };
  function aufgabe(komp, stufe, seed = 1) {
    const f = AUFGABEN[komp]; if (!f) return null;
    const s = clamp(Math.round(stufe), 1, 5);
    return { id: id(), titel: `${Kompetenz.KOMP[komp].name} – Stufe ${s}`, wiederholungen: 3, ...f(s, seed * 7919 + s) };
  }

  /* ------------------------------------------------ Ausführen (gemessen, ohne KI) */
  let vorher = null;                                  // Stück, zu dem nach erzeugten Übungen zurückgekehrt wird
  function zurueck() {
    if (vorher) { const v = vorher; vorher = null; stueckLaden(v.text, v.name); }
  }
  /* u: Übung im KI-Format. opt: { einmal, tol, quelle, bleiben (nicht zum Stück zurück), info } */
  async function starten(u, opt = {}) {
    if (u.typ === "takte" || u.typ === "artikulation") {
      if (vorher) zurueck();
      const s = S.song; if (!s || s.lektion) { alertBanner("Erst das Stück laden"); return null; }
      const a = clamp(u.takte[0], 1, s.measures.length - 1), b = clamp(u.takte[1], a, s.measures.length - 1);
      const gs = { rechts: [0], links: [1], beide: [0, 1] }[u.hand || "beide"] || [0, 1];
      return Tutor.uebung({ titel: u.titel, t0: s.measures[a - 1].start, t1: s.measures[b].start, tempo: clamp(u.tempo_prozent ?? 70, 20, 150),
        gruppen: gs.filter(g => g < s.groups.length).length ? gs.filter(g => g < s.groups.length) : [0], wdh: u.wiederholungen ?? 3, tol: opt.tol, einmal: opt.einmal,
        quelle: opt.quelle || "uebung", aufTon: opt.aufTon, info: opt.info || `T. ${a}${b > a ? "–" + b : ""}` });
    }
    const r = KI.pruefen(u, S.song || { measures: [{}, {}], groups: [{}, {}] });
    if (r.fehler.length) { alertBanner(r.fehler[0]); return null; }
    if (!vorher && S.song && !S.song.lektion && S.stueckText) vorher = { text: S.stueckText, name: S.stueckName };
    const xml = KI.uebungXml(u, r.schritte, 0);
    Seiten.zeigen("ueben");
    if (S.ansicht !== "noten") ansichtSetzen("noten");
    if (!stueckLaden(xml, u.titel || "Übung", { lektion: true, zoom: 1.4 })) return null;
    S.song.lektion = "katalog";
    await new Promise(res => setTimeout(res, 300));
    const erg = await Tutor.uebung({ titel: u.titel || "Übung", t0: 0, t1: S.song.duration + 0.01, tempo: 100, gruppen: S.song.groups.map((g, i) => i),
      wdh: u.wiederholungen ?? 3, tol: opt.tol, einmal: opt.einmal, quelle: opt.quelle || "uebung", aufTon: opt.aufTon, info: opt.info || KI.beschreibung(u) });
    if (!opt.bleiben) zurueck();
    return erg;
  }

  /* ------------------------------------------------ Seite Werk: Stellen und Übungen */
  function werkKarte(song, sb) {
    const st = stellen(song, sb);
    const div = document.createElement("div"); div.className = "karte";
    div.innerHTML = `<h3 style="margin-top:0">Schwierige Stellen – Übungen</h3>
      <div class="klein">Aus der Werkanalyse, vorbeugend. Jede Übung läuft gemessen (Einzähler, Metronom) – Esc bricht ab; erzeugte Übungen kehren danach zum Stück zurück.
        Was dir beim Spielen wirklich schwerfällt, steht unter Statistik → „Jetzt wichtig“.</div>
      ${st.length ? st.map((s, i) => `<div class="stelle" style="margin:8px 0;padding:6px 10px;background:#1c1c1c;border-left:3px solid #338ced;border-radius:0 6px 6px 0">
        <b>${esc(s.titel)}</b> <span class="klein">${esc(s.grund)} · ${esc(Kompetenz.KOMP[s.komp].name)}</span>
        <button data-hin="${i}" title="Zur Stelle springen">↗ T. ${s.takte[0]}</button>
        <div class="zeile">${uebungen(s, song).map((u, j) => `<button data-s="${i}" data-u="${j}" title="${esc(KI.beschreibung(u))}">${j + 1}. ${esc(u.titel)}</button>`).join(" ")}</div></div>`).join("")
        : `<p class="klein">Keine auffälligen Stellen gefunden.</p>`}`;
    const liste = st.map(s => uebungen(s, song));
    div.querySelectorAll("button[data-u]").forEach(b => b.onclick = () => starten(liste[+b.dataset.s][+b.dataset.u]));
    div.querySelectorAll("button[data-hin]").forEach(b => b.onclick = () => { const s = st[+b.dataset.hin]; Seiten.zeigen("ueben"); seek(song.measures[s.takte[0] - 1].start); });
    return div;
  }

  window.addEventListener("stueck", e => { if (!e.detail.lektion && vorher && S.stueckText !== vorher.text) vorher = null; });
  return { stellen, stellenAusSpiel, uebungen, aufgabe, starten, zurueck, werkKarte, en, bereiche };
})();
window.Katalog = Katalog;
