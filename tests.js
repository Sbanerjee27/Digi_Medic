/* Digi Medic — node tests. Run: node tests.js */
"use strict";
const assert = require("assert");
const Profile = require("./profile.js");
const Meal = require("./meal-agent.js");
const Agent = require("./agent.js");
const Extract = require("./extract.js");
const ExtractQa = require("./extract-qa.js");
const FoodVision = require("./food-vision.js");
const Auth = require("./auth.js");
const Data = require("./data.js");
const ModelLog = require("./model-log.js");

let passed = 0;
function check(name, fn) { fn(); passed++; console.log("✓", name); }
function memStorage() {
  const map = {};
  return {
    getItem: k => (k in map ? map[k] : null),
    setItem: (k, v) => { map[k] = String(v); },
    removeItem: k => { delete map[k]; },
    key: i => Object.keys(map)[i] || null,
    get length() { return Object.keys(map).length; }
  };
}
const NOW = new Date("2026-12-23T10:00:00");

/* --- onboarding validation --- */
check("valid onboarding input passes with computed age", () => {
  const v = Profile.validateProfile(
    { firstName: "Surajit", lastName: "Banerjee", dob: "1997-06-15", fileName: "report.pdf" },
    { now: NOW });
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.age, 29);
});
check("missing names/DOB/file are all rejected", () => {
  const v = Profile.validateProfile({}, { now: NOW });
  assert.strictEqual(v.ok, false);
  assert.ok(v.errors.firstName && v.errors.lastName && v.errors.dob && v.errors.file);
});
check("future DOB rejected", () => {
  const v = Profile.validateProfile(
    { firstName: "A", lastName: "B", dob: "2027-01-01", fileName: "rx.jpg" }, { now: NOW });
  assert.strictEqual(v.ok, false);
  assert.ok(v.errors.dob);
});
check("non-pdf/image file rejected", () => {
  const v = Profile.validateProfile(
    { firstName: "A", lastName: "B", dob: "1990-01-01", fileName: "notes.docx" }, { now: NOW });
  assert.strictEqual(v.ok, false);
  assert.ok(v.errors.file);
});
check("age boundary: birthday not yet reached", () => {
  assert.strictEqual(Profile.computeAge("1997-12-24", NOW), 28);
  assert.strictEqual(Profile.computeAge("1997-12-23", NOW), 29);
});

/* --- profile registry / routing --- */
check("new Gmail routes to onboarding, returning user to dashboard", () => {
  const store = memStorage();
  assert.strictEqual(Profile.routeFor("new@gmail.com", store), "onboarding");
  const r = Profile.createProfile("New@Gmail.com", "patient",
    { firstName: "New", lastName: "User", dob: "1995-03-02", fileName: "prescription.png", fileKind: "Prescription" },
    store, NOW);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(Profile.routeFor("new@gmail.com", store), "dashboard");
  assert.strictEqual(Profile.fullName(Profile.getProfile("NEW@gmail.com", store)), "New User");
});
check("createProfile refuses invalid input and stores nothing", () => {
  const store = memStorage();
  const r = Profile.createProfile("x@gmail.com", "patient", { firstName: "X" }, store, NOW);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(Profile.getProfile("x@gmail.com", store), null);
});
check("edit profile updates name/DOB without requiring a file", () => {
  const store = memStorage();
  Profile.createProfile("a@gmail.com", "patient",
    { firstName: "A", lastName: "B", dob: "1990-01-01", fileName: "t.pdf" }, store, NOW);
  const r = Profile.updateProfile("a@gmail.com",
    { firstName: "Asha", lastName: "Bose", dob: "1991-02-03" }, store, NOW);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(Profile.getProfile("a@gmail.com", store).firstName, "Asha");
  assert.strictEqual(Profile.getProfile("a@gmail.com", store).document.name, "t.pdf");
});

/* --- meal macros --- */
check("macro calculation: rice + sabji", () => {
  const m = Meal.estimateMacros([{ id: "rice", portions: 1 }, { id: "sabji", portions: 1 }]);
  assert.deepStrictEqual(m, { carbs: 55, protein: 7, calories: 360, fat: 7, fibre: 5 });
});
check("portions scale macros (2 roti + dal)", () => {
  const m = Meal.estimateMacros([{ id: "roti", portions: 2 }, { id: "dal", portions: 1 }]);
  assert.strictEqual(m.carbs, 50);
  assert.strictEqual(m.protein, 15);
});
check("filename hints pre-select items", () => {
  const items = Meal.itemsFromFilename("lunch-rice-sabji.jpg");
  assert.deepStrictEqual(items.map(i => i.id), ["rice", "sabji"]);
});

/* --- recommendation triggers --- */
check("high carb + low protein triggers recommendation", () => {
  const a = Meal.assessMeal({ items: [{ id: "rice", portions: 2 }], userConfirmed: true });
  assert.strictEqual(a.ideal, false);
  assert.ok(a.recommendation.includes("high carb"));
  assert.ok(a.recommendation.includes("low protein"));
  assert.ok(!/insulin|dose/i.test(a.recommendation));
});
check("refined nimki flagged", () => {
  const a = Meal.assessMeal({ items: [{ id: "nimki", portions: 1 }, { id: "sweet-tea", portions: 1 }], userConfirmed: true });
  assert.strictEqual(a.ideal, false);
  assert.ok(a.issues.join(" ").includes("refined"));
});
check("balanced meal is ideal", () => {
  const a = Meal.assessMeal({
    items: [{ id: "roti", portions: 1 }, { id: "dal", portions: 1 }, { id: "salad", portions: 1 }],
    userConfirmed: true
  });
  assert.strictEqual(a.ideal, true);
  assert.ok(a.recommendation.includes("balanced"));
});
check("photo with no identified/confirmed items asks, never fakes recognition", () => {
  const a = Meal.assessMeal({ items: [], fileName: "IMG_1234.jpg" });
  assert.strictEqual(a.needsConfirmation, true);
  assert.ok(a.message.includes("couldn't identify"));
});
check("jalebi macros + sugary recommendation, no dose advice", () => {
  const a = Meal.assessMeal({
    items: [{ id: "jalebi", portions: 1 }],
    identified: { id: "jalebi", label: "Jalebi/Imarti (2 pieces)", score: 0.44, confidenceLabel: "medium" }
  });
  assert.deepStrictEqual(a.macros, { carbs: 38, protein: 1, calories: 260, fat: 12, fibre: 0 });
  assert.strictEqual(a.ideal, false);
  assert.ok(a.recommendation.includes("sugary"));
  assert.ok(a.confidence.includes("44%"));
  assert.ok(!/insulin|dose/i.test(a.recommendation));
});
check("every vision candidate maps to a nutrition-table food", () => {
  const ids = new Set(Meal.FOODS.map(f => f.id));
  for (const c of FoodVision.CANDIDATES) assert.ok(ids.has(c.id), c.id);
  assert.ok(FoodVision.CANDIDATES.some(c => c.id === "jalebi"));
});
check("vision scoring: synthetic jalebi-like vector ranks jalebi first", () => {
  // Use the shipped jalebi prompt embedding itself as the "image" vector:
  // scoring must return jalebi top with the highest score.
  const vectors = FoodVision.decodeEmbeddings(
    require("fs").readFileSync(__dirname + "/food-vision.js", "utf8").match(/PROMPT_EMBEDDINGS_B64 = "([^"]+)"/)[1],
    FoodVision.CANDIDATES.reduce((n, c) => n + c.prompts.length, 0),
    FoodVision.EMBED_DIM);
  const preds = FoodVision.scoreImage(Array.from(vectors[0]), vectors);
  assert.strictEqual(preds[0].id, "jalebi");
  assert.ok(preds[0].score > preds[1].score);
  assert.strictEqual(FoodVision.confidenceLabel(0.6), "high");
  assert.strictEqual(FoodVision.confidenceLabel(0.3), "medium");
  assert.strictEqual(FoodVision.confidenceLabel(0.1), "low");
});

