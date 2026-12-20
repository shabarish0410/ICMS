import logging
from pathlib import Path
from app.core.config import settings

# Store audit logs inside backend/logs regardless of process working directory
BASE_DIR = Path(__file__).resolve().parent.parent.parent
LOG_DIR = BASE_DIR / "logs"
LOG_DIR.mkdir(parents=True, exist_ok=True)

audit_logger = logging.getLogger("sms_audit")
audit_logger.setLevel(logging.INFO)
if not audit_logger.handlers:
    handler = logging.FileHandler(LOG_DIR / "sms_audit.log", encoding="utf-8")
    formatter = logging.Formatter("%(asctime)s - %(levelname)s - %(message)s")
    handler.setFormatter(formatter)
    audit_logger.addHandler(handler)


def send_otp_sms(mobile: str, otp: str) -> bool:
    """
    Sends a 6-digit OTP to the registered mobile number.
    Supports disabled, mock (debug only), twilio, msg91, fast2sms, and aws_sns.
    Never logs or prints plaintext OTPs in production.
    """
    masked_mobile = f"{mobile[:3]}****{mobile[-3:]}" if len(mobile) >= 6 else "***"
    audit_logger.info(f"Initiated OTP delivery for mobile: {masked_mobile}")

    provider = (settings.SMS_PROVIDER or "disabled").strip().lower()
    message = f"Your Spark Innovation Center OTP is: {otp}. Valid for 5 minutes."

    if provider == "twilio":
        try:
            from twilio.rest import Client

            client = Client(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN)
            client.messages.create(
                body=message,
                from_=settings.TWILIO_FROM_NUMBER,
                to=mobile,
            )
            audit_logger.info(f"OTP sent via Twilio to {masked_mobile}")
            return True
        except Exception as e:
            audit_logger.error(f"Twilio SMS failed for {masked_mobile}: {type(e).__name__}")
            return False

    elif provider == "msg91":
        try:
            import requests

            url = "https://api.msg91.com/api/v5/otp"
            params = {
                "template_id": settings.MSG91_TEMPLATE_ID,
                "mobile": mobile,
                "authkey": settings.MSG91_AUTH_KEY,
                "otp": otp,
            }
            res = requests.post(url, json=params, timeout=10)
            if res.status_code == 200:
                audit_logger.info(f"OTP sent via MSG91 to {masked_mobile}")
                return True
            audit_logger.error(f"MSG91 SMS failed for {masked_mobile}: HTTP {res.status_code}")
            return False
        except Exception as e:
            audit_logger.error(f"MSG91 SMS error for {masked_mobile}: {type(e).__name__}")
            return False

    elif provider == "fast2sms":
        try:
            import requests

            url = "https://www.fast2sms.com/dev/bulkV2"
            headers = {
                "authorization": settings.FAST2SMS_API_KEY,
                "Content-Type": "application/json",
            }
            payload = {
                "route": "otp",
                "variables_values": otp,
                "numbers": mobile,
            }
            res = requests.post(url, json=payload, headers=headers, timeout=10)
            if res.status_code == 200 and res.json().get("return"):
                audit_logger.info(f"OTP sent via Fast2SMS to {masked_mobile}")
                return True
            audit_logger.error(f"Fast2SMS SMS failed for {masked_mobile}: HTTP {res.status_code}")
            return False
        except Exception as e:
            audit_logger.error(f"Fast2SMS SMS error for {masked_mobile}: {type(e).__name__}")
            return False

    elif provider == "aws_sns":
        try:
            import boto3

            client = boto3.client(
                "sns",
                aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
                aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
                region_name=settings.AWS_REGION,
            )
            client.publish(PhoneNumber=mobile, Message=message)
            audit_logger.info(f"OTP sent via AWS SNS to {masked_mobile}")
            return True
        except Exception as e:
            audit_logger.error(f"AWS SNS SMS failed for {masked_mobile}: {type(e).__name__}")
            return False

    elif provider == "mock" and settings.DEBUG:
        if settings.ENABLE_DEMO_OTP:
            audit_logger.info(f"OTP logged via Debug Mock SMS for {masked_mobile}")
        return True

    audit_logger.warning(f"SMS delivery unavailable (SMS_PROVIDER={provider}) for {masked_mobile}")
    return False
