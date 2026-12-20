import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import {
  HttpError,
  UUID_RE,
  getServiceClient,
  getWebAuthnConfig,
  handleCorsPreflight,
  jsonResponse,
  verifyICMSJWT,
} from "../_shared/auth.ts";
import { encodeBase64url, generateChallenge } from "../_shared/webauthn.ts";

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

    const body = await req.json();
    const { session_id, ic_number } = body;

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

    let validatedSessionId: string | null = null;
    if (session_id !== undefined && session_id !== null && String(session_id).trim() !== "") {
      if (typeof session_id !== "string" || !UUID_RE.test(session_id)) {
        throw new HttpError("Valid session_id is required", 400);
      }
      const { data: session, error: sessionErr } = await supabase
        .from("attendance_sessions")
        .select("id, is_active, expires_at")
        .eq("id", session_id)
        .maybeSingle();

      if (sessionErr) {
        console.error("[webauthn-register-options] Session lookup:", sessionErr.message);
        throw new HttpError("Database error", 500);
      }
      if (!session || !session.is_active || new Date(session.expires_at) < new Date()) {
        throw new HttpError("Attendance session is invalid, closed, or expired", 400);
      }
      validatedSessionId = session.id;
    }

    const { data: student, error: studentErr } = await supabase
      .from("students")
      .select("id")
      .eq("user_id", authUser.id)
      .maybeSingle();

    if (studentErr) {
      console.error("[webauthn-register-options] Student lookup:", studentErr.message);
      throw new HttpError("Database error", 500);
    }
    if (!student) {
      throw new HttpError("Student profile not found for this user.", 404);
    }

    const challenge = generateChallenge();
    const { error: challengeErr } = await supabase
      .from("webauthn_challenges")
      .insert({
        challenge,
        student_id: student.id,
        session_id: validatedSessionId,
        purpose: "register",
      });

    if (challengeErr) {
      console.error("[webauthn-register-options] Challenge insert:", challengeErr.message);
      throw new HttpError("Could not create registration challenge", 500);
    }

    const { rpId } = getWebAuthnConfig(req);

    const options = {
      challenge,
      rp: { id: rpId, name: "ICMS — Innovation Center" },
      user: {
        id: encodeBase64url(new TextEncoder().encode(String(student.id))),
        name: authUser.ic_number || String(authUser.id),
        displayName: authUser.full_name || "ICMS Student",
      },
      // Only advertise ES256 (-7) because verifier strictly validates ES256 P-256
      pubKeyCredParams: [{ alg: -7, type: "public-key" }],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
        residentKey: "preferred",
      },
      timeout: 60000,
      attestation: "none",
    };

    return jsonResponse(options, 200, req);
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    console.error("[webauthn-register-options] Unexpected error:", err);
    return jsonResponse({ error: "Internal server error" }, 500, req);
  }
});
