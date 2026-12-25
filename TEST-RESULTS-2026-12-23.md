# Digi Medic — End-to-End Test Results

**Date:** 23 December 2026, ~3:05 pm IST
**App:** https://sbanerjee27.github.io/Digi_Medic/
**Repo:** https://github.com/Sbanerjee27/Digi_Medic (`main`, delete/edit commit `fe52ecf`)
**Requested by:** suro — "Can u test everything end to end and store test results for me to review"

## Summary

| Suite | Result |
|---|---|
| Unit tests (`node tests.js`) | ✅ 46 / 46 passed |
| E2E scenario tests (`node e2e-tests.js`) | ✅ 22 / 22 passed |
| Live Pages asset checks | ✅ 14 / 14 HTTP 200 |
| Sample PDF fixtures through parser | ✅ 2 / 2 correct |
| **Total automated** | **✅ 84 / 84 passed, 0 failed** |
| Manual/device checks | ⏳ 8 listed below (need a real phone/browser — not faked) |

How to re-run: `node tests.js && node e2e-tests.js` in the repo root.
E2E scenarios simulate full user journeys through the same modules the
browser UI calls (profile, data, extract, extract-qa, meal-agent,
food-vision, agent, auth), plus static checks of the mobile UI wiring.
All test data is fictional/anonymised — no personal medical data.

## E2E scenarios

| Area | Scenario | Result |
|---|---|---|
| Onboarding | new patient: profile created, empty workspace, doctor access off | ✅ PASS |
| Onboarding | patient without upload/manual values is blocked; doctor may skip upload | ✅ PASS |
| Onboarding | returning user routes straight to dashboard with data intact | ✅ PASS |
| Report upload | lab report journey: extract -> verify values -> trends + document + record | ✅ PASS |
| Report upload | B12/range regression: interpretation prose never populates values | ✅ PASS |
| Report upload | wrong file rejected with exact message, nothing recorded | ✅ PASS |
| Report upload | date parsing: report formats incl. 02/Nov/2026, day-first | ✅ PASS |
| Report upload | second-reader validation: agreement, disagreement flag, hallucination rejected | ✅ PASS |
| Manual entry | manual values enter trends only as typed, labelled manual | ✅ PASS |
| Trends | point-count behaviour data: 0 empty, 1 single, 2 delta, 3+ trend | ✅ PASS |
| Multi-user | two patients + seed on one device stay isolated | ✅ PASS |
| Doctor/consent | doctor blocked without consent; chatbot refuses; grant opens; revoke closes | ✅ PASS |
| Doctor/consent | patient list source: registered patients only, doctor profile excluded | ✅ PASS |
| Meals | jalebi pattern: vision scoring ranks jalebi first, macros + sugary recommendation | ✅ PASS |
| Meals | manual correction: grouped categories, search, auto-expand rules | ✅ PASS |
| Meals | balanced vs high-carb meals; chatbot reports macros/recommendation | ✅ PASS |
| Delete/edit | wrong values removed: reading delete + document delete with linked readings | ✅ PASS |
| Delete/edit | edit reading value/date; doctor read-only for all delete/edit | ✅ PASS |
| Sign-in | any verified Google account accepted; unverified/expired rejected | ✅ PASS |
| Mobile/UI | bottom tab bar with Meals, chat FAB above it, safe-area padding | ✅ PASS |
| Mobile/UI | delete/edit UI present for patient, absent for doctor; confirm modal names item | ✅ PASS |
| Privacy/assets | privacy page + index asset wiring present | ✅ PASS |

## Evidence highlights

- **B12/range regression:** anonymised Healthians-style report extracts
  HbA1c 5.4% and fasting glucose 91.2 mg/dL from the result-table rows —
  not 12 (from "vitamin B12") and not 100 (from the impaired-fasting
  reference range). Report date 02/Nov/2026 parsed correctly.
- **Wrong file:** invoice fixture rejected with "The file uploaded
  doesn't have medical details…" and zero values recorded. Sample lab
  fixture extracts HbA1c 7.6%, fasting 142 mg/dL, BP 126 mmHg,
  LDL 118 mg/dL, dated 2026-12-03.
