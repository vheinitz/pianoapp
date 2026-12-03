"use strict";
/* Seite ⚙ Einstellungen und die Eingabegeräte (USB-Klavier, Mikrofon).

   Auftrag (ChatGPT-Gespräch 2026-12-03, 8:30): „он сейчас всё встроил в один
   интерфейс, все кнопки и настройки … всё лишнее надо вынести, чтобы не
   загружать интерфейс“. Darum wandern selten gebrauchte Regler (Klang,
   Lautstärke, Notenfall-Zoom, Notenzeilen, Wiederholungen der Schleife) hierher;
   die Elemente werden verschoben, nicht neu gebaut – ihre Logik in notenfall.html
   bleibt unverändert.

   Geräte (früher im Lehrer-Panel): localStorage "notenfall.midi" / "notenfall.mikrofon"
   = gewünscht; USB-MIDI verbindet beim Laden still wieder (die Erlaubnis bleibt
   im Browser), das Mikrofon erst bei Bedarf (Geraete.bereit()). MIDI hat Vorrang.
*/
const Geraete = (() => {
  const will = k => { try { return localStorage.getItem(k) === "1"; } catch (e) { return false; } };
  const setze = (k, v) => { try { localStorage.setItem(k, v ? "1" : "0"); } catch (e) {} };
  const midiOk = () => !!(window.Midi && Midi.aktiv());
  const mikOk = () => !!(window.Hoeren && Hoeren.aktiv());
  /* Eingabe für Messungen: MIDI vor Mikrofon; null = keine */
  const eingabe = () => midiOk() ? Midi : mikOk() ? Hoeren : null;
  async function bereit() {
    if (will("notenfall.midi") && window.Midi && !midiOk()) { try { await Midi.bereit(); } catch (e) { alertBanner("USB-Klavier: " + e.message); } }
    if (!midiOk() && will("notenfall.mikrofon") && window.Hoeren && !mikOk()) { try { await Hoeren.bereit(); } catch (e) { alertBanner("Mikrofon: " + e.message); } }
    zeigen();
    return eingabe();
  }
  async function midiSchalten(an) {
    setze("notenfall.midi", an);
    if (an) { try { await Midi.bereit(); } catch (e) { alertBanner("USB-Klavier: " + e.message); setze("notenfall.midi", false); } }
    else if (window.Midi) Midi.schliessen();
    zeigen();
  }
  async function mikSchalten(an) {
    setze("notenfall.mikrofon", an);
    if (an) { try { await Hoeren.bereit(); } catch (e) { alertBanner("Mikrofon: " + e.message); setze("notenfall.mikrofon", false); } }
    else if (window.Hoeren) Hoeren.schliessen();
    zeigen();
  }
  let beob = [];
  function zeigen() {
    el.geraetInfo.textContent = midiOk() ? "🎹 " + Midi.geraete().join(", ") : mikOk() ? "🎤 Mikrofon" : "";
    el.geraetInfo.title = midiOk() || mikOk() ? "Eingabe für Warten, Schrittweise und Tutor" : "";
    beob.forEach(f => f());
  }
  if (window.Midi) {
    Midi.beiAenderung(zeigen);
    if (will("notenfall.midi")) Midi.bereit().then(zeigen, zeigen);
  }
  return { eingabe, bereit, midiSchalten, mikSchalten, midiOk, mikOk,
           midiGewuenscht: () => will("notenfall.midi"), mikGewuenscht: () => will("notenfall.mikrofon"),
           beiAenderung: f => beob.push(f), zeigen };
})();
window.Geraete = Geraete;

