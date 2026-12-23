/* Digi Medic — runtime configuration.
 *
 * GOOGLE_CLIENT_ID: OAuth 2.0 Web Client ID for "Digi Medic Web" in Google
 * Cloud project "Digi Medic" (digi-medic) (see SETUP-GOOGLE-SIGNIN.md).
 * A Client ID is PUBLIC — it is safe to commit. NEVER put a client secret
 * in frontend code; the GIS ID-token flow used here does not need one.
 *
 * Multi-user: ANY verified Google account can sign in — there is no invite
 * list / allowlist. First-time users choose Patient or Doctor during
 * onboarding; the role is stored in their profile. (Google-side, the OAuth
 * consent screen must be Published for non-test-user Gmails to sign in —
 * see SETUP-GOOGLE-SIGNIN.md.)
 */
window.DigiMedicConfig = {
  GOOGLE_CLIENT_ID: "118732061930-8rfurcsm0v82mop2kiek2lt1ttl6vudj.apps.googleusercontent.com"
};
