# Medical Data Application — Product Plan

**Status:** Planning only. No code, no GitHub repo created yet.
**Date:** 23 December 2026
**Owner:** Surajit Banerjee (suro) + Buddy
**Working name:** TBD (see Open Questions)
**Decisions update (suro, 2026-12-23):** MVP is **two users from the start — one patient (suro) and one doctor** — with the consent grant between them built in Phase 1. Trendline behaviour for 0/1/2/3+ data points is specified in §2.1.1. Storage architecture (PDFs in object storage, structured values in PostgreSQL) is clarified in §3.3. **Clarification (suro, 2026-12-23):** the doctor is his diabetologist in real life, but **during the build phase Buddy plays the doctor persona and owns/operates the doctor test account**, so Buddy has access to both patient and doctor accounts for building/testing. No real doctor is onboarded yet; real diabetologist onboarding is a later decision. **Auth decision (suro, 2026-12-23):** OAuth/SSO login via **OIDC** (Sign in with Google/Apple + email/passkey fallback), invite-only for the two MVP accounts — see §6.3.

> **One-line vision:** A secure personal health record that turns scattered lab reports, prescriptions, glucose data and meals into clear trendlines for the patient — and a triage-ready summary for their doctor — without ever treating sensitive medical data casually.

---

## 1. Vision, personas, and core journeys

### 1.1 Why this, why now

The problem is personal and concrete:

- Test reports live as PDFs/photos across email, WhatsApp, lab portals and paper.
- Prescriptions are separate from the reports they respond to.
- Glucose data lives in FreeStyle LibreLink; meals live in memory. The connection between "100 g rice + nimki" and a 232 mg/dL peak has to be reconstructed by hand.
- At a doctor visit, the patient narrates history from memory; the doctor skims PDFs under time pressure.
- Nobody shows the patient a simple trendline: *Is my HbA1c actually improving? Are my peaks coming down? When is my next test due?*

Existing apps solve fragments (CGM apps, lab portals, fitness trackers). Few combine **documents + structured parameters + meals + an explainable summary agent + a doctor view** with privacy as a first-class feature. That combination is the product.

### 1.2 Design principles

