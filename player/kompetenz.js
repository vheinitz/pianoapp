"use strict";
/* Kompetenzprofil (Kompetenzmodell als Teil des Lernermodells, dem Lernenden offen gezeigt =
   „Open Learner Model“): was eine Person am Klavier kann – unabhängig vom Stück, gesammelt
   über alle Stücke und Übungen. Dazu Einstufungstest, Lernvoraussetzungen eines Stücks und
   Vorübungen.

   Auftrag (ChatGPT-Gespräch 2026-12-03, 18:34, vom Auftraggeber übergeben):
   - „линию развития … не привязана к произведению … накапливать знания ученика … где вот
     сейчас вот допустим ритм не можем, запоминание“; in der Statistik nur zeigen, was auf dem
     jetzigen Stand Sinn hat, „если всю статистику … показать, то непонятно над чем работать“.
   - „модус … экзамена, чтобы оценить уровень … прыжками делениями половины“ → adaptiver
     Einstufungstest (Treppenverfahren mit Eingrenzung, wie beim computeradaptiven Testen).
   - „это нужно для того, чтобы подготовить … к какому-то произведению … не считать ему
     рекомендацию, что это произведение сейчас для него слишком сложно“ → Lernvoraussetzungen
     des Stücks + Vorübungen; das Stück bleibt das Ziel.
   - „эти проверки можно делать … в любое время … или очень давно последний раз играл“ →
     Test jederzeit, Hinweis bei fehlendem Profil oder langer Pause, nie erzwungen.
   Begriffe (statt der ChatGPT-Namen): Pianist Development Profile → Kompetenzprofil;
   Diagnostic Exam → Einstufungstest; Piece Readiness → Lernvoraussetzungen; Preparation
   Mode → Vorübungen. Keine Gesamtstufe „Anfänger … Experte“: jede Kompetenz für sich.

   Woher die Belege kommen: jede gemessene Note (Tutor, Übungen, Test) ist eine Gelegenheit für
   die Kompetenzen, die an dieser Stelle gefordert sind (Kontext aus dem Notentext). Ein Fehler
   wird EINER Ursache zugeschrieben – nicht jeder falsche Ton ist ein Lesefehler: nach einem
   Sprung zählt er zu „Sprünge“, in einem Griff zu „Akkorde“ usw. (Fehlerdiagnose, Heuristik).
   Stand je Kompetenz: nicht eingeführt (keine Gelegenheit – keine Schwäche!) · zu wenig Daten ·
   in Entwicklung · wird sicherer · sicher; dazu Vertrauen (Belegmenge) und Alter der Belege.
   Gedächtnis und Ausdruck sind mit MIDI/Mikrofon so nicht messbar und stehen nur als solche da.

   Speicher: Lerner.kompetenz() = { komp: { <key>: { b: [{ s, st, z, n, f }], stufe, stufeZeit,
   stufeSicher } }, tests: [{ z, komp, stufe, items: [{ stufe, ok }] }], zuletzt, hinweis }.
*/
const Kompetenz = (() => {
  const KOMP = {
    notenlesenG:  { name: "Notenlesen Violinschlüssel", kurz: "Lesen 𝄞" },
    notenlesenF:  { name: "Notenlesen Bassschlüssel", kurz: "Lesen 𝄢" },
    rhythmus:     { name: "Rhythmus", kurz: "Rhythmus" },
    tempo:        { name: "Gleichmaß (Tempo halten)", kurz: "Gleichmaß", ohneTest: true },
    akkorde:      { name: "Akkorde (Griffe und Wechsel)", kurz: "Akkorde" },
    spruenge:     { name: "Sprünge", kurz: "Sprünge" },
    laeufe:       { name: "Läufe (Geläufigkeit)", kurz: "Läufe" },
    koordination: { name: "Zusammenspiel der Hände", kurz: "Hände zusammen" },
    gedaechtnis:  { name: "Musikalisches Gedächtnis", kurz: "Gedächtnis", nicht: true },
    ausdruck:     { name: "Ausdruck (Dynamik, Phrasierung)", kurz: "Ausdruck", nicht: true },
  };
  const TON = ["sub", "aus", "ein"], ZEIT = ["frueh", "spaet", "stock"];
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const tage = z => z ? (Date.now() - Date.parse(z)) / 864e5 : Infinity;
  const datum = z => z ? new Date(z).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "–";

  /* ------------------------------------------------ Kontext je Note */
  const cache = new WeakMap();
  function kontext(song) {
    if (cache.has(song)) return cache.get(song);
    const sb = Analyse.steckbrief(song, []);
    const wT = new Set((sb.wechselStellen || []).map(w => w.takt)), uT = new Set(sb.unabhTakte || []);
    const K = new Map();
    song.groups.forEach((g, gi) => {
      const on = [];
      for (const n of song.notes) { if (n.g !== gi) continue; const o = on[on.length - 1]; if (o && n.start - o.t < 0.03) o.ns.push(n); else on.push({ t: n.start, ns: [n], mi: n.mi }); }
      const top = o => gi === 0 ? Math.max(...o.ns.map(n => n.pitch)) : Math.min(...o.ns.map(n => n.pitch));
      const ersterImTakt = new Set();
      on.forEach((o, i) => {
        const v = on[i - 1], w = on[i + 1];
        const sprung = !!v && Math.abs(top(o) - top(v)) >= 8 && o.t - v.t < 1.0;
        const lauf = (!!v && o.t - v.t < 0.18) || (!!w && w.t - o.t < 0.18);
        const griff = o.ns.length >= 3;
        let wechsel = false;
        if (wT.has(o.mi + 1) && !ersterImTakt.has(o.mi)) { ersterImTakt.add(o.mi); wechsel = o.ns.length >= 2 || gi === 1; }
        for (const n of o.ns) K.set(n.k, { staff: (n.staff ?? gi) % 2 === 1 ? 2 : 1, sprung, lauf, griff, wechsel, unabh: uT.has(n.mi + 1) });
      });
    });
    cache.set(song, K);
    return K;
  }
  const lesenKey = c => (c && c.staff === 2) ? "notenlesenF" : "notenlesenG";
  /* Ursache eines Fehlers an einer Note mit Kontext c; beide = beide Hände wurden gespielt */
  function ursache(fehler, c, beide) {
    if (fehler === "dauer") return "rhythmus";
    if (TON.includes(fehler)) return c.sprung ? "spruenge" : (c.griff || c.wechsel) ? "akkorde" : c.lauf ? "laeufe" : lesenKey(c);
    return (c.unabh && beide) ? "koordination" : c.sprung ? "spruenge" : c.wechsel ? "akkorde" : c.lauf ? "laeufe" : "rhythmus";
  }
  /* Kompetenzen, die an einer Note gefordert sind (Gelegenheiten) */
  const gefordert = (c, beide) => [lesenKey(c), "rhythmus", ...(c.griff || c.wechsel ? ["akkorde"] : []), ...(c.sprung ? ["spruenge"] : []),
                                   ...(c.lauf ? ["laeufe"] : []), ...(c.unabh && beide ? ["koordination"] : [])];
  function ursacheFuerTakte(song, a, b, fehler) {
    const K = kontext(song), z = {};
    for (const n of song.notes) if (n.mi + 1 >= a && n.mi + 1 <= b) { const u = ursache(fehler, K.get(n.k) || { staff: 1 }, song.groups.length > 1); z[u] = (z[u] || 0) + 1; }
    return Object.entries(z).sort((x, y) => y[1] - x[1])[0]?.[0] || "notenlesenG";
  }

  const anfCache = new WeakMap();
  /* ------------------------------------------------ Beobachten */
  /* r = Analyse.vergleich-Ergebnis (notes mit k, fehler), gs = gespielte Hände */
  function beobachten(r, gs, opt = {}) {
    if (!r || !r.notes || !S.song) return;
    const P = Lerner.kompetenz(), K = kontext(S.song), beide = gs.length >= 2;
    const s = Lerner.sitzung() || new Date().toISOString().slice(0, 13), st = S.song.lektion ? "uebung" : (Lerner.stueck() || "?");
    const add = {};
    const plus = (k, n, f) => { const a = add[k] || (add[k] = { n: 0, f: 0 }); a.n += n; a.f += f; };
    for (const n of r.notes) {
      const c = K.get(n.k) || { staff: 1 };
      for (const k of new Set(gefordert(c, beide))) plus(k, 1, 0);
      const f = (n.fehler || []).filter(x => x !== "dauer" || opt.dauer);
      if (f.length) { const u = ursache(f.find(x => TON.includes(x)) || f[0], c, beide); plus(u, 0, 1); if (!add[u] || add[u].n < add[u].f) plus(u, 1, 0); }
    }
    if (r.tempoVerh) plus("tempo", 1, Math.abs(1 - r.tempoVerh) > 0.1 ? 1 : 0);
    const z = new Date().toISOString();
    // sauber und fast im Tempo im Stück gespielt: belegt dessen Anforderungen (spielStufe)
    if (opt.quelle === "stueck" && r.sauber && (opt.tempo || 0) >= 90) {
      const A = anfCache.get(S.song) || anfCache.set(S.song, anforderung(S.song).A).get(S.song);
      for (const k of Object.keys(add)) if (A[k]) { const e = P.komp[k] || (P.komp[k] = { b: [], stufe: null, stufeZeit: null }); e.spielStufe = Math.max(e.spielStufe || 0, A[k]); }
    }
    for (const [k, a] of Object.entries(add)) {
      const e = P.komp[k] || (P.komp[k] = { b: [], stufe: null, stufeZeit: null });
      let b = e.b.find(x => x.s === s && x.st === st);
      if (!b) { b = { s, st, z, n: 0, f: 0, q: opt.quelle || "stueck" }; e.b.push(b); if (e.b.length > 40) e.b.shift(); }
      b.n += a.n; b.f += Math.min(a.f, a.n); b.z = z;
    }
    P.zuletzt = z;
    Lerner.speichern();
  }
  /* Kurs „Noten lesen“ (Schrittweise, lesen.js): Notenlesen je Schlüssel aus „auf Anhieb“,
     Rhythmus aus den gemessenen Abständen – so füllt auch der liedunabhängige Kurs das Profil. */
  function ausLesen(r, quelle = "kurs") {
    if (!r || !r.liste) return;
    const P = Lerner.kompetenz(), z = new Date().toISOString(), s = Lerner.sitzung() || z.slice(0, 13), add = {};
    const plus = (k, n, f) => { const a = add[k] || (add[k] = { n: 0, f: 0 }); a.n += n; a.f += f; };
    for (const x of r.liste) for (const n of x.noten) plus((n.staff ?? 0) % 2 === 1 ? "notenlesenF" : "notenlesenG", 1, x.ersterVersuch ? 0 : 1);
    if (r.rhythmus !== null && r.rhythmus !== undefined && r.rhythmusPaare) plus("rhythmus", r.rhythmusPaare, Math.round((1 - r.rhythmus) * r.rhythmusPaare));
    for (const [k, a] of Object.entries(add)) {
      const e = P.komp[k] || (P.komp[k] = { b: [], stufe: null, stufeZeit: null });
      let b = e.b.find(x => x.s === s && x.st === quelle);
      if (!b) { b = { s, st: quelle, z, n: 0, f: 0, q: quelle }; e.b.push(b); if (e.b.length > 40) e.b.shift(); }
      b.n += a.n; b.f += Math.min(a.f, a.n); b.z = z;
    }
    P.zuletzt = z; Lerner.speichern();
  }

  /* ------------------------------------------------ Stand */
  const STAND = { "nicht messbar": "#555", "nicht eingeführt": "#3a3a3a", "zu wenig Daten": "#5a5a5a", "in Entwicklung": "#a8902e", "wird sicherer": "#7fa83a", "sicher": "#4caf50" };
  function stand(key) {
    const def = KOMP[key], e = Lerner.kompetenz().komp[key];
    if (def.nicht) return { stand: "nicht messbar", n: 0 };
    const b = e ? e.b.filter(x => tage(x.z) < 180) : [];
    const n = b.reduce((s, x) => s + x.n, 0), f = b.reduce((s, x) => s + x.f, 0);
    const sitz = new Set(b.map(x => x.s)).size, stuecke = new Set(b.map(x => x.st)).size;
    const letzte = [...new Set(b.map(x => x.s))].slice(-3), jung = b.filter(x => letzte.includes(x.s));
    const nj = jung.reduce((s, x) => s + x.n, 0), quote = nj ? jung.reduce((s, x) => s + x.f, 0) / nj : null;
    const zuletzt = b.length ? b[b.length - 1].z : (e && e.stufeZeit) || null;
    let st;
    if (!n) st = e && e.stufe !== null && e.stufe !== undefined ? "zu wenig Daten" : "nicht eingeführt";
    else if (n < 25 || sitz < 2) st = "zu wenig Daten";
    else if (quote > 0.12) st = "in Entwicklung";
    else if (quote <= 0.05) st = "sicher";
    else st = "wird sicherer";
    const vertrauen = n >= 200 && sitz >= 3 ? "hoch" : n >= 60 ? "mittel" : n ? "niedrig" : "–";
    return { stand: st, n, f, quote, gesamtQuote: n ? f / n : null, sitzungen: sitz, stuecke, vertrauen, zuletzt, alt: tage(zuletzt) > 30,
             stufe: e ? e.stufe : null, stufeZeit: e ? e.stufeZeit : null, stufeAlt: e && e.stufeZeit ? tage(e.stufeZeit) > 60 : false };
  }
  /* nachgewiesene Stufe: aus dem Test; „sicher“ im Spiel an einem Stück mit Anforderung x zählt als Beleg für x */
  function nachgewiesen(key) {
    const s = stand(key); let x = s.stufe ?? null;
    const P = Lerner.kompetenz();
    if (s.stand === "sicher" && P.komp[key] && P.komp[key].spielStufe) x = Math.max(x ?? 0, P.komp[key].spielStufe);
    return x;
  }

  /* ------------------------------------------------ Lernvoraussetzungen eines Stücks */
  /* Anforderung je Kompetenz auf derselben Stufenskala 1–5 wie die Aufgaben (Katalog.aufgabe). 0 = nicht gefordert. */
  function anforderung(song) {
    const sb = Analyse.steckbrief(song, []), A = {}, G = {};
    const stufeNach = (lo, hi, grenzen) => { for (let i = 0; i < grenzen.length; i++) if (lo >= grenzen[i][0] && hi <= grenzen[i][1]) return i + 1; return 5; };
    const leiter = new Set([0, 2, 4, 5, 7, 9, 11].map(x => (x + 7 * (song.fifths || 0) + 120) % 12));
    song.groups.slice(0, 2).forEach((g, gi) => {
      const ns = song.notes.filter(n => n.g === gi); if (!ns.length) return;
      const lo = Math.min(...ns.map(n => n.pitch)), hi = Math.max(...ns.map(n => n.pitch));
      const bass = ns.filter(n => (n.staff ?? gi) % 2 === 1).length > ns.length / 2;   // Systeme ab 0 gezählt (musicxml.js): ungerade = unteres = Bass
      const key = bass ? "notenlesenF" : "notenlesenG";
      let s = bass ? stufeNach(lo, hi, [[48, 55], [48, 60], [41, 60], [36, 64]]) : stufeNach(lo, hi, [[60, 67], [60, 72], [57, 76], [53, 81]]);
      const fremd = ns.filter(n => !leiter.has(n.pitch % 12)).length / ns.length;
      if (fremd > 0.05 || Math.abs(song.fifths || 0) >= 3) s = Math.max(s, Math.min(5, s + 1));
      if (s > (A[key] || 0)) { A[key] = s; G[key] = `${Analyse.notenName(lo)}–${Analyse.notenName(hi)}${fremd > 0.05 ? ", Vorzeichen" : ""}`; }
    });
    const dur = song.notes.map(n => n.q1 - n.q), achtel = dur.some(d => Math.abs(d - 0.5) < 0.02), sech = dur.some(d => d < 0.3);
    A.rhythmus = sb.rhythmus.triolen || sech ? 5 : sb.rhythmus.synkopen ? 4 : sb.rhythmus.punktiert ? 3 : achtel ? 2 : 1;
    G.rhythmus = [sb.rhythmus.triolen ? "Triolen" : "", sech ? "Sechzehntel" : "", sb.rhythmus.synkopen ? "Synkopen" : "", sb.rhythmus.punktiert ? "Punktierungen" : "", achtel ? "Achtel" : ""].filter(Boolean).join(", ") || "Viertel/Halbe";
    const ak = sb.akkorde.map(a => a.name), sieben = ak.some(a => /7/.test(a)), wpm = (sb.wechselStellen || []).length / Math.max(1, sb.dauerS / 60);
    A.akkorde = !ak.length ? 0 : sieben && wpm > 20 ? 5 : sieben ? 4 : ak.length > 5 || wpm > 15 ? 3 : ak.length > 3 ? 2 : 1;
    G.akkorde = ak.length ? `${ak.length} Akkorde, ${Math.round(wpm)} Wechsel/min${sieben ? ", Septakkorde" : ""}` : "keine";
    let maxSpr = 0, schnell = false, maxDichte = 0;
    song.groups.slice(0, 2).forEach((g, gi) => {
      const on = []; for (const n of song.notes) { if (n.g !== gi) continue; const o = on[on.length - 1]; if (o && n.start - o.t < 0.03) o.p = gi ? Math.min(o.p, n.pitch) : Math.max(o.p, n.pitch); else on.push({ t: n.start, p: n.pitch }); }
      for (let i = 1; i < on.length; i++) { const d = Math.abs(on[i].p - on[i - 1].p), dt = on[i].t - on[i - 1].t; if (dt < 1.0 && d > maxSpr) maxSpr = d; if (d > 12 && dt < 0.35) schnell = true; }
      for (let i = 0; i + 4 < on.length; i++) maxDichte = Math.max(maxDichte, 4 / Math.max(0.05, on[i + 4].t - on[i].t));
    });
    A.spruenge = maxSpr <= 7 ? 1 : schnell && maxSpr > 12 ? 5 : maxSpr <= 12 ? 2 : maxSpr <= 16 ? 3 : 4;
    G.spruenge = `größter Sprung ${maxSpr} Halbtöne${schnell ? ", schnell" : ""}`;
    A.laeufe = maxDichte < 2 ? 1 : maxDichte < 3 ? 2 : maxDichte < 4 ? 3 : maxDichte < 6 ? 4 : 5;
    G.laeufe = `bis ${maxDichte.toFixed(1)} Töne/s`;
    const anteil = sb.taktanzahl ? (sb.unabhTakte || []).length / sb.taktanzahl : 0;
    A.koordination = song.groups.length < 2 ? 0 : anteil === 0 ? 2 : anteil < 0.1 ? 3 : anteil < 0.3 ? 4 : 5;
    G.koordination = song.groups.length < 2 ? "eine Hand" : `${(sb.unabhTakte || []).length} von ${sb.taktanzahl} Takten rhythmisch unabhängig`;
    return { A, G };
  }
  function bereitschaft(song) {
    const { A, G } = anforderung(song);
    return Object.keys(KOMP).filter(k => A[k]).map(k => {
      const s = stand(k), x = nachgewiesen(k), alt = s.stufeAlt && s.stand !== "sicher";
      const status = x === null || x === undefined ? "nicht geprüft" : alt ? "veraltet" : x >= A[k] ? "bereit" : x >= A[k] - 1 ? "fast bereit" : "Vorbereitung empfohlen";
      return { k, soll: A[k], grund: G[k], ist: x, status, s };
    });
  }

  /* ------------------------------------------------ Einstufungstest */
  /* Je Kompetenz Treppenverfahren mit Eingrenzung: Start Stufe 3 (oder letzte + 1),
     bestanden → Mitte zwischen bestanden und nicht bestanden, sonst darunter; Ende, wenn die
     Grenze eingegrenzt ist; die oberste bestandene Stufe wird einmal bestätigt.
     Höchstens 5 Aufgaben je Kompetenz. Bestanden: ≤ 1 Fehler der für die Kompetenz
     maßgeblichen Art bei 8–17 Tönen (Notenlesen: nur Tonhöhe; Rhythmus: Zeit; sonst beides). */
  function bestanden(key, r) {
    if (!r || !r.zaehler) return false;
    const z = r.zaehler, ton = TON.reduce((s, k) => s + (z[k] || 0), 0), zeit = ZEIT.reduce((s, k) => s + (z[k] || 0), 0);
    if (key === "notenlesenG" || key === "notenlesenF") return ton <= 1;
    if (key === "rhythmus") return zeit <= 1 && ton <= 1;
    return ton + zeit <= 1;
  }
  const TOL = { notenlesenG: 0.45, notenlesenF: 0.45, rhythmus: 0.18 };
  let testLaeuft = false;
  async function test(keys, titel = "Einstufungstest") {
    if (testLaeuft) return;
    keys = keys.filter(k => !KOMP[k].nicht && !KOMP[k].ohneTest);
    if (!keys.length) return;
    const Q = await Geraete.bereit();
    if (!Q) { alertBanner("Für den Test: USB-Klavier oder Mikrofon unter ⚙ einschalten"); Seiten.zeigen("einst"); return; }
    testLaeuft = true;
    const P = Lerner.kompetenz(), ergebnis = [], fertig = [];
    try {
      for (const [ki, key] of keys.entries()) {
        const e = P.komp[key] || (P.komp[key] = { b: [], stufe: null, stufeZeit: null });
        let lo = 0, hi = 6, L = clamp(e.stufe ? e.stufe + 1 : 3, 1, 5);
        const items = [], erfolge = {};
        for (let n = 0; n < 5; n++) {
          const u = Katalog.aufgabe(key, L, Date.now() % 1000 + n);
          u.titel = `${titel}: ${KOMP[key].name} (${ki + 1}/${keys.length}), Aufgabe ${n + 1}`;
          const r = await Katalog.starten(u, { einmal: true, bleiben: true, aufTon: true, tol: TOL[key] ?? 0.25, quelle: "test", info: `Stufe ${L} · ${KI.beschreibung(u)}` });
          if (!r) throw "abbruch";
          const ok = bestanden(key, r.rs[0]); items.push({ stufe: L, ok });
          if (ok) { lo = Math.max(lo, L); erfolge[L] = (erfolge[L] || 0) + 1; } else hi = Math.min(hi, L);
          if (hi - lo <= 1) {
            if (lo >= 1 && (erfolge[lo] || 0) < 2 && n < 4) { L = lo; continue; }   // oberste bestandene Stufe bestätigen
            break;
          }
          L = ok ? Math.min(5, Math.ceil((lo + hi) / 2)) : Math.max(1, Math.floor((lo + hi) / 2));
          if (!ok && L <= lo) break;
        }
        // Bestätigung misslungen → eine Stufe tiefer
        const best = items.filter(i => i.stufe === lo);
        if (lo >= 1 && best.length >= 2 && best.filter(i => i.ok).length < 2) lo--;
        e.stufe = lo; e.stufeZeit = new Date().toISOString(); e.stufeSicher = items.length >= 3 ? "mittel" : "niedrig";
        P.tests.push({ z: e.stufeZeit, komp: key, stufe: lo, items }); if (P.tests.length > 200) P.tests.shift();
        Lerner.speichern();
        ergebnis.push(`${KOMP[key].kurz}: ${lo ? "Stufe " + lo : "unter Stufe 1"}`); fertig.push({ k: key, stufe: lo });
      }
      alertBanner("Ergebnis – " + ergebnis.join(" · "));
    } catch (e) {
      if (e !== "abbruch") { console.error(e); alertBanner("Test: " + (e.message || e)); }
      else alertBanner("Test abgebrochen" + (ergebnis.length ? " – gespeichert: " + ergebnis.join(" · ") : ""));
    } finally {
      testLaeuft = false; Katalog.zurueck();
      if (fertig.length) {             // Ergebnis mit Übungsvorschlägen auf der Seite Statistik (2026-12-03)
        P.letzterTest = { z: new Date().toISOString(), titel, liste: fertig, soll: S.song && !S.song.lektion ? anforderung(S.song).A : null };
        Lerner.speichern(); Seiten.zeigen("statistik");
      }
    }
  }

  /* ------------------------------------------------ Vorschläge nach dem Test */
  /* Auftrag 2026-12-03: „NAch eignungstest übungen vorschlagen (können aus dem Kurs sein oder
     intensiver für die Schwäche)“. Schwächste Kompetenzen zuerst (unter der Anforderung des
     geladenen Stücks vor allem); je Kompetenz die nächsten nicht bestandenen Kurs-Lektionen
     und eine intensivere Aufgabe eine Stufe über dem Ergebnis (5 Wiederholungen). */
  const KURS = { notenlesenG: ["1.", "2.", "3."], notenlesenF: ["6."], akkorde: ["4.", "5."], koordination: ["7."] };
  function vorschlaege(T) {
    const soll = T.soll || {};
    return T.liste.filter(x => x.stufe < 5 || (soll[x.k] && x.stufe < soll[x.k]))
      .sort((a, b) => ((soll[b.k] || 0) - b.stufe) - ((soll[a.k] || 0) - a.stufe) || a.stufe - b.stufe).slice(0, 4)
      .map(x => {
        const kurs = window.Kurs && KURS[x.k] ? Kurs.lektionen().filter(l => KURS[x.k].some(p => l.id.startsWith(p)) && !Kurs.stand(l.id).bestanden).slice(0, 2) : [];
        const intensiv = { ...Katalog.aufgabe(x.k, clamp(x.stufe + 1, 1, 5)), wiederholungen: 5 }; intensiv.titel = `Intensiv: Stufe ${clamp(x.stufe + 1, 1, 5)}`;
        const festigen = x.stufe >= 1 ? { ...Katalog.aufgabe(x.k, x.stufe), titel: `Festigen: Stufe ${x.stufe}` } : null;
        return { ...x, kurs, uebungen: [festigen, intensiv].filter(Boolean) };
      });
  }
  function testKarte() {
    const P = Lerner.kompetenz(), T = P.letzterTest;
    if (!T || tage(T.z) > 14) return null;
    const V = vorschlaege(T);
    const div = document.createElement("div"); div.className = "karte komp";
    div.innerHTML = `<h3 style="margin-top:0">Ergebnis: ${esc(T.titel)} vom ${datum(T.z)} <button id="kTestWeg" title="Ausblenden" style="float:right">✕</button></h3>
      <div>${T.liste.map(x => `${esc(KOMP[x.k].kurz)}: <b>${x.stufe ? "Stufe " + x.stufe : "unter Stufe 1"}</b>${T.soll && T.soll[x.k] ? ` <span class="klein">(Stück verlangt ${T.soll[x.k]})</span>` : ""}`).join(" · ")}</div>
      ${V.length ? `<h4 style="margin:10px 0 4px">Vorgeschlagen</h4>` + V.map((v, i) => `<div class="prio"><b>${esc(KOMP[v.k].name)}</b> <span class="klein">– Stufe ${v.stufe}</span>
          <div class="zeile">${v.kurs.map(l => `<button data-kurs="${l.id}" title="${esc(l.text)}">📖 Kurs ${l.id} ${esc(l.titel)}</button>`).join(" ")}
            ${v.uebungen.map((u, j) => `<button data-v="${i}" data-u="${j}" title="${esc(KI.beschreibung(u))}">${esc(u.titel)}</button>`).join(" ")}</div></div>`).join("")
        : `<p class="klein">Alles auf der höchsten Stufe – nichts vorzuschlagen.</p>`}`;
    div.querySelectorAll("button[data-kurs]").forEach(b => b.onclick = () => { Kurs.panel(true); Kurs.starten(b.dataset.kurs); });
    div.querySelectorAll("button[data-u]").forEach(b => b.onclick = () => Katalog.starten(V[+b.dataset.v].uebungen[+b.dataset.u]));
    div.querySelector("#kTestWeg").onclick = () => { P.letzterTest = null; Lerner.speichern(); div.remove(); };
    return div;
  }

  /* ------------------------------------------------ Prioritäten (Jetzt wichtig) */
  function prioritaeten(song) {
    const A = song && !song.lektion ? anforderung(song).A : {};
    return Object.keys(KOMP).map(k => ({ k, s: stand(k) }))
      .filter(x => x.s.stand === "in Entwicklung" || x.s.stand === "wird sicherer")
      .map(x => ({ ...x, wert: x.s.quote * (A[x.k] ? 1.5 : 1) })).sort((a, b) => b.wert - a.wert).slice(0, 3);
  }
  /* Übungen zu einer Kompetenz: zuerst Stellen dieses Stücks (aus dem Spiel, dann aus der Analyse), sonst Aufgabe auf passender Stufe */
  function uebungenFuer(k, song) {
    const U = [];
    if (song && !song.lektion) {
      const sp = Katalog.stellenAusSpiel(song).filter(s => s.komp === k).slice(0, 1);
      const wa = Katalog.stellen(song, Analyse.steckbrief(song, [])).filter(s => s.komp === k).slice(0, 1);
      for (const s of [...sp, ...wa]) { const us = Katalog.uebungen(s, song); U.push(...us.slice(0, 2).map(u => ({ ...u, titel: `${s.titel}: ${u.titel}` }))); }
    }
    if (U.length < 3 && !KOMP[k].nicht && !KOMP[k].ohneTest) { const x = nachgewiesen(k); U.push(Katalog.aufgabe(k, (x ?? 1) + (x ? 1 : 0))); }
    return U.filter(Boolean).slice(0, 4);
  }

  /* ------------------------------------------------ Seite Statistik: Entwicklung */
  const css = document.createElement("style");
  css.textContent = `
    .komp table { border-collapse:collapse; width:100%; font-size:13px; }
    .komp td, .komp th { padding:3px 8px; border-bottom:1px solid #2c2c2c; text-align:left; }
    .komp .stand { display:inline-block; padding:1px 7px; border-radius:9px; font-size:12px; color:#111; }
    .komp .prio { margin:6px 0; padding:6px 10px; background:#1c1c1c; border-left:3px solid #a8902e; border-radius:0 6px 6px 0; }
    .komp .grau { color:#777; }`;
  document.head.append(css);
  const marke = st => `<span class="stand" style="background:${STAND[st]};${["nicht eingeführt", "zu wenig Daten", "nicht messbar"].includes(st) ? "color:#ddd" : ""}">${st}</span>`;

  function statistikKarte() {
    const box = el.seiteStatistik;
    const div = document.createElement("div"); div.className = "karte komp";
    const song = S.song && !S.song.lektion ? S.song : null;
    const pr = prioritaeten(song), alle = Lerner.kompetenz();
    const A = song ? anforderung(song).A : {};
    const zeilen = Object.keys(KOMP).map(k => ({ k, s: stand(k) }));
    const relevant = zeilen.filter(z => !["nicht eingeführt", "nicht messbar"].includes(z.s.stand) || A[z.k]);
    const rest = zeilen.filter(z => !relevant.includes(z));
    const zeile = ({ k, s }) => `<tr class="${["nicht eingeführt", "nicht messbar"].includes(s.stand) ? "grau" : ""}"><td>${esc(KOMP[k].name)}</td><td>${marke(s.stand)}${s.alt && s.n ? ' <span class="klein" title="letzter Beleg älter als 30 Tage">⏳ alt</span>' : ""}</td>
      <td>${s.quote === null || s.quote === undefined ? "–" : Math.round(100 * s.quote) + " %"}</td><td>${s.n ? `${s.n} Töne, ${s.sitzungen} Sitz., ${s.stuecke} Stück/Übung` : "–"}</td><td>${s.vertrauen}</td>
      <td>${s.stufe !== null && s.stufe !== undefined ? `Stufe ${s.stufe} <span class="klein">(${datum(s.stufeZeit)})</span>` : "–"}</td>
      <td>${KOMP[k].nicht || KOMP[k].ohneTest ? "" : `<button data-test="${k}" title="Nur diese Kompetenz prüfen (adaptiv, 2–5 kurze Aufgaben)">prüfen</button>`}</td></tr>`;
    div.innerHTML = `<h3 style="margin-top:0">Entwicklung – Kompetenzprofil von ${esc(Lerner.lernende().name)}</h3>
      <div class="klein">Über alle Stücke und Übungen, nicht nur dieses Stück. Ein einzelner Fehler ändert nichts; erst wiederholte Beobachtungen.
        „nicht eingeführt“ heißt: kam noch nicht vor – das ist keine Schwäche.</div>
      <h4 style="margin:10px 0 4px">Jetzt wichtig</h4>
      ${pr.length ? pr.map((p, i) => `<div class="prio"><b>${i + 1}. ${esc(KOMP[p.k].name)}</b> <span class="klein">– zuletzt ${Math.round(100 * p.s.quote)} % der Gelegenheiten mit Fehler${A[p.k] ? ", in diesem Stück gefordert" : ""}</span>
          <div class="zeile">${uebungenFuer(p.k, song).map((u, j) => `<button data-p="${i}" data-u="${j}" title="${esc(KI.beschreibung(u))}">${esc(u.titel)}</button>`).join(" ")}</div></div>`).join("")
        : `<p class="klein">${relevant.some(z => z.s.n) ? "Nichts Dringendes – alles mit genug Daten ist sicher oder wird sicherer." : "Noch keine Belege. Mit 🎓 üben oder den Einstufungstest machen."}</p>`}
      <div class="zeile"><button id="kTest" title="Alle messbaren Kompetenzen nacheinander, adaptiv – etwa 5–10 Minuten">Einstufungstest (alle)</button>
        ${song ? `<button id="kVor">Voraussetzungen dieses Stücks → Werk</button>` : ""}<span class="klein">${alle.tests.length ? "letzter Test " + datum(alle.tests[alle.tests.length - 1].z) : "noch kein Test"}</span></div>
      <table><tr><th>Kompetenz</th><th>Stand</th><th title="Anteil der Gelegenheiten mit Fehler in den letzten 3 Sitzungen">Fehler zuletzt</th><th>Belege</th><th>Vertrauen</th><th>Test</th><th></th></tr>
        ${relevant.map(zeile).join("")}</table>
      ${rest.length ? `<details><summary class="klein">weitere ${rest.length} (noch nicht vorgekommen oder nicht messbar)</summary><table>${rest.map(zeile).join("")}</table></details>` : ""}
      <div class="klein" style="margin-top:6px">Fehlerursache wird aus dem Notentext geschätzt: ein falscher Ton nach einem Sprung zählt zu „Sprünge“, im Griff zu „Akkorde“, im Lauf zu „Läufe“, sonst zum Notenlesen.
        Gedächtnis und Ausdruck lassen sich hier nicht messen.</div>`;
    const lists = pr.map(p => uebungenFuer(p.k, song));
    div.querySelectorAll("button[data-u]").forEach(b => b.onclick = () => Katalog.starten(lists[+b.dataset.p][+b.dataset.u]));
    div.querySelectorAll("button[data-test]").forEach(b => b.onclick = () => test([b.dataset.test], "Prüfung"));
    div.querySelector("#kTest").onclick = () => test(Object.keys(KOMP));
    if (div.querySelector("#kVor")) div.querySelector("#kVor").onclick = () => Seiten.zeigen("werk");
    box.prepend(div);
    const tk = testKarte(); if (tk) box.prepend(tk);
  }

  /* ------------------------------------------------ Seite Werk: Voraussetzungen */
  function werkKarte(song) {
    const B = bereitschaft(song);
    const div = document.createElement("div"); div.className = "karte komp";
    const fehlt = B.filter(b => b.status !== "bereit");
    const farbe = { "bereit": "#4caf50", "fast bereit": "#7fa83a", "Vorbereitung empfohlen": "#a8902e", "nicht geprüft": "#5a5a5a", "veraltet": "#5a5a5a" };
    div.innerHTML = `<h3 style="margin-top:0">Lernvoraussetzungen</h3>
      <div class="klein">Was dieses Stück verlangt (Stufe 1–5, aus dem Notentext) und was schon nachgewiesen ist. Das Stück bleibt das Ziel:
        fehlt etwas, gibt es kurze Vorübungen – kein „zu schwer“.</div>
      <table><tr><th>Kompetenz</th><th>verlangt</th><th>warum</th><th>nachgewiesen</th><th>Stand</th><th></th></tr>
      ${B.map((b, i) => `<tr><td>${esc(KOMP[b.k].name)}</td><td>Stufe ${b.soll}</td><td class="klein">${esc(b.grund)}</td>
        <td>${b.ist === null || b.ist === undefined ? "–" : "Stufe " + b.ist}</td><td><span class="stand" style="background:${farbe[b.status]};${["nicht geprüft", "veraltet"].includes(b.status) ? "color:#ddd" : ""}">${b.status}</span></td>
        <td>${b.status !== "bereit" ? `<button data-vor="${i}" title="Vorübungen bis zur verlangten Stufe">Vorübungen</button>` : ""}</td></tr>
        <tr data-zeile="${i}" hidden><td colspan="6"></td></tr>`).join("")}</table>
      <div class="zeile">${fehlt.length ? `<button id="kPruef" title="Nur Kompetenzen ohne frischen Nachweis oder unter der verlangten Stufe – schon Nachgewiesenes wird nicht wiederholt">Fehlendes prüfen (${fehlt.filter(b => !KOMP[b.k].ohneTest).length})</button>` : "<b>Alles bereit.</b>"}
        <span class="klein">Nachweise gelten 60 Tage; danach „veraltet“ – eine lange Pause heißt nicht, dass etwas verlernt ist, nur dass neu geprüft werden sollte.</span></div>`;
    div.querySelectorAll("button[data-vor]").forEach(b => b.onclick = () => {
      const x = B[+b.dataset.vor], tr = div.querySelector(`tr[data-zeile="${b.dataset.vor}"]`);
      if (!tr.hidden) { tr.hidden = true; return; }
      const U = [];
      if (!KOMP[x.k].ohneTest) for (let s = Math.max(1, (x.ist ?? 0) + (x.ist ? 1 : 0)); s <= x.soll; s++) U.push(Katalog.aufgabe(x.k, s));
      const st = Katalog.stellen(song, Analyse.steckbrief(song, [])).filter(s => s.komp === x.k).slice(0, 2);
      for (const s of st) { const u = Katalog.uebungen(s, song)[0]; if (u) U.push({ ...u, titel: `${s.titel}: ${u.titel}` }); }
      tr.hidden = false;
      tr.firstElementChild.innerHTML = U.map((u, j) => `<button data-j="${j}" title="${esc(KI.beschreibung(u))}">${esc(u.titel)}</button>`).join(" ") +
        (KOMP[x.k].ohneTest ? "" : ` <button data-neu="1" title="Nach den Vorübungen erneut prüfen">erneut prüfen</button>`);
      tr.querySelectorAll("button[data-j]").forEach(bb => bb.onclick = () => Katalog.starten(U[+bb.dataset.j]));
      const nb = tr.querySelector("button[data-neu]"); if (nb) nb.onclick = () => test([x.k], "Prüfung");
    });
    const p = div.querySelector("#kPruef");
    if (p) p.onclick = () => test(fehlt.map(b => b.k), "Voraussetzungen");
    return div;
  }

  /* ------------------------------------------------ Hinweise (nie erzwungen) */
  let hinweisGezeigt = false;
  window.addEventListener("stueck", e => {
    if (e.detail.lektion || hinweisGezeigt || !window.Lerner) return;
    hinweisGezeigt = true;
    const P = Lerner.kompetenz(), leer = !P.tests.length && !Object.values(P.komp).some(k => k.b.length);
    let t = "";
    if (leer) t = "Neu hier? Unter Statistik gibt es einen kurzen Einstufungstest – freiwillig.";
    else if (tage(P.zuletzt) > 30) t = `Über ${Math.floor(tage(P.zuletzt))} Tage nicht geübt – unter Werk → Lernvoraussetzungen lässt sich gezielt auffrischen.`;
    else if (S.song && !(Lerner.daten() || {}).versuche?.length && bereitschaft(S.song).some(b => b.status === "nicht geprüft" || b.status === "Vorbereitung empfohlen"))
      t = "Neues Stück – unter Werk → Lernvoraussetzungen steht, was es verlangt und welche Vorübungen helfen.";
    if (t) setTimeout(() => { banner(t); setTimeout(() => banner(""), 6000); }, 1200);
  });

  Seiten.beiZeigen("statistik", () => { try { statistikKarte(); } catch (e) { console.error(e); } });
  return { KOMP, kontext, ursache, ursacheFuerTakte, beobachten, ausLesen, vorschlaege, stand, nachgewiesen, anforderung, bereitschaft, prioritaeten, uebungenFuer,
           test, bestanden, werkKarte, statistikKarte, laeuft: () => testLaeuft };
})();
window.Kompetenz = Kompetenz;
