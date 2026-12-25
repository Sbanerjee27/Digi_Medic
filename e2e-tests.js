/* Digi Medic — end-to-end scenario tests (data-layer journeys + static UI checks).
   Run: node e2e-tests.js
   These simulate full user journeys through the same modules the browser UI
   calls (profile, data, extract, extract-qa, meal-agent, food-vision, agent,
   auth). Browser-only behaviour (Google sign-in popup, WASM model execution
   on a real phone, camera capture) cannot run here and is listed as manual
   device checks in TEST-RESULTS-2026-12-23.md — never faked as passed. */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const Profile = require("./profile.js");
const Data = require("./data.js");
const Extract = require("./extract.js");
const ExtractQa = require("./extract-qa.js");
const Meal = require("./meal-agent.js");
const FoodVision = require("./food-vision.js");
const Agent = require("./agent.js");
const Auth = require("./auth.js");
const ModelLog = require("./model-log.js");

let passed = 0, failed = 0;
const results = [];
function scenario(area, name, fn) {
  try { fn(); passed++; results.push({ area, name, status: "PASS" }); console.log("✓ [" + area + "] " + name); }
  catch (e) { failed++; results.push({ area, name, status: "FAIL", error: e.message }); console.log("✗ [" + area + "] " + name + " — " + e.message); }
}
function memStorage() {
  const map = {};
  return { getItem: k => (k in map ? map[k] : null), setItem: (k, v) => { map[k] = String(v); }, removeItem: k => { delete map[k]; } };
}
const NOW = new Date("2026-12-23T15:00:00");
const LAB_TEXT = [
  "Sample Collected : 02/Nov/2026  Report Generated : 02/Nov/2026",
  "Hba1c (Glycosylated Hemoglobin) 5.40 % 4.2 - 5.7",
  "Average Estimated Glucose 108.20 mg/dl",
  "Glucose, Fasting 91.2 mg/dl 70 - 100",
  "Creatinine 0.71 mg/dl",
  "TSH 3.21 mIU/L",
  "Interpretation: High values of HbA1c may be caused due to iron deficiency, vitamin B12 deficiency.",
  "Impaired fasting glucose(Prediabetes) : 100 - 126 mg/dl"
].join("\n");
/* Mirror of app.js addVerifiedValues (UI wiring itself is static-checked below). */
function addVerified(state, values, sourceDocId) {
  values.forEach((e, i) => {
    let param = state.parameters.find(x => x.id === e.parameterId);
    if (!param) {
      const cat = Extract.PARAMETERS.find(x => x.id === e.parameterId) || {};
      param = { id: e.parameterId, name: e.label, unit: e.unit, refLow: cat.refLow || 0, refHigh: cat.refHigh || 0, points: [] };
      state.parameters.push(param);
    }
    const pt = { id: "pt-e2e-" + e.parameterId + "-" + i, date: e.date, value: e.value };
    if (sourceDocId) pt.sourceDocId = sourceDocId;
    param.points.push(pt);
    param.points.sort((a, b) => a.date < b.date ? -1 : 1);
  });
}

