# Digi Medic 🩺

**Your medical records, visualised.** A patient-owned medical data app: upload test
reports and prescriptions, see trendlines of major health parameters, track meals
against glucose, and share access with your doctor only under explicit, revocable
consent — with a full audit trail.

> 🧪 **Test build — multi-user, browser-only.** Any Google account can sign in;
> each user's data is stored separately in this browser (localStorage keyed by
> email). The repo is public and localStorage is not secure storage, so do
> **not** enter real medical data yet — that waits for the Phase 2 backend
> (Supabase free tier) and a private repo. Google sign-in is live with the
> project's free OAuth Client ID wired into `config.js` — see
> [SETUP-GOOGLE-SIGNIN.md](SETUP-GOOGLE-SIGNIN.md). See [PRODUCT-PLAN.md](PRODUCT-PLAN.md) for the full plan,
> security model, and roadmap.

## Try it

**Live (GitHub Pages):** https://sbanerjee27.github.io/Digi_Medic/
*(Pages must be enabled once in repo Settings → Pages → Deploy from branch → `main` / root.)*

**Locally:** no build step, no dependencies.

```bash
git clone https://github.com/Sbanerjee27/Digi_Medic.git
cd Digi_Medic
python3 -m http.server 8000
# open http://localhost:8000
```

Or just open `index.html` in a browser.

## What to test

1. **Sign-in with Google — multi-user** — real Google Identity Services
   flow; **any verified Google account can sign in** (no invite list).
   First-time users choose **Patient or Doctor** at onboarding; returning
   users go straight to their dashboard. Each account gets its own
   workspace (records/trends/meals/consent/audit in localStorage keyed by
   email), so users sharing a device never see each other's data, and
   sign-out clears only the session. The seed demo data belongs to the
   labelled **test entry** only — real accounts start empty plus their
   onboarding upload. One Google-side step remains for friends to sign in:
   the OAuth consent screen must be **Published** (it started in Testing
   mode, where only listed test users pass Google's own gate) — see
   [SETUP-GOOGLE-SIGNIN.md](SETUP-GOOGLE-SIGNIN.md).
2. **Mobile navigation** — on phones the sections (Home, Records, Reports,
   **Meals**, Access) live in a fixed bottom tab bar, always visible; the
   🤖 agent button floats above it.
3. **Patient dashboard** — trendline cards that behave honestly by data-point count:
   0 points = empty state, 1 = value against reference band, 2 = dots + dashed
   connector + delta ("not yet a trend"), 3+ = full trendline. Next test date and a
   mock grounded agent summary included.
3. **Reports & upload** — the agent **reads the file before accepting it**.
   Text-based PDFs are parsed in your browser (pdf.js); only values actually
   found in the document (HbA1c, fasting/postprandial/random glucose, BP,
   lipids, creatinine, TSH, weight) appear for **verification**, each with the
   line it came from and the report date, and only enter trends after you
   confirm. A file with no medical details is rejected — *"The file uploaded
   doesn't have medical details"* — and nothing is recorded; values are never
   invented. The parser scores every number near a label and rejects
   reference-range bounds, thresholds, estimated-average-glucose (mg/dL)
   next to HbA1c %, previous-result values and dates, converting IFCC
   mmol/mol to NGSP % when needed; the verify screen highlights each value
   with its source line, warns when it sits outside the reference range
   printed in the report, requires an explicit "I checked these values"
   tick, and offers **Copy extraction debug** (the exact lines read, copied
   by the user — never uploaded) for reporting a wrong pick. An optional
   **extraction-model second reader** (DistilBERT-SQuAD, ~66 MB one-time
   download, then cached/offline, free open weights running in-browser)
   can re-read the result rows on demand: agreement is noted, disagreement
   flagged on the verify screen, and its proposals are deterministically
   validated (verbatim in the document, plausible, not a range bound)
   before they can appear — the parser's structured-row values and the
   user's explicit check remain in charge. Photos and
   scanned/image-only PDFs can't be read yet (no OCR in
   this static build): the app says so and offers **manual entry** instead.
   OCR arrives with the Phase 2 backend. The same reading/rejection applies
   to the onboarding upload.
4. **New-user onboarding** — sign in with an account that has no Digi Medic
   profile yet and you land on a one-time setup page before the dashboard:
   **choose Patient or Doctor, first name, last name, date of birth (age
   shown), and — for patients — a prescription OR test-results upload**
   (PDF/image; the file is read on upload, non-medical files are rejected,
   extracted values verified before entering trends; doctors may skip the
   upload). Returning users go straight to their dashboard. No second
   account handy? Use **“Test as new user (onboarding)”** — it simulates a
   fresh account every time. Profile details can be edited later under
   **Access & audit → My profile**. Onboarding is **one-time per account on
   that browser**: the completed profile is saved redundantly (per-email key
   + registry, verified by read-back — a failed save is reported, never
   silently accepted), half-filled forms resume from a saved draft, and a
   profile lost from the registry is recovered from the user's own workspace
   audit trail. Access → My profile also offers a **profile backup
   download/restore** for when a browser clears site data or the user
   switches browsers (the one case a browser-only build cannot prevent;
   cross-device profiles arrive with the Phase 2 backend). Test phase: profiles and per-user
   workspaces live in browser `localStorage` keyed by email; Phase 2 moves
   them to Supabase (free tier) `profiles`/workspace tables with RLS +
   encrypted object storage, which is also what makes the same account work
   across devices.
