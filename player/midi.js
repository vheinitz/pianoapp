"use strict";
/* Spielkontrolle per USB-MIDI (Web MIDI API) – ohne Server, ohne Treiber.

   Auftrag (2026-12-01): „Erster Weg ist Mikrofon. Dann USB.“ – „ich habe Roland
   F701“ (USB-COMPUTER-Buchse, USB-MIDI-Klasse: meldet sich ohne Treiber an).

   Gleiche Schnittstelle wie hoeren.js für Wartemodus und Anzeige
   (anschlaege, hoertGerade, letzteId, jetzt, aktiv), dazu eine exakte Auswertung
   fürs Spielen im Tempo: MIDI liefert Tonhöhe und Zeitpunkt jedes Anschlags,
   also gibt es – anders als beim Mikrofon – keine Obertöne, keine Latenzschätzung,
   und zusätzliche falsche Töne sind erkennbar.

   Zeit: MIDIMessageEvent.timeStamp liegt auf der performance.now()-Uhr; sie wird
   beim Empfang auf die AudioContext-Uhr umgerechnet, auf der die Sollzeiten liegen.
   Browser: Chrome/Edge/Opera, Firefox ≥ 108 (fragt um Erlaubnis); Safari nicht.
*/
const Midi = (() => {
  const M = { zugriff: null, geraete: [], ev: [], id: 0, gedrueckt: new Map(), rec: null };

  const aufCtx = ts => ctx.currentTime + (ts - performance.now()) / 1000;

  function anschlag(p, vel, t) {
    const e = { id: ++M.id, t, p, vel, o: 1, nb: 0, kraft: vel / 127 };   // o/nb: Form wie hoeren.js
    M.ev.push(e); if (M.ev.length > 300) M.ev.shift();
    M.gedrueckt.set(p, vel);
    if (M.rec) M.rec.push(e);
  }
  function nachricht(e) {
    const [st, d1, d2] = e.data, typ = st & 0xf0;
    if (typ === 0x90 && d2 > 0) anschlag(d1, d2, aufCtx(e.timeStamp || performance.now()));
    else if (typ === 0x80 || typ === 0x90) {
      M.gedrueckt.delete(d1);
      // Loslassen merken (Dauer, Artikulation – analyse.js); seit 2026-12-03
      for (let i = M.ev.length - 1; i >= 0; i--) if (M.ev[i].p === d1) { if (M.ev[i].ende === undefined) M.ev[i].ende = aufCtx(e.timeStamp || performance.now()); break; }
    }
  }

  async function bereit() {
    ensureAudio();      // nur für die Uhr; resume() käme ohne Klick nie zurück (Autoplay-Regel)
    if (M.zugriff) return true;
    if (!navigator.requestMIDIAccess) throw new Error("Web MIDI fehlt in diesem Browser (Chrome, Edge oder Firefox nehmen)");
    M.zugriff = await navigator.requestMIDIAccess({ sysex: false });
    const verbinden = () => {
      M.geraete = [];
      for (const i of M.zugriff.inputs.values()) if (i.state === "connected") { i.onmidimessage = nachricht; M.geraete.push(i.name); }
      if (M.beiAenderung) M.beiAenderung();
    };
    M.zugriff.onstatechange = verbinden;
    verbinden();
    return true;
  }
  function schliessen() {
    if (M.zugriff && M.zugriff.inputs) { for (const i of M.zugriff.inputs.values()) i.onmidimessage = null; M.zugriff.onstatechange = null; }
    M.zugriff = null; M.geraete = []; M.gedrueckt.clear();
  }

  /* Abgleich mit der Partitur. erwartet = [{p, t, takt?}] (AudioContext-Zeit), events aus start()/stopp().
     Je Ton der nächstgelegene noch freie Anschlag gleicher Tonhöhe innerhalb ± tol.
     Übrige Anschläge im Übungszeitraum = falsche/zusätzliche Töne.
     → { notes:[…, hit, dt], erkannt, erwartet, quote, timing (Median |dt|), versatz (Median dt, + = zu spät), falsch } */
  function auswerten(events, erwartet, opt = {}) {
    const tol = opt.tol ?? 0.15;
    const notes = erwartet.map(n => ({ ...n, hit: false, dt: null })).sort((a, b) => a.t - b.t);
    const frei = events.map(e => ({ ...e, belegt: false }));
    // zuerst die engsten Paare vergeben, damit ein früher Anschlag nicht dem falschen Ton zufällt
    const paare = [];
    notes.forEach((n, i) => frei.forEach((e, j) => { const dt = e.t - n.t; if (e.p === n.p && Math.abs(dt) <= tol) paare.push([Math.abs(dt), i, j, dt]); }));
    paare.sort((a, b) => a[0] - b[0]);
    for (const [, i, j, dt] of paare) if (!notes[i].hit && !frei[j].belegt) { notes[i].hit = true; notes[i].dt = dt; frei[j].belegt = true; }
    const hits = notes.filter(n => n.hit), med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
    const t0 = notes.length ? notes[0].t - tol : 0, t1 = notes.length ? notes[notes.length - 1].t + tol : 0;
    const falsch = frei.filter(e => !e.belegt && e.t >= t0 && e.t <= t1);
    return { notes, erkannt: hits.length, erwartet: notes.length, quote: notes.length ? hits.length / notes.length : 0,
             timing: med(hits.map(n => Math.abs(n.dt))), versatz: med(hits.map(n => n.dt)),
             falsch: falsch.length, falschListe: falsch.map(e => e.p) };
  }

  return {
    bereit, schliessen, auswerten,
    aktiv: () => !!M.zugriff && M.geraete.length > 0,
    geraete: () => M.geraete.slice(),
    beiAenderung: f => { M.beiAenderung = f; },
    start: () => { M.rec = []; },
    stopp: () => { const r = M.rec || []; M.rec = null; return r; },
    anschlaege: (abId = 0) => M.ev.filter(e => e.id > abId),
    letzteId: () => M.id,
    jetzt: () => ctx.currentTime,
    hoertGerade: () => [...M.gedrueckt].map(([p, v]) => ({ p, st: 0.4 + 0.6 * v / 127 })),
    _test: (p, vel = 80, t = ctx.currentTime) => { if (vel > 0) anschlag(p, vel, t); else { M.gedrueckt.delete(p); for (let i = M.ev.length - 1; i >= 0; i--) if (M.ev[i].p === p) { if (M.ev[i].ende === undefined) M.ev[i].ende = t; break; } } },
    _testGeraet: name => { M.zugriff = M.zugriff || {}; M.geraete = [name]; },
  };
})();
window.Midi = Midi;