1. **Patient owns the data.** Doctors see only what the patient explicitly grants, for as long as the grant lasts. Revocation is one tap and takes effect immediately.
2. **No silent data.** Every number on a trendline is traceable to a source: a verified report value, a manual entry, or a device import. AI-extracted values never enter trends until a human confirms them.
3. **Explain, don't diagnose.** The agent summarises and cites references. It never diagnoses, never changes doses, never replaces the clinician.
4. **Security is a feature, not a phase.** Encryption, audit trails and consent exist from the first version that holds real data — the MVP already has two users (one patient, one doctor; suro's decision, 2026-12-23), so consent is exercised for real from day one, not simulated.
5. **Buildable by one developer + Buddy.** Every architectural choice must be maintainable part-time. Boring, proven technology over fashionable complexity.
6. **Useful on day one for two people.** Per suro (2026-12-23): *"I need two users one patient and one doctor."* The MVP must help suro manage his own diabetes **and** give his doctor a consent-based view of exactly one patient. If it doesn't do both, it's the wrong MVP. Multi-patient scale comes later (§9).

### 1.3 Personas

#### Persona A — Patient (primary, MVP)

- Uploads test reports (PDF/photo) and prescriptions.
- Sees a dashboard: trendlines of major parameters, medical record history (list), test reports (list), next scheduled test date.
- Logs meals (quick entry, optionally photo) and sees meals against glucose.
- Asks the agent: "Summarise my last 3 months" / "Why are my afternoon peaks high?" and gets a referenced, plain-language answer.
- Grants/revokes doctor access; sees an audit trail of who viewed their record.

#### Persona B — Doctor (Phase 1, minimal — suro's decision, 2026-12-23)

- **Build-phase arrangement (suro, 2026-12-23):** the real-life doctor is suro's diabetologist, but no real doctor is onboarded yet. During building/testing, **Buddy plays the doctor persona and owns/operates the doctor test account**, holding access to both the patient and doctor accounts so the consent grant, triage view, record summary and revoke flow can be exercised end-to-end. The doctor test account uses test/seed data only until suro approves real data (see §6.3). Real diabetologist onboarding — credentials, verification, what they see first — is a later decision, deferred until the MVP proves itself.

- In the MVP the doctor's patient list contains **exactly one patient (suro)**, visible only under an active consent grant. The list UI is built as a list from the start (so it scales), but multi-patient onboarding, search and clinic workflows are deferred to Phase 2.
- Each patient is categorised by triage status: **Attention needed** vs **Stable / everything fine** (rules-based, explainable — see §2.3).
- Opens a patient record and immediately gets a historical summary: conditions, current medication, recent parameter trends, last reports, adherence signals (meal/glucose logging), upcoming tests.
- Views prescriptions and test results the patient has shared; can add a prescription/note back (later phase).

#### Persona C — Caregiver / family (later, not MVP)

- Read-only, patient-granted view (e.g. spouse/parent) with narrower scope than a doctor.
- Deferred deliberately: consent complexity doubles; add only after doctor consent works well.

#### Persona D — Admin / operator (internal)

- Manages accounts, monitors system health, handles support — **without routine access to medical content**. Admin tooling shows metadata and aggregates, not PHI (protected health information). Any exceptional access ("break-glass") is logged, time-boxed and visible to the patient.

### 1.4 Core user journeys

**J1 — Patient adds a lab report (the critical journey)**
1. Patient uploads PDF/photo of a report.
2. System stores the original file encrypted; OCR/extraction runs as a background job.
3. Patient gets a review screen: extracted parameters side-by-side with the source document, low-confidence values highlighted.
4. Patient confirms/corrects → values become structured observations → trendlines update.
5. Original document remains attached to every value it produced (provenance).

**J2 — Patient checks "am I improving?"**
1. Opens dashboard: glucose time-in-range, peak trend, HbA1c, lipids, BP trendlines; next test date card.
2. Taps a parameter → detail view with reference range band, all values, source of each.
3. Asks agent for a summary → referenced explanation + suggested questions for next doctor visit.

**J3 — Patient logs a meal and learns**
1. Quick-log meal (text, favourites, or photo) with time and rough carb estimate.
2. Meal appears on the glucose day-view; post-meal peak is computed when CGM data exists.
3. Over weeks: "Meals with rice + fried snack peak ~45 mg/dL higher than rice + dal" style insights (descriptive, not prescriptive).

**J4 — Doctor reviews the patient**
1. MVP (Phase 1): opens a patient list of one (suro) showing his triage categorisation — **Attention needed** vs **Stable** — with the *reason* shown ("HbA1c up 0.8 in 3 months", "3 peaks >250 this week", "test overdue 40 days").
2. Opens the record → 30-second historical summary at top, then trends, reports, prescriptions.
3. Consultation is informed before the patient sits down.
4. Phase 2 generalises this to a multi-patient list sorted by triage, attention-needed first.

**J5 — Patient grants doctor access (built in Phase 1 for the one doctor)**
1. Patient generates invite / enters doctor's registered ID; chooses scope (all records vs selected categories) and duration. In the MVP this is a single grant to suro's one doctor, created during setup — no self-serve doctor signup flow yet.
2. Doctor accepts; access begins; every view is audit-logged and visible to the patient.
3. Patient revokes anytime; doctor's access ends immediately; doctor retains only what they independently recorded in their own systems (stated clearly in consent text).

---

## 2. Feature breakdown

### 2.1 Patient dashboard (landing page)

| Element | Detail |
|---|---|
| **Parameter trendlines** | Glucose (daily TIR %, average, peak), HbA1c, fasting/post-prandial glucose, lipid profile (total/LDL/HDL/triglycerides), BP, weight/BMI, creatinine/eGFR, urine ACR — configurable "major parameters" per patient condition profile. Reference-range band shaded; out-of-range points marked. |
| **Medical record history (list)** | Chronological timeline: diagnoses/conditions, visits, prescriptions, reports, procedures — filterable by type. |
| **Test reports (list)** | All uploaded reports with date, lab, type, verification status; tap to view original + extracted values. |
| **Next test scheduled** | Upcoming test/appointment card with date, what it is, fasting/prep notes, reminder setting. Overdue state shown distinctly. |
| **Meal tracker** | Today view + history; quick add; meal–glucose overlay when CGM data present. |
| **Agent summary card** | "Your last 30 days" plain-language summary, refreshed on new data; tap to chat/ask follow-ups. |
| **Consent & access** | Who can see my record, grant/revoke, audit trail ("Dr X viewed your record on …"). |

#### 2.1.1 Trendline behaviour by data-point count (suro's decision, 2026-12-23)

Suro's point: *"if i dont have more than two data points then trendlines wont be generated."* Correct — a line through one or two points pretends to be a trend. So each parameter card renders honestly based on how many **verified** data points exist:

| Verified points | What the card shows |
|---|---|
| **0** | Empty state: parameter name, reference-range band, and an upload/manual-entry prompt ("No HbA1c yet — upload a report or add a value"). No chart. |
| **1** | Single value card: the value, its date, and the reference-range band with the point plotted against it (in-range / above / below). **No line.** |
| **2** | Two dots with a **faint dashed connector** and a delta label ("6.8 → 6.4, −0.4 over 3 months"), clearly captioned *"Two readings — not yet a trend."* |
| **3+** | Full trendline: solid line, reference-range shading, out-of-range points marked, delta vs previous and vs first. |

Rules that apply at every count:

- **Reference-range shading is always shown**, so even a single point has context (where it sits vs normal) instead of floating alone.
- **CGM/glucose is dense data** (hundreds of readings a day), so glucose trendlines, TIR and peak charts work immediately from the first Libre import — no waiting.
- **Lab parameters grow point by point** (HbA1c maybe 3–4 points a year; lipids 1–2). The card must look intentional at 1–2 points, not broken — most parameters will live there for the first year. Backfilling old reports at setup is the fastest way to reach 3+ points, so onboarding should prompt for historical reports.
- Only **verified** observations count toward the point total (§4.1); pending/unverified extractions never draw a line.
- The doctor's record summary uses the same honesty: "HbA1c: two readings, improving" — never "trending down" on two points.

### 2.2 Patient features in detail

- **Uploads:** PDF, JPG/PNG (camera scan on mobile later); multi-page; drag-drop on web.
- **Manual entry:** any parameter by hand (for home BP, weight, finger-prick glucose) — same observation model as extracted values, source = "manual".
- **CGM import:** LibreLink data export (CSV via LibreView) imported initially by file upload; automated sync only if/when a legitimate API route exists (see Risks). Never scrape credentials.
- **Reminders:** next test due, prescription refill, sensor expiry (e.g. "sensor ends in 7 days"), post-meal walk nudge (optional, gentle).
- **Export:** patient can export everything (PDF summary for a new doctor + machine-readable JSON/CSV). Data portability is a trust feature and a DPDP/GDPR expectation.
- **Goals:** e.g. "peaks below 200 mg/dL" tracked explicitly with progress, not buried in charts.

### 2.3 Doctor persona in detail

- **Patient list with triage categorisation.** Two buckets to start — **Attention needed** and **Stable** — driven by transparent rules, each flag carrying its reason:
  - Parameter worsening beyond threshold (e.g. HbA1c +0.5 since last test; repeated glucose peaks >250; BP repeatedly >140/90).
  - Overdue scheduled test.
  - New out-of-range critical value in a verified report.
  - Long logging silence for a previously active patient (engagement signal, low severity).
  - Rules are configurable per doctor/condition later; ML-based risk scores are explicitly **not** in early phases (explainability + regulatory risk).
- **Record-open summary:** generated historical summary (agent-drafted, clearly labelled, every claim linked to source data): conditions, current meds, trend direction per major parameter, recent events, adherence, upcoming tests.
- **Prescriptions & results:** view shared prescriptions/reports; download originals (watermarked, logged).
- **Boundaries:** doctor cannot edit patient-entered data; doctor-added notes/prescriptions are attributed and visible to the patient. No patient discovery/search — doctors only ever see patients who granted access.

### 2.4 Deliberately NOT in early scope

- Telemedicine/video, payments, pharmacy ordering, insurance claims.
- Diagnosis, treatment recommendations, dose calculation.
- Social/community features, gamification beyond personal goals.
- Wearable integrations beyond CGM file import (later, one at a time).
- Multi-language UI (architecture i18n-ready; English first).

---

## 3. Data model sketch (FHIR-inspired)

Use **FHIR-inspired** resource shapes without committing to full FHIR server compliance in the MVP. This keeps the door open to ABDM (Ayushman Bharat Digital Mission) / FHIR interoperability in India later, while staying simple now.

### 3.1 Core entities

| Entity | Key fields | Notes |
|---|---|---|
| `User` | id, email/phone, password hash (or IdP subject), MFA status, role(s), status | One person can be both patient and doctor (separate profiles). |
| `PatientProfile` | user_id, DOB, sex, blood group, conditions[], allergies[], height, condition profile (e.g. diabetes type) | Sensitive fields field-level encrypted (see §6). |
| `DoctorProfile` | user_id, registration no. (e.g. NMC/state council), specialty, clinic, verification status | Verification workflow before any patient access. |
| `ConsentGrant` | patient_id, grantee (doctor/caregiver), scope (categories), purpose, starts_at, expires_at, revoked_at, consent text version | The heart of access control. Every data access checks an active grant. |
| `Document` | id, patient_id, type (lab_report/prescription/other), storage key, mime, size, sha256, uploaded_at, source (upload/import), OCR status | Original file in object storage, encrypted; never public. |
| `Observation` | id, patient_id, code (LOINC-style, e.g. HbA1c `4548-4`), value, unit (UCUM), reference range, effective_at, source (document_id/manual/device), verification status, verified_by/at | One row per parameter value. Trendlines read only `verified` observations. |
| `DiagnosticReport` | id, patient_id, document_id, lab name, report date, observation_ids[], status (pending_review/verified) | Groups observations from one report. |
| `Prescription` | id, patient_id, prescriber (doctor profile or free text), document_id?, issued_at, items[] (medicine, dose, frequency, duration), status (active/completed) | Structured items extracted + verified like observations. |
| `Meal` | id, patient_id, eaten_at, description, items[], est. carbs, photo document_id?, tags | Linked to glucose window for peak computation. |
| `GlucoseReading` / `GlucoseDaySummary` | patient_id, timestamp, value mg/dL, source (Libre import/manual); daily rollups: TIR %, average, peak, low minutes | Raw CGM at 1–5 min resolution is high-volume: store raw in a time-series-friendly table/partition, serve rollups to dashboards. |
| `ScheduledTest` | id, patient_id, type, due_date, prep notes, status, reminder prefs, linked report when done | Drives "next test" card + overdue triage. |
| `AgentSummary` | id, patient_id, period, content, citations[], model/version, generated_at, audience (patient/doctor) | Stored for audit/reproducibility; regenerated, never silently edited. |
| `AuditLog` | id, actor_id, patient_id, action (view/export/grant/revoke/login…), resource, timestamp, IP/device, result | Append-only. Patient-visible for record accesses. |
| `Notification` | user_id, type, channel, scheduled/sent, payload ref (no PHI in push/email body) | "You have an update" — details only after login. |

### 3.2 Modelling decisions

- **Codes over free text:** parameters keyed by LOINC codes with a curated catalogue (start ~40 diabetes-relevant parameters), canonical units (UCUM) with conversion on ingest (e.g. mmol/L ↔ mg/dL). Free-text parameter names from OCR are mapped to catalogue entries during verification; unmapped values stay attached to the report but don't enter trendlines.
- **Provenance everywhere:** every observation knows its source document/manual/device and who verified it. Deleting a document flags dependent observations rather than silently orphaning them.
- **Soft delete + retention:** patient deletion requests follow a defined workflow (export offer → grace period → crypto-shredding, §6.7). Clinical/legal retention needs reviewed before multi-user launch.
- **Multi-tenancy:** row-level `patient_id` scoping on every table + database row-level security (RLS) as defence-in-depth, so an application bug cannot casually cross patient boundaries.

### 3.3 Where uploaded data actually lives (suro's question, 2026-12-23)

Suro asked: *"which database r we going to use to upload data? That will be pdf assuming."* Plain answer: **two stores, each doing what it is good at. The PDF itself does not go in the database.**

```
Upload (PDF / photo of report or prescription)
        │
        ├──► 1. OBJECT STORAGE (S3-compatible bucket)
        │      The original file, encrypted, private.
        │      e.g.  patients/<id>/documents/<doc-id>.pdf
        │
        └──► 2. POSTGRESQL (the database)
               A `Document` row: metadata + storage key (the file's address),
               plus — after OCR + human verification — one `Observation`
               row per extracted value:
               { parameter: HbA1c, value: 6.4, unit: %, date: 2026-12-10,
                 reference range: <5.7, source document: <doc-id> }
```

- **Files (PDFs/images) → object storage.** An S3-compatible bucket, private, encrypted at rest, served only via short-lived signed URLs after an authorisation + consent check (§6.2). Never public, never as database blobs.
- **Structured values → PostgreSQL.** Parameter, value, unit, date, reference range and provenance as queryable rows. Trendlines, triage rules and the agent all read these rows — fast, indexed, transactional.
- **The link:** each `Document` row stores the object's storage key + SHA-256 hash; each `Observation` points back to its source document. Clicking a trendline point can open the exact PDF it came from.

**Why not PDFs inside the database?** Blobs bloat the DB, slow backups and queries, and make per-file access control awkward. Object storage is built for files: cheap per GB, scales without effort, versioning/lifecycle built in, and a signed URL can expire in minutes. The database stays lean and fast for the thing it must do well — answering "show HbA1c over time" instantly.

**Concrete options at two-user scale (India region, low cost):**

| Option | Postgres | File storage | Rough cost at MVP scale | Notes |
|---|---|---|---|---|
| **Supabase (Mumbai region)** — recommended start | Managed Postgres included, RLS built in | Supabase Storage (S3-compatible) | Free tier to start; ~$25/mo Pro when real data needs backups/PITR | Fastest path: DB + storage + auth in one; check PHI/data-processing terms before real reports go in; self-hostable later as an exit |
| **Neon + Cloudflare R2** | Serverless Postgres, scale-to-zero | R2 (S3-compatible, no egress fees) | Near-zero at 2 users; a few $/mo as data grows | Cheap and clean; auth is separate (add an OIDC provider) |
| **AWS Mumbai (ap-south-1)** | RDS Postgres | S3 | ~$15–40/mo for small instances + storage | Most control/compliance headroom (KMS, VPC); most ops overhead for one developer |
| **Local dev (free, on suro's laptop)** | Postgres in Docker | Local folder or MinIO (S3-compatible, Docker) | ₹0 | Same code paths as production (S3 API + Postgres); perfect for building before any cloud account or real-data decision |

**Recommendation:** build against **Postgres + S3-compatible storage interfaces** from day one, develop free locally (Docker Postgres + MinIO), and deploy the two-user MVP on **Supabase Mumbai** (or Neon + R2 if auth separation is preferred) once suro approves real data leaving his laptop. Because the code only speaks Postgres + S3 APIs, moving to AWS Mumbai later is a migration, not a rewrite. Whichever host is chosen: India region, encryption at rest, automated backups, and DPDP-appropriate terms verified **before** the first real report is uploaded (§6.8).

---

## 4. Document ingestion: upload → OCR → verification

This pipeline is where trust is won or lost. A wrong HbA1c silently entering a trendline is worse than no automation.

### 4.1 Pipeline

1. **Upload:** client requests a short-lived signed upload URL; file goes directly to private object storage (never through the app server's disk). Server validates type/size, computes SHA-256 (dedupe: same report uploaded twice is detected), scans for malware, strips EXIF from images.
2. **Pre-processing:** PDF text extraction first (many lab PDFs are digital); scanned PDFs/photos go to OCR. Image deskew/contrast enhancement for photos.
3. **Structured extraction:** an extraction step (rules + LLM with a strict schema) proposes: report date, lab, patient name match check, and parameter rows {name, value, unit, reference range, confidence}. Prescriptions similarly propose {medicine, dose, frequency, duration}.
4. **Human verification (mandatory):** patient (or doctor, for doctor-uploaded docs) reviews proposed values beside the source image/PDF region. Low-confidence or out-of-plausible-range values are highlighted. Nothing enters trendlines until confirmed. Corrections are stored (they become quality data for improving extraction).
5. **Commit:** verified values become `Observation`s linked to the document; report status → verified; dashboard/agent summaries refresh.

### 4.2 Quality & safety rules

- **Plausibility checks:** physiological ranges per parameter (e.g. glucose 20–600 mg/dL); unit sanity (a "HbA1c 126" is really glucose — flag, don't guess).
- **Identity check:** name/age on report vs profile mismatch → warn ("This report says a different name — is it yours?") before verification completes. Prevents family members' reports mixing.
- **Confidence thresholds:** high-confidence digital-PDF values still require one-tap confirm-all; low-confidence values require per-value review. No fully silent path, ever.
- **Failure honesty:** if extraction fails, the document is still stored and viewable; manual entry from the document is offered. The product must be useful even when OCR is not.
- **Cost control:** OCR/LLM jobs run in a queue with per-user rate limits; results cached by file hash.

### 4.3 Technology options for extraction

- Start: managed OCR (e.g. cloud vision/document AI) + LLM structured extraction with JSON schema validation, **or** open-source OCR (Tesseract/PaddleOCR) if keeping data in-house matters more than accuracy. Decide at Phase 1 based on privacy posture: sending report images to a third-party AI API is a data-sharing decision that must be explicit in the privacy policy and covered by a DPA; a self-hosted option should remain possible (provider abstraction layer).
- Indian lab report formats are diverse; expect an iterative mapping catalogue. Budget real time for this — it's the product's moat and its biggest slog.

---

## 5. AI agent design

### 5.1 What the agent does

1. **Patient summary:** "Your last 30/90 days" — trend directions, notable events (peaks, lows, new reports), goal progress, upcoming tests — in plain language, with every claim linked to the underlying data point.
2. **Q&A over own record:** "When was my last lipid profile?" "How has my fasting glucose moved since March?" — retrieval over the patient's structured data + documents.
3. **Referenced recommendations:** general, guideline-based suggestions (e.g. post-meal walks, meal ordering, test cadence) **with citations** to recognised sources (ADA Standards of Care, ICMR guidelines, etc.).
4. **Doctor record summary:** the 30-second historical brief on record open (§2.3), labelled AI-generated, claims linked to sources.

### 5.2 Architecture (RAG, applying suro's RAG Visualiser knowledge)

- **Two retrieval corpora, kept separate:**
  - *Patient corpus:* structured observations/meals/prescriptions queried via tools (SQL/API), not fuzzy vector search over numbers. Numbers must be exact — the agent fetches values, then narrates them. Document text (report narratives) can be chunked/embedded for semantic retrieval.
  - *Guideline corpus:* curated, versioned guideline documents, chunked and embedded (same pipeline as the RAG Visualiser: chunk → embed → top-k → context assembly), with source metadata on every chunk for citations.
- **Grounding contract:** the agent may only state patient facts returned by tools in that turn; guideline claims must cite retrieved chunks. If retrieval returns nothing relevant, it says so instead of improvising.
- **Freshness:** summaries regenerate when new verified data lands; the generation timestamp and data-as-of date are always shown. (The "query during update" consistency lesson applies: version the summary, swap atomically, never show a half-updated brief.)
- **Evaluation:** a golden set of questions over synthetic patient data, checked on every prompt/model change: factual accuracy of numbers, citation presence, refusal behaviour on disallowed requests. No eval, no release.

### 5.3 Guardrails (non-negotiable)

- **No diagnosis, no dose changes, no "you should start/stop X".** Recommendations are lifestyle/general-information level, framed as "discuss with your doctor", with citations.
- **Red-flag escalation:** symptoms suggesting emergency (chest pain, severe hypo symptoms, etc.) → clear "seek urgent care" response, no reassurance, no differential diagnosis.
- **Clinician-in-loop:** doctor-facing summaries are drafts for a professional, labelled as such; patient-facing recommendations encourage clinician discussion for anything beyond general wellness.
- **Disclaimer** in-product, plain language, not buried: what the agent is/isn't.
- **Privacy in prompts:** minimum necessary data sent to any LLM provider; no direct identifiers (name/phone/email) in prompts; provider with zero-retention/no-training terms; self-hosted model remains an option behind the same interface. Agent interactions logged for safety review (with PHI handling rules, §6.6).
- **Tone:** warm, plain, non-alarming; numbers with context ("231 is above your <200 goal, and it followed the nimki snack" beats raw alarm).

---

## 6. Security & privacy (core focus)

Medical data is among the most sensitive data a person has. The standard: **assume breach attempts, assume curiosity, assume mistakes — design so each fails safely.**

### 6.1 Threat model (summary)

- External attackers (credential stuffing, phishing, vulnerability exploitation).
- Curious/malicious insiders (including future team members).
- Other users (patient A accessing patient B; doctor exceeding consent scope).
- Third parties (AI/OCR providers, analytics, email/push vendors) receiving more than they should.
- The user's own devices (lost phone, shared family tablet).
- Accidental exposure (PHI in logs, URLs, notifications, error messages, backups).

### 6.2 Encryption

- **In transit:** TLS 1.2+ everywhere, HSTS, no mixed content; certificate automation + monitoring.
- **At rest:** full-disk/volume encryption on DB and object storage (provider-managed keys minimum).
- **Field-level (application-layer) encryption** for the most sensitive fields (diagnoses, prescription details, document contents, identifiers) using envelope encryption: per-patient data keys wrapped by a KMS master key. Benefits: DB dump alone is useless; per-patient crypto-shredding enables true deletion; key rotation without re-encrypting everything.
- **Files:** documents encrypted before/at storage; served only via short-lived signed URLs after an authorisation check; no public buckets, ever; download events audit-logged.
- **Backups:** encrypted, access-controlled, restore-tested; backup access is itself audited.

### 6.3 Authentication & session security

Authentication (proving who you are) and authorisation (what you may see, §6.4) are separate layers; both are checked on every request.

**OAuth / SSO decision (suro asked 2026-12-23: "Can we use oauth as authentication or sso?") — yes, via OIDC.**
- **Terminology:** OAuth 2.0 alone is *authorisation* (delegated access — "this app may read X on your behalf"); it does not by itself prove who you are. **OpenID Connect (OIDC)** is the identity layer built on OAuth 2.0: the ID token it returns is what proves identity, i.e. authentication. **SSO** is the user experience — one identity signing you into multiple apps — and OIDC federation is how that experience is delivered. So the plan is: OIDC for authentication, which gives SSO-style login; OAuth 2.0 scopes govern any delegated access.
- **Providers:** Sign in with Google and Sign in with Apple via the managed auth provider (e.g. Supabase Auth), **plus email + password / passkey as a fallback** — access to medical records must never depend solely on a third-party account.
- **Invite-only still applies:** SSO only succeeds for the two pre-provisioned accounts/emails in the MVP. An unknown Google/Apple account is rejected at the door, never auto-registered.
- **Medical-data considerations:**
  - *Dependency/recovery risk:* losing the Google account must not mean losing medical access — mitigated by linking multiple login methods to one account (Google + Apple + email/passkey) and by MFA.
  - *Privacy:* the identity provider learns that this person uses a health app (metadata, not record contents). Minimise scopes to `openid profile email` only — never request Drive, contacts, calendar, or health scopes.
  - *Apple Hide My Email:* relay addresses are supported; the account is keyed to the provider subject ID, not the email string, so a relay address never breaks login or duplicates an account.
  - *Doctor account:* MFA / step-up authentication is still mandatory even with SSO — a hijacked Google session alone must not open patient records.
- **SSO replaces only the login step.** Session handling (below), consent grants, RBAC, row-level security, and audit logging are unchanged — authorisation is ours, regardless of who vouched for identity.
- **Future:** hospital/clinic SSO (SAML or OIDC federation with a clinic identity provider) is a Phase 2+ enterprise feature, not MVP. Building on OIDC now keeps that door open without a redesign.

**Identity**
- OIDC-based auth via a managed provider (e.g. Supabase Auth, matching the §3.3 recommendation) or a self-hosted equivalent (e.g. Keycloak/Authentik) if provider terms don't fit PHI — standards-based either way, **do not hand-roll password auth**.
- Email + password as the baseline credential; if password hashing is ever self-managed, **Argon2id** with current OWASP parameters, unique salt per password, breached-password screening at signup/reset.
- **Passkeys/WebAuthn preferred** as the modern default where feasible (phishing-resistant, no password to leak).
- **MFA:** TOTP **mandatory for the doctor account**; optional-but-prompted for the patient (strong nudge at setup and periodically). SMS OTP only as a last-resort fallback given SIM-swap risk.
- Email verification required before an account can access any data.

**Account creation (MVP)**
- **Invite-only / manually provisioned — exactly two accounts** (one patient, one doctor), no public signup. This shrinks the attack surface to near zero while the product is unproven.
- Password reset via expiring, single-use links sent to the verified email; reset invalidates all existing sessions.
- Rate limiting and progressive lockout on login attempts; credential-stuffing defences; generic error messages that don't reveal whether an email exists.

**Sessions**
- Short-lived access tokens + **rotating refresh tokens** (reuse of an old refresh token revokes the session family — theft detection).
- Web: tokens in **httpOnly, Secure, SameSite cookies** (never localStorage — XSS can't read them); CSRF protection on state-changing requests.
- iOS (Phase 3): tokens stored in the **Keychain**, Face ID biometric unlock gating app access, auto-lock timeout.
- Device/session list with remote revoke; login alerts on new device.

**Build-phase note (suro, 2026-12-23)**
- During the build phase **Buddy operates the doctor test account** (and can access the patient account for testing), with **test/seed data only until suro approves real data** entering the system.
- Test-account credentials live in the **secure vault**, never in code, the repo, env files committed to git, or chat. When the real diabetologist is onboarded later, they get a fresh account with their own credentials + mandatory MFA — the test account is retired, not handed over.

### 6.4 Authorisation: RBAC + consent

- **Roles:** patient, doctor, caregiver, admin — enforced server-side on every request (never trust client-side hiding).
- **Consent grants** (§3.1) checked on **every** doctor/caregiver data access: active? scope covers this category? not expired/revoked? Deny by default. A doctor account can only ever see patients with an active grant — no patient discovery, no search, no exceptions.
- **Row-level security** in Postgres as defence in depth behind application checks, so even a buggy endpoint can't leak another patient's rows.
- **Break-glass** admin access: exceptional, time-boxed, reason-required, patient-notified, audit-logged. Routine admin work uses metadata only.
- **IDOR-proofing:** unguessable IDs (UUIDv7/ULID), authorisation tests in CI for every endpoint (patient A token vs patient B resource must 404/403).

### 6.5 Audit trails

- Append-only audit log: **logins (success and failure)** and **all data access** — record views (who/whose/when), exports, downloads, grant/revoke, verification actions, admin/break-glass events, agent summary generations.
- Patient-visible access history ("Who viewed my record") — transparency as a feature.
- Tamper-evidence: hash-chained log entries or write-once storage for the audit stream.
- Alerting on anomalies (bulk downloads, off-hours admin access, repeated auth failures).

### 6.6 Data handling hygiene

- **No PHI in logs, analytics, crash reports, URLs, push notifications, or emails.** Notifications say "new update available", never values. Error tracking scrubbed and sampled.
- **Minimum necessary** to every third party; vendor inventory with DPAs; AI/OCR providers on zero-retention terms; analytics either self-hosted or PHI-free by construction.
- **Environments:** production data never copied to dev/staging. Synthetic data generators for development and demos. (Suro's own real data in the personal MVP is the exception that proves the rule — still encrypted, still backed up.)
- **Secrets management:** KMS/secret manager, no secrets in git, rotation schedule, least-privilege cloud IAM, separate accounts/projects per environment.

### 6.7 Privacy rights & lifecycle

- Patient export (PDF + JSON/CSV), correction workflow, account/data deletion with crypto-shredding of per-patient keys + backup expiry timeline stated honestly.
- Consent records versioned; re-consent on material policy changes.
- Data retention schedule defined per data type; nothing kept "just in case" without a reason.

### 6.8 Regulatory landscape

- **India — DPDP Act 2023:** consent-based processing, purpose limitation, data-principal rights (access, correction, erasure), breach notification duties, children's data rules. Health data demands the highest care even where the Act doesn't create a separate "sensitive" tier. Design consent + rights workflows to DPDP from the start.
- **ABDM:** if integrating with India's digital health ecosystem later (ABHA IDs, health record sharing), expect FHIR-based exchange and consent-manager patterns — another reason for the FHIR-inspired model.
- **HIPAA (US) / GDPR (EU):** only if expanding to those users; architecture choices above (encryption, audit, consent, minimisation) are the common denominator, but formal compliance (BAAs, DPO, DPIA) is a business decision, not a code feature. **Do not claim compliance that hasn't been assessed.**
- **Medical-device / SaMD boundary:** summarisation + general wellness recommendations with disclaimers sits differently from diagnosis/treatment software. Keep the agent on the safe side of that line; get legal advice before any diagnostic feature or public launch.
- **Doctor verification:** registration-number verification against council records before doctor accounts can receive grants; re-verification cadence.

### 6.9 Secure development lifecycle

- Dependency scanning + updates, SAST, secret scanning in CI; container/image scanning if applicable.
- OWASP ASVS as the checklist; annual (or pre-launch) external penetration test before multi-user launch; responsible-disclosure policy + security.txt.
- Vulnerability management: patch SLAs by severity; the boring discipline that actually prevents breaches.
- Incident response plan written *before* it's needed: detection, containment, notification (DPDP timelines), patient communication templates.

---

## 7. Scalability architecture

### 7.1 Start: modular monolith

One deployable backend with clean internal modules (identity, records, documents, ingestion, agent, notifications, audit) sharing one Postgres database. Rationale:

- One developer + Buddy can build, test and operate it.
- Transactions stay simple (verification commit = observations + report status + audit, atomically).
- Module boundaries drawn now make later extraction possible without a rewrite.
- Microservices at this stage would buy distributed-systems problems (consistency, tracing, deployment fan-out) with zero user benefit.

**Extract later, in this order, only when load/teams demand it:** (1) ingestion/OCR workers (already queue-based, naturally separate), (2) agent service (different scaling/cost profile), (3) notifications. The API and data model don't change when this happens.

### 7.2 Reference architecture

```
[Web app]   [iOS app]        <- clients, no business logic duplication
     \         /
      [API gateway / reverse proxy: TLS, rate limit, WAF]
                    |
      [Modular monolith API (stateless, horizontally scalable)]
        |            |                 |
   [Postgres]  [Object storage]   [Job queue]
   (+ RLS)     (encrypted docs)   (OCR, extraction,
        |                          agent summaries,
   [Redis cache]                   reminders)
   (sessions, rate limits,
    dashboard rollups)
```

- **Stateless API:** sessions/tokens externalised; scale by adding instances behind a load balancer.
- **Postgres** as system of record: relational integrity for consent/audit; JSONB sparingly (extraction proposals, agent citations); partitioning for glucose readings and audit logs by time; read replicas when dashboard reads grow.
- **Object storage** (S3-compatible) for documents: private, versioned, lifecycle policies; signed URLs for upload/download.
- **Queue + workers** for anything slow: OCR, extraction, summary generation, reminder dispatch, export generation. Idempotent jobs with retries and dead-letter handling. (Same event-driven, idempotent-upsert discipline as production RAG scaling.)
- **Caching:** dashboard rollups (TIR, trends) cached per patient with invalidation on new verified data; never cache across patients; cache keys include patient + data version.
- **CDN** for static web assets only — never for PHI responses.
- **Observability:** structured logs (PHI-free), metrics, tracing, uptime + error alerting; audit log separate from application logs.
- **API design:** REST (or tRPC if full-stack TypeScript) with versioning, consistent error shape, pagination, and OpenAPI spec — the iOS app and web app consume the same API. Idempotency keys on upload/commit endpoints.

### 7.3 Scaling path

| Stage | Users | What changes |
|---|---|---|
| Two-user MVP | 2 (1 patient + 1 doctor) | Single small instance, managed Postgres, object storage (§3.3). Cost target: free/near-free tiers where privacy terms allow. |
| Friends & family beta | 10–100 | Same architecture; add monitoring, backups verified, MFA enforced for doctors; manual doctor verification. |
| Public / clinic pilot | 1k–10k patients, tens of doctors | Horizontal API instances, read replica, worker pool scaling, WAF, pen test, DPDP compliance review, support process. |
| Multi-clinic | 10k+ | Extract ingestion/agent services, partition hot tables, regional deployment/data residency options, formal compliance programme. |

The architecture above reaches stage 3 without redesign. That is the point of choosing it.

### 7.4 Reliability

- Automated encrypted backups + point-in-time recovery; **restore drills** on a schedule (an untested backup is a hope, not a backup).
- Graceful degradation: if OCR/agent providers are down, uploads still store, dashboards still serve verified data, agent shows "summary unavailable, data as of …" — never fabricate, never block core record access. (RAG failure-mode lesson: degrade in layers, fail closed on permissions.)
- Status communication and error budgets once real users depend on it.

---

## 8. Tech stack options & recommendation

### 8.1 Options considered

**Backend**
- *TypeScript (Node/NestJS or Fastify):* one language across web/backend; huge ecosystem; suro's JS experience transfers; strong typing helps data-model discipline.
- *Python (FastAPI):* best AI/OCR library ecosystem; but splits language from frontend.
- *Java/Spring or .NET:* enterprise-grade, heavier to operate solo; overkill now.
- *BaaS (Supabase/Firebase):* fastest MVP; Supabase = Postgres + auth + storage + RLS, very aligned with this design. Risk: platform lock-in and PHI-on-third-party terms must be scrutinised; self-hosting Supabase is possible as an exit.

**Web frontend**
- *React + TypeScript (Next.js or Vite SPA):* charts ecosystem (Recharts/ECharts), PWA potential for phone use before native iOS.
- *Vue/Svelte:* fine, smaller hiring/community pool; no decisive advantage here.

**iOS**
- *Swift + SwiftUI native:* best HealthKit integration, Face ID, notifications, performance; new language for suro to learn (with Buddy's help); iOS-only.
- *React Native / Flutter:* code sharing with web (RN) or single codebase; HealthKit/CGM-adjacent integrations still need native modules; another abstraction layer to debug.
- *PWA first:* installable web app covers phone use in Phase 1–2; native when HealthKit/push/background sync justify it.

### 8.2 Recommendation

- **Web first:** React + TypeScript frontend; TypeScript modular-monolith backend (NestJS/Fastify) — one language, shared types/validation schemas between client and server.
- **Data:** Postgres (managed, e.g. Neon/Supabase/RDS-class) + S3-compatible object storage + Redis; queue via Postgres-backed jobs initially (e.g. pg-boss) or Redis/BullMQ — avoid running Kafka for this scale.
- **Auth:** proven OIDC provider/library with MFA + passkeys; do not hand-roll.
- **AI/OCR behind provider interfaces:** swap managed ↔ self-hosted without touching product code.
- **iOS later:** Swift/SwiftUI native (HealthKit is the long-term prize: glucose, BP, weight sync), consuming the same API. Decide finally at Phase 3 with real usage data.
- **Hosting:** single cloud region in India (data residency + latency) on a mainstream provider; infrastructure as code from the start; environments: dev (synthetic data), staging, prod.

### 8.3 GitHub repo structure (monorepo proposal)

```
medical-data-app/            (repo name TBD; suro creates it — see note)
├── README.md                vision, setup, security posture summary
├── PRODUCT-PLAN.md          this plan, evolved in-repo
├── docs/
│   ├── architecture/        ADRs (architecture decision records)
│   ├── security/            threat model, DPDP notes, incident plan
│   └── api/                 OpenAPI spec
├── apps/
│   ├── web/                 React + TS patient/doctor web app
│   └── ios/                 SwiftUI app (Phase 3)
├── services/
│   ├── api/                 modular monolith backend
│   └── workers/             OCR/extraction/agent/reminder jobs
├── packages/
│   ├── shared-types/        schemas shared web/api/ios (generated where needed)
│   ├── parameter-catalogue/ LOINC codes, units, ranges, plausibility rules
│   └── guideline-corpus/    versioned RAG guideline sources + chunking config
├── infra/                   IaC, CI/CD workflows, env templates (no secrets)
└── tests/                   e2e + authorisation/security test suites
```

**Repo hygiene:** private repo while it holds personal-health context and pre-launch code; secret scanning + branch protection on; synthetic seed data only; `.env.example` with placeholders; security policy (SECURITY.md) from day one. Public open-sourcing is a later, deliberate decision (the RAG Visualiser is public; this is different — it will eventually hold other people's health data, so transparency about code must be weighed against attack surface).

> **Note:** Per the known GitHub App limitation, suro creates the empty repo himself when ready; Buddy then pushes. No repo exists yet and none should be created until suro says go.

---

## 9. Phased roadmap

### Phase 0 — Plan & foundations (now)
- This plan; name decision; repo creation by suro; stack confirmation.
- Parameter catalogue v1 (diabetes-focused ~40 parameters, LOINC, units, ranges).
- Threat model + privacy principles written down before code.
- **Exit criteria:** suro approves plan + name + stack; repo exists.

### Phase 1 — Two-user MVP webpage (one patient + one doctor — suro's decision, 2026-12-23)
Scope:
- Auth for exactly two accounts, invite-only/manual provisioning, no public signup (suro as patient; **doctor test account operated by Buddy during the build phase** per suro, 2026-12-23 — the real diabetologist is not onboarded yet; MFA mandatory for the doctor account, optional-but-prompted for the patient — see §6.3), patient dashboard: trendlines with the 0/1/2/3+ point behaviour of §2.1.1 (glucose TIR/peak/avg, HbA1c, lipids, BP, weight), record history list, reports list, next-test card.
- **Doctor persona, minimal:** doctor login; patient list of one (suro), shown only under an active consent grant; attention-needed vs stable categorisation with reasons; record-open historical summary; view shared prescriptions and test results. The consent grant (scope/duration/revoke) and patient-visible audit trail are built now, for real, between these two users — not deferred.
- Upload reports/prescriptions → OCR/extraction → verification UI → observations → trends.
- Manual entry; LibreLink CSV import; meal tracker with glucose overlay; goal tracking (peaks <200).
- Agent v1: 30/90-day summary + Q&A over own data, referenced recommendations, guardrails + eval set.
- Encryption at rest + field-level for sensitive fields, audit log, export, backups. Security basics are **in** the MVP, not after it.
- **Deliberately not:** multi-patient scale, doctor self-signup/onboarding flows, patient discovery, caregiver persona, iOS app, payments, CGM auto-sync. (Accounts for the two MVP users are provisioned manually/invite-only.)
- **Exit criteria:** suro uses it weekly for his real management; the doctor persona (Buddy-operated test account during build) has opened the record under consent and the audit trail shows it; revoke tested end-to-end; one full report→trend cycle works; restore-from-backup proven. Real diabetologist onboarding is **not** a Phase 1 exit criterion — it's a later decision once the MVP proves itself.

### Phase 2 — Multi-patient scale-up (doctor persona already live from Phase 1)
Scope:
- Open multi-user accounts; doctor registration + verification workflow; consent grants generalise from one grant to many (scope/duration/revoke already built and proven in Phase 1).
- Doctor patient list grows beyond one: triage sorting (attention vs stable, with reasons), filtering/search; record-open summary and prescriptions/results viewing already exist from Phase 1 and get hardened for volume.
- Notifications (PHI-free), reminders engine.
- Hardening: pen test, DPDP review, incident plan, rate limiting/WAF, authorisation test suite in CI.
- Beta with a handful of real patients + 1–2 friendly doctors.
- **Deliberately not:** caregiver persona, telemedicine, ML risk scores, public self-signup marketing.
- **Exit criteria:** a doctor runs a clinic session from the triage list; consent/revoke/audit proven under test; no critical pen-test findings open.

### Phase 3 — iOS app
Scope:
- SwiftUI app: dashboard, upload via camera scan, meal quick-log, Face ID lock, push reminders.
- HealthKit integration (read glucose/BP/weight where available; write nothing without explicit consent).
- Offline-tolerant meal/manual entry with sync.
- App Store privacy labels + review preparation (health apps get extra scrutiny — budget time).
- **Exit criteria:** suro's daily logging happens on iOS; web remains full-featured for doctor/desktop.

### Phase 4 — Hardening, compliance, growth (only if productising)
- Formal DPDP compliance programme; ABDM/FHIR interoperability exploration; caregiver persona.
- Clinic onboarding tooling, support processes, SLAs, status page.
- Monetisation implementation (see Open Questions); legal review of SaMD boundary before any diagnostic-adjacent feature.
- HIPAA/GDPR only with actual US/EU users and counsel.

**Sequencing principle:** each phase is useful alone. If we stop after Phase 1, suro still has a tool he uses, with a proven doctor view ready for his diabetologist. That de-risks the whole project.

---

## 10. Risks & open questions for suro

### 10.1 Top open questions (need suro's call)

1. **Name?** Working title needed for repo/domain. (Ideas to react to: SehatSaathi, AarogyaLog, TrendHealth, MyMedTrend — or something personal.) Also: private repo to start — agreed?
2. ~~**Single-user first, truly?**~~ **Decided 2026-12-23:** two users from the start — one patient, one doctor (§9 Phase 1). **Doctor identity resolved for the build phase (suro, 2026-12-23):** the doctor is his diabetologist in real life, but during building/testing Buddy plays the doctor persona and operates the doctor test account; no real doctor is onboarded yet.
3. **Hosting & budget:** §3.3 recommends local Docker (free) → Supabase Mumbai / Neon+R2 at two-user scale. Confirm: start local-only until remote access is needed (the build-phase doctor account is Buddy-operated, so no external doctor access is required yet)? Who pays when beta users arrive?
4. **Real doctor onboarding (deferred):** decided 2026-12-23 that Buddy operates the doctor test account during the build phase, so this is no longer a Phase 1 blocker. Later decision: when/how to onboard suro's diabetologist for real — what do they need to see first to find it useful (summary? glucose peaks? reports)? Multi-doctor/clinic onboarding stays Phase 2+.
5. **CGM data route:** LibreView CSV export manually for MVP (recommended), or investigate LibreLinkUp/partner APIs early? (Unofficial APIs risk account/terms issues — avoid credential-based scraping.)
6. **AI/OCR providers:** managed APIs (faster, data leaves our boundary under DPA + zero-retention) vs self-hosted (private, more ops, weaker accuracy)? Hybrid: managed OCR, careful prompt minimisation for LLM?
7. **Monetisation (if product):** patient subscription, clinic/doctor SaaS, or free personal tool forever? This shapes Phase 4 and compliance investment.
8. **Data scope:** diabetes-first parameter catalogue (recommended) or general health from the start? Family members' records in Phase 1 (mom/dad/Shreya) or strictly suro?
9. **iOS commitment:** native Swift (learn + HealthKit) vs React Native (reuse) vs PWA-longer? Decide at Phase 3, but appetite check now.
10. **Regulatory ambition:** personal/family tool (light) vs public product (DPDP programme, pen tests, legal) — where's the line suro wants to cross, and when?

### 10.2 Key risks

| Risk | Impact | Mitigation |
|---|---|---|
| OCR/extraction errors on diverse Indian lab formats | Wrong values, lost trust | Mandatory verification, plausibility checks, provenance, correction feedback loop (§4) |
| Security breach of health data | Severe harm, legal exposure, project-ending | §6 in full; pen test before multi-user; minimisation; field-level encryption |
| Agent hallucination / unsafe advice | Patient harm, liability | Tool-grounded numbers, citations, guardrails, evals, no diagnosis/doses (§5.3) |
| Scope creep (telemedicine, pharmacy, social…) | Never ships | Phase gates; "deliberately not" lists; MVP usefulness test |
| Solo-maintainer burnout / time | Abandoned with real data inside | Boring stack, managed services, export/delete always available, each phase useful alone |
| CGM integration blocked (no official API) | Manual import friction | CSV import first-class; HealthKit route on iOS; never credential-scrape |
| Doctor adoption (workflow change) | Doctor persona unused | Beta with a real doctor early in Phase 2; triage list must save time in week one |
| Regulatory shift (DPDP rules, SaMD) | Rework, launch delay | Consent/audit/minimisation by design; legal review before public launch |
| Cost of AI/OCR at scale | Margin/budget blowout | Queues, caching by hash, per-user limits, provider abstraction |

---

## 11. Success metrics

**Phase 1 (two-user MVP):**
- Suro opens the dashboard ≥3×/week; meals logged ≥5 days/week.
- Report upload → verified trend in <3 minutes of his time.
- Peaks <200 mg/dL on a rising share of days; TIR trend visible and discussed at doctor visits.
- Zero unverified values in trendlines; backup restore proven.
- Doctor persona (Buddy-operated test account in build phase) opens suro's record under consent and the summary is rated useful; audit trail reviewed by suro; revoke tested. (Real diabetologist use is a post-MVP metric.)

**Phase 2 (multi-patient beta):**
- Doctor opens triage list before clinic; record summary rated "useful" in ≥80% of opens (1-tap feedback).
- Consent grant→doctor first view <5 minutes; revoke effective immediately (tested).
- Attention-needed flags: precision reviewed with doctor (flags they agree mattered / total flags) — target >70% before widening.
- Security: no critical/high pen-test findings open at beta expansion; audit completeness 100% on sampled accesses.

**Phase 3+ (product):**
- Retention: patients still logging at 90 days; doctors with weekly active patient lists.
- Data quality: extraction verification correction rate falling quarter over quarter.
- Trust: export/delete requests honoured within stated timelines; zero PHI-in-log/notification incidents.
- Health-adjacent (careful, non-claim): aggregate TIR/peak trends of consenting cohorts — reported descriptively, never as efficacy claims without proper study design.

---

## Appendix A — First two weeks after approval (suggested)

1. Suro picks name + confirms stack/hosting budget; creates private GitHub repo.
2. Buddy scaffolds monorepo, CI, auth skeleton, parameter catalogue v1.
3. Dashboard shell with synthetic data → suro reacts to layout before real data wiring.
4. Upload + storage + manual observation entry (extraction next).
5. Libre CSV import + glucose trendline + meal overlay — the first "wow, that's my data" moment.

## Appendix B — Glossary

- **PHI:** protected health information. **TIR:** time in range (glucose). **OCR:** optical character recognition. **RAG:** retrieval-augmented generation. **FHIR:** HL7 Fast Healthcare Interoperability Resources. **LOINC/UCUM:** standard codes for lab parameters/units. **DPDP:** India's Digital Personal Data Protection Act 2023. **ABDM/ABHA:** Ayushman Bharat Digital Mission / health account. **SaMD:** software as a medical device. **RLS:** row-level security. **KMS:** key management service. **DPA:** data processing agreement.

---

*Plan only — no code written, no repository created. Next step: suro reviews, answers the open questions in §10.1 (name first), and green-lights Phase 0.*
