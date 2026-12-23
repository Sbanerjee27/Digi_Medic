/* Digi Medic — user profiles & new-user onboarding (test phase).
 *
 * After Google sign-in, if no profile exists for that Gmail, the user is
 * routed to the onboarding landing page BEFORE the dashboard and must enter
 * first name, last name, date of birth, and a prescription OR test-results
 * file. Returning users with a profile go straight to the dashboard.
 *
 * Test-phase storage: a localStorage registry keyed by email. Architecture
 * note: in Phase 2 this registry becomes a Supabase Postgres `profiles`
 * table keyed by the OIDC subject/email, with RLS so a user can read/write
 * only their own row; uploaded files move to encrypted object storage.
 * DOB and files stay in this browser only in the test phase — do not enter
 * real PHI yet.
 */
(function (global) {
  "use strict";
  var REGISTRY_KEY = "digi-medic-profiles-v1";
  var PROFILE_PREFIX = "digi-medic-profile-v2:";
  var DRAFT_PREFIX = "digi-medic-onboarding-draft-v1:";
  var WORKSPACE_PREFIX = "digi-medic-user-v1:";

  function normEmail(email) { return String(email || "").trim().toLowerCase(); }

  function computeAge(dob, now) {
    var d = new Date(dob + "T00:00:00");
    if (isNaN(d.getTime())) return null;
    var ref = now ? new Date(now) : new Date();
    var age = ref.getFullYear() - d.getFullYear();
    var m = ref.getMonth() - d.getMonth();
    if (m < 0 || (m === 0 && ref.getDate() < d.getDate())) age--;
    return age;
  }

  /* Pure validation. input: {firstName,lastName,dob,fileName,fileKind}
     opts: {requireFile:boolean, now:Date|string}
     Returns {ok, errors:{field:message}, age} */
  function validateProfile(input, opts) {
    input = input || {}; opts = opts || {};
    var errors = {};
    if (!String(input.firstName || "").trim()) errors.firstName = "First name is required.";
    if (!String(input.lastName || "").trim()) errors.lastName = "Last name is required.";
    var age = null;
    if (!input.dob) {
      if (!opts.allowMissingDob) errors.dob = "Date of birth is required.";
    } else {
      var d = new Date(input.dob + "T00:00:00");
      var ref = opts.now ? new Date(opts.now) : new Date();
      if (isNaN(d.getTime())) errors.dob = "Enter a valid date of birth.";
      else if (d.getTime() > ref.getTime()) errors.dob = "Date of birth cannot be in the future.";
      else {
        age = computeAge(input.dob, ref);
        if (age === null || age < 0 || age > 120) errors.dob = "Enter a valid date of birth.";
      }
    }
    if (opts.requireFile !== false && !String(input.fileName || "").trim()) {
      errors.file = "Upload a prescription or test results file (PDF or image) — at least one is required.";
    }
    if (input.fileName && input.fileName !== "manual-entry" &&
        !/\.(pdf|png|jpe?g|webp|heic|gif|txt)$/i.test(input.fileName)) {
      errors.file = "File must be a PDF or an image.";
    }
    return { ok: Object.keys(errors).length === 0, errors: errors, age: age };
  }

  function storeOf(storage) { return storage || global.localStorage; }
  function storageKeys(storage) {
    var s = storeOf(storage), keys = [];
    try {
      if (typeof s.length === "number" && typeof s.key === "function") {
        for (var i = 0; i < s.length; i++) { var k = s.key(i); if (k) keys.push(k); }
      } else if (typeof s.keys === "function") keys = Array.from(s.keys());
    } catch (e) {}
    return keys;
  }
  function parseJson(raw) { try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }
  function isCompleteProfile(p) {
    return !!(p && (p.onboardingComplete === true ||
      (p.firstName && p.lastName && p.dob && (p.role === "patient" || p.role === "doctor"))));
  }
  function normalizeProfile(p, email) {
    if (!p || typeof p !== "object") return null;
    var key = normEmail(email || p.email);
    if (!key) return null;
    var out = Object.assign({}, p, { email: key });
    out.role = out.role === "doctor" ? "doctor" : "patient";
    out.firstName = String(out.firstName || "").trim();
    out.lastName = String(out.lastName || "").trim();
    out.dob = out.dob || "";
    out.document = out.document || { name: "", kind: "Test report" };
    out.onboardingComplete = isCompleteProfile(out);
    if (out.onboardingComplete && !out.completedAt) out.completedAt = out.createdAt || out.updatedAt || null;
    return out.onboardingComplete ? out : null;
  }
  /* Recover a completed profile from the user's own workspace when an older
     build saved the workspace/audit but the profile registry write was lost
     (e.g. silently failed on quota). Name/age survive there; DOB may not,
     so the recovered profile is marked and DOB can be re-added in
     Access -> My profile instead of forcing the whole landing form again. */
  function recoverFromWorkspace(email, storage) {
    var s = storeOf(storage), key = normEmail(email), candidates = [];
    storageKeys(s).forEach(function (k) {
      if (k.toLowerCase() === (WORKSPACE_PREFIX + key).toLowerCase()) candidates.push(k);
    });
    if (!candidates.length) candidates.push(WORKSPACE_PREFIX + key);
    for (var i = 0; i < candidates.length; i++) {
      var ws = parseJson(safeGet(s, candidates[i]));
      if (!ws || typeof ws !== "object") continue;
      var audit = Array.isArray(ws.audit) ? ws.audit : [];
      var records = Array.isArray(ws.records) ? ws.records : [];
      var completed = audit.some(function (a) { return /completed onboarding/i.test(String(a && a.action || "")); }) ||
        records.some(function (r) { return /^onboarding (upload|values)/i.test(String(r && r.title || "")); });
      if (!completed) continue;
      var name = String(ws.patient && ws.patient.name || "").trim();
      var parts = name && !/new patient|test patient/i.test(name) ? name.split(/\s+/) : [];
      var doc = Array.isArray(ws.documents) && ws.documents[0] ? ws.documents[0] : null;
      return normalizeProfile({
        email: key, role: "patient",
        firstName: parts[0] || "", lastName: parts.slice(1).join(" "),
        dob: "", onboardingComplete: true, recoveredFromWorkspace: true,
        document: doc ? { name: doc.name || "", kind: doc.kind || "Test report" } : { name: "", kind: "Test report" },
        createdAt: null, updatedAt: null, completedAt: null
      }, key);
    }
    return null;
  }
  function safeGet(s, k) { try { return s.getItem(k); } catch (e) { return null; } }
  function collectRegistry(storage) {
    var s = storeOf(storage), registry = {};
    function add(p, email) {
      var n = normalizeProfile(p, email || (p && p.email));
      if (n) registry[n.email] = Object.assign({}, registry[n.email] || {}, n);
    }
    // Canonical registry + any legacy registry-shaped keys.
    storageKeys(s).concat([REGISTRY_KEY]).forEach(function (k) {
      if (k === REGISTRY_KEY || /^digi-medic-profiles?[-:]/i.test(k)) {
        var obj = parseJson(safeGet(s, k));
        if (obj && typeof obj === "object") {
          if (obj.email || obj.firstName) add(obj);
          else Object.keys(obj).forEach(function (em) { add(obj[em], em); });
        }
      } else if (k.toLowerCase().indexOf(PROFILE_PREFIX) === 0) {
        add(parseJson(safeGet(s, k)), k.slice(PROFILE_PREFIX.length));
      }
    });
    return registry;
  }
  function loadRegistry(storage) { return collectRegistry(storage); }
  /* Verified redundant save: per-email key AND registry, then read back.
     Returns true only if the profile is actually readable afterwards —
     the old code swallowed quota errors and onboarding repeated forever. */
  function saveProfile(profile, storage) {
    var s = storeOf(storage), p = normalizeProfile(profile);
    if (!p) return false;
    var registry = collectRegistry(s);
    registry[p.email] = p;
    var wrote = false;
    try { s.setItem(PROFILE_PREFIX + p.email, JSON.stringify(p)); wrote = true; } catch (e) {}
    try { s.setItem(REGISTRY_KEY, JSON.stringify(registry)); wrote = true; } catch (e) {}
    if (!wrote) {
      // Quota: drop this user's onboarding draft and retry once.
      try { s.removeItem(DRAFT_PREFIX + p.email); } catch (e) {}
      try { s.setItem(PROFILE_PREFIX + p.email, JSON.stringify(p)); } catch (e) {}
    }
    var back = normalizeProfile(parseJson(safeGet(s, PROFILE_PREFIX + p.email)), p.email) ||
      normalizeProfile((parseJson(safeGet(s, REGISTRY_KEY)) || {})[p.email], p.email);
    return !!back;
  }
  function saveRegistry(registry, storage) {
    var ok = true;
    Object.keys(registry || {}).forEach(function (em) {
      if (!saveProfile(registry[em], storage)) ok = false;
    });
    return ok;
  }
  function getProfile(email, storage) {
    var key = normEmail(email);
    if (!key) return null;
    var found = collectRegistry(storage)[key] || recoverFromWorkspace(key, storage);
    if (found) saveProfile(found, storage); // heal/migrate to canonical keys (best effort)
    return found;
  }
  /* Incomplete onboarding draft, so a half-filled form resumes instead of
     restarting. Cleared once the profile is created. */
  function saveDraft(email, draft, storage) {
    try { storeOf(storage).setItem(DRAFT_PREFIX + normEmail(email),
      JSON.stringify(Object.assign({}, draft, { email: normEmail(email), savedAt: new Date().toISOString() }))); return true; }
    catch (e) { return false; }
  }
  function getDraft(email, storage) {
    return parseJson(safeGet(storeOf(storage), DRAFT_PREFIX + normEmail(email)));
  }
  function clearDraft(email, storage) {
    try { storeOf(storage).removeItem(DRAFT_PREFIX + normEmail(email)); } catch (e) {}
  }
  function exportBackup(email, storage) {
    var p = getProfile(email, storage);
    return p ? JSON.stringify({ type: "digi-medic-profile-backup", version: 1,
      exportedAt: new Date().toISOString(), profile: p }, null, 2) : null;
  }
  function importBackup(text, expectedEmail, storage) {
    var obj = parseJson(text);
    var p = normalizeProfile(obj && (obj.profile || obj));
    if (!p) return { ok: false, errors: { backup: "That file is not a Digi Medic profile backup." } };
    if (expectedEmail && p.email !== normEmail(expectedEmail))
      return { ok: false, errors: { backup: "This backup belongs to " + p.email + ", not the signed-in account." } };
    if (!saveProfile(p, storage))
      return { ok: false, errors: { storage: storageError() } };
    clearDraft(p.email, storage);
    return { ok: true, profile: p };
  }
  function storageError() {
    return "Your profile could not be saved in this browser (storage may be full, private/incognito, or cleared by the browser). " +
      "Free up space or open Digi Medic in your regular browser, then submit again — you have not been onboarded until this save succeeds.";
  }
  function needsOnboarding(email, storage) { return !getProfile(email, storage); }

  /* Routing decision after sign-in: "onboarding" for a Gmail with no
     profile yet, "dashboard" for a returning user. */
  function routeFor(email, storage) { return needsOnboarding(email, storage) ? "onboarding" : "dashboard"; }

  function createProfile(email, role, input, storage, now) {
    if (role !== "patient" && role !== "doctor") {
      return { ok: false, errors: { role: "Choose whether you are a Patient or a Doctor." } };
    }
    /* Patients must upload a prescription/test file; doctors onboard with
       name + DOB (upload optional sample). */
    var v = validateProfile(input, { requireFile: role === "patient", now: now });
    if (!v.ok) return { ok: false, errors: v.errors };
    var key = normEmail(email);
    var existing = getProfile(key, storage);
    if (existing) return { ok: true, profile: existing, age: computeAge(existing.dob, now), alreadyExisted: true };
    var ts = (now ? new Date(now) : new Date()).toISOString();
    var profile = {
      email: key,
      role: role || "patient",
      firstName: String(input.firstName).trim(),
      lastName: String(input.lastName).trim(),
      dob: input.dob,
      document: { name: input.fileName || "", kind: input.fileKind || "Test report" },
      createdAt: ts,
      updatedAt: ts,
      onboardingComplete: true,
      completedAt: ts
    };
    if (!saveProfile(profile, storage)) return { ok: false, errors: { storage: storageError() } };
    clearDraft(key, storage);
    return { ok: true, profile: profile, age: v.age };
  }

  function updateProfile(email, input, storage, now) {
    var existing = getProfile(email, storage);
    if (!existing) return { ok: false, errors: { profile: "No profile exists for this email yet." } };
    var v = validateProfile(input, { requireFile: false, now: now, allowMissingDob: !existing.dob });
    if (!v.ok) return { ok: false, errors: v.errors };
    var key = normEmail(email);
    var updated = Object.assign({}, existing, {
      firstName: String(input.firstName).trim(),
      lastName: String(input.lastName).trim(),
      dob: input.dob || existing.dob || "",
      onboardingComplete: true,
      updatedAt: (now ? new Date(now) : new Date()).toISOString()
    });
    if (!saveProfile(updated, storage)) return { ok: false, errors: { storage: storageError() } };
    return { ok: true, profile: updated, age: v.age };
  }

  function deleteProfile(email, storage) {
    var s = storeOf(storage), key = normEmail(email);
    var registry = collectRegistry(s);
    delete registry[key];
    try { s.setItem(REGISTRY_KEY, JSON.stringify(registry)); } catch (e) {}
    [PROFILE_PREFIX + key, DRAFT_PREFIX + key, WORKSPACE_PREFIX + key].forEach(function (k) {
      try { s.removeItem(k); } catch (e) {}
    });
    storageKeys(s).forEach(function (k) {
      if (k.toLowerCase() === (PROFILE_PREFIX + key).toLowerCase() ||
          k.toLowerCase() === (WORKSPACE_PREFIX + key).toLowerCase()) {
        try { s.removeItem(k); } catch (e) {}
      }
    });
  }

  /* All profiles registered on this device (test phase). Phase 2: query
     Supabase profiles with RLS. */
  function listProfiles(storage) {
    var registry = collectRegistry(storage);
    // Also surface patients recoverable only from their workspace.
    storageKeys(storage).forEach(function (k) {
      if (k.toLowerCase().indexOf(WORKSPACE_PREFIX) === 0) {
        var em = normEmail(k.slice(WORKSPACE_PREFIX.length));
        if (em && !registry[em]) {
          var rec = recoverFromWorkspace(em, storage);
          if (rec) registry[em] = rec;
        }
      }
    });
    return Object.keys(registry).sort().map(function (k) { return registry[k]; });
  }

  function fullName(profile) {
    return profile ? (profile.firstName + " " + profile.lastName).trim() : "";
  }

  var api = {
    REGISTRY_KEY: REGISTRY_KEY,
    normEmail: normEmail,
    computeAge: computeAge,
    validateProfile: validateProfile,
    loadRegistry: loadRegistry,
    getProfile: getProfile,
    needsOnboarding: needsOnboarding,
    routeFor: routeFor,
    createProfile: createProfile,
    updateProfile: updateProfile,
    deleteProfile: deleteProfile,
    saveProfile: saveProfile,
    saveDraft: saveDraft,
    getDraft: getDraft,
    clearDraft: clearDraft,
    exportBackup: exportBackup,
    importBackup: importBackup,
    recoverFromWorkspace: recoverFromWorkspace,
    listProfiles: listProfiles,
    fullName: fullName
  };
  global.DigiMedicProfile = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
