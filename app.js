/* Digi Medic — test build UI. Seed data only. See README for production swap points. */
(function () {
  const D = window.DigiMedicData;
  const Auth = window.DigiMedicAuth;
  const Agent = window.DigiMedicAgent;
  const Profile = window.DigiMedicProfile;
  const MealAgent = window.DigiMedicMealAgent;
  const FoodVision = window.DigiMedicFoodVision;
  const ModelLog = window.DigiMedicModelLog;
  const Extract = window.DigiMedicExtract;
  const ExtractQa = window.DigiMedicExtractQa;
  const Config = window.DigiMedicConfig || { GOOGLE_CLIENT_ID: "" };
  let state = null; // currently displayed patient workspace (own, or selected patient for doctor)
  let stateOwner = null; // email whose workspace `state` is — saves go only there
  let selectedPatient = null; // doctor: email of patient being viewed
  let session = Auth.loadSession(); // Google session or null
  let identity = session ? { email: session.email } : null; // who is signed in (Google or test)
  let profile = identity ? Profile.getProfile(identity.email) : null;
  let role = profile ? profile.role : null; // "patient" | "doctor" | null (onboarding chooses)
  let tab = role === "doctor" ? "patients" : "dashboard";
  let pendingUpload = null; // {fileName, extracted:[...], reportDate, isPrescription}
  let uploadError = "";
  let lastDebug = ""; // copyable extraction debug from the last read file
  let debugCopied = "";
  let qaMessage = ""; // extraction-model second-reader status/result
  let uploadReading = false;
  let manualEntry = false; // reports tab manual-entry form open
  let signInError = "";
  let profileSavedMessage = ""; // one-time "profile saved" confirmation after onboarding
  let onboarding = null; // {fileName, fileKind, extracted, reportDate, isPrescription} — only set for ACCEPTED files
  let onboardingError = "";
  let onboardingReading = false;
  let onboardingManual = false; // manual-entry fallback (unreadable/rejected file)
  let mealPhoto = null; // {dataUrl, fileName}
  let mealPhotoMenuOpen = false; // "Upload photo" dropdown (Take photo / Upload photo)
  let mealItems = {}; // foodId -> portions (user-confirmed from photo)
  let mealAssessment = null; // MealAgent.assessMeal result (editable autofill)
  let mealVision = null; // {status:"loading"|"done"|"failed", progress, predictions, message}
  let pendingModelLogId = null; // model-log entry awaiting approve/correct/reject
  let manualOpen = false; // "Correct manually" picker collapsed by default (chip-wall cleanup)
  let mealSearch = ""; // manual picker search filter
  let pendingDelete = null; // {kind:"reading"|"document"|"prescription"|"record", ...} — confirm modal
  let editingReading = null; // {parameterId, pointId} — inline edit form on trend card
  let deleteError = "";
  let chatOpen = false;
  let chatMessages = []; // {from:"user"|"agent", text}
  const app = document.getElementById("app");
  const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const today = () => new Date().toISOString().slice(0, 10);
  function saveCurrent() { if (state && stateOwner) D.saveState(state, stateOwner); }
  function audit(who, action) {
    if (!state) return;
    state.audit.unshift({ at: new Date().toISOString().slice(0, 16).replace("T", " "), who, action });
    saveCurrent();
  }
  function openWorkspace(email, opts) { stateOwner = email; state = D.ensureIds(D.loadState(email, opts)); }
  function requestPersistentStorage() {
    // Ask the browser not to evict Digi Medic storage (Safari/ITP can clear
    // site data for unused sites). Best effort, free, no prompt in most browsers.
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  }
  /* Patients a doctor can see in this test phase: everyone who registered
     as a patient on this device, plus the seed test patient. Cross-device
     patients arrive with the Phase 2 backend (Supabase). */
  function patientList() {
    const entries = [{ email: D.SEED_EMAIL, seed: true, profile: null }];
    Profile.listProfiles().filter(pr => pr.role === "patient").forEach(pr => {
      if (pr.email !== D.SEED_EMAIL) entries.push({ email: pr.email, seed: false, profile: pr });
    });
    return entries.map(e => ({ ...e, state: D.loadState(e.email, { seed: e.seed,
      name: e.profile ? Profile.fullName(e.profile) : undefined,
      age: e.profile ? Profile.computeAge(e.profile.dob) : undefined }) }));
  }
  function enterAsPatient(email, opts) { role = "patient"; tab = "dashboard"; openWorkspace(email, opts); }
  function enterAsDoctor() {
    role = "doctor"; tab = "patients";
    const list = patientList();
    const first = list.find(x => x.state.consent.doctorAccess) || list[0];
    selectedPatient = first.email;
    openWorkspace(first.email, { seed: first.seed });
  }
  function enterSignedIn() {
    // Returning user: role from stored profile.
    if (profile.role === "doctor") enterAsDoctor();
    else enterAsPatient(identity.email, { name: Profile.fullName(profile), age: Profile.computeAge(profile.dob) });
  }
  if (session && profile) enterSignedIn();
  /* Add user-verified extracted values to trends, creating the parameter
     card first if this is a parameter we have never seen. Values come only
     from the document (or explicit manual entry) — never invented. */
  function addVerifiedValues(values, sourceDocId, sourceDocName) {
    values.forEach(e => {
      let param = state.parameters.find(x => x.id === e.parameterId);
      if (!param) {
        const cat = Extract.PARAMETERS.find(x => x.id === e.parameterId) || {};
        param = { id: e.parameterId, name: e.label, unit: e.unit,
                  refLow: cat.refLow || 0, refHigh: cat.refHigh || 0, points: [] };
        state.parameters.push(param);
      }
      const point = { id: "pt" + Date.now() + "-" + Math.floor(Math.random() * 1e6),
        date: e.date || today(), value: e.value };
      if (sourceDocId) point.sourceDocId = sourceDocId; // so deleting the file can remove its readings
      if (e.snippet) point.sourceLine = e.snippet; // exact line, cited by the chatbot
      if (sourceDocName) point.sourceDocName = sourceDocName;
      param.points.push(point);
      param.points.sort((a, b) => a.date < b.date ? -1 : 1);
    });
  }
  function verifyFieldsHtml(extracted, prefix) {
    return extracted.map((e, i) => `
    <div class="verify-item proposal-item" id="${prefix}-item-${i}">
      <div class="proposal-state"><span class="pill info">⏳ Proposed — not in your records yet</span></div>
      <div class="verify-head"><strong>${esc(e.label)}</strong>
        <span class="verify-value">${esc(e.value)} <span>${esc(e.unit)}</span></span></div>
      ${e.warning ? `<div class="banner warn-banner" role="alert">⚠️ ${esc(e.warning)}</div>` : ""}
      ${e.note ? `<p class="muted small">${esc(e.note)}</p>` : ""}
      ${e.refRange ? `<p class="muted small">Reference range printed in your report: ${esc(e.refRange.text)} ${esc(e.unit)}</p>` : ""}
      ${e.snippet ? `<p class="source-snippet">From your file: “${esc(e.snippet)}”</p>` : `<p class="muted small">Entered manually by you.</p>`}
      <label>${esc(e.label)} (${esc(e.unit)}) — edit this if it doesn't match your report</label>
      <input type="number" step="any" id="${prefix}-verify-${i}" value="${e.value}">
      <label>Reading date</label>
      <input type="date" id="${prefix}-date-${i}" value="${esc(e.date || today())}" max="${today()}">
      <label class="confirm-check"><input type="checkbox" id="${prefix}-include-${i}" checked>
        ✅ Approve this reading (uncheck to reject it — rejected readings are never added)</label>
    </div>`).join("");
  }
  /* Explicit check-before-confirm + copyable debug (what the agent read).
     Debug is copied by the user and shared by them — never uploaded. */
  function verifyConfirmHtml(prefix, debugText) {
    return `<div class="notice proposal-banner">⏳ <strong>Proposal awaiting your approval.</strong>
      Nothing above is in your records or trends yet. Edit any value, uncheck to reject a reading,
      then approve below — or discard to reject the whole proposal.</div>
      <label class="confirm-check"><input type="checkbox" id="${prefix}-checked">
      I checked these values against my report and approve the checked readings</label>
      ${debugText ? `<button type="button" class="btn secondary" id="${prefix}-copy-debug" style="margin-top:8px">📋 Copy extraction debug</button>
      <p class="muted small">If a value looks wrong, copy this and send it to Buddy — it shows the exact lines the agent read. It contains report text, so share only with someone you trust.</p>` : ""}
      ${debugCopied ? `<p class="muted small" role="status">${esc(debugCopied)}</p>` : ""}`;
  }
  function secondReaderHtml(prefix, rawText) {
    if (!rawText || !ExtractQa) return "";
    return `<button type="button" class="btn secondary" id="${prefix}-second-reader" style="margin-top:8px">
      🤖 Second reader: extraction model (~${ExtractQa.DOWNLOAD_MB} MB first time, then cached)</button>
      <p class="muted small">Optional double-check: an on-device extraction model re-reads the result rows.
      Agreement is noted, disagreement is flagged here — your check below stays the final gate.
      Free, runs in your browser, report text never leaves this device.</p>
      ${qaMessage ? `<p class="muted small" role="status">${esc(qaMessage)}</p>` : ""}`;
  }
  /* Run the extraction model and fold its validated readings into the
     verify list. apply(items) stores the combined list; rerender()
     redraws (preserving onboarding typing where needed). */
  function wireSecondReader(prefix, holder, apply, rerender) {
    const btn = document.getElementById(prefix + "-second-reader");
    if (!btn || !holder || !holder.rawText) return;
    btn.onclick = () => {
      btn.disabled = true;
      qaMessage = "Loading extraction model…";
      ExtractQa.runSecondReader(holder.rawText, Extract.PARAMETERS, st => {
        qaMessage = st.message + (st.state === "loading" && st.progress ? " " + st.progress + "%" : "");
        btn.textContent = "🤖 " + qaMessage;
      }).then(qaResults => {
        const combined = ExtractQa.combineWithParser(holder.extracted || [], qaResults);
        combined.items.forEach(e => { if (!e.date) e.date = holder.reportDate || null; });
        holder.extracted = combined.items;
        qaMessage = "Second reader done: " + combined.agreed + " agreed, " +
          combined.disagreed + " disagreement(s) flagged, " + combined.added +
          " extra value(s) proposed. Please re-check the values below.";
        apply(combined.items);
        rerender();
      }).catch(() => {
        qaMessage = "Extraction model couldn't load on this device — parser values stand alone. Check them against your report as usual.";
        rerender();
      });
    };
  }
  function wireCopyDebug(prefix, debugText) {
    const btn = document.getElementById(prefix + "-copy-debug");
    if (!btn || !debugText) return;
    btn.onclick = () => {
      const done = () => { debugCopied = "Extraction debug copied ✅ Paste it to Buddy."; btn.textContent = "📋 Copied ✅ — paste it to Buddy"; };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(debugText).then(done).catch(() => fallbackCopy(debugText, done));
      } else fallbackCopy(debugText, done);
    };
  }
  function fallbackCopy(text, done) {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta); done();
  }
  /* Approval-before-write: each proposed reading is approved (checked,
     optionally edited) or rejected (unchecked) by the patient. Only
     approved readings are returned for writing. */
  function readVerifyDecisions(extracted, prefix) {
    const approved = [], rejected = [];
    extracted.forEach((e, i) => {
      const inc = document.getElementById(prefix + "-include-" + i);
      const vEl = document.getElementById(prefix + "-verify-" + i);
      const dEl = document.getElementById(prefix + "-date-" + i);
      const v = vEl ? parseFloat(vEl.value) : e.value;
      const item = { ...e, value: v, date: (dEl && dEl.value) || e.date || today() };
      if (inc && !inc.checked) rejected.push(item);
      else if (!isNaN(item.value)) approved.push(item);
    });
    return { approved, rejected };
  }
  function readVerifyFields(extracted, prefix) {
    return readVerifyDecisions(extracted, prefix).approved;
  }
  function manualValuesHtml(prefix) {
    return `<div class="notice" style="margin-top:10px">
      <strong>Manual entry</strong>
      <p class="muted small">Type the values exactly as printed on your report/prescription. They enter your trends only after you submit/confirm.</p>
      <label>HbA1c (%)</label><input type="number" step="any" id="${prefix}-manual-hba1c" placeholder="e.g. 7.6">
      <label>Glucose (fasting) (mg/dL)</label><input type="number" step="any" id="${prefix}-manual-glucose" placeholder="e.g. 142">
      <label>Reading date</label><input type="date" id="${prefix}-manual-date" value="${today()}" max="${today()}">
    </div>`;
  }
  function readManualValues(prefix) {
    const dateEl = document.getElementById(prefix + "-manual-date");
    const date = (dateEl && dateEl.value) || today();
    const out = [];
    const h = parseFloat((document.getElementById(prefix + "-manual-hba1c") || {}).value);
    const g = parseFloat((document.getElementById(prefix + "-manual-glucose") || {}).value);
    if (!isNaN(h)) out.push({ parameterId: "hba1c", label: "HbA1c", value: h, unit: "%", date, snippet: "" });
    if (!isNaN(g)) out.push({ parameterId: "glucose", label: "Glucose (fasting)", value: g, unit: "mg/dL", date, snippet: "" });
    return out;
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
  function trendCard(p, canManage) {
    const pts = p.points, last = pts[pts.length - 1];
    let caption = "";
    if (pts.length === 1) caption = `One reading (${last.date}) against the reference band ${p.refLow}–${p.refHigh} ${p.unit}. A trend needs more points.`;
    if (pts.length === 2) {
      const delta = +(last.value - pts[0].value).toFixed(1);
      caption = `Two readings — changed by ${delta > 0 ? "+" : ""}${delta} ${p.unit} since ${pts[0].date}. Not yet a trend.`;
    }
    if (pts.length >= 3) caption = `${pts.length} readings. Reference band ${p.refLow}–${p.refHigh} ${p.unit} shaded.`;
    const readings = canManage && pts.length ? `<ul class="list readings-list">
      ${pts.map(pt => editingReading && editingReading.parameterId === p.id && editingReading.pointId === pt.id
        ? `<li><strong>Edit ${esc(p.name)} reading</strong>
            <label>Value (${esc(p.unit)})</label>
            <input type="number" step="any" id="edit-reading-value" value="${pt.value}">
            <label>Reading date</label>
            <input type="date" id="edit-reading-date" value="${esc(pt.date)}" max="${today()}">
            ${deleteError ? `<div class="banner error-banner" role="alert">${esc(deleteError)}</div>` : ""}
            <div class="row"><button class="btn" data-save-reading="${esc(p.id)}|${esc(pt.id)}">Save reading</button>
            <button class="btn secondary" data-cancel-edit="1">Cancel</button></div></li>`
        : `<li><span><strong>${pt.value} ${esc(p.unit)}</strong> · ${esc(pt.date)}</span>
            <span class="item-actions">
              <button class="btn secondary small-btn" data-edit-reading="${esc(p.id)}|${esc(pt.id)}" aria-label="Edit ${esc(p.name)} reading ${pt.value} ${esc(p.unit)} on ${esc(pt.date)}">✏️ Edit</button>
              <button class="btn danger small-btn" data-delete-reading="${esc(p.id)}|${esc(pt.id)}" aria-label="Delete ${esc(p.name)} reading ${pt.value} ${esc(p.unit)} on ${esc(pt.date)}">🗑️ Delete</button>
            </span></li>`).join("")}
      </ul>` : "";
    return `<div class="card"><h3>${esc(p.name)}</h3>
      ${last ? `<div class="trend-value">${last.value} <span>${esc(p.unit)} · ${last.date}</span></div>` : ""}
      ${chart(p)}<p class="muted small">${caption}</p>${readings}</div>`;
  }

  /* ---------- screens ---------- */
  function signIn() {
    const googleReady = !!Config.GOOGLE_CLIENT_ID;
    app.innerHTML = `
    <div class="signin">
      <div class="card" style="text-align:center">
        <div style="font-size:44px">🩺</div>
        <h1 style="margin:6px 0">Digi Medic</h1>
        <p class="muted">Your medical records, visualised.<br>Patient-owned. Doctor access by consent.</p>
        <div class="banner">🧪 <strong>Test build.</strong> Your data stays in this browser, separate per account. Do not enter real medical data yet.</div>
        ${signInError ? `<div class="banner error-banner" role="alert">${esc(signInError)}</div>` : ""}
        <div id="google-signin" class="google-signin"></div>
        ${googleReady
          ? `<p class="muted small">Sign in with any Google account — multiple users welcome. First time here? You choose Patient or Doctor and set up your profile.</p>`
          : `<div class="notice" style="text-align:left"><strong>Google sign-in is built and ready to activate.</strong><br>
             It needs a free Google OAuth Client ID (one-time, ~5 minutes): follow
             <strong>SETUP-GOOGLE-SIGNIN.md</strong> in the repo, paste the Client ID into
             <code>config.js</code>, and the real “Sign in with Google” button appears here.
             Until then, use the test entry below.</div>`}
        <p class="muted small">Apple / email-passkey sign-in and doctor MFA arrive with the Phase 2 backend (Supabase Auth).</p>
        <hr class="divider">
        <p class="muted small"><strong>Test entry</strong> (no account needed, seed demo data):</p>
        <div class="row" style="justify-content:center">
          <button class="btn secondary" id="enter-patient">Enter as Patient (test)</button>
          <button class="btn secondary" id="enter-doctor">Enter as Doctor (test)</button>
          <button class="btn secondary" id="enter-new-user">Test as new user (onboarding)</button>
        </div>
        <p class="muted small">New here? After Google sign-in you land on a one-time setup page: choose Patient or Doctor, then first name, last name, date of birth, and (patients) a prescription or test-results upload. Each account gets its own separate workspace. “Test as new user” simulates that without a second Gmail.</p>
        <p class="muted small"><a href="privacy.html">Privacy Policy</a></p>
      </div>
    </div>`;
    document.getElementById("enter-patient").onclick = () => {
      identity = { email: D.SEED_EMAIL, test: true };
      profile = Profile.getProfile(identity.email);
      enterAsPatient(D.SEED_EMAIL, { seed: true });
      audit("Patient", "Signed in (test entry)"); render();
    };
    document.getElementById("enter-doctor").onclick = () => {
      identity = { email: "test-doctor@digimedic.test", test: true };
      profile = Profile.getProfile(identity.email);
      enterAsDoctor();
      audit("Doctor (test)", "Signed in (test entry)"); render();
    };
    document.getElementById("enter-new-user").onclick = () => {
      // Simulate a brand-new Google account: wipe any earlier simulated
      // profile AND workspace so onboarding runs from scratch every time.
      identity = { email: "new.user@digimedic.test" };
      Profile.deleteProfile(identity.email);
      D.deleteState(identity.email);
      profile = null; role = null; state = null; stateOwner = null;
      onboarding = null; onboardingError = "";
      render();
    };
    if (googleReady) {
      const mount = () => Auth.renderGoogleButton(document.getElementById("google-signin"), Config,
        s => { session = s; signInError = ""; requestPersistentStorage();
               identity = { email: String(s.email || "").trim().toLowerCase() };
               profile = Profile.getProfile(s.email); // null -> onboarding (choose Patient/Doctor) before dashboard
               onboarding = null; onboardingError = "";
               if (profile) { enterSignedIn(); audit(role === "doctor" ? "Doctor" : "Patient", "Signed in with Google (" + s.email + ")"); }
               else { role = null; state = null; stateOwner = null; }
               render(); },
        msg => { signInError = msg; render(); });
      if (!mount()) { // GIS script may still be loading
        let tries = 0;
        const iv = setInterval(() => { if (mount() || ++tries > 20) clearInterval(iv); }, 250);
      }
    }
  }

  function shell(title, tabs, body) {
    const userChip = session
      ? `<span class="user-chip">${session.picture ? `<img src="${esc(session.picture)}" alt="" referrerpolicy="no-referrer">` : ""}<span>${esc(session.name)}<br><small>${esc(session.email)} · ${esc(role || "")}</small></span></span>`
      : `<span class="user-chip"><span>Test entry<br><small>${esc(role)} · seed demo</small></span></span>`;
    app.innerHTML = `
    <header class="topbar"><div><h1>🩺 Digi Medic</h1><div class="sub">${esc(title)} · test build · v2026.12.25-1</div></div>
      <div class="row">${userChip}<button class="btn secondary" id="signout">Sign out</button></div></header>
    <main class="wrap">
      <div class="banner">🧪 Test mode — data stays in this browser, separate per account. Not for real medical records yet.</div>
      ${profileSavedMessage ? `<div class="banner" role="status" style="background:#e6f4ea">✅ ${esc(profileSavedMessage)}</div>` : ""}
      <nav class="tabs" aria-label="Main">${tabs.map(t => `<button data-tab="${t.id}" class="${tab === t.id ? "active" : ""}" aria-current="${tab === t.id ? "page" : "false"}"><span class="tab-icon" aria-hidden="true">${t.icon || ""}</span><span class="tab-full">${t.label}</span><span class="tab-short">${t.short || t.label}</span></button>`).join("")}</nav>
      ${body}
    </main>`;
    document.getElementById("signout").onclick = () => {
      audit(role === "doctor" ? "Doctor" : "Patient", "Signed out");
      Auth.clearSession(); session = null; role = null; identity = null; profile = null; onboarding = null;
      state = null; stateOwner = null; selectedPatient = null; // sign-out clears session only, never other users' data
      mealPhoto = null; mealPhotoMenuOpen = false; mealItems = {}; mealAssessment = null; mealVision = null; manualOpen = false; mealSearch = "";
      pendingDelete = null; editingReading = null; deleteError = "";
      chatOpen = false; chatMessages = []; render();
    };
    app.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
  }


  /* ---------- new-user onboarding landing page ---------- */
  function needsOnboarding() {
    // Any signed-in account with no profile yet (Google or simulated new
    // user) onboards first. Labelled test entry skips it (seed demo user).
    return !!(identity && !profile && !identity.test);
  }

  function renderOnboarding() {
    const isDoctor = false; // role is chosen on this page (radio below)
    const draft = identity ? Profile.getDraft(identity.email) : null;
    const nameParts = session && session.name ? session.name.trim().split(/\s+/) : [];
    const extracted = onboarding && onboarding.extracted ? onboarding.extracted : [];
    app.innerHTML = `
    <div class="signin" style="max-width:560px">
      <div class="card">
        <div style="font-size:40px;text-align:center">🩺</div>
        <h1 style="text-align:center;margin:6px 0">Welcome to Digi Medic</h1>
        <p class="muted" style="text-align:center">First time here${identity ? " with <strong>" + esc(identity.email) + "</strong>" : ""} — one quick setup, then your dashboard. Your workspace is separate from every other user.</p>
        ${draft ? `<div class="notice" role="status">↩️ Welcome back — we saved your half-filled setup on this device, so you don't start over.</div>` : ""}
        <p class="muted small" style="text-align:center">This form is one-time per account on this browser. If you already completed it and see it again, this browser's site data was cleared or you're in a different browser/incognito window — your profile backup (Access → My profile) can restore it.</p>
        <div class="banner">🧪 <strong>Test build.</strong> Details and files stay in this browser only (localStorage). Do not enter real medical data yet.</div>
        ${onboardingError ? `<div class="banner error-banner" role="alert">${esc(onboardingError)}</div>` : ""}
        <label>I am a *</label>
        <div class="row" role="radiogroup" aria-label="Choose your role">
          <label style="font-weight:600"><input type="radio" name="ob-role" value="patient" ${!draft || draft.role !== "doctor" ? "checked" : ""} style="width:auto"> 🧑 Patient</label>
          <label style="font-weight:600"><input type="radio" name="ob-role" value="doctor" ${draft && draft.role === "doctor" ? "checked" : ""} style="width:auto"> 🩺 Doctor</label>
        </div>
        <label>First name *</label>
        <input id="ob-first" autocomplete="given-name" value="${esc((draft && draft.firstName) || nameParts[0] || "")}" placeholder="e.g. Surajit">
        <label>Last name *</label>
        <input id="ob-last" autocomplete="family-name" value="${esc((draft && draft.lastName) || nameParts.slice(1).join(" ") || "")}" placeholder="e.g. Banerjee">
        <label>Date of birth *</label>
        <input id="ob-dob" type="date" max="${today()}" value="${esc((draft && draft.dob) || "")}">
        <p class="muted small" id="ob-age"></p>
        <label>Prescription OR test results <span class="muted">(required for patients; optional sample for doctors)</span></label>
        <select id="ob-kind"><option>Test report</option><option>Prescription</option></select>
        <input type="file" id="ob-file" accept=".pdf,image/*,.txt">
        <p class="muted small">PDF or image, at least one file. On upload the agent reads the file: text-based PDFs are parsed in your browser and only values actually found in the document are shown for verification. If the file has no medical details it is rejected — nothing is invented. Photos/scanned PDFs can't be read yet (OCR in Phase 2); use manual entry for those.</p>
        ${onboardingReading ? `<div class="notice" role="status">🤖 Reading your file…</div>` : ""}
        ${onboarding && onboarding.fileName ? `<div class="notice"><strong>${esc(onboarding.fileName)}</strong> — medical details found ✅
          ${extracted.length ? "<br>Values read from your file — verify before continuing:" + verifyFieldsHtml(extracted, "ob") + secondReaderHtml("ob", onboarding.rawText) + verifyConfirmHtml("ob", onboarding.debugText)
            : "<br>Prescription details found; no lab values to add to trends."}</div>` : ""}
        <button type="button" class="btn secondary" id="ob-manual-toggle" style="width:100%;margin-top:8px">${onboardingManual ? "Hide manual entry" : "Enter values manually instead"}</button>
        ${onboardingManual ? manualValuesHtml("ob") : ""}
        <button class="btn" id="ob-submit" style="width:100%">Create my profile &amp; continue</button>
        <button class="btn secondary" id="ob-signout" style="width:100%;margin-top:8px">Sign out</button>
      </div>
    </div>`;
    const dob = document.getElementById("ob-dob");
    dob.onchange = () => {
      const age = Profile.computeAge(dob.value);
      document.getElementById("ob-age").textContent =
        age !== null && age >= 0 ? "Age: " + age + " years" : "";
    };
    const saveDraftNow = () => {
      if (!identity) return;
      Profile.saveDraft(identity.email, {
        role: (document.querySelector('input[name="ob-role"]:checked') || {}).value || "patient",
        firstName: document.getElementById("ob-first").value,
        lastName: document.getElementById("ob-last").value,
        dob: document.getElementById("ob-dob").value
      });
    };
    ["ob-first", "ob-last", "ob-dob"].forEach(id => {
      const el = document.getElementById(id);
      el.addEventListener("input", saveDraftNow);
      el.addEventListener("change", saveDraftNow);
    });
    app.querySelectorAll('input[name="ob-role"]').forEach(r => r.addEventListener("change", saveDraftNow));
    if (draft && draft.dob) dob.dispatchEvent(new Event("change"));
    const keepTyped = () => ({
      role: (document.querySelector('input[name="ob-role"]:checked') || {}).value || "patient",
      first: document.getElementById("ob-first").value,
      last: document.getElementById("ob-last").value,
      dob: document.getElementById("ob-dob").value,
      kind: document.getElementById("ob-kind").value
    });
    const restoreTyped = keep => {
      const radio = document.querySelector('input[name="ob-role"][value="' + keep.role + '"]');
      if (radio) radio.checked = true;
      document.getElementById("ob-first").value = keep.first;
      document.getElementById("ob-last").value = keep.last;
      document.getElementById("ob-dob").value = keep.dob;
      document.getElementById("ob-kind").value = keep.kind;
      document.getElementById("ob-dob").dispatchEvent(new Event("change"));
    };
    const file = document.getElementById("ob-file");
    file.onchange = () => {
      if (!file.files.length) return;
      const chosen = file.files[0];
      const keep = keepTyped();
      onboardingReading = true; onboardingError = ""; onboarding = null;
      renderOnboarding(); restoreTyped(keep);
      // The agent reads the actual file. Only an accepted file (medical
      // details found) is stored in `onboarding`; anything else is rejected
      // with an explanation and records nothing.
      Extract.readFile(chosen).then(result => {
        onboardingReading = false;
        if (result.ok) {
          onboarding = {
            fileName: chosen.name, fileKind: keep.kind,
            extracted: result.extracted, reportDate: result.reportDate,
            isPrescription: result.isPrescription, debugText: result.debugText || "", rawText: result.rawText || ""
          };
          lastDebug = result.debugText || "";
          onboardingError = "";
        } else {
          onboarding = null;
          onboardingError = result.message;
          lastDebug = result.debugText || "";
        }
        renderOnboarding(); restoreTyped(keep);
      });
    };
    if (onboarding) {
      wireCopyDebug("ob", onboarding.debugText);
      wireSecondReader("ob", onboarding, () => {}, () => {
        const keep = keepTyped(); renderOnboarding(); restoreTyped(keep);
      });
    }
    document.getElementById("ob-manual-toggle").onclick = () => {
      const keep = keepTyped();
      onboardingManual = !onboardingManual;
      renderOnboarding(); restoreTyped(keep);
    };
    document.getElementById("ob-signout").onclick = () => {
      Auth.clearSession(); session = null; role = null; identity = null; profile = null; onboarding = null; state = null; stateOwner = null; render();
    };
    document.getElementById("ob-submit").onclick = () => {
      if (onboardingReading) { onboardingError = "Still reading your file — one moment."; return; }
      const chosenRole = (document.querySelector('input[name="ob-role"]:checked') || {}).value || "patient";
      if (onboarding && onboarding.extracted && onboarding.extracted.length &&
          !(document.getElementById("ob-checked") || {}).checked) {
        onboardingError = "Please check the values read from your file against your report, edit any that are wrong, then tick \u201cI checked these values against my report\u201d.";
        const keep0 = keepTyped(); renderOnboarding(); restoreTyped(keep0); return;
      }
      const manual = onboardingManual ? readManualValues("ob") : [];
      const usingManual = !onboarding && manual.length > 0;
      const input = {
        firstName: document.getElementById("ob-first").value,
        lastName: document.getElementById("ob-last").value,
        dob: document.getElementById("ob-dob").value,
        fileName: onboarding ? onboarding.fileName : (usingManual ? "manual-entry" : ""),
        fileKind: onboarding ? document.getElementById("ob-kind").value : "Manual entry"
      };
      if (chosenRole === "patient" && !onboarding && !usingManual) {
        onboardingError = onboardingError ||
          "Upload a prescription or test-results file with medical details, or enter values manually.";
        const keep = keepTyped(); renderOnboarding(); restoreTyped(keep); return;
      }
      const result = Profile.createProfile(identity.email, chosenRole, input);
      if (!result.ok) {
        onboardingError = Object.values(result.errors).join(" ");
        const keep = keepTyped(); renderOnboarding(); restoreTyped(keep); return;
      }
      profile = result.profile;
      role = chosenRole;
      requestPersistentStorage();
      profileSavedMessage = "Profile saved for " + identity.email + " — next time you sign in on this browser you go straight to your dashboard, no form again. Edit it anytime in Access → My profile.";
      onboardingError = ""; onboardingManual = false;
      if (chosenRole === "doctor") {
        onboarding = null;
        enterAsDoctor();
        audit("Doctor", "Completed onboarding profile (" + identity.email + ")");
        render();
        return;
      }
      // Patient: their own fresh workspace, then only verified values enter it.
      openWorkspace(identity.email, { name: Profile.fullName(profile), age: result.age });
      const obDecisions = onboarding ? readVerifyDecisions(onboarding.extracted || [], "ob") : { approved: manual, rejected: [] };
      const obProposal = D.makeProposal("extracted-readings", onboarding ? onboarding.extracted : manual, onboarding ? input.fileName : "manual entry");
      D.approveProposal(obProposal, obDecisions.approved);
      const verified = D.proposalCanWrite(obProposal) ? obProposal.payload : [];
      const onboardingDocId = onboarding ? "doc" + Date.now() : null;
      addVerifiedValues(verified, onboardingDocId, onboarding ? input.fileName : null);
      if (onboarding) {
        state.documents.unshift({ id: onboardingDocId, date: onboarding.reportDate || today(), kind: input.fileKind, name: input.fileName, storageKey: "test/onboarding/" + input.fileName, verified: true });
        state.records.unshift({ id: "rec" + Date.now(), docId: onboardingDocId, date: onboarding.reportDate || today(), type: input.fileKind, title: "Onboarding upload (verified)", detail: input.fileName + (verified.length ? " — " + verified.map(e => e.label + " " + e.value + " " + e.unit).join(", ") : "") });
      } else if (usingManual) {
        state.records.unshift({ id: "rec" + Date.now(), date: today(), type: "Manual entry", title: "Onboarding values (manual entry, verified)", detail: verified.map(e => e.label + " " + e.value + " " + e.unit).join(", ") });
      }
      state.patient.name = Profile.fullName(profile);
      state.patient.age = result.age;
      audit("Patient", "Completed onboarding profile (" + identity.email + ")");
      saveCurrent();
      onboarding = null;
      tab = "dashboard";
      render();
    };
  }


  /* Delete confirmation modal: names exactly what will be removed.
     For documents, a checkbox (default checked when readings came from
     the file) also removes the readings extracted from it. */
  function deleteModalHtml() {
    if (!pendingDelete) return "";
    const d = pendingDelete;
    let title = "", body = "", confirmLabel = "Delete";
    if (d.kind === "reading") {
      title = "Delete this reading?";
      body = `<p><strong>${esc(d.parameterName)}: ${d.value} ${esc(d.unit)}</strong> · ${esc(d.date)}</p>
        <p class="muted">It will be removed from your trend chart, dashboard summary and the agent's answers. This cannot be undone.</p>`;
      confirmLabel = "Delete reading";
    } else if (d.kind === "document") {
      const linked = D.readingsFromDocument(state, d.id);
      title = "Delete this " + d.docKind.toLowerCase() + "?";
      body = `<p><strong>${esc(d.name)}</strong></p>
        <p class="muted">${esc(d.date)} · ${esc(d.docKind)}. The document and its history entry will be removed. This cannot be undone.</p>
        ${linked.length ? `<label class="confirm-check"><input type="checkbox" id="delete-linked-readings" checked>
          Also delete the ${linked.length} reading(s) extracted from this file:
          ${linked.map(r => esc(r.parameterName) + " " + r.value + " " + esc(r.unit) + " (" + esc(r.date) + ")").join(", ")}</label>
          <p class="muted small">Untick to keep those readings in your trends.</p>` : ""}`;
      confirmLabel = "Delete " + d.docKind.toLowerCase();
    } else if (d.kind === "prescription") {
      title = "Delete this prescription?";
      body = `<p><strong>${esc(d.date)} · ${esc(d.doctor)}</strong></p>
        <p class="muted">${d.items.map(esc).join("<br>")}</p>
        <p class="muted">The prescription record will be removed. This cannot be undone.</p>`;
      confirmLabel = "Delete prescription";
    } else {
      title = "Delete this record?";
      body = `<p><strong>${esc(d.title)}</strong></p>
        <p class="muted">${esc(d.date)} · ${esc(d.type)} — ${esc(d.detail)}</p>
        <p class="muted">This history entry will be removed. Trend readings and documents are not affected. This cannot be undone.</p>`;
      confirmLabel = "Delete record";
    }
    return `<div class="modal-backdrop" role="presentation">
      <section class="modal-card" role="alertdialog" aria-modal="true" aria-label="${esc(title)}">
        <h2>${esc(title)}</h2>
        ${body}
        ${deleteError ? `<div class="banner error-banner" role="alert">${esc(deleteError)}</div>` : ""}
        <div class="row modal-actions">
          <button class="btn secondary" id="delete-cancel">Cancel</button>
          <button class="btn danger" id="delete-confirm">🗑️ ${esc(confirmLabel)}</button>
        </div>
      </section>
    </div>`;
  }

  function patientDashboard() {
    const summary = D.agentSummary(state);
    return `
    <div class="card"><h2>Namaste, ${esc(profile ? Profile.fullName(profile) : state.patient.name)}</h2>
      <p class="muted">${state.patient.condition ? esc(state.patient.condition) + " · " : ""}Doctor: ${esc(state.patient.doctor)}</p>
      ${state.nextTest
        ? `<p>📅 <strong>Next test:</strong> ${esc(state.nextTest.name)} on <strong>${esc(state.nextTest.date)}</strong> at ${esc(state.nextTest.lab)}</p>`
        : `<p class="muted">📅 No next test scheduled yet. Upload a report in the Reports tab to start your trends.</p>`}</div>
    <div class="grid">${state.parameters.map(p => trendCard(p, true)).join("")}</div>
    <div class="card"><h2>🤖 Health summary agent <span class="pill info">mock</span></h2>
      <ul class="list">${summary.map(s => `<li>${esc(s)}</li>`).join("")}</ul>
      <p class="muted small">Grounded summary from your verified data; guidance references shown inline. This agent does not diagnose or change medication — your doctor decides treatment.</p></div>`;
  }

  function patientRecords() {
    return `<div class="card"><h2>Medical record history</h2>
      <ul class="list">${state.records.map(r => `<li><strong>${esc(r.date)}</strong> · <span class="pill info">${esc(r.type)}</span><br><strong>${esc(r.title)}</strong><br><span class="muted">${esc(r.detail)}</span>
        <div class="item-actions-row"><button class="btn danger small-btn" data-delete-record="${esc(r.id)}" aria-label="Delete record ${esc(r.title)}">🗑️ Delete record</button></div></li>`).join("") || '<li class="muted">No records yet.</li>'}</ul></div>
    <div class="card"><h2>Prescriptions</h2>
      <ul class="list">${state.prescriptions.map(rx => `<li><strong>${esc(rx.date)}</strong> · ${esc(rx.doctor)}<br>${rx.items.map(esc).join("<br>")}<br><span class="muted">${esc(rx.note)}</span>
        <div class="item-actions-row"><button class="btn danger small-btn" data-delete-prescription="${esc(rx.id)}" aria-label="Delete prescription from ${esc(rx.date)}">🗑️ Delete prescription</button></div></li>`).join("") || '<li class="muted">No prescriptions yet.</li>'}</ul></div>`;
  }

  function patientReports() {
    let verify = "";
    if (pendingUpload) {
      verify = `<div class="card proposal-card"><h2>⏳ Proposal: values read from your file</h2>
        <p class="muted">From <strong>${esc(pendingUpload.fileName)}</strong>${pendingUpload.reportDate ? " · report date " + esc(pendingUpload.reportDate) : ""}. Only values actually found in the document are shown, with the line each came from. Nothing enters your records or trends until you approve it below.</p>
        ${pendingUpload.extracted.length ? verifyFieldsHtml(pendingUpload.extracted, "up") + secondReaderHtml("up", pendingUpload.rawText) + verifyConfirmHtml("up", pendingUpload.debugText)
          : "<p class=\"muted\">Prescription details found; no lab values to add to trends.</p>"}
        <div class="row"><button class="btn" id="confirm-upload" ${pendingUpload.extracted.length ? "disabled" : ""}>✅ Approve &amp; add approved readings</button>
        <button class="btn secondary" id="cancel-upload">❌ Reject proposal</button></div></div>`;
    }
    return `${verify}
    <div class="card"><h2>Upload test report / prescription</h2>
      ${uploadError ? `<div class="banner error-banner" role="alert">${esc(uploadError)}</div>` : ""}
      ${uploadError && lastDebug ? `<button type="button" class="btn secondary" id="err-copy-debug">📋 Copy extraction debug</button>
      <p class="muted small">Shows the exact lines the agent read — copy and send to Buddy if this looks wrong. Contains report text; share only with someone you trust.</p>
      ${debugCopied ? `<p class="muted small" role="status">${esc(debugCopied)}</p>` : ""}` : ""}
      ${uploadReading ? `<div class="notice" role="status">🤖 Reading your file…</div>` : ""}
      <p class="muted">The agent reads the file before accepting it. Text-based PDFs are parsed in your browser; only values found in the document reach verification. A file without medical details is rejected and nothing is recorded. Photos/scanned PDFs can't be read yet (OCR in Phase 2) — use manual entry for those.</p>
      <label>Document type</label>
      <select id="upload-kind"><option>Test report</option><option>Prescription</option></select>
      <input type="file" id="upload" accept=".pdf,image/*,.txt">
      <button type="button" class="btn secondary" id="manual-toggle">${manualEntry ? "Hide manual entry" : "Enter values manually"}</button>
      ${manualEntry ? manualValuesHtml("up") + `<button class="btn" id="manual-add" style="margin-top:10px">✅ Approve &amp; add manual values</button>` : ""}
      <p class="muted small">In production the file goes to encrypted object storage and extracted values to Postgres — here it stays in your browser.</p></div>
    <div class="card"><h2>Test reports &amp; documents</h2>
      <ul class="list">${state.documents.map(d => { const linked = D.readingsFromDocument(state, d.id); return `<li><strong>${esc(d.name)}</strong> <span class="pill ${d.verified ? "stable" : "attention"}">${d.verified ? "Verified" : "Pending"}</span><br><span class="muted">${esc(d.date)} · ${esc(d.kind)}${linked.length ? " · " + linked.length + " reading(s) extracted from this file" : ""}</span>
        <div class="item-actions-row"><button class="btn danger small-btn" data-delete-document="${esc(d.id)}" aria-label="Delete ${esc(d.kind)} ${esc(d.name)}">🗑️ Delete ${esc(d.kind.toLowerCase())}</button></div></li>`; }).join("") || '<li class="muted">No documents yet.</li>'}</ul></div>`;
  }

  /* Manual-correction picker: collapsed by default so the Meals view stays
     photo -> Identify -> result -> Add meal. Expanding shows selected items
     pinned on top (portion steppers), a search filter, and all foods grouped
     by category as compact chips. */
  function manualPickerHtml(selected) {
    const pinned = selected.length ? `<div class="selected-foods">
        <p class="muted small" style="margin:0 0 6px"><strong>Selected</strong> — set portions:</p>
        ${selected.map(id => { const f = MealAgent.FOODS.find(x => x.id === id); return `<div class="selected-food">
          <span class="selected-food-name">${esc(f.label)}</span>
          <span class="stepper">
            <button type="button" data-step="-0.5" data-step-food="${id}" aria-label="Fewer portions of ${esc(f.label)}">−</button>
            <span class="stepper-value" aria-label="Portions of ${esc(f.label)}">×${mealItems[id]}</span>
            <button type="button" data-step="0.5" data-step-food="${id}" aria-label="More portions of ${esc(f.label)}">+</button>
          </span>
          <button type="button" class="selected-remove" data-food="${id}" aria-label="Remove ${esc(f.label)}">✕</button>
        </div>`; }).join("")}
      </div>` : `<p class="muted small" style="margin:0 0 8px">Nothing selected yet — tap items below.</p>`;
    const groups = MealAgent.groupedFoods(mealSearch).map(g => `
      <div class="food-group" data-group="${esc(g.category)}">
        <h3 class="food-group-title">${esc(g.category)}</h3>
        <div class="food-chips compact">
          ${g.foods.map(f => `<span class="food-chip ${mealItems[f.id] ? "selected" : ""}" data-chip="${f.id}" data-search="${esc((f.id + " " + f.label + " " + f.category).toLowerCase())}">
            <button type="button" data-food="${f.id}" aria-pressed="${mealItems[f.id] ? "true" : "false"}">${mealItems[f.id] ? "✓ " : ""}${esc(f.label)}${mealItems[f.id] ? ` ×${mealItems[f.id]}` : ""}</button>
          </span>`).join("")}
        </div>
      </div>`).join("");
    return `<div class="manual-picker" id="manual-picker">
      ${pinned}
      <label for="meal-food-search">Search foods</label>
      <input type="search" id="meal-food-search" placeholder="e.g. paneer, dosa, jalebi…" value="${esc(mealSearch)}" autocomplete="off">
      <div id="food-groups">${groups}</div>
      <p class="muted small" id="food-no-results" ${groups ? "hidden" : ""}>No foods match “${esc(mealSearch)}”.</p>
    </div>`;
  }

  /* Model accuracy vs confidence panel (24 Dec 2026): every
     identification is logged on this device; accuracy is measured
     only against dishes the patient approved/corrected. Pending,
     rejected and failed entries are counted but never scored, and
     an empty log shows an honest empty state — no fake data. */
  function modelLogPanelHtml() {
    if (!ModelLog || !stateOwner) return "";
    const entries = ModelLog.loadLog(stateOwner);
    const s = ModelLog.summarize(entries);
    const pct = x => x === null || x === undefined ? "—" : Math.round(x * 100) + "%";
    const label = id => { const f = MealAgent.FOODS.find(x => x.id === id); return f ? f.label.split(" (")[0] : (id || "—"); };
    const bar = x => `<span class="mlog-bar"><span style="width:${x === null || x === undefined ? 0 : Math.round(x * 100)}%"></span></span>`;
    const bucketRows = s.buckets.map(b => `<tr>
      <td>${esc(b.label)}</td><td>${b.count}</td><td>${b.count ? b.correct + "/" + b.count : "—"}</td>
      <td>${pct(b.accuracy)} ${bar(b.accuracy)}</td><td>${pct(b.meanConfidence)}</td>
      <td>${b.calibrationGap === null ? "—" : (b.calibrationGap >= 0 ? "+" : "") + Math.round(b.calibrationGap * 100) + " pts"}</td></tr>`).join("");
    const dishRows = s.perDish.slice(0, 12).map(d => `<tr>
      <td>${esc(label(d.id))}</td><td>${d.correct}/${d.count}</td>
      <td>${pct(d.accuracy)} ${bar(d.accuracy)}</td><td>${pct(d.meanConfidence)}</td></tr>`).join("");
    const confusionRows = s.confusions.slice(0, 8).map(c =>
      `<li>${esc(label(c.predictedId))} → actually ${esc(label(c.finalId))} ×${c.count}</li>`).join("");
    const gap = x => x === null || x === undefined ? "—" : (x >= 0 ? "+" : "") + Math.round(x * 100) + " pts";
    const entryParams = e => {
      const b = ModelLog.bucketFor(e.confidence);
      return `Predicted <strong>${esc(label(e.predictedId))}</strong> · confidence <strong>${pct(e.confidence)}</strong>${e.unsure ? " (unsure, below 60%)" : ""} · bucket <strong>${b ? esc(b.label) : "—"}</strong><br>
      Top-3: ${(e.top3 || []).map(p => esc(label(p.id)) + " " + pct(p.score)).join(", ") || "—"}<br>
      Indian-head ${pct(e.headScore)} · CLIP zero-shot ${pct(e.zeroScore)} · source: ${esc(e.source || "—")}${e.headLoaded === false ? " (Indian head not loaded)" : ""}<br>
      Status: ${esc(e.status)}${e.finalId ? " · final: " + esc(label(e.finalId)) + (e.correctTop1 ? " ✅ top-1 correct" : e.correctTop3 ? " ◐ in top-3" : " ❌ missed top-3") : e.status === "pending" ? " · not scored yet — parameters above are already final, only correctness waits on your approve/correct" : e.status === "rejected" ? " · not scored" : ""}`;
    };
    const latest = entries.length ? entries[entries.length - 1] : null;
    const hypo = latest ? ModelLog.hypothetical(entries, latest) : null;
    const hypoRow = (title, sc) => `<tr><td>${title}</td><td>${sc.top1Correct}/${sc.scored} = ${pct(sc.top1Accuracy)}</td><td>${pct(sc.meanConfidence)}</td><td>${gap(sc.calibrationGap)}</td><td>${sc.bucketCorrect}/${sc.bucketCount} = ${pct(sc.bucketAccuracy)}</td></tr>`;
    const latestHtml = latest ? `<div class="mlog-latest">
      <h4>Latest identification — parameters (shown before approval)</h4>
      <p class="small" style="margin:4px 0"><strong>${esc(String(latest.at).slice(0, 16).replace("T", " "))}</strong> · ${esc(latest.fileName || "photo")}<br>${entryParams(latest)}</p>
      ${hypo ? `<p class="muted small">What this one entry will do to the totals — preview only, nothing is scored until you approve or correct it:</p>
      <div class="mlog-table-wrap"><table class="mlog-table">
        <thead><tr><th>Scenario</th><th>Top-1 accuracy</th><th>Mean conf.</th><th>Calibration gap</th><th>${esc(hypo.bucket.label)} bucket</th></tr></thead>
        <tbody>
          ${hypoRow("✅ If you approve as correct", hypo.ifCorrect)}
          ${hypoRow("✏️ If you correct it (top-1 wrong)", hypo.ifCorrected)}
        </tbody></table></div>` : `<p class="muted small">No prediction parameters for this entry (identification failed to load).</p>`}
    </div>` : "";
    const recent = entries.slice(-10).reverse().map(e => `<li>
      <strong>${esc(String(e.at).slice(0, 16).replace("T", " "))}</strong> · ${esc(e.fileName || "photo")}<br>
      <span class="muted">${entryParams(e)}</span></li>`).join("");
    return `<div class="model-log" id="model-log-panel">
      <h3>📊 Model accuracy vs confidence</h3>
      <p class="muted small">Logged on this phone only — no photo stored, nothing uploaded. Accuracy counts only identifications you approved or corrected; pending/rejected ones are shown but never scored.</p>
      ${s.total === 0 ? `<p class="muted">No identifications logged yet. Identify a meal photo above — its predicted dish, confidence, bucket, top-3 and head/CLIP scores will appear here immediately, before you approve or correct it.</p>` : `
      ${latestHtml}
      <div class="mlog-stats">
        <div><strong>${s.scored}</strong><span>scored (approved/corrected)</span></div>
        <div><strong>${pct(s.top1Accuracy)}</strong><span>top-1 accuracy (${s.top1Correct}/${s.scored})</span></div>
        <div><strong>${pct(s.top3Accuracy)}</strong><span>top-3 accuracy (${s.top3Correct}/${s.scored})</span></div>
        <div><strong>${pct(s.meanConfidence)}</strong><span>mean confidence</span></div>
        <div><strong>${s.calibrationGap === null ? "—" : (s.calibrationGap >= 0 ? "+" : "") + Math.round(s.calibrationGap * 100) + " pts"}</strong><span>calibration gap (accuracy − confidence)</span></div>
        <div><strong>${s.unsure}</strong><span>unsure (&lt;60%) scored</span></div>
      </div>
      <p class="muted small">${s.total} identification(s) logged · ${s.pending} pending your approval · ${s.rejected} rejected · ${s.failed} failed to load. Calibration: if 80% confidence is right about 80% of the time, the gap is near 0; negative means over-confident, positive under-confident.</p>
      <h4>Accuracy by confidence bucket</h4>
      <div class="mlog-table-wrap"><table class="mlog-table">
        <thead><tr><th>Confidence</th><th>n</th><th>Correct</th><th>Accuracy</th><th>Mean conf.</th><th>Gap</th></tr></thead>
        <tbody>${bucketRows}</tbody></table></div>
      ${s.perDish.length ? `<h4>Per-dish accuracy (by predicted dish)</h4>
      <div class="mlog-table-wrap"><table class="mlog-table">
        <thead><tr><th>Dish</th><th>Correct</th><th>Accuracy</th><th>Mean conf.</th></tr></thead>
        <tbody>${dishRows}</tbody></table></div>` : ""}
      ${confusionRows ? `<h4>Top confusions</h4><ul class="list">${confusionRows}</ul>` : ""}
      <h4>Recent identifications</h4>
      <ul class="list">${recent}</ul>`}
      <div class="row" style="margin-top:10px">
        <button type="button" class="btn secondary small-btn" id="model-log-export-json" ${s.total ? "" : "disabled"}>⬇️ Export JSON</button>
        <button type="button" class="btn secondary small-btn" id="model-log-export-csv" ${s.total ? "" : "disabled"}>⬇️ Export CSV</button>
        <button type="button" class="btn danger small-btn" id="model-log-clear" ${s.total ? "" : "disabled"}>🗑️ Clear log</button>
      </div>
    </div>`;
  }

  function patientMeals() {
    const a = mealAssessment;
    const selected = Object.keys(mealItems).filter(id => mealItems[id] > 0);
    return `<div class="card"><h2>📷 Meal photo agent</h2>
      <p class="muted">Add a photograph of your meal. The agent identifies the food from the photo, autofills approximate carbs/protein, and writes a recommendation if the meal is not ideal for your peaks-below-200 target.</p>
      <label>Meal photograph</label>
      <div class="photo-upload-wrap" id="meal-photo-upload-wrap">
        <button type="button" class="btn secondary photo-upload-btn" id="meal-photo-upload-toggle" aria-haspopup="menu" aria-expanded="${mealPhotoMenuOpen ? "true" : "false"}" aria-controls="meal-photo-menu">
          <span>🖼️ Upload photo</span><span aria-hidden="true">▾</span>
        </button>
        <div class="photo-upload-menu" id="meal-photo-menu" role="menu" aria-label="Meal photo options" ${mealPhotoMenuOpen ? "" : "hidden"}>
          <label class="photo-upload-option" role="menuitem" for="meal-photo-camera">📸 Take photo</label>
          <label class="photo-upload-option" role="menuitem" for="meal-photo">🖼️ Upload photo</label>
        </div>
        <input type="file" id="meal-photo-camera" accept="image/*" capture="environment" class="visually-hidden-file">
        <input type="file" id="meal-photo" accept="image/*" class="visually-hidden-file">
      </div>
      <p class="muted small">Tap Upload photo, then take a new photo or choose an existing picture from your photo library or Files.</p>
      ${mealPhoto ? `<img class="meal-photo-preview" src="${mealPhoto.dataUrl}" alt="Meal photograph preview">
        <p class="muted small">${esc(mealPhoto.fileName)} · stored downscaled in this browser for the test build (Phase 2: encrypted object storage).</p>` : ""}
      <button class="btn" id="assess-meal" ${mealPhoto && !(mealVision && mealVision.status === "loading") ? "" : "disabled"}>${mealVision && mealVision.status === "loading" ? "🤖 Identifying food…" : "🤖 Identify food &amp; autofill"}</button>
      <p class="muted small">Identification runs free, on your phone — an open CLIP vision model plus a trained Indian-food model (66 dishes: thukpa, momo, pizza, burger, popcorn…) in your browser, no paid API, and your photo never leaves the device. Below 60% confidence it says “Not sure” instead of guessing. First Assess downloads the model (~${FoodVision ? FoodVision.MODEL_DOWNLOAD_MB : 89} MB, one time, then cached; use Wi-Fi). Macros are approximate — edit portions/values if wrong.</p>
      ${mealVision && mealVision.status === "loading" ? `<div class="notice" style="margin-top:10px">🤖 ${esc(mealVision.message || "Loading the free in-browser vision model…")}${mealVision.progress ? ` ${mealVision.progress}%` : ""}</div>` : ""}
      ${mealVision && mealVision.status === "failed" ? `<div class="notice" style="margin-top:10px">⚠️ ${esc(mealVision.message)}</div>` : ""}
      ${mealVision && mealVision.status === "done" && mealVision.predictions && mealVision.predictions.length ? (() => { const top = mealVision.predictions[0]; const sure = top.score >= (FoodVision ? FoodVision.REJECT_THRESHOLD : 0.6); const label = id => { const f = MealAgent.FOODS.find(x => x.id === id); return f ? f.label : id; }; return `<div class="notice" style="margin-top:10px">
        ${sure ? `<strong>Identified: ${esc(label(top.id))}</strong>` : `<strong>🤔 Not sure — pick one</strong>`}
        <span class="pill info">${Math.round(top.score * 100)}% confidence${sure ? "" : " — below 60%, nothing autofilled"}</span><br>
        <span class="muted small">${sure ? "Not right? Tap the correct one:" : "Top guesses — tap the right one, or correct manually below. Nothing is logged until you approve."}</span>
        <div class="food-chips compact" style="margin-top:6px">${mealVision.predictions.slice(0, 3).map(p => `<span class="food-chip ${mealItems[p.id] ? "selected" : ""}"><button type="button" data-prediction="${p.id}">${esc(label(p.id).split(" (")[0])} · ${Math.round(p.score * 100)}%</button></span>`).join("")}</div>
        <p class="muted small" style="margin:6px 0 0">Indian-food model (66 dishes) + CLIP, on your phone — photo never leaves the device.</p>
      </div>`; })() : ""}
      ${modelLogPanelHtml()}
      ${a && a.needsConfirmation ? `<div class="notice" style="margin-top:10px">${esc(a.message)}</div>` : ""}
      ${a && !a.needsConfirmation ? `<div class="notice proposal-banner" style="margin-top:10px">
        <span class="pill info">⏳ Proposed meal entry — not logged yet</span><br>
        <strong>Agent estimate</strong> <span class="pill info">confidence: ${esc(a.confidence)}</span><br>
        <span class="muted small">${esc(a.estimateNote)}</span>
        <label>Carbs (g)</label><input type="number" id="meal-carbs-g" value="${a.macros.carbs}">
        <label>Protein (g)</label><input type="number" id="meal-protein-g" value="${a.macros.protein}">
        <label>Calories (kcal)</label><input type="number" id="meal-calories" value="${a.macros.calories}">
        <label>Fat (g)</label><input type="number" id="meal-fat" value="${a.macros.fat}">
        <label>Fibre (g)</label><input type="number" id="meal-fibre" value="${a.macros.fibre}">
        <label>Recommendation ${a.ideal ? "✅" : "⚠️"}</label>
        <textarea id="meal-recommendation" rows="3">${esc(a.recommendation)}</textarea>
        <p class="muted small">Edit anything above, then approve to log it — or reject the proposal and correct the items manually. Nothing is saved until you approve.</p>
        <button type="button" class="btn secondary" id="reject-meal-proposal">❌ Reject this proposal</button>
      </div>` : ""}
      <button type="button" class="btn secondary manual-toggle" id="meal-manual-toggle" aria-expanded="${manualOpen ? "true" : "false"}" aria-controls="manual-picker">
        <span>✏️ Correct manually${selected.length ? ` (${selected.length} selected)` : ""}</span>
        <span aria-hidden="true">${manualOpen ? "▾" : "▸"}</span>
      </button>
      ${manualOpen ? manualPickerHtml(selected) : ""}
    </div>
    <div class="card"><h2>Meal tracker</h2>
      <p class="muted">Log meals with the glucose peak after them — target: peaks below 200 mg/dL.</p>
      <label>Meal</label><input id="meal-name" placeholder="e.g. Lunch: dal, sabji, 1 roti"
        value="${selected.length ? esc("Meal: " + selected.map(id => MealAgent.FOODS.find(f => f.id === id).label.split(" (")[0].toLowerCase()).join(", ")) : ""}">
      <label>Carb level</label><select id="meal-carbs">
        ${["Light", "Moderate", "Heavy"].map(l => `<option ${a && !a.needsConfirmation && a.carbLevel === l ? "selected" : ""}>${l}</option>`).join("")}
      </select>
      <label>Glucose peak after (mg/dL, optional)</label><input id="meal-glucose" type="number" placeholder="e.g. 172">
      <button class="btn" id="add-meal">${a && !a.needsConfirmation ? "✅ Approve &amp; log meal" : "Add meal"}</button></div>
    <div class="card"><h2>Recent meals</h2>
      <ul class="list">${state.meals.map(m => `<li>
        ${m.photo ? `<img class="meal-thumb" src="${m.photo}" alt="Meal photo">` : ""}
        <strong>${esc(m.date)}</strong> · ${esc(m.name)}<br>
        <span class="muted">Carbs: ${esc(m.carbs)}${m.macros ? ` · ~${m.macros.carbs} g carbs · ~${m.macros.protein} g protein · ~${m.macros.calories} kcal` : ""}${m.glucoseAfter ? ` · Peak ${m.glucoseAfter} mg/dL ${m.glucoseAfter > 200 ? "⚠️ above 200" : "✅ within target"}` : ""}${m.note ? " · " + esc(m.note) : ""}</span>
        ${m.recommendation ? `<br><span class="meal-rec">🤖 ${esc(m.recommendation)}</span>` : ""}</li>`).join("")}</ul>
      <p class="muted small">Production: meals overlay the CGM glucose curve so cause and effect sit on one chart.</p></div>`;
  }

  function patientAccess() {
    const c = state.consent;
    return `<div class="card"><h2>Doctor access &amp; consent</h2>
      <p>Status: <span class="pill ${c.doctorAccess ? "stable" : "attention"}">${c.doctorAccess ? "Granted" : "Revoked"}</span></p>
      <p class="muted">Scope: ${esc(c.scope)}${c.grantedOn ? " · Granted on " + esc(c.grantedOn) : " · Not granted yet — doctors cannot see your record until you grant access"}</p>
      <p class="muted">You own your data. Revoking takes effect immediately — the doctor view is blocked on the next request.</p>
      ${c.doctorAccess
        ? `<button class="btn danger" id="revoke">Revoke doctor access</button>`
        : `<button class="btn" id="grant">Grant doctor access</button>`}</div>
    <div class="card"><h2>Audit log</h2>
      <ul class="list">${state.audit.map(a => `<li><strong>${esc(a.at)}</strong> · ${esc(a.who)} — ${esc(a.action)}</li>`).join("")}</ul></div>
    ${profile ? `<div class="card"><h2>My profile</h2>
      <p class="muted">${esc(profile.email)} · ${esc(profile.role)} · Age ${Profile.computeAge(profile.dob)}${profile.document && profile.document.name ? " · Onboarding file: " + esc(profile.document.name) + " (" + esc(profile.document.kind) + ")" : ""}</p>
      <label>First name</label><input id="pf-first" value="${esc(profile.firstName)}">
      <label>Last name</label><input id="pf-last" value="${esc(profile.lastName)}">
      <label>Date of birth</label><input id="pf-dob" type="date" max="${today()}" value="${esc(profile.dob)}">
      <p class="muted small">✅ Profile saved for ${esc(profile.email)} — signing in again on this browser goes straight to your dashboard.${profile.recoveredFromWorkspace && !profile.dob ? " We recovered your completed setup from your workspace; please re-add your date of birth above and save." : ""}</p>
      <p class="muted small" id="pf-msg"></p>
      <button class="btn" id="pf-save">Save profile</button>
      <div class="row" style="margin-top:10px">
        <button class="btn secondary" id="pf-export">⬇️ Download profile backup</button>
        <label class="btn secondary" style="cursor:pointer">⬆️ Restore profile backup<input type="file" id="pf-import" accept=".json,application/json" style="display:none"></label>
      </div>
      <p class="muted small">Keep the backup somewhere safe: if this browser ever clears site data (or you switch browsers), restoring it skips the one-time setup form. It contains your name, date of birth and role — treat it like a medical document.</p></div>` : ""}
    <div class="card"><h2>Test controls</h2>
      <button class="btn secondary" id="reset">${stateOwner === D.SEED_EMAIL ? "Reset seed data" : "Reset my workspace"}</button>
      <p class="muted small">Resets only this account's workspace — other users on this device are untouched.</p></div>`;
  }


  /* Wire edit/delete buttons (patient view only — doctor never gets them,
     and data.js refuses non-patient actors as a second lock). */
  function wireDeleteEdit() {
    const rerenderKeepScroll = () => { const y = window.scrollY; render(); window.scrollTo(0, y); };
    app.querySelectorAll("[data-edit-reading]").forEach(b => b.onclick = () => {
      const [parameterId, pointId] = b.dataset.editReading.split("|");
      editingReading = { parameterId, pointId }; deleteError = ""; rerenderKeepScroll();
    });
    app.querySelectorAll("[data-cancel-edit]").forEach(b => b.onclick = () => {
      editingReading = null; deleteError = ""; rerenderKeepScroll();
    });
    app.querySelectorAll("[data-save-reading]").forEach(b => b.onclick = () => {
      const [parameterId, pointId] = b.dataset.saveReading.split("|");
      const result = D.editReading(state, parameterId, pointId, {
        value: (document.getElementById("edit-reading-value") || {}).value,
        date: (document.getElementById("edit-reading-date") || {}).value
      }, role);
      if (!result.ok) { deleteError = result.error; rerenderKeepScroll(); return; }
      editingReading = null; deleteError = ""; saveCurrent(); rerenderKeepScroll();
    });
    app.querySelectorAll("[data-delete-reading]").forEach(b => b.onclick = () => {
      const [parameterId, pointId] = b.dataset.deleteReading.split("|");
      const param = state.parameters.find(p => p.id === parameterId);
      const pt = param && param.points.find(x => x.id === pointId);
      if (!pt) return;
      pendingDelete = { kind: "reading", parameterId, pointId,
        parameterName: param.name, unit: param.unit, value: pt.value, date: pt.date };
      deleteError = ""; render();
    });
    app.querySelectorAll("[data-delete-document]").forEach(b => b.onclick = () => {
      const doc = state.documents.find(x => x.id === b.dataset.deleteDocument);
      if (!doc) return;
      pendingDelete = { kind: "document", id: doc.id, name: doc.name, date: doc.date, docKind: doc.kind };
      deleteError = ""; render();
    });
    app.querySelectorAll("[data-delete-prescription]").forEach(b => b.onclick = () => {
      const rx = state.prescriptions.find(x => x.id === b.dataset.deletePrescription);
      if (!rx) return;
      pendingDelete = { kind: "prescription", id: rx.id, date: rx.date, doctor: rx.doctor, items: rx.items || [] };
      deleteError = ""; render();
    });
    app.querySelectorAll("[data-delete-record]").forEach(b => b.onclick = () => {
      const rec = state.records.find(x => x.id === b.dataset.deleteRecord);
      if (!rec) return;
      pendingDelete = { kind: "record", id: rec.id, title: rec.title, date: rec.date, type: rec.type, detail: rec.detail };
      deleteError = ""; render();
    });
    const cancelBtn = document.getElementById("delete-cancel");
    if (cancelBtn) cancelBtn.onclick = () => { pendingDelete = null; deleteError = ""; rerenderKeepScroll(); };
    const confirmBtn = document.getElementById("delete-confirm");
    if (confirmBtn) confirmBtn.onclick = () => {
      const d = pendingDelete;
      let result;
      if (d.kind === "reading") result = D.deleteReading(state, d.parameterId, d.pointId, role);
      else if (d.kind === "document") {
        const box = document.getElementById("delete-linked-readings");
        result = D.deleteDocument(state, d.id,
          { deleteLinkedReadings: box ? box.checked : false }, role);
      }
      else if (d.kind === "prescription") result = D.deletePrescription(state, d.id, role);
      else result = D.deleteRecord(state, d.id, role);
      if (!result.ok) { deleteError = result.error; render(); return; }
      pendingDelete = null; deleteError = ""; editingReading = null;
      saveCurrent(); rerenderKeepScroll();
    };
  }

  function renderPatient() {
    const tabs = [
      { id: "dashboard", label: "Dashboard", short: "Home", icon: "🏠" },
      { id: "records", label: "Records", short: "Records", icon: "🗂️" },
      { id: "reports", label: "Reports & upload", short: "Reports", icon: "📄" },
      { id: "meals", label: "Meals", short: "Meals", icon: "🍽️" },
      { id: "access", label: "Access & audit", short: "Access", icon: "🔐" }
    ];
    const body = { dashboard: patientDashboard, records: patientRecords, reports: patientReports, meals: patientMeals, access: patientAccess }[tab]() + deleteModalHtml();
    shell("Patient", tabs, body);
    wireDeleteEdit();

    const up = document.getElementById("upload");
    if (up) up.onchange = () => {
      if (!up.files.length) return;
      const chosen = up.files[0];
      const kind = (document.getElementById("upload-kind") || {}).value || "Test report";
      uploadReading = true; uploadError = ""; pendingUpload = null;
      render();
      Extract.readFile(chosen).then(result => {
        uploadReading = false;
        if (result.ok) {
          pendingUpload = {
            fileName: chosen.name, kind,
            extracted: result.extracted, reportDate: result.reportDate,
            isPrescription: result.isPrescription, debugText: result.debugText || "", rawText: result.rawText || ""
          };
          lastDebug = result.debugText || ""; debugCopied = "";
          uploadError = "";
        } else {
          // Rejected/unreadable: no record, no trend change.
          pendingUpload = null;
          uploadError = result.message;
          lastDebug = result.debugText || ""; debugCopied = "";
        }
        render();
      });
    };
    if (pendingUpload) {
      wireCopyDebug("up", pendingUpload.debugText);
      wireSecondReader("up", pendingUpload, () => {}, () => render());
    }
    wireCopyDebug("err", lastDebug);
    const checkedBox = document.getElementById("up-checked");
    if (checkedBox) checkedBox.onchange = () => {
      const c = document.getElementById("confirm-upload");
      if (c) c.disabled = !checkedBox.checked;
    };
    const confirm = document.getElementById("confirm-upload");
    if (confirm) confirm.onclick = () => {
      const decisions = readVerifyDecisions(pendingUpload.extracted, "up");
      const proposal = D.makeProposal("extracted-readings", pendingUpload.extracted, pendingUpload.fileName);
      D.approveProposal(proposal, decisions.approved); // edited payload = what patient approved
      if (!D.proposalCanWrite(proposal)) return;
      const verified = proposal.payload;
      const uploadDocId = "doc" + Date.now();
      addVerifiedValues(verified, uploadDocId, pendingUpload.fileName);
      state.documents.unshift({ id: uploadDocId, date: pendingUpload.reportDate || today(), kind: pendingUpload.kind, name: pendingUpload.fileName, storageKey: "test/" + pendingUpload.fileName, verified: true });
      state.records.unshift({ id: "rec" + Date.now(), docId: uploadDocId, date: pendingUpload.reportDate || today(), type: pendingUpload.kind === "Prescription" ? "Prescription" : "Lab report", title: "Uploaded " + pendingUpload.kind.toLowerCase() + " (verified)", detail: verified.length ? verified.map(e => e.label + " " + e.value + " " + e.unit).join(", ") : pendingUpload.fileName });
      audit("Patient", "Approved proposed " + pendingUpload.kind.toLowerCase() + " readings from " + pendingUpload.fileName + " (" + verified.length + " approved" + (decisions.rejected.length ? ", " + decisions.rejected.length + " rejected" : "") + ")");
      pendingUpload = null; uploadError = ""; saveCurrent(); tab = "dashboard"; render();
    };
    const cancel = document.getElementById("cancel-upload");
    if (cancel) cancel.onclick = () => {
      if (pendingUpload) { const pr = D.makeProposal("extracted-readings", pendingUpload.extracted, pendingUpload.fileName); D.rejectProposal(pr);
        audit("Patient", "Rejected proposed readings from " + pendingUpload.fileName + " — nothing added"); saveCurrent(); }
      pendingUpload = null; pendingDelete = null; editingReading = null; render(); };
    const manualToggle = document.getElementById("manual-toggle");
    if (manualToggle) manualToggle.onclick = () => { manualEntry = !manualEntry; render(); };
    const manualAdd = document.getElementById("manual-add");
    if (manualAdd) manualAdd.onclick = () => {
      const values = readManualValues("up");
      if (!values.length) { uploadError = "Enter at least one value (HbA1c or fasting glucose) for manual entry."; render(); return; }
      addVerifiedValues(values);
      state.records.unshift({ id: "rec" + Date.now(), date: values[0].date, type: "Manual entry", title: "Values entered manually (verified)", detail: values.map(e => e.label + " " + e.value + " " + e.unit).join(", ") });
      audit("Patient", "Added manually entered values");
      manualEntry = false; uploadError = ""; saveCurrent(); tab = "dashboard"; render();
    };
    const onMealPhotoChosen = (input) => () => {
      const file = input.files[0];
      if (!file) return;
      // Filename hints pre-select items (low confidence, user confirms).
      MealAgent.itemsFromFilename(file.name).forEach(it => { if (!mealItems[it.id]) mealItems[it.id] = it.portions; });
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          // Downscale to max 800px JPEG so localStorage stays within quota.
          const scale = Math.min(1, 800 / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          let dataUrl = canvas.toDataURL("image/jpeg", 0.72);
          if (dataUrl.length > 350000) dataUrl = canvas.toDataURL("image/jpeg", 0.5); // size guard
          mealPhoto = { dataUrl, fileName: file.name };
          mealAssessment = null; mealVision = null; pendingModelLogId = null; manualOpen = false; mealPhotoMenuOpen = false; mealSearch = "";
          render();
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    };
    ["meal-photo", "meal-photo-camera"].forEach(id => {
      const input = document.getElementById(id);
      if (input) input.onchange = onMealPhotoChosen(input);
    });
    /* "Upload photo" dropdown: toggle in place (no re-render, so the iOS
       camera/library picker triggered by the option labels is never
       disturbed), close on selection or outside tap. */
    const mealPhotoWrap = document.getElementById("meal-photo-upload-wrap");
    const mealPhotoToggle = document.getElementById("meal-photo-upload-toggle");
    const mealPhotoMenu = document.getElementById("meal-photo-menu");
    const setMealPhotoMenu = (open) => {
      mealPhotoMenuOpen = open;
      if (mealPhotoMenu) mealPhotoMenu.hidden = !open;
      if (mealPhotoToggle) mealPhotoToggle.setAttribute("aria-expanded", open ? "true" : "false");
    };
    if (mealPhotoToggle) mealPhotoToggle.onclick = (e) => {
      e.stopPropagation();
      setMealPhotoMenu(!mealPhotoMenuOpen);
    };
    if (mealPhotoMenu) mealPhotoMenu.querySelectorAll(".photo-upload-option").forEach(opt => {
      opt.addEventListener("click", () => setMealPhotoMenu(false));
    });
    document.onclick = (e) => {
      if (mealPhotoMenuOpen && mealPhotoWrap && !mealPhotoWrap.contains(e.target)) setMealPhotoMenu(false);
    };
    document.onkeydown = (e) => {
      if (e.key === "Escape" && mealPhotoMenuOpen) setMealPhotoMenu(false);
    };
    const rerenderKeepScroll = () => { const y = window.scrollY; render(); window.scrollTo(0, y); };
    const mealManualToggle = document.getElementById("meal-manual-toggle");
    if (mealManualToggle) mealManualToggle.onclick = () => { manualOpen = !manualOpen; rerenderKeepScroll(); };
    const foodSearch = document.getElementById("meal-food-search");
    if (foodSearch) foodSearch.oninput = () => {
      // Filter in place (no re-render) so the search box keeps focus on mobile.
      mealSearch = foodSearch.value;
      const q = mealSearch.trim().toLowerCase();
      let anyVisible = false;
      app.querySelectorAll(".food-group").forEach(group => {
        let groupVisible = false;
        group.querySelectorAll("[data-chip]").forEach(chip => {
          const show = !q || chip.dataset.search.includes(q);
          chip.style.display = show ? "" : "none";
          if (show) groupVisible = true;
        });
        group.style.display = groupVisible ? "" : "none";
        if (groupVisible) anyVisible = true;
      });
      const noResults = document.getElementById("food-no-results");
      if (noResults) {
        noResults.hidden = anyVisible;
        noResults.textContent = "No foods match \u201C" + mealSearch + "\u201D.";
      }
    };
    app.querySelectorAll("[data-food]").forEach(b => b.onclick = () => {
      const id = b.dataset.food;
      if (mealItems[id]) delete mealItems[id]; else mealItems[id] = 1;
      rerenderKeepScroll();
    });
    app.querySelectorAll("[data-step]").forEach(b => b.onclick = () => {
      const id = b.dataset.stepFood;
      const next = Math.min(10, Math.max(0.5, (mealItems[id] || 1) + parseFloat(b.dataset.step)));
      mealItems[id] = Math.round(next * 2) / 2;
      rerenderKeepScroll();
    });
    const assessBtn = document.getElementById("assess-meal");
    if (assessBtn) assessBtn.onclick = async () => {
      if (!mealPhoto || !FoodVision) return;
      mealVision = { status: "loading", progress: 0, message: "Loading the free in-browser vision model (first time ~" + FoodVision.MODEL_DOWNLOAD_MB + " MB, then cached)…" };
      mealAssessment = null;
      render();
      try {
        const predictions = await FoodVision.classifyPhoto(mealPhoto.dataUrl, (pct) => {
          if (mealVision && mealVision.status === "loading") {
            mealVision.progress = pct;
            mealVision.message = "Downloading the free vision model (one time, then cached)…";
            const btn = document.getElementById("assess-meal");
            if (btn) btn.textContent = "🤖 Identifying food… " + pct + "%";
          }
        });
        const top = predictions[0];
        const food = MealAgent.FOODS.find(f => f.id === top.id);
        mealVision = { status: "done", predictions, headLoaded: predictions.headLoaded !== false };
        if (ModelLog && stateOwner) {
          const entry = ModelLog.addEntry(stateOwner, ModelLog.makeEntry(predictions, {
            fileName: mealPhoto ? mealPhoto.fileName : "", headLoaded: mealVision.headLoaded }));
          pendingModelLogId = entry.id;
        }
        if (top.score >= FoodVision.REJECT_THRESHOLD && food) {
          /* Confident: autofill a PROPOSAL only — approve/edit/reject
             before anything is logged. */
          mealItems = { [top.id]: 1 };
          mealAssessment = MealAgent.assessMeal({
            items: [{ id: top.id, portions: 1 }],
            identified: { id: top.id, label: food.label, score: top.score, confidenceLabel: FoodVision.confidenceLabel(top.score) },
            predictions
          });
        } else {
          /* Below 0.60: no autofill, no proposal. Show top-3 + manual
             picker; tapping a guess creates the proposal. */
          mealItems = {};
          manualOpen = true;
          mealAssessment = { needsConfirmation: true,
            message: "Not sure about this photo (below 60% confidence), so nothing was autofilled or logged. Tap the correct guess above or pick items manually, then approve the proposal." };
        }
      } catch (err) {
        // Honest fallback: manual chips, never a fake identification.
        mealVision = { status: "failed", message: "The in-browser vision model couldn't load (offline or unsupported browser), so I can't identify this photo right now. Tap the items you can see below and I'll calculate the macros — or reconnect and tap Identify again." };
        if (ModelLog && stateOwner)
          ModelLog.failEntry(stateOwner, { fileName: mealPhoto ? mealPhoto.fileName : "" });
        pendingModelLogId = null;
        const items = Object.keys(mealItems).map(id => ({ id, portions: mealItems[id] }));
        mealAssessment = items.length ? MealAgent.assessMeal({ items, userConfirmed: true }) : MealAgent.assessMeal({ items: [] });
        if (MealAgent.shouldAutoExpandManual(mealVision, mealAssessment)) manualOpen = true;
      }
      render();
    };
    app.querySelectorAll("[data-prediction]").forEach(b => b.onclick = () => {
      const id = b.dataset.prediction;
      const pred = mealVision && mealVision.predictions.find(p => p.id === id);
      const food = MealAgent.FOODS.find(f => f.id === id);
      mealItems = { [id]: 1 };
      mealAssessment = MealAgent.assessMeal({
        items: [{ id, portions: 1 }],
        identified: pred ? { id, label: food.label, score: pred.score, confidenceLabel: FoodVision.confidenceLabel(pred.score) } : null,
        userConfirmed: true
      });
      render();
    });
    const downloadLog = (content, type, name) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([content], { type }));
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    const logExportJson = document.getElementById("model-log-export-json");
    if (logExportJson) logExportJson.onclick = () => {
      if (!ModelLog || !stateOwner) return;
      downloadLog(JSON.stringify(ModelLog.loadLog(stateOwner), null, 2),
        "application/json", "digi-medic-model-log.json");
    };
    const logExportCsv = document.getElementById("model-log-export-csv");
    if (logExportCsv) logExportCsv.onclick = () => {
      if (!ModelLog || !stateOwner) return;
      downloadLog(ModelLog.toCsv(ModelLog.loadLog(stateOwner)),
        "text/csv", "digi-medic-model-log.csv");
    };
    const logClear = document.getElementById("model-log-clear");
    if (logClear) logClear.onclick = () => {
      if (!ModelLog || !stateOwner) return;
      if (!window.confirm("Clear the model accuracy log on this phone? This cannot be undone.")) return;
      ModelLog.clearLog(stateOwner);
      pendingModelLogId = null;
      render();
    };
    const rejectMeal = document.getElementById("reject-meal-proposal");
    if (rejectMeal) rejectMeal.onclick = () => {
      const pr = D.makeProposal("meal-entry", mealAssessment, mealPhoto ? mealPhoto.fileName : "meal photo");
      D.rejectProposal(pr);
      if (ModelLog && stateOwner && pendingModelLogId)
        ModelLog.rejectEntry(stateOwner, pendingModelLogId);
      audit("Patient", "Rejected proposed meal entry — nothing logged"); saveCurrent();
      mealAssessment = null; mealVision = null; mealItems = {}; manualOpen = true; render();
    };
    const addMeal = document.getElementById("add-meal");
    if (addMeal) addMeal.onclick = () => {
      const name = document.getElementById("meal-name").value.trim();
      if (!name) return;
      const g = parseInt(document.getElementById("meal-glucose").value, 10);
      const num = id => { const el = document.getElementById(id); const v = el ? parseFloat(el.value) : NaN; return isNaN(v) ? null : Math.round(v); };
      const carbsG = num("meal-carbs-g");
      const macros = carbsG !== null ? {
        carbs: carbsG, protein: num("meal-protein-g") || 0, calories: num("meal-calories") || 0,
        fat: num("meal-fat") || 0, fibre: num("meal-fibre") || 0
      } : null;
      const recEl = document.getElementById("meal-recommendation");
      if (mealAssessment && !mealAssessment.needsConfirmation) {
        const pr = D.makeProposal("meal-entry", mealAssessment, mealPhoto ? mealPhoto.fileName : "meal photo");
        D.approveProposal(pr); // explicit Approve & log click, with edits read from fields below
        if (!D.proposalCanWrite(pr)) return;
      }
      state.meals.unshift({
        id: "m" + Date.now(), date: today(), name,
        carbs: document.getElementById("meal-carbs").value,
        glucoseAfter: isNaN(g) ? null : g, note: "",
        photo: mealPhoto ? mealPhoto.dataUrl : null,
        items: Object.keys(mealItems).map(id => ({ id, portions: mealItems[id] })),
        macros,
        identified: mealAssessment && mealAssessment.identified ? mealAssessment.identified : null,
        recommendation: recEl ? recEl.value.trim() : ""
      });
      audit("Patient", mealAssessment ? "Approved proposed meal entry and logged it" : "Logged meal");
      if (ModelLog && stateOwner && pendingModelLogId) {
        // Ground truth = dishes the patient finally approved/corrected.
        ModelLog.finalizeEntry(stateOwner, pendingModelLogId,
          Object.keys(mealItems).filter(id => mealItems[id] > 0));
        pendingModelLogId = null;
      }
      mealPhoto = null; mealPhotoMenuOpen = false; mealItems = {}; mealAssessment = null; mealVision = null; manualOpen = false; mealSearch = "";
      saveCurrent(); render();
    };
    const revoke = document.getElementById("revoke");
    if (revoke) revoke.onclick = () => { state.consent.doctorAccess = false; audit("Patient", "Revoked doctor access"); saveCurrent(); render(); };
    const grant = document.getElementById("grant");
    if (grant) grant.onclick = () => { state.consent.doctorAccess = true; state.consent.grantedOn = today(); audit("Patient", "Granted doctor access"); saveCurrent(); render(); };
    const pfSave = document.getElementById("pf-save");
    if (pfSave) pfSave.onclick = () => {
      const result = Profile.updateProfile(identity.email, {
        firstName: document.getElementById("pf-first").value,
        lastName: document.getElementById("pf-last").value,
        dob: document.getElementById("pf-dob").value
      });
      const msg = document.getElementById("pf-msg");
      if (!result.ok) { msg.textContent = Object.values(result.errors).join(" "); return; }
      profile = result.profile;
      state.patient.name = Profile.fullName(profile);
      state.patient.age = result.age;
      audit("Patient", "Updated profile details");
      profileSavedMessage = "Profile saved for " + identity.email + ".";
      saveCurrent(); render();
    };
    const pfExport = document.getElementById("pf-export");
    if (pfExport) pfExport.onclick = () => {
      const backup = Profile.exportBackup(identity.email);
      if (!backup) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([backup], { type: "application/json" }));
      a.download = "digi-medic-profile-backup.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    const pfImport = document.getElementById("pf-import");
    if (pfImport) pfImport.onchange = () => {
      if (!pfImport.files.length) return;
      pfImport.files[0].text().then(text => {
        const result = Profile.importBackup(text, identity.email);
        const msg = document.getElementById("pf-msg");
        if (!result.ok) { if (msg) msg.textContent = Object.values(result.errors).join(" "); return; }
        profile = result.profile;
        profileSavedMessage = "Profile backup restored for " + identity.email + " — no setup form needed.";
        render();
      });
    };
    const reset = document.getElementById("reset");
    if (reset) reset.onclick = () => { state = D.resetState(stateOwner, { seed: stateOwner === D.SEED_EMAIL, name: profile ? Profile.fullName(profile) : undefined, age: profile ? Profile.computeAge(profile.dob) : undefined }); pendingUpload = null; render(); };
  }

  function renderDoctor() {
    const tabs = [
      { id: "patients", label: "Patients", short: "Patients", icon: "🧑‍🤝‍🧑" },
      { id: "record", label: "Patient record", short: "Record", icon: "🗂️" }
    ];
    const list = patientList();
    const current = list.find(x => x.email === selectedPatient) || list[0];
    if (current && stateOwner !== current.email) openWorkspace(current.email, { seed: current.seed });
    let body = "";
    if (tab === "patients") {
      body = `<div class="card"><h2>Patient list (${list.length})</h2>
        <ul class="list">${list.map(entry => {
          const s = entry.state;
          if (!s.consent.doctorAccess) return `<li><strong>${esc(s.patient.name)}</strong>${s.patient.age ? ", " + s.patient.age : ""}${entry.seed ? ' <span class="pill info">seed demo</span>' : ""}
            <span class="pill attention">🔒 No consent</span><br>
            <span class="muted">This patient has not granted doctor access, so their record is blocked.</span></li>`;
          const tr = D.triage(s);
          return `<li><strong>${esc(s.patient.name)}</strong>${s.patient.age ? ", " + s.patient.age : ""}${s.patient.condition ? " · " + esc(s.patient.condition) : ""}${entry.seed ? ' <span class="pill info">seed demo</span>' : ""}
            <span class="pill ${tr.status === "Stable" ? "stable" : "attention"}">${tr.status}</span><br>
            <span class="muted">${tr.reasons.map(esc).join(" · ")}</span><br>
            <button class="btn secondary" data-open-patient="${esc(entry.email)}" style="margin-top:8px">Open record</button></li>`;
        }).join("")}</ul>
        <p class="muted small">Categorisation is rules-based with reasons shown — never a black-box label. Test phase: this list shows patients who registered on this device, plus the seed demo patient. Patients on other devices appear once the Phase 2 backend (Supabase, free tier) connects everyone.</p></div>`;
    } else if (!current || !current.state.consent.doctorAccess) {
      body = `<div class="card"><h2>🔒 No patient access</h2>
        <p class="muted">The selected patient has not granted (or has revoked) consent. Under the Digi Medic model, doctor access exists only under an active, patient-granted consent — there is nothing to show here.</p>
        <p class="muted small">Test tip: sign in as that Patient → Access &amp; audit → Grant doctor access, then return.</p></div>`;
    } else {
      const summary = D.agentSummary(state);
      body = `<div class="card"><h2>Historical summary — ${esc(state.patient.name)}</h2>
        <ul class="list">${summary.map(s => `<li>${esc(s)}</li>`).join("")}</ul>
        <p class="muted small">Auto-summary on record open (mock agent). Clinician judgement governs treatment.</p></div>
      <div class="grid">${state.parameters.map(p => trendCard(p, false)).join("")}</div>
      <p class="muted small">Records are patient-owned: the doctor view is read-only. Only the patient can edit or delete readings, reports and prescriptions.</p>
      <div class="card"><h2>Test results</h2>
        <ul class="list">${state.documents.filter(d => d.kind === "Test report").map(d => `<li><strong>${esc(d.name)}</strong><br><span class="muted">${esc(d.date)} · ${d.verified ? "Verified values" : "Pending verification"}</span></li>`).join("") || '<li class="muted">No test reports yet.</li>'}</ul></div>
      <div class="card"><h2>Prescriptions</h2>
        <ul class="list">${state.prescriptions.map(rx => `<li><strong>${esc(rx.date)}</strong> · ${esc(rx.doctor)}<br>${rx.items.map(esc).join("<br>")}<br><span class="muted">${esc(rx.note)}</span></li>`).join("") || '<li class="muted">No prescriptions yet.</li>'}</ul></div>`;
    }
    shell(profile ? "Doctor — " + Profile.fullName(profile) : "Doctor (build-phase test account)", tabs, body);
    app.querySelectorAll("[data-open-patient]").forEach(b => b.onclick = () => {
      selectedPatient = b.dataset.openPatient;
      const entry = patientList().find(x => x.email === selectedPatient);
      openWorkspace(selectedPatient, { seed: entry && entry.seed });
      tab = "record";
      audit("Doctor" + (profile ? " (" + Profile.fullName(profile) + ")" : " (test)"), "Opened patient record");
      render();
    });
  }

  /* ---------- agent chatbot (bottom-right, all signed-in views) ---------- */
  function renderChat() {
    let root = document.getElementById("chat-root");
    if (!root) { root = document.createElement("div"); root.id = "chat-root"; document.body.appendChild(root); }
    if (!role || !state || needsOnboarding()) { root.innerHTML = ""; return; }
    if (!chatMessages.length) {
      chatMessages.push({ from: "agent", text: "Hi, I'm the Digi Medic test agent. I read the data in this app and answer from it, with a Sources list citing the exact records I used. If no record matches, I say so — I never invent values. Ask me about glucose, HbA1c, meals, peaks, or the next test." });
    }
    const chips = Agent.suggestions(role, state);
    root.innerHTML = `
      ${chatOpen ? `
      <section class="chat-panel" aria-label="Digi Medic agent chat">
        <div class="chat-head"><div><strong>🤖 Digi Medic agent</strong><div class="small">Reads your app data · test agent, seed data</div></div>
          <button class="chat-close" id="chat-close" aria-label="Close chat">✕</button></div>
        <div class="chat-msgs" id="chat-msgs">
          ${chatMessages.map(m => `<div class="chat-msg ${m.from}">${esc(m.text).replace(/\n/g, "<br>")}${m.citations && m.citations.length ? `<div class="chat-sources"><strong>Sources</strong><ol>${m.citations.map(c => `<li>${esc(c.type)}${c.date ? " · " + esc(c.date) : ""}${c.label ? " · " + esc(c.label) : ""}${c.value ? " · " + esc(c.value) : ""}${c.source ? `<br><span class="chat-source-line">${esc(c.source)}</span>` : ""}</li>`).join("")}</ol></div>` : ""}</div>`).join("")}
        </div>
        <div class="chat-chips">${chips.map(c => `<button class="chip" data-q="${esc(c)}">${esc(c)}</button>`).join("")}</div>
        <form class="chat-form" id="chat-form">
          <input id="chat-input" type="text" placeholder="Ask about your data…" autocomplete="off" aria-label="Ask the agent">
          <button class="btn" type="submit">Send</button>
        </form>
        <p class="chat-disclaimer">${esc(Agent.DISCLAIMER)}</p>
      </section>` : ""}
      <button class="chat-fab" id="chat-fab" aria-label="${chatOpen ? "Close" : "Open"} agent chat">${chatOpen ? "✕" : "🤖"}</button>`;
    const fab = document.getElementById("chat-fab");
    fab.onclick = () => { chatOpen = !chatOpen; renderChat(); const i = document.getElementById("chat-input"); if (i) i.focus(); };
    const close = document.getElementById("chat-close");
    if (close) close.onclick = () => { chatOpen = false; renderChat(); };
    const msgs = document.getElementById("chat-msgs");
    if (msgs) msgs.scrollTop = msgs.scrollHeight;
    const ask = q => {
      if (!q.trim()) return;
      chatMessages.push({ from: "user", text: q.trim() });
      const reply = Agent.answerWithCitations ? Agent.answerWithCitations(state, role, q) : { text: Agent.answer(state, role, q), citations: [] };
      chatMessages.push({ from: "agent", text: reply.text, citations: reply.citations });
      renderChat();
      const i = document.getElementById("chat-input"); if (i) i.focus();
    };
    root.querySelectorAll("[data-q]").forEach(b => b.onclick = () => ask(b.dataset.q));
    const form = document.getElementById("chat-form");
    if (form) form.onsubmit = e => { e.preventDefault(); ask(document.getElementById("chat-input").value); };
  }

  function render() {
    if (!identity) { signIn(); renderChat(); return; }
    if (needsOnboarding()) { renderOnboarding(); renderChat(); return; }
    if (role === "patient") renderPatient(); else renderDoctor();
    renderChat();
  }
  render();
})();
