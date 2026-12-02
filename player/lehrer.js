"use strict";
/* Virtueller Lehrer für notenfall.html – Lernpfad nach Übemethodik.

   Auftrag (2026-11-30): „Es gibt eine Ansage (erstmal Text) für die Übung, dann
   zeigen der Übung im richtigen Tempo, dann in langsamem … dann in noch langsamerem
   Tempo Aufforderung zusammen zu spielen N mal, dann Aufforderung selbst zu
   spielen, dann … fragen nach Selbstkontrolle … mit steigender Geschwindigkeit …
   bis normal. Dann geht es zum nächsten Takt oder paar Takte … erst 1+2 3+4 5+6
   dann 1+2+3+4 3+4+5+6 dann 1-6. Und das Ganze mit links/rechts/links+rechts.“
   Entscheidungen: localStorage + JSON-Export/Import; Reihenfolge R, L, R+L;
   Sprachausgabe optional (Web Speech API).

   Begriffe (Instrumentalpädagogik): Vormachen → Mitspielen → Nachspielen,
   Selbsteinschätzung, Progressive-Teil-Methode (Kettenbildung),
   Hände getrennt / Hände zusammen.

   Umbau (2026-12-01): „Das langsame und steigende Tempo … ist nicht so gut …
   beim Lernen der Noten gar kein Tempo. Wenn Mic Note erkannt hat, dann springen
   die Noten weiter … oder … mit eingestellter Geschwindigkeit alle Noten gleich
   lang zeigen, z. B. 2 s default … Die langen Erklärungen bitte nur am Anfang.“
   Darum statt Tempostufen zwei Phasen je Übung:
     1. Erarbeiten – Tonhöhen und Fingersatz, Rhythmus ausgeklammert
        (Isolieren eines Lernparameters). Der Notenfall läuft im Schritttakt:
        jeder Anschlagszeitpunkt bekommt dieselbe Dauer („Schritt“), lange Noten
        verschwenden keine Zeit. Mit Mikrofon: Wartemodus – der Notenfall hält
        am nächsten Akkord an, bis alle seine Töne gehört wurden.
     2. Im Tempo – Nachspielen mit „zielTempo“ (Vorgabe 100 %), mit Mikrofon-
        Messung; „zu schwer“ führt zurück ins Erarbeiten.
   Lange Ansagen nur beim ersten Mal in einer Sitzung, danach Stichworte.

   Automatisch weiter (2026-12-02): „die Anzeige Selbsteinschätzung – Dialog verdeckt
   die Noten. Jedes Mal zu klicken lenkt zu stark ab. Brauche einen Modus, wo bei
   MIDI zumindest nach eingestellter Anzahl von Wiederholungen pro Takt es automatisch
   weiter geht. Mit Tasten Pfeil links rechts geht man Takt zurück und vor.“
   Darum: Einstellung „auto“ – statt der Frage entscheidet die Messung (Vorschlag);
   spätestens nach „wiederholungen“ Durchgängen je Phase geht es weiter (im Tempo dann
   mit Vermerk „ungenau“, sofern gemessen wurde). ←/→ = vorige/nächste Übung im
   Lernpfad (eine Übung ist ein Takt bzw. eine Taktgruppe je Hand); Akkord
   überspringen im Wartemodus nur noch mit Enter. Die Lehrer-Anzeige steht im
   Seitenpanel statt über den Noten; nur bei geschlossenem Panel klein in der Ecke.

   Datenmodell (localStorage "notenfall.lehrer", gleich dem Export-JSON):
     {
       version: 1,
       lernende:    [{ id, name }],
       stuecke:     { <fingerabdruck>: { titel, takte } },
       repertoire:  [{                       // Zuordnung Lernende/r × Stück (m:n)
         lernende, stueck,                   //   Fremdschlüssel
         einstellungen: { …DEFAULTS },       //   erzeugen den Lernpfad (Vorgabe)
         position: <übungs-schlüssel>|null,  //   Lernstand: wo man steht
         stand: { <übungs-schlüssel>: { begonnen, erarbeitet, fertig, ungenau? } },
       }],
       versuche:    [{ zeit, lernende, stueck, uebung, takte:[a,b], hand,
                       phase: "erarbeiten"|"tempo", tempo (%, nur „tempo“),
                       ergebnis: "sauber"|"nochmal"|"zu schwer"|"weiter" (tempo) | "sitzt"|"nochmal" (erarbeiten),
                       auto?: true (Ergebnis automatisch entschieden, nicht selbst eingeschätzt),
                       messung?: { quelle: "mikrofon", erkannt, erwartet, quote,
                                   timingMs, latenzMs, fehlend: { <takt>: anzahl } }          (tempo)
                               | { quelle: "midi", erkannt, erwartet, quote, timingMs,
                                   versatzMs (+ = zu spät), falsch, fehlend }                 (tempo)
                               | { quelle: "mikrofon"|"midi", modus: "warten", schritte,
                                   uebersprungen, daneben? (nur midi), warteMedianS }         (erarbeiten) }],
       aktiv: <lernende-id>
     }
   Mikrofon und MIDI sind Geräte-Einstellungen (localStorage "notenfall.mikrofon",
   gemessene Latenz in "notenfall.mikrofon.latenz", "notenfall.midi"); ist beides an,
   gilt MIDI (exakt),
   kein Lernstand – es wandert nicht mit Export/Import auf ein anderes Gerät.
   Ein Versuch ist bewusst wie eine xAPI-Aussage gebaut (Akteur – Verb – Objekt –
   Ergebnis), damit später gemessene Ergebnisse (USB-MIDI, Mikrofon) dieselbe
   Form haben. Der Lernpfad selbst wird nie gespeichert, sondern aus Stück +
   Einstellungen erzeugt; Übungen werden über ihren Schlüssel ("3-4|R")
   wiedergefunden, so überlebt der Lernstand eine Änderung der Einstellungen.
*/
const Lehrer = (() => {
  const KEY = "notenfall.lehrer";
  const DEFAULTS = {
    abschnitt: 2,        // Takte pro Grundabschnitt
    kette: 3,            // Grundabschnitte pro Kette (3 × 2 = 6 Takte: 1+2, 3+4, 5+6 → 1–4, 3–6 → 1–6)
    schritt: 2,          // s je Anschlag beim Erarbeiten ohne Mikrofon
    schrittWarten: 0.8,  // s Gleiten zum nächsten Akkord im Wartemodus
    zielTempo: 100,      // % beim Spielen im Tempo
    vormachen: true,     // vor dem Erarbeiten einmal im Originaltempo vorspielen
    pause: 1,            // s zwischen Durchgängen
    einzaehlen: true,    // ein Takt Einzähler vor jedem Start
    metronom: true,      // Metronom beim Nachspielen
    andereHand: "aus",   // bei Hände getrennt: andere Hand "aus" | "hören"
    sprache: true,       // Ansagen vorlesen
    auto: false,         // automatisch weiter statt Selbsteinschätzung
    wiederholungen: 3,   // höchstens so viele Durchgänge je Phase, dann weiter
  };
  const HAND_TEXT = { R: "rechte Hand", L: "linke Hand", RL: "beide Hände" };
  const HAND_KURZ = { R: "R", L: "L", RL: "R+L" };
  const CANCEL = { cancel: true }, INTERRUPT = { interrupt: true };

  /* ------------------------------------------------------------ Speicher */
  let D = laden();
  function leer() { return { version: 1, lernende: [], stuecke: {}, repertoire: [], versuche: [], aktiv: null }; }
  function laden() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}
    return gueltig(d) ? d : leer();
  }
  function gueltig(d) {
    return d && d.version === 1 && Array.isArray(d.lernende) && Array.isArray(d.repertoire) &&
           Array.isArray(d.versuche) && d.stuecke && typeof d.stuecke === "object";
  }
  function speichern() { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { console.warn(e); } }
  const neueId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function lernende() {
    if (!D.lernende.length) { D.lernende.push({ id: neueId(), name: "Ich" }); D.aktiv = D.lernende[0].id; speichern(); }
    if (!D.lernende.some(l => l.id === D.aktiv)) D.aktiv = D.lernende[0].id;
    return D.lernende.find(l => l.id === D.aktiv);
  }

  /* Stück = Fingerabdruck der Noten (Dateiname kann sich ändern). FNV-1a.
     Seit 2026-12-02 aus der Lage im Notentext (n.q, Viertel) statt Sekunden:
     MusicXML ist jetzt die Quelle, und das Tempo soll den Fingerabdruck nicht ändern.
     Alter Lernstand (aus MIDI-Dateien) wird beim Laden über Titel + Taktzahl übernommen. */
  let stueckId = null;
  function fingerabdruck(song) {
    let h = 0x811c9dc5;
    for (const n of song.notes) {
      const v = n.pitch * 1000003 + Math.round((n.q ?? n.start) * 48);
      h = Math.imul(h ^ (v & 0xffff), 16777619); h = Math.imul(h ^ (v >>> 16), 16777619);
    }
    return (h >>> 0).toString(16) + "-" + song.notes.length;
  }

  function eintrag() {
    if (!stueckId) return null;
    const lid = lernende().id;
    let e = D.repertoire.find(r => r.lernende === lid && r.stueck === stueckId);
    if (!e) {
      e = { lernende: lid, stueck: stueckId, einstellungen: { ...DEFAULTS }, position: null, stand: {} };
      D.repertoire.push(e); speichern();
    }
    // nur bekannte Schlüssel (alte Tempostufen-Einstellungen fallen weg)
    e.einstellungen = Object.fromEntries(Object.keys(DEFAULTS).map(k => [k, k in e.einstellungen ? e.einstellungen[k] : DEFAULTS[k]]));
    return e;
  }

  /* ------------------------------------------------------------ Lernpfad */
  function haende(song) {
    const gs = song.groups.map((g, i) => i);
    if (gs.length < 2) return { RL: gs };
    let R = gs.filter(i => handLetter(song.groups[i], i) === "R");
    let L = gs.filter(i => handLetter(song.groups[i], i) === "L");
    if (!R.length || !L.length) {      // keine Namen: tiefste Spur = links
      const s = gs.slice().sort((a, b) => song.groups[a].mean - song.groups[b].mean);
      L = [s[0]]; R = s.slice(1);
    }
    return { R, L, RL: gs };
  }

  function hatNoten(song, groups, a, b) {
    const t0 = song.measures[a - 1].start, t1 = song.measures[b].start;
    return song.notes.some(n => n.start >= t0 - 1e-6 && n.start < t1 - 1e-6 && groups.includes(n.g));
  }

  /* Progressive-Teil-Methode: Grundabschnitte zu Ketten; in jeder Kette alle
     zusammenhängenden Fenster von 1, 2, … Abschnitten (gleitend um einen
     Abschnitt). Zwischen zwei Ketten eine Übung für die Nahtstelle (letzter
     Abschnitt + erster Abschnitt), am Ende der Gesamtdurchlauf.
     Jede Übung in der Reihenfolge R, L, R+L. */
  function lernpfad(song, E) {
    const n = song.measures.length - 1;
    const U = Math.max(1, E.abschnitt | 0), K = Math.max(1, E.kette | 0);
    const units = [];
    for (let a = 1; a <= n; a += U) units.push([a, Math.min(n, a + U - 1)]);
    const H = haende(song), hs = ["R", "L", "RL"].filter(h => H[h]);
    const P = [], seen = new Set();
    const add = (a, b, stufe, art) => {
      for (const h of hs) {
        const key = a + "-" + b + "|" + h;
        if (seen.has(key) || !hatNoten(song, H[h], a, b)) continue;
        seen.add(key);
        P.push({ key, a, b, hand: h, groups: H[h], stufe, art });
      }
    };
    for (let k0 = 0; k0 < units.length; k0 += K) {
      const ket = units.slice(k0, k0 + K);
      for (let s = 1; s <= ket.length; s++)
        for (let j = 0; j + s <= ket.length; j++) {
          add(ket[j][0], ket[j + s - 1][1], s, s === 1 ? "neu" : "kette");
          // Nahtstelle erst, wenn der erste Abschnitt der neuen Kette bekannt ist
          if (k0 > 0 && s === 1 && j === 0) add(units[k0 - 1][0], units[k0][1], 2, "naht");
        }
    }
    if (units.length > K) add(1, n, 9, "ganz");
    return P;
  }

  const takteText = (a, b) => a === b ? "Takt " + a : "Takte " + a + " bis " + b;
  const takteKurz = (a, b) => a === b ? "T. " + a : "T. " + a + "–" + b;

  /* ------------------------------------------------------------ Ablauf */
  const T = { lauf: null, zustand: "aus", snapshot: null, antwort: null,
              orig: null,            // das geladene Stück; S.song ist beim Erarbeiten ein Schritt-Song davon
              warten: null,          // laufender Wartemodus (Enter überspringt)
              sprung: null,          // Übungsschlüssel nach ←/→ bzw. Klick: auch wenn schon fertig
              erklaert: new Set() }; // in dieser Sitzung schon lang angesagt
  const laeuft = () => !!T.lauf;

  const warte = (ms, tok) => new Promise((res, rej) => {
    const t0 = performance.now();
    const iv = setInterval(() => {
      if (T.lauf !== tok) { clearInterval(iv); rej(CANCEL); }
      else if (performance.now() - t0 >= ms) { clearInterval(iv); res(); }
    }, 50);
  });

  function sprich(text, tok, E, info) {
    coach(text, null, null, info);
    if (!E.sprache || !window.speechSynthesis) return warte(Math.max(1200, text.length * 55), tok);
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "de-DE";
    const v = speechSynthesis.getVoices().find(v => /^de/i.test(v.lang));
    if (v) u.voice = v;
    return new Promise((res, rej) => {
      let fertig = false;
      const ende = () => { if (fertig) return; fertig = true; clearInterval(iv); T.lauf === tok ? res() : rej(CANCEL); };
      // Ohne installierte Stimme feuert onend manchmal nie: Zeitgrenze als Rückfall.
      const limit = performance.now() + 2000 + text.length * 90;
      const iv = setInterval(() => { if (T.lauf !== tok || performance.now() > limit) ende(); }, 100);
      u.onend = u.onerror = ende;
      speechSynthesis.speak(u);
    });
  }

  function modi(ex, ziel, E) {
    S.song.groups.forEach((g, i) => {
      g.mode = ex.groups.includes(i) ? ziel : (E.andereHand === "hören" ? "play" : "hide");
    });
    buildHands();
  }

  /* Ein Takt Einzähler: Klicks im Takt des Übungsbeginns, endet genau am ersten Ton. */
  function einzaehler(ex, speed) {
    const ms = S.song.measures, m = ms[ex.a - 1];
    const bs = S.song.beats.filter(b => b.t >= m.start - 1e-6 && b.t < ms[ex.a].start - 1e-6);
    const per = (m.den === 8 && m.num % 3 === 0 && m.num > 3) ? 3 : 1;
    const zahl = Math.max(1, Math.round(m.num / per));
    // Schlagdauer aus dem Takt selbst (Auftakt: aus dem Folgetakt)
    let dauer = bs.length > 1 ? bs[1].t - bs[0].t : (ms[ex.a].start - m.start) / zahl;
    if (bs.length < zahl && ex.a < ms.length - 2) dauer = (ms[ex.a + 1].start - ms[ex.a].start) / zahl;
    const d = dauer / speed, t0 = ctx.currentTime + 0.1;
    for (let i = 0; i < zahl; i++) click(t0 + i * d, i === 0);
    return 0.04 + zahl * d;   // lead für play(): Anker = t0 + zahl·d
  }

  /* Schritttakt: Zeitachse so verzerrt, dass jeder Anschlagszeitpunkt der geübten
     Hand(e) genau dt Sekunden bekommt; dazwischen linear (Takt-/Schlagstriche,
     Notenenden, andere Hand). Ein über mehrere Anschläge gehaltener Ton bleibt
     entsprechend länger. Vor dem ersten / nach dem letzten Anschlag: Originalzeit.
     Gruppen werden geteilt, damit die Hand-Modi weiter wirken; note.orig → Original. */
  function schrittSong(orig, groups, dt) {
    const on = [];
    for (const n of orig.notes) if (groups.includes(n.g) && (!on.length || n.start - on[on.length - 1] >= 0.03)) on.push(n.start);
    if (!on.length) return orig;
    const K = on.length, ziel = k => on[0] + k * dt;
    const map = t => {
      if (t <= on[0]) return t;
      if (t >= on[K - 1]) return ziel(K - 1) + (t - on[K - 1]);
      const k = lowerBound(on, t, x => x) - 1;          // on[k] < t ≤ on[k+1]
      return ziel(k) + dt * (t - on[k]) / (on[k + 1] - on[k]);
    };
    const notes = orig.notes.map(n => ({ ...n, start: map(n.start), end: Math.max(map(n.end), map(n.start) + 0.05), orig: n, mark: null }));
    return { ...orig, notes, schritt: dt,
             measures: orig.measures.map(m => ({ ...m, start: map(m.start) })),
             beats: orig.beats.map(b => ({ ...b, t: map(b.t) })),
             duration: Math.max(...notes.map(n => n.end)) };
  }
  function songSetzen(song) { if (song && S.song !== song) S.song = song; }

  /* n Durchgänge der Übung. opt.schritt: Schritttakt (s je Anschlag) statt Tempo;
     opt.warte: Wartemodus-Steuerung (siehe warten()). */
  async function durchgaenge(tok, ex, tempo, n, ziel, E, metro, opt = {}) {
    pause(); markierungenLoeschen();
    songSetzen(opt.schritt ? schrittSong(T.orig, ex.groups, opt.schritt) : T.orig);
    modi(ex, ziel, E);
    el.loopA.value = ex.a; el.loopB.value = ex.b;
    el.reps.value = n; el.gap.value = E.pause; el.ramp.value = 0;
    S.loop = true; el.loop.classList.add("on");
    S.metro = metro; el.metro.classList.toggle("on", metro);
    setSpeed(opt.schritt ? 100 : tempo);
    S.pos = S.song.measures[ex.a - 1].start;
    ensureAudio(); await ctx.resume();
    // im Schritttakt kein Einzähler (es gibt kein Metrum); die Noten fallen 1,5 s ein
    const lead = opt.schritt ? 1.5 : E.einzaehlen ? einzaehler(ex, tempo / 100) : 0;
    if (opt.warte) opt.warte.vorbereiten();
    play(lead);
    try {
      await new Promise((res, rej) => {
        const iv = setInterval(() => {
          if (T.lauf !== tok) { clearInterval(iv); rej(CANCEL); return; }
          if (opt.warte && S.playing) opt.warte.pruefen();
          if (!S.playing) { clearInterval(iv); S.finished ? res() : rej(INTERRUPT); }
        }, 25);
      });
    } finally { S.warte = null; T.warten = null; }
  }

  /* Wartemodus: Akkorde = Anschlagszeitpunkte der Übung (im Schritt-Song).
     Der Player hält bei S.warte.ziel an; ein Akkord gilt, wenn jeder seiner Töne
     seit dem vorigen Akkord einen Anschlag hatte – alle innerhalb AKKORD_ZUSAMMEN (notenfall.html) –, der stärker ist als auf den
     Nachbarhalbtönen (außer diese sind selbst im Akkord). Enter überspringt (←/→ wechselt seit 2026-12-02 die Übung). */
  function warten(ex, Q) {               // Q = Eingabe: Midi oder Hoeren (gleiche Schnittstelle)
    const C = [];
    const W = { C, k: 0, ab: 0, ok: new Map(), seit: 0, uebersprungen: 0, daneben: 0, warte: [], halt: null };
    const ziel = () => { S.warte = { ziel: W.k < C.length ? C[W.k].t : Infinity }; };
    const fertig = () => {
      if (W.halt !== null) W.warte.push(ctx.currentTime - W.halt);
      for (const n of C[W.k].ns) n.mark = n.mark || "ok";
      W.k++; W.ok = new Map(); W.halt = null; ziel(); weiter();
    };
    W.vorbereiten = () => {              // erst hier: S.song ist jetzt der Schritt-Song
      const ms = S.song.measures, t0 = ms[ex.a - 1].start, t1 = ms[ex.b].start;
      for (const n of S.song.notes) {
        if (!ex.groups.includes(n.g) || n.start < t0 - 1e-6 || n.start >= t1 - 1e-6) continue;
        const c = C[C.length - 1];
        if (c && n.start - c.t < 0.01) { c.ps.add(n.pitch); c.ns.push(n); } else C.push({ t: n.start, ps: new Set([n.pitch]), ns: [n] });
      }
      W.ab = Q.letzteId(); ziel();
    };
    W.pruefen = () => {
      if (W.k >= C.length) return;
      if (S.mode === "halt" && W.halt === null) W.halt = ctx.currentTime;
      const c = C[W.k];
      for (const e of Q.anschlaege(W.ab)) {
        W.ab = e.id;
        if (e.t < W.seit) continue;
        if (!c.ps.has(e.p)) { if (Q === window.Midi) W.daneben++; continue; }   // Mikrofon: Obertöne wären „daneben“
        if (e.o > 1.2 * e.nb || c.ps.has(e.p - 1) || c.ps.has(e.p + 1)) {
          W.ok.set(e.p, e.t);
          for (const n of c.ns) if (n.pitch === e.p) n.mark = "ok";
        }
      }
      // Akkord zusammen anschlagen (2026-12-02, „sie sollen auch zusammen gedrückt werden“)
      const neu = Math.max(-1, ...W.ok.values());
      for (const [p, t] of W.ok) if (neu - t > AKKORD_ZUSAMMEN) { W.ok.delete(p); for (const n of c.ns) if (n.pitch === p) n.mark = null; }
      if ([...c.ps].every(p => W.ok.has(p))) { W.seit = Q.jetzt() - 0.02; fertig(); }
    };
    W.ueberspringen = () => { if (W.k < C.length) { W.uebersprungen++; W.seit = Q.jetzt(); fertig(); } };
    W.ergebnis = () => {
      const w = W.warte.slice().sort((a, b) => a - b);
      const m = { quelle: Q === window.Midi ? "midi" : "mikrofon", modus: "warten", schritte: C.length,
                  uebersprungen: W.uebersprungen, warteMedianS: w.length ? +w[w.length >> 1].toFixed(2) : 0 };
      if (Q === window.Midi) m.daneben = W.daneben;
      return m;
    };
    return W;
  }

  /* Vorschlag aus der Messung; die Entscheidung bleibt bei der/dem Lernenden. */
  // MIDI meldet auch falsche Töne: mehr als 10 % daneben ist nicht „sauber“
  const vorschlag = m => !m ? null : m.quote >= 0.9 && (m.falsch || 0) <= 0.1 * m.erwartet ? "sauber"
                                   : m.quote >= 0.7 ? "nochmal" : "zu schwer";
  function messInfo(m) {
    if (!m) return "";
    const f = Object.entries(m.fehlend).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([t, k]) => "Takt " + t + (k > 1 ? " (" + k + ")" : "")).join(", ");
    const midi = m.quelle === "midi";
    return `${midi ? "🎹" : "🎤"} ${m.erkannt} / ${m.erwartet} Töne ${midi ? "getroffen" : "gehört"} (${Math.round(100 * m.quote)} %)` +
           (f ? " · fehlend: " + f : "") + (midi ? ` · ${m.falsch} falsch` : "") +
           (m.timingMs !== null ? ` · Timing ±${m.timingMs} ms` : "") +
           (midi && m.versatzMs !== null && Math.abs(m.versatzMs) >= 30 ? ` · im Mittel ${Math.abs(m.versatzMs)} ms zu ${m.versatzMs > 0 ? "spät" : "früh"}` : "");
  }
  function erarbInfo(m) {
    if (!m) return "";
    return `${m.quelle === "midi" ? "🎹" : "🎤"} ${m.schritte} Schritte · ${m.uebersprungen} übersprungen` +
           (m.daneben !== undefined ? ` · ${m.daneben} daneben` : "") + ` · Warten im Mittel ${m.warteMedianS.toFixed(1)} s`;
  }

  const KN_TEMPO = [
    ["sauber", "✓ Sauber", "richtige Töne, im Takt, ohne Anhalten"],
    ["nochmal", "↻ Nochmal", "gleiches Tempo noch einmal"],
    ["zu schwer", "↓ Zu schwer", "zurück zum Erarbeiten ohne Tempo"],
  ];
  const KN_ERARB = [
    ["sitzt", "✓ Sitzt", "Töne und Finger sitzen – weiter im Tempo"],
    ["nochmal", "↻ Nochmal", "noch einmal ohne Tempo"],
  ];
  function frage(tok, text, knoepfe, info, empfohlen) {
    return new Promise((res, rej) => {
      coach(text, knoepfe, "Selbsteinschätzung", info, empfohlen);
      T.antwort = r => { T.antwort = null; T.lauf === tok ? res(r) : rej(CANCEL); };
      const iv = setInterval(() => { if (T.lauf !== tok) { clearInterval(iv); rej(CANCEL); } else if (!T.antwort) clearInterval(iv); }, 100);
    });
  }

  /* Automatisch weiter: Ergebnis ansagen und anzeigen (ohne Knöpfe), kurz warten. */
  async function bericht(tok, text, info, C) {
    await sprich(text, tok, C, info);
    await warte(1000 * C.pause, tok);
  }

  function versuch(E, ex, phase, tempo, ergebnis, messung, auto) {
    const v = { zeit: new Date().toISOString(), lernende: E.lernende, stueck: E.stueck, uebung: ex.key,
                takte: [ex.a, ex.b], hand: ex.hand, phase, ergebnis };
    if (auto) v.auto = true;
    if (tempo !== null) v.tempo = tempo;
    if (messung) v.messung = messung;
    D.versuche.push(v);
  }

  /* ------------------------------------------------------------ Mikrofon */
  const mikrofonGewuenscht = () => { try { return localStorage.getItem("notenfall.mikrofon") === "1"; } catch (e) { return false; } };

  /* Aufnahme des Nachspiel-Durchgangs gegen die Partitur prüfen (hoeren.js).
     Sollzeiten auf der AudioContext-Uhr: aus dem Anker der eben beendeten Wiedergabe. */
  function messen(ex, rec) {
    const ms = S.song.measures, t0 = ms[ex.a - 1].start, t1 = ms[ex.b].start;
    const noten = S.song.notes.filter(n => ex.groups.includes(n.g) && n.start >= t0 - 1e-6 && n.start < t1 - 1e-6);
    const erwartet = noten.map(n => ({ p: n.pitch, t: S.anchor.ctx + (n.start - S.anchor.song) / S.speed,
                                      takt: lowerBound(ms, n.start + 1e-6, m => m.start), ref: n }));
    // Toleranz wächst bei langsamem Tempo mit (Abweichungen skalieren mit der Notendauer)
    // Latenz ist eine Geräteeigenschaft: aus sicheren Durchgängen gemerkt und wiederverwendet
    let latenz = null;
    try { const v = localStorage.getItem("notenfall.mikrofon.latenz"); if (v !== null) latenz = +v; } catch (e) {}
    const tol = Math.min(0.25, 0.1 / Math.max(S.speed, 0.4));
    let r = Hoeren.auswerten(rec, erwartet, { tol, latenz });
    if (latenz !== null && r.quote < 0.5) {          // Gerät gewechselt? frei nachschätzen
      const frei = Hoeren.auswerten(rec, erwartet, { tol });
      if (frei.quote > r.quote + 0.3 && frei.erwartet >= 8) r = frei;
    }
    if (r.erwartet >= 8 && r.quote >= 0.8)
      try { localStorage.setItem("notenfall.mikrofon.latenz",
              String(latenz === null ? r.lag : 0.7 * latenz + 0.3 * r.lag)); } catch (e) {}
    const fehlend = {};
    for (const n of r.notes) {
      n.ref.mark = n.hit ? null : "fehlt";               // rot im Notenfall, bis zum nächsten Durchgang
      if (!n.hit) fehlend[n.takt] = (fehlend[n.takt] || 0) + 1;
    }
    return { quelle: "mikrofon", erkannt: r.erkannt, erwartet: r.erwartet, quote: +r.quote.toFixed(3),
             timingMs: r.timing === null ? null : Math.round(1000 * r.timing), latenzMs: Math.round(1000 * r.lag), fehlend };
  }
  /* MIDI-Anschläge des Durchgangs gegen die Partitur: exakt, ohne Latenzschätzung. */
  function messenMidi(ex, events) {
    const ms = S.song.measures, t0 = ms[ex.a - 1].start, t1 = ms[ex.b].start;
    const erwartet = S.song.notes.filter(n => ex.groups.includes(n.g) && n.start >= t0 - 1e-6 && n.start < t1 - 1e-6)
      .map(n => ({ p: n.pitch, t: S.anchor.ctx + (n.start - S.anchor.song) / S.speed, takt: lowerBound(ms, n.start + 1e-6, m => m.start), ref: n }));
    const r = Midi.auswerten(events, erwartet, { tol: Math.min(0.3, 0.15 / Math.max(S.speed, 0.4)) });
    const fehlend = {};
    for (const n of r.notes) { n.ref.mark = n.hit ? "ok" : "fehlt"; if (!n.hit) fehlend[n.takt] = (fehlend[n.takt] || 0) + 1; }
    const ms_ = v => v === null ? null : Math.round(1000 * v);
    return { quelle: "midi", erkannt: r.erkannt, erwartet: r.erwartet, quote: +r.quote.toFixed(3),
             timingMs: ms_(r.timing), versatzMs: ms_(r.versatz), falsch: r.falsch, fehlend };
  }
  const markierungenLoeschen = () => { for (const s of [S.song, T.orig]) if (s) for (const n of s.notes) n.mark = null; };

  /* Ansage: lang beim ersten Mal in dieser Sitzung, danach das Stichwort. */
  function ansage(art, lang, kurz, tok, C) {
    const erst = !T.erklaert.has(art); T.erklaert.add(art);
    return sprich(erst ? lang : kurz, tok, C);
  }
  const mikBereit = () => mikrofonGewuenscht() && window.Hoeren && Hoeren.aktiv();
  const midiGewuenscht = () => { try { return localStorage.getItem("notenfall.midi") === "1"; } catch (e) { return false; } };
  const midiBereit = () => midiGewuenscht() && window.Midi && Midi.aktiv();
  /* Eingabe für Wartemodus/Messung/Anzeige: MIDI vor Mikrofon (MIDI ist exakt). */
  const eingabe = () => midiBereit() ? Midi : mikBereit() ? Hoeren : null;

  async function ueben(tok, ex, i, total, E) {
    const C = E.einstellungen;
    const st = E.stand[ex.key] || (E.stand[ex.key] = {});
    if (st.tempo && st.erarbeitet === undefined) { st.begonnen = true; delete st.tempo; }   // Stand aus der Tempostufen-Zeit
    const was = takteText(ex.a, ex.b) + ", " + HAND_TEXT[ex.hand];
    const einleitung = { neu: "Neuer Abschnitt.", kette: "Jetzt verbinden.", naht: "Übergang üben.",
                         ganz: "Gesamtdurchlauf." }[ex.art];
    phase(`Übung ${i + 1} / ${total}`); markiere();
    await ansage("uebung", `${einleitung} ${was}.`, was + ".", tok, C);

    if (!st.begonnen && C.vormachen) {
      phase("Vormachen");
      await ansage("vormachen", "Hör zu und schau: so klingt es im Originaltempo.", "Zuhören.", tok, C);
      await durchgaenge(tok, ex, 100, 1, "play", C, false);
    }
    st.begonnen = true; speichern();

    const N = Math.max(1, C.wiederholungen | 0);
    const TASTEN = "←/→: Übung zurück/vor";
    let nErarb = 0, nTempo = 0;
    for (;;) {
      if (!st.erarbeitet) {
        const Q = eingabe(), mik = !!Q;
        phase((mik ? "Erarbeiten · Wartemodus" : "Erarbeiten · " + C.schritt + " s je Ton") +
              (C.auto ? ` · ${nErarb + 1}/${N}` : ""));
        if (!C.auto || nErarb === 0) await ansage(mik ? "warten" : "schritt",
          mik ? `Jetzt die Töne finden, Tempo ist egal. Die Noten warten, bis ich den richtigen Ton ${Q === window.Midi ? "bekomme" : "höre"}. Enter überspringt einen Akkord.`
              : `Jetzt die Töne finden, Tempo ist egal. Jeder Ton bleibt ${C.schritt} Sekunden. Spiel einfach mit.`,
          "Töne finden.", tok, C);
        let W = null;
        if (mik) { W = warten(ex, Q); T.warten = W; }
        coach(mik ? "Töne finden – ich warte auf dich" : "Töne finden", null, null,
              mik ? "Enter: Akkord überspringen · " + TASTEN : TASTEN);
        await durchgaenge(tok, ex, 100, 1, "show", C, false,
                          { schritt: mik ? C.schrittWarten : C.schritt, warte: W });
        const m = W ? W.ergebnis() : null;
        const info = erarbInfo(m);
        const vor = m ? (m.uebersprungen === 0 && (m.daneben || 0) <= 0.1 * m.schritte && m.warteMedianS < 1.5 ? "sitzt" : "nochmal") : null;
        nErarb++;
        let r;
        if (C.auto) {
          r = vor === "sitzt" || nErarb >= N ? "sitzt" : "nochmal";
          await bericht(tok, r === "nochmal" ? `Noch einmal, ${nErarb + 1} von ${N}.`
                             : vor === "sitzt" ? "Sitzt. Jetzt im Tempo." : "Weiter im Tempo.", info, C);
        } else r = await frage(tok, "Sitzen Töne und Finger?", KN_ERARB, info, vor);
        versuch(E, ex, "erarbeiten", null, r, m || undefined, C.auto);
        if (r === "sitzt") { st.erarbeitet = true; speichern(); markiere(); }
        else { speichern(); continue; }
      }

      phase("Im Tempo · " + C.zielTempo + " %" + (C.auto ? ` · ${nTempo + 1}/${N}` : ""));
      const Q = eingabe(), mik = Q === window.Hoeren;
      if (C.auto && nTempo > 0) coach("Im Tempo", null, null, TASTEN);
      else await ansage("tempo", `Jetzt im Tempo, ${C.zielTempo} Prozent. Die Noten laufen stumm mit.` + (Q ? " Ich höre zu." : ""),
                   "Im Tempo.", tok, C);
      let rec = null, messung = null;
      if (Q) Q.start();
      // Metronom aus, solange das Mikrofon zuhört: jeder Klick wäre ein „Anschlag“ (MIDI stört er nicht)
      try { await durchgaenge(tok, ex, C.zielTempo, 1, "show", C, C.metronom && !mik); }
      finally { if (Q) rec = Q.stopp(); }
      if (rec) {
        phase("Auswertung"); coach("Ich werte aus …");
        await warte(30, tok);                       // Anzeige zeichnen lassen, dann rechnen
        try { messung = mik ? messen(ex, rec) : messenMidi(ex, rec); } catch (e) { console.warn(e); }
        if (messung && !C.auto) await sprich(`${messung.erkannt} von ${messung.erwartet}.` +
                                  (messung.falsch ? ` ${messung.falsch} falsch.` : ""), tok, C);
      }
      nTempo++;
      let r;
      if (C.auto) {
        r = vorschlag(messung) === "sauber" ? "sauber" : nTempo >= N ? "weiter" : "nochmal";
        const zahl = messung ? `${messung.erkannt} von ${messung.erwartet}` + (messung.falsch ? `, ${messung.falsch} falsch. ` : ". ") : "";
        await bericht(tok, zahl + (r === "sauber" ? "Sauber, weiter." : r === "weiter" ? "Weiter zur nächsten Übung."
                                                   : `Noch einmal, ${nTempo + 1} von ${N}.`), messInfo(messung), C);
      } else r = await frage(tok, "Wie lief es?", KN_TEMPO, messInfo(messung), vorschlag(messung));
      versuch(E, ex, "tempo", C.zielTempo, r, messung, C.auto);
      if (r === "sauber" || r === "weiter") {
        st.fertig = true;
        if (r === "weiter" && messung) st.ungenau = true; else delete st.ungenau;   // ohne Messung weiß es niemand
        speichern(); markiere(); break;
      }
      if (r === "zu schwer") { st.erarbeitet = false; speichern(); markiere(); }
      else speichern();
    }
    if (!C.auto) await sprich("Geschafft.", tok, C);
  }

  async function lauf(tok) {
    try {
      for (;;) {
        const E = eintrag(), P = lernpfad(S.song, E.einstellungen);
        let i = P.findIndex(x => x.key === E.position);
        const gesprungen = i >= 0 && T.sprung === E.position; T.sprung = null;
        if (!gesprungen && (i < 0 || (E.stand[P[i].key] || {}).fertig)) {
          const j = P.findIndex((x, k) => k > i && !(E.stand[x.key] || {}).fertig);
          i = j >= 0 ? j : P.findIndex(x => !(E.stand[x.key] || {}).fertig);
        }
        if (i < 0) { phase("Fertig"); await sprich("Der ganze Lernpfad ist geschafft. Glückwunsch!", tok, E.einstellungen); stopp(); return; }
        E.position = P[i].key; speichern(); markiere();
        await ueben(tok, P[i], i, P.length, E);
      }
    } catch (e) {
      if (e === CANCEL) return;
      if (e === INTERRUPT && T.lauf === tok) {
        T.zustand = "angehalten"; knoepfe();
        coach("Angehalten.", [["weiter", "▶ Weiter", "Übung fortsetzen (Leertaste)"], ["stopp", "■ Beenden", ""]]);
        T.antwort = r => { T.antwort = null; r === "weiter" ? fortsetzen() : stopp(); };
        return;
      }
      console.error(e); stopp(); alertBanner("Lehrer: " + (e.message || e));
    }
  }

  async function start() {
    if (!S.song) { alertBanner("Erst ein Stück (MusicXML) laden"); return; }
    if (S.song.lektion) { alertBanner("Gerade ist eine Kurs-Übung geladen – erst ein Stück laden"); return; }
    if (window.Lesen && Lesen.aktiv()) Lesen.stopp();
    if (midiGewuenscht() && window.Midi) {
      try { await Midi.bereit(); } catch (e) { alertBanner("MIDI: " + e.message); }
      midiZeigen();
    }
    if (mikrofonGewuenscht() && !midiBereit() && window.Hoeren && !Hoeren.aktiv()) {
      try { await Hoeren.bereit(); } catch (e) { alertBanner("Mikrofon: " + e.message); }
      mikZeigen();
    }
    if (!T.orig || !S.song.schritt) T.orig = S.song;
    if (!T.snapshot) T.snapshot = {
      loop: S.loop, metro: S.metro, modes: S.song.groups.map(g => g.mode),
      ...Object.fromEntries(["speed", "loopA", "loopB", "reps", "gap", "ramp"].map(k => [k, el[k].value])),
    };
    fortsetzen();
  }
  function fortsetzen() {
    const tok = {}; T.lauf = tok; T.zustand = "läuft"; knoepfe();
    lauf(tok);
  }
  /* ←/→ bzw. Klick im Lernpfad: andere Übung. Läuft der Lehrer, beginnt sie sofort
     (auch eine schon fertige – zum Wiederholen); der alte Lauf bricht über das Token ab. */
  function springen(ziel) {
    const E = eintrag(); if (!E) return;
    const P = lernpfad(T.orig || S.song, E.einstellungen);
    if (!P.length) return;
    const i = typeof ziel === "string" ? P.findIndex(x => x.key === ziel)
            : clamp(P.findIndex(x => x.key === E.position) + ziel, 0, P.length - 1);
    if (i < 0) return;
    E.position = P[i].key; speichern(); markiere();
    if (T.zustand === "aus") return;
    T.sprung = P[i].key; T.antwort = null; T.warten = null; S.warte = null;
    if (window.speechSynthesis) speechSynthesis.cancel();
    pause(); markierungenLoeschen();
    fortsetzen();
  }
  function stopp() {
    T.lauf = null; T.sprung = null; T.antwort = null; T.zustand = "aus"; T.warten = null; S.warte = null;
    if (window.speechSynthesis) speechSynthesis.cancel();
    pause();
    if (S.song && S.song.schritt && T.orig) { S.pos = 0; S.song = T.orig; }
    const s = T.snapshot; T.snapshot = null;
    if (s && S.song) {
      for (const k of ["loopA", "loopB", "reps", "gap", "ramp"]) el[k].value = s[k];
      S.loop = s.loop; S.metro = s.metro;
      el.loop.classList.toggle("on", S.loop); el.metro.classList.toggle("on", S.metro);
      s.modes.forEach((m, i) => { if (S.song.groups[i]) S.song.groups[i].mode = m; });
      buildHands(); setSpeed(+s.speed);
    }
    markierungenLoeschen();
    coach(null); phase(""); knoepfe(); markiere();
  }

  /* ------------------------------------------------------------ Oberfläche */
  const css = document.createElement("style");
  css.textContent = `
  #lehrer { width:330px; flex:none; background:var(--panel); border-left:1px solid #333; overflow:auto;
            padding:10px 12px; display:flex; flex-direction:column; gap:10px; }
  #lehrer[hidden], #lehrer [hidden] { display:none !important; }
  #lehrer button:disabled { opacity:.4; cursor:default; }
  #lehrer h3 { margin:0; font-size:15px; display:flex; justify-content:space-between; align-items:center; }
  #lehrer .row { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
  #lehrer .lbl { color:var(--muted); font-size:12px; }
  #lehrer select { flex:1; min-width:0; }
  #lehrer .bar { height:6px; background:#333; border-radius:3px; overflow:hidden; flex:1; }
  #lehrer .bar > div { height:100%; background:var(--acc); }
  #lPfad { list-style:none; margin:0; padding:0; flex:1; min-height:120px; overflow:auto; border:1px solid #333;
           border-radius:5px; font-size:13px; }
  #lPfad li { display:flex; justify-content:space-between; padding:2px 8px; cursor:pointer; }
  #lPfad li:hover { background:#2a2a2a; }
  #lPfad li.cur { background:#3a3318; color:#fff; }
  #lPfad li.done { color:#7c7; }
  #lPfad li .t { color:var(--muted); font-variant-numeric:tabular-nums; }
  #lehrer details { font-size:13px; }
  #lehrer details label { display:flex; justify-content:space-between; align-items:center; margin:3px 0; gap:8px; }
  #lehrer details input[type=number] { width:64px; }
  #coach { position:absolute; left:50%; top:46px; transform:translateX(-50%); max-width:min(640px, 90%);
           background:rgba(20,20,20,.92); border:1px solid #555; border-radius:10px; padding:12px 18px;
           text-align:center; box-shadow:0 4px 18px #000a; }
  #coach[hidden] { display:none; }
  #coach .ph { color:var(--acc); font-size:12px; text-transform:uppercase; letter-spacing:.06em; }
  #coach .tx { font-size:22px; font-weight:600; margin:4px 0; }
  #coach .bt { display:flex; gap:8px; justify-content:center; margin-top:8px; }
  #coach .bt button { font-size:16px; padding:6px 14px; }
  #coach .bt button.vorschlag { border-color:var(--acc); box-shadow:0 0 0 2px var(--acc); }
  #coach .in { color:#cfcfcf; font-size:14px; }
  /* im Seitenpanel: verdeckt keine Noten */
  #lehrer #coach { position:static; transform:none; max-width:none; padding:8px 10px; box-shadow:none;
                   background:#1c1c1c; border-color:var(--acc); }
  #lehrer #coach .tx { font-size:17px; }
  #lehrer #coach .in { font-size:12px; }
  #lehrer #coach .bt { flex-wrap:wrap; }
  #lehrer #coach .bt button { font-size:14px; padding:5px 10px; }
  /* Panel zu: klein in der rechten unteren Ecke */
  #coach.ecke { left:auto; right:8px; top:auto; bottom:8px; transform:none; max-width:280px; padding:6px 10px; z-index:5; }
  #coach.ecke .tx { font-size:14px; }
  #coach.ecke .in { font-size:11px; }
  #coach.ecke .bt button { font-size:13px; padding:4px 8px; }
  #lPegel { flex:1; height:6px; background:#333; border-radius:3px; overflow:hidden; }
  #lPegel > div { height:100%; width:0; background:#4fb8a0; transition:width .1s; }`;
  document.head.append(css);

  el.lehrer.innerHTML = `
    <h3>Lehrer <button id="lZu" title="Schließen (T)">✕</button></h3>
    <div class="row"><span class="lbl">Lernende/r</span><select id="lWer"></select>
      <button id="lNeu" title="Lernende/n anlegen">+</button></div>
    <div class="row" id="lNeuRow" hidden><input id="lName" placeholder="Name" style="flex:1">
      <button id="lNeuOk">Anlegen</button></div>
    <div id="lStueck" class="lbl">Kein Stück geladen</div>
    <div class="row"><div class="bar"><div id="lBar" style="width:0"></div></div><span id="lZahl" class="lbl"></span></div>
    <div class="row"><button id="lStart">▶ Üben</button><button id="lStopp" disabled>■ Beenden</button>
      <span id="lZustand" class="lbl"></span></div>
    <div class="row" title="Statt der Selbsteinschätzung entscheidet die Messung (USB-Klavier oder Mikrofon). Spätestens nach dieser Zahl von Durchgängen je Phase geht es zur nächsten Übung. ←/→ springt zur vorigen/nächsten Übung.">
      <label><input type="checkbox" id="lAuto"> Automatisch weiter</label>
      <span class="lbl">max.</span><input type="number" id="lWdh" min="1" max="20" step="1" style="width:46px">
      <span class="lbl">Durchgänge</span></div>
    <div class="row"><button id="lMik" title="Beim Nachspielen per Mikrofon prüfen, welche Töne gespielt wurden. Das Metronom ist dabei aus.">🎤 Mikrofon</button>
      <div id="lPegel" title="Mikrofonpegel"><div></div></div><span id="lMikInfo" class="lbl"></span>
      <button id="lHoerAnz" title="Im Notenfall halbtransparent anzeigen, welche Töne gerade gehört (Mikrofon) bzw. gedrückt (MIDI) werden – Prüfhilfe">👂</button></div>
    <div class="row"><button id="lMidi" title="Digitalpiano per USB (Web MIDI): exakte Kontrolle, auch falsche Töne. Hat Vorrang vor dem Mikrofon.">🎹 USB-Klavier</button>
      <span id="lMidiInfo" class="lbl"></span></div>
    <div class="lbl">Lernpfad – Klick wählt die nächste Übung</div>
    <ul id="lPfad"></ul>
    <details><summary>Einstellungen (pro Stück)</summary><div id="lEin"></div></details>
    <div class="row"><button id="lExport" title="Lernstand als JSON-Datei speichern">Export</button>
      <button id="lImport" title="Lernstand aus JSON-Datei laden (ersetzt den aktuellen)">Import</button>
      <input type="file" id="lDatei" accept=".json,application/json" hidden>
      <button id="lReset" title="Lernstand dieses Stücks für diese/n Lernende/n löschen">Zurücksetzen</button></div>`;
  const coachEl = document.createElement("div");
  coachEl.id = "coach"; coachEl.hidden = true;
  const $ = id => document.getElementById(id);
  // Ort der Anzeige: im Panel unter der Kopfzeile, sonst klein in der Ecke des Notenfalls
  function coachOrt() {
    if (!el.lehrer.hidden) { if (coachEl.parentNode !== el.lehrer) el.lehrer.insertBefore(coachEl, el.lehrer.children[1]); coachEl.classList.remove("ecke"); }
    else { if (coachEl.parentNode !== el.fall) el.fall.append(coachEl); coachEl.classList.add("ecke"); }
  }
  coachOrt();

  const EIN = [
    ["abschnitt", "Takte pro Abschnitt", 1, 8, 1], ["kette", "Abschnitte pro Kette", 1, 8, 1],
    ["schritt", "Erarbeiten: s je Ton (ohne Mikrofon)", 0.5, 10, 0.5],
    ["schrittWarten", "Wartemodus: Gleiten s", 0.2, 5, 0.1],
    ["zielTempo", "Im Tempo %", 10, 100, 5], ["vormachen", "Vormachen im Originaltempo"],
    ["pause", "Pause zwischen Durchgängen s", 0, 10, 0.5],
    ["einzaehlen", "Einzähler"], ["metronom", "Metronom beim Nachspielen"], ["sprache", "Ansagen vorlesen"],
    ["andereHand", "Andere Hand hören (Hände getrennt)"],
  ];
  function einstellungenZeigen() {
    const E = eintrag(), box = $("lEin");
    box.innerHTML = "";
    $("lAuto").checked = !!(E && E.einstellungen.auto);
    $("lWdh").value = E ? E.einstellungen.wiederholungen : DEFAULTS.wiederholungen;
    $("lAuto").disabled = $("lWdh").disabled = !E;
    if (!E) return;
    for (const [k, txt, min, max, step] of EIN) {
      const lab = document.createElement("label"), inp = document.createElement("input");
      lab.append(txt, inp);
      if (k === "andereHand") { inp.type = "checkbox"; inp.checked = E.einstellungen[k] === "hören"; }
      else if (typeof DEFAULTS[k] === "boolean") { inp.type = "checkbox"; inp.checked = E.einstellungen[k]; }
      else Object.assign(inp, { type: "number", min, max, step, value: E.einstellungen[k] });
      inp.onchange = () => {
        E.einstellungen[k] = k === "andereHand" ? (inp.checked ? "hören" : "aus")
                           : inp.type === "checkbox" ? inp.checked : clamp(+inp.value || DEFAULTS[k], min, max);
        speichern(); markiere();
      };
      box.append(lab);
    }
  }

  function lernendeZeigen() {
    const cur = lernende();
    $("lWer").innerHTML = "";
    for (const l of D.lernende) $("lWer").append(new Option(l.name, l.id, false, l.id === cur.id));
  }

  let pfadCache = null;
  function markiere() {
    const E = eintrag(), ul = $("lPfad");
    if (!E) { ul.innerHTML = ""; return; }
    const P = lernpfad(S.song, E.einstellungen);
    const sig = E.einstellungen && JSON.stringify(E.einstellungen) + stueckId + D.aktiv;
    if (!pfadCache || pfadCache.sig !== sig) {
      ul.innerHTML = "";
      P.forEach((ex, i) => {
        const li = document.createElement("li");
        li.style.paddingLeft = 8 + Math.min(ex.stufe - 1, 4) * 12 + "px";
        li.innerHTML = `<span>${takteKurz(ex.a, ex.b)} · ${HAND_KURZ[ex.hand]}${ex.art === "naht" ? " (Übergang)" : ex.art === "ganz" ? " (ganz)" : ""}</span><span class="t"></span>`;
        li.onclick = () => springen(ex.key);
        ul.append(li);
      });
      pfadCache = { sig };
    }
    let fertig = 0;
    P.forEach((ex, i) => {
      const li = ul.children[i], st = E.stand[ex.key];
      if (st && st.fertig) fertig++;
      li.classList.toggle("done", !!(st && st.fertig));
      li.classList.toggle("cur", ex.key === E.position);
      li.lastChild.textContent = st && st.fertig ? (st.ungenau ? "≈" : "✓") : st && st.erarbeitet ? "♪ Töne sitzen" : st && st.begonnen ? "…" : "";
      li.lastChild.title = st && st.ungenau ? "automatisch weiter, noch nicht sauber gemessen" : "";
    });
    $("lBar").style.width = (P.length ? 100 * fertig / P.length : 0) + "%";
    $("lZahl").textContent = fertig + " / " + P.length;
    const cur = ul.querySelector(".cur");
    if (cur && !el.lehrer.hidden) cur.scrollIntoView({ block: "nearest" });
  }

  function knoepfe() {
    $("lStart").disabled = !S.song || T.zustand === "läuft";
    $("lStart").textContent = T.zustand === "angehalten" ? "▶ Weiter" : "▶ Üben";
    $("lStopp").disabled = T.zustand === "aus";
    $("lZustand").textContent = T.zustand === "aus" ? "" : T.zustand;
    el.lehrerBtn.classList.toggle("on", !el.lehrer.hidden || T.zustand !== "aus");
  }

  let phaseText = "";
  function phase(p) { phaseText = p; }
  function coach(text, buttons, ph, info, empfohlen) {
    if (text === null) { coachEl.hidden = true; return; }
    coachEl.hidden = false;
    coachEl.innerHTML = "";
    const a = document.createElement("div"); a.className = "ph"; a.textContent = ph || phaseText;
    const b = document.createElement("div"); b.className = "tx"; b.textContent = text;
    coachEl.append(a, b);
    if (info) { const c = document.createElement("div"); c.className = "in"; c.textContent = info; coachEl.append(c); }
    if (buttons) {
      const row = document.createElement("div"); row.className = "bt";
      for (const [val, label, tip] of buttons) {
        const btn = document.createElement("button"); btn.textContent = label; btn.title = tip;
        btn.onclick = () => T.antwort && T.antwort(val);
        if (val === empfohlen) { btn.classList.add("vorschlag"); btn.title += " – Vorschlag nach Mikrofon"; }
        row.append(btn);
      }
      coachEl.append(row);
    }
  }

  function panel(auf) {
    el.lehrer.hidden = auf === undefined ? !el.lehrer.hidden : !auf;
    coachOrt();
    if (!el.lehrer.hidden && window.Kurs && el.kurs && !el.kurs.hidden) Kurs.panel(false);
    knoepfe(); markiere();
    window.dispatchEvent(new Event("resize"));   // Notenfall + Notenblatt an neue Breite anpassen
  }

  function stueckGeladen(name) {
    if (T.lauf || T.zustand !== "aus") stopp();
    T.orig = null;
    stueckId = fingerabdruck(S.song);
    const titel = name.replace(/\.(mid|midi|musicxml|xml|mxl)$/i, ""), takte = S.song.measures.length - 1;
    if (!D.stuecke[stueckId]) {                     // Übernahme: gleiches Stück, alter Fingerabdruck (MIDI-Zeit)
      const alt = Object.keys(D.stuecke).find(k => k !== stueckId && !D.stuecke[k].q && D.stuecke[k].titel === titel && D.stuecke[k].takte === takte);
      if (alt) {
        for (const r of D.repertoire) if (r.stueck === alt) r.stueck = stueckId;
        for (const v of D.versuche) if (v.stueck === alt) v.stueck = stueckId;
        delete D.stuecke[alt];
      }
    }
    D.stuecke[stueckId] = { titel, takte, q: true };
    speichern();
    $("lStueck").textContent = D.stuecke[stueckId].titel + " – " + D.stuecke[stueckId].takte + " Takte";
    pfadCache = null;
    einstellungenZeigen(); markiere(); knoepfe();
  }

  function exportieren() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(D, null, 1)], { type: "application/json" }));
    a.download = "lernstand-" + new Date().toISOString().slice(0, 10) + ".json";
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function importieren(f) {
    let d; try { d = JSON.parse(await f.text()); } catch (e) {}
    if (!gueltig(d)) { alertBanner("Keine gültige Lernstand-Datei"); return; }
    if (T.zustand !== "aus") stopp();
    D = d; speichern(); pfadCache = null;
    lernendeZeigen(); einstellungenZeigen(); markiere();
    alertBanner("Lernstand importiert");
  }

  $("lZu").onclick = () => panel(false);
  el.lehrerBtn.onclick = () => panel();
  $("lStart").onclick = () => T.zustand === "angehalten" ? fortsetzen() : start();
  $("lStopp").onclick = stopp;
  $("lAuto").onchange = () => { const E = eintrag(); if (!E) return; E.einstellungen.auto = $("lAuto").checked; speichern(); };
  $("lWdh").onchange = () => { const E = eintrag(); if (!E) return;
    E.einstellungen.wiederholungen = clamp(Math.round(+$("lWdh").value) || DEFAULTS.wiederholungen, 1, 20);
    $("lWdh").value = E.einstellungen.wiederholungen; speichern(); };
  $("lWer").onchange = () => { if (T.zustand !== "aus") stopp(); D.aktiv = $("lWer").value; speichern(); pfadCache = null; einstellungenZeigen(); markiere(); };
  $("lNeu").onclick = () => { $("lNeuRow").hidden = !$("lNeuRow").hidden; $("lName").focus(); };
  const anlegen = () => {
    const name = $("lName").value.trim(); if (!name) return;
    const l = { id: neueId(), name }; D.lernende.push(l); D.aktiv = l.id; speichern();
    $("lName").value = ""; $("lNeuRow").hidden = true;
    if (T.zustand !== "aus") stopp();
    pfadCache = null; lernendeZeigen(); einstellungenZeigen(); markiere();
  };
  $("lNeuOk").onclick = anlegen;
  $("lName").onkeydown = e => { if (e.key === "Enter") anlegen(); e.stopPropagation(); };
  $("lExport").onclick = exportieren;
  $("lImport").onclick = () => $("lDatei").click();
  $("lDatei").onchange = () => { if ($("lDatei").files[0]) importieren($("lDatei").files[0]); $("lDatei").value = ""; };
  // Zweistufige Bestätigung statt confirm(): Browser-Dialoge blockieren die Seite.
  let resetScharf = 0;
  $("lReset").onclick = () => {
    const E = eintrag(); if (!E) return;
    if (Date.now() - resetScharf > 3000) { resetScharf = Date.now(); $("lReset").textContent = "Wirklich?";
      setTimeout(() => $("lReset").textContent = "Zurücksetzen", 3000); return; }
    if (T.zustand !== "aus") stopp();
    E.stand = {}; E.position = null;
    D.versuche = D.versuche.filter(v => !(v.lernende === E.lernende && v.stueck === E.stueck));
    speichern(); markiere(); $("lReset").textContent = "Zurücksetzen"; resetScharf = 0;
  };

  // Während der Lehrer übt: Leertaste = Anhalten / Weiter (statt freiem Play),
  // ←/→ = vorige/nächste Übung, Enter = Akkord überspringen (Wartemodus)
  window.addEventListener("keydown", e => {
    if (T.zustand === "aus") return;
    if (e.target.tagName === "INPUT" && e.target.type !== "range" || e.target.tagName === "SELECT") return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault(); e.stopImmediatePropagation(); springen(e.key === "ArrowRight" ? 1 : -1); return;
    }
    if (T.warten && e.key === "Enter") {
      e.preventDefault(); e.stopImmediatePropagation(); T.warten.ueberspringen(); return;
    }
    if (e.key !== " ") return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (T.zustand === "angehalten") fortsetzen();
    else if (S.playing) pause();      // → INTERRUPT im laufenden Durchgang
  }, true);

  function mikZeigen() {
    const an = mikrofonGewuenscht(), ok = window.Hoeren && Hoeren.aktiv();
    $("lMik").classList.toggle("on", an);
    $("lMikInfo").textContent = !an ? "aus" : midiBereit() ? "MIDI hat Vorrang" : ok ? "hört zu" : "startet mit ▶ Üben";
  }
  $("lMik").onclick = async () => {
    const an = !mikrofonGewuenscht();
    try { localStorage.setItem("notenfall.mikrofon", an ? "1" : "0"); } catch (e) {}
    if (an) { try { await Hoeren.bereit(); } catch (e) { alertBanner("Mikrofon: " + e.message);
                localStorage.setItem("notenfall.mikrofon", "0"); } }
    else if (window.Hoeren) Hoeren.schliessen();
    mikZeigen();
  };
  setInterval(() => {
    if (el.lehrer.hidden || !window.Hoeren || !Hoeren.aktiv()) { $("lPegel").firstChild.style.width = "0"; return; }
    $("lPegel").firstChild.style.width = Math.min(100, 100 * Math.sqrt(Hoeren.pegel())) + "%";
  }, 100);

  /* Prüfhilfe: was das Mikrofon gerade hört – türkis auf der Taste und als Säule über
     der Trefferlinie (Höhe/Deckkraft = Stärke), weißer Rahmen = frischer Anschlag.
     Oktav-/Duodezim-Geister über tiefen Tönen sind Obertöne, kein Fehler der Anzeige. */
  const ANZ = "notenfall.mikrofon.anzeige";
  const anzeigeAn = () => { try { return localStorage.getItem(ANZ) !== "0"; } catch (e) { return true; } };
  $("lHoerAnz").onclick = () => { try { localStorage.setItem(ANZ, anzeigeAn() ? "0" : "1"); } catch (e) {}
                                 $("lHoerAnz").classList.toggle("on", anzeigeAn()); };
  $("lHoerAnz").classList.toggle("on", anzeigeAn());
  nfOverlays.push((c, g) => {
    const Q = eingabe();
    if (!Q || !anzeigeAn()) return;
    c.save();
    c.font = "bold 11px system-ui"; c.textAlign = "center"; c.textBaseline = "bottom";
    for (const { p, st } of Q.hoertGerade()) {
      if (g.x[p] === undefined) continue;
      const x = g.x[p], w = g.w[p], kh = isBlack(p) ? g.kh * 0.62 : g.kh, h = 10 + 60 * st;
      c.fillStyle = `rgba(0,210,255,${(0.25 + 0.5 * st).toFixed(2)})`;
      c.fillRect(x, g.hitY + 1, w, kh);
      c.fillStyle = `rgba(0,210,255,${(0.15 + 0.4 * st).toFixed(2)})`;
      c.fillRect(x + 1, g.hitY - 2 - h, w - 2, h);
      if (st > 0.3) { c.fillStyle = "rgba(255,255,255,.85)"; c.fillText(SHARP[p % 12] + (Math.floor(p / 12) - 1), x + w / 2, g.hitY - 4 - h); }
    }
    const jetzt = Q.jetzt();
    c.lineWidth = 2;
    for (const e of Q.anschlaege(Q.letzteId() - 40)) {
      const alter = jetzt - e.t;
      if (alter < 0 || alter > 0.4 || g.x[e.p] === undefined) continue;
      c.strokeStyle = `rgba(255,255,255,${(1 - alter / 0.4).toFixed(2)})`;
      c.strokeRect(g.x[e.p] + 1, g.hitY + 2, g.w[e.p] - 2, (isBlack(e.p) ? g.kh * 0.62 : g.kh) - 3);
    }
    c.restore();
  });

  function midiZeigen() {
    const an = midiGewuenscht(), g = window.Midi ? Midi.geraete() : [];
    $("lMidi").classList.toggle("on", an);
    $("lMidiInfo").textContent = !an ? "aus" : !window.Midi || !Midi.aktiv() && !g.length ? "kein Gerät – Piano per USB anschließen" : g.join(", ");
  }
  $("lMidi").onclick = async () => {
    const an = !midiGewuenscht();
    try { localStorage.setItem("notenfall.midi", an ? "1" : "0"); } catch (e) {}
    if (an) { try { await Midi.bereit(); } catch (e) { alertBanner("MIDI: " + e.message); localStorage.setItem("notenfall.midi", "0"); } }
    else if (window.Midi) Midi.schliessen();
    midiZeigen(); mikZeigen();
  };
  if (window.Midi) {
    Midi.beiAenderung(() => { midiZeigen(); mikZeigen(); });
    // Erlaubnis bleibt gespeichert: beim Laden still wieder verbinden
    if (midiGewuenscht()) Midi.bereit().then(midiZeigen, () => midiZeigen());
  }

  lernendeZeigen(); knoepfe(); mikZeigen(); midiZeigen();
  return { laeuft, panel, stueckGeladen, aktiveLernende: () => lernende(), _intern: { lernpfad, D: () => D, eintrag, T } };
})();
window.Lehrer = Lehrer;   // top-level const is not a window property; the player checks window.Lehrer