/* --- chatbot answers about photo meals --- */
check("chatbot reports meal macros + recommendation", () => {
  const state = {
    consent: { doctorAccess: true, scope: "x", grantedOn: "2026-12-23" },
    parameters: [], prescriptions: [], documents: [], records: [],
    nextTest: { name: "HbA1c", date: "2027-01-15", lab: "Lab" },
    meals: [{
      date: "2026-12-23", name: "Meal: rice, sabji", carbs: "Moderate", glucoseAfter: null,
      photo: "data:image/jpeg;base64,x",
      macros: { carbs: 55, protein: 7, calories: 360, fat: 7, fibre: 5 },
      recommendation: "Add a protein anchor and walk after."
    }]
  };
  const ans = Agent.answer(state, "patient", "Meal macros and recommendations?");
  assert.ok(ans.includes("55 g carbs") && ans.includes("7 g protein") && ans.includes("protein anchor"));
  const meals = Agent.answer(state, "patient", "What meals are logged?");
  assert.ok(meals.includes("📷"));
});


/* --- document extraction: real values only, wrong files rejected --- */
check("lab report text extracts exactly the values in the document", () => {
  const text = [
    "ABC Diagnostics — Laboratory Report",
    "Report Date: 03/12/2026",
    "HbA1c 7.6 % (Ref 4.0-6.5)",
    "Fasting Blood Sugar 142 mg/dL (Ref 70-110)",
    "LDL Cholesterol 118 mg/dL",
    "Blood Pressure 126/82 mmHg"
  ].join("\n");
  const r = Extract.parseMedicalText(text);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.reportDate, "2026-12-03");
  const byId = Object.fromEntries(r.extracted.map(e => [e.parameterId, e]));
  assert.strictEqual(byId.hba1c.value, 7.6);
  assert.strictEqual(byId.glucose.value, 142);
  assert.strictEqual(byId.ldl.value, 118);
  assert.strictEqual(byId.bp.value, 126);
  assert.ok(byId.hba1c.snippet.includes("HbA1c 7.6"));
  assert.strictEqual(byId.hba1c.date, "2026-12-03");
});
check("wrong file (invoice/receipt) is rejected with suro's message", () => {
  const r = Extract.parseMedicalText("Tax Invoice\nTotal 1300\nDate 01/01/2026\nThank you for shopping");
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.extracted.length, 0);
  assert.ok(r.message.startsWith("The file uploaded doesn't have medical details"));
});
check("wrong file never yields fabricated HbA1c 7.2 / fasting 130", () => {
  for (const name of ["holiday-photo-notes", "lipid", "bp", "report"]) {
    const r = Extract.parseMedicalText(name + " — no values here");
    assert.strictEqual(r.extracted.length, 0, name);
    assert.ok(!r.extracted.some(e => e.value === 7.2 || e.value === 130));
  }
  // And a real document with different values yields those, not defaults.
  const r = Extract.parseMedicalText("HbA1c: 8.1%\nFBS 165 mg/dL");
  assert.deepStrictEqual(r.extracted.map(e => e.value).sort((a,b)=>a-b), [8.1, 165]);
});
check("report date parsing: labelled, day-first, month names", () => {
  assert.strictEqual(Extract.parseDateIn("Sample Collection Date: 15-01-2027"), "2027-01-15");
  assert.strictEqual(Extract.parseDateIn("Reported on 3 Dec 2026"), "2026-12-03");
  assert.strictEqual(Extract.parseDateIn("Date: December 3, 2026"), "2026-12-03");
  assert.strictEqual(Extract.parseDateIn("no date at all"), null);
});
check("HbA1c picking: eAG and reference range never win over the % result", () => {
  const cases = [
    "HbA1c 5.6 % Estimated Average Glucose 114 mg/dL (Ref 4.0-5.6)",
    "Estimated Average Glucose 114 mg/dL\nHbA1c (NGSP) 5.6 %",
    "HbA1c (NGSP) 5.6 % (Ref 4.0-5.6)",
    "Glycated haemoglobin 5.6 % Reference Range 4.0 - 5.6",
    "HbA1c Reference Range 4.0-5.6 Result 5.6 %",
    "HbA1c % 4.0-5.6 5.6",
    "HbA1c <5.7 Normal 5.7-6.4 Prediabetes >=6.5 Diabetes\nHbA1c 5.6 %",
    "HbA1c Previous 7.9 % Current Result 5.6 %",
    "Diabetes HbA1c target <7.0 %\nHbA1c 5.6 %"
  ];
  for (const text of cases) {
    const r = Extract.parseMedicalText(text);
    const h = r.extracted.find(e => e.parameterId === "hba1c");
    assert.ok(h, text);
    assert.strictEqual(h.value, 5.6, text);
  }
});
check("HbA1c IFCC mmol/mol converts to NGSP % with a note", () => {
  const r = Extract.parseMedicalText("HbA1c (IFCC) 38 mmol/mol");
  const h = r.extracted.find(e => e.parameterId === "hba1c");
  assert.ok(Math.abs(h.value - 5.63) < 0.01, h.value);
  assert.ok(h.note.includes("IFCC"));
  // Both printed: the exact NGSP % wins over the converted value.
  const r2 = Extract.parseMedicalText("HbA1c 38 mmol/mol (5.6 %)");
  assert.strictEqual(r2.extracted.find(e => e.parameterId === "hba1c").value, 5.6);
});
check("table layouts: value column before range column, glucose ranges skipped", () => {
  const text = [
    "Investigation Result Unit Reference Range",
    "HbA1c 5.4 % 4.0-5.6",
    "Fasting Blood Sugar 88 mg/dL 70-110",
    "Fasting Blood Sugar Reference 70-110 Result 88 mg/dL"
  ].join("\n");
  const byId = Object.fromEntries(Extract.parseMedicalText(text).extracted.map(e => [e.parameterId, e]));
  assert.strictEqual(byId.hba1c.value, 5.4);
  assert.strictEqual(byId.glucose.value, 88);
  const mmol = Extract.parseMedicalText("FBS 5.1 mmol/L");
  assert.ok(Math.abs(mmol.extracted[0].value - 91.88) < 0.1);
  assert.ok(mmol.extracted[0].note.includes("mmol/L"));
});
check("neighbouring analytes do not steal values (Non-HDL, ratio, urine ACR)", () => {
  const text = [
    "Non-HDL Cholesterol 130 mg/dL",
    "HDL Cholesterol 48 mg/dL",
    "LDL/HDL Ratio 2.1",
    "LDL Cholesterol 101 mg/dL",
    "Urine Albumin Creatinine Ratio 45 mg/g",
    "Serum Creatinine 0.9 mg/dL",
    "Systolic Blood Pressure 118 mmHg Diastolic 76 mmHg"
  ].join("\n");
  const byId = Object.fromEntries(Extract.parseMedicalText(text).extracted.map(e => [e.parameterId, e]));
  assert.strictEqual(byId.hdl.value, 48);
  assert.strictEqual(byId.ldl.value, 101);
  assert.strictEqual(byId.creatinine.value, 0.9);
  assert.strictEqual(byId.bp.value, 118);
});
check("verify warnings: outside printed reference range; debug shows what was read", () => {
  const r = Extract.parseMedicalText("HbA1c 9.8 % (Ref 4.0-5.6)", { fileName: "report.pdf" });
  const h = r.extracted[0];
  assert.strictEqual(h.value, 9.8);
  assert.ok(h.warning.includes("outside the reference range"));
  assert.strictEqual(h.refRange.text, "4.0-5.6");
  assert.ok(r.debugText.includes("report.pdf"));
  assert.ok(r.debugText.includes("HbA1c: 9.8 %"));
  assert.ok(r.debugText.includes("HbA1c 9.8 % (Ref 4.0-5.6)"));
  // Interpretation bands on later lines do not create false warnings.
  const ok = Extract.parseMedicalText("HbA1c 5.4 %\nInterpretation: Normal <5.7 Prediabetes 5.7-6.4");
  assert.strictEqual(ok.extracted[0].warning, "");
});

