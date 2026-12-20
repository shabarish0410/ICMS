import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import {
  ADMIN_ROLES,
  HttpError,
  STAFF_ROLES,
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
    const user = await verifyICMSJWT(req);
    if (!STAFF_ROLES.has(user.role)) {
      throw new HttpError("Unauthorized", 403);
    }

    const url = new URL(req.url);
    const sessionId = url.searchParams.get("session_id") ?? "";
    if (!UUID_RE.test(sessionId)) {
      throw new HttpError("Valid session_id parameter is required", 400);
    }

    const supabase = getServiceClient();

    const { data: session, error: getError } = await supabase
      .from("attendance_sessions")
      .select("faculty_id")
      .eq("id", sessionId)
      .maybeSingle();

    if (getError) {
      console.error("[get-attendance-records] Lookup error:", getError.message);
      throw new HttpError("Failed to look up session", 500);
    }
    if (!session) {
      throw new HttpError("Session not found", 404);
    }

    if (!ADMIN_ROLES.has(user.role) && session.faculty_id !== user.id) {
      throw new HttpError("Unauthorized to view this session", 403);
    }

    const { data, error } = await supabase
      .from("attendance_records")
      .select(
        "id, session_id, student_id, student_name, student_identifier, marked_at, device_id",
      )
      .eq("session_id", sessionId)
      .order("marked_at", { ascending: false });

    if (error) {
      console.error("[get-attendance-records] Query error:", error.message);
      throw new HttpError("Failed to fetch attendance records", 500);
    }

    return jsonResponse(data ?? [], 200, req);
  } catch (error: unknown) {
    if (error instanceof HttpError) {
      return jsonResponse({ error: error.message }, error.status, req);
    }
    console.error("[get-attendance-records] Unexpected error:", error);
    return jsonResponse({ error: "Internal server error" }, 500, req);
  }
});
