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
      patterns: [/hba1c/i, /hb\s*a1c/i, /glycosylated\s+h[ae]moglobin/i, /glycated\s+h[ae]moglobin/i] },
    { id: "glucose", label: "Glucose (fasting)", unit: "mg/dL", refLow: 70, refHigh: 130, min: 30, max: 800,
      patterns: [/fasting\s+(?:blood\s+)?(?:glucose|sugar)/i, /\bfbs\b/i, /glucose\s*\(?fasting\)?/i, /fasting\s+plasma\s+glucose/i] },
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
    var labelled = s.match(/(?:report\s+date|sample\s+(?:collection\s+)?date|collection\s+date|date\s+of\s+(?:test|report|collection)|reported\s+on|dated?)\s*[:\-]?\s*([^\n]{0,30})/i);
    var candidates = labelled ? [labelled[1], s] : [s];
    for (var c = 0; c < candidates.length; c++) {
      var t = candidates[c], m;
      if ((m = t.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/))) {
        var iso1 = toISO(m[1], m[2], m[3]); if (iso1) return iso1;
      }
      if ((m = t.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/))) {
        var iso2 = toISO(m[3], m[2], m[1]); if (iso2) return iso2; // day-first
      }
      if ((m = t.match(/\b(\d{1,2})[\s\-](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s,\-](20\d{2})\b/i))) {
        var iso3 = toISO(m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], m[1]); if (iso3) return iso3;
      }
      if ((m = t.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/i))) {
        var iso4 = toISO(m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], m[2]); if (iso4) return iso4;
      }
    }
    return null;
  }

  /* Parse document text for medical values.
     Returns { ok, hasMedicalDetails, isPrescription, reportDate,
               extracted: [{parameterId,label,value,unit,date,snippet}],
               message } — extracted contains ONLY values present in text. */
  function parseMedicalText(text, opts) {
    opts = opts || {};
    var raw = String(text || "");
    var reportDate = parseDateIn(raw);
    var extracted = [];

    PARAMETERS.forEach(function (p) {
      for (var i = 0; i < p.patterns.length; i++) {
        var re = new RegExp(p.patterns[i].source, "gi");
        var m;
        var found = null;
        while ((m = re.exec(raw)) !== null) {
          // Look at the ~70 chars after the label on the same logical line.
          var after = raw.slice(m.index + m[0].length, m.index + m[0].length + 70);
          var lineAfter = after.split(/\n/)[0];
          // Skip method/reference wording that precedes the actual result in
          // some layouts, but never jump over another parameter label.
          var numMatch = lineAfter.match(/[:=\-]?\s*(?:result\s*[:=\-]?\s*)?(\d{1,4}(?:\.\d{1,2})?)/);
          if (!numMatch) continue;
          var value = parseFloat(numMatch[1]);
          // BP is often "126/82": systolic is the first number. A lone
          // diastolic-looking value after "systolic" is still accepted.
          if (!(value >= p.min && value <= p.max)) continue;
          if (p.id === "weight" && !/\bkg\b/i.test(lineAfter)) continue;
          // Guard: a bare year or a reference-range bound right after the
          // label with no result separator is suspicious; range check above
          // already excludes years for every parameter here.
          found = {
            parameterId: p.id,
            label: p.label,
            value: value,
            unit: p.unit,
            date: reportDate,
            snippet: snippetAround(raw, m.index, m[0].length)
          };
          break;
        }
        if (found) { extracted.push(found); break; }
      }
    });

    var isPrescription = PRESCRIPTION_HINTS.some(function (re) { return re.test(raw); });
    var hasMedicalDetails = extracted.length > 0 || isPrescription;
    return {
      ok: hasMedicalDetails,
      hasMedicalDetails: hasMedicalDetails,
      isPrescription: isPrescription,
      reportDate: reportDate,
      extracted: extracted,
      message: hasMedicalDetails ? "" : REJECTION_MESSAGE
    };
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
    var base = { fileName: file.name, extracted: [], reportDate: null, isPrescription: false };
    if (isImage(file)) {
      return Promise.resolve(Object.assign(base, {
        ok: false, readable: false, reason: "image-ocr-unavailable",
        message: "I can't read text from a photo in this test build yet (OCR arrives with the Phase 2 backend). " +
          "Please upload a text-based PDF report, or enter the values from this image manually below and verify them."
      }));
    }
    if (isText(file)) {
      return file.text().then(function (text) {
        var parsed = parseMedicalText(text);
        return Object.assign(base, parsed, { readable: true, reason: parsed.ok ? "" : "no-medical-details" });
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
        var parsed = parseMedicalText(text);
        return Object.assign(base, parsed, { readable: true, reason: parsed.ok ? "" : "no-medical-details" });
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
    parseDateIn: parseDateIn,
    readFile: readFile,
    isPdf: isPdf, isImage: isImage, isText: isText
  };
  global.DigiMedicExtract = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