check("regression: result-table rows beat interpretation text (B12, impaired range)", () => {
  // Anonymised pattern of a real failure: HbA1c was populated as 12 from
  // "vitamin B12" in interpretation prose and fasting glucose as 100 from
  // an "Impaired fasting glucose: 100 - 126" reference interval, while the
  // actual result-table rows and the report date were missed.
  const text = [
    "Sample Collected : 02/Nov/2026  Report Generated : 02/Nov/2026",
    "Hba1c (Glycosylated Hemoglobin) 5.40 % 4.2 - 5.7",
    "Average Estimated Glucose 108.20 mg/dl",
    "Glucose, Fasting 91.2 mg/dl 70 - 100",
    "Creatinine 0.71 mg/dl",
    "TSH 3.21 mIU/L",
    "Interpretation: High values of HbA1c may be caused due to iron deficiency, vitamin B12 deficiency.",
    "Impaired fasting glucose(Prediabetes) : 100 - 126 mg/dl"
  ].join("\n");
  const r = Extract.parseMedicalText(text);
  const byId = Object.fromEntries(r.extracted.map(e => [e.parameterId, e]));
  assert.strictEqual(r.reportDate, "2026-11-02");
  assert.strictEqual(byId.hba1c.value, 5.4);
  assert.strictEqual(byId.hba1c.date, "2026-11-02");
  assert.strictEqual(byId.glucose.value, 91.2);
  assert.strictEqual(byId.creatinine.value, 0.71);
  assert.strictEqual(byId.tsh.value, 3.21);
  assert.ok(byId.hba1c.snippet.includes("5.40 %"));
  // Interpretation-only text populates nothing.
  for (const prose of [
    "High values of HbA1c may be caused due to iron deficiency, vitamin B12 deficiency",
    "Impaired fasting glucose(Prediabetes) : 100 - 126 mg/dl"
  ]) {
    assert.strictEqual(Extract.parseMedicalText(prose).extracted.length, 0, prose);
  }
  assert.strictEqual(Extract.parseDateIn("Report Generated : 02/Nov/2026"), "2026-11-02");
  assert.strictEqual(Extract.parseDateIn("Sample Collected: 02-Nov-2026"), "2026-11-02");
});

check("extraction-model second reader: chunking, validation, disagreement flags", () => {
  const text = [
    "Hba1c (Glycosylated Hemoglobin) 5.40 % 4.2 - 5.7",
    "Glucose, Fasting 91.2 mg/dl 70 - 100",
    "Interpretation: High values of HbA1c may be caused due to iron deficiency, vitamin B12 deficiency.",
    "Impaired fasting glucose(Prediabetes) : 100 - 126 mg/dl"
  ].join("\n");
  // Context given to the model excludes interpretation/reference traps.
  assert.deepStrictEqual(ExtractQa.relevantLines(text, "hba1c"),
    ["Hba1c (Glycosylated Hemoglobin) 5.40 % 4.2 - 5.7"]);
  assert.deepStrictEqual(ExtractQa.relevantLines(text, "glucose"),
    ["Glucose, Fasting 91.2 mg/dl 70 - 100"]);
  // Token-spaced answer spans parse to the result number.
  assert.strictEqual(ExtractQa.parseAnswerSpan("5. 40 %").value, 5.4);
  assert.strictEqual(ExtractQa.parseAnswerSpan("91. 2 mg / dl 70 - 100").value, 91.2);
  assert.strictEqual(ExtractQa.parseAnswerSpan("100 - 126 mg / dl"), null);
  // Validation: hallucinated, B12-glued and range answers are rejected.
  assert.ok(ExtractQa.validateQaAnswer("hba1c", "5. 40 %", 0.46, text, Extract.PARAMETERS).ok);
  assert.strictEqual(ExtractQa.validateQaAnswer("hba1c", "12", 0.9, text, Extract.PARAMETERS).ok, false);
  assert.strictEqual(ExtractQa.validateQaAnswer("hba1c", "9.9 %", 0.9, text, Extract.PARAMETERS).ok, false);
  assert.strictEqual(ExtractQa.validateQaAnswer("glucose", "100 - 126 mg / dl", 0.97, text, Extract.PARAMETERS).ok, false);
  // Combine: agreement noted, disagreement flagged, model-only added.
  const parser = Extract.parseMedicalText(text).extracted;
  const qaAgree = ExtractQa.validateQaAnswer("hba1c", "5. 40 %", 0.46, text, Extract.PARAMETERS).result;
  const combined = ExtractQa.combineWithParser(parser, [qaAgree]);
  assert.strictEqual(combined.agreed, 1);
  assert.ok(combined.items.find(e => e.parameterId === "hba1c").note.includes("agrees"));
  const qaWrong = { ...qaAgree, value: 4.2, snippet: "Hba1c (Glycosylated Hemoglobin) 5.40 % 4.2 - 5.7" };
  const flagged = ExtractQa.combineWithParser(parser, [qaWrong]);
  assert.strictEqual(flagged.disagreed, 1);
  const item = flagged.items.find(e => e.parameterId === "hba1c");
  assert.strictEqual(item.value, 5.4); // parser value stays; user decides
  assert.ok(item.warning.includes("Second reader disagreement"));
});

