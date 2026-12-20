import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import {
  HttpError,
  STAFF_ROLES,
  getServiceClient,
  handleCorsPreflight,
  jsonResponse,
  verifyICMSJWT,
} from "../_shared/auth.ts";

serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, req);
  }

  try {
    const user = await verifyICMSJWT(req);
    if (!STAFF_ROLES.has(user.role)) {
      throw new HttpError("Unauthorized", 403);
    }

    const body = await req.json();
    const subjectName =
      typeof body.subject_name === "string" ? body.subject_name.trim() : "";
    const section =
      typeof body.section === "string" && body.section.trim()
        ? body.section.trim().slice(0, 50)
        : null;
    const durationMinutes = Number(body.duration_minutes ?? 15);

    if (!subjectName || subjectName.length > 150) {
      throw new HttpError("Invalid subject_name", 400);
    }
    if (
      !Number.isInteger(durationMinutes) ||
      durationMinutes < 1 ||
      durationMinutes > 480
    ) {
      throw new HttpError(
        "duration_minutes must be an integer between 1 and 480",
        400,
      );
    }

    let gpsLat: number | null = null;
    let gpsLng: number | null = null;
    let gpsRadius: number | null = null;

    if (
      body.gps_latitude !== undefined &&
      body.gps_latitude !== null &&
      body.gps_longitude !== undefined &&
      body.gps_longitude !== null
    ) {
      gpsLat = Number(body.gps_latitude);
      gpsLng = Number(body.gps_longitude);
      gpsRadius =
        body.gps_radius !== undefined && body.gps_radius !== null
          ? Number(body.gps_radius)
          : 100;

      if (
        !Number.isFinite(gpsLat) ||
        gpsLat < -90 ||
        gpsLat > 90 ||
        !Number.isFinite(gpsLng) ||
        gpsLng < -180 ||
        gpsLng > 180 ||
        !Number.isFinite(gpsRadius) ||
        gpsRadius < 5 ||
        gpsRadius > 5000
      ) {
        throw new HttpError("Invalid GPS coordinates or radius", 400);
      }
    }

    const supabase = getServiceClient();
    const expiresAt = new Date(
      Date.now() + durationMinutes * 60000,
    ).toISOString();

    const { data, error } = await supabase
      .from("attendance_sessions")
      .insert({
        subject_name: subjectName,
        section,
        faculty_id: user.id,
        expires_at: expiresAt,
        is_active: true,
        gps_latitude: gpsLat,
        gps_longitude: gpsLng,
        gps_radius: gpsRadius,
      })
      .select()
      .single();

    if (error) {
      console.error("[create-session] DB error:", error.message);
      throw new HttpError("Failed to create attendance session", 500);
    }

    return jsonResponse(data, 200, req);
  } catch (error: unknown) {
    if (error instanceof HttpError) {
      return jsonResponse({ error: error.message }, error.status, req);
    }
    console.error("[create-session] Unexpected error:", error);
    return jsonResponse({ error: "Internal server error" }, 500, req);
  }
});
