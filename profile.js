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
      errors.dob = "Date of birth is required.";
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

  function loadRegistry(storage) {
    try {
      var raw = (storage || global.localStorage).getItem(REGISTRY_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }
  function saveRegistry(registry, storage) {
    try { (storage || global.localStorage).setItem(REGISTRY_KEY, JSON.stringify(registry)); } catch (e) {}
  }
  function getProfile(email, storage) {
    return loadRegistry(storage)[normEmail(email)] || null;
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
    var registry = loadRegistry(storage);
    var key = normEmail(email);
    var ts = (now ? new Date(now) : new Date()).toISOString();
    var profile = {
      email: key,
      role: role || "patient",
      firstName: String(input.firstName).trim(),
      lastName: String(input.lastName).trim(),
      dob: input.dob,
      document: { name: input.fileName || "", kind: input.fileKind || "Test report" },
      createdAt: ts,
      updatedAt: ts
    };
    registry[key] = profile;
    saveRegistry(registry, storage);
    return { ok: true, profile: profile, age: v.age };
  }

  function updateProfile(email, input, storage, now) {
    var existing = getProfile(email, storage);
    if (!existing) return { ok: false, errors: { profile: "No profile exists for this email yet." } };
    var v = validateProfile(input, { requireFile: false, now: now });
    if (!v.ok) return { ok: false, errors: v.errors };
    var registry = loadRegistry(storage);
    var key = normEmail(email);
    registry[key] = Object.assign({}, existing, {
      firstName: String(input.firstName).trim(),
      lastName: String(input.lastName).trim(),
      dob: input.dob,
      updatedAt: (now ? new Date(now) : new Date()).toISOString()
    });
    saveRegistry(registry, storage);
    return { ok: true, profile: registry[key], age: v.age };
  }

  function deleteProfile(email, storage) {
    var registry = loadRegistry(storage);
    delete registry[normEmail(email)];
    saveRegistry(registry, storage);
  }

  /* All profiles registered on this device (test phase). Phase 2: query
     Supabase profiles with RLS. */
  function listProfiles(storage) {
    var registry = loadRegistry(storage);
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
    listProfiles: listProfiles,
    fullName: fullName
  };
  global.DigiMedicProfile = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
