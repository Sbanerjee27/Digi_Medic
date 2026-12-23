/* Digi Medic — data layer (multi-user, test phase).
   Each signed-in user's workspace (records, trends, meals, consent, audit)
   is stored separately in browser localStorage, keyed by their email, so
   multiple users on the same device never see each other's data. The seed
   workspace belongs to the labelled test entry only; new Google users get
   their own empty workspace plus whatever they upload at onboarding.
   SECURITY NOTE: this is still a public-repo, browser-only test build —
   localStorage is not secure storage. Do not enter real medical data until
   the Phase 2 backend (Supabase free tier: Postgres + RLS + encrypted
   object storage) and a private repo are in place. Cross-device sync and
   a doctor seeing patients who registered on other devices also arrive
   with that backend; the per-user keying here is the same shape.
   Swap points for production (see README + PRODUCT-PLAN.md):
   - loadState/saveState  -> Supabase Postgres (structured observations) + RLS
   - documents[].storageKey -> encrypted object storage (S3-compatible) signed URLs
   - extract.js readFile()-> OCR + LLM extraction service with human verification
   - agentSummary()       -> grounded agent (tools for numbers, RAG for guidelines)
   - auth (app.js)        -> OIDC (Google/Apple) + passkey, MFA for doctor
*/
(function (global) {
  "use strict";
  var LEGACY_KEY = "digi-medic-test-v1"; // pre-multi-user shared seed state
  var USER_PREFIX = "digi-medic-user-v1:";
  var SEED_EMAIL = "test-patient@digimedic.test";

  function normEmail(email) { return String(email || "").trim().toLowerCase(); }
  function keyFor(email) { return USER_PREFIX + normEmail(email); }
  function store(storage) { return storage || global.localStorage; }



  function seed() {
    return {
      version: 1,
      consent: { doctorAccess: true, scope: "Reports, prescriptions, trends, meals", grantedOn: "2026-12-23" },
      patient: { name: "Suro (test patient)", age: 29, condition: "Type 2 diabetes — test profile", doctor: "Dr. Buddy (build-phase test account)" },
      nextTest: { name: "HbA1c + Lipid profile", date: "2027-01-15", lab: "Test Diagnostics Lab" },
      parameters: [
        { id: "glucose", name: "Glucose (fasting)", unit: "mg/dL", refLow: 70, refHigh: 130, points: [
          { date: "2026-09-10", value: 168 }, { date: "2026-10-08", value: 152 },
          { date: "2026-11-05", value: 141 }, { date: "2026-12-03", value: 128 } ] },
        { id: "hba1c", name: "HbA1c", unit: "%", refLow: 4.0, refHigh: 6.5, points: [
          { date: "2026-09-10", value: 8.4 }, { date: "2026-12-03", value: 7.6 } ] },
        { id: "bp", name: "Blood pressure (systolic)", unit: "mmHg", refLow: 90, refHigh: 120, points: [
          { date: "2026-12-03", value: 126 } ] },
        { id: "ldl", name: "LDL cholesterol", unit: "mg/dL", refLow: 0, refHigh: 100, points: [] }
      ],
      records: [
        { date: "2026-12-03", type: "Lab report", title: "HbA1c + Fasting glucose", detail: "HbA1c 7.6% (down from 8.4%), fasting glucose 128 mg/dL" },
        { date: "2026-11-18", type: "Prescription", title: "Diabetologist review", detail: "Continue current medication; review after next HbA1c" },
        { date: "2026-10-08", type: "Lab report", title: "Fasting glucose", detail: "152 mg/dL" },
        { date: "2026-09-10", type: "Lab report", title: "Baseline panel", detail: "HbA1c 8.4%, fasting glucose 168 mg/dL" }
      ],
      documents: [
        { id: "doc1", date: "2026-12-03", kind: "Test report", name: "hba1c-report-dec.pdf", storageKey: "seed/hba1c-report-dec.pdf", verified: true },
        { id: "doc2", date: "2026-11-18", kind: "Prescription", name: "prescription-nov.pdf", storageKey: "seed/prescription-nov.pdf", verified: true },
        { id: "doc3", date: "2026-09-10", kind: "Test report", name: "baseline-panel-sep.pdf", storageKey: "seed/baseline-panel-sep.pdf", verified: true }
      ],
      prescriptions: [
        { date: "2026-11-18", doctor: "Diabetologist (test)", items: ["Metformin — as prescribed (test entry)", "Vitamin D — as prescribed (test entry)"], note: "Review after next HbA1c. Test data — not a real prescription." }
      ],
      meals: [
        { id: "m1", date: "2026-12-22", name: "Lunch: rice + sabji", carbs: "Moderate", glucoseAfter: 231, note: "Peak above 200 target", macros: { carbs: 55, protein: 7, calories: 360, fat: 7, fibre: 5 }, recommendation: "Not ideal as-is: carb load on the higher side (~55 g); low protein (~7 g). Add a protein anchor and walk 10–15 minutes after." },
        { id: "m2", date: "2026-12-22", name: "Dinner: roti + dal", carbs: "Light", glucoseAfter: 183, note: "Within target", macros: { carbs: 35, protein: 12, calories: 250, fat: 5, fibre: 10 }, recommendation: "Looks balanced for your peaks-below-200 target." }
      ],
      audit: [
        { at: "2026-12-23 08:15", who: "Patient", action: "Granted doctor access (test)" },
        { at: "2026-12-23 08:16", who: "Doctor (test)", action: "Viewed patient summary" }
      ]
    };
  }

  /* A brand-new user's own workspace: empty, no seed values, doctor access
     OFF until the patient explicitly grants it. */
  function emptyState(name, age) {
    return {
      version: 2,
      consent: { doctorAccess: false, scope: "Reports, prescriptions, trends, meals", grantedOn: null },
      patient: { name: name || "New patient", age: age || null, condition: "", doctor: "Not assigned yet" },
      nextTest: null,
      parameters: [
        { id: "glucose", name: "Glucose (fasting)", unit: "mg/dL", refLow: 70, refHigh: 130, points: [] },
        { id: "hba1c", name: "HbA1c", unit: "%", refLow: 4.0, refHigh: 6.5, points: [] },
        { id: "bp", name: "Blood pressure (systolic)", unit: "mmHg", refLow: 90, refHigh: 120, points: [] },
        { id: "ldl", name: "LDL cholesterol", unit: "mg/dL", refLow: 0, refHigh: 100, points: [] }
      ],
      records: [], documents: [], prescriptions: [], meals: [], audit: []
    };
  }

  /* Load one user's workspace. opts: {seed:boolean, name, age, storage}.
     Seed workspace (test entry) migrates the legacy shared state so the
     demo data suro already added survives; real users never inherit it. */
  function loadState(email, opts) {
    opts = opts || {};
    var s = store(opts.storage);
    try {
      var raw = s.getItem(keyFor(email));
      if (raw) return JSON.parse(raw);
      if (opts.seed) {
        var legacy = s.getItem(LEGACY_KEY);
        if (legacy) { var migrated = JSON.parse(legacy); saveState(migrated, email, opts.storage); return migrated; }
      }
    } catch (e) { /* fall through to fresh workspace */ }
    var fresh = opts.seed ? seed() : emptyState(opts.name, opts.age);
    saveState(fresh, email, opts.storage);
    return fresh;
  }
  function hasState(email, storage) {
    try { return !!store(storage).getItem(keyFor(email)); } catch (e) { return false; }
  }
  function saveState(state, email, storage) {
    try { store(storage).setItem(keyFor(email), JSON.stringify(state)); } catch (e) {}
  }
  function resetState(email, opts) {
    opts = opts || {};
    var s = opts.seed ? seed() : emptyState(opts.name, opts.age);
    saveState(s, email, opts.storage);
    return s;
  }
  function deleteState(email, storage) {
    try { store(storage).removeItem(keyFor(email)); } catch (e) {}
  }

  /* Mock agent summary: grounded style. Numbers come from state (exact),
     guidance is general with reference placeholders. No diagnosis, no doses. */
  function agentSummary(state) {
    const g = state.parameters.find(p => p.id === "glucose");
    const h = state.parameters.find(p => p.id === "hba1c");
    const last = a => a.points[a.points.length - 1];
    const lines = [];
    if (h && h.points.length >= 2) lines.push(`HbA1c moved from ${h.points[0].value}% to ${last(h).value}% — direction is improving, still above the ${h.refHigh}% reference top.`);
    if (g && g.points.length) lines.push(`Latest fasting glucose is ${last(g).value} mg/dL (${last(g).date}), inside the ${g.refLow}–${g.refHigh} reference band.`);
    const peaks = state.meals.filter(m => m.glucoseAfter > 200);
    if (peaks.length) lines.push(`${peaks.length} logged meal(s) peaked above your 200 mg/dL target — post-meal walks and protein-first ordering are commonly recommended strategies [ref: ADA Standards of Care, lifestyle section].`);
    lines.push(state.nextTest ? `Next scheduled test: ${state.nextTest.name} on ${state.nextTest.date}.` : "No next test scheduled yet — upload a report to start your trends.");
    return lines;
  }

  function triage(state) {
    const reasons = [];
    state.parameters.forEach(p => {
      if (!p.points.length) { reasons.push(`${p.name}: no data yet`); return; }
      const v = p.points[p.points.length - 1].value;
      if (v > p.refHigh) reasons.push(`${p.name} ${v} ${p.unit} above reference (${p.refLow}–${p.refHigh})`);
    });
    const attention = reasons.some(r => r.includes("above reference"));
    return { status: attention ? "Attention needed" : "Stable", reasons: reasons.length ? reasons : ["All measured parameters within reference"] };
  }

  var api = { loadState: loadState, saveState: saveState, resetState: resetState,
    deleteState: deleteState, hasState: hasState, emptyState: emptyState, seed: seed,
    agentSummary: agentSummary, triage: triage, keyFor: keyFor, SEED_EMAIL: SEED_EMAIL };
  global.DigiMedicData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
