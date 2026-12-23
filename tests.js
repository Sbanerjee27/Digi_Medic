/* Digi Medic — node tests. Run: node tests.js */
"use strict";
const assert = require("assert");
const Profile = require("./profile.js");
const Meal = require("./meal-agent.js");
const Agent = require("./agent.js");

let passed = 0;
function check(name, fn) { fn(); passed++; console.log("✓", name); }
function memStorage() {
  const map = {};
  return {
    getItem: k => (k in map ? map[k] : null),
    setItem: (k, v) => { map[k] = String(v); },
    removeItem: k => { delete map[k]; }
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
check("photo with no confirmed items asks, never fakes recognition", () => {
  const a = Meal.assessMeal({ items: [], fileName: "IMG_1234.jpg" });
  assert.strictEqual(a.needsConfirmation, true);
  assert.ok(a.message.includes("can't identify"));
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

console.log("\n" + passed + " tests passed");
