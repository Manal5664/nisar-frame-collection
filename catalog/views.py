from django.shortcuts import render, get_object_or_404
from django.core.paginator import Paginator, EmptyPage, PageNotAnInteger
from django.db.models import Q
from django.conf import settings
from .models import Category, Product
from core.models import StoreSettings


def product_list(request, product_type_filter=None):
    """
    Versatile product listing view handling /shop/, /frames/, and /mirrors/.
    Supports multi-attribute filtering, sorting, and pagination.
    """
    queryset = Product.objects.filter(is_active=True).select_related("category").prefetch_related("images")

    # If scoped by endpoint (e.g. /frames/ or /mirrors/)
    if product_type_filter:
        queryset = queryset.filter(product_type=product_type_filter)

    # 1. Product Type filter from GET parameter (for /shop/)
    selected_type = request.GET.get("type")
    if selected_type and not product_type_filter:
        queryset = queryset.filter(product_type=selected_type.upper())

    # 2. Category filter
    selected_category_slug = request.GET.get("category")
    selected_category = None
    if selected_category_slug:
        selected_category = Category.objects.filter(slug=selected_category_slug).first()
        if selected_category:
            queryset = queryset.filter(category=selected_category)

    # 3. Shape filter
    selected_shape = request.GET.get("shape")
    if selected_shape:
        queryset = queryset.filter(shape__iexact=selected_shape)

    # 4. Material filter
    selected_material = request.GET.get("material")
    if selected_material:
        queryset = queryset.filter(material__icontains=selected_material)

    # 5. Color filter
    selected_color = request.GET.get("color")
    if selected_color:
        queryset = queryset.filter(color__icontains=selected_color)

    # 6. Orientation filter (for frames)
    selected_orientation = request.GET.get("orientation")
    if selected_orientation:
        queryset = queryset.filter(orientation__iexact=selected_orientation)

    # 7. Price range filter
    min_price = request.GET.get("min_price")
    max_price = request.GET.get("max_price")
    if min_price:
        try:
            queryset = queryset.filter(regular_price__gte=float(min_price))
        except ValueError:
            pass
    if max_price:
        try:
            queryset = queryset.filter(regular_price__lte=float(max_price))
        except ValueError:
            pass

    # 8. Availability filter
    availability = request.GET.get("availability")
    if availability == "in_stock":
        queryset = queryset.filter(stock_quantity__gt=0)

    # 9. Sorting
    sort = request.GET.get("sort", "featured")
    if sort == "newest":
        queryset = queryset.order_by("-created_at")
    elif sort == "price_asc":
        queryset = queryset.order_by("regular_price")
    elif sort == "price_desc":
        queryset = queryset.order_by("-regular_price")
    elif sort == "bestseller":
        queryset = queryset.order_by("-is_best_seller", "-created_at")
    else:  # featured
        queryset = queryset.order_by("-is_featured", "-is_best_seller", "-created_at")

    # Distinct attributes for filter options
    categories = Category.objects.filter(is_active=True).order_by("name")
    
    # Available materials and shapes in catalog
    available_materials = (
        Product.objects.filter(is_active=True)
        .exclude(material="")
        .values_list("material", flat=True)
        .distinct()[:10]
    )
    available_shapes = Product.SHAPES

    # Pagination
    paginator = Paginator(queryset, 12)
    page = request.GET.get("page", 1)
    try:
        products = paginator.page(page)
    except PageNotAnInteger:
        products = paginator.page(1)
    except EmptyPage:
        products = paginator.page(paginator.num_pages)

    # Determine Page Title and Breadcrumb Context
    if product_type_filter == "FRAME":
        page_title = "Handcrafted Frames & Wall Art"
        page_subtitle = "Preserve cherished memories with solid wood and architectural metal framing."
        active_tab = "frames"
    elif product_type_filter == "MIRROR":
        page_title = "Architectural & Wall Mirrors"
        page_subtitle = "Illuminate and expand your living spaces with premium framed mirrors."
        active_tab = "mirrors"
    elif selected_category:
        page_title = selected_category.name
        page_subtitle = selected_category.description or "Explore our curated collection."
        active_tab = "shop"
    else:
        page_title = "All Products"
        page_subtitle = "Explore our complete range of bespoke frames and mirrors."
        active_tab = "shop"

    context = {
        "products": products,
        "total_count": paginator.count,
        "categories": categories,
        "available_materials": available_materials,
        "available_shapes": available_shapes,
        "selected_type": selected_type,
        "selected_category_slug": selected_category_slug,
        "selected_category": selected_category,
        "selected_shape": selected_shape,
        "selected_material": selected_material,
        "selected_color": selected_color,
        "selected_orientation": selected_orientation,
        "min_price": min_price,
        "max_price": max_price,
        "availability": availability,
        "sort": sort,
        "page_title": page_title,
        "page_subtitle": page_subtitle,
        "active_tab": active_tab,
        "product_type_filter": product_type_filter,
    }
    return render(request, "catalog/product_list.html", context)


