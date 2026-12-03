"use strict";
/* Tutor: das Tutormodell eines intelligenten tutoriellen Systems – entscheidet
   nach jedem Durchgang, was als Nächstes geübt wird. Grundlage: Lernermodell
   (lernermodell.js), Fehleranalyse (analyse.js), Phrasen aus dem Beiblatt (werk.js).

   Auftrag (ChatGPT-Gespräch 2026-12-03, 8:30, vom Auftraggeber übergeben):
   „он замечает слабые места … если много ошибок в ноте, он говорит вот именно
   эти места … сокращает количество нот вокруг ошибочного места и сокращает темп.
   Если человек всю фразу проиграл, но плохо, тогда … сокращает темп и разбираем
   фразу … потом наращиваем темп“; „когда человек ошибается … сыграй ещё раз …
   если длительно ошибается, компьютер сам проигрывает“; „одну проблему два раза,
   вторую проблему два раза … чтобы уровень выравнивался … попробовал всю фразу
   сыграть“. Ersetzt den abgeschalteten Lehrer (festes Wiederholungsschema).

   Begriffe (Entscheidung 2026-12-03: Fachbegriffe statt ChatGPT-Namen):
   - Beherrschungsstufe je Phrase (Mastery Learning) – siehe Lernermodell.
   - Schwachstellen im Wechsel üben = verschachteltes Üben (interleaved practice,
     „contextual interference“, Shea & Morgan 1979) statt eine Stelle auszureizen.
   - Hilfestufen = Scaffolding, Rücknahme bei Erfolg = Fading (Wood, Bruner & Ross):
       0 selbst · 1 langsamer · 2 vorspielen, dann selbst · 3 Töne finden (Warten,
       ohne Tempo) · 4 gemeinsam (Computer spielt die geübte Hand mit).
   - Ausschnitt um eine Fehlerstelle mit Kontext, der schrittweise wächst
     (Progressive-Teil-Methode).
   - Behalten: nach längerer Pause zuerst Kontrolldurchgang (verteilte Wiederholung).
   Jede Entscheidung wird mit einem Satz begründet („warum gerade das“).

   Ablauf je Phrase: (Kontrolle nach Pause) → neu: einmal vorspielen → Durchgang
   der ganzen Phrase → Entscheidung:
     sauber              → Serie +1; 2 in Folge: Stufe hoch bzw. Tempo +10 %
     überall Fehler      → langsamer, Hilfestufe hoch (bis vorspielen / Töne finden)
     einzelne Stellen    → Schwachstellen-Runden (im Wechsel, je ≤ 2 Versuche,
                           Kontext wächst nach 2 sauberen), danach wieder ganze Phrase
     nur Timing          → langsamer; bei gleichbleibendem Versatz: Metronom-Hinweis
   Phrase fertig ab Stufe 4 (Gefestigt), danach Verbinden mit der vorigen Phrase.
   Reihenfolge der Phrasen: Lernweg aus dem Lernplan (der Reihe nach, schwerste
   zuerst, rückwärts, KI-Schwerpunkte zuerst).
*/
const Tutor = (() => {
  const ABBRUCH = { abbruch: true }, HALT = { halt: true };
  const ZIEL_STUFE = 4;
  const HILFE = ["selbst", "langsamer", "vorspielen", "Töne finden", "gemeinsam"];
  const T = { tok: null, zustand: "aus", phrasen: [], reihe: [], idx: 0, sprung: null, schnappschuss: null, Q: null, text: "", grund: "", info: "" };
  const laeuft = () => T.zustand !== "aus";

  /* Lehrerprofile (Persona) – Auftrag (ChatGPT-Gespräch 2026-12-03, 18:34): „у учителей можно
     по аватарке … перебирать, допустим один только говорит ага-ага, дальше … другой больше
     вмешивается … подожди, послушай меня, сам проигрывает это место“. Alle Profile teilen
     dasselbe Tutormodell (dieselbe Diagnose, dieselben Übungen); sie unterscheiden sich nur in
     Rückmeldung (Häufigkeit, Wortlaut – knowledge of results, kurz) und Eingriffsstärke:
     höchste Hilfestufe, wie früh vorgespielt wird (Vormachen), Notennamen ansagen, falsche
     Töne schon während des Spiels nennen (gleichzeitige Rückmeldung). */
  const LEHRER = {
    stumm:     { name: "Stumm", bild: "🔇", eingriff: 0, maxHilfe: 4, sprich: [], saetze: {},
                 text: "spricht nicht – alles steht in der Leiste" },
    begleiter: { name: "Begleiter", bild: "🙂", eingriff: 1, maxHilfe: 1, sprich: ["lob", "stufe", "ende"],
                 text: "ruhig; lobt kurz, greift kaum ein, spielt nicht vor",
                 saetze: { lob: ["Gut.", "Ja, weiter.", "Schön."], stufe: ["Prima!"], ende: ["Fertig. Schön."] } },
    coach:     { name: "Coach", bild: "🧑‍🏫", eingriff: 3, maxHilfe: 4, sprich: ["lob", "stufe", "neu", "nochmal", "langsamer", "stelle", "vorspielen", "ende", "namen"],
                 text: "sagt kurz, was als Nächstes kommt; Wiederholen, langsamer, Vorspielen bei Bedarf",
                 saetze: { lob: ["Gut!", "Sauber.", "Weiter so."], nochmal: ["Noch einmal."], langsamer: ["Etwas langsamer."], stelle: ["Diese Stelle noch mal."],
                           stufe: ["Sehr gut – nächste Stufe."], neu: ["Erst hören, dann du."], vorspielen: ["Hör zu."], ende: ["Geschafft!"] } },
    mentor:    { name: "Mentor", bild: "🎹", eingriff: 5, maxHilfe: 4, frueh: true, namen: true, live: true,
                 sprich: ["lob", "stufe", "neu", "nochmal", "langsamer", "stelle", "vorspielen", "ende", "namen", "live"],
                 text: "greift ein: spielt früh vor, sagt Notennamen an, nennt falsche Töne schon beim Spielen",
                 saetze: { lob: ["Gut!", "Genau so."], nochmal: ["Warte – hör mir zu. Und noch einmal."], langsamer: ["Langsamer, ganz ruhig."], stelle: ["Diese Stelle. Hör zu."],
                           stufe: ["Sehr gut!"], neu: ["Hör erst zu."], vorspielen: ["Hör zu."], ende: ["Geschafft!"] } },
  };
  const lehrer = () => LEHRER[Lerner.einstellungen().lehrer] || LEHRER.coach;
  const zuletztGesagt = {};
  const waehle = (art, liste) => { if (!liste || !liste.length) return null; let i = Math.floor(Math.random() * liste.length); if (liste.length > 1 && liste[i] === zuletztGesagt[art]) i = (i + 1) % liste.length; return zuletztGesagt[art] = liste[i]; };
  function sprechen(text) {                       // ohne Warten (Live-Rückmeldung, Beispielsatz)
    if (!window.speechSynthesis || !text) return;
    const u = new SpeechSynthesisUtterance(text); u.lang = "de-DE"; u.rate = 1.1;
    const v = speechSynthesis.getVoices().find(v => /^de/i.test(v.lang)); if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  const tonName = p => Analyse.notenName(p).replace(/-?\d+$/, "");

  /* ------------------------------------------------------------ Leiste */
  const css = document.createElement("style");
  css.textContent = `
    #tutorLeiste { flex:none; display:flex; gap:12px; align-items:center; padding:6px 12px; background:#1d1b14;
                   border-top:2px solid var(--acc); border-bottom:1px solid #333; min-height:58px; }
    #tutorLeiste[hidden] { display:none; }
    #tutorLeiste .wo { font-size:12px; color:var(--muted); min-width:190px; line-height:1.35; }
    #tutorLeiste .wo b { color:var(--fg); }
    #tutorLeiste .mitte { flex:1; min-width:0; }
    #tutorLeiste .tx { font-size:17px; font-weight:600; }
    #tutorLeiste .gr { font-size:12px; color:#cfc6a8; margin-top:2px; }
    #tutorLeiste .knoepfe { display:flex; gap:6px; }
    #tutorLeiste .punkte { display:flex; gap:2px; margin-top:3px; flex-wrap:wrap; max-width:220px; }
    #tutorLeiste .punkte span { width:9px; height:9px; border-radius:2px; background:#3a3a3a; }
    #tutorLeiste .punkte span.s2 { background:#7a6a2a; } #tutorLeiste .punkte span.s3 { background:#a8902e; }
    #tutorLeiste .punkte span.s4 { background:#4caf50; } #tutorLeiste .punkte span.s5 { background:#2e7d32; }
    #tutorLeiste .punkte span.cur { outline:2px solid #fff; }`;
  document.head.append(css);
  const leiste = document.createElement("div");
  leiste.id = "tutorLeiste"; leiste.hidden = true;
  leiste.innerHTML = `<div class="wo"><div id="tWo"></div><div class="punkte" id="tPunkte"></div></div>
    <div class="mitte"><div class="tx" id="tTx"></div><div class="gr" id="tGr"></div></div>
    <div class="knoepfe"><button id="tZurueck" title="Vorige Phrase (←)">⏮</button><button id="tPause" title="Anhalten / weiter (Leertaste)">⏸</button>
      <button id="tVor" title="Nächste Phrase (→)">⏭</button><button id="tEnde" title="Üben beenden (Esc, T)">■</button></div>`;
  el.stage.insertBefore(leiste, el.fall);
  const $ = id => leiste.querySelector("#" + id);

  function anzeigen() {
    const ph = T.phrasen[T.reihe[T.idx]];
    if (T.uebung) { $("tWo").innerHTML = `<b>${T.uebung}</b>` + (T.info ? `<br>${T.info}` : ""); $("tPunkte").innerHTML = ""; }
    else if (ph) {
      const P = Lerner.phrase(ph.pid);
      $("tWo").innerHTML = `<b>Phrase ${ph.i + 1} / ${T.phrasen.length}</b> · T. ${ph.takt0}${ph.takt1 > ph.takt0 ? "–" + ph.takt1 : ""}<br>` +
        `Stufe ${P.stufe} ${Lerner.STUFEN[P.stufe]} · Tempo ${Math.round(P.tempo)} %` + (T.info ? `<br>${T.info}` : "");
      $("tPunkte").innerHTML = T.phrasen.map(p => `<span class="s${Lerner.phrase(p.pid).stufe}${p === ph ? " cur" : ""}" title="Phrase ${p.i + 1}: Stufe ${Lerner.phrase(p.pid).stufe}"></span>`).join("");
    }
    $("tTx").textContent = T.text; $("tGr").textContent = T.grund;
    $("tPause").textContent = T.zustand === "angehalten" ? "▶" : "⏸";
    el.tutorBtn.classList.toggle("on", laeuft());
  }
  /* art: lob | nochmal | langsamer | stelle | stufe | neu | vorspielen | namen | ende – das
     Lehrerprofil entscheidet, ob und mit welchem kurzen Satz gesprochen wird; die Leiste zeigt
     immer den vollen Text mit Begründung. */
  function sage(text, grund = "", tok, art) {
    T.text = text; T.grund = grund; anzeigen();
    const E = Lerner.einstellungen(), L = lehrer();
    let wort = null;
    if (E.sprache && L.eingriff > 0) wort = art ? (L.sprich.includes(art) ? (art === "namen" ? text : waehle(art, L.saetze[art]) || text) : null) : (L.eingriff >= 3 ? text : null);
    if (!wort || !window.speechSynthesis) return warte(Math.min(2600, 900 + 30 * text.length), tok);
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(wort); u.lang = "de-DE";
    const v = speechSynthesis.getVoices().find(v => /^de/i.test(v.lang)); if (v) u.voice = v;
    return new Promise((res, rej) => {
      let fertig = false;
      const ende = () => { if (fertig) return; fertig = true; clearInterval(iv); T.tok === tok ? res() : rej(ABBRUCH); };
      const limit = performance.now() + 2000 + wort.length * 90;
      const iv = setInterval(() => { if (T.tok !== tok || performance.now() > limit) ende(); }, 100);
      u.onend = u.onerror = ende; speechSynthesis.speak(u);
    });
  }
  const warte = (ms, tok) => new Promise((res, rej) => {
    const t0 = performance.now();
    const iv = setInterval(() => {
      if (T.tok !== tok) { clearInterval(iv); rej(ABBRUCH); }
      else if (performance.now() - t0 >= ms) { clearInterval(iv); res(); }
    }, 40);
  });

  /* ------------------------------------------------------------ Phrasen */
  /* Phrasen des geladenen Stücks: Grenzen von Hand (Editor) > automatischer Vorschlag. */
  function phrasen() {
    if (!S.song || S.song.lektion || !window.Lerner || !Lerner.werk()) return [];
    const w = Lerner.werk();
    if (!w.phrasen.auto) { w.phrasen.auto = Analyse.phrasenVorschlag(S.song).map(x => x.q); Lerner.speichern(); }
    return Analyse.phrasen(S.song, w.phrasen.hand || w.phrasen.auto);
  }
  /* Reihenfolge nach Lernweg (plan.weg): reihe | schwer | rueck | ki (Schwerpunkte zuerst) */
  function reihenfolge(ph) {
    const d = Lerner.daten(), weg = (d && d.plan.weg) || "reihe";
    const idx = ph.map((p, i) => i);
    if (weg === "rueck") return idx.reverse();
    if (weg === "schwer") {
      const sb = Analyse.steckbrief(S.song, ph), st = new Map(sb.schwierigkeit.map(s => [s.pid, s.stufe]));
      return idx.sort((a, b) => (st.get(ph[b].pid) || 0) - (st.get(ph[a].pid) || 0) || a - b);
    }
    if (weg === "ki" && d.plan.schwerpunkte && d.plan.schwerpunkte.length) {
      const prio = i => { const p = ph[i]; const k = d.plan.schwerpunkte.findIndex(s => s.takte && s.takte[0] <= p.takt1 && s.takte[1] >= p.takt0); return k < 0 ? 1e6 + i : k; };
      return idx.sort((a, b) => prio(a) - prio(b));
    }
    return idx;
  }
  const geuebt = () => S.song.groups.map((g, i) => i).filter(i => T.schnappschuss.modes[i] === "show").length
    ? S.song.groups.map((g, i) => i).filter(i => T.schnappschuss.modes[i] === "show")
    : S.song.groups.map((g, i) => i).filter(i => T.schnappschuss.modes[i] !== "hide");
  const handText = () => { const gs = geuebt(); return gs.length >= S.song.groups.length ? "beide Hände" : gs.map(g => S.song.groups[g].name).join(" + "); };
  /* Akkorde (gemeinsame Einsätze) der geübten Hände im Zeitraum */
  function akkorde(t0, t1) {
    const gs = geuebt(), C = [];
    for (const n of S.song.notes) {
      if (!gs.includes(n.g) || n.start < t0 - 1e-6 || n.start >= t1 - 1e-6) continue;
      const c = C[C.length - 1];
      if (c && n.start - c.t < 0.03) c.ns.push(n); else C.push({ t: n.start, ns: [n] });
    }
    return C;
  }
  const schlagBei = t => {
    const bs = S.song.beats, i = clamp(lowerBound(bs, t + 1e-6, b => b.t) - 1, 0, bs.length - 2);
    return bs.length > 1 ? bs[i + 1].t - bs[i].t : 0.5;
  };

  /* ------------------------------------------------------------ Durchgang */
  /* Ein Durchgang über [t0, t1) der Songzeit im Tempo tempo (%).
     modus: spielen (geübte Hand stumm, wird gemessen) | vorspielen | gemeinsam (geübte Hand klingt mit, gemessen)
            | finden (Warten: ohne Tempo, hält an jedem Akkord) → { rec, anker, speed, daneben? } */
  async function durchgang(tok, t0, t1, tempo, modus, opt = {}) {
    pause();
    const gs = geuebt(), snap = T.schnappschuss;
    S.song.groups.forEach((g, i) => { g.mode = gs.includes(i) ? (modus === "vorspielen" || modus === "gemeinsam" ? "play" : "show") : snap.modes[i]; });
    buildHands();
    const E = Lerner.einstellungen(), mik = T.Q === window.Hoeren;
    S.loop = false; el.loop.classList.remove("on");
    S.metro = E.metronom && !mik && (modus === "spielen" || modus === "gemeinsam"); el.metro.classList.toggle("on", S.metro);
    S.wartenAn = modus === "finden"; el.wartenBtn.classList.toggle("on", S.wartenAn);
    setSpeed(tempo);
    S.pos = t0;
    ensureAudio(); await ctx.resume();
    const C = akkorde(t0, t1);
    const letzte = C.length ? C[C.length - 1].t : t0;
    const stopp = Math.min(t1, letzte + schlagBei(letzte)) + 0.05;
    let lead = 0.4;
    const messen = modus === "spielen" || modus === "gemeinsam";
    const aufTon = !!opt.aufTon && messen && !!T.Q;
    if (E.einzaehlen && modus !== "finden" && !aufTon) {        // ein Takt Einzähler im Takt der Startstelle
      const ms = S.song.measures, m = ms[clamp(lowerBound(ms, t0 + 1e-6, x => x.start) - 1, 0, ms.length - 2)];
      const per = (m.den === 8 && m.num % 3 === 0 && m.num > 3) ? 3 : 1, zahl = Math.max(2, Math.round(m.num / per));
      const d = schlagBei(t0) / S.speed, a = ctx.currentTime + 0.1;
      for (let i = 0; i < zahl; i++) click(a + i * d, i === 0);
      lead = 0.04 + zahl * d;
    }
    const daneben0 = Warten.daneben();
    if (aufTon) {
      /* Start mit dem ersten gespielten Ton statt Einzähler (Einstufungstest, 2026-12-03:
         „warten auf erste note erst dann starten“): Aufnahme läuft, der erste Anschlag legt
         fest, wo der erste Einsatz liegt; das Tempo zählt ab dort. */
      T.Q.start();
      const ab = T.Q.letzteId(), ziel = C.length ? Math.max(...C[0].ns.map(n => n.pitch)) : null;
      const vorher = [T.text, T.grund];
      T.text = "Bereit – spiel den ersten Ton, dann geht es los"; T.grund = ziel !== null ? `Erster Ton: ${tonName(ziel)}. Danach im Tempo weiter.` : ""; anzeigen();
      const e = await new Promise((res, rej) => {
        const iv = setInterval(() => {
          if (T.tok !== tok) { clearInterval(iv); rej(ABBRUCH); return; }
          const a = T.Q.anschlaege(ab); if (a.length) { clearInterval(iv); res(a[0]); }
        }, 15);
      });
      [T.text, T.grund] = vorher; anzeigen();
      const s0 = C.length ? C[0].t : t0;
      S.pos = s0; play(0);
      S.anchor = { song: s0, ctx: e.t };
      S.next = lowerBound(S.song.notes, s0 + 0.03, n => n.start);          // ersten Einsatz nicht noch einmal auslösen
      S.nextBeat = lowerBound(S.song.beats, s0 + 1e-3, b => b.t);
    } else {
      if (messen && T.Q) T.Q.start();
      play(lead);
    }
    const anker = { ...S.anchor }, speed = S.speed;
    let rec = null;
    // gleichzeitige Rückmeldung (Mentor): falschen Ton sofort benennen – „здесь ноту соль не попал“
    const L = lehrer(), live = messen && E.sprache && L.live && T.Q === window.Midi;
    const zuCtx = s => anker.ctx + (s - anker.song) / speed;
    const sollLive = live ? S.song.notes.filter(n => gs.includes(n.g) && n.start >= t0 - 1e-6 && n.start < t1 - 1e-6).map(n => ({ p: n.pitch, t: zuCtx(n.start) })) : [];
    let abId = live ? Midi.letzteId() : 0, ruhe = 0, gesagt = 0;
    const liveTick = () => {
      for (const e of Midi.anschlaege(abId)) {
        abId = e.id;
        const nah = sollLive.filter(n => Math.abs(n.t - e.t) < 0.4);
        if (!nah.length || nah.some(n => n.p === e.p)) continue;
        if (performance.now() < ruhe || gesagt >= 3) continue;
        const z = nah.sort((a, b) => Math.abs(a.t - e.t) - Math.abs(b.t - e.t))[0];
        sprechen(tonName(z.p)); ruhe = performance.now() + 3500; gesagt++;
      }
    };
    try {
      await new Promise((res, rej) => {
        const iv = setInterval(() => {
          if (T.tok !== tok) { clearInterval(iv); rej(ABBRUCH); return; }
          if (!S.playing) { clearInterval(iv); rej(HALT); return; }
          if (live) liveTick();
          if (songNow() >= stopp && S.mode !== "halt") { clearInterval(iv); res(); }
        }, 25);
      });
      await new Promise(r => setTimeout(r, 120));      // letzte Anschläge/Loslassen noch aufnehmen
    } finally {
      if (messen && T.Q) rec = T.Q.stopp();
      pause(); S.wartenAn = snap.warten; el.wartenBtn.classList.toggle("on", S.wartenAn);
    }
    return { rec, anker, speed, daneben: Warten.daneben() - daneben0, C };
  }

  /* Messung eines Durchgangs gegen die Noten der geübten Hände in [t0, t1). */
  function auswerten(d, t0, t1, stufe, tolVorgabe) {
    const E = Lerner.einstellungen(), gs = geuebt();
    const noten = S.song.notes.filter(n => gs.includes(n.g) && n.start >= t0 - 1e-6 && n.start < t1 - 1e-6);
    const zuCtx = s => d.anker.ctx + (s - d.anker.song) / d.speed;
    const soll = noten.map(n => ({ k: n.k, p: n.pitch, g: n.g, t: zuCtx(n.start), ende: zuCtx(n.end), takt: n.mi + 1 }));
    const schlag = schlagBei(t0) / d.speed;
    let ist = d.rec || [];
    const mik = T.Q === window.Hoeren;
    if (mik && d.rec) {                               // Mikrofon: Erkennung aus der Aufnahme (hoeren.js)
      let lat = null; try { const v = localStorage.getItem("notenfall.mikrofon.latenz"); if (v !== null) lat = +v; } catch (e) {}
      const r = Hoeren.auswerten(d.rec, soll.map(s => ({ p: s.p, t: s.t })), { tol: Math.min(0.25, 0.6 * schlag), latenz: lat });
      ist = r.notes.filter(n => n.hit).map(n => ({ p: n.p, t: n.t + n.dt - (r.lag || 0) }));
    }
    return Analyse.vergleich(soll, ist, { schlag, tol: tolVorgabe ?? (E.toleranz[stufe] || 0.2), mikrofon: mik, dauer: stufe >= 4 && T.Q === window.Midi });
  }
  const zusammenfassung = r => ({ erwartet: r.erwartet, getroffen: r.getroffen, zaehler: r.zaehler, quote: +r.quote.toFixed(3),
    tonQuote: +r.tonQuote.toFixed(3), timingMs: r.timingMs, versatzMs: r.versatzMs, tempoVerh: r.tempoVerh, artikulation: r.artikulation, sauber: r.sauber });
  /* Fehler in Worten, z. B. „2× Substitution (T. 5: F4 statt E4), 1× zu spät“ */
  function fehlerText(r) {
    const teile = [];
    for (const [k, n] of Object.entries(r.zaehler)) {
      if (!n) continue;
      let t = n + "× " + Analyse.KLASSEN[k].name;
      if (k === "sub") { const b = r.notes.find(x => x.fehler.includes("sub")); if (b) t += ` (T. ${b.takt}: ${Analyse.notenName(b.statt)} statt ${Analyse.notenName(b.p)})`; }
      if (k === "aus") { const b = r.notes.find(x => x.fehler.includes("aus")); if (b) t += ` (T. ${b.takt}: ${Analyse.notenName(b.p)})`; }
      teile.push(t);
    }
    return teile.join(", ") || "keine Fehler";
  }

  /* ------------------------------------------------------------ Tutormodell */
  async function versuch(tok, ph, a, b, C, tempo, hilfe, rolle) {
    const t0 = C[a].t, t1 = b + 1 < C.length ? C[b + 1].t : ph.t1;
    const P = Lerner.phrase(ph.pid);
    if (hilfe === 2) {
      await sage("Hör zu und lies mit", "Ich spiele die Stelle einmal vor – danach du.", tok, "vorspielen");
      await durchgang(tok, t0, t1, tempo, "vorspielen");
      if (lehrer().namen) {                          // Notennamen ansagen (oberster Ton je Einsatz, höchstens 10)
        const namen = C.slice(a, b + 1).slice(0, 10).map(c => tonName(Math.max(...c.ns.map(n => n.pitch))));
        await sage(namen.join(" – "), "Die Töne der Stelle der Reihe nach.", tok, "namen");
      }
    }
    // gemeinsam nur mit USB-Klavier: das Mikrofon hörte den Computer mitspielen
    const modus = hilfe === 3 || (hilfe === 4 && T.Q === window.Hoeren) ? "finden" : hilfe === 4 ? "gemeinsam" : "spielen";
    const d = await durchgang(tok, t0, t1, tempo, modus);
    let r = null;
    if (modus === "finden") {
      r = { sauber: d.daneben === 0, tonQuote: d.daneben === 0 ? 1 : Math.max(0, 1 - d.daneben / Math.max(1, b - a + 1)), zaehler: { sub: d.daneben }, notes: [], einf: [], tonFehler: d.daneben, zeitFehler: 0, erwartet: 0 };
    } else r = auswerten(d, t0, t1, P.stufe);
    const v = { phrase: ph.pid, von: +C[a].ns[0].q.toFixed(3), bis: +(b + 1 < C.length ? C[b + 1].ns[0].q : ph.q1).toFixed(3),
                takte: [C[a].ns[0].mi + 1, C[b].ns[0].mi + 1], hand: handText(), tempo: Math.round(tempo), stufe: P.stufe, modus, hilfe: HILFE[hilfe], rolle,
                ergebnis: modus === "finden" ? { daneben: d.daneben, sauber: r.sauber } : zusammenfassung(r) };
    Lerner.erfassen(v, modus === "finden" ? null : r);
    if (modus !== "finden" && window.Kompetenz) Kompetenz.beobachten(r, geuebt(), { quelle: "stueck", tempo });
    return { r, v };
  }

  async function phraseUeben(tok, ph, verbinden) {
    const P = Lerner.phrase(ph.pid), E = Lerner.einstellungen();
    const C = akkorde(ph.t0, ph.t1);
    if (!C.length) return "leer";
    const N = C.length - 1;
    const d = Lerner.daten();
    const nie = !d.versuche.some(v => v.phrase === ph.pid);
    T.info = verbinden ? "Verbinden mit der vorigen Phrase" : ""; anzeigen();
    if (P.pruefen) {
      await sage(`Kontrolle: Phrase ${ph.i + 1}, ${handText()}`, `Seit über ${E.pauseTage} Tagen nicht geübt – ich prüfe, ob sie noch sitzt (Tempo ${Math.round(P.tempo)} %).`, tok);
      const { r } = await versuch(tok, ph, 0, N, C, P.tempo, 0, "kontrolle");
      const b = Lerner.phraseBewerten(ph.pid, r.sauber, P.tempo);
      if (r.sauber) { await sage("Sitzt noch!", `Stufe ${b.neu} bleibt. Weiter zur nächsten Phrase.`, tok, "lob"); return "fertig"; }
      await sage("Da ist etwas verloren gegangen", `${fehlerText(r)} – Stufe ${b.alt} → ${b.neu}. Wir frischen die Phrase auf.`, tok, "nochmal");
    } else if (nie && !verbinden) {
      await sage(`Neue Phrase ${ph.i + 1} – hör zu und lies mit`, "Erst hören und sehen, dann spielen.", tok, "neu");
      await durchgang(tok, ph.t0, ph.t1, Math.max(P.tempo, 80), "vorspielen");
    }
    let hilfe = 0, fehl = 0;
    for (let runde = 0; runde < 40; runde++) {
      const tempo = clamp(P.tempo * (hilfe === 1 ? 0.85 : 1), 25, 100);
      await sage(verbinden ? `Verbinden: Phrasen ${ph.i}–${ph.i + 1}` : `Phrase ${ph.i + 1} ganz – ${handText()}`,
                 hilfe ? `Hilfe: ${HILFE[hilfe]}.` : (T.grund || ""), tok);
      const { r } = await versuch(tok, ph, 0, N, C, tempo, hilfe, verbinden ? "verbinden" : "phrase");
      const zaehlt = hilfe !== 3 && hilfe !== 4;          // Töne finden / gemeinsam zählt nicht für die Stufe
      if (verbinden) {
        if (r.sauber) { await sage("Verbunden!", "Beide Phrasen sauber am Stück.", tok, "lob"); return "fertig"; }
        if (runde >= 2) { await sage("Gut – weiter", `${fehlerText(r)}. Die Naht übe ich später wieder.`, tok, "lob"); return "fertig"; }
        const ws = Analyse.schwachstellen(r, true);
        if (ws.length) await schwachstellenRunden(tok, ph, C, ws, tempo);
        continue;
      }
      if (r.sauber) {
        hilfe = Math.max(0, hilfe - 1); fehl = 0;                                  // Fading
        if (!zaehlt) { await sage("Richtig!", "Jetzt noch einmal mit weniger Hilfe.", tok, "lob"); continue; }
        const b = Lerner.phraseBewerten(ph.pid, true, tempo);
        if (b.neu > b.alt) {
          P.tempo = Math.min(100, Math.max(P.tempo, E.tempoZiel[b.neu] || P.tempo + 10)); Lerner.speichern();
          if (b.neu >= ZIEL_STUFE) { await sage(`Stufe ${b.neu}: ${Lerner.STUFEN[b.neu]}!`, "Phrase gefestigt – weiter.", tok, "stufe"); return "fertig"; }
          await sage(`Stufe ${b.neu}: ${Lerner.STUFEN[b.neu]}`, `Zweimal sauber – jetzt Tempo ${Math.round(P.tempo)} %.`, tok, "stufe");
        } else if (P.serie >= 2) {
          P.tempo = Math.min(100, P.tempo + 10); P.serie = 0; Lerner.speichern();
          await sage("Sicher – etwas schneller", `Zweimal sauber, für Stufe ${P.stufe + 1} fehlt noch Tempo: jetzt ${Math.round(P.tempo)} %.`, tok, "lob");
        } else await sage("Sauber! Noch einmal zur Bestätigung", "Zwei saubere Durchgänge in Folge zählen.", tok, "lob");
        continue;
      }
      if (zaehlt) Lerner.phraseBewerten(ph.pid, false, tempo);
      const ws = Analyse.schwachstellen(r, true);
      if (r.tonQuote < 0.5 || ws.length > 3) {                     // überall Fehler: ganze Phrase, langsamer, mehr Hilfe
        fehl++;
        P.tempo = Math.max(40, P.tempo - 15); Lerner.speichern();
        hilfe = Math.min(lehrer().maxHilfe, lehrer().frueh ? Math.max(2, hilfe + 1) : hilfe + 1);
        await sage("Noch einmal langsamer", `${fehlerText(r)} – fast überall daneben. Tempo ${Math.round(P.tempo)} %, Hilfe: ${HILFE[hilfe]}.`, tok, "langsamer");
      } else if (ws.length) {                                     // einzelne Stellen: Schwachstellen im Wechsel
        await sage(`${ws.length} Stelle${ws.length > 1 ? "n" : ""} gezielt üben`, `${fehlerText(r)} – der Rest sitzt. Ich nehme nur ${ws.length > 1 ? "diese Stellen im Wechsel" : "diese Stelle"} mit etwas Kontext, langsamer.`, tok, "stelle");
        await schwachstellenRunden(tok, ph, C, ws, tempo);
        T.grund = "Jetzt wieder die ganze Phrase – passen die Stellen auch im Zusammenhang?";
      } else {                                                    // nur Timing
        fehl++;
        P.tempo = Math.max(40, P.tempo - 10); Lerner.speichern();
        if (fehl >= 2) hilfe = Math.min(2, lehrer().maxHilfe, hilfe + 1);
        const tol = (E.toleranz[P.stufe] || 0.2) * schlagBei(ph.t0) * 1000 / (tempo / 100);
        const metro = r.versatzMs !== null && Math.abs(r.versatzMs) > tol / 2;
        await sage("Töne stimmen – Rhythmus ruhiger", `${fehlerText(r)}.` + (metro ? ` Im Mittel ${Math.abs(r.versatzMs)} ms zu ${r.versatzMs > 0 ? "spät" : "früh"} – auf das Metronom hören.` : "") + ` Tempo ${Math.round(P.tempo)} %.`, tok, "langsamer");
        if (metro && !S.metro && T.Q !== window.Hoeren) Lerner.einstellungSetzen("metronom", true);
      }
    }
    return "fertig";
  }

  /* Schwachstellen im Wechsel: A, B, C, A, B, C … je Besuch ≤ 2 Versuche; nach 2 sauberen
     in Folge wächst der Kontext; fertig, wenn die erweiterte Stelle sauber ist. */
  async function schwachstellenRunden(tok, ph, C, ws, tempo) {
    const N = C.length - 1;
    const stellen = ws.map(w => ({ a: Math.max(0, w.c0 - 1), b: Math.min(N, w.c1 + 1), serie: 0, fehl: 0, hilfe: 0, weit: 0, fertig: false, arten: [...w.arten] }));
    for (const s of stellen) if (s.b - s.a < 1) s.b = Math.min(N, s.a + 1);
    for (let runde = 0; runde < 3 && stellen.some(s => !s.fertig); runde++) {
      for (let i = 0; i < stellen.length; i++) {
        const s = stellen[i]; if (s.fertig) continue;
        for (let v = 0; v < 2; v++) {
          const tak = C[s.a].ns[0].mi + 1, tak2 = C[s.b].ns[0].mi + 1;
          const tp = clamp(tempo * (s.hilfe === 1 ? 0.75 : 0.85), 25, 100);
          await sage(`Stelle ${i + 1}/${stellen.length}: T. ${tak}${tak2 > tak ? "–" + tak2 : ""}`,
                     (stellen.length > 1 ? "Im Wechsel mit den anderen Stellen – so bleibt die ganze Phrase im Kopf. " : "") +
                     (s.hilfe ? "Hilfe: " + HILFE[s.hilfe] + ". " : "") + `Tempo ${Math.round(tp)} %.`, tok);
          const { r } = await versuch(tok, ph, s.a, s.b, C, tp, s.hilfe, "stelle");
          if (r.sauber) {
            s.serie++; s.fehl = 0; s.hilfe = Math.max(0, s.hilfe - 1);
            if (s.serie >= 2) {
              if (s.weit >= 1 || (s.a === 0 && s.b === N)) { s.fertig = true; T.grund = `Stelle ${i + 1} sitzt.`; break; }
              s.a = Math.max(0, s.a - 2); s.b = Math.min(N, s.b + 2); s.weit++; s.serie = 0;
              T.grund = `Stelle ${i + 1} sitzt – jetzt mit mehr Umgebung.`;
            }
            if (v === 0 && s.serie === 1) continue;
            break;
          }
          s.serie = 0; s.fehl++;
          if (s.fehl >= (lehrer().frueh ? 1 : 2)) { s.hilfe = Math.min(lehrer().maxHilfe, s.hilfe + 1); s.fehl = 0; }
          T.grund = fehlerText(r);
        }
      }
    }
  }

  async function lauf(tok) {
    try {
      const pruefen = Lerner.sitzungBeginnen();
      if (pruefen.length) await sage("Willkommen zurück", `Längere Pause – ich prüfe zuerst ${pruefen.length} Phrase${pruefen.length > 1 ? "n" : ""}, die schon saßen.`, tok);
      let vorige = null;
      for (;;) {
        if (T.sprung !== null) { T.idx = clamp(T.sprung, 0, T.reihe.length - 1); T.sprung = null; }
        else {
          // nächste: zuerst Kontrollen, dann die erste nicht gefestigte Phrase im Lernweg
          let i = T.reihe.findIndex(j => Lerner.phrase(T.phrasen[j].pid).pruefen);
          if (i < 0) i = T.reihe.findIndex(j => Lerner.phrase(T.phrasen[j].pid).stufe < ZIEL_STUFE);
          if (i < 0) { await sage("Alle Phrasen gefestigt!", "Jetzt das ganze Stück im Tempo – oder morgen wiederkommen: dann wird aus „Gefestigt“ „Beherrscht“.", tok, "ende"); stopp(); return; }
          T.idx = i;
        }
        const ph = T.phrasen[T.reihe[T.idx]];
        S.pos = ph.t0;                                 // Notenansicht springt gleich mit
        anzeigen();
        const r = await phraseUeben(tok, ph, false);
        // Verbinden mit der Nachbarphrase im Notentext (Progressive-Teil-Methode)
        const nb = T.phrasen[ph.i - 1];
        if (r === "fertig" && nb && Lerner.phrase(nb.pid).stufe >= ZIEL_STUFE && vorige !== ph.pid) {
          const zus = { ...nb, pid: nb.pid, t1: ph.t1, q1: ph.q1, takt1: ph.takt1 };
          await phraseUeben(tok, zus, true);
        }
        vorige = ph.pid;
      }
    } catch (e) {
      if (e === ABBRUCH) return;
      if (e === HALT && T.tok === tok) { T.zustand = "angehalten"; T.text = "Angehalten"; T.grund = "▶ oder Leertaste setzt fort, ⏮/⏭ wechselt die Phrase."; anzeigen(); return; }
      console.error(e); alertBanner("Tutor: " + (e.message || e)); stopp();
    }
  }

  /* ------------------------------------------------------------ Steuerung */
  async function start(phrasenIndex) {
    if (!S.song || S.song.lektion) { alertBanner("Erst ein Stück (MusicXML) laden"); return; }
    if (window.Lesen && Lesen.aktiv()) Lesen.stopp();
    if (window.Lehrer && Lehrer.laeuft()) { alertBanner("Erst den alten Lehrer beenden"); return; }
    const Q = await Geraete.bereit();
    if (!Q) { alertBanner("Für den Tutor: USB-Klavier oder Mikrofon unter ⚙ einschalten"); Seiten.zeigen("einst"); return; }
    if (Seiten.aktuell() !== "ueben") Seiten.zeigen("ueben");
    if (window.Kurs && document.getElementById("kurs") && !document.getElementById("kurs").hidden) Kurs.panel(false);
    T.Q = Q;
    if (!T.schnappschuss) T.schnappschuss = { modes: S.song.groups.map(g => g.mode), loop: S.loop, metro: S.metro, warten: S.wartenAn, speed: +el.speed.value };
    T.phrasen = phrasen(); T.reihe = reihenfolge(T.phrasen);
    if (!T.phrasen.length) { alertBanner("Keine Phrasen gefunden"); return; }
    // ohne Angabe: steht die Position nicht am Anfang, ab der Phrase dort üben („von der Stelle üben“, 2026-12-03)
    if (phrasenIndex === undefined && S.pos > 0.05) { const i = T.phrasen.findIndex(p => S.pos >= p.t0 - 0.02 && S.pos < p.t1 - 0.02); if (i >= 0) phrasenIndex = i; }
    if (phrasenIndex !== undefined) T.sprung = Math.max(0, T.reihe.indexOf(phrasenIndex));
    leiste.hidden = false; window.dispatchEvent(new Event("resize"));
    fortsetzen();
  }
  /* Eine gemessene Übung außerhalb der Phrasenarbeit (Übungskatalog, Vorübungen, Einstufungstest).
     spec = { titel, t0, t1, tempo (%), gruppen (geübte Hände), wdh, ziel (saubere in Folge),
              tol (Anteil eines Schlags), einmal (nur ein Durchgang, Test), grund, quelle, komp }
     → { rs: [Ergebnis…], sauber } oder null (abgebrochen / kein Gerät). Ins Lernermodell des
     Stücks wird nichts geschrieben, nur Beobachtungen ins Kompetenzprofil. */
  async function uebung(spec) {
    if (!S.song) return null;
    if (laeuft()) stopp();
    if (window.Lesen && Lesen.aktiv()) Lesen.stopp();
    const Q = await Geraete.bereit();
    if (!Q) { alertBanner("Für gemessene Übungen: USB-Klavier oder Mikrofon unter ⚙ einschalten"); Seiten.zeigen("einst"); return null; }
    if (Seiten.aktuell() !== "ueben") Seiten.zeigen("ueben");
    T.Q = Q;
    const gs = (spec.gruppen || S.song.groups.map((g, i) => i)).filter(i => i < S.song.groups.length);
    T.schnappschuss = { modes: S.song.groups.map((g, i) => gs.includes(i) ? "show" : "play"), zurueck: S.song.groups.map(g => g.mode),
                        loop: S.loop, metro: S.metro, warten: false, speed: +el.speed.value };
    const tok = {}; T.tok = tok; T.zustand = "läuft"; T.uebung = spec.titel; T.info = spec.info || "";
    leiste.hidden = false; window.dispatchEvent(new Event("resize"));
    const rs = []; let serie = 0;
    try {
      const n = spec.einmal ? 1 : clamp(spec.wdh || 3, 1, 20) * 2;
      for (let i = 0; i < n; i++) {
        await sage(spec.einmal ? spec.titel : `${spec.titel} – Durchgang ${i + 1}`, spec.grund || `Tempo ${Math.round(spec.tempo)} %, ${handText()}.`, tok, i ? undefined : "neu");
        const d = await durchgang(tok, spec.t0, spec.t1, spec.tempo, "spielen", { aufTon: spec.aufTon });
        const r = auswerten(d, spec.t0, spec.t1, 2, spec.tol);
        rs.push(r);
        if (window.Kompetenz) Kompetenz.beobachten(r, geuebt(), { quelle: spec.quelle || "uebung", tempo: spec.tempo });
        if (spec.einmal) { await sage(r.sauber ? "Sauber" : "Notiert", fehlerText(r), tok); break; }
        if (r.sauber) {
          serie++;
          if (serie >= (spec.ziel || 2)) { await sage("Geschafft!", `${serie}× sauber in Folge.`, tok, "ende"); break; }
          await sage("Sauber!", "Noch einmal zur Bestätigung.", tok, "lob");
        } else { serie = 0; await sage("Noch einmal", fehlerText(r), tok, "nochmal"); }
      }
      return { rs, sauber: serie };
    } catch (e) {
      if (e === ABBRUCH || e === HALT) return null;
      throw e;
    } finally { if (T.tok === tok) stopp(); }
  }
  function fortsetzen() { const tok = {}; T.tok = tok; T.zustand = "läuft"; anzeigen(); lauf(tok); }
  function springen(d) {
    if (!laeuft() || T.uebung) return;
    T.sprung = clamp(T.idx + d, 0, T.reihe.length - 1);
    const z = T.phrasen[T.reihe[T.sprung]]; if (z) S.pos = z.t0;
    if (window.speechSynthesis) speechSynthesis.cancel();
    pause(); fortsetzen();
  }
  function stopp() {
    if (!laeuft()) return;
    T.tok = null; T.zustand = "aus"; T.info = ""; T.uebung = null;
    if (window.speechSynthesis) speechSynthesis.cancel();
    pause();
    const s = T.schnappschuss; T.schnappschuss = null;
    if (s && S.song) {
      (s.zurueck || s.modes).forEach((m, i) => { if (S.song.groups[i]) S.song.groups[i].mode = m; });
      S.loop = s.loop; S.metro = s.metro; S.wartenAn = s.warten;
      el.loop.classList.toggle("on", S.loop); el.metro.classList.toggle("on", S.metro); el.wartenBtn.classList.toggle("on", S.wartenAn);
      buildHands(); setSpeed(s.speed);
    }
    leiste.hidden = true; anzeigen(); window.dispatchEvent(new Event("resize"));
  }

  el.tutorBtn.onclick = () => laeuft() ? stopp() : start();
  $("tEnde").onclick = stopp;
  $("tPause").onclick = () => T.zustand === "angehalten" ? fortsetzen() : (S.playing ? pause() : null);
  $("tZurueck").onclick = () => springen(-1);
  $("tVor").onclick = () => springen(1);
  window.addEventListener("keydown", e => {
    if (!laeuft()) return;
    if (e.target.tagName === "INPUT" && e.target.type !== "range" || e.target.tagName === "SELECT") return;
    const k = e.key;
    if (k === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); stopp(); }
    else if (k === "ArrowLeft" || k === "ArrowRight") { e.preventDefault(); e.stopImmediatePropagation(); springen(k === "ArrowRight" ? 1 : -1); }
    else if (k === " ") { e.preventDefault(); e.stopImmediatePropagation(); T.zustand === "angehalten" ? fortsetzen() : pause(); }
  }, true);
  window.addEventListener("stueck", () => { if (laeuft()) stopp(); });

  return { laeuft, start, stopp, uebung, phrasen, reihenfolge, LEHRER, lehrer, sprechen, _intern: { T, akkorde, auswerten, durchgang } };
})();
window.Tutor = Tutor;
