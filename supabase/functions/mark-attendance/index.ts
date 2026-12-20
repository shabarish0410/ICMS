import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import {
  HttpError,
  UUID_RE,
  getServiceClient,
  handleCorsPreflight,
  jsonResponse,
  verifyICMSJWT,
} from "../_shared/auth.ts";

function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dPhi = ((lat2 - lat1) * Math.PI) / 180;
  const dLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) *
      Math.cos(phi2) *
      Math.sin(dLambda / 2) *
      Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, req);
  }

  try {
    const authUser = await verifyICMSJWT(req);
    if (authUser.role !== "student") {
      throw new HttpError("Only students can mark attendance", 403);
    }

    const body = await req.json();
    const { session_id, latitude, longitude, device_id, ic_number } = body;

    if (typeof session_id !== "string" || !UUID_RE.test(session_id)) {
      throw new HttpError("Valid session_id is required", 400);
    }

    if (ic_number !== undefined && ic_number !== null && String(ic_number).trim() !== "") {
      const submittedIc = String(ic_number).trim().toUpperCase();
      if (!authUser.ic_number || submittedIc !== authUser.ic_number.toUpperCase()) {
        throw new HttpError("Cannot mark attendance for another user", 403);
      }
    }

    const supabase = getServiceClient();

    const { data: student, error: studentError } = await supabase
      .from("students")
      .select("id")
      .eq("user_id", authUser.id)
      .maybeSingle();

    if (studentError) {
      console.error("[mark-attendance] Student lookup error:", studentError.message);
      throw new HttpError("Database error", 500);
    }
    if (!student) {
      throw new HttpError("Student profile not found for this user", 404);
    }

    const { data: session, error: sessionError } = await supabase
      .from("attendance_sessions")
      .select(
        "id, is_active, expires_at, gps_latitude, gps_longitude, gps_radius",
      )
      .eq("id", session_id)
      .maybeSingle();

    if (sessionError) {
      console.error("[mark-attendance] Session lookup error:", sessionError.message);
      throw new HttpError("Database error", 500);
    }
    if (!session) {
      throw new HttpError("Invalid or non-existent session", 404);
    }
    if (!session.is_active) {
      throw new HttpError("This attendance session has been closed.", 400);
    }
    if (new Date(session.expires_at) < new Date()) {
      throw new HttpError("This attendance session has expired.", 400);
    }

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
        throw new HttpError("Invalid GPS coordinates provided.", 400);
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
      const distance = calculateDistance(
        session.gps_latitude,
        session.gps_longitude,
        validLat,
        validLng,
      );
      if (!Number.isFinite(distance) || distance > session.gps_radius) {
        throw new HttpError(
          "You are outside the permitted attendance location.",
          403,
        );
      }
    }

    const safeDeviceId =
      typeof device_id === "string" ? device_id.slice(0, 128) : null;

    const { data: record, error: insertError } = await supabase
      .from("attendance_records")
      .insert({
        session_id,
        student_id: student.id,
        student_name: authUser.full_name || "Unknown Student",
        student_identifier: authUser.ic_number || String(authUser.id),
        latitude: validLat,
        longitude: validLng,
        device_id: safeDeviceId,
      })
      .select()
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        throw new HttpError(
          "Attendance has already been marked for this session.",
          409,
        );
      }
      console.error("[mark-attendance] Insert error:", insertError.message);
      throw new HttpError("Failed to record attendance", 500);
    }

    return jsonResponse(record, 200, req);
  } catch (error: unknown) {
    if (error instanceof HttpError) {
      return jsonResponse({ error: error.message }, error.status, req);
    }
    console.error("[mark-attendance] Unexpected error:", error);
    return jsonResponse({ error: "Internal server error" }, 500, req);
  }
});
