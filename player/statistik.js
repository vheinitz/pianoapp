"use strict";
/* Seite Statistik: was beim Üben gemessen wurde, je Stück und Lernende(r).

   Auftrag (ChatGPT-Gespräch 2026-12-03, 8:30): „статистика … какие ошибки,
   где, как часто“; Kennzeichnung, was gemessen, was abgeleitet und was mit
   MIDI/Mikrofon gar nicht messbar ist (Analyse.MESSART) – damit niemand eine
   Zahl für wahrer hält, als sie ist.

   Darstellung (dataviz-Regeln): Fehler nach Klasse = Balken einer Reihe (keine
   Legende), Fehlerkarte je Takt = eine Farbe, hell = viele Fehler (sequenziell,
   blau, auf dunkler Fläche), leere Zelle = nicht gespielt; jede Marke hat einen
   Tooltip, alle Werte stehen zusätzlich in Tabellen.
*/
const Statistik = (() => {
  const box = el.seiteStatistik;
  const css = document.createElement("style");
  css.textContent = `
    #seiteStatistik .kacheln { display:flex; gap:10px; flex-wrap:wrap; }
    #seiteStatistik .kachel { background:var(--panel); border:1px solid #333; border-radius:8px; padding:8px 14px; min-width:120px; }
    #seiteStatistik .kachel b { display:block; font-size:24px; font-weight:600; }
    #seiteStatistik .balken { display:grid; grid-template-columns: 150px 1fr 60px; gap:4px 10px; align-items:center; font-size:13px; }
    #seiteStatistik .balken .b { height:14px; background:#338ced; border-radius:0 4px 4px 0; min-width:2px; }
    #seiteStatistik .karte-takte { display:flex; flex-wrap:wrap; gap:2px; }
    #seiteStatistik .karte-takte div { width:34px; height:30px; border-radius:3px; font-size:10px; display:flex; align-items:flex-end; justify-content:flex-start;
                                       padding:2px 3px; box-sizing:border-box; cursor:pointer; color:#ddd; }
    #seiteStatistik .skala { display:flex; align-items:center; gap:6px; font-size:11px; color:var(--muted); margin-top:6px; }
    #seiteStatistik .skala span.g { width:120px; height:8px; border-radius:2px; }
    #seiteStatistik .messart { display:grid; grid-template-columns: repeat(3, 1fr); gap:10px; font-size:12px; }
    #seiteStatistik .messart ul { margin:4px 0 0 16px; padding:0; }
    #seiteStatistik svg.spark { vertical-align:middle; }`;
  document.head.append(css);

  // sequenziell blau, dunkel → hell (Referenzpalette, Schritte 700 … 100)
  const RAMPE = ["#0e3d7e", "#1757ac", "#2370cd", "#338ced", "#6aabf1", "#9dc8f7", "#cce3fd"];
  const farbe = x => RAMPE[Math.min(RAMPE.length - 1, Math.floor(x * RAMPE.length))];
  const leer = "#2a2a2a";
  const pct = x => x === null || x === undefined ? "–" : Math.round(100 * x) + " %";
  const datum = s => s ? new Date(s).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + " " + new Date(s).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : "–";

  function spark(werte) {
    if (werte.length < 2) return "";
    const w = 90, h = 20, n = werte.length;
    const pts = werte.map((v, i) => `${(i / (n - 1) * (w - 4) + 2).toFixed(1)},${(h - 2 - v * (h - 4)).toFixed(1)}`).join(" ");
    return `<svg class="spark" width="${w}" height="${h}"><polyline points="${pts}" fill="none" stroke="#338ced" stroke-width="2" stroke-linejoin="round"/></svg>`;
  }

  function zeigen() {
    const d = window.Lerner && Lerner.daten();
    if (!S.song || S.song.lektion || !d) { box.innerHTML = `<h2>Statistik</h2><p class="klein">Erst ein Stück (MusicXML) laden und mit 🎓 üben.</p>`; return; }
    const song = S.song, ph = Tutor.phrasen();
    const vs = d.versuche, gemessen = vs.filter(v => v.ergebnis && v.ergebnis.zaehler && v.modus !== "finden");
    const sitzungen = new Set(vs.map(v => v.sitzung)).size;
    const sek = vs.reduce((s, v) => { const p = ph.find(p => p.pid === v.phrase); return s + (p ? (p.t1 - p.t0) * 100 / Math.max(20, v.tempo) : 0); }, 0);
    const gefestigt = ph.filter(p => Lerner.phrase(p.pid).stufe >= 4).length;
    // Summe je Klasse
    const sum = Object.fromEntries(Object.keys(Analyse.KLASSEN).map(k => [k, 0]));
    let erwartet = 0;
    for (const v of gemessen) { erwartet += v.ergebnis.erwartet || 0; for (const [k, n] of Object.entries(v.ergebnis.zaehler)) if (k in sum) sum[k] += n; }
    const maxK = Math.max(1, ...Object.values(sum));
    // je Takt: Fehlerquote aus der Notenstatistik
    const proTakt = new Map();
    for (const n of song.notes) {
      const s = d.noten[n.k]; if (!s) continue;
      const t = proTakt.get(n.mi) || { n: 0, f: 0, arten: {} };
      t.n += s.n; t.f += s.n - s.ok;
      for (const [k, c] of Object.entries(s.f)) t.arten[k] = (t.arten[k] || 0) + c;
      proTakt.set(n.mi, t);
    }
    // wiederkehrende Fehlerstellen: Noten mit Fehlern in ≥ 2 Sitzungen und noch nicht behoben
    const wieder = song.notes.map(n => ({ n, s: d.noten[n.k] })).filter(x => x.s && x.s.fs.length >= 2 && x.s.zuletzt.slice(-3).includes(0))
      .sort((a, b) => b.s.fs.length - a.s.fs.length || a.n.start - b.n.start).slice(0, 12);

    let h = `<h2>Statistik – ${esc(Lerner.titel())} · ${esc(Lerner.lernende().name)}</h2>
      <div class="kacheln">
        <div class="kachel"><span class="lbl">Versuche</span><b>${vs.length}</b><span class="klein">${sitzungen} Sitzung${sitzungen === 1 ? "" : "en"}</span></div>
        <div class="kachel"><span class="lbl">Spielzeit (geschätzt)</span><b>${Math.round(sek / 60)} min</b></div>
        <div class="kachel"><span class="lbl">Phrasen gefestigt</span><b>${gefestigt} / ${ph.length}</b></div>
        <div class="kachel"><span class="lbl">Töne richtig (gemessen)</span><b>${erwartet ? pct(1 - (sum.sub + sum.aus) / erwartet) : "–"}</b></div>
      </div>`;
    h += `<h3>Fehler nach Klasse</h3><div class="karte"><div class="balken">` +
      Object.entries(Analyse.KLASSEN).map(([k, K]) => `<span title="${K.lang}">${K.name} <span class="klein">(${K.gruppe})</span></span>
        <div><div class="b" style="width:${(100 * sum[k] / maxK).toFixed(1)}%" title="${K.name}: ${sum[k]}${erwartet ? " – " + (100 * sum[k] / erwartet).toFixed(1) + " % der erwarteten Töne" : ""}"></div></div>
        <span>${sum[k]}</span>`).join("") +
      `</div><div class="klein" style="margin-top:6px">Gezählt über ${gemessen.length} gemessene Durchgänge (ohne „Töne finden“). Einfügung und Substitution erkennt nur das USB-Klavier.</div></div>`;
    h += `<h3>Fehlerkarte je Takt</h3><div class="karte"><div class="karte-takte">` +
      song.measures.slice(0, -1).map((m, mi) => {
        const t = proTakt.get(mi);
        if (!t || !t.n) return `<div style="background:${leer}" data-mi="${mi}" title="Takt ${mi + 1}: noch nicht gespielt">${mi + 1}</div>`;
        const q = t.f / t.n, arten = Object.entries(t.arten).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${Analyse.KLASSEN[k].name} ${c}`).join(", ");
        return `<div style="background:${farbe(q)};color:${q > 0.55 ? "#111" : "#eee"}" data-mi="${mi}" title="Takt ${mi + 1}: ${pct(q)} der gespielten Töne mit Fehler (${t.f} von ${t.n})${arten ? " – " + arten : ""}. Klick: im Notenblatt zeigen">${mi + 1}</div>`;
      }).join("") +
      `</div><div class="skala">0 %<span class="g" style="background:linear-gradient(90deg,${RAMPE.join(",")})"></span>100 % Fehler · <span class="g" style="width:14px;background:${leer}"></span> nicht gespielt</div></div>`;
    h += `<h3>Phrasen</h3><div class="karte"><table><tr><th>Phrase</th><th>Takte</th><th>Stufe</th><th>Tempo</th><th>Versuche</th><th>sauber</th><th>Töne richtig (Verlauf)</th><th>zuletzt</th></tr>` +
      ph.map(p => {
        const P = Lerner.phrase(p.pid), pv = gemessen.filter(v => v.phrase === p.pid);
        const tq = pv.map(v => v.ergebnis.tonQuote ?? 0);
        return `<tr><td>${p.i + 1}</td><td>${p.takt0}–${p.takt1}</td><td>${P.stufe} ${Lerner.STUFEN[P.stufe]}${P.pruefen ? " (Kontrolle fällig)" : ""}</td><td>${Math.round(P.tempo)} %</td>
          <td>${pv.length}</td><td>${pv.length ? pct(pv.filter(v => v.ergebnis.sauber).length / pv.length) : "–"}</td><td>${spark(tq.slice(-30))} ${tq.length ? pct(tq[tq.length - 1]) : ""}</td><td>${datum(P.zuletzt)}</td></tr>`;
      }).join("") + `</table></div>`;
    h += `<h3>Wiederkehrende Fehler</h3><div class="karte">` + (wieder.length ? `<table><tr><th>Takt</th><th>Ton</th><th>Hand</th><th>Fehler</th><th>in Sitzungen</th><th>letzte Versuche</th></tr>` +
      wieder.map(({ n, s }) => `<tr><td>${n.mi + 1}</td><td>${Analyse.notenName(n.pitch)}</td><td>${esc(song.groups[n.g].name)}</td>
        <td>${Object.entries(s.f).map(([k, c]) => Analyse.KLASSEN[k].name + " " + c).join(", ")}</td><td>${s.fs.length}</td><td>${s.zuletzt.map(x => x ? "✓" : "✗").join("")}</td></tr>`).join("") + `</table>`
      : `<span class="klein">Keine – ein Fehler zählt als wiederkehrend, wenn er in mindestens zwei Sitzungen an derselben Note auftritt und zuletzt noch vorkam.</span>`) + `</div>`;
    h += `<h3>Letzte Durchgänge</h3><div class="karte"><table><tr><th>Zeit</th><th>Phrase</th><th>Takte</th><th>Rolle</th><th>Hilfe</th><th>Tempo</th><th>Ergebnis</th></tr>` +
      vs.slice(-15).reverse().map(v => {
        const p = ph.find(p => p.pid === v.phrase), e = v.ergebnis || {};
        const erg = v.modus === "finden" ? (e.sauber ? "alle Töne gefunden" : `${e.daneben} daneben`) :
          (e.sauber ? "sauber" : Object.entries(e.zaehler || {}).filter(([, n]) => n).map(([k, n]) => n + "× " + Analyse.KLASSEN[k].name).join(", ")) +
          (e.timingMs !== null && e.timingMs !== undefined ? ` · Timing ±${e.timingMs} ms` : "");
        return `<tr><td>${datum(v.zeit)}</td><td>${p ? p.i + 1 : "?"}</td><td>${v.takte ? v.takte.join("–") : ""}</td><td>${v.rolle || ""}</td><td>${v.hilfe || ""}</td><td>${v.tempo} %</td><td>${erg}</td></tr>`;
      }).join("") + `</table></div>`;
    const M = Analyse.MESSART;
    h += `<h3>Was die Zahlen bedeuten</h3><div class="karte messart">
      <div><b>gemessen</b><ul>${M.gemessen.map(x => `<li>${x}</li>`).join("")}</ul></div>
      <div><b>abgeleitet</b><ul>${M.abgeleitet.map(x => `<li>${x}</li>`).join("")}</ul></div>
      <div><b>nicht messbar</b><ul>${M.nicht.map(x => `<li>${x}</li>`).join("")}</ul></div></div>`;
    box.innerHTML = h;
    box.querySelectorAll(".karte-takte div").forEach(c => c.onclick = () => { Seiten.zeigen("ueben"); seek(song.measures[+c.dataset.mi].start); });
  }
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  Seiten.beiZeigen("statistik", zeigen);
  return { zeigen };
})();
window.Statistik = Statistik;