def frames_list(request):
    return product_list(request, product_type_filter="FRAME")


def mirrors_list(request):
    return product_list(request, product_type_filter="MIRROR")


def category_detail(request, slug):
    category = get_object_or_404(Category, slug=slug, is_active=True)
    # Redirect into the standard product_list with the category parameter
    request.GET = request.GET.copy()
    request.GET["category"] = category.slug
    return product_list(request)


def product_detail(request, slug):
    product = get_object_or_404(
        Product.objects.select_related("category").prefetch_related("images"),
        slug=slug,
        is_active=True
    )

    # Related products from same category or product type
    related_products = (
        Product.objects.filter(is_active=True, category=product.category)
        .exclude(id=product.id)
        .prefetch_related("images")[:4]
    )
    if related_products.count() < 4:
        additional = (
            Product.objects.filter(is_active=True, product_type=product.product_type)
            .exclude(id__in=[product.id] + [p.id for p in related_products])
            .prefetch_related("images")[: 4 - related_products.count()]
        )
        related_products = list(related_products) + list(additional)

    settings = StoreSettings.get_settings()
    store_name = settings.store_name or "Nisar's Frame Collection"
    store_url = request.build_absolute_uri()
    whatsapp_msg = f"Salam {store_name}! I am inquiring about '{product.name}' (SKU: {product.sku}) listed at {product.price}. Link: {store_url}"
    clean_whatsapp = "".join(filter(str.isdigit, settings.whatsapp or "923012581283"))
    whatsapp_link = f"https://wa.me/{clean_whatsapp}?text={whatsapp_msg.replace(' ', '%20')}"

    context = {
        "product": product,
        "images": product.images.order_by("ordering", "pk"),
        "related_products": related_products,
        "whatsapp_link": whatsapp_link,
        "canonical_url": (
            f"{settings.PUBLIC_SITE_URL.rstrip('/')}{request.path}"
            if getattr(settings, "PUBLIC_SITE_URL", "") else request.build_absolute_uri(request.path)
        ),
    }
    return render(request, "catalog/product_detail.html", context)


def search(request):
    query = request.GET.get("q", "").strip()[:100]
    results = Product.objects.none()
    
    if query:
        results = Product.objects.filter(
            Q(name__icontains=query)
            | Q(sku__icontains=query)
            | Q(category__name__icontains=query)
            | Q(material__icontains=query)
            | Q(color__icontains=query)
            | Q(short_description__icontains=query)
            | Q(full_description__icontains=query),
            is_active=True,
        ).select_related("category").prefetch_related("images").distinct()

    paginator = Paginator(results, 12)
    page = request.GET.get("page", 1)
    try:
        products = paginator.page(page)
    except (PageNotAnInteger, EmptyPage):
        products = paginator.page(1)

    popular_products = Product.objects.filter(is_active=True, is_best_seller=True).select_related("category").prefetch_related("images")[:4]

    context = {
        "query": query,
        "products": products,
        "total_count": results.count(),
        "popular_products": popular_products,
    }
    return render(request, "catalog/search.html", context)
