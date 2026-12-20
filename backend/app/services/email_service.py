import logging
import requests
from app.core.config import settings

logger = logging.getLogger("icms.email")


def send_email(to_email: str, subject: str, html: str) -> bool:
    """
    Send an email using the Brevo (Sendinblue) HTTP API.
    This completely bypasses any outbound SMTP firewalls on Render.
    """
    api_key = (settings.BREVO_API_KEY or "").strip()
    from_email = (settings.FROM_EMAIL or "").strip()

    if not api_key or not from_email:
        logger.warning("Brevo email skipped: BREVO_API_KEY or FROM_EMAIL is not configured.")
        return False

    url = "https://api.brevo.com/v3/smtp/email"
    headers = {
        "accept": "application/json",
        "api-key": api_key,
        "content-type": "application/json",
    }
    payload = {
        "sender": {
            "name": "Spark Innovation Center",
            "email": from_email,
        },
        "to": [{"email": to_email}],
        "subject": subject,
        "htmlContent": html,
    }

    try:
        logger.info("Attempting to send Brevo HTTP email.")
        response = requests.post(url, json=payload, headers=headers, timeout=10)

        if response.status_code in (200, 201, 202):
            logger.info("Email sent successfully via Brevo.")
            return True
        else:
            logger.warning("Brevo API returned HTTP %s", response.status_code)
            return False

    except Exception as e:
        logger.warning("Brevo email error: %s", type(e).__name__)
        return False
