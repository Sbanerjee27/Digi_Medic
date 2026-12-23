# “Sign in with Google” — status: LIVE ✅

Google sign-in is activated. The OAuth client was created in the owner's
Google Cloud account on 23 Dec 2026:

- **Project:** Digi Medic (`digi-medic`)
- **OAuth consent screen:** External, publishing status **Testing** —
  only listed test users can sign in. Test user added:
  `banerjeesurajit222@gmail.com` (patient).
- **OAuth client:** “Digi Medic Web” (Web application), authorised
  JavaScript origins `https://sbanerjee27.github.io` and
  `http://localhost:8000`.
- **Client ID** is wired into `config.js` (`GOOGLE_CLIENT_ID`).

## Adding the doctor Gmail later

Two places, both required while in Testing mode:

1. **Google Cloud Console** → project `digi-medic` → APIs & Services →
   OAuth consent screen → Test users → **Add users** → doctor's Gmail.
2. **`config.js`** → add the same Gmail to `ALLOWLIST.doctor`, then
   commit/push.

## How it was set up (reference)

> A Client ID is **public** — safe to commit to this repo. There is **no
> client secret** in this flow; never add one to frontend code.

## Steps

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and
   sign in with your Gmail.
2. Create a project (or pick an existing one): top bar → project picker →
   **New Project** → name it `Digi Medic` → **Create**.
3. Open **APIs & Services → OAuth consent screen**:
   - User type: **External** → **Create**
   - App name: `Digi Medic`, support email: your Gmail, developer contact:
     your Gmail → **Save and continue** through Scopes (add nothing) and
     Test users (add your Gmail, and the doctor test Gmail if you have one).
   - While the app is in “Testing” status, only listed test users can sign
     in — perfect for this invite-only phase.
4. Open **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**
   - Name: `Digi Medic Web`
   - **Authorised JavaScript origins** — add both:
     - `https://sbanerjee27.github.io`
     - `http://localhost:8000`
   - Authorised redirect URIs: leave empty (the ID-token button flow
     doesn't use them).
   - **Create**, then copy the **Client ID**
     (looks like `1234567890-abcdef.apps.googleusercontent.com`).
5. Paste it into `config.js`:
   ```js
   GOOGLE_CLIENT_ID: "1234567890-abcdef.apps.googleusercontent.com",
   ```
   Also add the doctor test account's Gmail under `ALLOWLIST.doctor`
   (your Gmail is already allowlisted as patient).
6. Commit/push (or ask Buddy to push). GitHub Pages redeploys in a minute.
7. Open https://sbanerjee27.github.io/Digi_Medic/ — the real
   **Sign in with Google** button now appears. Sign in with your Gmail;
   you should land in the Patient view with your name/photo in the header.
   Any other Gmail is rejected with an “not on the invite list” message —
   try it to verify the allowlist works.

## Honest security note

In this test build the browser decodes Google's ID token client-side to
read name/email and check the allowlist; it does not verify the token
signature. That is fine for seed data. Before any real medical data,
Phase 2 moves authentication server-side (Supabase Auth / OIDC) with
signature verification, MFA for the doctor account, and consent checks on
every request — see `PRODUCT-PLAN.md` §6.
