import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import {
  HttpError,
  UUID_RE,
  getServiceClient,
  handleCorsPreflight,
  jsonResponse,
  verifyICMSJWT,
} from "../_shared/auth.ts";

serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "GET") {
    return jsonResponse({ error: "Method not allowed" }, 405, req);
  }

  try {
    await verifyICMSJWT(req);

    const url = new URL(req.url);
    const sessionId = url.searchParams.get("session_id") ?? "";
    if (!UUID_RE.test(sessionId)) {
      throw new HttpError("Valid session_id parameter is required", 400);
    }

    const supabase = getServiceClient();

    // Never expose exact gps_latitude / gps_longitude / faculty_id to callers
    const { data, error } = await supabase
      .from("attendance_sessions")
      .select("id, subject_name, section, created_at, is_active, expires_at, gps_radius, gps_latitude, gps_longitude")
      .eq("id", sessionId)
      .maybeSingle();

    if (error) {
      console.error("[get-session] Lookup error:", error.message);
      throw new HttpError("Failed to look up session", 500);
    }
    if (!data) {
      throw new HttpError("Session not found", 404);
    }

    const gpsEnabled =
      data.gps_latitude !== null &&
      data.gps_longitude !== null &&
      data.gps_radius !== null;

    return jsonResponse(
      {
        id: data.id,
        subject_name: data.subject_name,
        section: data.section,
        created_at: data.created_at,
        is_active: data.is_active,
        expires_at: data.expires_at,
        gps_radius: data.gps_radius,
        gps_enabled: gpsEnabled,
      },
      200,
      req,
    );
  } catch (error: unknown) {
    if (error instanceof HttpError) {
      return jsonResponse({ error: error.message }, error.status, req);
    }
    console.error("[get-session] Unexpected error:", error);
    return jsonResponse({ error: "Internal server error" }, 500, req);
  }
});