/* ---------- Journey 1: new patient, onboarding -> upload -> trends -> chat ---------- */
scenario("Onboarding", "new patient: profile created, empty workspace, doctor access off", () => {
  const store = memStorage();
  assert.strictEqual(Profile.routeFor("patient.e2e@example.com", store), "onboarding");
  const r = Profile.createProfile("patient.e2e@example.com", "patient",
    { firstName: "Test", lastName: "Patient", dob: "1995-03-02", fileName: "report.pdf", fileKind: "Test report" }, store, NOW);
  assert.strictEqual(r.ok, true);
  const ws = Data.loadState("patient.e2e@example.com", { storage: store, name: "Test Patient", age: r.age });
  assert.strictEqual(ws.consent.doctorAccess, false);
  assert.ok(ws.parameters.every(p => p.points.length === 0));
  assert.strictEqual(ws.documents.length + ws.records.length + ws.meals.length, 0);
});
scenario("Onboarding", "patient without upload/manual values is blocked; doctor may skip upload", () => {
  const store = memStorage();
  assert.strictEqual(Profile.createProfile("p2@example.com", "patient",
    { firstName: "P", lastName: "Two", dob: "1990-01-01" }, store, NOW).ok, false);
  assert.strictEqual(Profile.createProfile("d2@example.com", "doctor",
    { firstName: "D", lastName: "Two", dob: "1985-05-05" }, store, NOW).ok, true);
});
scenario("Onboarding", "returning user routes straight to dashboard with data intact", () => {
  const store = memStorage();
  Profile.createProfile("ret.e2e@example.com", "patient",
    { firstName: "Re", lastName: "Turn", dob: "1992-02-02", fileName: "rx.pdf" }, store, NOW);
  const ws = Data.loadState("ret.e2e@example.com", { storage: store });
  ws.records.push({ id: "r1", date: "2026-12-23", type: "Lab report", title: "x", detail: "y" });
  Data.saveState(ws, "ret.e2e@example.com", store);
  assert.strictEqual(Profile.routeFor("ret.e2e@example.com", store), "dashboard");
  assert.strictEqual(Data.loadState("ret.e2e@example.com", { storage: store }).records.length, 1);
});
scenario("Report upload", "lab report journey: extract -> verify values -> trends + document + record", () => {
  const store = memStorage();
  const ws = Data.loadState("journey@example.com", { storage: store });
  const r = Extract.parseMedicalText(LAB_TEXT, { fileName: "report.pdf" });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.reportDate, "2026-11-02");
  addVerified(ws, r.extracted, "doc-e2e-1");
  ws.documents.unshift({ id: "doc-e2e-1", date: r.reportDate, kind: "Test report", name: "report.pdf", verified: true });
  ws.records.unshift({ id: "rec-e2e-1", docId: "doc-e2e-1", date: r.reportDate, type: "Lab report", title: "Uploaded test report (verified)", detail: "x" });
  Data.saveState(ws, "journey@example.com", store);
  const back = Data.loadState("journey@example.com", { storage: store });
  assert.strictEqual(back.parameters.find(p => p.id === "hba1c").points[0].value, 5.4);
  assert.strictEqual(back.parameters.find(p => p.id === "glucose").points[0].value, 91.2);
  assert.strictEqual(Data.readingsFromDocument(back, "doc-e2e-1").length, r.extracted.length);
  const ans = Agent.answer(back, "patient", "Latest HbA1c?");
  assert.ok(ans.includes("5.4"), ans);
});
scenario("Report upload", "B12/range regression: interpretation prose never populates values", () => {
  const r = Extract.parseMedicalText(LAB_TEXT);
  const byId = Object.fromEntries(r.extracted.map(e => [e.parameterId, e.value]));
  assert.strictEqual(byId.hba1c, 5.4);       // not 12 from "vitamin B12"
  assert.strictEqual(byId.glucose, 91.2);    // not 100 from impaired range
  assert.strictEqual(Extract.parseMedicalText(
    "High values of HbA1c may be caused due to iron deficiency, vitamin B12 deficiency").extracted.length, 0);
});
scenario("Report upload", "wrong file rejected with exact message, nothing recorded", () => {
  const r = Extract.parseMedicalText("Tax Invoice\nTotal 1300\nThank you for shopping");
  assert.strictEqual(r.ok, false);
  assert.ok(r.message.startsWith("The file uploaded doesn't have medical details"));
  assert.strictEqual(r.extracted.length, 0);
});
scenario("Report upload", "date parsing: report formats incl. 02/Nov/2026, day-first", () => {
  assert.strictEqual(Extract.parseDateIn("Report Generated : 02/Nov/2026"), "2026-11-02");
  assert.strictEqual(Extract.parseDateIn("Sample Collection Date: 15-01-2027"), "2027-01-15");
  assert.strictEqual(Extract.parseDateIn("Reported on 3 Dec 2026"), "2026-12-03");
});
scenario("Report upload", "second-reader validation: agreement, disagreement flag, hallucination rejected", () => {
  assert.deepStrictEqual(ExtractQa.relevantLines(LAB_TEXT, "hba1c"),
    ["Hba1c (Glycosylated Hemoglobin) 5.40 % 4.2 - 5.7"]);
  const good = ExtractQa.validateQaAnswer("hba1c", "5. 40 %", 0.46, LAB_TEXT, Extract.PARAMETERS);
  assert.strictEqual(good.ok, true);
  assert.strictEqual(ExtractQa.validateQaAnswer("hba1c", "12", 0.9, LAB_TEXT, Extract.PARAMETERS).ok, false);
  assert.strictEqual(ExtractQa.validateQaAnswer("hba1c", "9.9 %", 0.9, LAB_TEXT, Extract.PARAMETERS).ok, false);
  const parser = Extract.parseMedicalText(LAB_TEXT).extracted;
  assert.strictEqual(ExtractQa.combineWithParser(parser, [good.result]).agreed, 1);
  const flagged = ExtractQa.combineWithParser(parser, [{ ...good.result, value: 4.2 }]);
  assert.strictEqual(flagged.disagreed, 1);
  assert.strictEqual(flagged.items.find(e => e.parameterId === "hba1c").value, 5.4);
});
scenario("Manual entry", "manual values enter trends only as typed, labelled manual", () => {
  const ws = Data.emptyState("M", 30);
  addVerified(ws, [
    { parameterId: "hba1c", label: "HbA1c", value: 7.6, unit: "%", date: "2026-12-03", snippet: "" },
    { parameterId: "glucose", label: "Glucose (fasting)", value: 142, unit: "mg/dL", date: "2026-12-03", snippet: "" }
  ], null);
  assert.strictEqual(ws.parameters.find(p => p.id === "hba1c").points[0].value, 7.6);
  assert.strictEqual(ws.parameters.find(p => p.id === "hba1c").points[0].sourceDocId, undefined);
});
scenario("Trends", "point-count behaviour data: 0 empty, 1 single, 2 delta, 3+ trend", () => {
  const ws = Data.emptyState("T", 30);
  const h = ws.parameters.find(p => p.id === "hba1c");
  assert.strictEqual(h.points.length, 0);
  h.points.push({ id: "1", date: "2026-09-10", value: 8.4 });
  assert.strictEqual(h.points.length, 1);
  h.points.push({ id: "2", date: "2026-12-03", value: 7.6 });
  assert.ok(Data.agentSummary(ws).join(" ").includes("8.4% to 7.6%"));
  h.points.push({ id: "3", date: "2026-12-20", value: 7.4 });
  assert.strictEqual(h.points.length, 3);
  const app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  assert.ok(app.includes("Not yet a trend") && app.includes("A trend needs more points"));
});

