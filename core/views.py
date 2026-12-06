from django.shortcuts import render, redirect, get_object_or_404
from django.http import HttpResponse
from django.conf import settings as django_settings
from django.core.files.storage import default_storage
from django.contrib.staticfiles.finders import find
from django.templatetags.static import static
from django.db.models import OuterRef, Subquery
from django.contrib import messages
from catalog.models import Category, Product, ProductImage
from core.models import StoreSettings
from orders.models import Order


def home(request):
    settings = StoreSettings.get_settings()
    category_product_images = ProductImage.objects.filter(
        product__category_id=OuterRef("pk"),
        product__is_active=True,
    ).order_by(
        "-product__is_featured", "-product__is_best_seller", "-product__created_at",
        "-is_primary", "ordering", "pk",
    )
    homepage_categories = Category.objects.filter(is_active=True).annotate(
        homepage_product_image=Subquery(category_product_images.values("image")[:1]),
    ).order_by("-is_featured", "ordering", "name")
    for category in homepage_categories:
        if category.image:
            category.homepage_image_url = category.image.url
        elif category.homepage_product_image:
            category.homepage_image_url = default_storage.url(category.homepage_product_image)
        else:
            category.homepage_image_url = static("images/gallery-wall-hero.webp")
        category.homepage_image_alt = category.name

    featured_frames = Product.objects.filter(
        is_active=True, product_type="FRAME", is_featured=True
    ).select_related("category").prefetch_related("images")[:8]

    if not featured_frames.exists():
        featured_frames = Product.objects.filter(
            is_active=True, product_type="FRAME"
        ).select_related("category").prefetch_related("images")[:8]

    featured_mirrors = Product.objects.filter(
        is_active=True, product_type="MIRROR", is_featured=True
    ).select_related("category").prefetch_related("images")[:8]

    if not featured_mirrors.exists():
        featured_mirrors = Product.objects.filter(
            is_active=True, product_type="MIRROR"
        ).select_related("category").prefetch_related("images")[:8]

    new_arrivals = Product.objects.filter(
        is_active=True, is_new_arrival=True
    ).select_related("category").prefetch_related("images")[:8]

    best_sellers = Product.objects.filter(
        is_active=True, is_best_seller=True
    ).select_related("category").prefetch_related("images")[:8]

    hero_product = Product.objects.filter(
        is_active=True, images__isnull=False
    ).select_related("category").prefetch_related("images").order_by(
        "-is_featured", "-is_best_seller", "-created_at", "pk"
    ).distinct().first()

    # Only publish sources that exist in the static files tree. This keeps an
    # unconfigured deployment on the photographic poster without broken URLs.
    hero_video_candidates = (
        ("video/hero-mobile.mp4", "video/mp4", "(max-width: 767px)"),
        ("video/hero-desktop.webm", "video/webm", "(min-width: 768px)"),
        ("video/hero-desktop.mp4", "video/mp4", "(min-width: 768px)"),
    )
    hero_video_sources = [
        {"url": static(path), "type": content_type, "media": media}
        for path, content_type, media in hero_video_candidates
        if find(path)
    ]

    context = {
        "settings": settings,
        "store_settings": settings,
        "homepage_categories": homepage_categories,
        "featured_frames": featured_frames,
        "featured_mirrors": featured_mirrors,
        "new_arrivals": new_arrivals,
        "best_sellers": best_sellers,
        "hero_product": hero_product,
        "hero_video_sources": hero_video_sources,
    }
    return render(request, "core/home.html", context)


def about(request):
    return render(request, "core/about.html")


def contact(request):
    if request.method == "POST":
        name = request.POST.get("name")
        phone = request.POST.get("phone")
        message = request.POST.get("message")
        messages.success(request, f"Thank you, {name}! Your message has been received. Our team will get back to you shortly.")
        return redirect("core:contact")
    return render(request, "core/contact.html")


def faq(request):
    return render(request, "core/faq.html")


def track_order(request):
    order = None
    searched = False
    error_message = None

    if request.method == "GET" and ("order_number" in request.GET or "contact" in request.GET):
        searched = True
        order_number = request.GET.get("order_number", "").strip().upper()
        contact = request.GET.get("contact", "").strip()

        if not order_number or not contact:
            error_message = "Please enter both your Order Number and registered Phone Number or Email."
        else:
            try:
                # Must match Order Number AND either phone or email for privacy security
                order_qs = Order.objects.filter(order_number__iexact=order_number)
                order = order_qs.filter(
                    phone_number__icontains=contact
                ).first() or order_qs.filter(
                    email__iexact=contact
                ).first()

                if not order:
                    error_message = "No matching order found. Please verify your order number and contact detail."
            except Exception:
                error_message = "An error occurred while tracking your order. Please try again."

    context = {
        "order": order,
        "searched": searched,
        "error_message": error_message,
    }
    return render(request, "core/track_order.html", context)


def shipping_policy(request):
    return render(request, "core/shipping_policy.html")


def return_policy(request):
    return render(request, "core/return_policy.html")


def privacy_policy(request):
    return render(request, "core/privacy_policy.html")


def terms(request):
    return render(request, "core/terms.html")


def robots_txt(request):
    if not getattr(django_settings, "SEARCH_INDEXING_ENABLED", False):
        return HttpResponse("User-agent: *\nDisallow: /\n", content_type="text/plain")
    lines = [
        "User-agent: *",
        "Disallow: /admin/",
        "Disallow: /admin-panel/",
        "Disallow: /cart/",
        "Disallow: /checkout/",
        "Disallow: /account/",
        "Disallow: /order/",
        "Disallow: /login/",
        "Disallow: /register/",
        "Disallow: /reset-password/",
        "Allow: /",
        f"Sitemap: {getattr(django_settings, 'PUBLIC_SITE_URL', '').rstrip('/')}/sitemap.xml",
    ]
    return HttpResponse("\n".join(lines), content_type="text/plain")


def custom_404(request, exception=None):
    return render(request, "core/404.html", status=404)


def custom_500(request):
    return render(request, "core/500.html", status=500)
