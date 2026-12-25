/* Digi Medic — meal-model accuracy vs confidence log (24 Dec 2026).
 *
 * Every meal-photo identification is logged ON THIS DEVICE ONLY
 * (localStorage, keyed per signed-in user, like the workspace). No
 * photo bytes are stored — only the file name, predictions and what
 * the patient finally approved/corrected, which is the ground truth
 * accuracy is measured against. Nothing is uploaded, no paid API,
 * free for lifetime. Since 25 Dec 2026 there is NO approval gate:
 * every identification is auto-logged immediately with full
 * parameters and counted in accuracy stats as "auto-logged
 * (unconfirmed)" — the predicted components are the logged result
 * until the patient edits a component, which marks the entry
 * "corrected" with the edited components as ground truth. The
 * panel labels unconfirmed vs corrected counts honestly. No
 * seed/fake entries: a fresh log is honestly empty.
 */
(function (global) {
  "use strict";
  var PREFIX = "digi-medic-model-log-v1:";
  var MAX_ENTRIES = 500; // oldest dropped beyond this (phone storage)
  var BUCKETS = [
    { id: "lt60", label: "Below 60% (unsure)", min: 0, max: 0.6 },
    { id: "60-70", label: "60–70%", min: 0.6, max: 0.7 },
    { id: "70-80", label: "70–80%", min: 0.7, max: 0.8 },
    { id: "80-90", label: "80–90%", min: 0.8, max: 0.9 },
    { id: "90-100", label: "90–100%", min: 0.9, max: 1.000001 }
  ];

  function normEmail(email) { return String(email || "").trim().toLowerCase(); }
  function keyFor(email) { return PREFIX + normEmail(email); }
  function store(storage) { return storage || global.localStorage; }
  var counter = 0;
  function uid() {
    counter += 1;
    return "mlog-" + Date.now().toString(36) + "-" + counter + "-" +
      Math.floor(Math.random() * 1e6).toString(36);
  }
  function round4(x) { return x === null || x === undefined || !isFinite(x) ? null : Math.round(x * 10000) / 10000; }

  function loadLog(email, storage) {
    try {
      var raw = store(storage).getItem(keyFor(email));
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }
  function saveLog(email, entries, storage) {
    try { store(storage).setItem(keyFor(email), JSON.stringify(entries.slice(-MAX_ENTRIES))); } catch (e) {}
  }
  function clearLog(email, storage) {
    try { store(storage).removeItem(keyFor(email)); } catch (e) {}
  }

  /* Build a log entry from one identification. predictions = merged
     FoodVision output [{id, score, headScore, zeroScore, source}]. */
  function makeEntry(predictions, opts) {
    opts = opts || {};
    var preds = (predictions || []).slice(0, 8).map(function (p) {
      return { id: p.id, score: round4(p.score),
        headScore: round4(p.headScore), zeroScore: round4(p.zeroScore),
        source: p.source || null };
    });
    var top = preds[0] || null;
    return {
      id: uid(),
      at: opts.at || new Date().toISOString(),
      fileName: opts.fileName || "",
      headLoaded: opts.headLoaded !== false,
      predictedId: top ? top.id : null,
      confidence: top ? top.score : null,
      headScore: top ? top.headScore : null,
      zeroScore: top ? top.zeroScore : null,
      source: top ? top.source : null,
      top3: preds.slice(0, 3),
      candidates: preds,
      components: (opts.components || (top ? [top] : [])).map(function (p) {
        return { id: p.id, score: round4(p.score),
          headScore: round4(p.headScore), zeroScore: round4(p.zeroScore) };
      }),
      unsure: top ? top.score < 0.6 : true,
      // auto-logged (unconfirmed) | corrected | saved | failed
      // (legacy: pending | approved | rejected)
      status: top ? "auto-logged" : "failed",
      finalId: top ? top.id : null,
      finalItems: (opts.components || (top ? [top] : [])).map(function (p) { return p.id; }),
      correctTop1: top ? true : null, correctTop3: top ? true : null,
      finalizedAt: null
    };
  }
  function addEntry(email, entry, storage) {
    var entries = loadLog(email, storage);
    entries.push(entry);
    saveLog(email, entries, storage);
    return entry;
  }
  function scoreAgainst(entry, items) {
    entry.finalItems = items;
    entry.finalId = items[0] || null;
    entry.correctTop1 = entry.predictedId
      ? items.indexOf(entry.predictedId) !== -1 : null;
    entry.correctTop3 = entry.top3.some(function (p) {
      return items.indexOf(p.id) !== -1; });
  }
  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    return a.every(function (x) { return b.indexOf(x) !== -1; });
  }
  /* Patient edited components: edited set = ground truth, entry
     becomes "corrected" (or back to auto-logged if edited back). */
  function updateComponents(email, entryId, finalItems, storage) {
    var entries = loadLog(email, storage);
    var entry = entries.find(function (e) { return e.id === entryId; });
    if (!entry) return null;
    var items = (finalItems || []).filter(Boolean);
    scoreAgainst(entry, items);
    var predicted = (entry.components || []).map(function (p) { return p.id; });
    entry.status = sameSet(items, predicted) ? "auto-logged" : "corrected";
    entry.finalizedAt = new Date().toISOString();
    saveLog(email, entries, storage);
    return entry;
  }
  /* Meal saved directly (no approval gate). Unedited components
     stay unconfirmed auto-logged; edited ones stay corrected. */
  function finalizeEntry(email, entryId, finalItems, storage) {
    var entries = loadLog(email, storage);
    var entry = entries.find(function (e) { return e.id === entryId; });
    if (!entry) return null;
    var items = (finalItems || []).filter(Boolean);
    scoreAgainst(entry, items);
    var predicted = (entry.components || []).map(function (p) { return p.id; });
    if (!items.length) entry.status = "saved-no-dish";
    else entry.status = sameSet(items, predicted) ? "saved" : "corrected";
    entry.finalizedAt = new Date().toISOString();
    saveLog(email, entries, storage);
    return entry;
  }
  function rejectEntry(email, entryId, storage) {
    var entries = loadLog(email, storage);
    var entry = entries.find(function (e) { return e.id === entryId; });
    if (!entry) return null;
    if (entry.status === "pending" || entry.status === "auto-logged") {
      entry.status = "rejected";
      entry.finalizedAt = new Date().toISOString();
      saveLog(email, entries, storage);
    }
    return entry;
  }
  function failEntry(email, opts, storage) {
    var entry = makeEntry([], opts);
    entry.status = "failed";
    entry.unsure = false;
    return addEntry(email, entry, storage);
  }

  function isScored(e) {
    return ["auto-logged", "saved", "approved", "corrected"].indexOf(e.status) !== -1 &&
      e.finalId && e.predictedId;
  }
  /* Which confidence bucket one identification falls in — shown
     immediately, before approval, so parameters are visible whether
     the guess later succeeds or fails. */
  function bucketFor(confidence) {
    if (confidence === null || confidence === undefined || !isFinite(confidence)) return null;
    for (var i = 0; i < BUCKETS.length; i++)
      if (confidence >= BUCKETS[i].min && confidence < BUCKETS[i].max) return BUCKETS[i];
    return BUCKETS[BUCKETS.length - 1];
  }
  /* Hypothetical effect of THIS entry on aggregates: what top-1
     accuracy / mean confidence / calibration gap / its bucket
     accuracy become if approved as correct vs corrected (top-1
     wrong). Base excludes this entry (so an already-scored entry is
     not double-counted); the entry itself stays unscored in real
     aggregates while pending/rejected — this is preview only. */
  function hypothetical(entries, entry) {
    if (!entry || !entry.predictedId || entry.confidence === null ||
        entry.confidence === undefined) return null;
    var base = (entries || []).filter(function (e) {
      return isScored(e) && e.id !== entry.id;
    });
    var bucket = bucketFor(entry.confidence);
    function scenario(correct) {
      var all = base.concat([{ confidence: entry.confidence, correctTop1: correct }]);
      var n = all.length;
      var correctCount = all.filter(function (e) { return e.correctTop1; }).length;
      var meanConf = all.reduce(function (a, e) { return a + (e.confidence || 0); }, 0) / n;
      var accuracy = correctCount / n;
      var inBucket = base.filter(function (e) {
        var b = bucketFor(e.confidence); return b && bucket && b.id === bucket.id;
      });
      var bucketCorrect = inBucket.filter(function (e) { return e.correctTop1; }).length +
        (correct ? 1 : 0);
      var bucketCount = inBucket.length + 1;
      return { scored: n, top1Correct: correctCount, top1Accuracy: accuracy,
        meanConfidence: meanConf, calibrationGap: accuracy - meanConf,
        bucketCount: bucketCount, bucketCorrect: bucketCorrect,
        bucketAccuracy: bucketCorrect / bucketCount };
    }
    return { bucket: bucket, baseScored: base.length,
      ifCorrect: scenario(true), ifCorrected: scenario(false) };
  }
  /* All accuracy-vs-confidence parameters for the panel. Accuracy is
     null (not 0) when there is nothing scored yet — honest empty. */
  function summarize(entries) {
    entries = entries || [];
    var scored = entries.filter(isScored);
    var n = scored.length;
    var top1 = scored.filter(function (e) { return e.correctTop1; }).length;
    var top3 = scored.filter(function (e) { return e.correctTop3; }).length;
    var buckets = BUCKETS.map(function (b) {
      var inBucket = scored.filter(function (e) {
        return e.confidence >= b.min && e.confidence < b.max;
      });
      var correct = inBucket.filter(function (e) { return e.correctTop1; }).length;
      var meanConf = inBucket.length
        ? inBucket.reduce(function (a, e) { return a + e.confidence; }, 0) / inBucket.length
        : null;
      var accuracy = inBucket.length ? correct / inBucket.length : null;
      return { id: b.id, label: b.label, count: inBucket.length, correct: correct,
        accuracy: accuracy, meanConfidence: meanConf,
        calibrationGap: accuracy === null ? null : accuracy - meanConf };
    });
    var perDishMap = {};
    scored.forEach(function (e) {
      if (!perDishMap[e.predictedId])
        perDishMap[e.predictedId] = { id: e.predictedId, count: 0, correct: 0, confSum: 0 };
      var d = perDishMap[e.predictedId];
      d.count += 1; if (e.correctTop1) d.correct += 1; d.confSum += e.confidence || 0;
    });
    var perDish = Object.keys(perDishMap).map(function (id) {
      var d = perDishMap[id];
      return { id: id, count: d.count, correct: d.correct,
        accuracy: d.count ? d.correct / d.count : null,
        meanConfidence: d.count ? d.confSum / d.count : null };
    }).sort(function (a, b) { return b.count - a.count || a.accuracy - b.accuracy; });
    var confusionMap = {};
    scored.filter(function (e) { return !e.correctTop1; }).forEach(function (e) {
      var k = e.predictedId + "→" + e.finalId;
      confusionMap[k] = (confusionMap[k] || 0) + 1;
    });
    var confusions = Object.keys(confusionMap).map(function (k) {
      var parts = k.split("→");
      return { predictedId: parts[0], finalId: parts[1], count: confusionMap[k] };
    }).sort(function (a, b) { return b.count - a.count; });
    var meanConfidence = n
      ? scored.reduce(function (a, e) { return a + (e.confidence || 0); }, 0) / n : null;
    var top1Accuracy = n ? top1 / n : null;
    return {
      total: entries.length, scored: n,
      pending: entries.filter(function (e) { return e.status === "pending"; }).length,
      autoLogged: entries.filter(function (e) {
        return e.status === "auto-logged" || e.status === "saved"; }).length,
      corrected: entries.filter(function (e) { return e.status === "corrected"; }).length,
      rejected: entries.filter(function (e) { return e.status === "rejected"; }).length,
      failed: entries.filter(function (e) { return e.status === "failed"; }).length,
      unsure: scored.filter(function (e) { return e.unsure; }).length,
      top1Correct: top1, top3Correct: top3,
      top1Accuracy: top1Accuracy, top3Accuracy: n ? top3 / n : null,
      meanConfidence: meanConfidence,
      calibrationGap: top1Accuracy === null ? null : top1Accuracy - meanConfidence,
      buckets: buckets, perDish: perDish, confusions: confusions
    };
  }

  function toCsv(entries) {
    var head = ["at", "fileName", "status", "predictedId", "confidence",
      "headScore", "zeroScore", "source", "unsure",
      "top1Id", "top1Score", "top2Id", "top2Score", "top3Id", "top3Score",
      "components", "finalId", "finalItems", "correctTop1", "correctTop3", "finalizedAt"];
    var cell = function (v) {
      if (v === null || v === undefined) return "";
      var s = String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    var lines = [head.join(",")];
    (entries || []).forEach(function (e) {
      var t = e.top3 || [];
      lines.push([e.at, e.fileName, e.status, e.predictedId, e.confidence,
        e.headScore, e.zeroScore, e.source, e.unsure,
        t[0] && t[0].id, t[0] && t[0].score, t[1] && t[1].id, t[1] && t[1].score,
        t[2] && t[2].id, t[2] && t[2].score,
        (e.components || []).map(function (p) { return p.id + ":" + p.score; }).join("|"),
        e.finalId, (e.finalItems || []).join("|"), e.correctTop1, e.correctTop3,
        e.finalizedAt].map(cell).join(","));
    });
    return lines.join("\n") + "\n";
  }

  var api = { BUCKETS: BUCKETS, MAX_ENTRIES: MAX_ENTRIES, keyFor: keyFor,
    loadLog: loadLog, saveLog: saveLog, clearLog: clearLog,
    makeEntry: makeEntry, addEntry: addEntry, finalizeEntry: finalizeEntry,
    updateComponents: updateComponents,
    rejectEntry: rejectEntry, failEntry: failEntry, isScored: isScored,
    bucketFor: bucketFor, hypothetical: hypothetical,
    summarize: summarize, toCsv: toCsv };
  global.DigiMedicModelLog = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
