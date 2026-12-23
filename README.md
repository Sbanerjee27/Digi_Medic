# Digi Medic 🩺

**Your medical records, visualised.** A patient-owned medical data app: upload test
reports and prescriptions, see trendlines of major health parameters, track meals
against glucose, and share access with your doctor only under explicit, revocable
consent — with a full audit trail.

> 🧪 **Test build — seed data only.** This version runs entirely in the browser with
> fictional data. Do **not** enter real medical data yet. Google sign-in is live with the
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

1. **Sign-in with Google (Gmail)** — real Google Identity Services flow,
   invite-only allowlist in `config.js` (patient Gmail pre-listed; add the
   doctor test Gmail later). The OAuth client "Digi Medic Web" exists in
   Google Cloud project `digi-medic` (consent screen External, **Testing**
   mode, patient Gmail added as test user) and its Client ID is wired into
   `config.js` — details in [SETUP-GOOGLE-SIGNIN.md](SETUP-GOOGLE-SIGNIN.md).
   Clearly-labelled **test entry** as Patient or Doctor remains available
   as a secondary fallback. Non-allowlisted Gmails are rejected.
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
   invented. Photos and scanned/image-only PDFs can't be read yet (no OCR in
   this static build): the app says so and offers **manual entry** instead.
   OCR arrives with the Phase 2 backend. The same reading/rejection applies
   to the onboarding upload.
4. **New-user onboarding** — sign in with a Gmail that has no Digi Medic
   profile yet and you land on a one-time setup page before the dashboard:
   **first name, last name, date of birth (age shown), and a prescription OR
   test-results upload** (PDF/image; the file is read on upload, non-medical
   files are rejected, extracted values verified before entering trends). Returning users go straight to the dashboard. No second Gmail
   handy? Use **“Test as new user (onboarding)”** on the sign-in screen — it
   simulates a fresh Gmail every time. Profile details can be edited later
   under **Access & audit → My profile**. Test phase: profile registry lives
   in browser `localStorage` keyed by email; Phase 2 moves it to a Supabase
   `profiles` table (RLS) + encrypted object storage for files. Registration
   stays invite-only for now (allowlist in `config.js`); opening it later =
   drop the allowlist check in `auth.js` so any verified Gmail signs in and
   onboards, keeping role assignment server-side.
5. **Meals + 📷 meal-photo agent (free for lifetime)** — add a photograph
   of the meal and tap **Identify food & autofill**: an open CLIP vision
   model (`Xenova/clip-vit-base-patch32`, MIT-licensed weights) runs
   **entirely in your browser** (Transformers.js + ONNX Runtime Web/WASM),
   identifies the food from the photo itself (42 candidate foods, Indian
   dishes included — jalebi/imarti, samosa, dosa, biryani…), shows its
   confidence with tappable alternatives, and autofills approximate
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
   when identification fails or is low-confidence. Photos are
   downscaled (max 800px JPEG, size-guarded) into browser storage for the
   test build.
6. **🤖 Agent chatbot (bottom-right, every view)** — tap the floating button
   and ask about the app's data: “Latest HbA1c?”, “Any peaks above 200?”,
   “When is my next test?”, “Give me a summary.” Answers are grounded in
   current state (including meals/uploads you add), cite values + dates, and
   admit missing data (try “LDL?”). As Doctor with consent revoked, the agent
   refuses patient-data answers. It never diagnoses or advises doses.
7. **Access & audit** — revoke doctor access, then sign in as Doctor: the record is
   blocked. Grant it back and the doctor sees the patient list with
   attention-needed/stable categorisation (with reasons), historical summary,
   test results, and prescriptions. Every action lands in the patient-visible audit log.

## Architecture

Dependency-light static app (HTML/CSS/vanilla JS) chosen deliberately for this phase:
zero-setup testing, GitHub Pages hosting, works on iPhone Safari today, and a clean
data-layer boundary (`data.js`) where production services slot in.

| Concern | Test build | Production (planned) |
|---|---|---|
| Structured values | Browser `localStorage` seed | PostgreSQL (Supabase, Mumbai region) + row-level security |
| Report/prescription files | File name only | Encrypted object storage (S3-compatible), signed URLs — never DB blobs |
| Extraction | `extract.js`: pdf.js text extraction + lab-value parser, rejection of non-medical files, manual-entry fallback | OCR + structured extraction, human verification before trends |
| Profiles/onboarding | `profile.js` localStorage registry keyed by Gmail | Supabase `profiles` table + RLS; files in encrypted object storage |
| Meal photo agent | `food-vision.js` in-browser CLIP identification (open weights, free for lifetime, photo stays on device) + `meal-agent.js` nutrition table | Same in-browser model, optionally larger; no paid vision API |
| Agent | `agent.js` grounded chat responder + `agentSummary()` mock | Grounded agent: tools for exact numbers, RAG over guidelines with citations; no diagnosis/dose changes |
| Auth | Google sign-in (GIS ID token, allowlist in `config.js`) + test entry; client-side token decode, test-phase only | OIDC (Google/Apple) + passkey/email fallback, invite-only, MFA mandatory for doctor |
| Authorisation | Consent flag in state | RBAC + consent-grant check on every request + Postgres RLS + audit log |
| Mobile | Responsive web | Native iOS (Swift/SwiftUI, HealthKit) after web MVP proves out |

## Security principles (from the plan)

- Patient owns the data; doctors see only explicit, scoped, revocable consent grants.
- Extracted values never enter trendlines until verified against the source document.
- Field-level envelope encryption with per-patient keys; no PHI in logs/notifications.
- India DPDP Act 2023 by design; HIPAA/GDPR only if expanding beyond India.
- Full detail: [PRODUCT-PLAN.md](PRODUCT-PLAN.md) §6.

## Roadmap

1. **Phase 1 (this):** two-user test webpage — patient + doctor test account.
2. **Phase 2:** real backend (Supabase Mumbai), OIDC auth, object storage, OCR
   extraction, multi-patient doctor view with triage sorting.
3. **Phase 3:** native iOS app.
4. **Phase 4:** hardening/compliance if productising.

## Files

- `index.html` — entry page
- `styles.css` — mobile-responsive styling
- `data.js` — data layer + seed data + agent summary/triage (swap points documented)
- `app.js` — patient & doctor UI + agent chat widget
- `agent.js` — grounded chatbot responder (reads current state, consent-aware)
- `profile.js` — new-user onboarding: profile registry, validation, routing
- `meal-agent.js` — meal assessment: nutrition table, macros, recommendation
- `food-vision.js` — in-browser CLIP food identification (free for lifetime, precomputed label embeddings)
- `extract.js` — document reading: pdf.js text extraction, lab-value parser, non-medical-file rejection
- `tests.js` — node tests (`node tests.js`)
- `auth.js` — Google Identity Services sign-in, session, allowlist role mapping
- `config.js` — Google Client ID (wired) + invite allowlist
- `SETUP-GOOGLE-SIGNIN.md` — one-time Google OAuth setup steps
- `PRODUCT-PLAN.md` — full product plan