/* ---------- Journey 2: multi-user isolation + doctor/consent ---------- */
scenario("Multi-user", "two patients + seed on one device stay isolated", () => {
  const store = memStorage();
  const a = Data.loadState("a.e2e@example.com", { storage: store });
  a.parameters.find(p => p.id === "hba1c").points.push({ id: "pa", date: "2026-12-01", value: 9.9 });
  Data.saveState(a, "a.e2e@example.com", store);
  const b = Data.loadState("b.e2e@example.com", { storage: store });
  assert.strictEqual(b.parameters.find(p => p.id === "hba1c").points.length, 0);
  const seed = Data.loadState(Data.SEED_EMAIL, { seed: true, storage: store });
  assert.ok(seed.parameters.find(p => p.id === "hba1c").points.length >= 2);
  assert.strictEqual(Data.loadState("b.e2e@example.com", { storage: store }).meals.length, 0);
});
scenario("Doctor/consent", "doctor blocked without consent; chatbot refuses; grant opens; revoke closes", () => {
  const ws = Data.emptyState("Consent Patient", 28);
  ws.parameters.find(p => p.id === "hba1c").points.push({ id: "c1", date: "2026-11-02", value: 5.4 });
  assert.strictEqual(ws.consent.doctorAccess, false);
  const refused = Agent.answer(ws, "doctor", "What is his HbA1c?");
  assert.ok(!refused.includes("5.4"), refused);
  ws.consent.doctorAccess = true; ws.consent.grantedOn = "2026-12-23";
  assert.ok(Agent.answer(ws, "doctor", "Latest HbA1c?").includes("5.4"));
  ws.consent.doctorAccess = false;
  assert.ok(!Agent.answer(ws, "doctor", "Latest HbA1c?").includes("5.4"));
  const tr = Data.triage(ws);
  assert.ok(["Stable", "Attention needed"].includes(tr.status) && tr.reasons.length > 0);
});
scenario("Doctor/consent", "patient list source: registered patients only, doctor profile excluded", () => {
  const store = memStorage();
  Profile.createProfile("pat1@example.com", "patient", { firstName: "Pat", lastName: "One", dob: "1990-01-01", fileName: "r.pdf" }, store, NOW);
  Profile.createProfile("doc1@example.com", "doctor", { firstName: "Doc", lastName: "One", dob: "1980-01-01" }, store, NOW);
  const patients = Profile.listProfiles(store).filter(p => p.role === "patient");
  assert.deepStrictEqual(patients.map(p => p.email), ["pat1@example.com"]);
});

