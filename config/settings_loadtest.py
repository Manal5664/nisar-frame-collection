"""Isolated SQLite settings for synthetic load tests only; never points at live PG."""
import os
from pathlib import Path
from tempfile import gettempdir

from django.core.exceptions import ImproperlyConfigured

from .settings import *  # noqa: F403

_default_root = Path(gettempdir()) / "nisars-frame-loadtest-manual"
LOADTEST_ROOT = Path(os.environ.get("LOADTEST_ROOT", str(_default_root))).resolve()
if Path(gettempdir()).resolve() not in LOADTEST_ROOT.parents or not LOADTEST_ROOT.name.startswith("nisars-frame-loadtest-"):
    raise ImproperlyConfigured("Load tests must use an isolated nisars-frame-loadtest-* folder inside the system temp directory.")
LOADTEST_ROOT.mkdir(parents=True, exist_ok=True)
DEBUG = True
SECRET_KEY = "synthetic-load-test-only-not-a-production-secret-key"
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": str(LOADTEST_ROOT / "loadtest.sqlite3"),
        "OPTIONS": {"timeout": 30},
    }
}
MEDIA_ROOT = LOADTEST_ROOT / "media"
STATIC_ROOT = LOADTEST_ROOT / "staticfiles"
AUTH_PASSWORD_VALIDATORS = []
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
AUTH_RATE_LIMIT_ENABLED = False
SEARCH_INDEXING_ENABLED = False
PUBLIC_SITE_URL = ""
