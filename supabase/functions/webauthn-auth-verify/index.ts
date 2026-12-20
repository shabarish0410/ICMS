import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import {
  HttpError,
  UUID_RE,
  getServiceClient,
  getWebAuthnConfig,
  handleCorsPreflight,
  jsonResponse,
} from "../_shared/auth.ts";
import {
  decodeBase64url,
  parseAuthData,
  parseCoseKey,
  verifyAssertionSignature,
  verifyRpIdHash,
} from "../_shared/webauthn.ts";

function haversine(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371e3;
  const f1 = (lat1 * Math.PI) / 180;
  const f2 = (lat2 * Math.PI) / 180;
  const df = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(df / 2) ** 2 +
    Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function sanitizeIdentifier(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new HttpError("Valid ic_number is required", 400);
  }
  const trimmed = raw.trim();
  if (trimmed.length < 2 || trimmed.length > 80 || /[%_\\*,]/.test(trimmed)) {
    throw new HttpError("Invalid IC Number or name", 400);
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
    const { ic_number, challenge, session_id, credential, latitude, longitude } =
      body;

    if (
      !challenge ||
      typeof session_id !== "string" ||
      !UUID_RE.test(session_id) ||
      !credential?.id ||
      !credential?.response?.clientDataJSON ||
      !credential?.response?.authenticatorData ||
      !credential?.response?.signature
    ) {
      throw new HttpError(
        "ic_number, challenge, valid session_id, and credential are required",
        400,
      );
    }

    const identifier = sanitizeIdentifier(ic_number);
    const icUpper = identifier.toUpperCase();
    const supabase = getServiceClient();

    // 1. User lookup (exact IC first, then unambiguous full name)
    let dbUser: {
      id: number;
      ic_number: string | null;
      full_name: string | null;
      is_active: boolean;
    } | null = null;

    const { data: byIc, error: icErr } = await supabase
      .from("users")
      .select("id, ic_number, full_name, is_active")
      .eq("ic_number", icUpper)
      .maybeSingle();

    if (icErr) {
      console.error("[webauthn-auth-verify] IC lookup:", icErr.message);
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
        console.error("[webauthn-auth-verify] Name lookup:", nameErr.message);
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
      console.error("[webauthn-auth-verify] Student lookup:", studentErr.message);
      throw new HttpError("Database error", 500);
    }
    if (!student) {
      throw new HttpError("Student profile not found.", 404);
    }

    // 2. Atomically consume single-use, unexpired authentication challenge
    const nowIso = new Date().toISOString();
    const { data: challengeRow, error: challengeErr } = await supabase
      .from("webauthn_challenges")
      .update({ used: true })
      .eq("challenge", challenge)
      .eq("student_id", student.id)
      .eq("session_id", session_id)
      .eq("purpose", "authenticate")
      .eq("used", false)
      .gt("expires_at", nowIso)
      .select("id")
      .maybeSingle();

    if (challengeErr) {
      console.error("[webauthn-auth-verify] Challenge consume:", challengeErr.message);
      throw new HttpError("Challenge verification error", 500);
    }
    if (!challengeRow) {
      throw new HttpError(
        "Invalid or expired challenge. Please restart the attendance process.",
        400,
      );
    }

    // 3. Verify credential ownership
    const credentialId = String(credential.id);
    const { data: storedCred, error: credErr } = await supabase
      .from("biometric_credentials")
      .select("id, public_key, sign_count")
      .eq("credential_id", credentialId)
      .eq("student_id", student.id)
      .maybeSingle();

    if (credErr) {
      console.error("[webauthn-auth-verify] Cred lookup:", credErr.message);
      throw new HttpError("Credential lookup failed", 500);
    }
    if (!storedCred) {
      throw new HttpError(
        "Credential not registered for this student. Please register first.",
        403,
      );
    }

    // 4. Decode and verify WebAuthn assertion
    const { rpId, allowedOrigins } = getWebAuthnConfig(req);
    const clientDataJSON = decodeBase64url(credential.response.clientDataJSON);
    const authenticatorData = decodeBase64url(
      credential.response.authenticatorData,
    );
    const signatureBytes = decodeBase64url(credential.response.signature);

    const clientData = JSON.parse(new TextDecoder().decode(clientDataJSON));
    if (clientData.type !== "webauthn.get") {
      throw new HttpError("Invalid clientData type.", 400);
    }
    if (!allowedOrigins.includes(clientData.origin)) {
      throw new HttpError("Origin mismatch.", 403);
    }
    if (clientData.challenge !== challenge) {
      throw new HttpError("Challenge mismatch.", 400);
    }

    const authData = parseAuthData(authenticatorData);
    const isRpIdValid = await verifyRpIdHash(authData.rpIdHash, rpId);
    const isUpValid = (authData.flags & 0x01) !== 0;
    const isUvValid = (authData.flags & 0x04) !== 0;

    if (!isRpIdValid) throw new HttpError("RP ID mismatch.", 403);
    if (!isUpValid) throw new HttpError("User presence check failed.", 400);
    if (!isUvValid) throw new HttpError("User verification not performed.", 400);

    const publicKey = await parseCoseKey(storedCred.public_key);
    const sigResult = await verifyAssertionSignature(
      publicKey,
      signatureBytes,
      authenticatorData,
      clientDataJSON,
    );

    if (!sigResult.valid) {
      throw new HttpError(
        "Signature verification failed — please try again.",
        403,
      );
    }

    // Prevent both replay and downgrade-to-zero once counter has incremented
    if (storedCred.sign_count > 0 && authData.signCount <= storedCred.sign_count) {
      throw new HttpError(
        "Sign counter invalid — possible replay attack detected.",
        403,
      );
    }

    await supabase
      .from("biometric_credentials")
      .update({
        sign_count: authData.signCount,
        last_used_at: new Date().toISOString(),
      })
      .eq("id", storedCred.id);

    // 5. Verify session state
    const { data: session, error: sessionErr } = await supabase
      .from("attendance_sessions")
      .select(
        "id, is_active, expires_at, gps_latitude, gps_longitude, gps_radius",
      )
      .eq("id", session_id)
      .maybeSingle();

    if (sessionErr) {
      console.error("[webauthn-auth-verify] Session lookup:", sessionErr.message);
      throw new HttpError("Session verification failed", 500);
    }
    if (!session) throw new HttpError("Attendance session not found.", 404);
    if (!session.is_active) {
      throw new HttpError("This attendance session has been closed.", 400);
    }
    if (new Date(session.expires_at) < new Date()) {
      throw new HttpError("This attendance session has expired.", 400);
    }

    // 6. Strict GPS verification (never return or log generator coordinates)
    let validLat: number | null = null;
    let validLng: number | null = null;
    if (
      latitude !== undefined &&
      latitude !== null &&
      longitude !== undefined &&
      longitude !== null
    ) {
      const parsedLat = Number(latitude);
      const parsedLng = Number(longitude);
      if (
        !Number.isFinite(parsedLat) ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        !Number.isFinite(parsedLng) ||
        parsedLng < -180 ||
        parsedLng > 180
      ) {
        throw new HttpError("Invalid GPS coordinates.", 400);
      }
      validLat = parsedLat;
      validLng = parsedLng;
    }

    if (
      session.gps_latitude !== null &&
      session.gps_longitude !== null &&
      session.gps_radius !== null
    ) {
      if (validLat === null || validLng === null) {
        throw new HttpError(
          "Please enable location access to mark attendance.",
          400,
        );
      }
      const dist = haversine(
        session.gps_latitude,
        session.gps_longitude,
        validLat,
        validLng,
      );
      if (!Number.isFinite(dist) || dist > session.gps_radius) {
        return jsonResponse(
          {
            success: false,
            error: "OUTSIDE_ATTENDANCE_RADIUS",
            message: `You are ${Math.round(dist)}m away. Allowed radius is ${session.gps_radius}m.`,
          },
          400,
          req,
        );
      }
    }

    // 7. Insert attendance record
    const { data: record, error: insertErr } = await supabase
      .from("attendance_records")
      .insert({
        session_id,
        student_id: student.id,
        student_name: dbUser.full_name || "Unknown Student",
        student_identifier: dbUser.ic_number || icUpper,
        latitude: validLat,
        longitude: validLng,
        device_id: `webauthn:${credentialId.slice(0, 16)}`,
      })
      .select("id, session_id, student_id, student_name, student_identifier, marked_at")
      .single();

    if (insertErr) {
      if (insertErr.code === "23505") {
        throw new HttpError(
          "Attendance has already been marked for this session.",
          409,
        );
      }
      console.error("[webauthn-auth-verify] Insert error:", insertErr.message);
      throw new HttpError("Could not record attendance", 500);
    }

    return jsonResponse({ success: true, record }, 200, req);
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    console.error("[webauthn-auth-verify] Unexpected error:", err);
    return jsonResponse({ error: "Verification failed" }, 400, req);
  }
});
