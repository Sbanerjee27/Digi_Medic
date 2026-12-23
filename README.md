# Digi Medic 🩺

**Your medical records, visualised.** A patient-owned medical data app: upload test
reports and prescriptions, see trendlines of major health parameters, track meals
against glucose, and share access with your doctor only under explicit, revocable
consent — with a full audit trail.

> 🧪 **Test build — seed data only.** This version runs entirely in the browser with
> fictional data. Do **not** enter real medical data yet. Authentication is a mock of
> the planned design. See [PRODUCT-PLAN.md](PRODUCT-PLAN.md) for the full plan,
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

1. **Sign-in screen** — planned OIDC (Google/Apple) + email/passkey, invite-only.
   For testing, enter as **Patient** or **Doctor** (build-phase test account).
2. **Patient dashboard** — trendline cards that behave honestly by data-point count:
   0 points = empty state, 1 = value against reference band, 2 = dots + dashed
   connector + delta ("not yet a trend"), 3+ = full trendline. Next test date and a
   mock grounded agent summary included.
3. **Reports & upload** — upload any PDF/image; mock-extracted values appear for
   **verification** and only enter trends after you confirm. (File names containing
   `lipid` or `bp` extract different parameters.)
4. **Meals** — log a meal with its glucose peak; peaks above 200 mg/dL are flagged.
5. **Access & audit** — revoke doctor access, then sign in as Doctor: the record is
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
| Extraction | `mockExtract()` | OCR + structured extraction, human verification before trends |
| Agent summary | `agentSummary()` mock | Grounded agent: tools for exact numbers, RAG over guidelines with citations; no diagnosis/dose changes |
| Auth | Role switch mock | OIDC (Google/Apple) + passkey/email fallback, invite-only, MFA mandatory for doctor |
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
- `data.js` — data layer + seed data + mock extraction/agent/triage (swap points documented)
- `app.js` — patient & doctor UI
- `PRODUCT-PLAN.md` — full product plan