/* ---------- Journey 3: meals ---------- */
scenario("Meals", "jalebi pattern: vision scoring ranks jalebi first, macros + sugary recommendation", () => {
  const vectors = FoodVision.decodeEmbeddings(
    fs.readFileSync(path.join(__dirname, "food-vision.js"), "utf8").match(/PROMPT_EMBEDDINGS_B64 = "([^"]+)"/)[1],
    FoodVision.CANDIDATES.reduce((n, c) => n + c.prompts.length, 0), FoodVision.EMBED_DIM);
  const preds = FoodVision.scoreImage(Array.from(vectors[0]), vectors);
  assert.strictEqual(preds[0].id, "jalebi");
  const a = Meal.assessMeal({ items: [{ id: "jalebi", portions: 1 }],
    identified: { id: "jalebi", label: "Jalebi/Imarti (2 pieces)", score: 0.44, confidenceLabel: "medium" } });
  assert.deepStrictEqual(a.macros, { carbs: 38, protein: 1, calories: 260, fat: 12, fibre: 0 });
  assert.strictEqual(a.ideal, false);
  assert.ok(a.recommendation.includes("sugary") && !/insulin|dose/i.test(a.recommendation));
});
scenario("Meals", "manual correction: grouped categories, search, auto-expand rules", () => {
  const groups = Meal.groupedFoods("");
  assert.strictEqual(groups.flatMap(g => g.foods).length, Meal.FOODS.length);
  assert.deepStrictEqual(Meal.searchFoods("paneer").map(f => f.id), ["paneer"]);
  assert.strictEqual(Meal.shouldAutoExpandManual({ status: "done", predictions: [{ id: "jalebi", score: 0.44 }] }, null), true);
  assert.strictEqual(Meal.shouldAutoExpandManual({ status: "failed" }, null), true);
  const app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  assert.ok(app.includes("let manualOpen = false"), "manual picker collapsed by default (no chip wall)");
});
scenario("Meals", "balanced vs high-carb meals; chatbot reports macros/recommendation", () => {
  assert.strictEqual(Meal.assessMeal({ items: [{ id: "roti", portions: 1 }, { id: "dal", portions: 1 }, { id: "salad", portions: 1 }], userConfirmed: true }).ideal, true);
  const ws = Data.emptyState("Meal", 30);
  ws.meals.push({ id: "m1", date: "2026-12-23", name: "Meal: jalebi", carbs: "Heavy", glucoseAfter: null,
    macros: { carbs: 38, protein: 1, calories: 260, fat: 12, fibre: 0 }, recommendation: "Sugary item — keep portion small." });
  const ans = Agent.answer(ws, "patient", "Meal macros and recommendations?");
  assert.ok(ans.includes("38 g carbs") && ans.includes("Sugary"));
});

/* ---------- Journey 4: delete / edit ---------- */
scenario("Delete/edit", "wrong values removed: reading delete + document delete with linked readings", () => {
  const ws = Data.emptyState("Fix", 28);
  const r = Extract.parseMedicalText(LAB_TEXT);
  addVerified(ws, r.extracted, "doc-fix");
  ws.documents.unshift({ id: "doc-fix", date: r.reportDate, kind: "Test report", name: "report.pdf", verified: true });
  ws.records.unshift({ id: "rec-fix", docId: "doc-fix", date: r.reportDate, type: "Lab report", title: "Uploaded", detail: "x" });
  // Simulate a wrong confirmed value, then remove it.
  ws.parameters.find(p => p.id === "hba1c").points.push({ id: "wrong", date: "2026-12-23", value: 12 });
  assert.strictEqual(Data.deleteReading(ws, "hba1c", "wrong", "patient").ok, true);
  assert.ok(!Agent.answer(ws, "patient", "Latest HbA1c?").includes("12"));
  const del = Data.deleteDocument(ws, "doc-fix", { deleteLinkedReadings: true }, "patient");
  assert.strictEqual(del.removedReadings, r.extracted.length);
  assert.strictEqual(ws.documents.length + ws.records.length, 0);
  assert.ok(ws.audit.some(a => a.action.includes("Deleted reading")));
  assert.ok(ws.audit.some(a => a.action.includes("Deleted test report")));
});
scenario("Delete/edit", "edit reading value/date; doctor read-only for all delete/edit", () => {
  const ws = Data.seed();
  assert.strictEqual(Data.editReading(ws, "hba1c", "pt-h2", { value: 7.4, date: "2026-12-04" }, "patient").ok, true);
  assert.strictEqual(ws.parameters.find(p => p.id === "hba1c").points.at(-1).value, 7.4);
  for (const fn of [
    () => Data.deleteReading(ws, "hba1c", "pt-h2", "doctor"),
    () => Data.editReading(ws, "hba1c", "pt-h2", { value: 1 }, "doctor"),
    () => Data.deleteDocument(ws, "doc1", { deleteLinkedReadings: true }, "doctor"),
    () => Data.deletePrescription(ws, "rx1", "doctor"),
    () => Data.deleteRecord(ws, "rec1", "doctor")
  ]) assert.strictEqual(fn().ok, false);
  assert.strictEqual(Data.deletePrescription(ws, "rx1", "patient").ok, true);
});

