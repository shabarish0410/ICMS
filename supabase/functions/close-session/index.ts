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

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, req);
  }

  try {
    const user = await verifyICMSJWT(req);
    if (!STAFF_ROLES.has(user.role)) {
      throw new HttpError("Unauthorized", 403);
    }

    const { session_id } = await req.json();
    if (typeof session_id !== "string" || !UUID_RE.test(session_id)) {
      throw new HttpError("Valid session_id is required", 400);
    }

    const supabase = getServiceClient();

    const { data: session, error: getError } = await supabase
      .from("attendance_sessions")
      .select("faculty_id")
      .eq("id", session_id)
      .maybeSingle();

    if (getError) {
      console.error("[close-session] Lookup error:", getError.message);
      throw new HttpError("Failed to look up session", 500);
    }
    if (!session) {
      throw new HttpError("Session not found", 404);
    }

    if (!ADMIN_ROLES.has(user.role) && session.faculty_id !== user.id) {
      throw new HttpError("Unauthorized to close this session", 403);
    }

    const { data, error } = await supabase
      .from("attendance_sessions")
      .update({ is_active: false })
      .eq("id", session_id)
      .select()
      .single();

    if (error) {
      console.error("[close-session] Update error:", error.message);
      throw new HttpError("Failed to close session", 500);
    }

    return jsonResponse(data, 200, req);
  } catch (error: unknown) {
    if (error instanceof HttpError) {
      return jsonResponse({ error: error.message }, error.status, req);
    }
    console.error("[close-session] Unexpected error:", error);
    return jsonResponse({ error: "Internal server error" }, 500, req);
  }
});
