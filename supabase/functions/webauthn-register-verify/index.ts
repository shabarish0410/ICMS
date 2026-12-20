import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import {
  HttpError,
  getServiceClient,
  getWebAuthnConfig,
  handleCorsPreflight,
  jsonResponse,
  verifyICMSJWT,
} from "../_shared/auth.ts";
import {
  decodeBase64url,
  encodeBase64url,
  extractAuthDataFromAttestation,
  parseAuthData,
  parseCoseKey,
  verifyRpIdHash,
} from "../_shared/webauthn.ts";

serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, req);
  }

  try {
    const authUser = await verifyICMSJWT(req);
    if (authUser.role !== "student") {
      throw new HttpError("Only students can register biometric credentials", 403);
    }

    const { ic_number, challenge, credential, device_label } = await req.json();
    if (!challenge || !credential?.response?.clientDataJSON || !credential?.response?.attestationObject) {
      throw new HttpError("challenge and valid WebAuthn credential are required", 400);
    }

    if (ic_number !== undefined && ic_number !== null && String(ic_number).trim() !== "") {
      const submitted = String(ic_number).trim();
      const matchesIc =
        authUser.ic_number &&
        submitted.toUpperCase() === authUser.ic_number.toUpperCase();
      const matchesName =
        authUser.full_name &&
        submitted.toLowerCase() === authUser.full_name.toLowerCase();
      if (!matchesIc && !matchesName) {
        throw new HttpError(
          "You can only register biometrics for your own account",
          403,
        );
      }
    }

    const supabase = getServiceClient();

    const { data: student, error: studentErr } = await supabase
      .from("students")
      .select("id")
      .eq("user_id", authUser.id)
      .maybeSingle();

    if (studentErr) {
      console.error("[webauthn-register-verify] Student lookup:", studentErr.message);
      throw new HttpError("Database error", 500);
    }
    if (!student) {
      throw new HttpError("Student profile not found.", 404);
    }

    // Atomically consume single-use, unexpired registration challenge
    const nowIso = new Date().toISOString();
    const { data: challengeRow, error: challengeErr } = await supabase
      .from("webauthn_challenges")
      .update({ used: true })
      .eq("challenge", challenge)
      .eq("student_id", student.id)
      .eq("purpose", "register")
      .eq("used", false)
      .gt("expires_at", nowIso)
      .select("id, expires_at")
      .maybeSingle();

    if (challengeErr) {
      console.error("[webauthn-register-verify] Challenge consume:", challengeErr.message);
      throw new HttpError("Challenge verification error", 500);
    }
    if (!challengeRow) {
      throw new HttpError(
        "Invalid or expired challenge. Please try again from the start.",
        400,
      );
    }

    const { rpId, allowedOrigins } = getWebAuthnConfig(req);

    // Verify clientDataJSON
    const clientDataJSON = decodeBase64url(credential.response.clientDataJSON);
    const clientData = JSON.parse(new TextDecoder().decode(clientDataJSON));
    if (clientData.type !== "webauthn.create") {
      throw new HttpError("Invalid credential type.", 400);
    }
    if (!allowedOrigins.includes(clientData.origin)) {
      throw new HttpError("Origin mismatch.", 403);
    }
    if (clientData.challenge !== challenge) {
      throw new HttpError("Challenge mismatch.", 400);
    }

    // Parse & verify attestation authenticatorData
    const attestationBytes = decodeBase64url(credential.response.attestationObject);
    const authDataBytes = extractAuthDataFromAttestation(attestationBytes);
    const authData = parseAuthData(authDataBytes);

    if (!(await verifyRpIdHash(authData.rpIdHash, rpId))) {
      throw new HttpError("RP ID mismatch.", 403);
    }
    if (!(authData.flags & 0x01)) {
      throw new HttpError("User presence flag missing.", 400);
    }
    if (!(authData.flags & 0x04)) {
      throw new HttpError("User verification not performed.", 400);
    }
    if (!(authData.flags & 0x40) || !authData.credentialId || !authData.credentialPublicKey) {
      throw new HttpError("Missing attested credential data.", 400);
    }

    const credentialId = encodeBase64url(authData.credentialId);
    const publicKey = encodeBase64url(authData.credentialPublicKey);

    // Strictly verify the credential public key is a valid COSE ES256 P-256 key
    await parseCoseKey(publicKey);

    // Prevent stealing/re-associating an existing credential owned by a different student
    const { data: existingCred, error: existErr } = await supabase
      .from("biometric_credentials")
      .select("id, student_id")
      .eq("credential_id", credentialId)
      .maybeSingle();

    if (existErr) {
      console.error("[webauthn-register-verify] Existing cred check:", existErr.message);
      throw new HttpError("Database error", 500);
    }
    if (existingCred && existingCred.student_id !== student.id) {
      throw new HttpError(
        "This biometric credential is already bound to another account.",
        409,
      );
    }

    const safeLabel =
      typeof device_label === "string" && device_label.trim()
        ? device_label.trim().slice(0, 120)
        : null;

    if (existingCred) {
      const { error: updateErr } = await supabase
        .from("biometric_credentials")
        .update({
          public_key: publicKey,
          sign_count: authData.signCount,
          device_label: safeLabel,
        })
        .eq("id", existingCred.id)
        .eq("student_id", student.id);
      if (updateErr) {
        console.error("[webauthn-register-verify] Update cred:", updateErr.message);
        throw new HttpError("Could not save credential", 500);
      }
    } else {
      const { error: insertErr } = await supabase
        .from("biometric_credentials")
        .insert({
          student_id: student.id,
          credential_id: credentialId,
          public_key: publicKey,
          sign_count: authData.signCount,
          device_label: safeLabel,
        });
      if (insertErr) {
        console.error("[webauthn-register-verify] Insert cred:", insertErr.message);
        throw new HttpError("Could not save credential", 500);
      }
    }

    return jsonResponse({ success: true, credential_id: credentialId }, 200, req);
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    console.error("[webauthn-register-verify] Unexpected error:", err);
    return jsonResponse({ error: "Verification failed" }, 400, req);
  }
});
