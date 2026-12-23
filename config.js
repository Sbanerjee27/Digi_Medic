/* Digi Medic — runtime configuration.
 *
 * GOOGLE_CLIENT_ID: OAuth 2.0 Web Client ID for "Digi Medic Web" in Google
 * Cloud project "Digi Medic" (digi-medic), consent screen External/Testing
 * (see SETUP-GOOGLE-SIGNIN.md). A Client ID is PUBLIC — it is safe to
 * commit. NEVER put a client secret in frontend code; the GIS ID-token
 * flow used here does not need one.
 *
 * ALLOWLIST: invite-only. Only these Google account emails may sign in.
 * Emails are matched case-insensitively. Add the doctor test account's
 * Gmail under "doctor" when ready.
 */
window.DigiMedicConfig = {
  GOOGLE_CLIENT_ID: "118732061930-8rfurcsm0v82mop2kiek2lt1ttl6vudj.apps.googleusercontent.com",
  ALLOWLIST: {
    patient: ["banerjeesurajit222@gmail.com"],
    doctor: [] // e.g. ["doctor.test.account@gmail.com"]
  }
};