const Einstellungen = (() => {
  const box = el.seiteEinst;
  const LEHRER_ALT = "notenfall.lehrerAlt";
  box.innerHTML = `
    <h2>⚙ Einstellungen</h2>
    <div class="karte"><h3 style="margin-top:0">Eingabe</h3>
      <div class="zeile"><button id="eMidi" title="Digitalpiano per USB (Web MIDI): exakt, erkennt auch falsche Töne und das Loslassen">🎹 USB-Klavier</button><span id="eMidiInfo" class="klein"></span></div>
      <div class="zeile"><button id="eMik" title="Akustisches Klavier über das Mikrofon. Erkennt keine zusätzlichen falschen Töne (Obertöne).">🎤 Mikrofon</button><span id="eMikInfo" class="klein"></span>
        <div id="ePegel" style="width:160px;height:6px;background:#333;border-radius:3px;overflow:hidden"><div style="height:100%;width:0;background:#4fb8a0"></div></div></div>
      <div class="klein">Ist beides an, gilt das USB-Klavier. Ohne Gerät zählen Klicks auf die Bildschirmtastatur (Schrittweise, Warten, Kurs) – der Tutor braucht ein Gerät.</div>
    </div>
    <div class="karte"><h3 style="margin-top:0">Wiedergabe</h3>
      <div class="zeile" id="eKlang"></div>
      <div class="zeile" id="eNotenfall"></div>
      <div class="zeile" id="eSchleife"></div>
    </div>
    <div class="karte"><h3 style="margin-top:0">Üben mit Tutor und Kurs</h3>
      <div id="eTutor"></div>
      <div class="klein">Beherrschungsstufen je Phrase: 1 Kennenlernen · 2 Erarbeiten · 3 Sicher · 4 Gefestigt · 5 Beherrscht.
        Toleranz = erlaubte Abweichung des Einsatzes in Prozent eines Schlags; Mindesttempo = für einen sauberen Durchgang auf dieser Stufe.
        Startwerte, noch nicht an echten Durchgängen kalibriert.</div>
    </div>
    <div class="karte"><h3 style="margin-top:0">Lernende</h3>
      <div class="zeile"><select id="eWer"></select><input id="eName" placeholder="Name"><button id="eNeu">+ anlegen</button></div>
    </div>
    <div class="karte"><h3 style="margin-top:0">Daten</h3>
      <div class="zeile"><button id="eExport" title="Lernstand, Beiblätter (Phrasen, Fingersätze) und Einstellungen als JSON-Datei">Lernstand exportieren</button>
        <button id="eImport">Importieren…</button><input type="file" id="eDatei" accept=".json,application/json" hidden>
        <button id="eReset" title="Phrasenstand, Notenstatistik und Versuche dieses Stücks für diese/n Lernende/n löschen">Lernstand dieses Stücks zurücksetzen</button></div>
      <div class="klein">Alles bleibt im Browser (localStorage) – nichts geht ins Internet.</div>
    </div>
    <div class="karte"><h3 style="margin-top:0">Alter Lehrer</h3>
      <label class="zeile"><input type="checkbox" id="eLehrer"> Alten Lehrer (Lernpfad mit festem Wiederholungsschema) wieder zuschalten – wirkt nach Neuladen</label>
      <div class="klein">Am 2026-12-03 abgeschaltet („это ерунда полнейшая … надо его убрать“). Der Code ist erhalten (lehrer.js).</div>
    </div>`;
  const $ = id => box.querySelector("#" + id);

  // vorhandene Regler aus der Leiste verschieben (Beschriftungen mitnehmen, alte entfernen)
  const label = t => { const s = document.createElement("span"); s.className = "lbl"; s.textContent = t; return s; };
  for (const s of [...el.bar.querySelectorAll(".lbl")]) if (["Klang", "Lautst.", "Zoom", "Wdh.", "Pause", "s", "+Tempo", "%"].includes(s.textContent.trim())) s.remove();
  const alteGruppe = el.reps.parentElement;
  $("eKlang").append(label("Klang"), el.sound, label("Lautstärke"), el.vol);
  $("eNotenfall").append(label("Notenfall-Zoom"), el.zoom, label("Notenzeilen über dem Notenfall"), el.sheetBtn);
  $("eSchleife").append(label("Schleife: Durchgänge (0 = endlos)"), el.reps, label("Pause s"), el.gap, label("+Tempo je Durchgang %"), el.ramp);
  if (alteGruppe && !alteGruppe.children.length) alteGruppe.remove();

  // Geräte
  $("eMidi").onclick = () => Geraete.midiSchalten(!Geraete.midiGewuenscht());
  $("eMik").onclick = () => Geraete.mikSchalten(!Geraete.mikGewuenscht());
  function geraeteZeigen() {
    $("eMidi").classList.toggle("on", Geraete.midiGewuenscht());
    $("eMik").classList.toggle("on", Geraete.mikGewuenscht());
    const g = window.Midi ? Midi.geraete() : [];
    $("eMidiInfo").textContent = !Geraete.midiGewuenscht() ? "aus" : Geraete.midiOk() ? g.join(", ") : "kein Gerät – Klavier per USB anschließen und einschalten";
    $("eMikInfo").textContent = !Geraete.mikGewuenscht() ? "aus" : Geraete.midiOk() ? "USB-Klavier hat Vorrang" : Geraete.mikOk() ? "hört zu" : "verbindet beim Üben";
  }
  Geraete.beiAenderung(geraeteZeigen);
  setInterval(() => { if (box.hidden) return; const p = window.Hoeren && Hoeren.aktiv() ? Hoeren.pegel() : 0; $("ePegel").firstChild.style.width = Math.min(100, 100 * Math.sqrt(p)) + "%"; }, 120);

  // Tutor-Einstellungen
  function tutorZeigen() {
    const E = Lerner.einstellungen(), t = $("eTutor");
    const zahl = (k, txt, min, max, step) => `<label class="zeile"><span style="min-width:260px">${txt}</span><input type="number" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${E[k]}"></label>`;
    const haken = (k, txt) => `<label class="zeile"><input type="checkbox" data-k="${k}" ${E[k] ? "checked" : ""}> ${txt}</label>`;
    // Kurs (liedunabhängig): Mindestwerte für „bestanden“ und Rhythmus-Toleranz, seit 2026-12-03
    const kurs = `<div class="lbl" style="margin-top:10px">Kurs „Noten lesen“ – bestanden, wenn beide Mindestwerte erreicht sind</div>` +
      zahl("kursNoten", "Noten auf Anhieb mindestens (%)", 50, 100, 5) + zahl("kursRhythmus", "Rhythmus mindestens (%)", 0, 100, 5) +
      zahl("kursToleranz", "Rhythmus-Toleranz ± (% eines Schlags)", 5, 50, 5) + haken("kursAuto", "Nach Bestehen automatisch zur nächsten Lektion");
    let h = zahl("startTempo", "Starttempo neuer Phrasen (%)", 20, 100, 5) + zahl("pauseTage", "Kontrolldurchgang nach Pause ab (Tagen)", 1, 60, 1) +
            haken("metronom", "Metronom bei Versuchen (nicht mit Mikrofon)") + haken("einzaehlen", "Einzähler vor jedem Versuch") + haken("sprache", "Ansagen vorlesen");
    h += `<table style="margin-top:6px"><tr><th>Stufe</th>${[1, 2, 3, 4, 5].map(s => `<th>${s} ${Lerner.STUFEN[s]}</th>`).join("")}</tr>
          <tr><td>Toleranz ±%</td>${[1, 2, 3, 4, 5].map(s => `<td><input type="number" data-a="toleranz" data-i="${s}" min="1" max="60" value="${Math.round(100 * E.toleranz[s])}" style="width:56px"></td>`).join("")}</tr>
          <tr><td>Mindesttempo %</td>${[1, 2, 3, 4, 5].map(s => `<td><input type="number" data-a="tempoZiel" data-i="${s}" min="0" max="100" step="5" value="${E.tempoZiel[s]}" style="width:56px"></td>`).join("")}</tr></table>`;
    // Lehrerprofil (Persona), seit 2026-12-03 – siehe tutor.js LEHRER
    if (window.Tutor) {
      const L = Tutor.LEHRER;
      h = `<div class="zeile"><span style="min-width:120px">Lehrerprofil</span><span class="seg" id="eLehrerWahl">${Object.entries(L).map(([k, x]) =>
            `<button data-l="${k}" class="${(E.lehrer || "coach") === k ? "on" : ""}" title="${x.text}">${x.bild} ${x.name}</button>`).join("")}</span>
            <button id="eLehrerHoer" title="Beispielsatz anhören">▶ Beispiel</button></div>
          <div class="klein" id="eLehrerText" style="margin:-2px 0 6px">${(L[E.lehrer] || L.coach).text}. Alle Profile nutzen dieselbe Diagnose und dieselben Übungen – sie unterscheiden sich nur darin, wie oft und wie stark sie eingreifen. Sprechen setzt „Ansagen vorlesen“ voraus.</div>` + h;
    }
    t.innerHTML = h + kurs;
    t.querySelectorAll("#eLehrerWahl button").forEach(b => b.onclick = () => { Lerner.einstellungSetzen("lehrer", b.dataset.l); tutorZeigen(); });
    if ($("eLehrerHoer")) $("eLehrerHoer").onclick = () => {
      const x = Tutor.lehrer(), s = x.saetze;
      Tutor.sprechen(x.eingriff ? [s.lob && s.lob[0], s.nochmal && s.nochmal[0], x.namen ? "Cis – D – D – F – E" : ""].filter(Boolean).join(" … ") : "");
      if (!x.eingriff) alertBanner("Dieses Profil spricht nicht");
    };
    t.querySelectorAll("input[data-k]").forEach(i => i.onchange = () => Lerner.einstellungSetzen(i.dataset.k, i.type === "checkbox" ? i.checked : +i.value));
    t.querySelectorAll("input[data-a]").forEach(i => i.onchange = () => {
      const a = Lerner.einstellungen()[i.dataset.a].slice();
      a[+i.dataset.i] = i.dataset.a === "toleranz" ? clamp(+i.value, 1, 60) / 100 : clamp(+i.value, 0, 100);
      Lerner.einstellungSetzen(i.dataset.a, a);
    });
  }
  function lernendeZeigen() {
    const cur = Lerner.lernende();
    $("eWer").innerHTML = "";
    for (const l of Lerner.alleLernende()) $("eWer").append(new Option(l.name, l.id, false, l.id === cur.id));
  }
  $("eWer").onchange = () => Lerner.lernendeWaehlen($("eWer").value);
  $("eNeu").onclick = () => { const n = $("eName").value.trim(); if (!n) return; Lerner.lernendeAnlegen(n); $("eName").value = ""; lernendeZeigen(); };
  $("eName").onkeydown = e => e.stopPropagation();

  // Daten
  $("eExport").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([Lerner.exportieren()], { type: "application/json" }));
    a.download = "klavier-lernstand-" + new Date().toISOString().slice(0, 10) + ".json";
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $("eImport").onclick = () => $("eDatei").click();
  $("eDatei").onchange = async () => {
    const f = $("eDatei").files[0]; $("eDatei").value = "";
    if (!f) return;
    try { Lerner.importieren(await f.text()); alertBanner("Lernstand importiert"); zeigen(); } catch (e) { alertBanner("Import: " + e.message); }
  };
  let scharf = 0;      // zweistufig statt confirm(): Browser-Dialoge blockieren die Seite
  $("eReset").onclick = () => {
    if (!Lerner.stueck()) { alertBanner("Erst ein Stück laden"); return; }
    if (Date.now() - scharf > 3000) { scharf = Date.now(); $("eReset").textContent = "Wirklich? Noch einmal klicken"; setTimeout(() => $("eReset").textContent = "Lernstand dieses Stücks zurücksetzen", 3000); return; }
    Lerner.stueckZuruecksetzen(); scharf = 0; $("eReset").textContent = "Lernstand dieses Stücks zurücksetzen"; alertBanner("Zurückgesetzt");
  };

  // alter Lehrer
  const lehrerAlt = (() => { try { return localStorage.getItem(LEHRER_ALT) === "1"; } catch (e) { return false; } })();
  $("eLehrer").checked = lehrerAlt;
  $("eLehrer").onchange = () => { try { localStorage.setItem(LEHRER_ALT, $("eLehrer").checked ? "1" : "0"); } catch (e) {} alertBanner("Wirkt nach dem Neuladen der Seite"); };
  if (lehrerAlt) {
    el.lehrerBtn.hidden = false;
    const s = document.createElement("script"); s.src = "lehrer.js"; document.body.append(s);
  }

  function zeigen() { geraeteZeigen(); tutorZeigen(); lernendeZeigen(); }
  Seiten.beiZeigen("einst", zeigen);
  Lerner.beiAenderung(() => { if (!box.hidden) zeigen(); });
  zeigen(); Geraete.zeigen();
  return { zeigen };
})();