/* ---------- Auth logic (browser popup itself is a manual check) ---------- */
scenario("Sign-in", "any verified Google account accepted; unverified/expired rejected", () => {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  const cred = claims => b64({ alg: "none" }) + "." + b64(claims) + ".sig";
  const cfg = { GOOGLE_CLIENT_ID: "x" };
  assert.strictEqual(Auth.sessionFromCredential(cred({ email: "friend@example.com", email_verified: true, name: "F", exp: 9999999999 }), cfg, 1000).ok, true);
  assert.strictEqual(Auth.sessionFromCredential(cred({ email: "friend@example.com", email_verified: false, exp: 9999999999 }), cfg, 1000).ok, false);
  assert.strictEqual(Auth.sessionFromCredential(cred({ email: "friend@example.com", email_verified: true, exp: 10 }), cfg, 1000).ok, false);
});

/* ---------- Static UI / mobile layout checks ---------- */
scenario("Mobile/UI", "bottom tab bar with Meals, chat FAB above it, safe-area padding", () => {
  const css = fs.readFileSync(path.join(__dirname, "styles.css"), "utf8");
  const app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  assert.ok(css.includes("@media(max-width:700px)") && css.includes("position:fixed;left:0;right:0;bottom:0"));
  assert.ok(css.includes("env(safe-area-inset-bottom)"));
  assert.ok(app.includes('id: "meals"') && app.includes('short: "Meals"'));
  assert.ok(css.includes(".chat-fab{bottom:calc(92px"));
});
scenario("Mobile/UI", "delete/edit UI present for patient, absent for doctor; confirm modal names item", () => {
  const app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  for (const marker of ["data-delete-reading", "data-edit-reading", "data-delete-document",
    "data-delete-prescription", "data-delete-record", "delete-linked-readings",
    "Also delete the", "trendCard(p, true)", "trendCard(p, false)"])
    assert.ok(app.includes(marker), marker);
  const css = fs.readFileSync(path.join(__dirname, "styles.css"), "utf8");
  assert.ok(css.includes(".modal-backdrop") && css.includes("z-index:70"));
});
scenario("Privacy/assets", "privacy page + index asset wiring present", () => {
  const privacy = fs.readFileSync(path.join(__dirname, "privacy.html"), "utf8");
  assert.ok(/privacy/i.test(privacy) && privacy.includes("banerjeesurajit222@gmail.com"));
  const index = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  for (const f of ["styles.css", "config.js", "data.js", "auth.js", "profile.js", "agent.js",
    "meal-agent.js", "food-vision.js", "extract.js", "extract-qa.js", "app.js"])
    assert.ok(index.includes(f), f);
  for (const f of ["styles.css", "config.js", "data.js", "auth.js", "profile.js", "agent.js",
    "meal-agent.js", "food-vision.js", "extract.js", "extract-qa.js", "app.js", "privacy.html", "model-log.js"])
    assert.ok(fs.existsSync(path.join(__dirname, f)), f);
});


