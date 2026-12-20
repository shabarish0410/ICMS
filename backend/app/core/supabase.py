import logging
from supabase import create_client
from app.core.config import settings

logger = logging.getLogger("icms.supabase")

SUPABASE_URL = settings.SUPABASE_URL.strip()
SUPABASE_SERVICE_KEY = settings.SUPABASE_SERVICE_KEY.strip()

if not SUPABASE_URL or not SUPABASE_SERVICE_KEY:
    logger.warning(
        "Supabase configuration is missing. Ensure backend/.env contains SUPABASE_URL and SUPABASE_SERVICE_KEY."
    )
    supabase = None
else:
    # The backend uses the Service Role Key strictly server-side to enforce app RBAC and bypass public RLS
    supabase = create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)


def get_supabase():
    if supabase is None:
        raise RuntimeError(
            "Supabase client is not initialized because environment variables are missing."
        )
    return supabase
