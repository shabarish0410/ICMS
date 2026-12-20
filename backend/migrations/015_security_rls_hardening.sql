-- ============================================================================
-- Migration 015: Database Security, Token Revocation & Strict RLS Hardening
-- ============================================================================
-- ICMS enforces authentication and RBAC in the FastAPI backend and Supabase
-- Edge Functions using the Supabase service_role key (and custom HS256 JWTs).
-- Direct PostgREST / Realtime access using the anon or authenticated Supabase
-- role MUST be denied across all application tables.
-- ============================================================================

-- 1. Session invalidation timestamp on users (invalidates prior JWTs on password change/reset)
ALTER TABLE IF EXISTS public.users
    ADD COLUMN IF NOT EXISTS tokens_valid_after TIMESTAMPTZ;

-- 2. Persistent JWT revocation blocklist (survives backend restarts / multi-worker deployments)
CREATE TABLE IF NOT EXISTS public.revoked_tokens (
    jti         TEXT PRIMARY KEY,
    user_id     INTEGER REFERENCES public.users(id) ON DELETE CASCADE,
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires_at
    ON public.revoked_tokens(expires_at);

ALTER TABLE public.revoked_tokens ENABLE ROW LEVEL SECURITY;

-- 3. Drop legacy overly-permissive PUBLIC policies (where TO service_role was omitted)
DROP POLICY IF EXISTS "Service role can manage uniforms" ON public.uniforms;
DROP POLICY IF EXISTS "service_all_student_faces" ON public.student_faces;
DROP POLICY IF EXISTS "service_all_attendance_logs" ON public.attendance_logs;
DROP POLICY IF EXISTS "Allow read access to active sessions" ON public.attendance_sessions;
DROP POLICY IF EXISTS "Students can view own records" ON public.attendance_records;

-- 4. Enable RLS and revoke direct anon/authenticated PostgREST access across all ICMS tables
DO $$
DECLARE
    tbl TEXT;
    pol RECORD;
    target_tables TEXT[] := ARRAY[
        'roles',
        'users',
        'teams',
        'students',
        'team_members',
        'projects',
        'project_submissions',
        'dynamic_forms',
        'form_submissions',
        'weekly_reports',
        'announcements',
        'meetings',
        'meeting_invites',
        'events',
        'registrations',
        'student_achievements',
        'notifications',
        'activity_logs',
        'otp_verifications',
        'uniforms',
        'attendance',
        'attendance_sessions',
        'attendance_records',
        'attendance_logs',
        'student_faces',
        'biometric_credentials',
        'webauthn_challenges',
        'revoked_tokens',
        'equipment',
        'certificates'
    ];
BEGIN
    FOREACH tbl IN ARRAY target_tables LOOP
        IF to_regclass('public.' || tbl) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);

            -- Drop any pre-existing permissive policies targeting PUBLIC, anon, or authenticated
            FOR pol IN
                SELECT policyname
                FROM pg_policies
                WHERE schemaname = 'public'
                  AND tablename = tbl
                  AND (
                      roles::text[] @> ARRAY['public']
                      OR roles::text[] @> ARRAY['anon']
                      OR roles::text[] @> ARRAY['authenticated']
                  )
            LOOP
                EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tbl);
            END LOOP;

            -- Explicit service_role-only policy so Supabase Security Advisor stays clean
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', 'service_role_full_access', tbl);
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true);',
                'service_role_full_access',
                tbl
            );

            -- Defense in depth: revoke direct PostgREST table privileges from anon & authenticated
            EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated;', tbl);
        END IF;
    END LOOP;
END $$;

-- 5. Restrict match_face pgvector RPC (if present) strictly to service_role
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = 'match_face'
    ) THEN
        REVOKE ALL ON FUNCTION public.match_face(vector, double precision) FROM PUBLIC, anon, authenticated;
        GRANT EXECUTE ON FUNCTION public.match_face(vector, double precision) TO service_role;
    END IF;
EXCEPTION
    WHEN undefined_function THEN
        NULL;
END $$;