5. **Meals + 📷 meal-photo agent (free for lifetime)** — add a photograph
   of the meal and tap **Identify food & autofill**: an open CLIP vision
   model (`Xenova/clip-vit-base-patch32`, MIT-licensed weights) runs
   **entirely in your browser** (Transformers.js + ONNX Runtime Web/WASM),
   identifies the food from the photo itself. A **trained Indian-food
   head** (`indian-food-head-v3.json`, ~47 KB, 66 classes — thukpa, momo,
   roti, idli, sabzi, dal, pizza, burger, popcorn, maggi, sweets…)
   scores the same CLIP embedding (held-out web-photo top-1 80.6%,
   top-3 92.8% (more, harder classes than v2's 28); home/thali photos will score lower), merged with CLIP
   zero-shot candidates for foods the head lacks (rice, egg, fruit…).
   **Below 60% merged confidence it does not autofill** — it shows
   “🤔 Not sure — pick one” with the top-3 guesses plus the manual
   picker, and nothing is logged until you approve the proposal.
   At/above 60% it autofills approximate
   carbs/protein/calories/fat/fibre plus a **recommendation** when the
   meal is not ideal (high carb load, low protein/fibre, refined/sugary
   items) — practical portion/pairing/walk/swap advice, never insulin or
   dose advice. **Free for lifetime by design:** no paid API, no API key,
   no card, no trial, no expiring free tier — and your photo never leaves
   the device for identification. First Assess downloads the vision model
   (~89 MB, one time, then browser-cached; candidate-label text embeddings
   are precomputed and shipped in `food-vision.js`, so no text model is
   downloaded). Every autofilled value/portion is editable before saving;
   saved meals show the thumbnail, identified food + confidence, macros,
   recommendation, and peak flag vs the 200 mg/dL target. If the model
   can't load (offline/old browser), the app says so and falls back to
   manual item chips — it never fakes an identification. Manual correction
   sits behind a collapsed **✏️ Correct manually** toggle (so Meals stays
   photo → Identify → result → Add meal); expanding it shows selected items
   pinned on top with portion steppers, a search filter, and all foods as
   compact chips grouped by category (Staples, Protein, Breakfast, Meals &
   mains, Vegetables/fruit/dairy, Snacks & sweets). It auto-expands only
   when identification fails or is low-confidence.
   **📊 Model accuracy vs confidence** (panel under the identification
   result, `model-log.js`): every identification is logged **on this
   device only** (file name, predicted dish, confidence, top-3,
   Indian-head vs CLIP zero-shot scores, unsure/rejected/failed flags —
   no photo bytes, nothing uploaded). Accuracy is measured only against
   the dish you finally approve/correct: overall top-1/top-3 accuracy,
   mean confidence, calibration gap (accuracy − confidence), accuracy
   by confidence bucket (below 60%, 60–70 … 90–100%), per-dish
   accuracy, top confusions and recent entries, with JSON/CSV export
   and a confirm-to-clear button. Pending/rejected entries are counted
   but never scored; a fresh log is honestly empty. The **latest
   identification's parameters** (predicted dish, confidence, bucket,
   top-3, head/CLIP scores, source, unsure flag) show immediately,
   before approval, with a preview of how approving-as-correct vs
   correcting it would move top-1 accuracy, calibration gap and its
   bucket accuracy — preview only, pending stays unscored. Recent
   entries show the same parameters for pending/rejected too.
6. **Delete / edit your records (patient-owned)** — every trend card lists
   its readings with **✏️ Edit** (value + date) and **🗑️ Delete**; uploaded
   test reports/prescriptions (Reports tab), prescription records and
   history entries (Records tab) each have a delete button. Deleting asks
   for confirmation naming exactly what will be removed; deleting a
   document offers a checkbox (default on) to also remove the readings
   extracted from that file. Deleted readings disappear from trends, the
   dashboard summary and chatbot answers immediately, and every delete/edit
   is written to your audit log (Access & audit). The doctor view is
   read-only — only the patient can delete or edit their records. Seed/test
   data can be deleted too; **Reset seed data** restores it. Photos are
   downscaled (max 800px JPEG, size-guarded) into browser storage for the
   test build.
6. **🤖 Agent chatbot (bottom-right, every view)** — tap the floating button
   and ask about the app's data: “Latest HbA1c?”, “Any peaks above 200?”,
   “When is my next test?”, “Give me a summary.” Answers are grounded in
   current state (including meals/uploads you add) and show a visible
   **Sources** list citing the exact records used (type, date, value and
   source line/document where available). With no matching record it says
   “No record found” and invents nothing (try “LDL?”). As Doctor with consent revoked, the agent
   refuses patient-data answers. It never diagnoses or advises doses.
7. **Approval before write** — anything an agent proposes (extracted
   readings, a meal-photo entry) is shown as a ⏳ proposal outside your
   records. Edit it, approve/reject each reading, then approve to write;
   rejecting writes nothing. Audit log records approvals/rejections.
8. **Access & audit + doctor multi-patient list** — new patients start with
   doctor access **off**; grant it under Access & audit and a doctor account
   can open your record, revoke and it blocks immediately. The doctor's
   patient list shows everyone who registered as a patient **on this
   device** plus the seed demo patient, each with attention-needed/stable
   categorisation (reasons shown) or a 🔒 no-consent lock. Honest limit:
   patients who registered on other devices appear only once the Phase 2
   backend (Supabase free tier) connects everyone — the per-user keying and
   consent model here are already shaped for it. Every action lands in the
   patient-visible audit log.

## Architecture

Dependency-light static app (HTML/CSS/vanilla JS) chosen deliberately for this phase:
zero-setup testing, GitHub Pages hosting, works on iPhone Safari today, and a clean
data-layer boundary (`data.js`) where production services slot in.

| Concern | Test build | Production (planned) |
|---|---|---|
| Structured values | Browser `localStorage`, one workspace per user email | PostgreSQL (Supabase, Mumbai region) + row-level security |
| Report/prescription files | File name only | Encrypted object storage (S3-compatible), signed URLs — never DB blobs |
| Extraction | `extract.js`: pdf.js text extraction + lab-value parser, rejection of non-medical files, manual-entry fallback | OCR + structured extraction, human verification before trends |
| Profiles/onboarding | `profile.js` localStorage registry keyed by Gmail | Supabase `profiles` table + RLS; files in encrypted object storage |
| Meal photo agent | `food-vision.js` in-browser CLIP identification (open weights, free for lifetime, photo stays on device) + `meal-agent.js` nutrition table | Same in-browser model, optionally larger; no paid vision API |
| Agent | `agent.js` grounded chat responder + `agentSummary()` mock | Grounded agent: tools for exact numbers, RAG over guidelines with citations; no diagnosis/dose changes |
| Auth | Google sign-in (GIS ID token), any verified account, role chosen at onboarding + test entry; client-side token decode, test-phase only | OIDC (Google/Apple) + passkey/email fallback, MFA mandatory for doctor |
| Authorisation | Consent flag in state | RBAC + consent-grant check on every request + Postgres RLS + audit log |
| Mobile | Responsive web | Native iOS (Swift/SwiftUI, HealthKit) after web MVP proves out |

## Security principles (from the plan)

- Patient owns the data; doctors see only explicit, scoped, revocable consent grants.
- Extracted values never enter trendlines until verified against the source document.
- Field-level envelope encryption with per-patient keys; no PHI in logs/notifications.
- India DPDP Act 2023 by design; HIPAA/GDPR only if expanding beyond India.
- Full detail: [PRODUCT-PLAN.md](PRODUCT-PLAN.md) §6.

## Roadmap

1. **Phase 1 (this):** multi-user test webpage — any Google account, per-user workspaces in-browser.
2. **Phase 2:** real backend (Supabase Mumbai), OIDC auth, object storage, OCR
   extraction, multi-patient doctor view with triage sorting.
3. **Phase 3:** native iOS app.
4. **Phase 4:** hardening/compliance if productising.

## Files

- `index.html` — entry page
- `privacy.html` — public privacy policy (linked from sign-in; OAuth consent screen URL)
- `styles.css` — mobile-responsive styling
- `data.js` — data layer + seed data + agent summary/triage (swap points documented)
- `app.js` — patient & doctor UI + agent chat widget
- `agent.js` — grounded chatbot responder (reads current state, consent-aware)
- `profile.js` — new-user onboarding: profile registry, validation, routing
- `meal-agent.js` — meal assessment: nutrition table, macros, recommendation
- `food-vision.js` — in-browser CLIP food identification (free for lifetime, precomputed label embeddings)
- `extract.js` — document reading: pdf.js text extraction, lab-value parser, non-medical-file rejection
- `tests.js` — node unit tests (`node tests.js`)
- `e2e-tests.js` — end-to-end scenario tests (`node e2e-tests.js`)
- `TEST-RESULTS-2026-12-23.md` — stored E2E test results for review
- `auth.js` — Google Identity Services sign-in (any verified account), session
- `config.js` — Google Client ID (wired); no allowlist — multi-user
- `SETUP-GOOGLE-SIGNIN.md` — one-time Google OAuth setup steps
- `PRODUCT-PLAN.md` — full product plan