check("prescription text counts as medical details with no invented labs", () => {
  const r = Extract.parseMedicalText("Rx\nTab. Metformin 500 mg twice daily after food\nDr. Sharma");
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.isPrescription, true);
  assert.strictEqual(r.extracted.length, 0);
});

/* --- manual-correction picker cleanup: categories, search, auto-expand --- */
check("every food has a valid category; grouping covers all foods exactly once", () => {
  for (const f of Meal.FOODS) assert.ok(Meal.CATEGORIES.includes(f.category), f.id);
  const groups = Meal.groupedFoods("");
  assert.deepStrictEqual(groups.map(g => g.category), Meal.CATEGORIES);
  const grouped = groups.flatMap(g => g.foods.map(f => f.id));
  assert.strictEqual(grouped.length, Meal.FOODS.length);
  assert.strictEqual(new Set(grouped).size, Meal.FOODS.length);
});
check("manual picker search filters by name and category", () => {
  assert.deepStrictEqual(Meal.searchFoods("paneer").map(f => f.id), ["paneer"]);
  assert.ok(Meal.searchFoods("JALEBI").some(f => f.id === "jalebi"));
  const sweets = Meal.groupedFoods("snacks & sweets");
  assert.strictEqual(sweets.length, 1);
  assert.ok(sweets[0].foods.some(f => f.id === "nimki"));
  assert.deepStrictEqual(Meal.groupedFoods("zzz-no-match"), []);
  assert.strictEqual(Meal.searchFoods("").length, Meal.FOODS.length);
});
check("manual picker auto-expands only on failure / low confidence / needs-confirmation", () => {
  assert.strictEqual(Meal.shouldAutoExpandManual(null, null), false);
  assert.strictEqual(Meal.shouldAutoExpandManual({ status: "loading" }, null), false);
  assert.strictEqual(Meal.shouldAutoExpandManual({ status: "done", predictions: [{ id: "jalebi", score: 0.44 }] }, null), true);
  assert.strictEqual(Meal.shouldAutoExpandManual({ status: "done", predictions: [{ id: "jalebi", score: 0.25 }] }, null), true);
  assert.strictEqual(Meal.shouldAutoExpandManual({ status: "done", predictions: [{ id: "jalebi", score: 0.65 }] }, null), false);
  assert.strictEqual(Meal.shouldAutoExpandManual({ status: "done", predictions: [{ id: "jalebi", score: 0.18 }] }, null), true);
  assert.strictEqual(Meal.shouldAutoExpandManual({ status: "failed" }, null), true);
  assert.strictEqual(Meal.shouldAutoExpandManual(null, { needsConfirmation: true }), true);
  assert.strictEqual(Meal.shouldAutoExpandManual({ status: "done", predictions: [{ id: "rice", score: 0.9 }] }, { needsConfirmation: false }), false);
});


/* --- multi-user login: any Google account, role onboarding, isolation --- */
function mockCredential(claims) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  return b64({ alg: "none" }) + "." + b64(claims) + ".sig";
}
check("any verified Google account signs in — no invite list rejection", () => {
  const cfg = { GOOGLE_CLIENT_ID: "x" }; // no ALLOWLIST at all
  for (const email of ["friend.one@gmail.com", "tttiinnnniii@gmail.com", "someone@outlook.com"]) {
    const r = Auth.sessionFromCredential(
      mockCredential({ email, email_verified: true, name: "Friend", exp: 9999999999 }), cfg, 1000);
    assert.strictEqual(r.ok, true, email);
    assert.strictEqual(r.session.email, email);
    assert.strictEqual(r.session.role, null); // role chosen at onboarding / from profile
  }
  const unverified = Auth.sessionFromCredential(
    mockCredential({ email: "x@gmail.com", email_verified: false, exp: 9999999999 }), cfg, 1000);
  assert.strictEqual(unverified.ok, false);
});
check("role onboarding: patient needs upload, doctor does not, bad role rejected", () => {
  const store = memStorage();
  const patientNoFile = Profile.createProfile("p@gmail.com", "patient",
    { firstName: "P", lastName: "One", dob: "1990-01-01" }, store, NOW);
  assert.strictEqual(patientNoFile.ok, false);
  assert.ok(patientNoFile.errors.file);
  const doctor = Profile.createProfile("doc@gmail.com", "doctor",
    { firstName: "D", lastName: "Two", dob: "1985-05-05" }, store, NOW);
  assert.strictEqual(doctor.ok, true);
  assert.strictEqual(Profile.getProfile("doc@gmail.com", store).role, "doctor");
  const bad = Profile.createProfile("z@gmail.com", "admin",
    { firstName: "Z", lastName: "Z", dob: "1990-01-01", fileName: "t.pdf" }, store, NOW);
  assert.strictEqual(bad.ok, false);
  assert.ok(bad.errors.role);
  assert.deepStrictEqual(Profile.listProfiles(store).map(p => p.email), ["doc@gmail.com"]);
});
check("per-user isolation: two users on one device never share data", () => {
  const store = memStorage();
  const a = Data.loadState("a@gmail.com", { storage: store, name: "A" });
  a.meals.push({ id: "mA", name: "A lunch" });
  a.parameters.find(p => p.id === "hba1c").points.push({ date: "2026-12-01", value: 7.1 });
  a.consent.doctorAccess = true;
  Data.saveState(a, "a@gmail.com", store);
  const b = Data.loadState("b@gmail.com", { storage: store, name: "B" });
  assert.strictEqual(b.meals.length, 0);
  assert.strictEqual(b.parameters.find(p => p.id === "hba1c").points.length, 0);
  assert.strictEqual(b.consent.doctorAccess, false); // new user: doctor access off by default
  assert.strictEqual(b.nextTest, null);
  // B writes; A unchanged. Sign-out equivalent (just not loading) deletes nothing.
  b.meals.push({ id: "mB", name: "B dinner" });
  Data.saveState(b, "b@gmail.com", store);
  const aAgain = Data.loadState("A@Gmail.com", { storage: store });
  assert.deepStrictEqual(aAgain.meals.map(m => m.name), ["A lunch"]);
  assert.strictEqual(aAgain.consent.doctorAccess, true);
  // Resetting B leaves A untouched.
  Data.resetState("b@gmail.com", { storage: store });
  assert.strictEqual(Data.loadState("b@gmail.com", { storage: store }).meals.length, 0);
  assert.strictEqual(Data.loadState("a@gmail.com", { storage: store }).meals.length, 1);
});
check("seed workspace is test-entry only; real users never inherit seed/legacy data", () => {
  const store = memStorage();
  store.setItem("digi-medic-test-v1", JSON.stringify({ patient: { name: "Legacy" }, meals: [{ name: "legacy" }] }));
  const real = Data.loadState("real@gmail.com", { storage: store });
  assert.strictEqual(real.meals.length, 0);
  assert.notStrictEqual(real.patient.name, "Legacy");
  const seed = Data.loadState(Data.SEED_EMAIL, { seed: true, storage: store });
  assert.strictEqual(seed.patient.name, "Legacy"); // legacy demo migrates to seed workspace only
});
check("returning user: profile + workspace persist, route is dashboard", () => {
  const store = memStorage();
  Profile.createProfile("ret@gmail.com", "patient",
    { firstName: "Re", lastName: "Turn", dob: "1992-02-02", fileName: "rx.pdf" }, store, NOW);
  const ws = Data.loadState("ret@gmail.com", { storage: store });
  ws.records.push({ date: "2026-12-23", type: "Lab report", title: "x", detail: "y" });
  Data.saveState(ws, "ret@gmail.com", store);
  assert.strictEqual(Profile.routeFor("ret@gmail.com", store), "dashboard");
  assert.strictEqual(Profile.getProfile("ret@gmail.com", store).role, "patient");
  assert.strictEqual(Data.loadState("ret@gmail.com", { storage: store }).records.length, 1);
  assert.strictEqual(Profile.routeFor("brand.new@gmail.com", store), "onboarding");
});


