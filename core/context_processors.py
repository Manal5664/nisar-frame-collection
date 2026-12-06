from core.models import StoreSettings
from catalog.models import Category
from cart.cart import Cart
from django.conf import settings as django_settings


def store_context(request):
    try:
        settings = StoreSettings.get_settings()
    except Exception:
        settings = None

    try:
        nav_categories = Category.objects.filter(is_active=True).order_by("ordering", "name")
    except Exception:
        nav_categories = []

    cart = Cart(request)
    cart_count = len(cart)
    cart_subtotal = cart.get_subtotal()

    return {
        "store_settings": settings,
        "nav_categories": nav_categories,
        "cart": cart,
        "cart_count": cart_count,
        "cart_subtotal": cart_subtotal,
        "currency_symbol": "Rs. ",
        "public_site_url": getattr(django_settings, "PUBLIC_SITE_URL", "").rstrip("/"),
        "search_indexing_enabled": getattr(django_settings, "SEARCH_INDEXING_ENABLED", False),
        "canonical_url": (
            f"{django_settings.PUBLIC_SITE_URL.rstrip('/')}{request.path}"
            if getattr(django_settings, "PUBLIC_SITE_URL", "") else request.build_absolute_uri(request.path)
        ),
    }
