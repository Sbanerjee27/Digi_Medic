/* Digi Medic — test build UI. Seed data only. See README for production swap points. */
(function () {
  const D = window.DigiMedicData;
  const Auth = window.DigiMedicAuth;
  const Agent = window.DigiMedicAgent;
  const Profile = window.DigiMedicProfile;
  const MealAgent = window.DigiMedicMealAgent;
  const Config = window.DigiMedicConfig || { GOOGLE_CLIENT_ID: "", ALLOWLIST: { patient: [], doctor: [] } };
  let state = D.loadState();
  let session = Auth.loadSession(); // Google session or null
  let role = session ? session.role : null; // "patient" | "doctor"
  let tab = role === "doctor" ? "patients" : "dashboard";
  let pendingUpload = null; // {fileName, extracted:[...]}
  let signInError = "";
  let identity = session ? { email: session.email, role: session.role } : null; // who is signed in (Google or test)
  let profile = identity ? Profile.getProfile(identity.email) : null;
  let onboarding = null; // {fileName, fileKind, extracted} while completing first-time setup
  let onboardingError = "";
  let mealPhoto = null; // {dataUrl, fileName}
  let mealItems = {}; // foodId -> portions (user-confirmed from photo)
  let mealAssessment = null; // MealAgent.assessMeal result (editable autofill)
  let chatOpen = false;
  let chatMessages = []; // {from:"user"|"agent", text}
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
    const googleReady = !!Config.GOOGLE_CLIENT_ID;
    app.innerHTML = `
    <div class="signin">
      <div class="card" style="text-align:center">
        <div style="font-size:44px">🩺</div>
        <h1 style="margin:6px 0">Digi Medic</h1>
        <p class="muted">Your medical records, visualised.<br>Patient-owned. Doctor access by consent.</p>
        <div class="banner">🧪 <strong>Test build — seed data only.</strong> Do not enter real medical data yet.</div>
        ${signInError ? `<div class="banner error-banner" role="alert">${esc(signInError)}</div>` : ""}
        <div id="google-signin" class="google-signin"></div>
        ${googleReady
          ? `<p class="muted small">Sign in with your invited Gmail account. Invite-only: one patient, one doctor.</p>`
          : `<div class="notice" style="text-align:left"><strong>Google sign-in is built and ready to activate.</strong><br>
             It needs a free Google OAuth Client ID (one-time, ~5 minutes): follow
             <strong>SETUP-GOOGLE-SIGNIN.md</strong> in the repo, paste the Client ID into
             <code>config.js</code>, and the real “Sign in with Google” button appears here.
             Until then, use the test entry below.</div>`}
        <p class="muted small">Apple / email-passkey sign-in and doctor MFA arrive with the Phase 2 backend (Supabase Auth).</p>
        <hr class="divider">
        <p class="muted small"><strong>Test entry</strong> (no account needed, seed data):</p>
        <div class="row" style="justify-content:center">
          <button class="btn secondary" id="enter-patient">Enter as Patient (test)</button>
          <button class="btn secondary" id="enter-doctor">Enter as Doctor (test)</button>
          <button class="btn secondary" id="enter-new-user">Test as new user (onboarding)</button>
        </div>
        <p class="muted small">New Gmail with no Digi Medic profile? After Google sign-in you land on a one-time setup page: first name, last name, date of birth, and a prescription or test-results upload. “Test as new user” simulates that without a second Gmail.</p>
      </div>
    </div>`;
    document.getElementById("enter-patient").onclick = () => {
      role = "patient"; tab = "dashboard";
      identity = { email: "test-patient@digimedic.test", role };
      profile = Profile.getProfile(identity.email); // returning test patient: straight to dashboard
      audit("Patient", "Signed in (test entry)"); render();
    };
    document.getElementById("enter-doctor").onclick = () => {
      role = "doctor"; tab = "patients";
      identity = { email: "test-doctor@digimedic.test", role };
      profile = Profile.getProfile(identity.email);
      audit("Doctor (test)", "Signed in (test entry)"); render();
    };
    document.getElementById("enter-new-user").onclick = () => {
      // Simulate a brand-new Gmail: wipe any earlier simulated profile so
      // onboarding runs from scratch every time suro tests it.
      identity = { email: "new.user@digimedic.test", role: "patient" };
      Profile.deleteProfile(identity.email);
      profile = null; role = "patient"; tab = "dashboard"; onboarding = null; onboardingError = "";
      audit("Patient", "Signed in as simulated new user (test)");
      render();
    };
    if (googleReady) {
      const mount = () => Auth.renderGoogleButton(document.getElementById("google-signin"), Config,
        s => { session = s; role = s.role; tab = role === "doctor" ? "patients" : "dashboard"; signInError = "";
               identity = { email: s.email, role: s.role };
               profile = Profile.getProfile(s.email); // null -> onboarding landing page before dashboard
               onboarding = null; onboardingError = "";
               audit(role === "doctor" ? "Doctor" : "Patient", "Signed in with Google (" + s.email + ")"); render(); },
        msg => { signInError = msg; render(); });
      if (!mount()) { // GIS script may still be loading
        let tries = 0;
        const iv = setInterval(() => { if (mount() || ++tries > 20) clearInterval(iv); }, 250);
      }
    }
  }

  function shell(title, tabs, body) {
    const userChip = session
      ? `<span class="user-chip">${session.picture ? `<img src="${esc(session.picture)}" alt="" referrerpolicy="no-referrer">` : ""}<span>${esc(session.name)}<br><small>${esc(session.email)} · ${esc(session.role)}</small></span></span>`
      : `<span class="user-chip"><span>Test entry<br><small>${esc(role)} · seed data</small></span></span>`;
    app.innerHTML = `
    <header class="topbar"><div><h1>🩺 Digi Medic</h1><div class="sub">${esc(title)} · test build, seed data</div></div>
      <div class="row">${userChip}<button class="btn secondary" id="signout">Sign out</button></div></header>
    <main class="wrap">
      <div class="banner">🧪 Test mode — fictional seed data. Not for real medical records yet.</div>
      <nav class="tabs">${tabs.map(t => `<button data-tab="${t.id}" class="${tab === t.id ? "active" : ""}">${t.label}</button>`).join("")}</nav>
      ${body}
    </main>`;
    document.getElementById("signout").onclick = () => {
      audit(role === "doctor" ? "Doctor" : "Patient", "Signed out");
      Auth.clearSession(); session = null; role = null; identity = null; profile = null; onboarding = null;
      mealPhoto = null; mealItems = {}; mealAssessment = null;
      chatOpen = false; chatMessages = []; render();
    };
    app.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
  }


  /* ---------- new-user onboarding landing page ---------- */
  function needsOnboarding() {
    // Google sign-in (or simulated new user) with no profile for that Gmail.
    // Plain test entry as Patient/Doctor skips onboarding (returning seed user).
    return !!(identity && !profile && (session || identity.email === "new.user@digimedic.test"));
  }

  function renderOnboarding() {
    const isDoctor = role === "doctor";
    const nameParts = session && session.name ? session.name.trim().split(/\s+/) : [];
    const extracted = onboarding && onboarding.extracted ? onboarding.extracted : [];
    app.innerHTML = `
    <div class="signin" style="max-width:560px">
      <div class="card">
        <div style="font-size:40px;text-align:center">🩺</div>
        <h1 style="text-align:center;margin:6px 0">Welcome to Digi Medic</h1>
        <p class="muted" style="text-align:center">First time here${identity ? " with <strong>" + esc(identity.email) + "</strong>" : ""} — one quick setup, then your ${isDoctor ? "doctor" : ""} dashboard.</p>
        <div class="banner">🧪 <strong>Test build.</strong> Details and files stay in this browser only (localStorage). Do not enter real medical data yet.</div>
        ${onboardingError ? `<div class="banner error-banner" role="alert">${esc(onboardingError)}</div>` : ""}
        <label>First name *</label>
        <input id="ob-first" autocomplete="given-name" value="${esc(nameParts[0] || "")}" placeholder="e.g. Surajit">
        <label>Last name *</label>
        <input id="ob-last" autocomplete="family-name" value="${esc(nameParts.slice(1).join(" ") || "")}" placeholder="e.g. Banerjee">
        <label>Date of birth *</label>
        <input id="ob-dob" type="date" max="${today()}">
        <p class="muted small" id="ob-age"></p>
        <label>${isDoctor ? "Prescription or test results (sample for verification) *" : "Prescription OR test results *"}</label>
        <select id="ob-kind"><option>Test report</option><option>Prescription</option></select>
        <input type="file" id="ob-file" accept=".pdf,image/*">
        <p class="muted small">PDF or image, at least one file. Values are extracted (mock in test build) and you verify them before anything enters your trends.</p>
        ${onboarding && onboarding.fileName ? `<div class="notice"><strong>${esc(onboarding.fileName)}</strong> selected.
          ${extracted.length ? "<br>Extracted values to verify:" + extracted.map((e, i) =>
            `<label>${esc(e.label)} (${esc(e.unit)})</label><input type="number" step="any" id="ob-verify-${i}" value="${e.value}">`).join("") : ""}</div>` : ""}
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
    const file = document.getElementById("ob-file");
    file.onchange = () => {
      if (!file.files.length) return;
      onboarding = {
        fileName: file.files[0].name,
        fileKind: document.getElementById("ob-kind").value,
        extracted: D.mockExtract(file.files[0].name)
      };
      onboardingError = "";
      // keep typed values across re-render
      const keep = { first: document.getElementById("ob-first").value, last: document.getElementById("ob-last").value, dob: dob.value };
      renderOnboarding();
      document.getElementById("ob-first").value = keep.first;
      document.getElementById("ob-last").value = keep.last;
      document.getElementById("ob-dob").value = keep.dob;
      document.getElementById("ob-dob").dispatchEvent(new Event("change"));
    };
    document.getElementById("ob-signout").onclick = () => {
      Auth.clearSession(); session = null; role = null; identity = null; profile = null; onboarding = null; render();
    };
    document.getElementById("ob-submit").onclick = () => {
      const input = {
        firstName: document.getElementById("ob-first").value,
        lastName: document.getElementById("ob-last").value,
        dob: dob.value,
        fileName: onboarding ? onboarding.fileName : "",
        fileKind: document.getElementById("ob-kind").value
      };
      const result = Profile.createProfile(identity.email, role, input);
      if (!result.ok) {
        onboardingError = Object.values(result.errors).join(" ");
        const keep = { first: input.firstName, last: input.lastName, dob: input.dob };
        renderOnboarding();
        document.getElementById("ob-first").value = keep.first;
        document.getElementById("ob-last").value = keep.last;
        document.getElementById("ob-dob").value = keep.dob;
        return;
      }
      profile = result.profile;
      // Verified extracted values enter trends; document + record are filed.
      (onboarding.extracted || []).forEach((e, i) => {
        const el = document.getElementById("ob-verify-" + i);
        const v = el ? parseFloat(el.value) : e.value;
        const param = state.parameters.find(x => x.id === e.parameterId);
        if (param && !isNaN(v) && role === "patient") param.points.push({ date: today(), value: v });
      });
      state.documents.unshift({ id: "doc" + Date.now(), date: today(), kind: input.fileKind, name: input.fileName, storageKey: "test/onboarding/" + input.fileName, verified: true });
      state.records.unshift({ date: today(), type: input.fileKind, title: "Onboarding upload (verified)", detail: input.fileName });
      if (role === "patient") {
        state.patient.name = Profile.fullName(profile);
        state.patient.age = result.age;
      }
      audit(role === "doctor" ? "Doctor" : "Patient", "Completed onboarding profile (" + identity.email + ")");
      D.saveState(state);
      onboarding = null; onboardingError = "";
      tab = role === "doctor" ? "patients" : "dashboard";
      render();
    };
  }

  function patientDashboard() {
    const summary = D.agentSummary(state);
    return `
    <div class="card"><h2>Namaste, ${esc(profile ? Profile.fullName(profile) : state.patient.name)}</h2>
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
    const a = mealAssessment;
    const selected = Object.keys(mealItems).filter(id => mealItems[id] > 0);
    return `<div class="card"><h2>📷 Meal photo agent</h2>
      <p class="muted">Add a photograph of your meal. The agent autofills carbs/protein and writes a recommendation if the meal is not ideal for your peaks-below-200 target.</p>
      <label>Meal photograph</label>
      <input type="file" id="meal-photo" accept="image/*" capture="environment">
      ${mealPhoto ? `<img class="meal-photo-preview" src="${mealPhoto.dataUrl}" alt="Meal photograph preview">
        <p class="muted small">${esc(mealPhoto.fileName)} · stored downscaled in this browser for the test build (Phase 2: encrypted object storage).</p>` : ""}
      <label>Confirm what's in the photo (tap items, set portions)</label>
      <div class="food-chips">
        ${MealAgent.FOODS.map(f => `<span class="food-chip ${mealItems[f.id] ? "selected" : ""}">
          <button type="button" data-food="${f.id}">${esc(f.label)}</button>
          ${mealItems[f.id] ? `<input type="number" min="0.5" step="0.5" value="${mealItems[f.id]}" data-portions="${f.id}" aria-label="Portions of ${esc(f.label)}">` : ""}
        </span>`).join("")}
      </div>
      <p class="muted small">Honest test-build note: no vision model is connected yet, so the agent calculates from the items <em>you</em> confirm — it never fakes recognising food from pixels. A real vision model plugs into the same autofill in Phase 2.</p>
      <button class="btn" id="assess-meal" ${mealPhoto ? "" : "disabled"}>🤖 Assess meal &amp; autofill</button>
      ${a && a.needsConfirmation ? `<div class="notice" style="margin-top:10px">${esc(a.message)}</div>` : ""}
      ${a && !a.needsConfirmation ? `<div class="notice" style="margin-top:10px">
        <strong>Agent estimate</strong> <span class="pill info">confidence: ${esc(a.confidence)}</span><br>
        <span class="muted small">${esc(a.estimateNote)}</span>
        <label>Carbs (g)</label><input type="number" id="meal-carbs-g" value="${a.macros.carbs}">
        <label>Protein (g)</label><input type="number" id="meal-protein-g" value="${a.macros.protein}">
        <label>Calories (kcal)</label><input type="number" id="meal-calories" value="${a.macros.calories}">
        <label>Fat (g)</label><input type="number" id="meal-fat" value="${a.macros.fat}">
        <label>Fibre (g)</label><input type="number" id="meal-fibre" value="${a.macros.fibre}">
        <label>Recommendation ${a.ideal ? "✅" : "⚠️"}</label>
        <textarea id="meal-recommendation" rows="3">${esc(a.recommendation)}</textarea>
      </div>` : ""}
    </div>
    <div class="card"><h2>Meal tracker</h2>
      <p class="muted">Log meals with the glucose peak after them — target: peaks below 200 mg/dL.</p>
      <label>Meal</label><input id="meal-name" placeholder="e.g. Lunch: dal, sabji, 1 roti"
        value="${selected.length ? esc("Meal: " + selected.map(id => MealAgent.FOODS.find(f => f.id === id).label.split(" (")[0].toLowerCase()).join(", ")) : ""}">
      <label>Carb level</label><select id="meal-carbs">
        ${["Light", "Moderate", "Heavy"].map(l => `<option ${a && !a.needsConfirmation && a.carbLevel === l ? "selected" : ""}>${l}</option>`).join("")}
      </select>
      <label>Glucose peak after (mg/dL, optional)</label><input id="meal-glucose" type="number" placeholder="e.g. 172">
      <button class="btn" id="add-meal">Add meal</button></div>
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
      <p class="muted">Scope: ${esc(c.scope)} · Granted on ${esc(c.grantedOn)}</p>
      <p class="muted">You own your data. Revoking takes effect immediately — the doctor view is blocked on the next request.</p>
      ${c.doctorAccess
        ? `<button class="btn danger" id="revoke">Revoke doctor access</button>`
        : `<button class="btn" id="grant">Grant doctor access</button>`}</div>
    <div class="card"><h2>Audit log</h2>
      <ul class="list">${state.audit.map(a => `<li><strong>${esc(a.at)}</strong> · ${esc(a.who)} — ${esc(a.action)}</li>`).join("")}</ul></div>
    ${profile ? `<div class="card"><h2>My profile</h2>
      <p class="muted">${esc(profile.email)} · Age ${Profile.computeAge(profile.dob)} · Onboarding file: ${esc(profile.document.name)} (${esc(profile.document.kind)})</p>
      <label>First name</label><input id="pf-first" value="${esc(profile.firstName)}">
      <label>Last name</label><input id="pf-last" value="${esc(profile.lastName)}">
      <label>Date of birth</label><input id="pf-dob" type="date" max="${today()}" value="${esc(profile.dob)}">
      <p class="muted small" id="pf-msg"></p>
      <button class="btn" id="pf-save">Save profile</button></div>` : ""}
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
    const mealPhotoInput = document.getElementById("meal-photo");
    if (mealPhotoInput) mealPhotoInput.onchange = () => {
      const file = mealPhotoInput.files[0];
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
          mealAssessment = null;
          render();
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    };
    app.querySelectorAll("[data-food]").forEach(b => b.onclick = () => {
      const id = b.dataset.food;
      if (mealItems[id]) delete mealItems[id]; else mealItems[id] = 1;
      render();
    });
    app.querySelectorAll("[data-portions]").forEach(inp => inp.onchange = () => {
      mealItems[inp.dataset.portions] = Math.max(0.5, parseFloat(inp.value) || 1);
    });
    const assessBtn = document.getElementById("assess-meal");
    if (assessBtn) assessBtn.onclick = () => {
      const items = Object.keys(mealItems).map(id => ({ id, portions: mealItems[id] }));
      mealAssessment = MealAgent.assessMeal({
        items, fileName: mealPhoto ? mealPhoto.fileName : "", userConfirmed: items.length > 0
      });
      render();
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
      state.meals.unshift({
        id: "m" + Date.now(), date: today(), name,
        carbs: document.getElementById("meal-carbs").value,
        glucoseAfter: isNaN(g) ? null : g, note: "",
        photo: mealPhoto ? mealPhoto.dataUrl : null,
        items: Object.keys(mealItems).map(id => ({ id, portions: mealItems[id] })),
        macros,
        recommendation: recEl ? recEl.value.trim() : ""
      });
      audit("Patient", mealPhoto ? "Logged meal with photo (agent-assessed)" : "Logged meal");
      mealPhoto = null; mealItems = {}; mealAssessment = null;
      D.saveState(state); render();
    };
    const revoke = document.getElementById("revoke");
    if (revoke) revoke.onclick = () => { state.consent.doctorAccess = false; audit("Patient", "Revoked doctor access"); D.saveState(state); render(); };
    const grant = document.getElementById("grant");
    if (grant) grant.onclick = () => { state.consent.doctorAccess = true; state.consent.grantedOn = today(); audit("Patient", "Granted doctor access"); D.saveState(state); render(); };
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
      D.saveState(state); render();
    };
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

  /* ---------- agent chatbot (bottom-right, all signed-in views) ---------- */
  function renderChat() {
    let root = document.getElementById("chat-root");
    if (!root) { root = document.createElement("div"); root.id = "chat-root"; document.body.appendChild(root); }
    if (!role || needsOnboarding()) { root.innerHTML = ""; return; }
    if (!chatMessages.length) {
      chatMessages.push({ from: "agent", text: "Hi, I'm the Digi Medic test agent. I read the data in this app and answer from it, citing values and dates. Ask me about glucose, HbA1c, meals, peaks, or the next test." });
    }
    const chips = Agent.suggestions(role, state);
    root.innerHTML = `
      ${chatOpen ? `
      <section class="chat-panel" aria-label="Digi Medic agent chat">
        <div class="chat-head"><div><strong>🤖 Digi Medic agent</strong><div class="small">Reads your app data · test agent, seed data</div></div>
          <button class="chat-close" id="chat-close" aria-label="Close chat">✕</button></div>
        <div class="chat-msgs" id="chat-msgs">
          ${chatMessages.map(m => `<div class="chat-msg ${m.from}">${esc(m.text).replace(/\n/g, "<br>")}</div>`).join("")}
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
      chatMessages.push({ from: "agent", text: Agent.answer(state, role, q) });
      renderChat();
      const i = document.getElementById("chat-input"); if (i) i.focus();
    };
    root.querySelectorAll("[data-q]").forEach(b => b.onclick = () => ask(b.dataset.q));
    const form = document.getElementById("chat-form");
    if (form) form.onsubmit = e => { e.preventDefault(); ask(document.getElementById("chat-input").value); };
  }

  function render() {
    if (!role) { signIn(); renderChat(); return; }
    if (needsOnboarding()) { renderOnboarding(); renderChat(); return; }
    if (role === "patient") renderPatient(); else renderDoctor();
    renderChat();
  }
  render();
})();