scenario("Citations/approval", "chat citations + proposal approve/reject UI present; rejected proposal writes nothing", () => {
  const app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  for (const marker of ["answerWithCitations", "chat-sources", "Sources",
    "Proposal awaiting your approval", "Approve this reading (uncheck to reject it",
    "Approve &amp; add approved readings", "Reject proposal",
    "Proposed meal entry — not logged yet", "reject-meal-proposal",
    "Approve &amp; log meal", "proposalCanWrite", "readVerifyDecisions",
    "sourceLine"])
    assert.ok(app.includes(marker), marker);
  const css = fs.readFileSync(path.join(__dirname, "styles.css"), "utf8");
  assert.ok(css.includes(".chat-sources") && css.includes(".proposal-banner"));
  // Journey: extracted proposal rejected -> state untouched; approved -> writable.
  const ws = Data.emptyState("P", 33);
  const before = JSON.stringify(ws.parameters);
  const pr = Data.makeProposal("extracted-readings", [{ parameterId: "hba1c", value: 5.4 }], "lab.pdf");
  Data.rejectProposal(pr);
  assert.strictEqual(Data.proposalCanWrite(pr), false);
  assert.strictEqual(JSON.stringify(ws.parameters), before);
  // Chat answer over approved data cites it; empty workspace says no record.
  ws.parameters.find(x => x.id === "hba1c").points.push(
    { id: "pt1", date: "2026-11-02", value: 5.4, sourceLine: "Hba1c 5.40 %", sourceDocName: "lab.pdf" });
  const r = Agent.answerWithCitations(ws, "patient", "Latest HbA1c?");
  assert.ok(r.citations[0].source.includes("lab.pdf"));
  assert.ok(Agent.answer(Data.emptyState("Q", 40), "patient", "Latest HbA1c?")
    .startsWith("No record found"));
});

scenario("Meals", "indian head v3: shipped, merged, below-0.60 no-autofill journey, proposal gate", () => {
  const head = JSON.parse(fs.readFileSync(path.join(__dirname, "indian-food-head-v3.json"), "utf8"));
  assert.strictEqual(head.classes.length, 66);
  const headPreds = FoodVision.scoreWithHead(new Array(512).fill(0.02), head);
  assert.ok(Math.abs(headPreds.reduce((a, p) => a + p.score, 0) - 1) < 1e-6);
  const unsure = FoodVision.mergePredictions(
    [{ id: "roti", score: 0.25 }, { id: "rice", score: 0.2 }],
    [{ id: "roti", score: 0.38 }, { id: "paratha", score: 0.34 }, { id: "sabzi", score: 0.12 }]);
  assert.ok(unsure[0].score < FoodVision.REJECT_THRESHOLD);
  assert.strictEqual(Meal.shouldAutoExpandManual({ status: "done", predictions: unsure }, null), true);
  const a = Meal.assessMeal({ items: [{ id: unsure[1].id, portions: 1 }], userConfirmed: true });
  assert.strictEqual(a.needsConfirmation, false);
  const pr = Data.makeProposal("meal-entry", a, "meal.jpg");
  assert.strictEqual(Data.proposalCanWrite(pr), false);
  Data.rejectProposal(pr);
  assert.strictEqual(Data.proposalCanWrite(pr), false);
  const app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  for (const marker of ["Not sure — pick one", "below 60%, nothing autofilled",
    "REJECT_THRESHOLD", "predictions.slice(0, 3)", "Indian-food model (66 dishes)"])
    assert.ok(app.includes(marker), marker);
  // Photo picker: ONE "Upload photo" button opening a dropdown with
  // Take photo (camera) / Upload photo (library/files, no capture).
  // Must not force camera (iPhone bug 24 Dec) nor show two buttons.
  assert.ok(app.includes('id="meal-photo" accept="image/*" class="visually-hidden-file"'),
    "upload-photo input must have no capture attribute");
  assert.ok(app.includes('id="meal-photo-camera" accept="image/*" capture="environment"'));
  assert.ok(app.includes('id="meal-photo-upload-toggle"') && app.includes('aria-haspopup="menu"'));
  assert.ok(app.includes('id="meal-photo-menu" role="menu"'));
  assert.ok(app.includes('for="meal-photo-camera">📸 Take photo</label>'));
  assert.ok(app.includes('for="meal-photo">🖼️ Upload photo</label>'));
  assert.ok(!app.includes("Choose from Photos / Files"), "old two-button picker must be gone");
  assert.ok(app.includes("setMealPhotoMenu(false)"), "dropdown closes on selection/outside tap");
  assert.ok(app.includes("v2026.12.25-1"), "version label bumped");
  const css = fs.readFileSync(path.join(__dirname, "styles.css"), "utf8");
  assert.ok(css.includes(".photo-upload-menu") && css.includes("z-index:58"),
    "dropdown floats above bottom tab bar");
  const indexHtml = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.ok(indexHtml.includes("app.js?v=20261225-1") && indexHtml.includes("styles.css?v=20261225-1"),
    "cache-bust query bumped");
  const fv = fs.readFileSync(path.join(__dirname, "food-vision.js"), "utf8");
  assert.ok(fv.includes("indian-food-head-v3.json") && fv.includes("mergePredictions"));
});