/* --- onboarding must be one-time (regression: form repeated every login) --- */
check("onboarding once: sign out/in same email different case goes to dashboard", () => {
  const store = memStorage();
  const r = Profile.createProfile("BanerjeeSurajit222@Gmail.com ", "patient",
    { firstName: "Surajit", lastName: "Banerjee", dob: "1997-06-15", fileName: "report.pdf" }, store, NOW);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.profile.onboardingComplete, true);
  // sign-out clears only the session; profile lookup is by normalized email
  assert.strictEqual(Profile.routeFor("banerjeesurajit222@gmail.com", store), "dashboard");
  assert.strictEqual(Profile.routeFor(" BANERJEESURAJIT222@GMAIL.COM", store), "dashboard");
  assert.strictEqual(Profile.getProfile("banerjeesurajit222@gmail.com", store).firstName, "Surajit");
  // a different email still onboards
  assert.strictEqual(Profile.routeFor("someone.else@gmail.com", store), "onboarding");
  // re-creating is idempotent, never overwrites/resets the completed profile
  const again = Profile.createProfile("banerjeesurajit222@gmail.com", "patient",
    { firstName: "X", lastName: "Y", dob: "1990-01-01", fileName: "x.pdf" }, store, NOW);
  assert.strictEqual(again.ok, true);
  assert.strictEqual(again.profile.firstName, "Surajit");
});
check("legacy profile under old/case-variant keys is recovered and migrated", () => {
  const store = memStorage();
  store.setItem("digi-medic-profiles-v1", JSON.stringify({
    "BanerjeeSurajit222@Gmail.com": { email: "BanerjeeSurajit222@Gmail.com", role: "patient",
      firstName: "Surajit", lastName: "Banerjee", dob: "1997-06-15",
      document: { name: "report.pdf", kind: "Test report" }, createdAt: "2026-12-23T00:00:00Z" }
  }));
  assert.strictEqual(Profile.routeFor("banerjeesurajit222@gmail.com", store), "dashboard");
  const p = Profile.getProfile("banerjeesurajit222@gmail.com", store);
  assert.strictEqual(p.onboardingComplete, true);
  // healed into the canonical per-email key
  assert.ok(store.getItem("digi-medic-profile-v2:banerjeesurajit222@gmail.com"));
});
check("completed workspace without profile registry recovers (no form again)", () => {
  const store = memStorage();
  const ws = Data.emptyState("Surajit Banerjee", 29);
  ws.audit.unshift({ at: "2026-12-23 10:00", who: "Patient",
    action: "Completed onboarding profile (banerjeesurajit222@gmail.com)" });
  ws.documents.unshift({ id: "doc1", date: "2026-12-23", kind: "Test report", name: "report.pdf" });
  Data.saveState(ws, "BanerjeeSurajit222@Gmail.com", store);
  assert.strictEqual(Profile.routeFor("banerjeesurajit222@gmail.com", store), "dashboard");
  const p = Profile.getProfile("banerjeesurajit222@gmail.com", store);
  assert.strictEqual(p.firstName, "Surajit");
  assert.strictEqual(p.recoveredFromWorkspace, true);
  // empty workspace alone does NOT fake a completed profile
  const store2 = memStorage();
  Data.loadState("fresh@gmail.com", { storage: store2 });
  assert.strictEqual(Profile.routeFor("fresh@gmail.com", store2), "onboarding");
});
check("profile save failure is reported, never silently onboarded", () => {
  const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); },
    removeItem: () => {}, key: () => null, length: 0 };
  const r = Profile.createProfile("full@gmail.com", "patient",
    { firstName: "F", lastName: "Ull", dob: "1990-01-01", fileName: "t.pdf" }, full, NOW);
  assert.strictEqual(r.ok, false);
  assert.ok(/could not be saved/i.test(r.errors.storage));
});
check("incomplete onboarding draft resumes; backup export/import restores profile", () => {
  const store = memStorage();
  Profile.saveDraft("draft@gmail.com", { role: "doctor", firstName: "Dra", lastName: "Ft", dob: "1991-01-01" }, store);
  assert.strictEqual(Profile.getDraft("DRAFT@gmail.com", store).firstName, "Dra");
  assert.strictEqual(Profile.routeFor("draft@gmail.com", store), "onboarding"); // draft != completed
  Profile.createProfile("draft@gmail.com", "doctor",
    { firstName: "Dra", lastName: "Ft", dob: "1991-01-01" }, store, NOW);
  assert.strictEqual(Profile.getDraft("draft@gmail.com", store), null); // cleared on completion
  const backup = Profile.exportBackup("draft@gmail.com", store);
  const freshBrowser = memStorage(); // site data cleared / new browser
  assert.strictEqual(Profile.routeFor("draft@gmail.com", freshBrowser), "onboarding");
  const imp = Profile.importBackup(backup, "draft@gmail.com", freshBrowser);
  assert.strictEqual(imp.ok, true);
  assert.strictEqual(Profile.routeFor("draft@gmail.com", freshBrowser), "dashboard");
  assert.strictEqual(Profile.importBackup(backup, "other@gmail.com", freshBrowser).ok, false);
});

