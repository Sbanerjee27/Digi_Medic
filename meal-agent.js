/* Digi Medic — meal-photo agent (test phase).
 *
 * The patient adds a photograph of the meal; the agent assesses it,
 * autofills carbs/protein (plus calories/fat/fibre), and writes a
 * recommendation when the meal is not ideal for a diabetic patient
 * (high carb load, low protein/fibre, refined items). Recommendations are
 * practical — portion, pairing, a post-meal walk, a swap — and never
 * insulin or dose advice.
 *
 * HONESTY / ARCHITECTURE: this static GitHub Pages site has no vision-LLM
 * backend and no API key, so the agent does NOT pretend to recognise food
 * from pixels. For this test release the estimator is transparent:
 *   1. the photo is previewed and stored (downscaled data URL, size-guarded;
 *      Phase 2: encrypted object storage, only a storage key in Postgres),
 *   2. the user confirms the main items with quick chips (or filename hints
 *      pre-select them), and picks portions,
 *   3. macros are computed from the built-in Indian-food nutrition table
 *      below, labelled as estimates with a confidence level, and every
 *      autofilled value stays editable before saving.
 * Phase 2 vision contract: POST /meal-assessments { imageRef } ->
 *   { items:[{label, portion, confidence}], macros:{carbsG,proteinG,...},
 *     recommendation, model } — the response feeds the same editable
 *   autofill UI, so nothing downstream changes.
 */
(function (global) {
  "use strict";

  /* Per-portion nutrition estimates for common Indian meals.
     carbs/protein/fat/fibre in grams, calories in kcal. Estimates only. */
  var FOODS = [
    { id: "rice",    label: "Rice (1 cup cooked)",      carbs: 45, protein: 4,  calories: 240, fat: 1,  fibre: 1 },
    { id: "roti",    label: "Roti (1)",                 carbs: 15, protein: 3,  calories: 70,  fat: 1,  fibre: 2 },
    { id: "dal",     label: "Dal (1 cup)",              carbs: 20, protein: 9,  calories: 180, fat: 4,  fibre: 8 },
    { id: "sabji",   label: "Sabji (1 cup)",            carbs: 10, protein: 3,  calories: 120, fat: 6,  fibre: 4 },
    { id: "egg",     label: "Egg (1)",                  carbs: 1,  protein: 6,  calories: 70,  fat: 5,  fibre: 0 },
    { id: "chicken", label: "Chicken (100 g)",          carbs: 0,  protein: 27, calories: 165, fat: 4,  fibre: 0 },
    { id: "fish",    label: "Fish (100 g)",             carbs: 0,  protein: 22, calories: 140, fat: 5,  fibre: 0 },
    { id: "paneer",  label: "Paneer (100 g)",           carbs: 3,  protein: 18, calories: 265, fat: 20, fibre: 0 },
    { id: "curd",    label: "Curd (200 g)",             carbs: 9,  protein: 7,  calories: 120, fat: 6,  fibre: 0 },
    { id: "milk",    label: "Milk (250 ml)",            carbs: 12, protein: 8,  calories: 150, fat: 8,  fibre: 0 },
    { id: "chia",    label: "Chia seeds (1 tbsp)",      carbs: 5,  protein: 2,  calories: 60,  fat: 4,  fibre: 4 },
    { id: "salad",   label: "Salad (1 cup)",            carbs: 5,  protein: 2,  calories: 35,  fat: 0,  fibre: 3 },
    { id: "oats",    label: "Oats (40 g dry)",          carbs: 27, protein: 5,  calories: 150, fat: 3,  fibre: 4 },
    { id: "potato",  label: "Potato (1 medium)",        carbs: 26, protein: 3,  calories: 130, fat: 0,  fibre: 3 },
    { id: "banana",  label: "Banana (1)",               carbs: 27, protein: 1,  calories: 105, fat: 0,  fibre: 3 },
    { id: "biryani", label: "Biryani (1 plate)",        carbs: 65, protein: 18, calories: 550, fat: 18, fibre: 4 },
    { id: "bread",   label: "Bread (1 slice)",          carbs: 14, protein: 3,  calories: 80,  fat: 1,  fibre: 1, refined: true },
    { id: "nimki",   label: "Nimki (30 g)",             carbs: 18, protein: 2,  calories: 150, fat: 8,  fibre: 1, refined: true },
    { id: "samosa",  label: "Samosa (1)",               carbs: 25, protein: 4,  calories: 260, fat: 15, fibre: 2, refined: true },
    { id: "sweet-tea", label: "Sweetened tea (1 cup)", carbs: 10, protein: 0,  calories: 50,  fat: 0,  fibre: 0, refined: true }
  ];
  var BY_ID = {};
  FOODS.forEach(function (f) { BY_ID[f.id] = f; });

  var FILENAME_HINTS = [
    ["rice", "rice"], ["roti", "roti"], ["dal", "dal"], ["sabji", "sabji"],
    ["sabzi", "sabji"], ["egg", "egg"], ["chicken", "chicken"], ["fish", "fish"],
    ["paneer", "paneer"], ["nimki", "nimki"], ["biryani", "biryani"],
    ["samosa", "samosa"], ["oats", "oats"], ["salad", "salad"], ["milk", "milk"]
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
    var source = "user-confirmed items";
    if (!items.length && opts.fileName) {
      items = itemsFromFilename(opts.fileName);
      source = "filename hints";
    }
    if (!items.length) {
      return {
        needsConfirmation: true,
        confidence: "none",
        message: "I can't identify food from the photo alone in this test build (no vision model connected yet). Tap the items you can see in the photo and I'll calculate the macros and recommendation."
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
      confidence: opts.userConfirmed ? "medium (your confirmed items + nutrition table)" : "low (" + source + " — please confirm)",
      estimateNote: "Estimated from confirmed items and a standard nutrition table — not a medical measurement. Edit any value before saving."
    };
  }

  var api = {
    FOODS: FOODS,
    itemsFromFilename: itemsFromFilename,
    estimateMacros: estimateMacros,
    carbLevel: carbLevel,
    recommend: recommend,
    assessMeal: assessMeal
  };
  global.DigiMedicMealAgent = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