- **Second reader:** extraction-model answers are validated (verbatim
  value, plausible range); a hallucinated 9.9% and a B12 "12" are
  rejected; disagreement with the parser is flagged, parser value kept.
- **Meals:** jalebi pattern ranks jalebi first in vision scoring;
  macros 38 g carbs / 1 g protein / 260 kcal with sugary-item
  recommendation, no dose advice. Manual correction is collapsed by
  default (no chip wall), grouped + searchable, auto-expands only on
  identification failure/low confidence.
- **Consent:** doctor chatbot refuses patient values without consent,
  answers after grant, refuses again after revoke. Doctor delete/edit
  attempts are refused in the data layer for readings, documents,
  prescriptions and records.
- **Delete/edit:** wrong reading deleted from trends/summary/chatbot;
  document deletion with the checkbox removes its extracted readings
  and history entry; every delete/edit lands in the patient's audit log.
- **Isolation:** two patients + seed workspace on one device never share
  data; seed data deletable and restored by reset.
- **Live site:** `/`, `index.html`, `styles.css`, `config.js`, `data.js`,
  `auth.js`, `profile.js`, `agent.js`, `meal-agent.js`, `food-vision.js`,
  `extract.js`, `extract-qa.js`, `app.js`, `privacy.html` all returned
  HTTP 200 from GitHub Pages; live `app.js` is byte-identical to the repo.

## Known limits (honest)

- Test build: data lives in each browser's localStorage, per account.
  Cross-device sync and a doctor seeing patients registered on other
  devices need the Phase 2 backend (Supabase free tier). Repo is public;
  do not enter real medical data yet.
- Report reading works on text-based PDFs. Scanned PDFs/photos need OCR
  (Phase 2) and currently route to manual entry — values are never invented.
- Meal identification and the extraction second reader download open
  models on first use (~89 MB / ~66 MB, then cached), free for lifetime,
  running in-browser. Macros are approximate estimates, editable.
- Chatbot/summary are grounded rules over app data, not a general LLM;
  no diagnosis or medication-dose advice by design.

## Manual / device checks still needed (suro + friend)

1. **Google sign-in (new Gmail):** open the Pages link in a fresh browser
   profile → Sign in with Google → onboarding (Patient, name, DOB,
   upload) → own empty dashboard. If Google shows "unverified app":
   Advanced → Go to Digi Medic.
2. **Returning sign-in:** sign out, sign back in with the same Gmail →
   straight to dashboard, data intact.
3. **Friend removes wrong values:** Dashboard → HbA1c card → 🗑️ Delete
   on the wrong reading (confirm names it), same for fasting glucose;
   or Reports → delete the report document with "Also delete the
   reading(s) extracted from this file" ticked. Then re-upload the
   report and check HbA1c/fasting match the table with the report date.
4. **Meal photo on iPhone:** Meals (bottom bar) → jalebi photo →
   Identify food & autofill (Wi-Fi first time, ~89 MB) → expect
   Jalebi/Imarti with confidence, macros, recommendation.
5. **Second reader on phone:** upload a text lab PDF → verify screen →
   🤖 Second reader (~66 MB first time) → agreement/disagreement flags.
6. **Mobile layout:** bottom tab bar shows Home/Records/Reports/Meals/
   Access; Meals reachable; manual correction collapsed; delete modal
   and chat button don't overlap the tab bar.
7. **Doctor flow on one device:** register a second account as Doctor,
   confirm patient shows 🔒 until the patient grants access in
   Access & audit; doctor sees no delete/edit buttons.
8. **Wrong-file upload on phone:** upload a non-medical PDF/photo →
   "The file uploaded doesn't have medical details…" and nothing added.


## Addendum — 24 Dec 2026: citations + approval-before-write

- Chatbot answers now carry a visible Sources list (record type, date,
  value, exact source line/document where available); no matching record
  → "No record found", no invented values, no citations.
- Extracted readings and meal-photo entries are explicit ⏳ proposals:
  per-reading approve (uncheck = reject) + edit, overall approve/reject;
  meal proposal approve/reject. Rejected proposals write nothing;
  approvals/rejections are audit-logged. Reading source lines persist
  on the point so later chat answers can cite them.
- Automated: `node tests.js` 56 passed (5 new), `node e2e-tests.js`
  23 scenarios passed (1 new). Local HTTP smoke: index 200.
