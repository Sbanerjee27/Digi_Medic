/* Digi Medic — extraction-model second reader (opt-in, test phase).
 *
 * FREE FOR LIFETIME by design (suro's standing rule): open weights
 * (Xenova/distilbert-base-cased-distilled-squad, DistilBERT fine-tuned on
 * SQuAD, Apache-2.0) run entirely in the patient's browser via
 * Transformers.js + ONNX Runtime Web (WASM). No paid API, no API key, no
 * card, no trial. Report text never leaves the device.
 *
 * Download: ~66 MB one time (quantized q8), then browser-cached and
 * usable offline. Lazy-loaded only when the user taps the second-reader
 * button on the verify screen, with size disclosed first. If it cannot
 * load, the deterministic rule parser's values stand alone — graceful
 * fallback, never a fake reading.
 *
 * ROLE: second reader, never the source of truth.
 * 1. The deterministic parser (extract.js) reads structured result rows.
 * 2. This model is asked a targeted question per parameter over ONLY the
 *    result-row lines for that parameter — interpretation/remarks/
 *    reference-interval lines are excluded from its context, because
 *    full-text QA on lab reports grabs exactly those traps (measured:
 *    full-text context picked the impaired-fasting range and B12 prose;
 *    result-row chunking picked the correct value 6/6 on anonymised
 *    Healthians-style patterns).
 * 3. Its answer span is deterministically validated: numeric, literally
 *    present in the document with clean boundaries (not B12-style glued
 *    tokens), plausible range, not a reference-range bound.
 * 4. Agreement raises confidence; disagreement is flagged on the verify
 *    screen for the user, whose explicit check remains the final gate.
 *    Nothing enters trends from this model without that verification.
 */
