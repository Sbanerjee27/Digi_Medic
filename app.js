/* Digi Medic — test build UI. Seed data only. See README for production swap points. */
(function () {
  const D = window.DigiMedicData;
  let state = D.loadState();
  let role = null; // "patient" | "doctor"
  let tab = "dashboard";
  let pendingUpload = null; // {fileName, extracted:[...]}
  const app = document.getElementById("app");
  const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const today = () => new Date().toISOString().slice(0, 10);
  function audit(who, action) {
    state.audit.unshift({ at: new Date().toISOString().slice(0, 16).replace("T", " "), who, action });
    D.saveState(state);
  }

  /* ---------- trendline rendering by point count ---------- */
  function chart(p) {
    const pts = p.points;
    if (!pts.length) return `<p class="muted">No data yet. Upload a report to add the first point.</p>`;
    const W = 320, H = 130, pad = 26;
    const vals = pts.map(x => x.value).concat([p.refLow, p.refHigh]);
    let min = Math.min(...vals), max = Math.max(...vals);
    const span = (max - min) || 1; min -= span * 0.15; max += span * 0.15;
    const X = i => pts.length === 1 ? W / 2 : pad + (W - 2 * pad) * i / (pts.length - 1);
    const Y = v => H - pad - (H - 2 * pad) * (v - min) / (max - min);
    const band = `<rect x="${pad}" y="${Y(p.refHigh)}" width="${W - 2 * pad}" height="${Math.max(0, Y(p.refLow) - Y(p.refHigh))}" fill="#e6f4ea" rx="6"/>`;
    const dots = pts.map((x, i) => `<circle cx="${X(i)}" cy="${Y(x.value)}" r="5" fill="#0e7c6b"/><text x="${X(i)}" y="${Y(x.value) - 10}" text-anchor="middle" font-size="12" font-weight="700" fill="#12312b">${x.value}</text><text x="${X(i)}" y="${H - 6}" text-anchor="middle" font-size="10" fill="#5b726c">${x.date.slice(2)}</text>`).join("");
    let line = "";
    if (pts.length === 2) line = `<line x1="${X(0)}" y1="${Y(pts[0].value)}" x2="${X(1)}" y2="${Y(pts[1].value)}" stroke="#0e7c6b" stroke-width="2" stroke-dasharray="5 5"/>`;
    if (pts.length >= 3) line = `<polyline points="${pts.map((x, i) => X(i) + "," + Y(x.value)).join(" ")}" fill="none" stroke="#0e7c6b" stroke-width="2.5"/>`;
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(p.name)} chart">${band}${line}${dots}</svg>`;
  }
  function trendCard(p) {
    const pts = p.points, last = pts[pts.length - 1];
    let caption = "";
    if (pts.length === 1) caption = `One reading (${last.date}) against the reference band ${p.refLow}–${p.refHigh} ${p.unit}. A trend needs more points.`;
    if (pts.length === 2) {
      const delta = +(last.value - pts[0].value).toFixed(1);
      caption = `Two readings — changed by ${delta > 0 ? "+" : ""}${delta} ${p.unit} since ${pts[0].date}. Not yet a trend.`;
    }
    if (pts.length >= 3) caption = `${pts.length} readings. Reference band ${p.refLow}–${p.refHigh} ${p.unit} shaded.`;
    return `<div class="card"><h3>${esc(p.name)}</h3>
      ${last ? `<div class="trend-value">${last.value} <span>${esc(p.unit)} · ${last.date}</span></div>` : ""}
      ${chart(p)}<p class="muted small">${caption}</p></div>`;
  }

  /* ---------- screens ---------- */
  function signIn() {
    app.innerHTML = `
    <div class="signin">
      <div class="card" style="text-align:center">
        <div style="font-size:44px">🩺</div>
        <h1 style="margin:6px 0">Digi Medic</h1>
        <p class="muted">Your medical records, visualised.<br>Patient-owned. Doctor access by consent.</p>
        <div class="banner">🧪 <strong>Test build — seed data only.</strong> Do not enter real medical data yet. Authentication below is a mock of the planned design.</div>
        <button class="btn secondary" style="width:100%;margin-bottom:8px" disabled>Continue with Google (planned OIDC)</button>
        <button class="btn secondary" style="width:100%;margin-bottom:8px" disabled>Continue with Apple (planned OIDC)</button>
        <button class="btn secondary" style="width:100%;margin-bottom:14px" disabled>Email / passkey (planned)</button>
        <p class="muted small">Invite-only: two provisioned accounts in this phase. Doctor account will require MFA.</p>
        <div class="row" style="justify-content:center">
          <button class="btn" id="enter-patient">Enter as Patient (test)</button>
          <button class="btn" id="enter-doctor">Enter as Doctor (test)</button>
        </div>
      </div>
    </div>`;
    document.getElementById("enter-patient").onclick = () => { role = "patient"; tab = "dashboard"; audit("Patient", "Signed in (test)"); render(); };
    document.getElementById("enter-doctor").onclick = () => { role = "doctor"; tab = "patients"; audit("Doctor (test)", "Signed in (test)"); render(); };
  }

  function shell(title, tabs, body) {
    app.innerHTML = `
    <header class="topbar"><div><h1>🩺 Digi Medic</h1><div class="sub">${esc(title)} · test build, seed data</div></div>
      <button class="btn secondary" id="signout">Sign out</button></header>
    <main class="wrap">
      <div class="banner">🧪 Test mode — fictional seed data. Not for real medical records yet.</div>
      <nav class="tabs">${tabs.map(t => `<button data-tab="${t.id}" class="${tab === t.id ? "active" : ""}">${t.label}</button>`).join("")}</nav>
      ${body}
    </main>`;
    document.getElementById("signout").onclick = () => { role = null; render(); };
    app.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
  }

  function patientDashboard() {
    const summary = D.agentSummary(state);
    return `
    <div class="card"><h2>Namaste, ${esc(state.patient.name)}</h2>
      <p class="muted">${esc(state.patient.condition)} · Doctor: ${esc(state.patient.doctor)}</p>
      <p>📅 <strong>Next test:</strong> ${esc(state.nextTest.name)} on <strong>${esc(state.nextTest.date)}</strong> at ${esc(state.nextTest.lab)}</p></div>
    <div class="grid">${state.parameters.map(trendCard).join("")}</div>
    <div class="card"><h2>🤖 Health summary agent <span class="pill info">mock</span></h2>
      <ul class="list">${summary.map(s => `<li>${esc(s)}</li>`).join("")}</ul>
      <p class="muted small">Grounded summary from your verified data; guidance references shown inline. This agent does not diagnose or change medication — your doctor decides treatment.</p></div>`;
  }

  function patientRecords() {
    return `<div class="card"><h2>Medical record history</h2>
      <ul class="list">${state.records.map(r => `<li><strong>${esc(r.date)}</strong> · <span class="pill info">${esc(r.type)}</span><br><strong>${esc(r.title)}</strong><br><span class="muted">${esc(r.detail)}</span></li>`).join("")}</ul></div>
    <div class="card"><h2>Prescriptions</h2>
      <ul class="list">${state.prescriptions.map(rx => `<li><strong>${esc(rx.date)}</strong> · ${esc(rx.doctor)}<br>${rx.items.map(esc).join("<br>")}<br><span class="muted">${esc(rx.note)}</span></li>`).join("")}</ul></div>`;
  }

  function patientReports() {
    let verify = "";
    if (pendingUpload) {
      verify = `<div class="card"><h2>Verify extracted values</h2>
        <p class="muted">From <strong>${esc(pendingUpload.fileName)}</strong> (mock extraction). Nothing enters your trends until you confirm.</p>
        ${pendingUpload.extracted.map((e, i) => `<label>${esc(e.label)} (${esc(e.unit)})</label>
          <input type="number" step="any" id="verify-${i}" value="${e.value}">`).join("")}
        <div class="row"><button class="btn" id="confirm-upload">Confirm &amp; add to trends</button>
        <button class="btn secondary" id="cancel-upload">Discard</button></div></div>`;
    }
    return `${verify}
    <div class="card"><h2>Upload test report / prescription</h2>
      <p class="muted">PDF or image. In production the file goes to encrypted object storage and extracted values to Postgres — here it stays in your browser.</p>
      <input type="file" id="upload" accept=".pdf,image/*">
      <p class="muted small">Try a file named with “lipid” or “bp” to see different mock extractions.</p></div>
    <div class="card"><h2>Test reports &amp; documents</h2>
      <ul class="list">${state.documents.map(d => `<li><strong>${esc(d.name)}</strong> <span class="pill ${d.verified ? "stable" : "attention"}">${d.verified ? "Verified" : "Pending"}</span><br><span class="muted">${esc(d.date)} · ${esc(d.kind)} · storage key: ${esc(d.storageKey)}</span></li>`).join("")}</ul></div>`;
  }

  function patientMeals() {
    return `<div class="card"><h2>Meal tracker</h2>
      <p class="muted">Log meals with the glucose peak after them — target: peaks below 200 mg/dL.</p>
      <label>Meal</label><input id="meal-name" placeholder="e.g. Lunch: dal, sabji, 1 roti">
      <label>Carb level</label><select id="meal-carbs"><option>Light</option><option>Moderate</option><option>Heavy</option></select>
      <label>Glucose peak after (mg/dL, optional)</label><input id="meal-glucose" type="number" placeholder="e.g. 172">
      <button class="btn" id="add-meal">Add meal</button></div>
    <div class="card"><h2>Recent meals</h2>
      <ul class="list">${state.meals.map(m => `<li><strong>${esc(m.date)}</strong> · ${esc(m.name)}<br><span class="muted">Carbs: ${esc(m.carbs)}${m.glucoseAfter ? ` · Peak ${m.glucoseAfter} mg/dL ${m.glucoseAfter > 200 ? "⚠️ above 200" : "✅ within target"}` : ""}${m.note ? " · " + esc(m.note) : ""}</span></li>`).join("")}</ul>
      <p class="muted small">Production: meals overlay the CGM glucose curve so cause and effect sit on one chart.</p></div>`;
  }

  function patientAccess() {
    const c = state.consent;
    return `<div class="card"><h2>Doctor access &amp; consent</h2>
      <p>Status: <span class="pill ${c.doctorAccess ? "stable" : "attention"}">${c.doctorAccess ? "Granted" : "Revoked"}</span></p>
      <p class="muted">Scope: ${esc(c.scope)} · Granted on ${esc(c.grantedOn)}</p>
      <p class="muted">You own your data. Revoking takes effect immediately — the doctor view is blocked on the next request.</p>
      ${c.doctorAccess
        ? `<button class="btn danger" id="revoke">Revoke doctor access</button>`
        : `<button class="btn" id="grant">Grant doctor access</button>`}</div>
    <div class="card"><h2>Audit log</h2>
      <ul class="list">${state.audit.map(a => `<li><strong>${esc(a.at)}</strong> · ${esc(a.who)} — ${esc(a.action)}</li>`).join("")}</ul></div>
    <div class="card"><h2>Test controls</h2>
      <button class="btn secondary" id="reset">Reset seed data</button></div>`;
  }

  function renderPatient() {
    const tabs = [
      { id: "dashboard", label: "Dashboard" }, { id: "records", label: "Records" },
      { id: "reports", label: "Reports & upload" }, { id: "meals", label: "Meals" },
      { id: "access", label: "Access & audit" }
    ];
    const body = { dashboard: patientDashboard, records: patientRecords, reports: patientReports, meals: patientMeals, access: patientAccess }[tab]();
    shell("Patient", tabs, body);

    const up = document.getElementById("upload");
    if (up) up.onchange = () => {
      if (!up.files.length) return;
      pendingUpload = { fileName: up.files[0].name, extracted: D.mockExtract(up.files[0].name) };
      render();
    };
    const confirm = document.getElementById("confirm-upload");
    if (confirm) confirm.onclick = () => {
      pendingUpload.extracted.forEach((e, i) => {
        const v = parseFloat(document.getElementById("verify-" + i).value);
        const p = state.parameters.find(x => x.id === e.parameterId);
        if (p && !isNaN(v)) p.points.push({ date: today(), value: v });
      });
      state.documents.unshift({ id: "doc" + Date.now(), date: today(), kind: "Test report", name: pendingUpload.fileName, storageKey: "test/" + pendingUpload.fileName, verified: true });
      state.records.unshift({ date: today(), type: "Lab report", title: "Uploaded report (verified)", detail: pendingUpload.extracted.map(e => e.label).join(", ") });
      audit("Patient", "Uploaded & verified report: " + pendingUpload.fileName);
      pendingUpload = null; D.saveState(state); tab = "dashboard"; render();
    };
    const cancel = document.getElementById("cancel-upload");
    if (cancel) cancel.onclick = () => { pendingUpload = null; render(); };
    const addMeal = document.getElementById("add-meal");
    if (addMeal) addMeal.onclick = () => {
      const name = document.getElementById("meal-name").value.trim();
      if (!name) return;
      const g = parseInt(document.getElementById("meal-glucose").value, 10);
      state.meals.unshift({ id: "m" + Date.now(), date: today(), name, carbs: document.getElementById("meal-carbs").value, glucoseAfter: isNaN(g) ? null : g, note: "" });
      audit("Patient", "Logged meal");
      D.saveState(state); render();
    };
    const revoke = document.getElementById("revoke");
    if (revoke) revoke.onclick = () => { state.consent.doctorAccess = false; audit("Patient", "Revoked doctor access"); D.saveState(state); render(); };
    const grant = document.getElementById("grant");
    if (grant) grant.onclick = () => { state.consent.doctorAccess = true; state.consent.grantedOn = today(); audit("Patient", "Granted doctor access"); D.saveState(state); render(); };
    const reset = document.getElementById("reset");
    if (reset) reset.onclick = () => { state = D.resetState(); pendingUpload = null; render(); };
  }

  function renderDoctor() {
    const tabs = [{ id: "patients", label: "Patients" }, { id: "record", label: "Patient record" }];
    let body = "";
    if (!state.consent.doctorAccess) {
      body = `<div class="card"><h2>🔒 No patient access</h2>
        <p class="muted">The patient has revoked consent. Under the Digi Medic model, doctor access exists only under an active, patient-granted consent — there is nothing to show here.</p>
        <p class="muted small">Test tip: sign in as Patient → Access &amp; audit → Grant doctor access, then return.</p></div>`;
    } else if (tab === "patients") {
      const t = D.triage(state);
      body = `<div class="card"><h2>Patient list</h2>
        <ul class="list"><li><strong>${esc(state.patient.name)}</strong>, ${state.patient.age} · ${esc(state.patient.condition)}
        <span class="pill ${t.status === "Stable" ? "stable" : "attention"}">${t.status}</span><br>
        <span class="muted">${t.reasons.map(esc).join(" · ")}</span><br>
        <button class="btn secondary" id="open-record" style="margin-top:8px">Open record</button></li></ul>
        <p class="muted small">Categorisation is rules-based with reasons shown — never a black-box label.</p></div>`;
    } else {
      const summary = D.agentSummary(state);
      body = `<div class="card"><h2>Historical summary — ${esc(state.patient.name)}</h2>
        <ul class="list">${summary.map(s => `<li>${esc(s)}</li>`).join("")}</ul>
        <p class="muted small">Auto-summary on record open (mock agent). Clinician judgement governs treatment.</p></div>
      <div class="grid">${state.parameters.map(trendCard).join("")}</div>
      <div class="card"><h2>Test results</h2>
        <ul class="list">${state.documents.filter(d => d.kind === "Test report").map(d => `<li><strong>${esc(d.name)}</strong><br><span class="muted">${esc(d.date)} · ${d.verified ? "Verified values" : "Pending verification"}</span></li>`).join("")}</ul></div>
      <div class="card"><h2>Prescriptions</h2>
        <ul class="list">${state.prescriptions.map(rx => `<li><strong>${esc(rx.date)}</strong> · ${esc(rx.doctor)}<br>${rx.items.map(esc).join("<br>")}<br><span class="muted">${esc(rx.note)}</span></li>`).join("")}</ul></div>`;
    }
    shell("Doctor (build-phase test account)", tabs, body);
    const open = document.getElementById("open-record");
    if (open) open.onclick = () => { tab = "record"; audit("Doctor (test)", "Opened patient record"); render(); };
  }

  function render() {
    if (!role) return signIn();
    if (role === "patient") return renderPatient();
    return renderDoctor();
  }
  render();
})();
