"""Production overrides. Keep the local settings module for development."""
import os
from pathlib import Path
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

from .settings import *  # noqa: F403


DEBUG = False
ALLOWED_HOSTS = [host.strip() for host in os.getenv("ALLOWED_HOSTS", "").split(",") if host.strip()]
if not ALLOWED_HOSTS or any("*" in host for host in ALLOWED_HOSTS):
    raise ImproperlyConfigured("Production ALLOWED_HOSTS must list explicit hostnames.")

CSRF_TRUSTED_ORIGINS = [
    origin.strip() for origin in os.getenv("CSRF_TRUSTED_ORIGINS", "").split(",") if origin.strip()
]
if not CSRF_TRUSTED_ORIGINS:
    raise ImproperlyConfigured("Set CSRF_TRUSTED_ORIGINS to the site's HTTPS origins.")
if not os.getenv("SECRET_KEY") or len(os.environ["SECRET_KEY"]) < 50:
    raise ImproperlyConfigured("Production SECRET_KEY must be a private random value of at least 50 characters.")
if DATABASES["default"]["ENGINE"] != "django.db.backends.postgresql":  # noqa: F405
    raise ImproperlyConfigured("Production must use PostgreSQL.")
if not all(DATABASES["default"].get(key) for key in ("NAME", "USER", "PASSWORD", "HOST")):  # noqa: F405
    raise ImproperlyConfigured("Set the PostgreSQL database name, user, password and host in the environment.")
PUBLIC_SITE_URL = os.getenv("PUBLIC_SITE_URL", "").rstrip("/")
if not PUBLIC_SITE_URL.startswith("https://"):
    raise ImproperlyConfigured("Set PUBLIC_SITE_URL to the verified https:// custom domain.")

SECURE_SSL_REDIRECT = os.getenv("SECURE_SSL_REDIRECT", "True").lower() in {"true", "1", "yes"}
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https") if os.getenv("TRUST_PROXY_SSL_HEADER", "False").lower() in {"true", "1", "yes"} else None
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
X_FRAME_OPTIONS = "DENY"
SECURE_HSTS_SECONDS = max(0, int(os.getenv("SECURE_HSTS_SECONDS", "0")))
SECURE_HSTS_INCLUDE_SUBDOMAINS = os.getenv("SECURE_HSTS_INCLUDE_SUBDOMAINS", "False").lower() in {"true", "1", "yes"}
SECURE_HSTS_PRELOAD = os.getenv("SECURE_HSTS_PRELOAD", "False").lower() in {"true", "1", "yes"}
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"

SESSION_SAVE_EVERY_REQUEST = False
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 12}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

DATABASES["default"]["CONN_MAX_AGE"] = int(os.getenv("DB_CONN_MAX_AGE", "60"))  # noqa: F405
DATABASES["default"]["CONN_HEALTH_CHECKS"] = True  # noqa: F405
DATABASES["default"].setdefault("OPTIONS", {})["connect_timeout"] = int(os.getenv("DB_CONNECT_TIMEOUT", "5"))  # noqa: F405

# This file cache is local-host only. Multi-host deployments should set a shared
# Django cache backend; the reverse proxy must also enforce equivalent rate limits.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.filebased.FileBasedCache",
        "LOCATION": os.getenv("CACHE_DIRECTORY", str(BASE_DIR / "runtime_cache")),  # noqa: F405
        "TIMEOUT": 300,
        "OPTIONS": {"MAX_ENTRIES": 20000},
    }
}
AUTH_RATE_LIMIT_ENABLED = True
# Enable only when the reverse proxy overwrites X-Real-IP with the validated client IP.
RATE_LIMIT_TRUST_PROXY_IP = os.getenv("RATE_LIMIT_TRUST_PROXY_IP", "False").lower() in {"true", "1", "yes"}

# Permit only configured same-origin hosts and explicitly configured asset CDN origins.
STATIC_URL = os.getenv("STATIC_URL", "/static/")
MEDIA_URL = os.getenv("MEDIA_URL", "/media/")
def _configured_origin(url):
    parsed = urlsplit(url)
    return f"{parsed.scheme}://{parsed.netloc}" if parsed.scheme in {"http", "https"} and parsed.netloc else ""

_asset_origins = " ".join(filter(None, {_configured_origin(STATIC_URL), _configured_origin(MEDIA_URL)}))

# Keep report-only until reports from the deployed pages have been reviewed.
# Alpine expressions need inline/eval allowances; other assets are served locally.
CSP_REPORT_ONLY_POLICY = (
    "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; "
    f"img-src 'self' data: {_asset_origins}; font-src 'self' data: https://fonts.gstatic.com; "
    f"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com {_asset_origins}; "
    f"script-src 'self' 'unsafe-inline' 'unsafe-eval' {_asset_origins}; "
    "frame-src https://www.google.com; connect-src 'self'; form-action 'self'"
)
MIDDLEWARE.insert(1, "core.security_middleware.SecurityHeadersMiddleware")  # noqa: F405
MIDDLEWARE.insert(2, "core.security_middleware.SensitivePostRateLimitMiddleware")  # noqa: F405

PUBLIC_SITE_URL = os.getenv("PUBLIC_SITE_URL", "").rstrip("/")
SEARCH_INDEXING_ENABLED = bool(PUBLIC_SITE_URL) and os.getenv("SEARCH_INDEXING_ENABLED", "False").lower() in {"true", "1", "yes"}
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.ManifestStaticFilesStorage"},
}
STATIC_ROOT = Path(os.getenv("STATIC_ROOT", str(BASE_DIR / "staticfiles")))  # noqa: F405
MEDIA_ROOT = Path(os.getenv("MEDIA_ROOT", str(BASE_DIR / "media")))  # noqa: F405
