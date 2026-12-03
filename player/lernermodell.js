"use strict";
/* Lernermodell (Begriff aus den intelligenten tutoriellen Systemen, ITS): was
   die/der Lernende in welchem Stück kann – pro Phrase eine Beherrschungsstufe
   (Mastery Learning), pro Note die Fehlergeschichte, dazu alle Versuche.
   Daneben das Beiblatt eines Stücks (Phrasen, Übeabschnitte, Fingersatz-
   Varianten): gehört zum Werk, nicht zur Person.

   Auftrag (ChatGPT-Gespräch 2026-12-03, 8:30, vom Auftraggeber übergeben):
   „запоминать слабые места, не просто глупо повторять“; „какой-то уровень
   владения произведением … и к этому уровню привязаны допущения к погрешностям
   по времени“; „если человек садится через какое-то длительное время, то надо
   проверить все фразы“. Entscheidung 2026-12-03: Fachbegriffe statt der
   ChatGPT-Namen („Mastery & Retention Model“ → Lernermodell mit Behalten).

   Beherrschungsstufen (je Phrase; Toleranz = erlaubte Abweichung des Einsatzes
   in Anteilen eines Schlags, Tempo = Mindesttempo in % für einen sauberen
   Durchgang; Startwerte, nicht kalibriert – in den Einstellungen änderbar):
     1 Kennenlernen  ±30 %   –      2 Erarbeiten  ±20 %  ≥ 60 %
     3 Sicher        ±12 %  ≥ 80 %  4 Gefestigt   ± 7 %  ≥ 100 %
     5 Beherrscht    ± 4 %  ≥ 100 %
   Aufstieg nach 2 sauberen Durchgängen in Folge; 4 → 5 erst in einer späteren
   Sitzung (verteilte Wiederholung). Behalten: nach „pauseTage“ ohne Üben wird
   jede Phrase ab Stufe 2 erst kontrolliert; misslingt das, eine Stufe zurück.

   Speicher (localStorage, beide als JSON exportierbar):
   "notenfall.lernen" = {
     version: 1, lernende: [{id, name}], aktiv,
     stuecke: { <fingerabdruck>: { titel, takte } },
     kompetenz: { <lernende>: {…kompetenz.js} },
     daten: { "<lernende>|<stück>": {
       zuletzt,                                   // ISO-Zeit der letzten Sitzung
       phrasen: { <pid>: { stufe, tempo, serie, zuletzt, sauberSitzung, pruefen } },
       noten:   { <k>: { n, ok, f: { <fehlerklasse>: anzahl }, fs: [sitzung…], zuletzt: [1|0…] } },
       plan:    { weg, uebungen: [ {…KI-Übung, quelle, angenommen} ] },
       versuche: [ { zeit, sitzung, phrase, von, bis, hand, tempo, stufe, modus, hilfe,
                     ergebnis: {…analyse.js}, entscheidung } ] } } }
   "notenfall.werk"   = { <fingerabdruck>: {
       phrasen: { auto: [q…], hand: [q…]|null, abschnitte: { <pid>: [q…] } },
       fingersatz: { aktiv, varianten: [ { id, name, finger: { <k>: 1–5 } } ] } } }
   q = Lage im Notentext in Vierteln ab Stückanfang (unabhängig vom Tempo).
   Ein Versuch ist wie eine xAPI-Aussage gebaut (Akteur – Verb – Objekt – Ergebnis).
*/
const Lerner = (() => {
  const KEY = "notenfall.lernen", WKEY = "notenfall.werk";
  const STUFEN = ["", "Kennenlernen", "Erarbeiten", "Sicher", "Gefestigt", "Beherrscht"];
  const VORGABEN = {
    toleranz: [0, 0.30, 0.20, 0.12, 0.07, 0.04],   // je Stufe, Anteil eines Schlags
    tempoZiel: [0, 0, 60, 80, 100, 100],           // je Stufe, % des Originaltempos
    startTempo: 60, pauseTage: 3, metronom: true, einzaehlen: true, sprache: false, lehrer: "coach",
    kursNoten: 100, kursRhythmus: 90, kursToleranz: 25, kursAuto: true,   // Kurs: Mindestwerte in %, Toleranz in % eines Schlags (2026-12-03)
  };
  const leer = () => ({ version: 1, lernende: [], aktiv: null, stuecke: {}, daten: {} });
  const lies = (k, def) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v ?? def; } catch (e) { return def; } };
  let D = lies(KEY, null);
  if (!D || D.version !== 1) D = leer();
  let W = lies(WKEY, {}) || {};
  let E = { ...VORGABEN, ...(lies("notenfall.tutor", {}) || {}) };
  const speichern = () => { try { localStorage.setItem(KEY, JSON.stringify(D)); localStorage.setItem(WKEY, JSON.stringify(W)); } catch (e) { console.warn(e); } };
  const neueId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // Lernende aus dem abgeschalteten Lehrer übernehmen (gleiche Personen, gleiche IDs)
  if (!D.lernende.length) {
    const alt = lies("notenfall.lehrer", null);
    if (alt && Array.isArray(alt.lernende) && alt.lernende.length) { D.lernende = alt.lernende.map(l => ({ id: l.id, name: l.name })); D.aktiv = alt.aktiv; }
  }
  function lernende() {
    if (!D.lernende.length) { D.lernende.push({ id: neueId(), name: "Ich" }); D.aktiv = D.lernende[0].id; speichern(); }
    if (!D.lernende.some(l => l.id === D.aktiv)) D.aktiv = D.lernende[0].id;
    return D.lernende.find(l => l.id === D.aktiv);
  }

  /* Stück = Fingerabdruck der Noten aus der Lage im Notentext (wie früher im Lehrer). */
  function fingerabdruck(song) {
    let h = 0x811c9dc5;
    for (const n of song.notes) {
      const v = n.pitch * 1000003 + Math.round((n.q ?? n.start) * 48);
      h = Math.imul(h ^ (v & 0xffff), 16777619); h = Math.imul(h ^ (v >>> 16), 16777619);
    }
    return (h >>> 0).toString(16) + "-" + song.notes.length;
  }
  let fp = null, beiAenderung = [];
  function stueckGeladen(song, name) {
    fp = fingerabdruck(song);
    D.stuecke[fp] = { titel: (song.titel || name || "").trim() || name, takte: song.measures.length - 1 };
    speichern();
    beiAenderung.forEach(f => f());
  }
  function daten() {
    if (!fp) return null;
    const key = lernende().id + "|" + fp;
    let d = D.daten[key];
    if (!d) d = D.daten[key] = { zuletzt: null, phrasen: {}, noten: {}, plan: { weg: "reihe", uebungen: [] }, versuche: [] };
    if (!d.plan) d.plan = { weg: "reihe", uebungen: [] };
    return d;
  }
  function werk() {
    if (!fp) return null;
    let w = W[fp];
    if (!w) w = W[fp] = { phrasen: { auto: null, hand: null, abschnitte: {} }, fingersatz: { aktiv: null, varianten: [] } };
    return w;
  }

  /* Kompetenzprofil je Person, unabhängig vom Stück (kompetenz.js); liegt in derselben
     Datei, damit Export/Import es mitnimmt. Seit 2026-12-03. */
  function kompetenz() {
    const id = lernende().id;
    D.kompetenz = D.kompetenz || {};
    return D.kompetenz[id] || (D.kompetenz[id] = { komp: {}, tests: [], zuletzt: null, hinweis: null });
  }

  /* -------------------------------------------------------------- Sitzung */
  let sitzung = null;
  /* Beginn einer Übesitzung: Behalten prüfen. Liefert die Phrasen, die erst
     kontrolliert werden müssen (lange Pause seit dem letzten Üben). */
  function sitzungBeginnen() {
    const d = daten(); if (!d) return [];
    sitzung = new Date().toISOString().slice(0, 16);
    const pause = d.zuletzt ? (Date.now() - Date.parse(d.zuletzt)) / 864e5 : 0;
    const pruefen = [];
    if (pause >= E.pauseTage)
      for (const [pid, p] of Object.entries(d.phrasen)) if (p.stufe >= 2) { p.pruefen = true; pruefen.push(pid); }
    d.zuletzt = new Date().toISOString();
    speichern();
    return pruefen;
  }
  function phrase(pid) {
    const d = daten(); if (!d) return null;
    return d.phrasen[pid] || (d.phrasen[pid] = { stufe: 1, tempo: E.startTempo, serie: 0, zuletzt: null, sauberSitzung: null, pruefen: false });
  }

  /* Versuch eintragen: Notenstatistik, Phrasenstand. analyse = Ergebnis aus
     Analyse.vergleich (notes[] mit k und fehler). Liefert die Stufenänderung. */
  function erfassen(v, analyse) {
    const d = daten(); if (!d) return null;
    v.zeit = new Date().toISOString(); v.sitzung = sitzung; v.lernende = lernende().id; v.stueck = fp;
    if (analyse) for (const n of analyse.notes) {
      const s = d.noten[n.k] || (d.noten[n.k] = { n: 0, ok: 0, f: {}, fs: [], zuletzt: [] });
      s.n++;
      const fehler = n.fehler || [];
      if (!fehler.length) s.ok++;
      for (const f of fehler) s.f[f] = (s.f[f] || 0) + 1;
      if (fehler.length && !s.fs.includes(sitzung)) { s.fs.push(sitzung); if (s.fs.length > 6) s.fs.shift(); }   // wiederkehrend?
      s.zuletzt.push(fehler.length ? 0 : 1); if (s.zuletzt.length > 8) s.zuletzt.shift();
    }
    d.versuche.push(v);
    if (d.versuche.length > 3000) d.versuche.splice(0, d.versuche.length - 3000);
    speichern();
  }
  /* Phrasenstand nach einem Durchgang der GANZEN Phrase. sauber: nach Kriterium der Stufe. */
  function phraseBewerten(pid, sauber, tempo) {
    const p = phrase(pid); if (!p) return { alt: 1, neu: 1 };
    const alt = p.stufe;
    p.zuletzt = new Date().toISOString();
    if (p.pruefen) {                                   // Kontrolldurchgang nach der Pause
      p.pruefen = false;
      if (!sauber) { p.stufe = Math.max(1, p.stufe - 1); p.tempo = Math.max(E.startTempo, Math.min(p.tempo, E.tempoZiel[p.stufe] || E.startTempo)); p.serie = 0; }
      speichern(); return { alt, neu: p.stufe, pruefung: true };
    }
    if (sauber) {
      p.serie++;
      if (p.serie >= 2 && p.stufe < 5 && tempo + 1e-6 >= (E.tempoZiel[p.stufe] || 0)) {
        if (p.stufe === 4 && p.sauberSitzung === sitzung) { /* 4 → 5 erst in einer späteren Sitzung */ }
        else { p.stufe++; p.serie = 0; }
      }
      if (p.stufe >= 4) p.sauberSitzung = sitzung;
    } else p.serie = 0;
    speichern();
    return { alt, neu: p.stufe };
  }

  /* ------------------------------------------------------- Ein/Ausgabe */
  function exportieren() {
    return JSON.stringify({ format: "pianoapp.lernstand/1", lernen: D, werk: W, einstellungen: E }, null, 1);
  }
  function importieren(text) {
    const o = JSON.parse(text);
    if (!o || o.format !== "pianoapp.lernstand/1" || !o.lernen || o.lernen.version !== 1) throw new Error("keine Lernstand-Datei dieser App");
    D = o.lernen; W = o.werk || {}; if (o.einstellungen) { E = { ...VORGABEN, ...o.einstellungen }; einstellungenSpeichern(); }
    speichern(); beiAenderung.forEach(f => f());
  }
  function einstellungenSpeichern() { try { localStorage.setItem("notenfall.tutor", JSON.stringify(E)); } catch (e) {} }

  return {
    STUFEN, VORGABEN,
    lernende, alleLernende: () => D.lernende.slice(),
    lernendeWaehlen: id => { D.aktiv = id; speichern(); beiAenderung.forEach(f => f()); },
    lernendeAnlegen: name => { const l = { id: neueId(), name }; D.lernende.push(l); D.aktiv = l.id; speichern(); beiAenderung.forEach(f => f()); return l; },
    fingerabdruck, stueckGeladen, stueck: () => fp, titel: () => fp && D.stuecke[fp] ? D.stuecke[fp].titel : "",
    daten, werk, kompetenz, speichern,
    sitzungBeginnen, sitzung: () => sitzung, phrase, erfassen, phraseBewerten,
    einstellungen: () => E, einstellungSetzen: (k, v) => { E[k] = v; einstellungenSpeichern(); },
    stueckZuruecksetzen: () => { const d = daten(); if (!d) return; d.phrasen = {}; d.noten = {}; d.versuche = []; d.zuletzt = null; speichern(); beiAenderung.forEach(f => f()); },
    exportieren, importieren,
    beiAenderung: f => beiAenderung.push(f),
  };
})();
window.Lerner = Lerner;
