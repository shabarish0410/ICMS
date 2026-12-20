import { verify } from "https://deno.land/x/djwt@v3.0.1/mod.ts";
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export { getCorsHeaders, handleCorsPreflight, jsonResponse } from "./cors.ts";

export const ADMIN_ROLES = new Set(["admin", "super_admin"]);
export const STAFF_ROLES = new Set(["admin", "super_admin", "faculty"]);
export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export interface AuthenticatedUser {
  id: number;
  role: string;
  ic_number: string | null;
  full_name: string | null;
}

export function getServiceClient(): SupabaseClient {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !supabaseServiceKey) {
    throw new HttpError("Supabase service configuration error", 500);
  }
  return createClient(supabaseUrl, supabaseServiceKey);
}

function getJwtSecret(): string {
  const secret =
    Deno.env.get("JWT_SECRET_KEY") ?? Deno.env.get("SECRET_KEY") ?? "";
  if (
    !secret ||
    secret.length < 32 ||
    secret.startsWith("your-super-secret")
  ) {
    throw new HttpError("Server authentication configuration error", 500);
  }
  return secret;
}

function extractBearerToken(req: Request): string {
  const xIcmsToken = req.headers.get("x-icms-token")?.trim();
  if (xIcmsToken) {
    if (xIcmsToken.startsWith("Bearer ")) {
      return xIcmsToken.slice(7).trim();
    }
    return xIcmsToken;
  }

  const authHeader = req.headers.get("Authorization")?.trim() ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    throw new HttpError("Missing or invalid authorization header", 401);
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new HttpError("Missing authentication token", 401);
  }
  return token;
}

export async function verifyICMSJWT(
  req: Request,
): Promise<AuthenticatedUser> {
  const token = extractBearerToken(req);
  const jwtSecret = getJwtSecret();

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(jwtSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );

  let payload: Record<string, unknown>;
  try {
    payload = (await verify(token, key)) as Record<string, unknown>;
  } catch {
    throw new HttpError("Invalid or expired authentication token", 401);
  }

  if (payload.type !== "access") {
    throw new HttpError("Invalid token type", 401);
  }

  const userId = Number(payload.sub);
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new HttpError("Invalid token subject", 401);
  }

  const supabase = getServiceClient();

  // Check revocation list if jti is present (migration 015+)
  if (typeof payload.jti === "string" && payload.jti.length > 0) {
    try {
      const { data: revoked, error: revErr } = await supabase
        .from("revoked_tokens")
        .select("jti")
        .eq("jti", payload.jti)
        .maybeSingle();
      if (!revErr && revoked) {
        throw new HttpError("Token has been revoked", 401);
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
    }
  }

  let dbUser: Record<string, any> | null = null;
  let userErr: { message?: string; code?: string } | null = null;

  const primaryRes = await supabase
    .from("users")
    .select(
      "id, ic_number, full_name, is_active, tokens_valid_after, role:roles(name)",
    )
    .eq("id", userId)
    .maybeSingle();

  if (
    primaryRes.error &&
    primaryRes.error.message?.includes("tokens_valid_after")
  ) {
    const fallbackRes = await supabase
      .from("users")
      .select("id, ic_number, full_name, is_active, role:roles(name)")
      .eq("id", userId)
      .maybeSingle();
    dbUser = fallbackRes.data;
    userErr = fallbackRes.error;
  } else {
    dbUser = primaryRes.data;
    userErr = primaryRes.error;
  }

  if (userErr) {
    throw new HttpError("Failed to verify user status", 500);
  }
  if (!dbUser || dbUser.is_active !== true) {
    throw new HttpError("User account is inactive or not found", 401);
  }

  if (dbUser.tokens_valid_after) {
    const validAfterSec = Math.floor(
      new Date(dbUser.tokens_valid_after).getTime() / 1000,
    );
    const tokenIat = Number(payload.iat);
    if (!Number.isFinite(tokenIat) || tokenIat < validAfterSec) {
      throw new HttpError("Session invalidated; please log in again", 401);
    }
  }

  const roleObj = Array.isArray(dbUser.role) ? dbUser.role[0] : dbUser.role;
  const roleName = String(
    roleObj?.name ?? payload.role ?? "",
  ).toLowerCase();

  return {
    id: dbUser.id,
    role: roleName,
    ic_number: dbUser.ic_number ?? null,
    full_name: dbUser.full_name ?? null,
  };
}

export function getWebAuthnConfig(req: Request): {
  rpId: string;
  allowedOrigins: string[];
} {
  const configuredRpId = Deno.env.get("WEBAUTHN_RP_ID")?.trim();
  const configuredOrigins = (Deno.env.get("WEBAUTHN_ORIGIN") ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  const reqOrigin = req.headers.get("Origin")?.trim().replace(/\/+$/, "") ?? "";
  const isLocalReq =
    reqOrigin === "http://localhost:3000" ||
    reqOrigin === "http://127.0.0.1:3000";

  if (!configuredRpId || configuredOrigins.length === 0) {
    const isProd = Deno.env.get("ENVIRONMENT") === "production";
    if (!isProd && (!reqOrigin || isLocalReq)) {
      return {
        rpId: configuredRpId || "localhost",
        allowedOrigins:
          configuredOrigins.length > 0
            ? configuredOrigins
            : ["http://localhost:3000", "http://127.0.0.1:3000"],
      };
    }
    throw new HttpError(
      "WebAuthn server configuration missing (WEBAUTHN_RP_ID / WEBAUTHN_ORIGIN)",
      500,
    );
  }

  return {
    rpId: configuredRpId,
    allowedOrigins: configuredOrigins,
  };
}
