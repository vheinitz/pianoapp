"use strict";
/* Spielkontrolle per Mikrofon – Abgleich mit der Partitur (score-informed).

   Auftrag (2026-12-01): „Interessiert nur die Browser-Lösung … Erster Weg ist
   Mikrofon, dann USB.“

   Freie Transkription mehrstimmiger Klaviermusik ist schwer; hier ist sie nicht
   nötig, denn wir wissen, welche Töne wann kommen sollen. Für jeden erwarteten
   Ton wird nur geprüft, ob zur erwarteten Zeit (± Toleranz) auf seiner Tonhöhe
   ein Anschlag zu hören ist:

     Spektrogramm (FFT 4096, Hop 512)
       → Tonhöhen-Salienz S[f][p]: gewichtete Summe der Amplituden der ersten 8
         Teiltöne von p (nur echte Spektralspitzen), linear – NICHT logarithmisch:
         Log-Verdichtung hebt die vielen kleinen Spitzen des Hammeranschlags auf
         fast jeder Tonhöhe an und machte Halbton-Fehler ununterscheidbar
         (gemessen am Klavierton des met_nem-Videos, 795 Töne: Trennschärfe AUC
         richtig vs. Halbton daneben 0,68 mit log, 0,997 linear)
       → Anschlagsfunktion O[f][p] = max(0, S[f][p] − S[f−D][p])
       → Latenz (Mikrofon + Ausgabe) automatisch: die Verschiebung, unter der die
         erwarteten Töne insgesamt am stärksten einsetzen
       → je Ton: Treffer, wenn die Spitze von O in seinem Zeitfenster
         > 0,35 × Bezug und > 1,2 × die Spitze beider Nachbarhalbtöne ist
         (falscher Ton daneben ≠ Treffer). Bezug = 99,9-%-Quantil von O über die
         ganze Aufnahme, d. h. die lauten Anschläge – so ist die Schwelle vom
         Mikrofonpegel unabhängig (geprüft mit Pegel ×1 und ×0,1: gleiches Ergebnis).
         Messung am selben Video (2026-12-01, 778 Töne): richtige Töne 95 %
         erkannt; fälschlich als Treffer: Halbton daneben 1 %, Ganzton daneben 2 %,
         ganz andere Stelle gespielt 8 %, Stille 0 %.
         Ein echtes Mikrofon im Raum wird schlechter sein als dieser Mitschnitt.

   Grenzen: Ein Ton eine Oktave (oder Duodezime) über einem gleichzeitig
   angeschlagenen Ton kann von dessen Obertönen „mitgefunden“ werden; zusätzliche
   falsche Töne werden nicht gemeldet, nur fehlende. Ein konstantes Zu-früh/
   Zu-spät steckt in der geschätzten Latenz und wird deshalb nicht bemängelt.

   Die Analyse (auswerten) ist reines JS ohne DOM und läuft auch in Node (Test).
*/
const Hoeren = (() => {
  const N = 4096, HOP = 512, HARM = 8, P0 = 21, P1 = 108, NP = P1 - P0 + 1;
  const D = 4;                 // Anschlag = Anstieg über D Hops (~43 ms bei 48 kHz)

  /* ------------------------------------------------------------ FFT */
  function fft(re, im) {       // in-place radix-2
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < h; k++) {
          const xr = re[i + k + h] * cr - im[i + k + h] * ci, xi = re[i + k + h] * ci + im[i + k + h] * cr;
          re[i + k + h] = re[i + k] - xr; im[i + k + h] = im[i + k] - xi;
          re[i + k] += xr; im[i + k] += xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }

  /* Teiltöne je Tonhöhe: [Sollfrequenz, Gewicht]; leichte Inharmonizität der Klaviersaite. */
  function teiltoene(sr) {
    const tab = [];
    for (let p = P0; p <= P1; p++) {
      const f0 = 440 * Math.pow(2, (p - 69) / 12), hs = [];
      for (let h = 1; h <= HARM; h++) {
        const f = h * f0 * (1 + 0.0004 * h * h);
        if (f > sr * 0.45) break;
        hs.push([f, 1 / Math.sqrt(h)]);
      }
      tab.push(hs);
    }
    return tab;
  }

  /* Salienz S (Float32Array frames × NP). Zeit von Frame f = (f·HOP + N/2) / sr.
     Nur echte Spektralspitzen zählen, mit per Parabel interpolierter Frequenz;
     ein Teilton gilt, wenn eine Spitze innerhalb ± eines Vierteltons liegt.
     (Einfach „Bins um die Sollfrequenz“ zu summieren lässt bei 11,7 Hz Binbreite
     den Nachbarhalbton mitzählen – falsche Töne würden als richtig gelten.) */
  function salienz(x, sr) {
    const frames = Math.max(0, Math.floor((x.length - N) / HOP) + 1);
    const S = new Float32Array(frames * NP), rahmen = analysator(sr);
    for (let f = 0; f < frames; f++) S.set(rahmen(x, f * HOP), f * NP);
    return { S, frames };
  }

  /* Ein Frame (N Samples ab Offset o) → Salienzvektor (NP Werte, wird wiederverwendet). */
  function analysator(sr) {
    const win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    const re = new Float64Array(N), im = new Float64Array(N), mag = new Float32Array(N / 2);
    const tab = teiltoene(sr), norm = 4 / N, hz = sr / N;     // Sinus der Amplitude A → mag ≈ A
    const pf = new Float32Array(N / 2), pa = new Float32Array(N / 2);   // Spitzen: Frequenz, Amplitude
    const qt = Math.pow(2, 1 / 24), out = new Float32Array(NP);
    return (x, o) => {
      for (let i = 0; i < N; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; }
      fft(re, im);
      for (let k = 0; k < N / 2; k++) mag[k] = Math.hypot(re[k], im[k]) * norm;
      let np = 0;
      for (let k = 2; k < N / 2 - 1; k++) {
        const m = mag[k];
        if (m > 1e-5 && m > mag[k - 1] && m >= mag[k + 1]) {
          const a = Math.log(mag[k - 1] + 1e-12), b = Math.log(m), c = Math.log(mag[k + 1] + 1e-12);
          const d = 0.5 * (a - c) / (a - 2 * b + c || 1e-12);
          pf[np] = (k + d) * hz; pa[np] = Math.exp(b - 0.25 * (a - c) * d); np++;
        }
      }
      for (let q = 0; q < NP; q++) {
        let s = 0;
        for (const [ft, w] of tab[q]) {
          const lo = ft / qt, hi = ft * qt;
          let l = 0, r = np;                   // erste Spitze ≥ lo
          while (l < r) { const mid = (l + r) >> 1; if (pf[mid] < lo) l = mid + 1; else r = mid; }
          let m = 0;
          for (let i = l; i < np && pf[i] <= hi; i++) if (pa[i] > m) m = pa[i];
          s += w * m;
        }
        out[q] = s;
      }
      return out;
    };
  }

  /* ------------------------------------------------------------ Live (während das Mikrofon offen ist)
     Gleiche Salienz und Anschlagsfunktion wie oben, Frame für Frame. Daraus:
     – Anzeige: welche Tonhöhen gerade klingen (Salienz relativ zum laufenden Maximum)
     – Anschläge: je Tonhöhe ein Ereignis an der Spitze von O (Hysterese: erst wieder
       scharf, wenn O unter die halbe Schwelle fällt). Die Nachbar-Entscheidung trifft
       der Aufrufer, weil nur er weiß, welche Töne gleichzeitig erwartet sind.
     Bezugswerte klingen mit 8 s Halbwertszeit ab, so passt sich die Schwelle dem Pegel an. */
  const L = { sr: 0, rahmen: null, buf: null, lin: null, w: 0, n: 0, seit: 0, hist: [], O: null, Ov: null,
              S: new Float32Array(NP), refS: 2e-3, refO: 5e-4, scharf: new Uint8Array(NP).fill(1),
              ev: [], id: 0, t: 0 };
  function liveBlock(d, t, sr) {
    if (L.sr !== sr) {
      Object.assign(L, { sr, rahmen: analysator(sr), buf: new Float32Array(N), lin: new Float32Array(N),
                         w: 0, n: 0, seit: 0, hist: [], O: new Float32Array(NP), Ov: new Float32Array(NP) });
      L.abkl = Math.pow(0.5, HOP / sr / 8);
    }
    for (let i = 0; i < d.length; i++) {
      L.buf[L.w] = d[i]; L.w = (L.w + 1) % N; L.n++;
      if (++L.seit >= HOP && L.n >= N) { L.seit = 0; liveFrame(t + (i + 1 - N / 2) / sr); }
    }
  }
  function liveFrame(t) {
    L.lin.set(L.buf.subarray(L.w)); L.lin.set(L.buf.subarray(0, L.w), N - L.w);
    const S = L.rahmen(L.lin, 0);
    const alt = L.hist.length > D - 1 ? L.hist.shift() : null;
    L.hist.push(Float32Array.from(S));
    [L.O, L.Ov] = [L.Ov, L.O];               // Ov = O des vorigen Frames
    let mS = 0, mO = 0;
    for (let q = 0; q < NP; q++) {
      const o = alt ? Math.max(0, S[q] - alt[q]) : 0;
      L.O[q] = o; if (o > mO) mO = o; if (S[q] > mS) mS = S[q];
    }
    L.S.set(S); L.t = t;
    L.refS = Math.max(2e-3, mS, L.refS * L.abkl);
    L.refO = Math.max(5e-4, mO, L.refO * L.abkl);
    const thr = 0.25 * L.refO;
    for (let q = 0; q < NP; q++) {
      const o = L.Ov[q];
      if (L.scharf[q] && o > thr && L.O[q] < o) {          // Spitze war im vorigen Frame
        const nb = Math.max(q > 0 ? L.Ov[q - 1] : 0, q < NP - 1 ? L.Ov[q + 1] : 0);
        L.ev.push({ id: ++L.id, t: t - HOP / L.sr, p: q + P0, o, nb, kraft: o / L.refO });
        L.scharf[q] = 0;
      } else if (!L.scharf[q] && L.O[q] < 0.5 * thr) L.scharf[q] = 1;
    }
    if (L.ev.length > 300) L.ev.splice(0, L.ev.length - 300);
  }
  /* Anzeige: [{p, st (0..1)}] – Tonhöhen, die lokal (±1 Halbton) am stärksten und deutlich hörbar sind.
     Ein Ton eine Oktave/Duodezime tiefer sammelt die geraden Teiltöne eines echten Tons ein
     („Geist“, im Test mit C3+E4+G4 sichtbar als C2, E3, G3) – er wird nur gezeigt, wenn er
     stärker ist als der Ton darüber. Ein echt gespielter Oktavbass kann so verschluckt werden. */
  function hoertGerade() {
    const out = [], S = L.S, ref = L.refS;
    for (let q = 0; q < NP; q++) {
      const v = S[q];
      if (v > 0.25 * ref && v >= (S[q - 1] || 0) && v >= (S[q + 1] || 0) &&
          v > (S[q + 12] || 0) && v > (S[q + 19] || 0)) out.push({ p: q + P0, st: Math.min(1, v / ref) });
    }
    return out;
  }
  const anschlaege = (abId = 0) => L.ev.filter(e => e.id > abId);

  function anschlag(S, frames) {
    const O = new Float32Array(frames * NP);
    for (let f = D; f < frames; f++)
      for (let q = 0; q < NP; q++) {
        const v = S[f * NP + q] - S[(f - D) * NP + q];
        O[f * NP + q] = v > 0 ? v : 0;
      }
    return O;
  }

  function quantil(arr, q) {
    const a = Float32Array.from(arr).sort();
    return a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : 0;
  }

  /* rec = { x: Float32Array (mono), sr, t0 } – t0 = Zeit des ersten Samples
     erwartet = [{ p: MIDI-Tonhöhe, t: Sollzeit (gleiche Uhr wie t0), takt? }]
     opt: tol (s, Fenster ± um die Sollzeit), lagMin/lagMax (s, Suchbereich der Latenz),
          latenz (s, bekannter Wert des Geräts → nur ± 30 ms darum suchen; mit
          wenigen Tönen, z. B. 2 in einem Takt, ist die freie Schätzung unsicher)
     → { notes:[{p,t,takt,hit,dt,kraft}], erkannt, erwartet, quote, timing, lag } */
  function auswerten(rec, erwartet, opt = {}) {
    const tol = opt.tol ?? 0.1;
    const lagMin = opt.latenz != null ? opt.latenz - 0.03 : opt.lagMin ?? -0.05;
    const lagMax = opt.latenz != null ? opt.latenz + 0.03 : opt.lagMax ?? 0.35;
    const { x, sr, t0 } = rec;
    const { S, frames } = salienz(x, sr);
    const O = anschlag(S, frames);
    const ft = f => t0 + (f * HOP + N / 2) / sr;          // Frame → Zeit
    const fOf = t => Math.round((t - t0) * sr / HOP - N / 2 / HOP);
    const notes = erwartet.filter(n => n.p >= P0 && n.p <= P1)
                          .map(n => ({ ...n, hit: false, dt: null, kraft: 0 }));
    if (!frames || !notes.length) return { notes, erkannt: 0, erwartet: notes.length, quote: 0, timing: null, lag: 0 };

    // Bezug: Stärke der lauten Anschläge in dieser Aufnahme (Untergrenze in
    // Amplituden-Einheiten, damit reine Stille nichts „erkennt“)
    const bezug = Math.max(5e-4, quantil(O.filter((v, i) => i % 3 === 0), 0.999));

    const spitze = (q, fa, fb) => {
      let m = 0, at = -1;
      for (let f = Math.max(0, fa); f <= Math.min(frames - 1, fb); f++) { const v = O[f * NP + q]; if (v > m) { m = v; at = f; } }
      return [m, at];
    };

    // Latenz: Verschiebung mit der größten Summe (gekappter) Anschlagsspitzen in engem Fenster
    const step = HOP / sr, w = Math.round(0.03 / step);
    let lag = 0, best = -1;
    for (let l = lagMin; l <= lagMax + 1e-9; l += step) {
      let sum = 0;
      for (const n of notes) { const f = fOf(n.t + l); sum += Math.min(spitze(n.p - P0, f - w, f + w)[0], bezug); }
      if (sum > best) { best = sum; lag = l; }
    }

    // Entscheidung je Ton
    const gleichzeitig = new Map();   // Tonhöhen, die im selben Fenster ohnehin erwartet sind
    for (const n of notes) gleichzeitig.set(n, new Set(notes.filter(m => Math.abs(m.t - n.t) < tol).map(m => m.p)));
    const fw = Math.round(tol / step);
    for (const n of notes) {
      const q = n.p - P0, fc = fOf(n.t + lag);
      const [m, at] = spitze(q, fc - fw, fc + fw);
      let nachbar = 0;
      for (const d of [-1, 1]) {
        if (gleichzeitig.get(n).has(n.p + d) || q + d < 0 || q + d >= NP) continue;
        nachbar = Math.max(nachbar, spitze(q + d, fc - fw, fc + fw)[0]);
      }
      n.kraft = m / bezug;
      n.hit = m > 0.35 * bezug && m > 1.2 * nachbar;
      if (n.hit) n.dt = ft(at) - (n.t + lag);
    }
    const hits = notes.filter(n => n.hit);
    const timing = hits.length ? quantil(hits.map(n => Math.abs(n.dt)), 0.5) : null;
    return { notes, erkannt: hits.length, erwartet: notes.length, quote: hits.length / notes.length, timing, lag };
  }

  /* ------------------------------------------------------------ Aufnahme (nur Browser) */
  const A = { stream: null, node: null, modul: false, chunks: [], t0: null, rec: false, pegel: 0 };

  /* Mikrofon öffnen (fragt einmal nach Erlaubnis). Nutzt das AudioContext des
     Players, damit Aufnahme- und Wiedergabezeiten dieselbe Uhr haben. */
  async function bereit() {
    ensureAudio(); await ctx.resume();
    if (A.node) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("Mikrofon im Browser nicht verfügbar");
    // Sprachfilter aus: Echounterdrückung/Rauschfilter/AGC verfälschen Musik
    A.stream = await navigator.mediaDevices.getUserMedia({ audio: {
      echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const code = `class Rec extends AudioWorkletProcessor {
      process(inp) { const c = inp[0] && inp[0][0]; if (c) this.port.postMessage({ t: currentTime, d: c.slice(0) }); return true; } }
      registerProcessor("nf-rec", Rec);`;
    const src = ctx.createMediaStreamSource(A.stream);
    const block = (d, t) => {
      let m = 0;
      for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > m) m = v; }
      A.pegel = Math.max(m, A.pegel * 0.97);
      if (!A.testEingang) liveBlock(d, t, ctx.sampleRate);
      if (A.rec) { if (A.t0 === null) A.t0 = t; A.chunks.push(d); }
    };
    try {
      // data:-URL, weil Chrome unter file:// ein Worklet aus einer blob:-URL ablehnt (AbortError)
      if (!A.modul) { await ctx.audioWorklet.addModule("data:application/javascript;base64," + btoa(code)); A.modul = true; }
      A.node = new AudioWorkletNode(ctx, "nf-rec", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      A.node.port.onmessage = e => block(e.data.d, e.data.t);
    } catch (e) {
      // Rückfall: veraltet, aber überall vorhanden; Zeitversatz von einem Puffer fängt die Latenzschätzung ab
      console.warn("AudioWorklet nicht nutzbar, ScriptProcessor:", e);
      const B = 2048;
      A.node = ctx.createScriptProcessor(B, 1, 1);
      A.node.onaudioprocess = e => block(e.inputBuffer.getChannelData(0).slice(0), e.playbackTime - B / ctx.sampleRate);
    }
    const stumm = ctx.createGain(); stumm.gain.value = 0;   // Worklet muss am Graph hängen, um zu laufen
    src.connect(A.node); A.node.connect(stumm); stumm.connect(ctx.destination);
    return true;
  }
  function start() { A.chunks = []; A.t0 = null; A.rec = true; }
  function stopp() {
    A.rec = false;
    const len = A.chunks.reduce((s, c) => s + c.length, 0), x = new Float32Array(len);
    let o = 0; for (const c of A.chunks) { x.set(c, o); o += c.length; }
    A.chunks = [];
    return { x, sr: ctx.sampleRate, t0: A.t0 ?? ctx.currentTime };
  }
  function schliessen() {
    if (A.stream) A.stream.getTracks().forEach(t => t.stop());
    if (A.node) A.node.disconnect();
    A.stream = A.node = null; A.rec = false;
  }

  return { auswerten, bereit, start, stopp, schliessen, aktiv: () => !!A.node, pegel: () => A.pegel,
           hoertGerade, anschlaege, letzteId: () => L.id, jetzt: () => L.t,
           // Test: Live-Analyse mit eigenen Samples füttern statt vom Mikrofon
           _live: liveBlock, _testEingang: an => { A.testEingang = an; } };
})();
if (typeof module !== "undefined") module.exports = Hoeren;
else window.Hoeren = Hoeren;
