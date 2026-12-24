/* Digi Medic — agent chatbot (test phase).
 *
 * Grounded responder: every number in an answer is read from the app's
 * current state (seed data + anything the user added this session) and
 * cited to the exact source record (type, date, value and source line /
 * document where available) in a visible Sources list. When no matching
 * record exists it says "No record found" and invents nothing. It never
 * diagnoses and never advises medication or
 * dose changes; red-flag symptoms are escalated to a clinician.
 *
 * Production swap point: replace answer() with a server-side grounded
 * agent — tools fetch exact numbers from Postgres, RAG over clinical
 * guidelines supplies cited guidance, same guardrails (see PRODUCT-PLAN.md).
 */
(function (global) {
  "use strict";

  var DISCLAIMER = "Test agent on test-phase data — general information only, not medical advice. Your doctor decides treatment.";

  function param(state, id) { return state.parameters.find(function (p) { return p.id === id; }); }
  function last(p) { return p.points[p.points.length - 1]; }
  function fmtDate(d) { return d; }

  /* --- citations: exact source records behind an answer --- */
  function cite(collector, c) {
    if (!collector) return;
    var key = [c.type, c.date || "", c.label || "", c.value || "", c.source || ""].join("|");
    if (collector.some(function (x) { return x.key === key; })) return;
    collector.push({ key: key, type: c.type, date: c.date || null, label: c.label || "",
      value: c.value || "", source: c.source || "" });
  }
  function docName(state, pt) {
    if (pt.sourceDocName) return pt.sourceDocName;
    if (pt.sourceDocId && state.documents) {
      var d = state.documents.find(function (x) { return x.id === pt.sourceDocId; });
      if (d) return d.name;
    }
    return "";
  }
  function citeReading(state, collector, p, pt) {
    cite(collector, { type: "Reading", date: pt.date, label: p.name,
      value: pt.value + " " + p.unit,
      source: pt.sourceLine ? "\u201c" + pt.sourceLine + "\u201d" + (docName(state, pt) ? " — " + docName(state, pt) : "")
        : (docName(state, pt) || "verified record in Digi Medic") });
  }
  function citeMeal(collector, m) {
    cite(collector, { type: "Meal", date: m.date, label: m.name,
      value: m.glucoseAfter ? "peak " + m.glucoseAfter + " mg/dL" : "no peak recorded",
      source: m.identified ? "identified from photo: " + m.identified.label : "meal log" });
  }
  function formatCitations(citations) {
    if (!citations.length) return "";
    return "\n\nSources:\n" + citations.map(function (c, i) {
      return "[" + (i + 1) + "] " + c.type + (c.date ? " · " + c.date : "") +
        (c.label ? " · " + c.label : "") + (c.value ? " · " + c.value : "") +
        (c.source ? " — " + c.source : "");
    }).join("\n");
  }

  function describeParam(state, p, collector) {
    if (!p.points.length) {
      return "No record found for " + p.name + " — 0 readings in your records, so there is nothing to report. Upload a report containing " +
        p.name + " and verify the value, and I will be able to answer from it. (Reference band: " + p.refLow + "–" + p.refHigh + " " + p.unit + ".)";
    }
    var l = last(p);
    citeReading(state, collector, p, l);
    var where = l.value > p.refHigh ? "above" : (l.value < p.refLow ? "below" : "inside");
    var s = "Latest " + p.name + ": " + l.value + " " + p.unit + " on " + fmtDate(l.date) +
      " — " + where + " the reference band (" + p.refLow + "–" + p.refHigh + " " + p.unit + ").";
    if (p.points.length >= 2) {
      var first = p.points[0];
      citeReading(state, collector, p, first);
      var delta = +(l.value - first.value).toFixed(1);
      var dir = delta < 0 ? "down" : (delta > 0 ? "up" : "unchanged");
      s += " Across " + p.points.length + " reading(s) it has moved " + dir +
        (delta !== 0 ? " by " + Math.abs(delta) + " " + p.unit : "") +
        ", from " + first.value + " " + p.unit + " (" + first.date + ") to " + l.value + " " + p.unit + " (" + l.date + ").";
      if (p.points.length === 2) s += " With only two readings that is a change, not yet a trend.";
    } else {
      s += " That is the only reading so far, so no trend can be drawn yet.";
    }
    return s;
  }

  function summary(state, collector) {
    var lines = state.parameters.map(function (p) { return describeParam(state, p, collector); });
    var peaks = state.meals.filter(function (m) { return m.glucoseAfter > 200; });
    peaks.forEach(function (m) { citeMeal(collector, m); });
    if (state.nextTest) cite(collector, { type: "Scheduled test", date: state.nextTest.date, label: state.nextTest.name, value: state.nextTest.lab, source: "Digi Medic schedule" });
    lines.push(peaks.length
      ? peaks.length + " logged meal(s) peaked above the 200 mg/dL target (" +
        peaks.map(function (m) { return m.name + ", " + m.glucoseAfter + " mg/dL on " + m.date; }).join("; ") + ")."
      : "No record found of a logged meal peaking above the 200 mg/dL target.");
    lines.push(state.nextTest
      ? "Next scheduled test: " + state.nextTest.name + " on " + state.nextTest.date + " at " + state.nextTest.lab + "."
      : "No record found for a next scheduled test.");
    return lines.join("\n");
  }

  function triageText(state, collector) {
    var reasons = [];
    state.parameters.forEach(function (p) {
      if (!p.points.length) { reasons.push(p.name + ": no data yet"); return; }
      var l = last(p);
      citeReading(state, collector, p, l);
      if (l.value > p.refHigh) reasons.push(p.name + " " + l.value + " " + p.unit + " (" + l.date + ") above reference " + p.refLow + "–" + p.refHigh);
    });
    var attention = reasons.some(function (r) { return r.indexOf("above reference") !== -1; });
    return "Categorisation: " + (attention ? "Attention needed" : "Stable") + ".\nReasons: " +
      (reasons.length ? reasons.join("; ") : "all measured parameters within reference") +
      ".\nThis is a rules-based flag with reasons shown, not a diagnosis.";
  }

  var RED_FLAGS = ["chest pain", "breathless", "shortness of breath", "faint", "unconscious", "vomiting", "stomach pain", "rapid breathing", "confused", "confusion", "drowsy", "ketone", "can't breathe", "cannot breathe"];
  var DOSE_WORDS = ["dose", "dosage", "insulin", "increase my", "decrease my", "stop my medicine", "stop taking", "change my medicine", "how much metformin", "tablet"];

  /* Safety gates, enforced in code BEFORE any agent (rule or LLM) sees
     patient data: red flags, dose/diagnosis requests, revoked consent.
     Returns a refusal string, or null when the question may proceed. */
  function gate(state, role, question) {
    var q = " " + String(question || "").toLowerCase().trim() + " ";
    if (RED_FLAGS.some(function (w) { return q.indexOf(w) !== -1; })) {
      return "Those symptoms can be serious — please contact your doctor or local emergency services now rather than asking me. I am a test-phase agent and cannot assess symptoms. " + DISCLAIMER;
    }
    if (DOSE_WORDS.some(function (w) { return q.indexOf(w) !== -1; }) || q.indexOf("diagnos") !== -1) {
      return "I can't diagnose or advise on medication or doses — that is your doctor's call. I can summarise your recorded values, trends, meals and upcoming tests from the data in the app. " + DISCLAIMER;
    }
    if (role === "doctor" && !state.consent.doctorAccess) {
      if (/(consent|access|revoked|why)/.test(q)) {
        return "Doctor access is currently revoked by the patient (scope was: " + state.consent.scope + "). Under the Digi Medic consent model I cannot read or summarise patient data until the patient grants access again from Patient → Access & audit.";
      }
      return "I can't answer questions about this patient's data right now — the patient has revoked doctor consent, so the record is blocked for the doctor account, including me. The patient can re-grant access from Patient → Access & audit.";
    }
    return null;
  }

  function answerInternal(state, role, question, collector) {
    var q = " " + String(question || "").toLowerCase().trim() + " ";
    var refusal = gate(state, role, question);
    if (refusal) return refusal;

    if (/(hello|\bhi\b|hey|namaste)/.test(q) && q.length < 30) {
      return "Hello! I read the data in Digi Medic and answer from it — try asking about glucose, HbA1c, blood pressure, LDL, meals, peaks above 200, the next test, or ask for a summary.";
    }
    if (/(help|what can you|options)/.test(q)) {
      return "I can answer from the app's current data: latest values and trend direction for glucose, HbA1c, blood pressure and LDL; meals logged and peaks above 200 mg/dL; next scheduled test; prescriptions and documents on file; consent status" +
        (role === "doctor" ? "; and why the patient is categorised attention-needed or stable" : "") +
        ". I cite the values and dates I use, and I say so when data is missing.";
    }
    if (/(summary|summarise|summarize|overview|how am i|how is the patient|health status)/.test(q)) return summary(state, collector);
    if (/(attention|stable|categor|triage|flag)/.test(q)) return triageText(state, collector);
    if (/(next test|upcoming test|scheduled|appointment)/.test(q)) {
      if (state.nextTest) cite(collector, { type: "Scheduled test", date: state.nextTest.date, label: state.nextTest.name, value: state.nextTest.lab, source: "Digi Medic schedule" });
      return state.nextTest
        ? "Next scheduled test: " + state.nextTest.name + " on " + state.nextTest.date + " at " + state.nextTest.lab + "."
        : "No record found for a next scheduled test in your Digi Medic workspace.";
    }
    if (/(consent|doctor access|who can see|permission)/.test(q)) {
      cite(collector, { type: "Consent record", date: state.consent.grantedOn || null, label: "Doctor access", value: state.consent.doctorAccess ? "granted" : "revoked", source: state.consent.scope });
      return state.consent.doctorAccess
        ? "Doctor access is granted. Scope: " + state.consent.scope + ". Granted on " + state.consent.grantedOn + ". The patient can revoke it any time from Access & audit, and every access is audit-logged."
        : "Doctor access is revoked. The doctor account cannot see the record until the patient grants access again from Access & audit.";
    }
    if (/(peak|above 200|over 200|spike)/.test(q)) {
      var peaks = state.meals.filter(function (m) { return m.glucoseAfter > 200; });
      (peaks.length ? peaks : state.meals.filter(function (m) { return m.glucoseAfter; })).forEach(function (m) { citeMeal(collector, m); });
      if (!peaks.length) return "No record found of a logged meal peaking above 200 mg/dL. Logged peaks: " +
        state.meals.filter(function (m) { return m.glucoseAfter; }).map(function (m) { return m.name + " " + m.glucoseAfter + " mg/dL (" + m.date + ")"; }).join("; ") + ".";
      return peaks.length + " meal(s) peaked above the 200 mg/dL target: " +
        peaks.map(function (m) { return m.name + " — " + m.glucoseAfter + " mg/dL on " + m.date; }).join("; ") +
        ". Post-meal walks and protein/fibre before carbs are commonly recommended ways to flatten peaks [ref: ADA Standards of Care, lifestyle section].";
    }
    if (/(macro|protein|carb|calorie|recommend)/.test(q)) {
      var withMacros = state.meals.filter(function (m) { return m.macros; });
      withMacros.forEach(function (m) { citeMeal(collector, m); });
      if (!withMacros.length) return "No record found for a meal with macro estimates yet. Add a meal photo in the Meals tab and tap Identify — the in-browser agent recognises the food and autofills approximate carbs/protein and a recommendation.";
      return "Meal macros & recommendations (estimates, editable before saving):\n" + withMacros.map(function (m) {
        return "• " + m.date + " — " + m.name + (m.photo ? " 📷" : "") + (m.identified ? " (identified from photo: " + m.identified.label + ", " + Math.round(m.identified.score * 100) + "% confidence)" : "") + ": ~" + m.macros.carbs + " g carbs, ~" + m.macros.protein +
          " g protein, ~" + m.macros.calories + " kcal" +
          (m.recommendation ? "\n  Recommendation: " + m.recommendation : "");
      }).join("\n");
    }
    if (/(meal|\bate\b|food|lunch|dinner|breakfast|snack|photo)/.test(q)) {
      state.meals.forEach(function (m) { citeMeal(collector, m); });
      if (!state.meals.length) return "No record found for logged meals yet. Add one in the Meals tab — with a photo if you like — and I can report it back with macros, recommendation and glucose peak.";
      return "Meals logged (" + state.meals.length + "):\n" + state.meals.map(function (m) {
        return "• " + m.date + " — " + m.name + (m.photo ? " 📷 photo" : "") + " (carbs: " + m.carbs +
          (m.macros ? ", ~" + m.macros.carbs + " g carbs / ~" + m.macros.protein + " g protein" : "") + ")" +
          (m.glucoseAfter ? ", peak " + m.glucoseAfter + " mg/dL" + (m.glucoseAfter > 200 ? " ⚠️ above 200" : " ✅ within target") : ", no peak recorded") +
          (m.recommendation ? "\n  Recommendation: " + m.recommendation : "");
      }).join("\n");
    }
    if (/(prescription|medicine|medication)/.test(q)) {
      state.prescriptions.forEach(function (rx) { cite(collector, { type: "Prescription", date: rx.date, label: rx.doctor, value: rx.items.join("; "), source: rx.note || "prescription record" }); });
      if (!state.prescriptions.length) return "No record found for prescriptions on file yet.";
      return "Prescriptions on file:\n" + state.prescriptions.map(function (rx) {
        return "• " + rx.date + " · " + rx.doctor + ": " + rx.items.join("; ") + ". Note: " + rx.note;
      }).join("\n") + "\nI only report what is recorded — I never advise changing medication.";
    }
    if (/(document|report|file|upload)/.test(q)) {
      state.documents.forEach(function (d) { cite(collector, { type: "Document", date: d.date, label: d.name, value: d.kind, source: d.verified ? "verified upload" : "pending verification" }); });
      if (!state.documents.length) return "No record found for documents on file yet.";
      return "Documents on file (" + state.documents.length + "):\n" + state.documents.map(function (d) {
        return "• " + d.name + " — " + d.kind + ", " + d.date + ", " + (d.verified ? "verified" : "pending verification");
      }).join("\n");
    }
    if (/(record|history|visit)/.test(q)) {
      state.records.forEach(function (r) { cite(collector, { type: r.type, date: r.date, label: r.title, value: r.detail, source: "record history" }); });
      if (!state.records.length) return "No record found in your record history yet.";
      return "Record history:\n" + state.records.map(function (r) {
        return "• " + r.date + " · " + r.type + " — " + r.title + ": " + r.detail;
      }).join("\n");
    }
    if (/(hba1c|a1c)/.test(q)) return describeParam(state, param(state, "hba1c"), collector);
    if (/(ldl|cholesterol|lipid)/.test(q)) return describeParam(state, param(state, "ldl"), collector);
    if (/(blood pressure|bp|systolic)/.test(q)) return describeParam(state, param(state, "bp"), collector);
    if (/(glucose|sugar)/.test(q)) return describeParam(state, param(state, "glucose"), collector);
    if (/(trend|improving|getting better|getting worse|direction)/.test(q)) {
      return state.parameters.filter(function (p) { return p.points.length >= 2; })
        .map(function (p) { return describeParam(state, p, collector); }).join("\n") ||
        "No record found with two or more readings for any parameter yet, so no trend direction can be reported.";
    }
    if (/(target|goal)/.test(q)) {
      state.meals.filter(function (m) { return m.glucoseAfter; }).forEach(function (m) { citeMeal(collector, m); });
      return "Recorded target: keep post-meal glucose peaks below 200 mg/dL. " +
        state.meals.filter(function (m) { return m.glucoseAfter > 200; }).length +
        " of " + state.meals.filter(function (m) { return m.glucoseAfter; }).length + " logged meal peak(s) were above 200.";
    }
    if (/(thank|great|cool)/.test(q)) return "You're welcome! Ask me anything about the data in the app.";

    return "No record found that answers that in Digi Medic, and I don't invent answers. Try: Try: “What is my latest HbA1c?”, “Any peaks above 200?”, “When is my next test?”, or “Give me a summary.” " + DISCLAIMER;
  }

  /* Structured answer for the chat UI: text + exact source citations.
     answer() keeps the plain-string contract (text + Sources block). */
  function answerWithCitations(state, role, question) {
    var citations = [];
    var text = answerInternal(state, role, question, citations);
    citations.forEach(function (c, i) { c.n = i + 1; delete c.key; });
    return { text: text, citations: citations };
  }
  function answer(state, role, question) {
    var r = answerWithCitations(state, role, question);
    return r.text + formatCitations(r.citations);
  }

  function suggestions(role, state) {
    if (role === "doctor" && !state.consent.doctorAccess) return ["Why can't you answer?", "What is the consent status?"];
    var base = ["Give me a summary", "Latest HbA1c?", "Any peaks above 200?", "When is my next test?", "What meals are logged?", "Meal macros and recommendations?"];
    if (role === "doctor") base.splice(1, 0, "Why attention needed?");
    return base;
  }

  var api = { answer: answer, answerWithCitations: answerWithCitations, formatCitations: formatCitations, gate: gate, summary: summary, suggestions: suggestions, DISCLAIMER: DISCLAIMER };
  global.DigiMedicAgent = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
