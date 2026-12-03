"use strict";
/* Kurs „Noten lesen“: Lehrplan (Stufen → Lektionen), Lernstand, Anpassung an
   schwache Töne und die Lektionsauswahl. Die Übungen erzeugt uebungen.js, die
   Auswertung macht lesen.js – hier steht nur, WAS in welcher Reihenfolge geübt wird.

   Auftrag (ChatGPT-Gespräch 2026-12-02, 9:02, vom Auftraggeber übergeben): „eine
   Serie solcher Lektionen“: C-D-E …, Tonleitern, „gut klingende Folgen“, Akkorde,
   eine Hand, zwei Hände, „besonders ein Trainer für den Bassschlüssel“.

   Lernstand (localStorage "notenfall.kurs"), je Lernende(r) – dieselbe Person wie
   im Lernermodell (Lerner.lernende(), seit 2026-12-03; vorher der Lehrer):
     lektionen[id] = { versuche, beste (Quote auf Anhieb), letzte, hilfe 0–2, bestanden }
     toene["G|60"] = { r (auf Anhieb richtig), f (Fehler), t (Summe s), n }   Schlüssel|MIDI
     verwechslungen["G|60>62"] = Anzahl (gelesen 60, gespielt 62)
   Bestanden: Mindestwerte aus den Einstellungen – Noten auf Anhieb (Vorgabe 100 %) und
   Rhythmus (Vorgabe 90 % der Abstände innerhalb ±25 % eines Schlags, tempofrei, lesen.js).
   „Hören und finden“ ohne Rhythmus. Bestanden → nach kurzer Pause automatisch die nächste
   Lektion (abschaltbar). Auftrag 2026-12-03: „nicht nur die treffsicherheit, sondern auch den
   rythmus testen und anzeigen. Automatisch weiter gehen wenn die Mingrenze erreicht ist z.B.
   Noten 100% Rythmus 90% in +/- toleranz. Toleranzen und mindestwerte in einstellungen setzbar.“
   Hilfe wird nach Bestehen eine Stufe zurückgenommen (Taste sofort → nach Fehler → nie);
   unter 60 % wieder eine Stufe mehr. Der Kurs braucht kein geladenes Stück.
*/
const Kurs = (() => {
  const KEY = "notenfall.kurs";
  const HILFE_TEXT = ["Tastenhilfe aus", "Taste nach Fehler", "Taste sichtbar"];

  /* ---------------------------------------------------------------- Lehrplan */
  const STUFEN = [
    { titel: "1 · Einzelne Töne (Violinschlüssel)", lektionen: [
      { id: "1.1", titel: "C – D – E", text: "Drei Töne um das eingestrichene C. Finde jeden Ton auf der Tastatur.",
        cfg: { art: "toene", toene: ["C4", "D4", "E4"], anzahl: 12 } },
      { id: "1.2", titel: "C bis G (Fünftonraum)", text: "Fünf Töne, ein Finger je Taste – Daumen auf C.",
        cfg: { art: "toene", toene: ["C4", "D4", "E4", "F4", "G4"], anzahl: 16 } },
      { id: "1.3", titel: "C-Dur-Tonleiter auf und ab", text: "Von C4 bis C5 und zurück, Ton für Ton.",
        cfg: { art: "tonleiter" } },
      { id: "1.4", titel: "Alle Töne der Oktave", text: "C4 bis C5 in kleinen Schritten und Terzen, nicht der Reihe nach.",
        cfg: { art: "bereich", von: "C4", bis: "C5", anzahl: 20 } },
      { id: "1.5", titel: "Hören und finden", text: "Der Ton erklingt zuerst – dann lesen und spielen.",
        cfg: { art: "toene", toene: ["C4", "D4", "E4", "F4", "G4"], anzahl: 12 }, vorspielen: true },
      { id: "1.6", titel: "Über und unter dem System", text: "Hilfslinien im Violinschlüssel: G3–C4 unten, A5–D6 oben.",
        cfg: { art: "toene", toene: ["G3", "A3", "B3", "C4", "D4", "G5", "A5", "B5", "C6", "D6"], anzahl: 16, sprung: true } },
    ] },
    { titel: "2 · Tonleitern und Muster", lektionen: [
      { id: "2.1", titel: "G-Dur", text: "Ein Kreuz: Fis.", cfg: { art: "tonleiter", tonart: "G" } },
      { id: "2.2", titel: "F-Dur", text: "Ein Be: B (statt H).", cfg: { art: "tonleiter", tonart: "F" } },
      { id: "2.3", titel: "D-Dur", text: "Zwei Kreuze: Fis und Cis.", cfg: { art: "tonleiter", tonart: "D" } },
      { id: "2.4", titel: "a-Moll", text: "Die Paralleltonart von C-Dur – gleiche Töne, Grundton A.", cfg: { art: "tonleiter", tonart: "a", lage: "A3" } },
      { id: "2.5", titel: "d-Moll", text: "Ein Be, Grundton D.", cfg: { art: "tonleiter", tonart: "d" } },
      { id: "2.6", titel: "e-Moll", text: "Ein Kreuz, Grundton E.", cfg: { art: "tonleiter", tonart: "e" } },
      { id: "2.7", titel: "Muster C–E–G–E", text: "Gebrochener Dreiklang, Stufe für Stufe durch die Tonleiter (Sequenz).",
        cfg: { art: "sequenz", motiv: [0, 2, 4, 2], stufen: [0, 1, 2, 3, 4] } },
      { id: "2.8", titel: "Muster C–D–E–G–E–D–C", text: "Eine kleine Melodie auf I., IV. und V. Stufe.",
        cfg: { art: "sequenz", motiv: [0, 1, 2, 4, 2, 1, 0], stufen: [0, 3, 4, 0] } },
    ] },
    { titel: "3 · Intervalle", lektionen: [
      { id: "3.1", titel: "Sekunden und Terzen", text: "Zwei Töne nacheinander: Nachbarton oder eine Taste ausgelassen.",
        cfg: { art: "intervall", intervalle: [2, 3], zusammen: false } },
      { id: "3.2", titel: "Quarten und Quinten", text: "Zwei Töne nacheinander, weiter auseinander.",
        cfg: { art: "intervall", intervalle: [4, 5], zusammen: false } },
      { id: "3.3", titel: "Oktaven", text: "Gleicher Name, acht Töne höher.",
        cfg: { art: "intervall", intervalle: [8], zusammen: false, stufen: [0, 1, 2, 3, 4, 2, 0] } },
      { id: "3.4", titel: "Terzen zusammen", text: "Beide Töne gleichzeitig anschlagen.",
        cfg: { art: "intervall", intervalle: [3], zusammen: true } },
      { id: "3.5", titel: "Quinten zusammen", text: "Beide Töne gleichzeitig.",
        cfg: { art: "intervall", intervalle: [5], zusammen: true } },
      { id: "3.6", titel: "Intervalle gemischt", text: "Sekunde bis Oktave, gleichzeitig.",
        cfg: { art: "intervall", intervalle: [3, 5, 2, 4, 6, 8], zusammen: true } },
    ] },
    { titel: "4 · Dreiklänge", lektionen: [
      { id: "4.1", titel: "Dreiklänge gebrochen", text: "C, d, e, F, G, a in C-Dur – Ton für Ton.",
        cfg: { art: "dreiklaenge", stufen: [0, 1, 2, 3, 4, 5], form: "gebrochen" } },
      { id: "4.2", titel: "Erst gebrochen, dann zusammen", text: "Jeden Dreiklang erst einzeln, dann als Akkord.",
        cfg: { art: "dreiklaenge", stufen: [0, 3, 4, 5], form: "beides" } },
      { id: "4.3", titel: "Dreiklänge zusammen", text: "Alle drei Töne gleichzeitig.",
        cfg: { art: "dreiklaenge", stufen: [0, 1, 2, 3, 4, 5, 4, 0], form: "zusammen" } },
      { id: "4.4", titel: "Dreiklänge in G-Dur", text: "G, a, h, C, D, e – mit Fis.",
        cfg: { art: "dreiklaenge", tonart: "G", lage: "G3", stufen: [0, 3, 4, 5, 1, 4, 0], form: "zusammen" } },
    ] },
    { titel: "5 · Akkordfolgen", lektionen: [
      { id: "5.1", titel: "Kadenz C – F – G – C", text: "I – IV – V – I in Grundstellung.",
        cfg: { art: "folge", stufen: [0, 3, 4, 0] } },
      { id: "5.2", titel: "C – a – F – G", text: "I – vi – IV – V.", cfg: { art: "folge", stufen: [0, 5, 3, 4] } },
      { id: "5.3", titel: "C – a – d – G", text: "I – vi – ii – V.", cfg: { art: "folge", stufen: [0, 5, 1, 4] } },
      { id: "5.4", titel: "C – G – a – F", text: "I – V – vi – IV.", cfg: { art: "folge", stufen: [0, 4, 5, 3] } },
      { id: "5.5", titel: "Kadenz mit Umkehrungen", text: "Die Hand bleibt liegen: gemeinsame Töne halten, die anderen rücken nur einen Schritt.",
        cfg: { art: "folge", stufen: [0, 3, 4, 0], umkehrungen: true } },
      { id: "5.6", titel: "Kadenz in G-Dur", text: "G – C – D – G mit Umkehrungen.",
        cfg: { art: "folge", tonart: "G", lage: "G3", stufen: [0, 3, 4, 0], umkehrungen: true } },
    ] },
    { titel: "6 · Bassschlüssel", lektionen: [
      { id: "6.1", titel: "Tonleiter im Bassschlüssel", text: "C3 bis C4: das C4 ist die erste Hilfslinie über dem System.",
        cfg: { art: "tonleiter", schluessel: "F", lage: "C3" } },
      { id: "6.2", titel: "Auf den Linien", text: "G2 – H2 – D3 – F3 – A3.",
        cfg: { art: "toene", schluessel: "F", toene: ["G2", "B2", "D3", "F3", "A3"], anzahl: 16, sprung: true } },
      { id: "6.3", titel: "In den Zwischenräumen", text: "A2 – C3 – E3 – G3.",
        cfg: { art: "toene", schluessel: "F", toene: ["A2", "C3", "E3", "G3"], anzahl: 16, sprung: true } },
      { id: "6.4", titel: "Linien und Zwischenräume", text: "Alle Töne von G2 bis A3.",
        cfg: { art: "bereich", schluessel: "F", von: "G2", bis: "A3", anzahl: 20 } },
      { id: "6.5", titel: "Über dem System", text: "H3, C4, D4, E4 – mit Hilfslinien.",
        cfg: { art: "toene", schluessel: "F", toene: ["G3", "A3", "B3", "C4", "D4", "E4"], anzahl: 16 } },
      { id: "6.6", titel: "Unter dem System", text: "F2, E2, D2, C2 – mit Hilfslinien.",
        cfg: { art: "toene", schluessel: "F", toene: ["C2", "D2", "E2", "F2", "G2", "A2"], anzahl: 16 } },
      { id: "6.7", titel: "Zwei Oktaven", text: "C2 bis C4 gemischt – ohne Linien zu zählen.",
        cfg: { art: "bereich", schluessel: "F", von: "C2", bis: "C4", anzahl: 24, sprung: true } },
      { id: "6.8", titel: "Ganzer Bassbereich", text: "E1 bis E4. Schwache Töne kommen öfter dran.",
        cfg: { art: "bereich", schluessel: "F", von: "E1", bis: "E4", anzahl: 24, sprung: true } },
    ] },
    { titel: "7 · Beide Hände", lektionen: [
      { id: "7.1", titel: "Rechte Hand allein", text: "Im Klaviersystem: oben Violin-, unten Bassschlüssel. Rechts C4–G4.",
        cfg: { art: "haende", form: "rechts" } },
      { id: "7.2", titel: "Linke Hand allein", text: "Links C3–G3 im Bassschlüssel.", cfg: { art: "haende", form: "links" } },
      { id: "7.3", titel: "Basston, dann Melodie", text: "Links der Grundton, rechts der Dreiklang Ton für Ton.",
        cfg: { art: "haende", form: "wechsel" } },
      { id: "7.4", titel: "Bass und Melodie zugleich", text: "Beide Hände gleichzeitig: links Basston, rechts Melodieton.",
        cfg: { art: "haende", form: "gleichzeitig" } },
      { id: "7.5", titel: "Akkord links, Melodie rechts", text: "Links der Dreiklang, rechts die Melodie darüber.",
        cfg: { art: "haende", form: "akkordlinks" } },
      { id: "7.6", titel: "Kleine Phrase beidhändig", text: "Eine Kadenz mit Melodie – kurzes Musikstück.",
        cfg: { art: "haende", form: "phrase" } },
    ] },
  ];
  const ALLE = STUFEN.flatMap((s, si) => s.lektionen.map(l => ({ ...l, stufe: si })));
  const lektion = id => ALLE.find(l => l.id === id);

  /* ---------------------------------------------------------------- Lernstand */
  let D = laden();
  function laden() {
    try { const d = JSON.parse(localStorage.getItem(KEY) || "null"); if (d && d.version === 1 && d.personen) return d; } catch (e) {}
    return { version: 1, personen: {} };
  }
  const speichern = () => { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) {} };
  function person() {
    const l = window.Lerner ? Lerner.lernende() : { id: "ich", name: "Ich" };
    if (!D.personen[l.id]) D.personen[l.id] = { name: l.name, lektionen: {}, toene: {}, verwechslungen: {} };
    D.personen[l.id].name = l.name;
    return D.personen[l.id];
  }
  const stand = id => person().lektionen[id] || { versuche: 0, beste: 0, letzte: null, hilfe: lektion(id).stufe === 0 ? 2 : 1, bestanden: false };

  /* Gewicht eines Tons für den Generator: Fehlerquote und Langsamkeit heben ihn an. */
  function gewicht(midi, schl) {
    const t = person().toene[schl + "|" + midi];
    if (!t || !t.n) return 1;
    const fq = t.f / (t.n + t.f), lahm = t.t / t.n > 3 ? 0.6 : 0;
    return 1 + 3 * fq + lahm;
  }

  function auswerten(lk, u, r) {
    const P = person(), st = stand(lk.id);
    const schl = staff => u.schluessel === "GF" ? (staff === 1 ? "F" : "G") : u.schluessel;
    for (const s of r.liste) for (const { p, staff } of s.noten) {
      const k = schl(staff) + "|" + p, t = P.toene[k] || (P.toene[k] = { r: 0, f: 0, t: 0, n: 0 });
      t.n++; t.t += Math.min(s.zeit, 20); if (s.ersterVersuch) t.r++; t.f += s.fehler ? 1 : 0;
    }
    for (const v of r.verwechslungen) {
      const k = u.schluessel[0] + "|" + v.soll + ">" + v.ist;
      P.verwechslungen[k] = (P.verwechslungen[k] || 0) + 1;
    }
    st.versuche++; st.letzte = r.quote; st.beste = Math.max(st.beste, r.quote);
    const rh = lk.vorspielen ? null : r.rhythmus;
    if (rh !== null && rh !== undefined) { st.rhythmus = rh; st.besterRhythmus = Math.max(st.besterRhythmus || 0, rh); }
    const E = ziele();
    st.jetzt = r.quote >= E.noten - 1e-9 && r.gespielt === r.schritte && (rh === null || rh === undefined || rh >= E.rhythmus - 1e-9);
    if (st.jetzt) { st.bestanden = true; st.hilfe = Math.max(0, st.hilfe - 1); }
    else if (r.quote < 0.6) st.hilfe = Math.min(2, st.hilfe + 1);
    P.lektionen[lk.id] = st;
    speichern();
    return st;
  }

  const ziele = () => { const E = window.Lerner ? Lerner.einstellungen() : {}; return { noten: (E.kursNoten ?? 100) / 100, rhythmus: (E.kursRhythmus ?? 90) / 100, tol: (E.kursToleranz ?? 25) / 100, auto: E.kursAuto !== false }; };

  /* Häufigste Verwechslungen als Text (für die Ergebnisanzeige). */
  function verwechslungsText(r, u) {
    const z = new Map();
    for (const v of r.verwechslungen) { const k = v.soll + ">" + v.ist; z.set(k, (z.get(k) || 0) + 1); }
    const nm = p => deName(p, u.fifths < 0);
    return [...z].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => { const [a, b] = k.split(">"); return `${nm(+b)} gespielt statt ${nm(+a)}` + (n > 1 ? ` (${n}×)` : ""); }).join(", ");
  }

  /* Deutscher Tonname mit Oktavzahl (wissenschaftlich: C4 = eingestrichenes c). */
  const DE_KREUZ = ["C", "Cis", "D", "Dis", "E", "F", "Fis", "G", "Gis", "A", "B", "H"];
  const DE_BE = ["C", "Des", "D", "Es", "E", "F", "Ges", "G", "As", "A", "B", "H"];
  const deName = (p, be) => (be ? DE_BE : DE_KREUZ)[p % 12] + (Math.floor(p / 12) - 1);

  /* ---------------------------------------------------------------- Ablauf */
  const K = { offen: false, laeuft: null, vorher: null, ergebnis: null, ansichtVorher: null };

  async function starten(id) {
    const lk = lektion(id); if (!lk) return;
    if (window.Lehrer && Lehrer.laeuft()) { alertBanner("Erst den Lehrer beenden"); return; }
    if (window.Tutor && Tutor.laeuft()) Tutor.stopp();
    if (window.Seiten) Seiten.zeigen("ueben");
    if (window.Lesen && Lesen.aktiv()) Lesen.stopp();
    if (!K.vorher && S.song && !S.song.lektion) K.vorher = { song: S.song, xml: sheet.xml, titel: document.title };
    if (K.ansichtVorher === null) K.ansichtVorher = S.ansicht;
    if (S.ansicht !== "noten") ansichtSetzen("noten");
    const st = stand(id);
    const u = Uebungen.erzeugen(lk.cfg, (Date.now() & 0xffffff) + st.versuche, gewicht);
    const xml = Uebungen.musicxml(u, lk.titel);
    if (!stueckLaden(xml, lk.titel, { lektion: true, zoom: 1.6 })) return;
    S.song.lektion = id;
    K.laeuft = id; K.ergebnis = null; zeigen();
    banner(lk.titel); setTimeout(() => banner(""), 1200);
    const r = await Lesen.start(S.song, { groups: S.song.groups.map((g, i) => i), hilfe: st.hilfe,
                                          zusammen: u.zusammen, vorspielen: !!lk.vorspielen, toleranz: ziele().tol });
    K.laeuft = null;
    if (!r) { zeigen(); return; }
    const neu = r.abgebrochen && !r.gespielt ? stand(id) : auswerten(lk, u, r);
    if (window.Kompetenz && r.gespielt) Kompetenz.ausLesen(lk.vorspielen ? { ...r, rhythmus: null } : r);
    K.ergebnis = { id, r, st: neu, verw: verwechslungsText(r, u), vorspielen: !!lk.vorspielen };
    zeigen();
    // automatisch weiter, wenn die Mindestwerte erreicht sind
    const nachher = ALLE[ALLE.findIndex(l => l.id === id) + 1];
    if (!r.abgebrochen && neu.jetzt && nachher && ziele().auto && K.offen) {
      const tok = K.auto = {};
      banner(`✓ Geschafft – gleich: ${nachher.id} ${nachher.titel}`);
      setTimeout(() => { banner(""); if (K.auto === tok && K.offen && !K.laeuft) starten(nachher.id); }, 2500);
    }
  }

  function zurueckZumStueck() {
    if (window.Lesen && Lesen.aktiv()) Lesen.stopp();
    if (K.vorher) {
      const v = K.vorher; K.vorher = null;
      S.song = v.song; S.pos = 0; ovCache = null; document.title = v.titel;
      el.loopA.max = el.loopB.max = v.song.measures.length - 1;
      buildHands(); layoutKeys(); sheet.zoomLektion = 0; loadSheetText(v.xml);
    } else if (S.song && S.song.lektion) {
      S.song = null; el.sheetWrap.hidden = true; el.drop.classList.remove("hidden"); el.play.disabled = true; el.lesenBtn.disabled = true;
      document.title = "Klavier – Noten lesen und üben";
    }
    if (K.ansichtVorher && K.ansichtVorher !== S.ansicht) ansichtSetzen(K.ansichtVorher);
    K.ansichtVorher = null;
  }

  /* ---------------------------------------------------------------- Oberfläche */
  const css = document.createElement("style");
  css.textContent = `
    #kurs { width:340px; flex:none; background:var(--panel); border-left:1px solid #333; overflow:auto; padding:10px 12px;
            position:relative; z-index:6; }   /* über der Ablagefläche (#drop, fixed) – sonst ohne Stück nicht klickbar (2026-12-03) */
    #kurs[hidden] { display:none; }
    #kurs h2 { font-size:15px; margin:2px 0 8px; display:flex; justify-content:space-between; align-items:center; }
    #kurs h3 { font-size:12px; color:var(--muted); text-transform:uppercase; letter-spacing:.04em; margin:14px 0 6px; }
    #kurs .lk { border:1px solid #3a3a3a; border-radius:6px; padding:6px 8px; margin:5px 0; cursor:pointer; }
    #kurs .lk:hover { border-color:#777; }
    #kurs .lk.cur { border-color:var(--acc); }
    #kurs .lk .t { display:flex; justify-content:space-between; gap:6px; font-weight:600; }
    #kurs .lk .x { color:var(--muted); font-size:12px; margin-top:2px; }
    #kurs .bar { height:4px; background:#333; border-radius:2px; margin-top:5px; overflow:hidden; }
    #kurs .bar > div { height:100%; background:#3bb273; }
    #kurs .erg { border:1px solid var(--acc); border-radius:6px; padding:8px; margin:6px 0 10px; }
    #kurs .erg .knoepfe { display:flex; gap:6px; margin-top:8px; flex-wrap:wrap; }
    #kurs .klein { font-size:12px; color:var(--muted); }
  `;
  document.head.append(css);
  const box = document.createElement("aside");
  box.id = "kurs"; box.hidden = true;
  el.main.append(box);

  const fmtQ = q => Math.round(100 * q) + " %";
  function naechste() { return ALLE.find(l => !stand(l.id).bestanden) || ALLE[ALLE.length - 1]; }

  function zeigen() {
    el.kursBtn.classList.toggle("on", K.offen);
    if (!K.offen) return;
    const P = person(), nx = naechste();
    let h = `<h2><span>📖 Noten lesen – ${P.name}</span><button id="kZu" title="Schließen (K)">✕</button></h2>`;
    if (K.laeuft) {
      const lk = lektion(K.laeuft);
      h += `<div class="erg"><b>${lk.titel}</b><div class="klein">${lk.text}</div>
            <div class="klein" style="margin-top:6px">Spiele die markierte Note bzw. den Akkord. → / Enter überspringt, Esc beendet.
            Eingabe: ${window.Midi && Midi.aktiv() ? "🎹 USB-Klavier" : window.Hoeren && Hoeren.aktiv() ? "🎤 Mikrofon" : "Bildschirmtastatur (klicken) – USB-Klavier oder Mikrofon unter ⚙ einschalten"}</div>
            <div class="knoepfe"><button id="kStopp">■ Beenden</button>${geraeteKnoepfe()}</div></div>`;
    } else if (K.ergebnis) {
      const { id, r, st, verw } = K.ergebnis, lk = lektion(id);
      const nachher = ALLE[ALLE.findIndex(l => l.id === id) + 1];
      const Z = ziele(), rh = K.ergebnis.vorspielen ? null : r.rhythmus;
      h += `<div class="erg"><b>${lk.titel}</b>
            <div style="margin:4px 0">Noten ${fmtQ(r.quote)} auf Anhieb <span class="klein">(Ziel ${fmtQ(Z.noten)})</span>
              ${rh !== null && rh !== undefined ? `<br>Rhythmus ${fmtQ(rh)} <span class="klein">(Ziel ${fmtQ(Z.rhythmus)}, ±${fmtQ(Z.tol)} eines Schlags, dein Tempo ♩ ≈ ${r.bpm})</span>` : `<br><span class="klein">Rhythmus: ${K.ergebnis.vorspielen ? "hier nicht bewertet (Hören und finden)" : "zu wenige Töne zum Messen"}</span>`}</div>
            <div class="klein">${r.gespielt} / ${r.schritte} Schritte · ${r.fehler} Fehler${r.uebersprungen ? " · " + r.uebersprungen + " übersprungen" : ""}${r.zeitMedian !== null ? " · " + r.zeitMedian.toFixed(1) + " s je Schritt" : ""}</div>
            ${verw ? `<div class="klein">Verwechselt: ${verw}</div>` : ""}
            <div class="klein">${st.jetzt ? "✓ Mindestwerte erreicht" + (Z.auto && nachher ? " – es geht gleich weiter" : "") : st.bestanden ? "früher schon bestanden" : "noch nicht erreicht"} · nächstes Mal: ${HILFE_TEXT[st.hilfe]}</div>
            <div class="knoepfe"><button id="kNochmal">↻ Nochmal (neue Noten)</button>${nachher ? `<button id="kNaechste">→ ${nachher.id} ${nachher.titel}</button>` : ""}</div></div>`;
    } else {
      h += `<div class="knoepfe" style="display:flex;gap:6px;flex-wrap:wrap"><button id="kWeiter">▶ Weiter: ${nx.id} ${nx.titel}</button>${geraeteKnoepfe()}
            ${K.vorher || (S.song && S.song.lektion) ? `<button id="kZurueck" title="Kurs verlassen, geladenes Stück wieder anzeigen">↩ Zum Stück</button>` : ""}</div>`;
    }
    for (const s of STUFEN) {
      h += `<h3>${s.titel}</h3>`;
      for (const l of s.lektionen) {
        const st = stand(l.id);
        h += `<div class="lk${l.id === (K.laeuft || (K.ergebnis && K.ergebnis.id)) ? " cur" : ""}" data-id="${l.id}" title="Starten">
              <div class="t"><span>${l.id} ${l.titel}</span><span>${st.bestanden ? "✓" : st.versuche ? fmtQ(st.beste) + (st.besterRhythmus !== undefined ? " · ♩" + fmtQ(st.besterRhythmus) : "") : ""}</span></div>
              <div class="x">${l.text}</div>
              <div class="x">${HILFE_TEXT[st.hilfe]}${st.versuche ? " · " + st.versuche + "× geübt" : ""}</div>
              <div class="bar"><div style="width:${Math.round(100 * st.beste)}%"></div></div></div>`;
      }
    }
    h += `<h3>Schwache Töne</h3><div class="klein">${schwacheToene() || "noch keine Daten"}</div>`;
    box.innerHTML = h;
    const $ = id => box.querySelector("#" + id);
    $("kZu").onclick = () => panel(false);
    box.onclick = () => { K.auto = null; };            // jeder Klick im Kurs hält das automatische Weitergehen an
    if ($("kStopp")) $("kStopp").onclick = () => Lesen.stopp();
    if ($("kNochmal")) $("kNochmal").onclick = () => starten(K.ergebnis.id);
    if ($("kNaechste")) $("kNaechste").onclick = () => starten(ALLE[ALLE.findIndex(l => l.id === K.ergebnis.id) + 1].id);
    if ($("kWeiter")) $("kWeiter").onclick = () => starten(nx.id);
    if ($("kUsb")) $("kUsb").onclick = async () => {
      await Geraete.midiSchalten(true);
      if (!Midi.aktiv()) alertBanner("Kein USB-Klavier gefunden – Kabel am USB-COMPUTER-Anschluss, Klavier an?");
      zeigen();
    };
    if ($("kMik")) $("kMik").onclick = async () => {
      await Geraete.mikSchalten(true);
      zeigen();
    };
    if ($("kZurueck")) $("kZurueck").onclick = () => { zurueckZumStueck(); zeigen(); };
    box.querySelectorAll(".lk").forEach(d => d.onclick = () => starten(d.dataset.id));
    const cur = box.querySelector(".lk.cur"); if (cur) cur.scrollIntoView({ block: "nearest" });
  }
  /* Eingabegerät direkt hier einschalten (dieselben Geräte-Einstellungen wie unter ⚙, Geraete). */
  function geraeteKnoepfe() {
    if (window.Midi && Midi.aktiv()) return `<span class="klein" style="align-self:center">🎹 ${Midi.geraete().join(", ")}</span>`;
    return (window.Midi ? `<button id="kUsb" title="Digitalpiano per USB verbinden (Web MIDI) – exakt, erkennt auch falsche Töne">🎹 USB-Klavier</button>` : "") +
           (window.Hoeren && !Hoeren.aktiv() ? `<button id="kMik" title="Akustisches Klavier über das Mikrofon hören">🎤 Mikrofon</button>` : "");
  }
  function schwacheToene() {
    const P = person();
    const nm = (schl, p) => (schl === "F" ? "Bass " : "Violin ") + deName(p, false);
    return Object.entries(P.toene).filter(([, t]) => t.n >= 2)
      .map(([k, t]) => ({ k, w: t.f / (t.n + t.f) + (t.t / t.n > 3 ? 0.2 : 0), t }))
      .filter(x => x.w > 0.15).sort((a, b) => b.w - a.w).slice(0, 8)
      .map(x => { const [s, p] = x.k.split("|"); return `${nm(s, +p)} (${x.t.f} Fehler, ${(x.t.t / x.t.n).toFixed(1)} s)`; }).join(" · ");
  }

  function panel(auf) {
    K.offen = auf === undefined ? !K.offen : auf;
    K.auto = null;
    box.hidden = !K.offen;
    if (K.offen && window.Lehrer && !el.lehrer.hidden) Lehrer.panel(false);
    if (K.offen && window.Tutor && Tutor.laeuft()) Tutor.stopp();      // Kurs und Tutor nicht gleichzeitig
    if (K.offen && window.Seiten) Seiten.zeigen("ueben");
    if (!K.offen && !K.laeuft && (K.vorher || (S.song && S.song.lektion))) zurueckZumStueck();
    zeigen();
    window.dispatchEvent(new Event("resize"));
  }

  return { panel, starten, laeuft: () => !!K.laeuft, stand, lektionen: () => ALLE, ziele, _intern: { STUFEN, ALLE, D: () => D, person, gewicht } };
})();
window.Kurs = Kurs;
