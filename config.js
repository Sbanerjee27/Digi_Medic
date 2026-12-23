/* Digi Medic — runtime configuration.
 *
 * GOOGLE_CLIENT_ID: paste the OAuth 2.0 Web Client ID from Google Cloud
 * Console here (see SETUP-GOOGLE-SIGNIN.md). A Client ID is PUBLIC — it is
 * safe to commit. NEVER put a client secret in frontend code; the GIS
 * ID-token flow used here does not need one.
 *
 * ALLOWLIST: invite-only. Only these Google account emails may sign in.
 * Emails are matched case-insensitively. Add the doctor test account's
 * Gmail under "doctor" when ready.
 */
window.DigiMedicConfig = {
  GOOGLE_CLIENT_ID: "", // e.g. "1234567890-abcdef.apps.googleusercontent.com"
  ALLOWLIST: {
    patient: ["banerjeesurajit222@gmail.com"],
    doctor: [] // e.g. ["doctor.test.account@gmail.com"]
  }
};
