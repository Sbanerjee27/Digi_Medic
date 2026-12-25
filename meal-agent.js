/* Digi Medic — meal-photo agent (test phase).
 *
 * The patient adds a photograph of the meal; the agent assesses it,
 * autofills carbs/protein (plus calories/fat/fibre), and writes a
 * recommendation when the meal is not ideal for a diabetic patient
 * (high carb load, low protein/fibre, refined items). Recommendations are
 * practical — portion, pairing, a post-meal walk, a swap — and never
 * insulin or dose advice.
 *
 * IDENTIFICATION: food-vision.js runs an open CLIP model entirely in the
 * browser (free for lifetime — no paid API/key/trial; photo never leaves
 * the device) and identifies the food from the photo itself. This module
 * turns the identified item(s) into approximate macros from the built-in
 * Indian-food nutrition table below, labelled as estimates with the
 * model's confidence, and every autofilled value stays editable. Manual
 * chips remain as correction/fallback if the model cannot load.
 */
(function (global) {
  "use strict";

  /* Per-portion nutrition estimates for common Indian meals.
     carbs/protein/fat/fibre in grams, calories in kcal. Estimates only. */
  var FOODS = [
    { id: "rice", label: "Rice (1 cup cooked)", category: "Staples",      carbs: 45, protein: 4,  calories: 240, fat: 1,  fibre: 1 },
    { id: "roti", label: "Roti (1)", category: "Staples",                 carbs: 15, protein: 3,  calories: 70,  fat: 1,  fibre: 2 },
    { id: "dal", label: "Dal (1 cup)", category: "Protein",              carbs: 20, protein: 9,  calories: 180, fat: 4,  fibre: 8 },
    { id: "sabji", label: "Sabji (1 cup)", category: "Vegetables, fruit & dairy",            carbs: 10, protein: 3,  calories: 120, fat: 6,  fibre: 4 },
    { id: "egg", label: "Egg (1)", category: "Protein",                  carbs: 1,  protein: 6,  calories: 70,  fat: 5,  fibre: 0 },
    { id: "chicken", label: "Chicken (100 g)", category: "Protein",          carbs: 0,  protein: 27, calories: 165, fat: 4,  fibre: 0 },
    { id: "fish", label: "Fish (100 g)", category: "Protein",             carbs: 0,  protein: 22, calories: 140, fat: 5,  fibre: 0 },
    { id: "paneer", label: "Paneer (100 g)", category: "Protein",           carbs: 3,  protein: 18, calories: 265, fat: 20, fibre: 0 },
    { id: "curd", label: "Curd (200 g)", category: "Vegetables, fruit & dairy",             carbs: 9,  protein: 7,  calories: 120, fat: 6,  fibre: 0 },
    { id: "milk", label: "Milk (250 ml)", category: "Vegetables, fruit & dairy",            carbs: 12, protein: 8,  calories: 150, fat: 8,  fibre: 0 },
    { id: "chia", label: "Chia seeds (1 tbsp)", category: "Vegetables, fruit & dairy",      carbs: 5,  protein: 2,  calories: 60,  fat: 4,  fibre: 4 },
    { id: "salad", label: "Salad (1 cup)", category: "Vegetables, fruit & dairy",            carbs: 5,  protein: 2,  calories: 35,  fat: 0,  fibre: 3 },
    { id: "oats", label: "Oats (40 g dry)", category: "Breakfast",          carbs: 27, protein: 5,  calories: 150, fat: 3,  fibre: 4 },
    { id: "potato", label: "Potato (1 medium)", category: "Staples",        carbs: 26, protein: 3,  calories: 130, fat: 0,  fibre: 3 },
    { id: "banana", label: "Banana (1)", category: "Vegetables, fruit & dairy",               carbs: 27, protein: 1,  calories: 105, fat: 0,  fibre: 3 },
    { id: "biryani", label: "Biryani (1 plate)", category: "Meals & mains",        carbs: 65, protein: 18, calories: 550, fat: 18, fibre: 4 },
    { id: "bread", label: "Bread (1 slice)", category: "Staples",          carbs: 14, protein: 3,  calories: 80,  fat: 1,  fibre: 1, refined: true },
    { id: "nimki", label: "Nimki (30 g)", category: "Snacks & sweets",             carbs: 18, protein: 2,  calories: 150, fat: 8,  fibre: 1, refined: true },
    { id: "samosa", label: "Samosa (1)", category: "Snacks & sweets",               carbs: 25, protein: 4,  calories: 260, fat: 15, fibre: 2, refined: true },
    { id: "sweet-tea", label: "Sweetened tea (1 cup)", category: "Snacks & sweets", carbs: 10, protein: 0,  calories: 50,  fat: 0,  fibre: 0, refined: true, sugary: true },
    { id: "jalebi", label: "Jalebi/Imarti (2 pieces)", category: "Snacks & sweets", carbs: 38, protein: 1,  calories: 260, fat: 12, fibre: 0, refined: true, sugary: true },
    { id: "gulab-jamun", label: "Gulab jamun (2)", category: "Snacks & sweets",      carbs: 36, protein: 3,  calories: 300, fat: 15, fibre: 0, refined: true, sugary: true },
    { id: "rasgulla", label: "Rasgulla (2)", category: "Snacks & sweets",            carbs: 30, protein: 4,  calories: 180, fat: 2,  fibre: 0, sugary: true },
    { id: "pakora", label: "Pakora (100 g)", category: "Snacks & sweets",           carbs: 20, protein: 4,  calories: 280, fat: 18, fibre: 2, refined: true },
    { id: "dosa", label: "Dosa (1)", category: "Breakfast",                 carbs: 35, protein: 5,  calories: 220, fat: 6,  fibre: 2 },
    { id: "idli", label: "Idli (2)", category: "Breakfast",                 carbs: 30, protein: 4,  calories: 140, fat: 1,  fibre: 1 },
    { id: "vada", label: "Vada (2)", category: "Breakfast",                 carbs: 20, protein: 4,  calories: 180, fat: 10, fibre: 2, refined: true },
    { id: "upma", label: "Upma (1 cup)", category: "Breakfast",             carbs: 35, protein: 5,  calories: 230, fat: 8,  fibre: 3 },
    { id: "poha", label: "Poha (1 cup)", category: "Breakfast",             carbs: 40, protein: 5,  calories: 250, fat: 8,  fibre: 3 },
    { id: "khichdi", label: "Khichdi (1 plate)", category: "Meals & mains",        carbs: 50, protein: 10, calories: 350, fat: 8,  fibre: 6 },
    { id: "paratha", label: "Paratha (1)", category: "Breakfast",              carbs: 30, protein: 4,  calories: 220, fat: 10, fibre: 2, refined: true },
    { id: "chole", label: "Chole (1 cup)", category: "Protein",            carbs: 35, protein: 10, calories: 300, fat: 12, fibre: 10 },
    { id: "rajma", label: "Rajma (1 cup)", category: "Protein",            carbs: 35, protein: 11, calories: 290, fat: 8,  fibre: 11 },
    { id: "butter-chicken", label: "Butter chicken (1 cup)", category: "Meals & mains", carbs: 10, protein: 25, calories: 350, fat: 22, fibre: 2 },
    { id: "pav-bhaji", label: "Pav bhaji (1 plate)", category: "Meals & mains",    carbs: 45, protein: 8,  calories: 400, fat: 18, fibre: 6, refined: true },
    { id: "momos", label: "Momos (6)", category: "Meals & mains",                carbs: 35, protein: 8,  calories: 280, fat: 8,  fibre: 2 },
    { id: "noodles", label: "Noodles (1 plate)", category: "Meals & mains",        carbs: 55, protein: 9,  calories: 420, fat: 14, fibre: 4, refined: true },
    { id: "pizza", label: "Pizza (1 slice)", category: "Meals & mains",          carbs: 36, protein: 12, calories: 285, fat: 10, fibre: 2, refined: true },
    { id: "burger", label: "Burger (1)", category: "Meals & mains",               carbs: 40, protein: 20, calories: 550, fat: 28, fibre: 2, refined: true },
    { id: "fries", label: "French fries (medium)", category: "Snacks & sweets",    carbs: 43, protein: 4,  calories: 365, fat: 17, fibre: 4, refined: true },
    { id: "apple", label: "Apple (1)", category: "Vegetables, fruit & dairy",                carbs: 25, protein: 0,  calories: 95,  fat: 0,  fibre: 4 },
    { id: "cake", label: "Cake (1 slice)", category: "Snacks & sweets",           carbs: 45, protein: 4,  calories: 350, fat: 16, fibre: 1, refined: true, sugary: true },
    { id: "ice-cream", label: "Ice cream (1 scoop)", category: "Snacks & sweets",    carbs: 24, protein: 3,  calories: 210, fat: 11, fibre: 0, sugary: true },
    /* Added 24 Dec 2026 for the trained Indian-food head (28 classes):
       every head class must map to a nutrition-table food. Macros are
       per-portion estimates, editable like all others. */
    { id: "dabeli", label: "Dabeli (1)", category: "Snacks & sweets",           carbs: 38, protein: 6,  calories: 320, fat: 14, fibre: 4, refined: true },
    { id: "dhokla", label: "Dhokla (2 pieces)", category: "Breakfast",          carbs: 30, protein: 6,  calories: 200, fat: 6,  fibre: 3 },
    { id: "kathi-roll", label: "Kathi roll (1)", category: "Meals & mains",      carbs: 45, protein: 12, calories: 380, fat: 16, fibre: 4, refined: true },
    { id: "kofta", label: "Kofta curry (1 cup)", category: "Meals & mains",     carbs: 18, protein: 8,  calories: 320, fat: 22, fibre: 4 },
    { id: "naan", label: "Naan (1)", category: "Staples",                        carbs: 45, protein: 6,  calories: 260, fat: 6,  fibre: 2, refined: true },
    { id: "panipuri", label: "Panipuri (6)", category: "Snacks & sweets",        carbs: 30, protein: 4,  calories: 220, fat: 8,  fibre: 3, refined: true },
    { id: "vada-pav", label: "Vada pav (1)", category: "Snacks & sweets",        carbs: 42, protein: 7,  calories: 320, fat: 14, fibre: 4, refined: true },
    { id: "egg-curry", label: "Egg curry (1 cup)", category: "Protein",         carbs: 8,  protein: 13, calories: 220, fat: 16, fibre: 2 },
    { id: "kulfi", label: "Kulfi (1)", category: "Snacks & sweets",              carbs: 28, protein: 5,  calories: 240, fat: 12, fibre: 0, sugary: true },
    { id: "rajma-chawal", label: "Rajma chawal (1 plate)", category: "Meals & mains", carbs: 70, protein: 14, calories: 520, fat: 10, fibre: 11 },
    { id: "thukpa", label: "Thukpa (1 bowl)", category: "Meals & mains", carbs: 45, protein: 15, calories: 380, fat: 10, fibre: 4 },
    { id: "fried-rice", label: "Fried rice (1 plate)", category: "Meals & mains", carbs: 60, protein: 9, calories: 450, fat: 14, fibre: 3, refined: true },
    { id: "omelette", label: "Omelette (2 eggs)", category: "Protein", carbs: 2, protein: 12, calories: 180, fat: 14, fibre: 0 },
    { id: "puri", label: "Puri (2)", category: "Staples", carbs: 30, protein: 4, calories: 260, fat: 14, fibre: 2, refined: true },
    { id: "chicken-curry", label: "Chicken curry (1 cup)", category: "Meals & mains", carbs: 8, protein: 24, calories: 300, fat: 18, fibre: 2 },
    { id: "fish-curry", label: "Fish curry (1 cup)", category: "Meals & mains", carbs: 6, protein: 22, calories: 260, fat: 15, fibre: 2 },
    { id: "chaat", label: "Chaat (1 plate)", category: "Snacks & sweets", carbs: 45, protein: 7, calories: 350, fat: 14, fibre: 6, refined: true },
    { id: "sandwich", label: "Sandwich (1)", category: "Meals & mains", carbs: 35, protein: 10, calories: 320, fat: 12, fibre: 3, refined: true },
    { id: "pasta", label: "Pasta (1 plate)", category: "Meals & mains", carbs: 60, protein: 12, calories: 480, fat: 16, fibre: 5, refined: true },
    { id: "fruit", label: "Fruit (1 serving)", category: "Vegetables, fruit & dairy", carbs: 20, protein: 1, calories: 90, fat: 0, fibre: 3 },
    { id: "tea", label: "Tea, unsweetened (1 cup)", category: "Snacks & sweets", carbs: 2, protein: 1, calories: 20, fat: 1, fibre: 0 },
    { id: "coffee", label: "Coffee (1 cup)", category: "Snacks & sweets", carbs: 4, protein: 1, calories: 40, fat: 1, fibre: 0 },
    { id: "soup", label: "Soup (1 bowl)", category: "Meals & mains", carbs: 18, protein: 6, calories: 150, fat: 5, fibre: 3 },
    { id: "sweets", label: "Sweets / mishti (2 pieces)", category: "Snacks & sweets", carbs: 35, protein: 4, calories: 280, fat: 12, fibre: 1, sugary: true },
    { id: "kebab", label: "Kebab (4 pieces)", category: "Protein", carbs: 6, protein: 22, calories: 280, fat: 18, fibre: 1 },
    { id: "thali", label: "Thali (1 plate)", category: "Meals & mains", carbs: 80, protein: 20, calories: 700, fat: 25, fibre: 10 },
    { id: "uttapam", label: "Uttapam (1)", category: "Breakfast", carbs: 40, protein: 6, calories: 280, fat: 9, fibre: 3 },
    { id: "misal-pav", label: "Misal pav (1 plate)", category: "Meals & mains", carbs: 55, protein: 12, calories: 450, fat: 18, fibre: 8, refined: true },
    { id: "chaas", label: "Chaas (1 glass)", category: "Vegetables, fruit & dairy", carbs: 6, protein: 3, calories: 60, fat: 2, fibre: 0 },
    { id: "falooda", label: "Falooda (1 glass)", category: "Snacks & sweets", carbs: 45, protein: 6, calories: 320, fat: 8, fibre: 2, sugary: true },
    { id: "popcorn", label: "Popcorn (3 cups)", category: "Snacks & sweets", carbs: 18, protein: 3, calories: 130, fat: 6, fibre: 4 },
    { id: "chocolate", label: "Chocolate (40 g)", category: "Snacks & sweets", carbs: 24, protein: 3, calories: 220, fat: 13, fibre: 3, sugary: true },
    { id: "biscuit", label: "Biscuits/cookies (4)", category: "Snacks & sweets", carbs: 28, protein: 3, calories: 200, fat: 9, fibre: 1, refined: true, sugary: true },
    { id: "maggi", label: "Maggi / instant noodles (1 pack)", category: "Meals & mains", carbs: 52, protein: 8, calories: 400, fat: 16, fibre: 3, refined: true },
    { id: "snack-mix", label: "Snack mix / nimki-style (30 g)", category: "Snacks & sweets", carbs: 18, protein: 3, calories: 160, fat: 9, fibre: 2, refined: true }
  ];

  /* Manual-correction picker organisation (23 Dec 2026 cleanup): the 40+
     chips used to fill the whole mobile screen. They now sit behind a
     collapsed "Correct manually" toggle, grouped by category with search.
     All foods remain available; nothing is hidden from the picker. */
  var CATEGORIES = ["Staples", "Protein", "Breakfast", "Meals & mains",
    "Vegetables, fruit & dairy", "Snacks & sweets"];

  function searchFoods(query) {
    var q = String(query || "").trim().toLowerCase();
    if (!q) return FOODS.slice();
    return FOODS.filter(function (f) {
      return (f.id + " " + f.label + " " + f.category).toLowerCase().indexOf(q) !== -1;
    });
  }

  /* [{category, foods:[...]}] in display order, empty groups omitted. */
  function groupedFoods(query) {
    var matches = searchFoods(query);
    return CATEGORIES.map(function (category) {
      return { category: category, foods: matches.filter(function (f) { return f.category === category; }) };
    }).filter(function (g) { return g.foods.length; });
  }

  /* The manual picker stays collapsed by default; it auto-expands only
     when the agent needs the user's help: identification failed, came back
     below the 0.60 autofill threshold ("Not sure — pick one"), or the
     assessment needs confirmation. */
  function shouldAutoExpandManual(vision, assessment) {
    if (assessment && assessment.needsConfirmation) return true;
    if (!vision) return false;
    if (vision.status === "failed") return true;
    if (vision.status === "done" && vision.predictions && vision.predictions.length &&
        vision.predictions[0].score < 0.6) return true;
    return false;
  }

  var BY_ID = {};
  FOODS.forEach(function (f) { BY_ID[f.id] = f; });

  var FILENAME_HINTS = [
    ["rice", "rice"], ["roti", "roti"], ["dal", "dal"], ["sabji", "sabji"],
    ["sabzi", "sabji"], ["egg", "egg"], ["chicken", "chicken"], ["fish", "fish"],
    ["paneer", "paneer"], ["nimki", "nimki"], ["biryani", "biryani"],
    ["samosa", "samosa"], ["oats", "oats"], ["salad", "salad"], ["milk", "milk"],
    ["jalebi", "jalebi"], ["imarti", "jalebi"], ["dosa", "dosa"], ["idli", "idli"], ["pakora", "pakora"]
  ];

  function itemsFromFilename(fileName) {
    var lower = String(fileName || "").toLowerCase();
    var found = [];
    FILENAME_HINTS.forEach(function (pair) {
      if (lower.indexOf(pair[0]) !== -1 && found.indexOf(pair[1]) === -1) found.push(pair[1]);
    });
    return found.map(function (id) { return { id: id, portions: 1 }; });
  }

  /* items: [{id, portions}] -> macro totals (rounded). Unknown ids ignored. */
  function estimateMacros(items) {
    var totals = { carbs: 0, protein: 0, calories: 0, fat: 0, fibre: 0 };
    (items || []).forEach(function (it) {
      var food = BY_ID[it.id];
      if (!food) return;
      var portions = Math.max(0, Number(it.portions) || 0);
      ["carbs", "protein", "calories", "fat", "fibre"].forEach(function (k) {
        totals[k] += food[k] * portions;
      });
    });
    Object.keys(totals).forEach(function (k) { totals[k] = Math.round(totals[k]); });
    return totals;
  }

  function carbLevel(carbs) {
    if (carbs <= 30) return "Light";
    if (carbs <= 60) return "Moderate";
    return "Heavy";
  }

  /* Diabetic-context recommendation. Returns {ideal, issues, text}.
     Never insulin/dose advice. */
  function recommend(macros, items) {
    var issues = [];
    var tips = [];
    var refined = (items || []).filter(function (it) { return BY_ID[it.id] && BY_ID[it.id].refined; });
    if (macros.carbs > 60) {
      issues.push("high carb load (~" + macros.carbs + " g)");
      tips.push("try a smaller rice/roti portion next time, or split the carbs across the meal instead of front-loading them");
    } else if (macros.carbs > 45) {
      issues.push("carb load on the higher side (~" + macros.carbs + " g)");
      tips.push("eat the protein and sabji/salad first, carbs last — order blunts the peak");
    }
    if (macros.protein < 10) {
      issues.push("low protein (~" + macros.protein + " g)");
      tips.push("add a protein anchor — dal, curd, paneer, egg or chicken — to slow the glucose rise");
    }
    if (macros.fibre < 3) {
      issues.push("low fibre (~" + macros.fibre + " g)");
      tips.push("add salad or a sabji portion for fibre before the carbs");
    }
    var sugary = (items || []).filter(function (it) { return BY_ID[it.id] && BY_ID[it.id].sugary; });
    if (sugary.length) {
      issues.push("sugary item(s): " + sugary.map(function (it) { return BY_ID[it.id].label; }).join(", ") + " — fast sugar, expect a sharp rise");
      tips.push("keep sweets to a small portion, ideally after a protein/fibre meal rather than on an empty stomach, and walk 10–15 minutes after");
    }
    if (refined.length) {
      issues.push("refined item(s): " + refined.map(function (it) { return BY_ID[it.id].label; }).join(", "));
      tips.push("refined snacks like nimki/samosa spike late — swap for roasted chana, nuts, or curd when you can");
    }
    var ideal = issues.length === 0;
    var text;
    if (ideal) {
      text = "Looks balanced for your peaks-below-200 target: ~" + macros.carbs + " g carbs with ~" +
        macros.protein + " g protein and ~" + macros.fibre + " g fibre. A 10-minute walk after eating still helps flatten the curve.";
    } else {
      text = "Not ideal as-is: " + issues.join("; ") + ". " +
        tips.map(function (t) { return t.charAt(0).toUpperCase() + t.slice(1); }).join(". ") +
        ". A 10–15 minute walk after this meal is the quickest lever for the peak.";
    }
    return { ideal: ideal, issues: issues, text: text };
  }

  /* Full assessment. opts: {items, fileName, userConfirmed}
     With no items, returns needsConfirmation — the agent asks the user to
     confirm what is in the photo instead of faking recognition. */
  function assessMeal(opts) {
    opts = opts || {};
    var items = (opts.items || []).filter(function (it) { return BY_ID[it.id] && Number(it.portions) > 0; });
    var source = opts.identified ? "identified from photo" : "user-confirmed items";
    if (!items.length && opts.fileName) {
      items = itemsFromFilename(opts.fileName);
      source = "filename hints";
    }
    if (!items.length) {
      return {
        needsConfirmation: true,
        confidence: "none",
        message: "I couldn't identify the food from this photo. Tap the items you can see in the photo and I'll calculate the macros and recommendation."
      };
    }
    var macros = estimateMacros(items);
    var rec = recommend(macros, items);
    return {
      needsConfirmation: false,
      items: items,
      macros: macros,
      carbLevel: carbLevel(macros.carbs),
      ideal: rec.ideal,
      issues: rec.issues,
      recommendation: rec.text,
      identified: opts.identified || null,
      confidence: opts.identified
        ? opts.identified.confidenceLabel + " (" + Math.round(opts.identified.score * 100) + "% model confidence)"
        : (opts.userConfirmed ? "medium (your confirmed items + nutrition table)" : "low (" + source + " — please confirm)"),
      estimateNote: "Approximate macros from the identified/confirmed items and a standard nutrition table — not a medical measurement. Edit any value or portion before saving."
    };
  }

  var api = {
    FOODS: FOODS,
    CATEGORIES: CATEGORIES,
    searchFoods: searchFoods,
    groupedFoods: groupedFoods,
    shouldAutoExpandManual: shouldAutoExpandManual,
    itemsFromFilename: itemsFromFilename,
    estimateMacros: estimateMacros,
    carbLevel: carbLevel,
    recommend: recommend,
    assessMeal: assessMeal
  };
  global.DigiMedicMealAgent = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
