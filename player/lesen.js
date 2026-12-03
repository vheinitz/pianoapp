"use strict";
/* Schrittweise lesen: die aktuelle Note bzw. der aktuelle Akkord ist auf dem
   Notenblatt markiert; weiter geht es erst, wenn er richtig gespielt wurde.
   Kein Tempo, keine fallenden Noten. Für geladene Stücke (👣 Schrittweise) und
   für die Übungen des Kurses (kurs.js) – das ist die Übungsauswertung.

   Auftrag (ChatGPT-Gespräch 2026-12-02, 9:02): „eine Note erscheint, man muss die
   richtige Taste drücken“; „nur die aktuelle Note halbtransparent farbig
   markieren“; Akkorde mit zwei, drei Tönen. Bei falschem Ton sanfte Rückmeldung
   und neuer Versuch; nach wiederholten Fehlern erklingt die richtige Note.

   Eingabe: USB-MIDI (midi.js) > Mikrofon (hoeren.js); Klicks auf die Bildschirm-
   tastatur (Klick in notenfall.html) zählen immer. Falsche Töne zählen nur bei
   MIDI und Klick – das Mikrofon hört Obertöne, die wären sonst „falsch“.

   Tastenhilfe (opt.hilfe): 2 = Taste sofort zeigen, 1 = nach dem ersten Fehler
   oder 6 s, 0 = nie von selbst (nach 3 Fehlern erklingt die Note und die Taste
   erscheint). Zum Erkennen-Lernen soll die Taste nicht gleich verraten werden.
*/
const Lesen = (() => {
  const L = { an: false, schritte: [], k: 0, opt: null, res: null, quellen: [], ab: new Map(),
              treffer: new Map(), fehler: 0, seit: 0, gezeigt: false, zustand: "", rot: null, gruen: 0,
              liste: [], iv: 0, gestartet: 0 };

  /* Schritte = gemeinsame Anschlagszeitpunkte (±30 ms) der geübten Hände im Bereich. */
  function schritteAus(song, groups, von, bis) {
    const C = [];
    for (const n of song.notes) {
      if (!groups.includes(n.g) || n.start < von - 1e-6 || n.start >= bis - 1e-6) continue;
      const c = C[C.length - 1];
      if (c && n.start - c.t < 0.03) { if (!c.ps.includes(n.pitch)) c.ps.push(n.pitch); c.noten.push(n); }
      else C.push({ t: n.start, ps: [n.pitch], noten: [n], mi: n.mi });
    }
    return C;
  }

  function quellen() {
    const q = [];
    if (window.Midi && Midi.aktiv()) q.push(Midi);
    else if (window.Hoeren && Hoeren.aktiv()) q.push(Hoeren);
    q.push(Klick);
    return q;
  }

  function klang(ps, dur = 0.7) {
    ensureAudio(); ctx.resume();
    ps.forEach(p => playNote(p, 85, ctx.currentTime + 0.02, dur));
  }

  function schrittBeginnen() {
    const c = L.schritte[L.k];
    L.treffer = new Map(); L.fehler = 0; L.seit = ctx ? ctx.currentTime : 0; L.t0 = performance.now();
    L.gezeigt = L.opt.hilfe >= 2; L.zustand = "";
    // nächster Ton darf gleich nach dem letzten Treffer kommen (flüssiges Spiel, Rhythmusmessung)
    if (L.okT !== null && L.okT !== undefined) L.seit = L.okT + (L.quellen[0] === window.Hoeren ? 0.15 : 0.06);
    S.pos = c.t;                                         // Notenblatt folgt (Takt, System)
    if (L.opt.vorspielen) klang(c.ps);
  }

  function weiterSchalten(ok) {
    const c = L.schritte[L.k];
    L.liste.push({ ps: c.ps.slice(), noten: c.noten.map(n => ({ p: n.pitch, staff: n.staff })), fehler: L.fehler, zeit: (performance.now() - L.t0) / 1000,
                   t: ok ? L.okT : null, soll: c.t,
                   ersterVersuch: ok && L.fehler === 0 && !L.hilfeGespielt, uebersprungen: !ok });
    L.hilfeGespielt = false;
    L.k++;
    if (L.k >= L.schritte.length) { beenden(false); return; }
    schrittBeginnen();
  }

  function pruefen() {
    if (!L.an || L.k >= L.schritte.length) return;
    const c = L.schritte[L.k];
    if (L.zustand === "ok") {                            // kurz grün zeigen, dann weiter
      if (performance.now() > L.gruen) weiterSchalten(true);
      return;
    }
    for (const Q of L.quellen) {
      const mik = Q === window.Hoeren;
      for (const e of Q.anschlaege(L.ab.get(Q) || 0)) {
        L.ab.set(Q, e.id);
        if (e.t < L.seit - 0.05) continue;
        if (c.ps.includes(e.p)) {
          if (mik && !(e.o > 1.2 * e.nb || c.ps.includes(e.p - 1) || c.ps.includes(e.p + 1))) continue;
          L.treffer.set(e.p, e.t);
        } else if (!mik) {
          L.fehler++;
          L.verwechslungen.push({ soll: naechster(c.ps, e.p), ist: e.p });
          L.rot = { p: e.p, bis: performance.now() + 600 };
          L.zustand = "falsch"; L.zustandBis = performance.now() + 450;
          if (L.opt.zusammen && c.ps.length > 1) L.treffer.clear();
          if (L.opt.hilfe >= 1) L.gezeigt = true;
          if (L.fehler === 3) { klang(c.ps); L.gezeigt = true; L.hilfeGespielt = true; }
        }
      }
    }
    if (L.zustand === "falsch" && performance.now() > L.zustandBis) L.zustand = "";
    if (!L.gezeigt && L.opt.hilfe === 1 && performance.now() - L.t0 > 6000) L.gezeigt = true;
    // Akkord: alle Töne getroffen; „zusammen“ = innerhalb AKKORD_ZUSAMMEN (notenfall.html) angeschlagen
    if (L.opt.zusammen && c.ps.length > 1) {
      const neu = Math.max(...L.treffer.values(), -1);
      for (const [p, t] of L.treffer) if (neu - t > AKKORD_ZUSAMMEN) L.treffer.delete(p);
    }
    if (c.ps.every(p => L.treffer.has(p))) {
      L.zustand = "ok"; L.gruen = performance.now() + 220;
      L.okT = Math.min(...c.ps.map(p => L.treffer.get(p)));   // Einsatz = erster Ton des Griffs
      L.seit = (ctx ? ctx.currentTime : 0) + 0.15;        // Nachklang nicht dem nächsten Schritt zurechnen
    }
  }
  /* Rhythmus ohne festes Tempo (2026-12-03, Auftrag: „nicht nur die treffsicherheit, sondern
     auch den rythmus testen“): Abstände zwischen den Einsätzen werden mit den notierten Abständen
     verglichen; das eigene Tempo ist der Median des Verhältnisses gespielt/notiert. Ein Abstand
     zählt als richtig, wenn er um höchstens tol Schläge abweicht. Suchen und Zögern senken den
     Wert – gemessen wird flüssiges Lesen im Takt, kein Metronom nötig. */
  function rhythmus(liste, schlag, tol) {
    const paare = [];
    for (let i = 1; i < liste.length; i++) {
      const a = liste[i - 1], b = liste[i];
      if (a.t === null || b.t === null || a.uebersprungen || b.uebersprungen) continue;
      const soll = b.soll - a.soll; if (soll <= 1e-3) continue;
      paare.push({ ist: b.t - a.t, soll });
    }
    if (paare.length < 2) return { rhythmus: null, rhythmusPaare: paare.length, bpm: null };
    const v = paare.map(p => p.ist / p.soll).sort((x, y) => x - y), f = v[v.length >> 1];    // gespielte s je notierte s
    const ok = paare.filter(p => Math.abs(p.ist / f - p.soll) / schlag <= tol).length;
    return { rhythmus: ok / paare.length, rhythmusPaare: paare.length, bpm: Math.round(60 / (schlag * f)), toleranz: tol };
  }
  const naechster = (ps, p) => ps.reduce((a, b) => Math.abs(b - p) < Math.abs(a - p) ? b : a, ps[0]);

  function beenden(abbruch) {
    if (!L.an) return;
    L.an = false; clearInterval(L.iv);
    const z = L.liste.filter(s => !s.uebersprungen).map(s => s.zeit).sort((a, b) => a - b);
    const r = { schritte: L.schritte.length, gespielt: L.liste.length,
                ersterVersuch: L.liste.filter(s => s.ersterVersuch).length,
                fehler: L.liste.reduce((a, s) => a + s.fehler, 0) + (abbruch ? L.fehler : 0),
                uebersprungen: L.liste.filter(s => s.uebersprungen).length,
                zeitMedian: z.length ? z[z.length >> 1] : null,
                liste: L.liste, verwechslungen: L.verwechslungen, abgebrochen: abbruch,
                quelle: L.quellen[0] === window.Midi ? "midi" : L.quellen[0] === window.Hoeren ? "mikrofon" : "klick" };
    r.quote = r.schritte ? r.ersterVersuch / r.schritte : 0;
    Object.assign(r, rhythmus(L.liste, L.schlag, L.opt.toleranz ?? 0.25));
    el.lesenBtn.classList.remove("on");
    banner("");
    const res = L.res; L.res = null;
    if (res) res(r);
  }

  /* opt: groups, von, bis (s), hilfe 0–2, zusammen (Akkord gleichzeitig), vorspielen (hören und finden) */
  function start(song, opt) {
    if (L.an) beenden(true);
    if (window.Lehrer && Lehrer.laeuft()) { alertBanner("Erst den Lehrer beenden"); return Promise.resolve(null); }
    pause(); ensureAudio(); ctx.resume();
    L.opt = { hilfe: 2, zusammen: true, vorspielen: false, ...opt };
    L.schritte = schritteAus(song, L.opt.groups, L.opt.von ?? 0, L.opt.bis ?? Infinity);
    if (!L.schritte.length) { alertBanner("Keine Noten zum Lesen im gewählten Bereich"); return Promise.resolve(null); }
    L.quellen = quellen(); L.ab = new Map(L.quellen.map(Q => [Q, Q.letzteId()]));
    L.k = 0; L.liste = []; L.verwechslungen = []; L.hilfeGespielt = false; L.an = true; L.okT = null;
    L.schlag = 60 / (song.tempo || 60);
    el.lesenBtn.classList.add("on");
    schrittBeginnen();
    L.iv = setInterval(pruefen, 20);
    return new Promise(res => { L.res = res; });
  }

  /* 👣 Schrittweise für das geladene Stück: Hände auf „nur zeigen“ (sonst alle
     nicht ausgeblendeten), Schleife → nur deren Takte. Ergebnis kurz als Banner. */
  async function stueck() {
    if (!S.song) return;
    const gs = S.song.groups.map((g, i) => i);
    let groups = gs.filter(i => S.song.groups[i].mode === "show");
    if (!groups.length) groups = gs.filter(i => S.song.groups[i].mode !== "hide");
    // ohne Schleife ab dem Takt der aktuellen Position („von der Stelle üben“, 2026-12-03)
    const ms = S.song.measures, ab = ms[clamp(lowerBound(ms, S.pos + 1e-6, m => m.start) - 1, 0, ms.length - 2)].start;
    const [von, bis] = S.loop ? loopRange() : [S.pos > 0.05 ? ab : 0, Infinity];
    const tol = window.Lerner ? Lerner.einstellungen().kursToleranz / 100 : 0.25;
    const r = await start(S.song, { groups, von, bis, hilfe: S.hilfe ? 2 : 1, zusammen: true, toleranz: tol });   // 2026-12-02: Akkorde zusammen
    if (!r) return;
    banner(`${r.gespielt} / ${r.schritte} Schritte · ${Math.round(100 * r.quote)} % auf Anhieb richtig` +
           (r.uebersprungen ? ` · ${r.uebersprungen} übersprungen` : "") +
           (r.rhythmus !== null ? ` · Rhythmus ${Math.round(100 * r.rhythmus)} % (♩ ≈ ${r.bpm})` : "") +
           (r.zeitMedian !== null ? `\nim Mittel ${r.zeitMedian.toFixed(1)} s je Schritt` : ""));
    setTimeout(() => banner(""), 4000);
  }

  // Tastatur: Tastenhilfe (blau), falsche Taste (rot), gerade gedrückt (hell)
  nfOverlays.push((c, g) => {
    if (!L.an) return;
    const sch = L.schritte[L.k]; if (!sch) return;
    const fuell = (p, farbe) => {
      if (g.x[p] === undefined) return;
      const b = isBlack(p);
      c.fillStyle = farbe;
      c.fillRect(g.x[p] + 1, g.hitY + 2, (b ? g.bw : g.ww) - 2, (b ? g.kh * 0.62 : g.kh) - 3);
    };
    if (L.gezeigt || L.zustand === "ok") for (const p of sch.ps) fuell(p, L.zustand === "ok" ? "rgba(40,200,90,.75)" : "rgba(40,140,255,.6)");
    else for (const p of sch.ps) if (L.treffer.has(p)) fuell(p, "rgba(40,140,255,.35)");
    if (L.rot && performance.now() < L.rot.bis) fuell(L.rot.p, "rgba(240,60,60,.7)");
    // Fortschritt
    c.fillStyle = "#9a9a9a"; c.font = "12px system-ui"; c.textBaseline = "top"; c.textAlign = "right";
    c.fillText(`Schritt ${Math.min(L.k + 1, L.schritte.length)} / ${L.schritte.length}` + (L.fehler ? ` · ${L.fehler}× daneben` : ""), g.W - 8, 3);
    c.textAlign = "left";
  });

  return {
    start, stueck,
    stopp: () => beenden(true),
    ueberspringen: () => { if (L.an && L.k < L.schritte.length) { L.zustand = ""; weiterSchalten(false); } },
    /* ←/→ während Schrittweise: zum ersten Schritt des vorigen/nächsten Takts (2026-12-03) */
    taktSpringen: d => {
      if (!L.an || !L.schritte.length) return;
      const mi = L.schritte[Math.min(L.k, L.schritte.length - 1)].mi;
      let k = d > 0 ? L.schritte.findIndex(c => c.mi > mi) : -1;
      if (d < 0) { const vor = L.schritte.filter(c => c.mi < mi); if (vor.length) { const ziel = vor[vor.length - 1].mi; k = L.schritte.findIndex(c => c.mi === ziel); } else k = 0; }
      if (k < 0) return;
      L.k = k; schrittBeginnen();
    },
    aktiv: () => L.an,
    ziel: () => {
      const c = L.an && L.schritte[L.k];
      return c ? { noten: c.noten, mi: c.mi, zustand: L.zustand } : { noten: [], mi: null, zustand: "" };
    },
  };
})();
window.Lesen = Lesen;   // top-level const ist keine window-Eigenschaft; der Player fragt window.Lesen