/* --- delete / edit records (patient-owned, doctor read-only) --- */
check("delete reading removes it from trends, summary, chatbot and audit-logs it", () => {
  const store = memStorage();
  const ws = Data.loadState("del@gmail.com", { storage: store });
  const h = ws.parameters.find(p => p.id === "hba1c");
  h.points.push({ id: "wrong", date: "2026-12-23", value: 12 });
  h.points.push({ id: "right", date: "2026-10-14", value: 5.3 });
  Data.saveState(ws, "del@gmail.com", store);
  const r = Data.deleteReading(ws, "hba1c", "wrong", "patient");
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.remaining, 1);
  assert.deepStrictEqual(h.points.map(p => p.value), [5.3]);
  assert.ok(ws.audit[0].action.includes("Deleted reading: HbA1c 12 %"));
  assert.ok(!Data.agentSummary(ws).join(" ").includes("12%"));
  assert.ok(!Agent.answer(ws, "patient", "Latest HbA1c?").includes("12"));
  assert.strictEqual(Data.deleteReading(ws, "hba1c", "missing", "patient").ok, false);
});
check("edit reading changes value/date, re-sorts, validates, audit-logs", () => {
  const ws = Data.emptyState("E", 30);
  const g = ws.parameters.find(p => p.id === "glucose");
  g.points.push({ id: "a", date: "2026-12-23", value: 100 });
  g.points.push({ id: "b", date: "2026-11-01", value: 95 });
  const r = Data.editReading(ws, "glucose", "a", { value: "88.8", date: "2026-10-14" }, "patient");
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(g.points.map(p => p.id), ["a", "b"]); // re-sorted by new date
  assert.strictEqual(g.points[0].value, 88.8);
  assert.ok(ws.audit[0].action.includes("Edited reading: Glucose (fasting) 100"));
  assert.strictEqual(Data.editReading(ws, "glucose", "a", { value: "abc" }, "patient").ok, false);
  assert.strictEqual(Data.editReading(ws, "glucose", "a", { date: "2999-01-01" }, "patient").ok, false);
  assert.strictEqual(g.points[0].value, 88.8); // failed edits change nothing
});
check("delete document with linked readings removes both; without keeps readings", () => {
  const build = () => {
    const ws = Data.emptyState("D", 30);
    ws.documents.push({ id: "docX", date: "2026-10-14", kind: "Test report", name: "report.pdf", verified: true });
    ws.records.push({ id: "recX", docId: "docX", date: "2026-10-14", type: "Lab report", title: "Uploaded", detail: "x" });
    ws.parameters.find(p => p.id === "hba1c").points.push({ id: "p1", date: "2026-10-14", value: 12, sourceDocId: "docX" });
    ws.parameters.find(p => p.id === "glucose").points.push({ id: "p2", date: "2026-10-14", value: 100, sourceDocId: "docX" });
    ws.parameters.find(p => p.id === "glucose").points.push({ id: "p3", date: "2026-09-01", value: 90 });
    return ws;
  };
  let ws = build();
  assert.strictEqual(Data.readingsFromDocument(ws, "docX").length, 2);
  let r = Data.deleteDocument(ws, "docX", { deleteLinkedReadings: true }, "patient");
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.removedReadings, 2);
  assert.strictEqual(ws.documents.length, 0);
  assert.strictEqual(ws.records.length, 0);
  assert.strictEqual(ws.parameters.find(p => p.id === "hba1c").points.length, 0);
  assert.deepStrictEqual(ws.parameters.find(p => p.id === "glucose").points.map(p => p.id), ["p3"]);
  assert.ok(ws.audit[0].action.includes("Deleted test report: report.pdf"));
  ws = build();
  r = Data.deleteDocument(ws, "docX", { deleteLinkedReadings: false }, "patient");
  assert.strictEqual(r.keptReadings, 2);
  assert.strictEqual(ws.parameters.find(p => p.id === "hba1c").points.length, 1);
  assert.strictEqual(ws.parameters.find(p => p.id === "hba1c").points[0].sourceDocId, undefined);
});
check("delete prescription + history record, audit-logged", () => {
  const ws = Data.seed();
  assert.strictEqual(Data.deletePrescription(ws, "rx1", "patient").ok, true);
  assert.strictEqual(ws.prescriptions.length, 0);
  assert.ok(ws.audit[0].action.includes("Deleted prescription record"));
  assert.strictEqual(Data.deleteRecord(ws, "rec1", "patient").ok, true);
  assert.ok(!ws.records.some(r => r.id === "rec1"));
  assert.ok(ws.audit[0].action.includes("Deleted history record"));
});
check("doctor cannot delete or edit patient records (read-only)", () => {
  const ws = Data.seed();
  ws.documents[0].id = "doc1";
  ws.parameters.find(p => p.id === "hba1c").points[0].sourceDocId = "doc1";
  for (const attempt of [
    () => Data.deleteReading(ws, "hba1c", "pt-h2", "doctor"),
    () => Data.editReading(ws, "hba1c", "pt-h2", { value: 1 }, "doctor"),
    () => Data.deleteDocument(ws, "doc1", { deleteLinkedReadings: true }, "doctor"),
    () => Data.deletePrescription(ws, "rx1", "doctor"),
    () => Data.deleteRecord(ws, "rec1", "doctor"),
    () => Data.deleteReading(ws, "hba1c", "pt-h2", null)
  ]) {
    const r = attempt();
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.includes("Only the patient"));
  }
  assert.strictEqual(ws.parameters.find(p => p.id === "hba1c").points.length, 2);
  assert.strictEqual(ws.documents.length, 3);
  assert.strictEqual(ws.prescriptions.length, 1);
  assert.strictEqual(ws.records.length, 4);
});
check("delete isolation: removing one user's records leaves the other untouched; seed reset restores", () => {
  const store = memStorage();
  const a = Data.loadState("a2@gmail.com", { storage: store });
  a.parameters.find(p => p.id === "hba1c").points.push({ id: "pa", date: "2026-12-01", value: 9.9 });
  Data.saveState(a, "a2@gmail.com", store);
  const b = Data.loadState("b2@gmail.com", { storage: store });
  b.parameters.find(p => p.id === "hba1c").points.push({ id: "pb", date: "2026-12-01", value: 6.1 });
  Data.saveState(b, "b2@gmail.com", store);
  Data.deleteReading(a, "hba1c", "pa", "patient");
  Data.saveState(a, "a2@gmail.com", store);
  assert.strictEqual(Data.loadState("a2@gmail.com", { storage: store })
    .parameters.find(p => p.id === "hba1c").points.length, 0);
  assert.strictEqual(Data.loadState("b2@gmail.com", { storage: store })
    .parameters.find(p => p.id === "hba1c").points.length, 1);
  // Seed data deletable, reset restores it.
  const seed = Data.loadState(Data.SEED_EMAIL, { seed: true, storage: store });
  Data.deleteReading(seed, "hba1c", "pt-h2", "patient");
  Data.deletePrescription(seed, "rx1", "patient");
  Data.saveState(seed, Data.SEED_EMAIL, store);
  const restored = Data.resetState(Data.SEED_EMAIL, { seed: true, storage: store });
  assert.strictEqual(restored.parameters.find(p => p.id === "hba1c").points.length, 2);
  assert.strictEqual(restored.prescriptions.length, 1);
});
check("legacy points/records without ids get stable ids for delete/edit", () => {
  const ws = Data.emptyState("L", 40);
  ws.parameters[0].points.push({ date: "2026-01-01", value: 110 });
  ws.records.push({ date: "2026-01-01", type: "Lab report", title: "Old", detail: "" });
  ws.prescriptions.push({ date: "2026-01-02", doctor: "Dr", items: [], note: "" });
  Data.ensureIds(ws);
  const ptId = ws.parameters[0].points[0].id;
  assert.ok(ptId && ws.records[0].id && ws.prescriptions[0].id);
  Data.ensureIds(ws);
  assert.strictEqual(ws.parameters[0].points[0].id, ptId); // stable
  assert.strictEqual(Data.deleteReading(ws, "glucose", ptId, "patient").ok, true);
});

