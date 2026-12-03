"use strict";
/* MusicXML → Stückmodell des Players (Noten in Sekunden, Hände, Takte, Schläge).

   Auftrag (ChatGPT-Gespräch 2026-12-02, 9:02, vom Auftraggeber zur Umsetzung
   übergeben): „MIDI als Laden aus Datei – das weg, nur MusicXML bleibt“; MusicXML
   ist damit das einzige Eingabeformat. Der MIDI-Weg zur Tastatur (midi.js, Web
   MIDI) bleibt – das ist eine andere Sache als die MIDI-Datei.

   Unterstützt: score-partwise, mehrere Parts/Systeme (je Notensystem eine Hand-
   Gruppe; ein Klavierpart mit 2 Systemen → „Rechte Hand“ / „Linke Hand“),
   chord/backup/forward, Haltebögen (tie) zu einem Ton zusammengefasst, Tempo aus
   <sound tempo> (auch mitten im Takt), Taktartwechsel, Auftakt. Vorschlagsnoten
   werden übergangen. Wiederholungen werden NICHT ausgeschrieben (linear gespielt).

   Jede Note trägt neben Sekunden ihre Lage im Notentext: mi (Taktindex), rel
   (Viertel ab Taktanfang), staff (Notensystem, 0-basiert über alle Parts) und k
   (Index). Darüber findet die Notenanzeige den Notenkopf (Hervorhebung).

   Seit 2026-12-03 (Editor für Phrasen und Fingersatz, ChatGPT-Gespräch 8:30):
   n.finger = Fingersatz aus <technical><fingering> (1–5), n.xi = Index des
   <note>-Elements in Dokumentreihenfolge (zum Zurückschreiben des Fingersatzes),
   measures[i].q = Taktanfang in Vierteln, song.q2s() = Viertel → Sekunden,
   song.tempo = erstes Tempo (BPM), song.moll = <mode>minor</mode>.
*/
const MusicXML = (() => {
  const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const kind = (el, name) => { for (const c of el.children) if (c.tagName === name) return c; return null; };
  const kinder = (el, name) => [...el.children].filter(c => c.tagName === name);
  const zahl = (el, name, def) => { const c = el && kind(el, name); const v = c ? parseFloat(c.textContent) : NaN; return isFinite(v) ? v : def; };

  function lesen(text) {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("kein gültiges XML");
    const root = doc.documentElement;
    if (root.tagName === "score-timewise") throw new Error("score-timewise wird nicht unterstützt (bitte als partwise exportieren)");
    if (root.tagName !== "score-partwise") throw new Error("keine MusicXML-Partitur");
    const titelEl = root.querySelector("work > work-title") || root.querySelector("movement-title");
    const partNamen = {};
    for (const sp of root.querySelectorAll("part-list > score-part")) partNamen[sp.id] = (sp.querySelector("part-name") || {}).textContent || "";
    const parts = kinder(root, "part");
    if (!parts.length) throw new Error("keine Stimmen (part) in der Datei");

    const lenQ = [], takte = [], tempi = [], roh = [], gruppenInfo = [];
    let fifths = null, moll = false, staffBase = 0, xi = -1;
    parts.forEach((part, pi) => {
      let div = 1, staves = 1;
      const offen = new Map();                       // staff|pitch → Note mit offenem Haltebogen
      kinder(part, "measure").forEach((meas, mi) => {
        let pos = 0, maxPos = 0, akkordStart = 0;
        for (const c of meas.children) {
          if (c.tagName === "attributes") {
            div = zahl(c, "divisions", div);
            staves = Math.max(staves, zahl(c, "staves", 1));
            const t = kind(c, "time");
            if (t && pi === 0) takte[mi] = { num: zahl(t, "beats", 4), den: zahl(t, "beat-type", 4) };
            const k = kind(c, "key");
            if (k && fifths === null) { fifths = zahl(k, "fifths", 0); moll = ((kind(k, "mode") || {}).textContent || "").trim() === "minor"; }
          } else if (c.tagName === "direction" || c.tagName === "sound") {
            const s = c.tagName === "sound" ? c : c.querySelector("sound");
            const bpm = s ? parseFloat(s.getAttribute("tempo")) : NaN;
            if (bpm > 0) tempi.push({ mi, rel: pos / div, bpm });
          } else if (c.tagName === "backup") { pos -= zahl(c, "duration", 0);
          } else if (c.tagName === "forward") { pos += zahl(c, "duration", 0); maxPos = Math.max(maxPos, pos);
          } else if (c.tagName === "note") {
            xi++;
            if (kind(c, "grace")) continue;          // Vorschlag: keine eigene Dauer
            const dur = zahl(c, "duration", 0);
            const start = kind(c, "chord") ? akkordStart : pos;
            if (!kind(c, "chord")) { akkordStart = pos; pos += dur; }
            maxPos = Math.max(maxPos, start + dur);
            const p = kind(c, "pitch");
            if (!p || kind(c, "rest") || kind(c, "cue")) continue;
            const pitch = Math.round((zahl(p, "octave", 4) + 1) * 12 + STEP[(kind(p, "step") || {}).textContent] + zahl(p, "alter", 0));
            if (!isFinite(pitch)) continue;
            const staff = staffBase + zahl(c, "staff", 1) - 1;
            const ties = kinder(c, "tie").map(t => t.getAttribute("type"));
            const key = staff + "|" + pitch;
            const rel0 = start / div, rel1 = (start + dur) / div;
            if (ties.includes("stop") && offen.has(key)) {          // Fortsetzung: alten Ton verlängern
              const n = offen.get(key); n.endMi = mi; n.endRel = rel1;
              if (!ties.includes("start")) offen.delete(key);
              continue;
            }
            const fe = c.querySelector("notations > technical > fingering");
            const finger = fe ? parseInt(fe.textContent, 10) : NaN;
            const n = { pitch, staff, mi, rel: rel0, endMi: mi, endRel: rel1, xi };
            if (finger >= 1 && finger <= 5) n.finger = finger;
            roh.push(n);
            if (ties.includes("start")) offen.set(key, n);
          }
        }
        lenQ[mi] = Math.max(lenQ[mi] || 0, maxPos / div);
      });
      const name = partNamen[part.id] || "";
      for (let s = 0; s < staves; s++) gruppenInfo.push({ part: pi, s, staves, name });
      staffBase += staves;
    });

    // Taktanfänge in Vierteln (leerer Takt: Länge aus der Taktart)
    let ts = takte[0] || { num: 4, den: 4 };
    const startQ = [0];
    for (let i = 0; i < lenQ.length; i++) {
      if (takte[i]) ts = takte[i]; else takte[i] = ts;
      if (!(lenQ[i] > 0)) lenQ[i] = ts.num * 4 / ts.den;
      startQ.push(startQ[i] + lenQ[i]);
    }
    const absQ = (mi, rel) => startQ[Math.min(mi, startQ.length - 1)] + rel;

    // Tempokarte: Viertel → Sekunden
    const tk = tempi.map(t => ({ q: absQ(t.mi, t.rel), bpm: t.bpm })).sort((a, b) => a.q - b.q);
    if (!tk.length || tk[0].q > 1e-9) tk.unshift({ q: 0, bpm: tk.length ? tk[0].bpm : 120 });
    let sec = 0;
    tk.forEach((t, i) => { if (i) sec += (t.q - tk[i - 1].q) * 60 / tk[i - 1].bpm; t.sec = sec; });
    const q2s = q => {
      let lo = 0, hi = tk.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tk[m].q <= q + 1e-9) lo = m; else hi = m - 1; }
      return tk[lo].sec + (q - tk[lo].q) * 60 / tk[lo].bpm;
    };

    // Hände = Notensysteme; ein Part mit 2 Systemen = Klavier: oben rechts, unten links
    const klavier = parts.length === 1 && gruppenInfo.length === 2;
    const groups = gruppenInfo.map((g, i) => ({
      id: i, color: PALETTE[i % PALETTE.length], mode: "play",
      name: klavier ? (g.s === 0 ? "Rechte Hand" : "Linke Hand")
                    : (g.name || "Stimme " + (g.part + 1)) + (g.staves > 1 ? " " + (g.s + 1) : ""),
    }));
    const notes = roh.map(n => {
      const q = absQ(n.mi, n.rel), q1 = absQ(n.endMi, n.endRel);
      const r = { pitch: n.pitch, vel: 80, start: q2s(q), end: q2s(q1), g: n.staff, q, q1, mi: n.mi, rel: n.rel, staff: n.staff, xi: n.xi };
      if (n.finger) r.finger = n.finger;
      return r;
    }).filter(n => n.end > n.start).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    if (!notes.length) throw new Error("keine Noten in der Datei");
    notes.forEach((n, k) => { n.k = k; });

    const measures = [], beats = [];
    for (let i = 0; i < lenQ.length; i++) {
      const { num, den } = takte[i];
      measures.push({ start: q2s(startQ[i]), q: startQ[i], num, den });
      const beatQ = 4 / den, per = (den === 8 && num % 3 === 0 && num > 3) ? 3 : 1;   // 6/8 usw.: punktierte Viertel
      for (let b = 0; b * beatQ < lenQ[i] - 1e-9; b += per) beats.push({ t: q2s(startQ[i] + b * beatQ), down: b === 0 });
    }
    measures.push({ start: q2s(startQ[lenQ.length]), q: startQ[lenQ.length], num: 0, den: 0 });   // Wächter = Ende des letzten Takts
    groups.forEach((grp, i) => {
      const ps = notes.filter(n => n.g === i).map(n => n.pitch);
      grp.mean = ps.reduce((a, b) => a + b, 0) / Math.max(1, ps.length);
    });
    return { notes, groups, measures, beats, duration: Math.max(...notes.map(n => n.end)),
             flats: (fifths || 0) < 0, fifths: fifths || 0, moll, q2s, tempo: tk[0].bpm,
             lo: Math.min(...notes.map(n => n.pitch)), hi: Math.max(...notes.map(n => n.pitch)),
             titel: titelEl ? titelEl.textContent.trim() : "" };
  }

  /* .mxl = ZIP; die Partitur steht in META-INF/container.xml (rootfile). */
  async function entpacken(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error(".mxl ist keine ZIP-Datei");
    const n = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const dateien = {};
    for (let i = 0; i < n; i++) {
      const meth = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      dateien[name] = { meth, csize, lho };
      p += 46 + nl + el + cl;
    }
    const lies = async name => {
      const f = dateien[name]; if (!f) return null;
      const d = f.lho + 30 + dv.getUint16(f.lho + 26, true) + dv.getUint16(f.lho + 28, true);
      const roh = u8.subarray(d, d + f.csize);
      if (f.meth === 0) return new TextDecoder().decode(roh);
      if (f.meth !== 8) throw new Error(".mxl: Kompression " + f.meth + " nicht unterstützt");
      const s = new Blob([roh]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return await new Response(s).text();
    };
    const cont = await lies("META-INF/container.xml");
    let ziel = cont && (/full-path="([^"]+)"/.exec(cont) || [])[1];
    if (!ziel) ziel = Object.keys(dateien).find(k => !k.startsWith("META-INF") && /\.(xml|musicxml)$/i.test(k));
    const t = ziel && await lies(ziel);
    if (!t) throw new Error(".mxl enthält keine Partitur");
    return t;
  }

  return { lesen, entpacken };
})();