scenario("Meals", "model accuracy vs confidence log: journey + panel/export/clear UI", () => {
  const storage = memStorage();
  const email = "patient@example.com";
  // Honest empty state first.
  assert.strictEqual(ModelLog.summarize(ModelLog.loadLog(email, storage)).top1Accuracy, null);
  // Identify (merged predictions) -> pending -> approve as predicted.
  const merged = FoodVision.mergePredictions(
    [{ id: "idli", score: 0.6 }, { id: "dosa", score: 0.2 }],
    [{ id: "idli", score: 0.92 }, { id: "dosa", score: 0.05 }]);
  const e1 = ModelLog.addEntry(email, ModelLog.makeEntry(merged, { fileName: "03-idli.jpg" }), storage);
  assert.strictEqual(ModelLog.summarize(ModelLog.loadLog(email, storage)).scored, 0,
    "pending identification must not score itself");
  const hypo = ModelLog.hypothetical(ModelLog.loadLog(email, storage), e1);
  assert.ok(hypo && hypo.bucket && hypo.ifCorrect.top1Accuracy === 1 &&
    hypo.ifCorrected.top1Accuracy === 0, "hypothetical approve/correct preview for pending entry");
  ModelLog.finalizeEntry(email, e1.id, ["idli"], storage);
  // Unsure identification -> reject proposal -> manual correct -> approve:
  // same entry finalizes as corrected (ground truth from patient).
  const unsure = FoodVision.mergePredictions(
    [{ id: "roti", score: 0.3 }], [{ id: "roti", score: 0.42 }, { id: "paratha", score: 0.38 }]);
  const e2 = ModelLog.addEntry(email, ModelLog.makeEntry(unsure, { fileName: "02-aloo-paratha.jpg" }), storage);
  assert.strictEqual(e2.unsure, true);
  ModelLog.rejectEntry(email, e2.id, storage);
  const f2 = ModelLog.finalizeEntry(email, e2.id, ["paratha"], storage);
  assert.strictEqual(f2.status, "corrected"); assert.strictEqual(f2.correctTop3, true);
  const s = ModelLog.summarize(ModelLog.loadLog(email, storage));
  assert.strictEqual(s.scored, 2); assert.strictEqual(s.top1Correct, 1); assert.strictEqual(s.top3Correct, 2);
  assert.ok(ModelLog.toCsv(ModelLog.loadLog(email, storage)).includes("03-idli.jpg"));
  const app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  for (const marker of ["Model accuracy vs confidence", "modelLogPanelHtml",
    "Accuracy by confidence bucket", "Per-dish accuracy", "Top confusions",
    "Recent identifications", "model-log-export-json", "model-log-export-csv",
    "model-log-clear", "pendingModelLogId", "finalizeEntry", "rejectEntry",
    "Latest identification — parameters (shown before approval)",
    "If you approve as correct", "If you correct it (top-1 wrong)",
    "not scored yet — parameters above are already final",
    "bucketFor", "hypothetical", "entryParams",
    "No identifications logged yet", "v2026.12.25-1"])
    assert.ok(app.includes(marker), marker);
  const css = fs.readFileSync(path.join(__dirname, "styles.css"), "utf8");
  assert.ok(css.includes(".model-log") && css.includes(".mlog-table"));
  const indexHtml = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.ok(indexHtml.includes("model-log.js?v=20261225-1"));
});

console.log("\nE2E scenarios: " + passed + " passed, " + failed + " failed");
if (process.env.E2E_JSON) fs.writeFileSync(process.env.E2E_JSON, JSON.stringify(results, null, 2));
process.exit(failed ? 1 : 0);
