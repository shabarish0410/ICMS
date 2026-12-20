import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import {
  HttpError,
  UUID_RE,
  getServiceClient,
  getWebAuthnConfig,
  handleCorsPreflight,
  jsonResponse,
} from "../_shared/auth.ts";
import { generateChallenge } from "../_shared/webauthn.ts";

function sanitizeIdentifier(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new HttpError("Valid ic_number is required", 400);
  }
  const trimmed = raw.trim();
  if (trimmed.length < 2 || trimmed.length > 80) {
    throw new HttpError("Invalid IC Number or name length", 400);
  }
  if (/[%_\\*,]/.test(trimmed)) {
    throw new HttpError("Invalid characters in IC Number or name", 400);
  }
  return trimmed;
}

serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, req);
  }

  try {
    const body = await req.json();
    const { session_id, ic_number } = body;

    if (typeof session_id !== "string" || !UUID_RE.test(session_id)) {
      throw new HttpError("Valid session_id is required", 400);
    }
    const identifier = sanitizeIdentifier(ic_number);
    const icUpper = identifier.toUpperCase();

    const supabase = getServiceClient();

    // Verify attendance session exists, is active, and is not expired BEFORE querying students
    const { data: session, error: sessionErr } = await supabase
      .from("attendance_sessions")
      .select("id, is_active, expires_at")
      .eq("id", session_id)
      .maybeSingle();

    if (sessionErr) {
      console.error("[webauthn-auth-options] Session lookup:", sessionErr.message);
      throw new HttpError("Database error", 500);
    }
    if (!session || !session.is_active || new Date(session.expires_at) < new Date()) {
      throw new HttpError("Attendance session is invalid, closed, or expired.", 400);
    }

    // Exact match on ic_number first; unambiguous case-insensitive match on full_name fallback
    let dbUser: { id: number; ic_number: string | null; full_name: string | null; is_active: boolean } | null = null;

    const { data: byIc, error: icErr } = await supabase
      .from("users")
      .select("id, ic_number, full_name, is_active")
      .eq("ic_number", icUpper)
      .maybeSingle();

    if (icErr) {
      console.error("[webauthn-auth-options] User IC lookup:", icErr.message);
      throw new HttpError("Database error", 500);
    }

    if (byIc) {
      dbUser = byIc;
    } else {
      const { data: byNameList, error: nameErr } = await supabase
        .from("users")
        .select("id, ic_number, full_name, is_active")
        .ilike("full_name", identifier)
        .limit(2);

      if (nameErr) {
        console.error("[webauthn-auth-options] User name lookup:", nameErr.message);
        throw new HttpError("Database error", 500);
      }
      if (byNameList && byNameList.length > 1) {
        throw new HttpError(
          "Multiple students match this name. Please enter your exact IC Number.",
          400,
        );
      }
      if (byNameList && byNameList.length === 1) {
        dbUser = byNameList[0];
      }
    }

    if (!dbUser || dbUser.is_active !== true) {
      throw new HttpError("No active student found matching that ID or name.", 404);
    }

    const { data: student, error: studentErr } = await supabase
      .from("students")
      .select("id")
      .eq("user_id", dbUser.id)
      .maybeSingle();

    if (studentErr) {
      console.error("[webauthn-auth-options] Student lookup:", studentErr.message);
      throw new HttpError("Database error", 500);
    }
    if (!student) {
      throw new HttpError("Student profile not found for this user.", 404);
    }

    const { data: credentials, error: credsErr } = await supabase
      .from("biometric_credentials")
      .select("credential_id")
      .eq("student_id", student.id);

    if (credsErr) {
      console.error("[webauthn-auth-options] Creds lookup:", credsErr.message);
      throw new HttpError("Credential lookup failed", 500);
    }

    if (!credentials || credentials.length === 0) {
      return jsonResponse(
        {
          error: "NO_CREDENTIALS",
          message: "No biometric registered for this account. Please sign in to register your device.",
        },
        404,
        req,
      );
    }

    const challenge = generateChallenge();
    const { error: challengeErr } = await supabase
      .from("webauthn_challenges")
      .insert({
        challenge,
        student_id: student.id,
        session_id: session.id,
        purpose: "authenticate",
      });

    if (challengeErr) {
      console.error("[webauthn-auth-options] Challenge insert:", challengeErr.message);
      throw new HttpError("Could not create authentication challenge", 500);
    }

    const { rpId } = getWebAuthnConfig(req);

    return jsonResponse(
      {
        challenge,
        rpId,
        allowCredentials: credentials.map((c) => ({
          id: c.credential_id,
          type: "public-key",
          transports: ["internal"],
        })),
        userVerification: "required",
        timeout: 60000,
      },
      200,
      req,
    );
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    console.error("[webauthn-auth-options] Unexpected error:", err);
    return jsonResponse({ error: "Internal server error" }, 500, req);
  }
});
