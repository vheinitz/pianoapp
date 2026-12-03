"use strict";
/* Seite Werk: Steckbrief, Lernplan, Editor für Phrasen und Fingersatz.

   Auftrag (ChatGPT-Gespräch 2026-12-03, 8:30): „сначала ты смотришь на
   содержание … какие сложные места“ (Steckbrief, Schwierigkeitskarte, Lernweg,
   „wo stehe ich“); „возможность вручную разбить на фразы … поправить“;
   „аппликатура … несколько вариантов … вручную“; ausdrücklich: eine neue
   Analyse überschreibt nie, was von Hand gesetzt wurde.

   Speicherort: Beiblatt je Stück (Lernermodell, localStorage "notenfall.werk"),
   nicht die Partitur selbst. Export: MusicXML mit der gewählten Fingersatz-
   Variante als <technical><fingering>, oder das Beiblatt als JSON.
   Die Werkanalyse durch eine KI läuft über die Seite KI (Prompt → JSON-Antwort);
   der Steckbrief hier wird lokal berechnet und ist zugleich deren Datengrundlage.
*/
const Werk = (() => {
  const box = el.seiteWerk;
  const css = document.createElement("style");
  css.textContent = `
    #seiteWerk .schwer { display:flex; gap:2px; flex-wrap:wrap; }
    #seiteWerk .schwer div { height:26px; border-radius:3px; font-size:11px; padding:2px 4px; box-sizing:border-box; cursor:pointer; color:#eee; }
    #seiteWerk .stand span { display:inline-block; width:12px; height:12px; border-radius:2px; margin-right:2px; vertical-align:middle; }
    #wEditor { position:relative; background:#f4f1e8; border-radius:6px; overflow:auto; max-height:70vh; }
    #wEditor .grenze { position:absolute; width:3px; background:#d9480f; border-radius:2px; pointer-events:none; }
    #wEditor .grenze.ab { background:#1971c2; width:2px; }
    #wEditor .grenze.auto { background:#d9480f; opacity:.35; }
    #wEditor .fz { position:absolute; font:bold 13px sans-serif; color:#1a4fa0; transform:translate(-50%,-50%); pointer-events:none; }
    #wEditor .fz.datei { color:#888; }
    #wEditor .sel { position:absolute; border:2px solid #d9480f; border-radius:50%; pointer-events:none; }
    #wPop { position:absolute; display:flex; gap:2px; background:#222; padding:3px; border-radius:6px; z-index:5; }
    #wPop button { min-width:26px; }`;
  document.head.append(css);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const STUFE_FARBE = ["#3a3a3a", "#3a3a3a", "#1757ac", "#2370cd", "#6aabf1", "#cce3fd"];   // ordinal blau (Stufe 1 = noch nichts)
  const WEGE = { reihe: "der Reihe nach", schwer: "schwerste zuerst", rueck: "rückwärts (letzte Phrase zuerst)", ki: "nach KI-Vorschlag" };
  let modus = "phrasen", osmd = null, kopf = new Map(), auswahl = null;

  function zeigen() {
    const w = window.Lerner && Lerner.werk();
    if (!S.song || S.song.lektion || !w) { box.innerHTML = `<h2>Werk</h2><p class="klein">Erst ein Stück (MusicXML) laden.</p>`; return; }
    const song = S.song, ph = Tutor.phrasen(), sb = Analyse.steckbrief(song, ph), d = Lerner.daten();
    const st = new Map(sb.schwierigkeit.map(s => [s.pid, s.stufe]));
    const hand = !!w.phrasen.hand;
    const auto = Analyse.phrasenVorschlag(song);
    let h = `<h2>${esc(Lerner.titel())}</h2>
      <div class="karte"><h3 style="margin-top:0">Steckbrief</h3><table>
        <tr><th>Tonart</th><td>${sb.tonart}</td><th>Takt</th><td>${sb.takte.join(", ")}</td><th>Tempo</th><td>${sb.tempo ? "♩ = " + sb.tempo : "–"}</td></tr>
        <tr><th>Länge</th><td>${sb.taktanzahl} Takte, ${Math.floor(sb.dauerS / 60)}:${String(sb.dauerS % 60).padStart(2, "0")} min</td><th>Phrasen</th><td>${sb.phrasen}${hand ? " (von Hand)" : " (Vorschlag)"}</td>
          <th>Hände</th><td>${sb.haende.map(x => `${esc(x.name)}: ${x.noten} Töne, ${x.tief}–${x.hoch}`).join("<br>")}</td></tr>
        <tr><th>Akkorde</th><td colspan="5">${sb.akkorde.slice(0, 12).map(a => `${Analyse.deAkkord(a.name)} <span class="klein">(${a.anzahl}×)</span>`).join(", ") || "–"}</td></tr>
        <tr><th>häufige Wechsel</th><td colspan="5">${sb.akkordwechsel.slice(0, 6).map(x => x.k.split(" → ").map(Analyse.deAkkord).join(" → ") + ` <span class="klein">${x.n}×</span>`).join(" · ") || "–"}</td></tr>
        <tr><th>Sprünge &gt; Oktave</th><td colspan="5">${sb.spruenge.length ? sb.spruenge.slice(0, 10).map(s => `T. ${s.takt} (${esc(song.groups[s.g].name)})`).join(", ") + (sb.spruenge.length > 10 ? " …" : "") : "keine"}</td></tr>
        <tr><th>schnelle Läufe</th><td colspan="5">${sb.laeufe.length ? sb.laeufe.slice(0, 10).map(l => `T. ${l.takt0}${l.takt1 > l.takt0 ? "–" + l.takt1 : ""} (${esc(song.groups[l.g].name)}, ${l.noten} Töne)`).join(", ") : "keine"}</td></tr>
        <tr><th>Rhythmus</th><td colspan="5">${sb.rhythmus.synkopen} Synkopen${sb.rhythmus.synTakte.length ? " (T. " + sb.rhythmus.synTakte.slice(0, 8).join(", ") + ")" : ""}, ${sb.rhythmus.triolen} Triolentöne, ${sb.rhythmus.punktiert} punktierte Noten; Hände rhythmisch unabhängig in ${sb.unabhaengig} Takten</td></tr>
      </table><div class="klein">Lokal berechnet. Eine ausführliche Einschätzung mit Übungen liefert die Seite KI.</div></div>`;
    // Lernplan
    const reihe = Tutor.reihenfolge(ph);
    const fertig = ph.filter(p => Lerner.phrase(p.pid).stufe >= 4).length;
    const naechste = reihe.map(i => ph[i]).find(p => Lerner.phrase(p.pid).pruefen || Lerner.phrase(p.pid).stufe < 4);
    h += `<div class="karte"><h3 style="margin-top:0">Lernplan</h3>
      <div class="zeile"><span class="lbl">Lernweg</span><select id="wWeg">${Object.entries(WEGE).map(([k, t]) => `<option value="${k}" ${d.plan.weg === k ? "selected" : ""} ${k === "ki" && !(d.plan.schwerpunkte || []).length ? "disabled" : ""}>${t}</option>`).join("")}</select>
        <span class="klein">„rückwärts“ = backward chaining: das Ende sitzt zuerst, jede neue Phrase führt in Bekanntes.</span></div>
      <div class="zeile stand"><b>Wo stehe ich:</b> ${fertig} von ${ph.length} Phrasen gefestigt${naechste ? ` – als Nächstes Phrase ${naechste.i + 1} (T. ${naechste.takt0}–${naechste.takt1})` : " – alles gefestigt"}.
        <button id="wUeben">🎓 Jetzt üben</button></div>
      <div class="lbl" style="margin-top:6px">Schwierigkeit (Höhe) und Stand (Farbe) je Phrase, in Lernweg-Reihenfolge – Klick übt diese Phrase</div>
      <div class="schwer">${reihe.map(i => { const p = ph[i], P = Lerner.phrase(p.pid), s = st.get(p.pid) || 1;
        return `<div data-i="${i}" style="width:${Math.max(34, 8 * (p.takt1 - p.takt0 + 1))}px;background:${STUFE_FARBE[P.stufe]};height:${12 + 6 * s}px;align-self:flex-end;color:${P.stufe >= 4 ? "#111" : "#eee"}"
          title="Phrase ${p.i + 1}, T. ${p.takt0}–${p.takt1}: Schwierigkeit ${s}/5, Stufe ${P.stufe} ${Lerner.STUFEN[P.stufe]}">${p.i + 1}</div>`; }).join("")}</div>
      <div class="klein stand" style="margin-top:4px">${[1, 2, 3, 4, 5].map(s => `<span style="background:${STUFE_FARBE[s]}"></span>${s} ${Lerner.STUFEN[s]}`).join(" &nbsp; ")}</div>
      ${(d.plan.uebungen || []).filter(u => u.angenommen).length ? `<div class="zeile">Angenommene Übungen aus dem KI-Vorschlag: ${(d.plan.uebungen || []).filter(u => u.angenommen).length} – auf der Seite KI ausführen.</div>` : ""}
    </div>`;
    // Editor
    const F = w.fingersatz, va = F.varianten.find(v => v.id === F.aktiv);
    h += `<div class="karte"><h3 style="margin-top:0">Editor</h3>
      <div class="zeile"><span class="seg" id="wModus"><button data-m="phrasen" class="${modus === "phrasen" ? "on" : ""}">Phrasen</button><button data-m="finger" class="${modus === "finger" ? "on" : ""}">Fingersatz</button></span>
        <span id="wHilfe" class="klein"></span></div>
      <div class="zeile" id="wLeistePhr" ${modus !== "phrasen" ? "hidden" : ""}>
        <button id="wAuto" title="Grenzen vom automatischen Vorschlag übernehmen – ersetzt die von Hand gesetzten">Vorschlag übernehmen</button>
        <span class="klein">${hand ? "Grenzen von Hand gesetzt – eine neue Analyse ändert sie nicht." : "Noch der automatische Vorschlag (LBDM). Ein Klick auf eine Note setzt die erste eigene Grenze."}
          ${auto.length > 1 ? `Sicherheit des Vorschlags im Mittel ${Math.round(100 * auto.slice(1).reduce((s, a) => s + a.sicher, 0) / (auto.length - 1))} %, unsicher (&lt; 30 %): ${auto.slice(1).filter(a => a.sicher < 0.3).length} Grenzen.` : ""}</span></div>
      <div class="zeile" id="wLeisteFz" ${modus !== "finger" ? "hidden" : ""}>
        <span class="lbl">Variante</span><select id="wVar"><option value="">– keine –</option>${F.varianten.map(v => `<option value="${v.id}" ${v.id === F.aktiv ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</select>
        <button id="wVarNeu">+ neu</button><button id="wVarKopie" ${va ? "" : "disabled"}>kopieren</button><button id="wVarDatei" title="Fingersatz, der in der MusicXML-Datei steht, als Variante">aus Datei</button>
        <button id="wVarName" ${va ? "" : "disabled"}>umbenennen</button><button id="wVarWeg" ${va ? "" : "disabled"}>löschen</button>
        <button id="wXml" ${va ? "" : "disabled"} title="MusicXML mit dieser Variante als <fingering> herunterladen">MusicXML exportieren</button></div>
      <div id="wEditor"><div id="wNoten"></div></div>
      <div class="zeile"><button id="wBeiExp" title="Phrasen, Übeabschnitte, Fingersätze dieses Stücks als JSON">Beiblatt exportieren</button>
        <button id="wBeiImp">Beiblatt importieren…</button><input type="file" id="wBeiDatei" accept=".json" hidden></div>
    </div>`;
    box.innerHTML = h;
    // Lernvoraussetzungen und Übungen zu schwierigen Stellen nach dem Lernplan (2026-12-03, kompetenz.js / uebungskatalog.js)
    try { const k = box.querySelectorAll(".karte"), v = Kompetenz.werkKarte(song), u = Katalog.werkKarte(song, sb); (k[1] || k[0]).after(v); v.after(u); } catch (e) { console.error(e); }
    const $ = id => box.querySelector("#" + id);
    $("wWeg").onchange = () => { d.plan.weg = $("wWeg").value; Lerner.speichern(); zeigen(); };
    $("wUeben").onclick = () => Tutor.start();
    box.querySelectorAll(".schwer div").forEach(c => c.onclick = () => Tutor.start(+c.dataset.i));
    $("wModus").querySelectorAll("button").forEach(b => b.onclick = () => { modus = b.dataset.m; auswahl = null; zeigen(); });
    $("wAuto").onclick = () => { w.phrasen.auto = auto.map(a => a.q); w.phrasen.hand = null; Lerner.speichern(); zeigen(); };
    $("wVar").onchange = () => { F.aktiv = $("wVar").value || null; Lerner.speichern(); zeigen(); };
    const neueVar = (name, finger) => { const v = { id: "v" + Date.now().toString(36), name, finger }; F.varianten.push(v); F.aktiv = v.id; Lerner.speichern(); zeigen(); };
    $("wVarNeu").onclick = () => neueVar("Variante " + (F.varianten.length + 1), {});
    $("wVarKopie").onclick = () => neueVar(va.name + " (Kopie)", { ...va.finger });
    $("wVarDatei").onclick = () => {
      const f = {}; for (const n of song.notes) if (n.finger) f[n.k] = n.finger;
      if (!Object.keys(f).length) { alertBanner("In der Datei steht kein Fingersatz"); return; }
      neueVar("aus Datei", f);
    };
    $("wVarName").onclick = () => {      // Inline-Eingabe statt prompt(): Browser-Dialoge blockieren die Seite
      const i = document.createElement("input"); i.value = va.name; $("wVar").replaceWith(i); i.focus(); i.select();
      i.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") i.blur(); if (e.key === "Escape") { i.value = va.name; i.blur(); } };
      i.onblur = () => { va.name = i.value.trim() || va.name; Lerner.speichern(); zeigen(); };
    };
    let scharf = 0;
    $("wVarWeg").onclick = () => {
      if (Date.now() - scharf > 3000) { scharf = Date.now(); $("wVarWeg").textContent = "wirklich löschen?"; return; }
      F.varianten = F.varianten.filter(v => v !== va); F.aktiv = F.varianten[0] ? F.varianten[0].id : null; Lerner.speichern(); zeigen();
    };
    $("wXml").onclick = () => laden(Analyse.fingersatzSchreiben(S.stueckText, song, va.finger), (Lerner.titel() || "stueck") + " – " + va.name + ".musicxml", "application/vnd.recordare.musicxml+xml");
    $("wBeiExp").onclick = () => laden(JSON.stringify({ format: "pianoapp.beiblatt/1", stueck: Lerner.stueck(), titel: Lerner.titel(), werk: w }, null, 1), (Lerner.titel() || "stueck") + ".beiblatt.json", "application/json");
    $("wBeiImp").onclick = () => $("wBeiDatei").click();
    $("wBeiDatei").onchange = async () => {
      const f = $("wBeiDatei").files[0]; $("wBeiDatei").value = ""; if (!f) return;
      try {
        const o = JSON.parse(await f.text());
        if (o.format !== "pianoapp.beiblatt/1" || !o.werk) throw new Error("kein Beiblatt dieser App");
        if (o.stueck !== Lerner.stueck()) alertBanner("Achtung: Beiblatt gehört zu einem anderen Notentext – übernommen, bitte prüfen");
        Object.assign(w, o.werk); Lerner.speichern(); zeigen();
      } catch (e) { alertBanner("Import: " + e.message); }
    };
    editorZeichnen();
  }
  function laden(text, name, typ) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: typ })); a.download = name.replace(/[\\/:*?"<>|]/g, "_");
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ------------------------------------------------------------ Editor */
  async function editorZeichnen() {
    const host = box.querySelector("#wNoten"), ed = box.querySelector("#wEditor");
    if (!host || !window.opensheetmusicdisplay || !S.stueckText) return;
    box.querySelector("#wHilfe").textContent = modus === "phrasen"
      ? "Klick auf eine Note: Phrasengrenze davor setzen/entfernen · Umschalt+Klick: Übeabschnitt (Teilstück innerhalb der Phrase)"
      : "Klick auf eine Note, dann Finger 1–5 (Taste oder Knopf), 0/Entf löscht · ←/→ nächste Note";
    osmd = new opensheetmusicdisplay.OpenSheetMusicDisplay(host, { autoResize: false, backend: "svg", drawTitle: false, drawSubtitle: false, drawComposer: false,
      drawLyricist: false, drawCredits: false, drawPartNames: false, drawMeasureNumbers: true, drawFingerings: false });
    try { await osmd.load(S.stueckText); osmd.zoom = 0.9; osmd.render(); } catch (e) { host.textContent = "Notenbild nicht darstellbar: " + e.message; return; }
    kopf = kopfKarte(osmd);
    ueberlagern();
    host.onclick = e => {
      const r = host.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      let best = null, bd = 14 * 14;
      for (const [k, p] of kopf) { const dd = (p.x - x) ** 2 + (p.y - y) ** 2; if (dd < bd) { bd = dd; best = k; } }
      if (best === null) return;
      const n = S.song.notes[best];
      if (modus === "phrasen") grenzeUmschalten(n, e.shiftKey);
      else { auswahl = best; ueberlagern(); }
    };
    ed.tabIndex = 0;
    ed.onkeydown = e => {
      if (modus !== "finger" || auswahl === null) return;
      e.stopPropagation();
      if (/^[0-5]$/.test(e.key) || e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); fingerSetzen(e.key === "Delete" || e.key === "Backspace" ? 0 : +e.key); }
      else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); naechste(e.key === "ArrowRight" ? 1 : -1); }
      else if (e.key === "Escape") { auswahl = null; ueberlagern(); }
    };
  }
  /* Notenköpfe → Note k (wie sheetGeometry im Player) */
  function kopfKarte(o) {
    const u = 10 * o.zoom, idx = new Map(), out = new Map();
    for (const n of S.song.notes) { const key = n.mi + "|" + n.staff + "|" + Math.round(n.rel * 96) + "|" + n.pitch; if (!idx.has(key)) idx.set(key, []); idx.get(key).push(n.k); }
    o.GraphicSheet.MeasureList.forEach((staffs, mi) => staffs.forEach((gm, st) => {
      if (gm) for (const se of gm.staffEntries) {
        const rel = Math.round(se.relInMeasureTimestamp.RealValue * 4 * 96);
        for (const gve of se.graphicalVoiceEntries || []) for (const gn of gve.notes || []) {
          const sn = gn.sourceNote; if (!sn || !sn.Pitch || (sn.isRest && sn.isRest())) continue;
          const ks = idx.get(mi + "|" + st + "|" + rel + "|" + (sn.halfTone + 12));
          const k = ks && (ks.find(k => !out.has(k)) ?? ks[0]);
          const p = gn.PositionAndShape.AbsolutePosition;
          if (k !== undefined) out.set(k, { x: p.x * u, y: p.y * u, top: gm.ParentStaffLine ? gm.PositionAndShape.AbsolutePosition.y * u : p.y * u });
        }
      }
    }));
    return out;
  }
  function ueberlagern() {
    const ed = box.querySelector("#wEditor"); if (!ed) return;
    ed.querySelectorAll(".grenze,.fz,.sel,#wPop").forEach(e => e.remove());
    const w = Lerner.werk(), song = S.song, host = box.querySelector("#wNoten");
    const off = { x: host.offsetLeft, y: host.offsetTop };
    const ersteNote = q => { let b = null; for (const n of song.notes) if (Math.abs(n.q - q) < 1 / 96 && kopf.has(n.k) && (!b || kopf.get(n.k).x < kopf.get(b.k).x)) b = n; return b; };
    const strich = (q, cls) => {
      const n = ersteNote(q); if (!n) return;
      const ks = song.notes.filter(m => Math.abs(m.q - q) < 1 / 96 && kopf.has(m.k)).map(m => kopf.get(m.k).y);
      const p = kopf.get(n.k), u = 10 * osmd.zoom;
      const e = document.createElement("div"); e.className = "grenze " + cls;
      Object.assign(e.style, { left: off.x + p.x - 1.2 * u + "px", top: off.y + Math.min(...ks) - 4 * u + "px", height: Math.max(...ks) - Math.min(...ks) + 8 * u + "px" });
      ed.append(e);
    };
    if (modus === "phrasen") {
      const hand = w.phrasen.hand, grenzen = hand || w.phrasen.auto || [];
      grenzen.forEach((q, i) => { if (i > 0 || q > song.notes[0].q + 1e-6) strich(q, hand ? "" : "auto"); });
      for (const qs of Object.values(w.phrasen.abschnitte || {})) qs.forEach(q => strich(q, "ab"));
    } else {
      const F = w.fingersatz, va = F.varianten.find(v => v.id === F.aktiv);
      for (const n of song.notes) {
        const f = va ? va.finger[n.k] : n.finger;
        if (!f || !kopf.has(n.k)) continue;
        const p = kopf.get(n.k), u = 10 * osmd.zoom;
        const e = document.createElement("div"); e.className = "fz" + (va ? "" : " datei"); e.textContent = f;
        Object.assign(e.style, { left: off.x + p.x + "px", top: off.y + p.y + (n.staff % 2 === 0 ? -1.6 * u : 1.6 * u) + "px" });
        ed.append(e);
      }
      if (auswahl !== null && kopf.has(auswahl)) {
        const p = kopf.get(auswahl), u = 10 * osmd.zoom, d = 2.2 * u;
        const s = document.createElement("div"); s.className = "sel";
        Object.assign(s.style, { left: off.x + p.x - d / 2 + "px", top: off.y + p.y - d / 2 + "px", width: d + "px", height: d + "px" });
        ed.append(s);
        const pop = document.createElement("div"); pop.id = "wPop";
        pop.innerHTML = [1, 2, 3, 4, 5].map(f => `<button data-f="${f}">${f}</button>`).join("") + `<button data-f="0" title="löschen">✕</button>`;
        Object.assign(pop.style, { left: off.x + p.x + 14 + "px", top: off.y + p.y + 14 + "px" });
        pop.querySelectorAll("button").forEach(b => b.onclick = e => { e.stopPropagation(); fingerSetzen(+b.dataset.f); });
        ed.append(pop);
        ed.focus({ preventScroll: true });
      }
    }
  }
  function grenzeUmschalten(n, abschnitt) {
    const w = Lerner.werk(), song = S.song, q = Math.round(n.q * 48) / 48;
    if (!w.phrasen.hand) w.phrasen.hand = (w.phrasen.auto || [song.notes[0].q]).slice();   // ab jetzt von Hand: Vorschlag als Ausgangspunkt
    if (abschnitt) {
      const ph = Analyse.phrasen(song, w.phrasen.hand).find(p => q >= p.q0 - 1e-6 && q < p.q1 - 1e-6);
      if (!ph || Math.abs(q - ph.q0) < 1e-6) return;
      const a = w.phrasen.abschnitte[ph.pid] || (w.phrasen.abschnitte[ph.pid] = []);
      const i = a.findIndex(x => Math.abs(x - q) < 1e-6);
      if (i >= 0) a.splice(i, 1); else a.push(q), a.sort((x, y) => x - y);
    } else {
      const g = w.phrasen.hand, i = g.findIndex(x => Math.abs(x - q) < 1e-6);
      if (i >= 0) { if (g.length > 1 && Math.abs(q - song.notes[0].q) > 1e-6) g.splice(i, 1); }   // Grenze entfernen = Phrasen verbinden
      else { g.push(q); g.sort((x, y) => x - y); }                                                 // neue Grenze = Phrase teilen
    }
    Lerner.speichern(); ueberlagern();
  }
  function fingerSetzen(f) {
    const F = Lerner.werk().fingersatz;
    let va = F.varianten.find(v => v.id === F.aktiv);
    if (!va) {
      va = { id: "v" + Date.now().toString(36), name: "Variante " + (F.varianten.length + 1), finger: {} }; F.varianten.push(va); F.aktiv = va.id;
      const sel = box.querySelector("#wVar"); if (sel) { sel.append(new Option(va.name, va.id)); sel.value = va.id; }
    }
    if (f) va.finger[auswahl] = f; else delete va.finger[auswahl];
    Lerner.speichern();
    if (f) naechste(1); else ueberlagern();
  }
  function naechste(d) {      // nächste Note derselben Hand in Lesereihenfolge
    const ns = S.song.notes, a = ns[auswahl];
    const gleich = ns.filter(n => n.g === a.g && kopf.has(n.k)).sort((x, y) => x.q - y.q || y.pitch - x.pitch);
    const i = gleich.indexOf(a);
    const n = gleich[clamp(i + d, 0, gleich.length - 1)];
    if (n) auswahl = n.k;
    ueberlagern();
  }

  Seiten.beiZeigen("werk", zeigen);
  return { zeigen, _intern: { kopf: () => kopf } };
})();
window.Werk = Werk;