/* --- citations + approval-before-write (24 Dec 2026) --- */
check("chatbot cites exact source records (type, date, value, source line)", () => {
  const ws = Data.seed();
  const r = Agent.answerWithCitations(ws, "patient", "Latest HbA1c?");
  assert.ok(r.citations.length >= 2);
  const latest = r.citations[0];
  assert.strictEqual(latest.type, "Reading");
  assert.strictEqual(latest.date, "2026-12-03");
  assert.ok(latest.value.includes("7.6"));
  assert.ok(latest.source.includes("HbA1c 7.6"), latest.source);
  assert.ok(latest.source.includes("hba1c-report-dec.pdf"), latest.source);
  const text = Agent.answer(ws, "patient", "Latest HbA1c?");
  assert.ok(text.includes("Sources:") && text.includes("[1] Reading"));
});
check("no matching record: says No record found, invents nothing, no citations", () => {
  const ws = Data.emptyState("N", 30);
  const r = Agent.answerWithCitations(ws, "patient", "Latest HbA1c?");
  assert.ok(r.text.startsWith("No record found"));
  assert.strictEqual(r.citations.length, 0);
  assert.ok(!/\d+(\.\d+)?\s*%/.test(r.text.replace("Reference band: 4–6.5 %", "")));
  assert.ok(Agent.answer(ws, "patient", "What meals are logged?").includes("No record found"));
  assert.ok(Agent.answer(ws, "patient", "When is my next test?").includes("No record found"));
});
check("meal/peak answers cite the meal records used", () => {
  const ws = Data.seed();
  const r = Agent.answerWithCitations(ws, "patient", "Any peaks above 200?");
  assert.strictEqual(r.citations.length, 1);
  assert.strictEqual(r.citations[0].type, "Meal");
  assert.ok(r.citations[0].value.includes("231"));
});
check("proposal gate: proposed/rejected cannot write, approved (edited) can", () => {
  const pr = Data.makeProposal("extracted-readings", [{ value: 7.6 }], "report.pdf");
  assert.strictEqual(pr.status, "proposed");
  assert.strictEqual(Data.proposalCanWrite(pr), false);
  assert.strictEqual(Data.approveProposal(pr, [{ value: 7.4 }]).ok, true); // patient edit
  assert.strictEqual(Data.proposalCanWrite(pr), true);
  assert.strictEqual(pr.payload[0].value, 7.4);
  assert.strictEqual(Data.approveProposal(pr).ok, false); // no double-approve
  const meal = Data.makeProposal("meal-entry", { name: "x" }, "photo.jpg");
  assert.strictEqual(Data.rejectProposal(meal).ok, true);
  assert.strictEqual(Data.proposalCanWrite(meal), false);
  assert.strictEqual(Data.approveProposal(meal).ok, false); // rejected stays rejected
});
check("dashboard summary carries source citations", () => {
  const lines = Data.agentSummary(Data.seed()).join(" ");
  assert.ok(lines.includes("[source:"), lines);
  assert.ok(lines.includes("meal log"));
});

check("indian-food head v3: shipped JSON, 66 classes, all map to foods, calibrated probs", () => {
  const fs = require("fs");
  const head = JSON.parse(fs.readFileSync(__dirname + "/indian-food-head-v3.json", "utf8"));
  assert.strictEqual(head.classes.length, 66);
  assert.strictEqual(head.dim, FoodVision.EMBED_DIM);
  const ids = new Set(Meal.FOODS.map(f => f.id));
  for (const c of head.classes) assert.ok(ids.has(FoodVision.HEAD_CLASS_MAP[c]), c);
  for (const c of ["roti", "thukpa", "pizza", "burger", "popcorn", "maggi-instant-noodles"])
    assert.ok(head.classes.includes(c), c);
  const preds = FoodVision.scoreWithHead(new Array(512).fill(0.01), head);
  assert.strictEqual(preds.length, 66);
  assert.ok(Math.abs(preds.reduce((a, p) => a + p.score, 0) - 1) < 1e-6);
  assert.ok(preds[0].score >= preds[1].score && preds[1].score >= preds[2].score);
});
check("merge: confident head autofills, low confidence below 0.60, zero-shot-only rice can win", () => {
  const zero = [{ id: "roti", score: 0.3 }, { id: "rice", score: 0.05 }, { id: "dal", score: 0.01 }];
  const merged = FoodVision.mergePredictions(zero,
    [{ id: "roti", score: 0.9 }, { id: "paratha", score: 0.06 }, { id: "naan", score: 0.02 }]);
  assert.strictEqual(merged[0].id, "roti");
  assert.ok(merged[0].score >= FoodVision.REJECT_THRESHOLD, merged[0].score);
  assert.ok(merged.slice(0, 3).some(p => p.id === "paratha"));
  const unsure = FoodVision.mergePredictions(zero,
    [{ id: "roti", score: 0.4 }, { id: "paratha", score: 0.35 }, { id: "sabzi", score: 0.1 }]);
  assert.ok(unsure[0].score < 0.5, unsure[0].score);
  const rice = FoodVision.mergePredictions(
    [{ id: "rice", score: 0.95 }, { id: "roti", score: 0.02 }],
    [{ id: "rajma-chawal", score: 0.4 }, { id: "khichdi", score: 0.3 }]);
  assert.strictEqual(rice[0].id, "rice");
  assert.ok(rice[0].score >= 0.6);
  assert.strictEqual(FoodVision.REJECT_THRESHOLD, 0.6);
});