- Manual/device (not faked): iPhone retest of chat Sources list,
  proposal approve/reject on upload + meal flows, layout above tab bar.

## Addendum — 24 Dec 2026: Indian-food head v2 integrated

- `indian-food-head-v2.json` (19,992 B, 28 classes) shipped with the app;
  `food-vision.js` scores CLIP `image_embeds` with the temperature-
  calibrated head and merges with zero-shot candidates (head-mapped
  0.8·head+0.2·zero-shot; zero-shot-only 0.75·zero-shot).
- Below 0.50 merged confidence: **no autofill, no proposal** — "🤔 Not
  sure — pick one", top-3 chips + manual picker auto-expanded; tapping
  a guess creates the approve/edit/reject proposal. At/above 0.50 the
  autofilled meal is still only a proposal until approved.
- 11 foods added to the nutrition table so every head class maps
  (dabeli, dhokla, kathi roll, kofta, naan, panipuri, vada pav, egg
  curry, kulfi, rajma chawal, snack-mix); head `sabzi` → FOODS `sabji`.
- Automated: `node tests.js` 58 passed (2 new), `node e2e-tests.js`
  24 scenarios passed (1 new); scorer parity vs prototype scorer
  20/20 random vectors identical; local HTTP index/head 200.
- Manual/device (not faked): iPhone photo identification accuracy on
  home food, Not-sure flow, layout above bottom tab bar.

## Addendum — 24 Dec 2026: model accuracy vs confidence log

- `model-log.js` logs every meal identification on-device only
  (per-user localStorage; file name/predictions/final dish, no photo
  bytes). Panel under the confidence result in Meals: scored n,
  top-1/top-3 accuracy, mean confidence, calibration gap, accuracy
  by confidence bucket (below 50%, 50–60 … 90–100%) with count +
  mean confidence + gap, per-dish accuracy, top confusions, recent
  entries, JSON/CSV export, confirm-to-clear.
- Ground truth = dish patient approves/corrects (incl. reject-then-
  manually-correct finalizing the same entry as corrected). Pending/
  rejected/failed counted, never scored; empty log shows honest
  empty state, accuracy null not 0. No seed entries.
- Automated: `node tests.js` 60 passed (2 new), `node e2e-tests.js`
  25 scenarios passed (1 new). Version v2026.12.24-4.
- Manual/device (not faked): iPhone panel layout above tab bar,
  export download, generating entries with the sample-photo pack.

## Addendum — 24 Dec 2026: latest-identification parameters before approval

- Panel now always shows the latest identification's parameters
  immediately (predicted dish, confidence %, confidence bucket,
  top-3 with confidences, Indian-head vs CLIP zero-shot scores +
  source, unsure flag, status), whether it later succeeds or fails.
- Hypothetical preview: effect on top-1 accuracy, mean confidence,
  calibration gap and bucket accuracy if approved as correct vs
  corrected (top-1 wrong); base excludes the entry itself, pending/
  rejected remain unscored in real aggregates.
- Recent entries show the same parameters for pending/rejected.
- Automated: `node tests.js` 61 passed (1 new), `node e2e-tests.js`
  25 scenarios passed. Version v2026.12.24-5.
- Manual/device (not faked): iPhone layout of latest-parameters card.

## Addendum — 25 Dec 2026: meal head v3 (66 classes) integrated

- Head v3 (66 classes: v2's 28 + thukpa/momo/noodles/rice/egg/curries/
  chaat/sandwich/pasta/soup/thali/pizza + burger/popcorn/fries/cake/
  ice-cream/chocolate/biscuit/bread/maggi; roll merged into kathiroll,
  mishti-doi into sweets). Held-out web-photo top-1 80.6%, top-3 92.8%.
- Autofill threshold raised 0.50 -> 0.60; accuracy buckets now
  below-60 / 60-70 / 70-80 / 80-90 / 90-100. Suro's thukpa photo:
  sabzi 44.1%, soup 26.6%, thukpa 14.4% — unsure, no wrong autofill.
- 61 unit tests + 25 e2e scenarios passed. Version v2026.12.25-1.
  iPhone layout not device-tested by Buddy.
