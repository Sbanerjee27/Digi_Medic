/* Digi Medic — medical document reading & extraction (test phase).
 *
 * The agent actually reads the uploaded file before anything is accepted:
 * - Text-based PDFs: text is extracted in the browser with pdf.js (CDN) and
 *   parsed for real lab values. Only values found in the document, each with
 *   the source snippet it came from, reach the verify step.
 * - Scanned / image-only PDFs: pdf.js finds no text layer. We say so honestly
 *   ("couldn't read text from this PDF") — OCR is a Phase 2 backend service.
 * - Images (photos of reports/prescriptions): no reliable client-side OCR in
 *   this static build, so we say so and route to manual entry + verification.
 *   We NEVER invent values. Filename hints are never treated as values.
 * - If no medical details are found, the file is rejected with:
 *   "The file uploaded doesn't have medical details" and nothing is recorded.
 *
 * Phase 2: OCR + structured extraction service server-side, same verify UI.
 */
(function (global) {
  "use strict";

  var REJECTION_MESSAGE =
    "The file uploaded doesn't have medical details. Please upload a prescription or a test-results report, or enter the values manually.";
  var PDF_WORKER_URL =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

  /* Parameter catalogue. refLow/refHigh are used only when a brand-new
     parameter has to be created in state on confirm. Patterns are matched
     against document text; the first plausible number after the label wins.
     `range` is a sanity window so reference-range numbers, dates and page
     numbers are not mistaken for results. */
  var PARAMETERS = [
    { id: "hba1c", label: "HbA1c", unit: "%", refLow: 4.0, refHigh: 6.5, min: 3, max: 20,
      patterns: [/hba1c/i, /hb\s*a1c/i, /glycosylated\s+h(?:ae|e)?moglobin/i, /glycated\s+h(?:ae|e)?moglobin/i, /glycoh(?:ae|e)moglobin/i, /h(?:ae|e)moglobin\s*a1c/i] },
    { id: "glucose", label: "Glucose (fasting)", unit: "mg/dL", refLow: 70, refHigh: 130, min: 30, max: 800,
      patterns: [/fasting\s+(?:blood\s+)?(?:glucose|sugar)/i, /\bfbs\b/i, /\bfpg\b/i, /glucose\s*,\s*fasting/i, /glucose\s+fasting/i, /glucose\s*\(?fasting\)?/i, /fasting\s+plasma\s+glucose/i] },
    { id: "ppbs", label: "Glucose (postprandial)", unit: "mg/dL", refLow: 70, refHigh: 180, min: 30, max: 900,
      patterns: [/post[-\s]?prandial\s+(?:blood\s+)?(?:glucose|sugar)/i, /\bppbs\b/i, /\bppbg\b/i, /glucose\s*\(?pp\)?/i] },
    { id: "random-glucose", label: "Glucose (random)", unit: "mg/dL", refLow: 70, refHigh: 200, min: 30, max: 900,
      patterns: [/random\s+(?:blood\s+)?(?:glucose|sugar)/i, /\brbs\b/i, /\bgrbs\b/i] },
    { id: "bp", label: "Blood pressure (systolic)", unit: "mmHg", refLow: 90, refHigh: 120, min: 60, max: 260,
      patterns: [/blood\s+pressure/i, /\bb\.?p\.?\b/i, /systolic/i] },
    { id: "ldl", label: "LDL cholesterol", unit: "mg/dL", refLow: 0, refHigh: 100, min: 10, max: 500,
      patterns: [/\bldl\b(?:\s+cholesterol)?/i] },
    { id: "hdl", label: "HDL cholesterol", unit: "mg/dL", refLow: 40, refHigh: 60, min: 5, max: 200,
      patterns: [/\bhdl\b(?:\s+cholesterol)?/i] },
    { id: "triglycerides", label: "Triglycerides", unit: "mg/dL", refLow: 0, refHigh: 150, min: 20, max: 2000,
      patterns: [/triglycerides?/i, /\btgl\b/i] },
    { id: "total-cholesterol", label: "Total cholesterol", unit: "mg/dL", refLow: 0, refHigh: 200, min: 50, max: 600,
      patterns: [/total\s+cholesterol/i, /cholesterol\s*\(?total\)?/i] },
    { id: "creatinine", label: "Creatinine", unit: "mg/dL", refLow: 0.6, refHigh: 1.3, min: 0.1, max: 15,
      patterns: [/creatinine/i] },
    { id: "tsh", label: "TSH", unit: "mIU/L", refLow: 0.4, refHigh: 4.5, min: 0.01, max: 100,
      patterns: [/\btsh\b/i, /thyroid\s+stimulating\s+hormone/i] },
    { id: "weight", label: "Weight", unit: "kg", refLow: 0, refHigh: 0, min: 20, max: 300,
      patterns: [/\bweight\b/i] }
  ];

  var PRESCRIPTION_HINTS = [
    /\bprescription\b/i, /\brx\b/i, /\btab\.?\s/i, /\btablet/i, /\bcapsule/i,
    /\bsyrup\b/i, /\bmetformin\b/i, /\bglimepiride\b/i, /\binsulin\b/i,
    /\bonce\s+daily\b/i, /\btwice\s+daily\b/i, /\bafter\s+food\b/i,
    /\bbefore\s+food\b/i, /\bdr\.?\s+[A-Z]/
  ];

  function snippetAround(text, index, length) {
    var start = Math.max(0, index - 10);
    var end = Math.min(text.length, index + length + 60);
    return text.slice(start, end).replace(/\s+/g, " ").trim();
  }

  /* ---- hardened value picking -------------------------------------------
     A lab line contains many numbers that are NOT the result: reference
     range bounds ("4.0-5.6"), thresholds ("<5.7"), estimated average
     glucose in mg/dL next to HbA1c %, IFCC mmol/mol next to NGSP %,
     previous-result columns, dates, page numbers. Taking "the first
     number after the label" grabs those. Instead every number near the
     label is a candidate: hard-rejected if it is a range bound /
     threshold / date / wrong-unit / eAG / previous value, otherwise
     scored (unit match, "result" wording, closeness) and the best
     plausible candidate wins. Out-of-plausibility values are never
     populated. */
  var EXTREME = { // warn (not reject): double-check against the report
    hba1c: [3.5, 15], glucose: [50, 400], ppbs: [50, 500],
    "random-glucose": [50, 500], bp: [80, 200], ldl: [20, 300],
    hdl: [15, 120], triglycerides: [30, 1000], "total-cholesterol": [80, 400],
    creatinine: [0.3, 8], tsh: [0.05, 50], weight: [30, 200]
  };
  var DECIMAL_PARAMS = { hba1c: 1, creatinine: 1, tsh: 1 };

  function unitAfter(text) {
    var m = text.match(/^\s*(%|mg\s*\/\s*dl|mmol\s*\/\s*mol|mmol\s*\/\s*l|[uµμ]mol\s*\/\s*l|mg\s*\/\s*g|g\s*\/\s*dl|miu\s*\/\s*l|[uµμ]iu\s*\/\s*ml|iu\s*\/\s*l|kg|lbs?|mmhg)(?![a-z])/i);
    return m ? m[1].toLowerCase().replace(/\s+/g, "") : "";
  }

  /* Convert a candidate to the parameter's canonical unit, or return null
     when the printed unit proves this number is something else. */
  function convertValue(p, value, unit) {
    var u = unit.replace("µ", "u").replace("μ", "u");
    function conv(v, note) { return { value: Math.round(v * 100) / 100, note: note || "" }; }
    switch (p.id) {
      case "hba1c":
        if (u === "mmol/mol") return conv(0.09148 * value + 2.152,
          "Converted from IFCC " + value + " mmol/mol to NGSP %.");
        if (u && u !== "%") return null; // mg/dL here is eAG, not HbA1c
        return conv(value);
      case "glucose": case "ppbs": case "random-glucose":
        if (u === "mmol/l") return conv(value * 18.016, "Converted from " + value + " mmol/L to mg/dL.");
        if (u && u !== "mg/dl") return null;
        return conv(value);
      case "ldl": case "hdl": case "total-cholesterol":
        if (u === "mmol/l") return conv(value * 38.67, "Converted from " + value + " mmol/L to mg/dL.");
        if (u && u !== "mg/dl") return null;
        return conv(value);
      case "triglycerides":
        if (u === "mmol/l") return conv(value * 88.57, "Converted from " + value + " mmol/L to mg/dL.");
        if (u && u !== "mg/dl") return null;
        return conv(value);
      case "creatinine":
        if (u === "umol/l") return conv(value / 88.4, "Converted from " + value + " µmol/L to mg/dL.");
        if (u === "mmol/l") return conv(value * 11.312, "Converted from " + value + " mmol/L to mg/dL.");
        if (u && u !== "mg/dl") return null; // mg/g is urine ACR, not serum creatinine
        return conv(value);
      case "tsh":
        if (u && u !== "miu/l" && u !== "uiu/ml") return null;
        return conv(value);
      case "weight":
        if (u === "lb" || u === "lbs") return conv(value * 0.4536, "Converted from " + value + " lb to kg.");
        if (u !== "kg") return null; // weight needs its unit, else it is age/BMI/etc.
        return conv(value);
      case "bp":
        if (u && u !== "mmhg") return null;
        return conv(value);
      default:
        return conv(value);
    }
  }

  function lastIndexOfRe(re, text) {
    var m, last = -1, r = new RegExp(re.source, "gi");
    while ((m = r.exec(text)) !== null) last = m.index;
    return last;
  }

  /* Score one numeric candidate in the window after a label.
     Returns null to hard-reject, else {value, score, note, unit}. */
  function scoreCandidate(p, windowText, numText, numIndex, occ) {
    occ = occ || {};
    var rawValue = parseFloat(numText);
    var before = windowText.slice(0, numIndex);
    var after = windowText.slice(numIndex + numText.length);
    var beforeTail = before.slice(-45);
    var unit = unitAfter(after);

    // Numbers glued inside alphanumeric tokens are not results:
    // vitamin B12, vitamin D3, the "1" in a stray HbA1c mention.
    if (/[A-Za-z]$/.test(beforeTail)) return null;
    if (/^[A-Za-z]/.test(after) && !unit) return null;

    // Dates, years, page numbers, ages.
    if (/^\s*[\/\-]\s*\d{1,4}\b/.test(after) && p.id !== "bp") return null; // 03/12/2026, ratios
    if (/\d\s*[\/\-]\s*$/.test(beforeTail) && p.id !== "bp") return null;
    if (p.id === "bp" && /\/\s*$/.test(beforeTail)) return null; // diastolic half of 126/82
    if (/^(19|20)\d{2}$/.test(numText)) return null;
    if (/\b(page|age|sex|sample\s*id|lab\s*no|reg\.?\s*no|uhid|mrn)\b[^0-9]{0,12}$/i.test(beforeTail)) return null;
    if (/^\s*(years?|yrs?|months?)\b/i.test(after)) return null;

    // Reference-range bounds and thresholds are not results.
    if (/^\s*[-–—]\s*\d/.test(after)) return null;              // low bound of 4.0-5.6
    if (/\d\s*[-–—]\s*$/.test(beforeTail)) return null;         // high bound
    if (/^\s+to\s+\d/i.test(after)) return null;
    if (/[<≤>≥]=?\s*$/.test(beforeTail)) return null;             // <5.7 normal, >=6.5 diabetes
    if (/\b(up\s*to|below|above|less\s+than|more\s+than|greater\s+than)\s*$/i.test(beforeTail)) return null;

    // Wording that marks this number as reference/previous/eAG — unless a
    // "result/value" marker after it re-points at the actual result.
    var resultAt = lastIndexOfRe(/\b(result|value|observed|found)\b/i, before);
    var refAt = lastIndexOfRe(/\b(ref(?:erence)?|normal\s+range|range|target|goal|desirable|cut[-\s]?off)\b/i, before);
    if (refAt > resultAt && numIndex - refAt < 60) return null;
    var prevAt = lastIndexOfRe(/\b(previous|prior|old|last\s+(?:result|value|report))\b/i, before);
    if (prevAt > resultAt && numIndex - prevAt < 60) return null;
    if (p.id === "hba1c") {
      var eagAt = lastIndexOfRe(/\b(estimated\s+average\s+glucose|eag|mean\s+(?:blood\s+)?glucose)\b/i, before);
      if (eagAt >= 0 && numIndex - eagAt < 50 && unit !== "%") return null;
    }
    if ((p.id === "ldl" || p.id === "hdl") && /\bratio\b/i.test(beforeTail + after.slice(0, 15))) return null;
    if (p.id === "creatinine" && /\b(albumin|acr|ratio|urine)\b/i.test(beforeTail)) return null;

    var converted = convertValue(p, rawValue, unit);
    if (!converted) return null;
    if (!(converted.value >= p.min && converted.value <= p.max)) return null;

    var score = 50 - Math.min(numIndex, 140) / 6;
    if (unit) score += 35;                                       // printed unit matches
    if (resultAt >= 0 && numIndex - resultAt < 40) score += 20;  // "Result: 5.6"
    if (/[:=]\s*$/.test(beforeTail)) score += 15;
    if (DECIMAL_PARAMS[p.id] && /\./.test(numText)) score += 10;
    if (refAt === -1) score += 8;                                // before any range wording
    if (/\n/.test(before)) score -= 25;                          // value on a later line
    if (/\(\s*$/.test(beforeTail) && /^\s*\)/.test(after)) score -= 15;
    if (/^\s*(?:%|mg|mmol|kg|mmhg)?\s*[HL]\b/.test(after)) score += 5; // high/low flag
    // Structured result-table row: label + value + unit + reference
    // interval on the same line is the strongest signal there is.
    if (unit && /^[^\n]{0,30}?\d{1,4}(?:\.\d{1,2})?\s*[-–—]\s*\d{1,4}(?:\.\d{1,2})?/.test(after)) score += 25;
    if (occ.labelAtLineStart) score += 10;
    // Interpretation / remarks prose is not a result table.
    if (occ.inInterpretation) score -= 70;
    // A number buried after a sentence of prose with no unit is not a result.
    var wordsBefore = (before.match(/[A-Za-z]{3,}/g) || []).length;
    if (!unit && wordsBefore >= 5) score -= 40;
    return { value: converted.value, score: score, note: converted.note, unit: unit };
  }

  /* Reference range printed near the chosen value, for the verify warning. */
  function refRangeIn(p, windowText) {
    var re = /(\d{1,4}(?:\.\d{1,2})?)\s*[-–—]\s*(\d{1,4}(?:\.\d{1,2})?)/g, m;
    while ((m = re.exec(windowText)) !== null) {
      var lo = parseFloat(m[1]), hi = parseFloat(m[2]);
      if (lo < hi && lo >= p.min && hi <= p.max * 1.5) {
        return { low: lo, high: hi, text: m[0].replace(/\s+/g, "") };
      }
    }
    var lt = windowText.match(/[<≤]\s*(\d{1,4}(?:\.\d{1,2})?)/);
    if (lt) {
      var cap = parseFloat(lt[1]);
      if (cap >= p.min && cap <= p.max) return { low: null, high: cap, text: "<" + lt[1] };
    }
    return null;
  }

  /* Find a report date in the text: labelled dates first, then any date.
     Accepts 2026-12-03, 03/12/2026, 03-12-2026, 3 Dec 2026, Dec 3, 2026.
     Indian reports are day-first for numeric dates. */
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function toISO(y, m, d) {
    y = +y; m = +m; d = +d;
    if (y < 100) y += 2000;
    if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  }
  function parseDateIn(text) {
    var s = String(text || "");
    var labelled = s.match(/(?:report\s+(?:date|generated)|sample\s+(?:collection\s+date|collected)|collection\s+date|collected\s+on|generated\s+on|received\s+on|registered\s+on|date\s+of\s+(?:test|report|collection)|reported\s+on|dated?)\s*(?:on)?\s*[:\-]?\s*([^\n]{0,30})/i);
    var candidates = labelled ? [labelled[1], s] : [s];
    for (var c = 0; c < candidates.length; c++) {
      var t = candidates[c], m;
      if ((m = t.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/))) {
        var iso1 = toISO(m[1], m[2], m[3]); if (iso1) return iso1;
      }
      if ((m = t.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/))) {
        var iso2 = toISO(m[3], m[2], m[1]); if (iso2) return iso2; // day-first
      }
      if ((m = t.match(/\b(\d{1,2})[\s\-\/](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s,\-\/](20\d{2})\b/i))) {
        var iso3 = toISO(m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], m[1]); if (iso3) return iso3;
      }
      if ((m = t.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s\/\-](\d{1,2})(?:st|nd|rd|th)?,?[\s\/\-](20\d{2})\b/i))) {
        var iso4 = toISO(m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], m[2]); if (iso4) return iso4;
      }
    }
    return null;
  }

  /* Is this label mention inside an interpretation/remarks/reference
     section rather than the result table? The nearest preceding section
     header decides; a results header resets it. */
  function inInterpretationSection(raw, index) {
    var before = raw.slice(0, index);
    var bad = lastIndexOfRe(/\b(interpretation|remarks?|comments?|clinical\s+significance|biological\s+reference|reference\s+interval|impaired\s+fasting|prediabetes)\b/i, before);
    if (bad === -1) return false;
    var good = lastIndexOfRe(/\b(investigation|test\s+results?|laboratory\s+report|result\s+table)\b/i, before);
    return bad > good;
  }

  /* Parse document text for medical values.
     Returns { ok, hasMedicalDetails, isPrescription, reportDate,
               extracted: [{parameterId,label,value,unit,date,snippet,
                            warning, note, confidence, refRange}],
               debugText, message } — extracted contains ONLY values
     present in the text, picked by candidate scoring (see above). */
  function parseMedicalText(text, opts) {
    opts = opts || {};
    var raw = String(text || "");
    var reportDate = parseDateIn(raw);
    var extracted = [];

    PARAMETERS.forEach(function (p) {
      var candidates = [];
      p.patterns.forEach(function (pattern) {
        var re = new RegExp(pattern.source, "gi");
        var m;
        while ((m = re.exec(raw)) !== null) {
          // "Non-HDL cholesterol" is a different analyte; "HDL" inside it
          // must not claim the value.
          if (p.id === "hdl" && /\bnon[-\s]?$/i.test(raw.slice(Math.max(0, m.index - 6), m.index))) continue;
          var winStart = m.index + m[0].length;
          var windowText = raw.slice(winStart, winStart + 180);
          // Cut the window at the next *different* parameter's label so a
          // neighbouring test's value is never claimed for this one.
          var dia = /\bdiastolic\b/i.exec(windowText);
          if (dia && dia.index > 0) windowText = windowText.slice(0, dia.index);
          PARAMETERS.forEach(function (q) {
            if (q.id === p.id) return;
            q.patterns.forEach(function (qp) {
              var qm = new RegExp(qp.source, "i").exec(windowText);
              if (qm && qm.index > 0) windowText = windowText.slice(0, qm.index);
            });
          });
          var lineStart = raw.lastIndexOf("\n", m.index - 1) + 1;
          var occ = {
            labelAtLineStart: raw.slice(lineStart, m.index).trim().length <= 3,
            inInterpretation: inInterpretationSection(raw, m.index)
          };
          var numRe = /\d{1,4}(?:\.\d{1,2})?/g, nm;
          while ((nm = numRe.exec(windowText)) !== null) {
            var scored = scoreCandidate(p, windowText, nm[0], nm.index, occ);
            if (!scored) continue;
            candidates.push({
              value: scored.value, score: scored.score, note: scored.note,
              numIndex: nm.index,
              absIndex: winStart + nm.index, labelIndex: m.index,
              labelLength: m[0].length, windowText: windowText
            });
          }
        }
      });
      candidates = candidates.filter(function (c) { return c.score >= 25; });
      if (!candidates.length) return;
      // Same number found via two label synonyms: keep the best score.
      var byPos = {};
      candidates.forEach(function (c) {
        if (!byPos[c.absIndex] || byPos[c.absIndex].score < c.score) byPos[c.absIndex] = c;
      });
      candidates = Object.keys(byPos).map(function (k) { return byPos[k]; })
        .sort(function (a, b) { return b.score - a.score; });
      var best = candidates[0];
      var rival = candidates.filter(function (c) {
        return Math.abs(c.value - best.value) > Math.max(0.05, best.value * 0.02);
      })[0];
      var uncertain = !!(rival && best.score - rival.score < 12);

      // Only a range printed on the value's own line counts as the
      // report's reference range — interpretation bands on later lines
      // ("Normal <5.7, Prediabetes 5.7-6.4") must not trigger warnings.
      var lineEnd = best.windowText.indexOf("\n", best.numIndex);
      var refRange = refRangeIn(p, lineEnd === -1 ? best.windowText
        : best.windowText.slice(0, lineEnd));
      var warnings = [];
      if (uncertain) {
        warnings.push("The agent found more than one possible " + p.label +
          " value in this report (" + best.value + " and " + rival.value + " " + p.unit +
          ") and picked " + best.value + ". Please check it against your report and edit if needed.");
      }
      if (refRange && ((refRange.low !== null && best.value < refRange.low) ||
                       (refRange.high !== null && best.value > refRange.high))) {
        warnings.push(best.value + " " + p.unit + " is outside the reference range printed in your report (" +
          refRange.text + " " + p.unit + "). That can be a real result — just double-check the number before confirming.");
      }
      var ext = EXTREME[p.id];
      if (ext && (best.value < ext[0] || best.value > ext[1])) {
        warnings.push(best.value + " " + p.unit + " looks unusually " +
          (best.value < ext[0] ? "low" : "high") + " for " + p.label +
          ". Please verify it against your report before confirming.");
      }
      extracted.push({
        parameterId: p.id,
        label: p.label,
        value: best.value,
        unit: p.unit,
        date: reportDate,
        snippet: (function () {
          var ls = raw.lastIndexOf("\n", best.labelIndex - 1) + 1;
          var le = raw.indexOf("\n", best.labelIndex);
          if (le === -1) le = raw.length;
          var line = raw.slice(ls, le).replace(/\s+/g, " ").trim();
          return line.length > 140 ? snippetAround(raw, best.labelIndex, best.labelLength) : line;
        })(),
        warning: warnings.join(" "),
        note: best.note || "",
        confidence: uncertain ? "low" : (best.score >= 70 ? "high" : "medium"),
        refRange: refRange
      });
    });

    var isPrescription = PRESCRIPTION_HINTS.some(function (re) { return re.test(raw); });
    var hasMedicalDetails = extracted.length > 0 || isPrescription;
    var result = {
      ok: hasMedicalDetails,
      hasMedicalDetails: hasMedicalDetails,
      isPrescription: isPrescription,
      reportDate: reportDate,
      extracted: extracted,
      message: hasMedicalDetails ? "" : REJECTION_MESSAGE
    };
    result.debugText = buildExtractionDebug(opts.fileName || "", result, raw);
    return result;
  }

  /* Copyable debug: exactly what the agent read and picked, so a user can
     send it to Buddy when a value looks wrong. Nothing is uploaded — the
     user copies and shares it themselves. Contains report text: share
     only with someone trusted. */
  function buildExtractionDebug(fileName, parsed, rawText) {
    var lines = String(rawText || "").split(/\n/).map(function (l) { return l.trim(); })
      .filter(Boolean);
    var relevant = lines.filter(function (l) {
      return /hba1c|glycated|glycosylated|h(?:ae|e)moglobin|glucose|sugar|cholesterol|\bldl\b|\bhdl\b|triglycer|creatinine|\btsh\b|blood\s+pressure|\bbp\b|weight|prescription|report\s+date|estimated\s+average/i.test(l);
    }).slice(0, 60);
    var out = ["Digi Medic extraction debug",
      "File: " + (fileName || "(unknown)"),
      "Report date read: " + (parsed.reportDate || "(none)"),
      "Values picked:"];
    if (parsed.extracted && parsed.extracted.length) {
      parsed.extracted.forEach(function (e) {
        out.push("- " + e.label + ": " + e.value + " " + e.unit +
          " (confidence " + (e.confidence || "?") + ")" +
          (e.note ? " [" + e.note + "]" : "") +
          (e.warning ? " WARNING: " + e.warning : "") +
          "\n  From line: \"" + e.snippet + "\"");
      });
    } else {
      out.push("- (none)");
    }
    out.push("Relevant lines the agent read from the file:");
    out.push(relevant.length ? relevant.join("\n") : "(no readable medical lines)");
    return out.join("\n").slice(0, 6000);
  }

  function isPdf(file) {
    return /\.pdf$/i.test(file.name || "") || file.type === "application/pdf";
  }
  function isImage(file) {
    return /^image\//.test(file.type || "") || /\.(png|jpe?g|webp|heic|gif)$/i.test(file.name || "");
  }
  function isText(file) {
    return /^text\//.test(file.type || "") || /\.(txt|csv)$/i.test(file.name || "");
  }

  /* Read a File in the browser and parse it. Resolves to the parse result
     plus { fileName, readable, reason } — never rejects. */
  function readFile(file) {
    var base = { fileName: file.name, extracted: [], reportDate: null, isPrescription: false,
      debugText: "Digi Medic extraction debug\nFile: " + file.name +
        "\nValues picked: (none — file could not be read as text)" };
    if (isImage(file)) {
      return Promise.resolve(Object.assign(base, {
        ok: false, readable: false, reason: "image-ocr-unavailable",
        message: "I can't read text from a photo in this test build yet (OCR arrives with the Phase 2 backend). " +
          "Please upload a text-based PDF report, or enter the values from this image manually below and verify them."
      }));
    }
    if (isText(file)) {
      return file.text().then(function (text) {
        var parsed = parseMedicalText(text, { fileName: file.name });
        return Object.assign(base, parsed, { readable: true, rawText: text.slice(0, 30000), reason: parsed.ok ? "" : "no-medical-details" });
      }).catch(function () {
        return Object.assign(base, { ok: false, readable: false, reason: "read-error",
          message: "I couldn't read that file. Please try a text-based PDF report." });
      });
    }
    if (isPdf(file)) {
      var lib = global.pdfjsLib;
      if (!lib) {
        return Promise.resolve(Object.assign(base, {
          ok: false, readable: false, reason: "pdf-reader-unavailable",
          message: "The PDF reader couldn't load (it needs internet for the pdf.js library). " +
            "Check your connection and try again, or enter the values manually below."
        }));
      }
      try { lib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL; } catch (e) {}
      return file.arrayBuffer().then(function (buf) {
        return lib.getDocument({ data: new Uint8Array(buf) }).promise;
      }).then(function (pdf) {
        var pages = [];
        var chain = Promise.resolve();
        for (var n = 1; n <= pdf.numPages; n++) {
          (function (pageNo) {
            chain = chain.then(function () { return pdf.getPage(pageNo); })
              .then(function (page) { return page.getTextContent(); })
              .then(function (tc) {
                // Rebuild lines using pdf.js end-of-line markers.
                var line = "", lines = [];
                tc.items.forEach(function (item) {
                  line += item.str + " ";
                  if (item.hasEOL) { lines.push(line.trim()); line = ""; }
                });
                if (line.trim()) lines.push(line.trim());
                pages.push(lines.join("\n"));
              });
          })(n);
        }
        return chain.then(function () { return pages.join("\n"); });
      }).then(function (text) {
        if (!text || text.replace(/\s/g, "").length < 20) {
          return Object.assign(base, {
            ok: false, readable: false, reason: "scanned-pdf",
            message: "I couldn't read text from this PDF — it looks like a scanned or photographed report with no text layer. " +
              "OCR arrives with the Phase 2 backend. Please upload a text-based PDF, or enter the values manually below and verify them."
          });
        }
        var parsed = parseMedicalText(text, { fileName: file.name });
        return Object.assign(base, parsed, { readable: true, rawText: text.slice(0, 30000), reason: parsed.ok ? "" : "no-medical-details" });
      }).catch(function () {
        return Object.assign(base, {
          ok: false, readable: false, reason: "pdf-parse-error",
          message: "I couldn't read that PDF — it may be corrupted or password-protected. " +
            "Please try another copy, or enter the values manually below."
        });
      });
    }
    return Promise.resolve(Object.assign(base, {
      ok: false, readable: false, reason: "unsupported-file",
      message: "That file type isn't supported. Please upload a PDF report or prescription."
    }));
  }

  var api = {
    PARAMETERS: PARAMETERS,
    REJECTION_MESSAGE: REJECTION_MESSAGE,
    parseMedicalText: parseMedicalText,
    buildExtractionDebug: buildExtractionDebug,
    parseDateIn: parseDateIn,
    readFile: readFile,
    isPdf: isPdf, isImage: isImage, isText: isText
  };
  global.DigiMedicExtract = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
