/* Digi Medic — data layer
   TEST BUILD: seed data only, stored in browser localStorage.
   Swap points for production (see README + PRODUCT-PLAN.md):
   - loadState/saveState  -> Supabase Postgres (structured observations) + RLS
   - documents[].storageKey -> encrypted object storage (S3-compatible) signed URLs
   - mockExtract()        -> OCR + LLM extraction service with human verification
   - agentSummary()       -> grounded agent (tools for numbers, RAG for guidelines)
   - auth (app.js)        -> OIDC (Google/Apple) + passkey, invite-only, MFA for doctor
*/
(function () {
  const KEY = "digi-medic-test-v1";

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

  function loadState() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* fall through to seed */ }
    const s = seed();
    saveState(s);
    return s;
  }
  function saveState(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  function resetState() { const s = seed(); saveState(s); return s; }

  /* Mock extraction: in production this is OCR + structured extraction.
     Values NEVER enter trends until the patient confirms them. */
  function mockExtract(fileName) {
    const lower = (fileName || "").toLowerCase();
    if (lower.includes("lipid") || lower.includes("chol")) {
      return [{ parameterId: "ldl", label: "LDL cholesterol", value: 118, unit: "mg/dL" }];
    }
    if (lower.includes("bp") || lower.includes("pressure")) {
      return [{ parameterId: "bp", label: "Blood pressure (systolic)", value: 122, unit: "mmHg" }];
    }
    return [
      { parameterId: "hba1c", label: "HbA1c", value: 7.2, unit: "%" },
      { parameterId: "glucose", label: "Glucose (fasting)", value: 121, unit: "mg/dL" }
    ];
  }

  /* Mock agent summary: grounded style. Numbers come from state (exact),
     guidance is general with reference placeholders. No diagnosis, no doses. */
  function agentSummary(state) {
    const g = state.parameters.find(p => p.id === "glucose");
    const h = state.parameters.find(p => p.id === "hba1c");
    const last = a => a.points[a.points.length - 1];
    const lines = [];
    if (h.points.length >= 2) lines.push(`HbA1c moved from ${h.points[0].value}% to ${last(h).value}% — direction is improving, still above the ${h.refHigh}% reference top.`);
    if (g.points.length) lines.push(`Latest fasting glucose is ${last(g).value} mg/dL (${last(g).date}), inside the ${g.refLow}–${g.refHigh} reference band.`);
    const peaks = state.meals.filter(m => m.glucoseAfter > 200);
    if (peaks.length) lines.push(`${peaks.length} logged meal(s) peaked above your 200 mg/dL target — post-meal walks and protein-first ordering are commonly recommended strategies [ref: ADA Standards of Care, lifestyle section].`);
    lines.push(`Next scheduled test: ${state.nextTest.name} on ${state.nextTest.date}.`);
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

  window.DigiMedicData = { loadState, saveState, resetState, mockExtract, agentSummary, triage };
})();
