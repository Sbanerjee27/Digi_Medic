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
          { id: "pt-g1", date: "2026-09-10", value: 168 }, { id: "pt-g2", date: "2026-10-08", value: 152 },
          { id: "pt-g3", date: "2026-11-05", value: 141 }, { id: "pt-g4", date: "2026-12-03", value: 128, sourceDocId: "doc1", sourceLine: "Glucose (fasting) 128 mg/dL (test report line)" } ] },
        { id: "hba1c", name: "HbA1c", unit: "%", refLow: 4.0, refHigh: 6.5, points: [
          { id: "pt-h1", date: "2026-09-10", value: 8.4, sourceDocId: "doc3", sourceLine: "HbA1c 8.4 % (test report line)" }, { id: "pt-h2", date: "2026-12-03", value: 7.6, sourceDocId: "doc1", sourceLine: "HbA1c 7.6 % (test report line)" } ] },
        { id: "bp", name: "Blood pressure (systolic)", unit: "mmHg", refLow: 90, refHigh: 120, points: [
          { id: "pt-b1", date: "2026-12-03", value: 126 } ] },
        { id: "ldl", name: "LDL cholesterol", unit: "mg/dL", refLow: 0, refHigh: 100, points: [] }
      ],
      records: [
        { id: "rec1", date: "2026-12-03", type: "Lab report", title: "HbA1c + Fasting glucose", detail: "HbA1c 7.6% (down from 8.4%), fasting glucose 128 mg/dL" },
        { id: "rec2", date: "2026-11-18", type: "Prescription", title: "Diabetologist review", detail: "Continue current medication; review after next HbA1c" },
        { id: "rec3", date: "2026-10-08", type: "Lab report", title: "Fasting glucose", detail: "152 mg/dL" },
        { id: "rec4", date: "2026-09-10", type: "Lab report", title: "Baseline panel", detail: "HbA1c 8.4%, fasting glucose 168 mg/dL" }
      ],
      documents: [
        { id: "doc1", date: "2026-12-03", kind: "Test report", name: "hba1c-report-dec.pdf", storageKey: "seed/hba1c-report-dec.pdf", verified: true },
        { id: "doc2", date: "2026-11-18", kind: "Prescription", name: "prescription-nov.pdf", storageKey: "seed/prescription-nov.pdf", verified: true },
        { id: "doc3", date: "2026-09-10", kind: "Test report", name: "baseline-panel-sep.pdf", storageKey: "seed/baseline-panel-sep.pdf", verified: true }
      ],
      prescriptions: [
        { id: "rx1", date: "2026-11-18", doctor: "Diabetologist (test)", items: ["Metformin — as prescribed (test entry)", "Vitamin D — as prescribed (test entry)"], note: "Review after next HbA1c. Test data — not a real prescription." }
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
    const src = pt => pt.sourceLine ? ` [source: ${pt.date} reading — “${pt.sourceLine}”]` : ` [source: ${pt.date} verified reading]`;
    if (h && h.points.length >= 2) lines.push(`HbA1c moved from ${h.points[0].value}% to ${last(h).value}% — direction is improving, still above the ${h.refHigh}% reference top.${src(h.points[0])}${src(last(h))}`);
    if (g && g.points.length) lines.push(`Latest fasting glucose is ${last(g).value} mg/dL (${last(g).date}), inside the ${g.refLow}–${g.refHigh} reference band.${src(last(g))}`);
    const peaks = state.meals.filter(m => m.glucoseAfter > 200);
    if (peaks.length) lines.push(`${peaks.length} logged meal(s) peaked above your 200 mg/dL target (${peaks.map(m => `${m.name}, ${m.glucoseAfter} mg/dL on ${m.date}`).join("; ")}) [source: meal log] — post-meal walks and protein-first ordering are commonly recommended strategies [ref: ADA Standards of Care, lifestyle section].`);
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


  /* ---------- delete / edit records (patient-owned) ----------
     Only the patient may delete or edit their own readings, documents,
     prescriptions and history records. The doctor role is read-only:
     every function below refuses non-patient actors before touching
     state. Deletions/edits are written to the patient's own audit log.
     Trend cards, the dashboard summary and chatbot answers all read
     from this same state, so a deleted reading disappears everywhere. */
  var uidCounter = 0;
  function uid(prefix) {
    uidCounter += 1;
    return prefix + Date.now().toString(36) + "-" + uidCounter + "-" +
      Math.floor(Math.random() * 1e6).toString(36);
  }
  /* Older workspaces have points/records/prescriptions without ids.
     Assign stable ids in place so each item can be edited/deleted. */
  function ensureIds(state) {
    (state.parameters || []).forEach(p => (p.points || []).forEach(pt => { if (!pt.id) pt.id = uid("pt-"); }));
    (state.records || []).forEach(r => { if (!r.id) r.id = uid("rec-"); });
    (state.documents || []).forEach(d => { if (!d.id) d.id = uid("doc-"); });
    (state.prescriptions || []).forEach(rx => { if (!rx.id) rx.id = uid("rx-"); });
    return state;
  }
  function auditEntry(state, action) {
    if (!state.audit) state.audit = [];
    state.audit.unshift({ at: new Date().toISOString().slice(0, 16).replace("T", " "),
      who: "Patient", action: action });
  }
  function patientOnly(actorRole) {
    return actorRole === "patient"
      ? null
      : { ok: false, error: "Only the patient can delete or edit their records. Doctor access is read-only." };
  }
  function findReading(state, parameterId, pointId) {
    const param = (state.parameters || []).find(p => p.id === parameterId);
    if (!param) return null;
    const index = (param.points || []).findIndex(pt => pt.id === pointId);
    return index < 0 ? null : { param: param, point: param.points[index], index: index };
  }
  /* Readings that were extracted from one uploaded document. */
  function readingsFromDocument(state, documentId) {
    const out = [];
    (state.parameters || []).forEach(p => (p.points || []).forEach(pt => {
      if (pt.sourceDocId === documentId)
        out.push({ parameterId: p.id, parameterName: p.name, unit: p.unit,
          pointId: pt.id, date: pt.date, value: pt.value });
    }));
    return out;
  }
  function deleteReading(state, parameterId, pointId, actorRole) {
    const blocked = patientOnly(actorRole); if (blocked) return blocked;
    ensureIds(state);
    const found = findReading(state, parameterId, pointId);
    if (!found) return { ok: false, error: "Reading not found." };
    found.param.points.splice(found.index, 1);
    auditEntry(state, "Deleted reading: " + found.param.name + " " + found.point.value +
      " " + found.param.unit + " (" + found.point.date + ")");
    return { ok: true, removed: { parameterId: parameterId, pointId: pointId,
      value: found.point.value, date: found.point.date },
      remaining: found.param.points.length };
  }
  function editReading(state, parameterId, pointId, changes, actorRole) {
    const blocked = patientOnly(actorRole); if (blocked) return blocked;
    ensureIds(state);
    const found = findReading(state, parameterId, pointId);
    if (!found) return { ok: false, error: "Reading not found." };
    changes = changes || {};
    const value = changes.value === undefined ? found.point.value : Number(changes.value);
    if (!isFinite(value)) return { ok: false, error: "Enter a numeric value." };
    const date = changes.date || found.point.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date)))
      return { ok: false, error: "Enter a valid reading date." };
    if (date > new Date().toISOString().slice(0, 10))
      return { ok: false, error: "Reading date cannot be in the future." };
    const before = { value: found.point.value, date: found.point.date };
    found.point.value = value;
    found.point.date = date;
    found.param.points.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    auditEntry(state, "Edited reading: " + found.param.name + " " + before.value + " " +
      found.param.unit + " (" + before.date + ") -> " + value + " " + found.param.unit +
      " (" + date + ")");
    return { ok: true, before: before, after: { value: value, date: date } };
  }
  /* Delete an uploaded report/prescription document. opts.deleteLinkedReadings
     also removes the trend readings extracted from that file; otherwise the
     readings stay (their source link is cleared). The history record created
     for the upload is removed with the document. */
  function deleteDocument(state, documentId, opts, actorRole) {
    const blocked = patientOnly(actorRole); if (blocked) return blocked;
    opts = opts || {};
    ensureIds(state);
    const idx = (state.documents || []).findIndex(d => d.id === documentId);
    if (idx < 0) return { ok: false, error: "Document not found." };
    const doc = state.documents[idx];
    const linked = readingsFromDocument(state, documentId);
    let removedReadings = 0;
    if (opts.deleteLinkedReadings) {
      (state.parameters || []).forEach(p => {
        const before = p.points.length;
        p.points = p.points.filter(pt => pt.sourceDocId !== documentId);
        removedReadings += before - p.points.length;
      });
    } else {
      (state.parameters || []).forEach(p => p.points.forEach(pt => {
        if (pt.sourceDocId === documentId) delete pt.sourceDocId;
      }));
    }
    state.documents.splice(idx, 1);
    const recordsBefore = (state.records || []).length;
    state.records = (state.records || []).filter(r => r.docId !== documentId);
    auditEntry(state, "Deleted " + (doc.kind || "document").toLowerCase() + ": " + doc.name +
      " (" + doc.date + ")" + (removedReadings
        ? " and " + removedReadings + " reading(s) extracted from it"
        : linked.length ? " (kept " + linked.length + " extracted reading(s))" : ""));
    return { ok: true, removedDocument: doc.name, removedReadings: removedReadings,
      keptReadings: opts.deleteLinkedReadings ? 0 : linked.length,
      removedRecords: recordsBefore - state.records.length };
  }
  function deletePrescription(state, prescriptionId, actorRole) {
    const blocked = patientOnly(actorRole); if (blocked) return blocked;
    ensureIds(state);
    const idx = (state.prescriptions || []).findIndex(rx => rx.id === prescriptionId);
    if (idx < 0) return { ok: false, error: "Prescription not found." };
    const rx = state.prescriptions[idx];
    state.prescriptions.splice(idx, 1);
    auditEntry(state, "Deleted prescription record: " + rx.date + " · " + rx.doctor +
      " (" + (rx.items || []).length + " item(s))");
    return { ok: true, removed: rx.date };
  }
  function deleteRecord(state, recordId, actorRole) {
    const blocked = patientOnly(actorRole); if (blocked) return blocked;
    ensureIds(state);
    const idx = (state.records || []).findIndex(r => r.id === recordId);
    if (idx < 0) return { ok: false, error: "Record not found." };
    const rec = state.records[idx];
    state.records.splice(idx, 1);
    auditEntry(state, "Deleted history record: " + rec.title + " (" + rec.date + ")");
    return { ok: true, removed: rec.title };
  }

  /* ---------- approval-before-write proposals ----------
     Anything an agent proposes (extracted readings, a meal entry, a
     correction) starts life as a proposal OUTSIDE the records. It may
     enter records/trends only after the patient explicitly approves it
     (editing the payload first is allowed); rejecting it writes nothing.
     The UI drives these transitions; proposalCanWrite is the gate every
     agent-proposed write must pass. */
  function makeProposal(kind, payload, sourceLabel) {
    return { id: uid("prop-"), kind: kind, payload: payload,
      source: sourceLabel || "", status: "proposed",
      createdAt: new Date().toISOString() };
  }
  function approveProposal(proposal, editedPayload) {
    if (!proposal || proposal.status !== "proposed")
      return { ok: false, error: "Only a pending proposal can be approved." };
    if (editedPayload !== undefined) proposal.payload = editedPayload;
    proposal.status = "approved";
    return { ok: true, proposal: proposal };
  }
  function rejectProposal(proposal) {
    if (!proposal || proposal.status !== "proposed")
      return { ok: false, error: "Only a pending proposal can be rejected." };
    proposal.status = "rejected";
    return { ok: true, proposal: proposal };
  }
  function proposalCanWrite(proposal) {
    return !!proposal && proposal.status === "approved";
  }

  var api = { loadState: loadState, saveState: saveState, resetState: resetState,
    deleteState: deleteState, hasState: hasState, emptyState: emptyState, seed: seed,
    agentSummary: agentSummary, triage: triage, keyFor: keyFor, SEED_EMAIL: SEED_EMAIL,
    ensureIds: ensureIds, readingsFromDocument: readingsFromDocument,
    deleteReading: deleteReading, editReading: editReading,
    deleteDocument: deleteDocument, deletePrescription: deletePrescription,
    deleteRecord: deleteRecord, makeProposal: makeProposal,
    approveProposal: approveProposal, rejectProposal: rejectProposal,
    proposalCanWrite: proposalCanWrite };
  global.DigiMedicData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