check("model log: empty log is honest (null accuracy, no fake data)", () => {
  const s = ModelLog.summarize([]);
  assert.strictEqual(s.total, 0); assert.strictEqual(s.scored, 0);
  assert.strictEqual(s.top1Accuracy, null); assert.strictEqual(s.top3Accuracy, null);
  assert.strictEqual(s.calibrationGap, null);
  assert.ok(s.buckets.every(b => b.count === 0 && b.accuracy === null));
  assert.strictEqual(s.buckets.length, 5); // below-60 + 60-70..90-100
});
check("model log: approve/correct/reject/pending scoring + buckets + calibration", () => {
  const storage = memStorage();
  const email = "Suro@Example.com";
  const pred = (id, score, head, zero) => ({ id, score, headScore: head, zeroScore: zero, source: "indian-head+clip" });
  // 1: confident correct roti (90-100 bucket)
  const e1 = ModelLog.addEntry(email, ModelLog.makeEntry(
    [pred("roti", 0.94, 0.97, 0.8), pred("paratha", 0.04, 0.02, 0.1)], { fileName: "01-roti.jpg" }), storage);
  assert.strictEqual(e1.unsure, false); assert.strictEqual(e1.status, "pending");
  ModelLog.finalizeEntry(email, e1.id, ["roti"], storage);
  // 2: confident wrong: predicted roti 82%, actually paratha (in top-3)
  const e2 = ModelLog.addEntry(email, ModelLog.makeEntry(
    [pred("roti", 0.82, 0.9, 0.5), pred("paratha", 0.12, 0.08, 0.3)], { fileName: "02.jpg" }), storage);
  const f2 = ModelLog.finalizeEntry(email, e2.id, ["paratha"], storage);
  assert.strictEqual(f2.status, "corrected");
  assert.strictEqual(f2.correctTop1, false); assert.strictEqual(f2.correctTop3, true);
  // 3: unsure 40% idli, corrected to idli via top-3 tap (below-60 bucket, correct)
  const e3 = ModelLog.addEntry(email, ModelLog.makeEntry(
    [pred("dosa", 0.4, 0.45, 0.2), pred("idli", 0.35, 0.4, 0.15)], { fileName: "03-idli.jpg" }), storage);
  assert.strictEqual(e3.unsure, true);
  ModelLog.finalizeEntry(email, e3.id, ["idli"], storage);
  // 4: rejected + 5: pending — counted, never scored
  const e4 = ModelLog.addEntry(email, ModelLog.makeEntry([pred("dal", 0.7, 0.8, 0.3)], {}), storage);
  ModelLog.rejectEntry(email, e4.id, storage);
  ModelLog.addEntry(email, ModelLog.makeEntry([pred("sabji", 0.65, 0.7, 0.4)], {}), storage);
  const entries = ModelLog.loadLog(email.toLowerCase(), storage);
  assert.strictEqual(entries.length, 5);
  const s = ModelLog.summarize(entries);
  assert.strictEqual(s.scored, 3); assert.strictEqual(s.rejected, 1); assert.strictEqual(s.pending, 1);
  assert.strictEqual(s.top1Correct, 1); assert.strictEqual(s.top3Correct, 3);
  assert.ok(Math.abs(s.top1Accuracy - 1 / 3) < 1e-9);
  assert.strictEqual(s.top3Accuracy, 1);
  const b90100 = s.buckets.find(b => b.id === "90-100");
  assert.strictEqual(b90100.count, 1); assert.strictEqual(b90100.accuracy, 1);
  const b8090 = s.buckets.find(b => b.id === "80-90");
  assert.strictEqual(b8090.count, 1); assert.strictEqual(b8090.accuracy, 0);
  assert.ok(b8090.calibrationGap < -0.8, "over-confident bucket has negative gap");
  const blt50 = s.buckets.find(b => b.id === "lt60");
  assert.strictEqual(blt50.count, 1); assert.strictEqual(blt50.correct, 0);
  const roti = s.perDish.find(d => d.id === "roti");
  assert.strictEqual(roti.count, 2); assert.strictEqual(roti.correct, 1); assert.strictEqual(roti.accuracy, 0.5);
  assert.deepStrictEqual(s.confusions[0], { predictedId: "roti", finalId: "paratha", count: 1 });
  // CSV export carries parameters; clear empties only this user's log
  const csv = ModelLog.toCsv(entries);
  assert.ok(csv.startsWith("at,fileName,status,predictedId,confidence,headScore,zeroScore"));
  assert.ok(csv.includes("01-roti.jpg") && csv.includes("corrected"));
  ModelLog.clearLog(email, storage);
  assert.strictEqual(ModelLog.loadLog(email, storage).length, 0);
});
check("model log: latest parameters + hypothetical approve vs correct (pending unscored)", () => {
  const storage = memStorage();
  const email = "latest@example.com";
  const pred = (id, score, head, zero) => ({ id, score, headScore: head, zeroScore: zero, source: "indian-head+clip" });
  assert.strictEqual(ModelLog.bucketFor(0.85).id, "80-90");
  assert.strictEqual(ModelLog.bucketFor(0.49).id, "lt60");
  assert.strictEqual(ModelLog.bucketFor(1).id, "90-100");
  assert.strictEqual(ModelLog.bucketFor(null), null);
  // One scored correct entry as base, then a pending 85% entry.
  const e1 = ModelLog.addEntry(email, ModelLog.makeEntry([pred("idli", 0.9, 0.95, 0.7)], {}), storage);
  ModelLog.finalizeEntry(email, e1.id, ["idli"], storage);
  const pending = ModelLog.addEntry(email, ModelLog.makeEntry(
    [pred("roti", 0.85, 0.9, 0.5), pred("paratha", 0.1, 0.08, 0.3)], { fileName: "x.jpg" }), storage);
  const entries = ModelLog.loadLog(email, storage);
  // Aggregate stays honest: pending not scored.
  assert.strictEqual(ModelLog.summarize(entries).scored, 1);
  const h = ModelLog.hypothetical(entries, pending);
  assert.strictEqual(h.bucket.id, "80-90"); assert.strictEqual(h.baseScored, 1);
  assert.strictEqual(h.ifCorrect.scored, 2); assert.strictEqual(h.ifCorrect.top1Accuracy, 1);
  assert.ok(Math.abs(h.ifCorrect.meanConfidence - 0.875) < 1e-9);
  assert.ok(Math.abs(h.ifCorrect.calibrationGap - 0.125) < 1e-9);
  assert.strictEqual(h.ifCorrect.bucketAccuracy, 1);
  assert.strictEqual(h.ifCorrected.top1Accuracy, 0.5);
  assert.ok(Math.abs(h.ifCorrected.calibrationGap - (0.5 - 0.875)) < 1e-9);
  assert.strictEqual(h.ifCorrected.bucketAccuracy, 0);
  // Already-scored entry is excluded from base (no double count).
  const scoredEntry = entries.find(e => e.id === e1.id);
  assert.strictEqual(ModelLog.hypothetical(entries, scoredEntry).baseScored, 0);
  // Failed entry has no hypothetical.
  assert.strictEqual(ModelLog.hypothetical(entries, ModelLog.makeEntry([], {})), null);
});

console.log("\n" + passed + " tests passed");
