"""Small, dependency-free security controls for production requests."""
import hashlib
import ipaddress

from django.conf import settings
from django.core.cache import cache
from django.http import HttpResponse


class SecurityHeadersMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        policy = getattr(settings, "CSP_REPORT_ONLY_POLICY", "")
        if policy:
            response.setdefault("Content-Security-Policy-Report-Only", policy)
        response.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        return response


class SensitivePostRateLimitMiddleware:
    """Best-effort per-host rate limits; also configure limits at the public proxy."""
    LIMITS = {
        "/account/login/": (10, 300),
        "/account/register/": (8, 3600),
        "/account/password-reset/": (5, 3600),
        "/admin/login/": (10, 300),
        "/admin-panel/login/": (10, 300),
        "/checkout/": (12, 60),
        "/calculate-shipping/": (60, 60),
    }

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if getattr(settings, "AUTH_RATE_LIMIT_ENABLED", False):
            rule = self.LIMITS.get(request.path) if request.method == "POST" else (
                self.LIMITS.get(request.path) if request.path == "/calculate-shipping/" and request.method == "GET" else None
            )
            if rule:
                limit, window = rule
                remote = request.META.get("REMOTE_ADDR", "unknown")
                if getattr(settings, "RATE_LIMIT_TRUST_PROXY_IP", False):
                    supplied = request.META.get("HTTP_X_REAL_IP", "")
                    try:
                        remote = str(ipaddress.ip_address(supplied))
                    except ValueError:
                        pass
                fingerprint = hashlib.sha256(
                    f"{settings.SECRET_KEY}:{request.path}:{remote}".encode("utf-8")
                ).hexdigest()
                key = f"sensitive-post:{fingerprint}"
                if not cache.add(key, 1, timeout=window):
                    try:
                        attempts = cache.incr(key)
                    except ValueError:
                        cache.set(key, 1, timeout=window)
                        attempts = 1
                    if attempts > limit:
                        response = HttpResponse(
                            "Too many attempts. Please wait and try again.", status=429,
                            content_type="text/plain; charset=utf-8",
                        )
                        response["Retry-After"] = str(window)
                        return response
        return self.get_response(request)