(function (global) {
  "use strict";

  var MODEL_ID = "Xenova/distilbert-base-cased-distilled-squad";
  var MODEL_NAME = "DistilBERT-SQuAD extraction model";
  var DOWNLOAD_MB = 66;

  var QUESTIONS = {
    "hba1c": "What is the HbA1c result value in percent?",
    "glucose": "What is the fasting glucose result value?",
    "ppbs": "What is the postprandial glucose result value?",
    "random-glucose": "What is the random glucose result value?",
    "bp": "What is the blood pressure result?",
    "ldl": "What is the LDL cholesterol result value?",
    "hdl": "What is the HDL cholesterol result value?",
    "triglycerides": "What is the triglycerides result value?",
    "total-cholesterol": "What is the total cholesterol result value?",
    "creatinine": "What is the creatinine result value?",
    "tsh": "What is the TSH result value?",
    "weight": "What is the weight result value?"
  };

  var LABELS = {
    "hba1c": /hba1c|glycosylated|glycated|glycoh(?:ae|e)moglobin/i,
    "glucose": /fasting/i,
    "ppbs": /post[-\s]?prandial|\bppbs\b|\bppbg\b/i,
    "random-glucose": /random\s+(?:blood\s+)?(?:glucose|sugar)|\brbs\b/i,
    "bp": /blood\s+pressure|\bb\.?p\.?\b|systolic/i,
    "ldl": /\bldl\b/i,
    "hdl": /\bhdl\b/i,
    "triglycerides": /triglycerides?|\btgl\b/i,
    "total-cholesterol": /total\s+cholesterol/i,
    "creatinine": /creatinine/i,
    "tsh": /\btsh\b|thyroid\s+stimulating/i,
    "weight": /\bweight\b/i
  };

  /* Lines that must never be the model's context: interpretation prose,
     reference intervals, estimated-average-glucose (for glucose params),
     ratio rows, non-HDL when asking HDL. */
  var EXCLUDE = /interpretation|impaired|prediabetes|remarks?|comments?|clinical\s+significance|reference\s+(range|interval)|biological\s+reference/i;

  function relevantLines(text, parameterId) {
    var label = LABELS[parameterId];
    if (!label) return [];
    return String(text || "").split(/\n/).map(function (l) { return l.trim(); })
      .filter(function (l) {
        if (!l || !label.test(l) || EXCLUDE.test(l)) return false;
        if (!/\d/.test(l)) return false;
        if ((parameterId === "glucose" || parameterId === "ppbs" || parameterId === "random-glucose") &&
            /estimated\s+average|average\s+estimated|\beag\b/i.test(l)) return false;
        if ((parameterId === "ldl" || parameterId === "hdl") && /ratio/i.test(l)) return false;
        if (parameterId === "hdl" && !/\bhdl\b/i.test(l.replace(/non[-\s]?hdl/gi, ""))) return false;
        if (parameterId === "creatinine" && /albumin|acr|urine/i.test(l)) return false;
        return true;
      }).slice(0, 4);
  }

  /* Answer spans come back token-spaced ("5. 40 %", "91. 2 mg / dl 70 - 100").
     The result is the first clean number; a span that IS a range is rejected. */
  function parseAnswerSpan(answer) {
    var s = String(answer || "").replace(/(\d)\s*\.\s*(\d)/g, "$1.$2").trim();
    if (!s) return null;
    if (/^\d{1,4}(?:\.\d{1,2})?\s*[-–—]\s*\d/.test(s)) return null; // range, not result
    var m = s.match(/(?<![A-Za-z0-9.])(\d{1,4}(?:\.\d{1,2})?)(?![0-9])/);
    if (!m) return null;
    return { value: parseFloat(m[1]), valueText: m[1], span: s };
  }

  function validateQaAnswer(parameterId, answer, score, sourceText, catalogue) {
    var cat = (catalogue || []).find(function (p) { return p.id === parameterId; });
    if (!cat) return { ok: false, reason: "unknown parameter" };
    if (typeof score === "number" && score < 0.15) return { ok: false, reason: "model score too low" };
    var parsed = parseAnswerSpan(answer);
    if (!parsed) return { ok: false, reason: "answer span is not a clean result number" };
    if (!(parsed.value >= cat.min && parsed.value <= cat.max)) {
      return { ok: false, reason: "value outside plausible range" };
    }
    // Verbatim in the document with clean boundaries (kills B12-style grabs).
    var variants = [parsed.valueText, String(parsed.value),
      parsed.valueText.replace(/0+$/, "").replace(/\.$/, "")];
    var lines = String(sourceText || "").split(/\n/);
    var snippet = null;
    for (var i = 0; i < lines.length && !snippet; i++) {
      var line = lines[i].trim();
      if (!LABELS[parameterId] || !LABELS[parameterId].test(line) || EXCLUDE.test(line)) continue;
      if (parameterId === "hdl" && !/\bhdl\b/i.test(line.replace(/non[-\s]?hdl/gi, ""))) continue;
      var hit = variants.some(function (v) {
        return v && new RegExp("(?<![A-Za-z0-9.])" + v.replace(".", "\\.") + "(?![0-9])").test(line);
      });
      if (hit) snippet = line;
    }
    if (!snippet) return { ok: false, reason: "value not found verbatim on a result line" };
    return {
      ok: true,
      result: {
        parameterId: cat.id, label: cat.label, value: parsed.value, unit: cat.unit,
        date: null, snippet: snippet, source: "extraction-model",
        score: typeof score === "number" ? score : null, confidence: "low",
        note: "Read by the on-device extraction model (" + MODEL_NAME + ") and validated against the document text.",
        warning: "", refRange: null
      }
    };
  }

  /* Combine parser values with second-reader values.
     Agreement: note on the item. Disagreement: warning flag, parser value
     stays in the field (structured rows first) and the user decides.
     Model-only parameters are added as flagged proposals. */
  function combineWithParser(parserExtracted, qaResults) {
    var items = (parserExtracted || []).map(function (e) { return Object.assign({}, e); });
    var byId = {};
    items.forEach(function (e) { byId[e.parameterId] = e; });
    var agreed = 0, disagreed = 0, added = 0;
    (qaResults || []).forEach(function (qa) {
      var existing = byId[qa.parameterId];
      if (!existing) {
        qa.warning = "Only the extraction model found this value — please check it against your report and edit if needed.";
        items.push(qa); byId[qa.parameterId] = qa; added++;
        return;
      }
      var tol = Math.max(0.05, existing.value * 0.02);
      if (Math.abs(existing.value - qa.value) <= tol) {
        existing.note = ((existing.note ? existing.note + " " : "") +
          "Second reader (extraction model) agrees: " + qa.value + " " + qa.unit + ".").trim();
        if (existing.confidence === "medium") existing.confidence = "high";
        agreed++;
      } else {
        existing.warning = ((existing.warning ? existing.warning + " " : "") +
          "⚠️ Second reader disagreement: the extraction model read " + qa.value + " " + qa.unit +
          " from “" + qa.snippet + "” while the parser read " + existing.value + " " + existing.unit +
          ". Please check your report and edit the value if needed.").trim();
        existing.confidence = "low";
        disagreed++;
      }
    });
    return { items: items, agreed: agreed, disagreed: disagreed, added: added };
  }

  /* ---------- browser model loading + inference (lazy, on demand) ---------- */
  var status = { state: "off", progress: 0, message: "" };
  var pipelinePromise = null;

  function getStatus() { return status; }

  function loadModel(onStatus) {
    if (pipelinePromise) return pipelinePromise;
    pipelinePromise = (async function () {
      var tf = await import("@huggingface/transformers");
      if (tf.env) { tf.env.allowLocalModels = false; tf.env.useBrowserCache = true; }
      status = { state: "loading", progress: 0,
        message: "Downloading " + MODEL_NAME + " (~" + DOWNLOAD_MB + " MB, one time, then cached)…" };
      if (onStatus) onStatus(status);
      var qa = await tf.pipeline("question-answering", MODEL_ID, {
        dtype: "q8",
        progress_callback: function (p) {
          if (p && p.status === "progress" && p.total) {
            status.progress = Math.round((p.loaded / p.total) * 100);
            if (onStatus) onStatus(status);
          }
        }
      });
      status = { state: "ready", progress: 100,
        message: MODEL_NAME + " ready on-device. Works offline now." };
      if (onStatus) onStatus(status);
      return qa;
    })();
    pipelinePromise.catch(function () {
      pipelinePromise = null;
      status = { state: "failed", progress: 0,
        message: "Extraction model couldn't load on this device — parser values stand alone." };
      if (onStatus) onStatus(status);
    });
    return pipelinePromise;
  }

  /* Ask the model about every parameter whose result lines exist.
     Returns validated results only; throws on model load failure so the
     UI can fall back honestly to the parser values. */
  async function runSecondReader(text, catalogue, onStatus) {
    var qa = await loadModel(onStatus);
    var results = [];
    var ids = Object.keys(QUESTIONS);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var lines = relevantLines(text, id);
      if (!lines.length) continue;
      var out = await qa(QUESTIONS[id], lines.join("\n"));
      var checked = validateQaAnswer(id, out && out.answer, out && out.score, text, catalogue);
      if (checked.ok) results.push(checked.result);
    }
    return results;
  }

  var api = {
    MODEL_ID: MODEL_ID, MODEL_NAME: MODEL_NAME, DOWNLOAD_MB: DOWNLOAD_MB,
    QUESTIONS: QUESTIONS, relevantLines: relevantLines,
    parseAnswerSpan: parseAnswerSpan, validateQaAnswer: validateQaAnswer,
    combineWithParser: combineWithParser,
    getStatus: getStatus, loadModel: loadModel, runSecondReader: runSecondReader
  };
  global.DigiMedicExtractQa = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
