/* Digi Medic — authentication (test phase).
 *
 * Real Google sign-in via Google Identity Services (GIS) ID-token flow.
 * The browser receives a signed ID token (JWT) from Google; here we decode
 * its payload client-side to read name/email/picture and map the email to a
 * role via the invite-only allowlist in config.js.
 *
 * SECURITY NOTE (plain): client-side decoding does NOT verify the token
 * signature. That is acceptable only for this seed-data test build. In
 * Phase 2, token verification moves server-side (Supabase Auth / OIDC),
 * with MFA mandatory for the doctor account. No client secret is used or
 * needed in the frontend.
 */
(function (global) {
  "use strict";
  var SESSION_KEY = "digi-medic-session-v1";

  function decodeJwtPayload(token) {
    if (!token || typeof token !== "string") throw new Error("Missing ID token");
    var parts = token.split(".");
    if (parts.length !== 3) throw new Error("Malformed ID token");
    var b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var json;
    if (typeof atob === "function") {
      var binary = atob(b64);
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      json = new TextDecoder("utf-8").decode(bytes);
    } else {
      json = Buffer.from(b64, "base64").toString("utf-8"); // Node (tests)
    }
    return JSON.parse(json);
  }

  function roleForEmail(email, allowlist) {
    if (!email || !allowlist) return null;
    var e = String(email).trim().toLowerCase();
    var roles = ["patient", "doctor"];
    for (var i = 0; i < roles.length; i++) {
      var list = (allowlist[roles[i]] || []).map(function (x) { return String(x).trim().toLowerCase(); });
      if (list.indexOf(e) !== -1) return roles[i];
    }
    return null;
  }

  /* Pure core of the GIS callback — testable with a mocked credential.
     Returns { ok:true, session } or { ok:false, error }. */
  function sessionFromCredential(credential, config, nowSeconds) {
    var claims;
    try { claims = decodeJwtPayload(credential); }
    catch (e) { return { ok: false, error: "Could not read the Google sign-in token. Please try again." }; }
    if (!claims.email) return { ok: false, error: "Google did not share an email address, so we cannot check the invite list." };
    if (claims.email_verified === false) return { ok: false, error: "That Google email is not verified, so sign-in was refused." };
    var now = nowSeconds || Math.floor(Date.now() / 1000);
    if (claims.exp && claims.exp < now) return { ok: false, error: "That Google sign-in has expired. Please sign in again." };
    var role = roleForEmail(claims.email, (config || {}).ALLOWLIST);
    if (!role) {
      return { ok: false, error: claims.email + " is not on the Digi Medic invite list yet. This test build is invite-only (one patient, one doctor). Ask the patient to add your email to config.js ALLOWLIST." };
    }
    return {
      ok: true,
      session: {
        provider: "google",
        role: role,
        name: claims.name || claims.email,
        email: claims.email,
        picture: claims.picture || "",
        exp: claims.exp || null,
        signedInAt: new Date(now * 1000).toISOString()
      }
    };
  }

  function saveSession(session) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch (e) {}
  }
  function loadSession() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (s.exp && s.exp < Math.floor(Date.now() / 1000)) { clearSession(); return null; }
      return s;
    } catch (e) { return null; }
  }
  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
    if (global.google && global.google.accounts && global.google.accounts.id) {
      try { global.google.accounts.id.disableAutoSelect(); } catch (e) {}
    }
  }

  /* Render the real GIS button into `el`. Calls onResult(session) or
     onError(message). Returns false if GIS/client ID unavailable. */
  function renderGoogleButton(el, config, onResult, onError) {
    if (!config || !config.GOOGLE_CLIENT_ID) return false;
    if (!global.google || !global.google.accounts || !global.google.accounts.id) return false;
    global.google.accounts.id.initialize({
      client_id: config.GOOGLE_CLIENT_ID,
      callback: function (response) {
        var r = sessionFromCredential(response && response.credential, config);
        if (r.ok) { saveSession(r.session); onResult(r.session); }
        else onError(r.error);
      }
    });
    global.google.accounts.id.renderButton(el, {
      type: "standard", theme: "outline", size: "large",
      text: "signin_with", shape: "pill", logo_alignment: "left", width: 320
    });
    return true;
  }

  var api = {
    decodeJwtPayload: decodeJwtPayload,
    roleForEmail: roleForEmail,
    sessionFromCredential: sessionFromCredential,
    saveSession: saveSession,
    loadSession: loadSession,
    clearSession: clearSession,
    renderGoogleButton: renderGoogleButton
  };
  global.DigiMedicAuth = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
