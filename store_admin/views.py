from django.shortcuts import render, redirect, get_object_or_404
from django.contrib.admin.views.decorators import staff_member_required
from django.contrib.auth import authenticate, login, logout
from django.contrib import messages
from django.utils import timezone
from django.db.models import Sum, Count, Q
from django.core.paginator import Paginator
from catalog.models import Product, Category, ProductImage
from orders.models import Order, OrderItem, OrderStatusHistory
from core.models import StoreSettings, CityShippingRate
from accounts.models import CustomerProfile
from django.contrib.auth.models import User
from decimal import Decimal
from django.views.decorators.http import require_POST
from django.core.exceptions import ValidationError
from django.db import transaction
import logging
from catalog.image_uploads import validate_product_images


logger = logging.getLogger(__name__)


def _save_uploaded_product_images(product, uploaded_images):
    existing = list(product.images.order_by("ordering", "pk"))
    next_order = max((image.ordering for image in existing), default=-1) + 1
    has_primary = any(image.is_primary for image in existing)
    saved_files = []

    try:
        for offset, uploaded in enumerate(uploaded_images):
            image = ProductImage(
                product=product,
                is_primary=(not has_primary and offset == 0),
                ordering=next_order + offset,
            )
            image.image.save(uploaded.name, uploaded, save=False)
            saved_files.append((image.image.storage, image.image.name))
            image.save()
    except Exception:
        for storage, name in saved_files:
            storage.delete(name)
        raise

    return len(saved_files)


def _create_product_with_images(product_values, uploaded_images):
    with transaction.atomic():
        product = Product.objects.create(**product_values)
        image_count = _save_uploaded_product_images(product, uploaded_images)
    return product, image_count


def _update_product_with_images(product, uploaded_images):
    with transaction.atomic():
        product.save()
        return _save_uploaded_product_images(product, uploaded_images)


def admin_login(request):
    if request.user.is_authenticated and request.user.is_staff:
        return redirect("store_admin:dashboard")
    return redirect("accounts:login")


@require_POST
def admin_logout(request):
    logout(request)
    messages.info(request, "Staff session closed.")
    return redirect("store_admin:login")


@staff_member_required(login_url="store_admin:login")
def dashboard(request):
    today = timezone.now().date()
    
    total_orders = Order.objects.count()
    today_orders = Order.objects.filter(created_at__date=today).count()
    pending_orders = Order.objects.filter(status="PENDING").count()
    
    # Revenue from non-cancelled orders
    revenue = Order.objects.exclude(status="CANCELLED").aggregate(total=Sum("grand_total"))["total"] or Decimal("0.00")
    
    total_products = Product.objects.count()
    total_customers = User.objects.filter(is_staff=False).count()
    
    low_stock_products = Product.objects.filter(
        stock_quantity__lte=models_low_stock_expr()
    ).count()

    recent_orders = Order.objects.prefetch_related("items").order_by("-created_at")[:8]
    
    # Status distribution counts
    status_counts = {
        status_key: Order.objects.filter(status=status_key).count()
        for status_key, status_label in Order.STATUS_CHOICES
    }

    # Low stock alert items
    low_stock_alerts = Product.objects.filter(
        stock_quantity__lte=models_low_stock_expr()
    ).select_related("category")[:6]

    context = {
        "total_orders": total_orders,
        "today_orders": today_orders,
        "pending_orders": pending_orders,
        "revenue": revenue,
        "total_products": total_products,
        "total_customers": total_customers,
        "low_stock_products": low_stock_products,
        "recent_orders": recent_orders,
        "status_counts": status_counts,
        "low_stock_alerts": low_stock_alerts,
        "active_tab": "dashboard",
    }
    return render(request, "store_admin/dashboard.html", context)


def models_low_stock_expr():
    from django.db.models import F
    return F("low_stock_threshold")


# ==================== PRODUCT CRUD ====================

@staff_member_required(login_url="store_admin:login")
def product_list(request):
    queryset = Product.objects.select_related("category").prefetch_related("images").order_by("-created_at")

    search_query = request.GET.get("q", "").strip()
    if search_query:
        queryset = queryset.filter(
            Q(name__icontains=search_query)
            | Q(sku__icontains=search_query)
            | Q(category__name__icontains=search_query)
        )

    product_type = request.GET.get("type")
    if product_type:
        queryset = queryset.filter(product_type=product_type)

    category_id = request.GET.get("category")
    if category_id:
        queryset = queryset.filter(category_id=category_id)

    status = request.GET.get("status")
    if status == "active":
        queryset = queryset.filter(is_active=True)
    elif status == "draft":
        queryset = queryset.filter(is_active=False)

    paginator = Paginator(queryset, 15)
    page = request.GET.get("page", 1)
    products = paginator.get_page(page)

    categories = Category.objects.all().order_by("name")

    context = {
        "products": products,
        "categories": categories,
        "search_query": search_query,
        "selected_type": product_type,
        "selected_category": category_id,
        "selected_status": status,
        "active_tab": "products",
    }
    return render(request, "store_admin/product_list.html", context)


@staff_member_required(login_url="store_admin:login")
def product_create(request):
    categories = Category.objects.all().order_by("name")

    if request.method == "POST":
        try:
            uploaded_images = validate_product_images(request.FILES.getlist("images"))
        except ValidationError as exc:
            messages.error(request, " ".join(exc.messages))
            return redirect("store_admin:product_create")

        name = request.POST.get("name", "").strip()
        sku = request.POST.get("sku", "").strip()
        category_id = request.POST.get("category")
        product_type = request.POST.get("product_type", "FRAME")
        short_description = request.POST.get("short_description", "").strip()
        full_description = request.POST.get("full_description", "").strip()
        regular_price = request.POST.get("regular_price", "0")
        sale_price = request.POST.get("sale_price", "")
        material = request.POST.get("material", "").strip()
        color = request.POST.get("color", "").strip()
        size = request.POST.get("size", "").strip()
        shape = request.POST.get("shape", "rectangle")
        width = request.POST.get("width", "").strip()
        height = request.POST.get("height", "").strip()
        depth = request.POST.get("depth", "").strip()
        photo_size = request.POST.get("photo_size", "").strip()
        frame_width = request.POST.get("frame_width", "").strip()
        orientation = request.POST.get("orientation", "both")
        diameter = request.POST.get("diameter", "").strip()
        mounting_info = request.POST.get("mounting_info", "").strip()
        stock_quantity = int(request.POST.get("stock_quantity", 10))
        low_stock_threshold = int(request.POST.get("low_stock_threshold", 3))

        is_featured = request.POST.get("is_featured") == "on"
        is_best_seller = request.POST.get("is_best_seller") == "on"
        is_new_arrival = request.POST.get("is_new_arrival") == "on"
        is_active = request.POST.get("is_active") == "on"

        seo_title = request.POST.get("seo_title", "").strip()
        seo_description = request.POST.get("seo_description", "").strip()

        category = get_object_or_404(Category, id=category_id)

        sale_p = Decimal(sale_price) if sale_price else None

        product_values = {
            "name": name,
            "sku": sku,
            "category": category,
            "product_type": product_type,
            "short_description": short_description,
            "full_description": full_description,
            "regular_price": Decimal(regular_price),
            "sale_price": sale_p,
            "material": material,
            "color": color,
            "size": size,
            "shape": shape,
            "width": width,
            "height": height,
            "depth": depth,
            "photo_size": photo_size,
            "frame_width": frame_width,
            "orientation": orientation,
            "diameter": diameter,
            "mounting_info": mounting_info,
            "stock_quantity": stock_quantity,
            "low_stock_threshold": low_stock_threshold,
            "is_featured": is_featured,
            "is_best_seller": is_best_seller,
            "is_new_arrival": is_new_arrival,
            "is_active": is_active,
            "seo_title": seo_title,
            "seo_description": seo_description,
        }
        try:
            product, image_count = _create_product_with_images(product_values, uploaded_images)
        except Exception:
            logger.exception("Product creation failed, including image storage.")
            messages.error(request, "Product was not saved. Check its details and make sure every image is a valid JPEG, PNG, or WebP under 10 MB.")
            return redirect("store_admin:product_create")

        messages.success(request, f"Product '{product.name}' created successfully with {image_count} image(s).")
        return redirect("store_admin:product_list")

    context = {
        "categories": categories,
        "shapes": Product.SHAPES,
        "orientations": Product.ORIENTATIONS,
        "product_types": Product.PRODUCT_TYPES,
        "active_tab": "products",
    }
    return render(request, "store_admin/product_form.html", context)


@staff_member_required(login_url="store_admin:login")
def product_edit(request, product_id):
    product = get_object_or_404(Product.objects.prefetch_related("images"), id=product_id)
    categories = Category.objects.all().order_by("name")

    if request.method == "POST":
        try:
            uploaded_images = validate_product_images(request.FILES.getlist("images"))
        except ValidationError as exc:
            messages.error(request, " ".join(exc.messages))
            return redirect("store_admin:product_edit", product_id=product.id)

        product.name = request.POST.get("name", "").strip()
        sku_val = request.POST.get("sku", "").strip()
        if sku_val:
            product.sku = sku_val
        product.category = get_object_or_404(Category, id=request.POST.get("category"))
        product.product_type = request.POST.get("product_type", product.product_type)
        product.short_description = request.POST.get("short_description", "").strip()
        product.full_description = request.POST.get("full_description", "").strip()
        product.regular_price = Decimal(request.POST.get("regular_price", product.regular_price))
        sale_val = request.POST.get("sale_price", "").strip()
        product.sale_price = Decimal(sale_val) if sale_val else None

        product.material = request.POST.get("material", "").strip()
        product.color = request.POST.get("color", "").strip()
        product.size = request.POST.get("size", "").strip()
        product.shape = request.POST.get("shape", product.shape)
        product.width = request.POST.get("width", "").strip()
        product.height = request.POST.get("height", "").strip()
        product.depth = request.POST.get("depth", "").strip()
        product.photo_size = request.POST.get("photo_size", "").strip()
        product.frame_width = request.POST.get("frame_width", "").strip()
        product.orientation = request.POST.get("orientation", product.orientation)
        product.diameter = request.POST.get("diameter", "").strip()
        product.mounting_info = request.POST.get("mounting_info", "").strip()
        product.stock_quantity = int(request.POST.get("stock_quantity", product.stock_quantity))
        product.low_stock_threshold = int(request.POST.get("low_stock_threshold", product.low_stock_threshold))

        product.is_featured = request.POST.get("is_featured") == "on"
        product.is_best_seller = request.POST.get("is_best_seller") == "on"
        product.is_new_arrival = request.POST.get("is_new_arrival") == "on"
        product.is_active = request.POST.get("is_active") == "on"

        product.seo_title = request.POST.get("seo_title", "").strip()
        product.seo_description = request.POST.get("seo_description", "").strip()

        try:
            image_count = _update_product_with_images(product, uploaded_images)
        except Exception:
            logger.exception("Product update failed, including image storage.")
            messages.error(request, "Product changes were not saved. Check its details and make sure every image is a valid JPEG, PNG, or WebP under 10 MB.")
            return redirect("store_admin:product_edit", product_id=product.id)

        messages.success(request, f"Product '{product.name}' updated successfully; {image_count} new image(s) added.")
        return redirect("store_admin:product_list")

    context = {
        "product": product,
        "gallery_images": product.images.order_by("ordering", "pk"),
        "categories": categories,
        "shapes": Product.SHAPES,
        "orientations": Product.ORIENTATIONS,
        "product_types": Product.PRODUCT_TYPES,
        "active_tab": "products",
    }
    return render(request, "store_admin/product_form.html", context)


@staff_member_required(login_url="store_admin:login")
def product_delete(request, product_id):
    product = get_object_or_404(Product, id=product_id)
    if request.method == "POST":
        name = product.name
        product.delete()
        messages.success(request, f"Product '{name}' was deleted.")
        return redirect("store_admin:product_list")
    return render(request, "store_admin/confirm_delete.html", {
        "object_title": product.name,
        "object_type": "Product",
        "cancel_url": "store_admin:product_list",
    })


@staff_member_required(login_url="store_admin:login")
@require_POST
def product_toggle_status(request, product_id):
    product = get_object_or_404(Product, id=product_id)
    product.is_active = not product.is_active
    product.save()
    status_label = "Published" if product.is_active else "Draft (Unpublished)"
    messages.info(request, f"Product '{product.name}' is now {status_label}.")
    return redirect("store_admin:product_list")


@staff_member_required(login_url="store_admin:login")
@require_POST
def product_image_delete(request, image_id):
    img = get_object_or_404(ProductImage, id=image_id)
    product_id = img.product.id
    img.delete()
    messages.success(request, "Image deleted. The next available image is now primary when needed.")
    return redirect("store_admin:product_edit", product_id=product_id)


@staff_member_required(login_url="store_admin:login")
@require_POST
def product_image_set_primary(request, image_id):
    img = get_object_or_404(ProductImage, id=image_id)
    with transaction.atomic():
        img.is_primary = True
        img.save()
    messages.success(request, "Primary display image updated.")
    return redirect("store_admin:product_edit", product_id=img.product.id)


@staff_member_required(login_url="store_admin:login")
@require_POST
def product_image_move(request, image_id, direction):
    if direction not in {"up", "down"}:
        return redirect("store_admin:product_list")

    image = get_object_or_404(ProductImage.objects.select_related("product"), pk=image_id)
    images = list(ProductImage.objects.filter(product_id=image.product_id).order_by("ordering", "pk"))
    current = next((index for index, item in enumerate(images) if item.pk == image.pk), None)
    if current is None:
        return redirect("store_admin:product_edit", product_id=image.product_id)
    target = current - 1 if direction == "up" else current + 1

    if 0 <= target < len(images):
        images[current], images[target] = images[target], images[current]
        with transaction.atomic():
            for ordering, item in enumerate(images):
                ProductImage.objects.filter(pk=item.pk).update(ordering=ordering)
        messages.success(request, "Product image order updated.")
    else:
        messages.info(request, "That image is already at the end of the gallery in that direction.")

    return redirect("store_admin:product_edit", product_id=image.product_id)


# ==================== CATEGORIES CRUD ====================

@staff_member_required(login_url="store_admin:login")
def category_list(request):
    categories = Category.objects.annotate(prod_count=Count("products")).order_by("ordering", "name")
    return render(request, "store_admin/category_list.html", {"categories": categories, "active_tab": "categories"})


@staff_member_required(login_url="store_admin:login")
def category_create(request):
    if request.method == "POST":
        name = request.POST.get("name", "").strip()
        slug = request.POST.get("slug", "").strip()
        description = request.POST.get("description", "").strip()
        image = request.FILES.get("image")
        is_featured = request.POST.get("is_featured") == "on"
        is_active = request.POST.get("is_active") == "on"
        ordering = int(request.POST.get("ordering", 0))
        seo_title = request.POST.get("seo_title", "").strip()
        seo_description = request.POST.get("seo_description", "").strip()

        cat = Category.objects.create(
            name=name,
            slug=slug,
            description=description,
            image=image,
            is_featured=is_featured,
            is_active=is_active,
            ordering=ordering,
            seo_title=seo_title,
            seo_description=seo_description,
        )
        messages.success(request, f"Category '{cat.name}' created.")
        return redirect("store_admin:category_list")

    return render(request, "store_admin/category_form.html", {"active_tab": "categories"})


@staff_member_required(login_url="store_admin:login")
def category_edit(request, category_id):
    category = get_object_or_404(Category, id=category_id)
    if request.method == "POST":
        category.name = request.POST.get("name", "").strip()
        slug_val = request.POST.get("slug", "").strip()
        if slug_val:
            category.slug = slug_val
        category.description = request.POST.get("description", "").strip()
        if "image" in request.FILES:
            category.image = request.FILES["image"]
        category.is_featured = request.POST.get("is_featured") == "on"
        category.is_active = request.POST.get("is_active") == "on"
        category.ordering = int(request.POST.get("ordering", 0))
        category.seo_title = request.POST.get("seo_title", "").strip()
        category.seo_description = request.POST.get("seo_description", "").strip()
        category.save()

        messages.success(request, f"Category '{category.name}' updated.")
        return redirect("store_admin:category_list")

    return render(request, "store_admin/category_form.html", {"category": category, "active_tab": "categories"})


@staff_member_required(login_url="store_admin:login")
def category_delete(request, category_id):
    category = get_object_or_404(Category, id=category_id)
    if category.products.exists():
        messages.error(request, f"Cannot delete '{category.name}' because it contains {category.products.count()} products. Reassign them first.")
        return redirect("store_admin:category_list")

    if request.method == "POST":
        name = category.name
        category.delete()
        messages.success(request, f"Category '{name}' was deleted.")
        return redirect("store_admin:category_list")

    return render(request, "store_admin/confirm_delete.html", {
        "object_title": category.name,
        "object_type": "Category",
        "cancel_url": "store_admin:category_list",
    })


# ==================== ORDERS MANAGEMENT ====================

@staff_member_required(login_url="store_admin:login")
def order_list(request):
    queryset = Order.objects.prefetch_related("items").order_by("-created_at")

    search_query = request.GET.get("q", "").strip()
    if search_query:
        queryset = queryset.filter(
            Q(order_number__icontains=search_query)
            | Q(full_name__icontains=search_query)
            | Q(phone_number__icontains=search_query)
            | Q(email__icontains=search_query)
        )

    status_filter = request.GET.get("status")
    if status_filter:
        queryset = queryset.filter(status=status_filter)

    paginator = Paginator(queryset, 15)
    page = request.GET.get("page", 1)
    orders = paginator.get_page(page)

    context = {
        "orders": orders,
        "search_query": search_query,
        "selected_status": status_filter,
        "status_choices": Order.STATUS_CHOICES,
        "active_tab": "orders",
    }
    return render(request, "store_admin/order_list.html", context)


@staff_member_required(login_url="store_admin:login")
def order_detail(request, order_number):
    order = get_object_or_404(
        Order.objects.prefetch_related("items", "status_history__updated_by"),
        order_number=order_number
    )

    if request.method == "POST":
        new_status = request.POST.get("status")
        note = request.POST.get("note", "").strip()
        admin_notes = request.POST.get("admin_notes", "").strip()

        if admin_notes != order.admin_notes:
            order.admin_notes = admin_notes
            order.save()

        if new_status and new_status != order.status:
            old_status = order.status
            order.status = new_status
            order.save()

            # Record in status history
            OrderStatusHistory.objects.create(
                order=order,
                status=new_status,
                comment=note or f"Status changed from {old_status} to {new_status} by staff.",
                updated_by=request.user,
            )

            # Rule for stock safety: If order was cancelled, restore inventory
            if new_status == "CANCELLED" and old_status != "CANCELLED":
                for item in order.items.all():
                    if item.product:
                        item.product.stock_quantity += item.quantity
                        item.product.save()

            messages.success(request, f"Order #{order.order_number} status updated to {order.get_status_display()}.")
            return redirect("store_admin:order_detail", order_number=order.order_number)

    context = {
        "order": order,
        "status_choices": Order.STATUS_CHOICES,
        "active_tab": "orders",
    }
    return render(request, "store_admin/order_detail.html", context)


# ==================== INVENTORY ====================

@staff_member_required(login_url="store_admin:login")
def inventory(request):
    queryset = Product.objects.select_related("category").order_by("stock_quantity", "name")

    filter_status = request.GET.get("stock_status")
    if filter_status == "out":
        queryset = queryset.filter(stock_quantity=0)
    elif filter_status == "low":
        queryset = queryset.filter(stock_quantity__gt=0, stock_quantity__lte=models_low_stock_expr())
    elif filter_status == "in":
        queryset = queryset.filter(stock_quantity__gt=models_low_stock_expr())

    search_query = request.GET.get("q", "").strip()
    if search_query:
        queryset = queryset.filter(Q(name__icontains=search_query) | Q(sku__icontains=search_query))

    if request.method == "POST":
        product_id = request.POST.get("product_id")
        product = get_object_or_404(Product, id=product_id)
        try:
            new_stock = int(request.POST.get("stock_quantity", product.stock_quantity))
            product.stock_quantity = max(0, new_stock)
            product.save()
            messages.success(request, f"Stock updated for '{product.name}' ({product.stock_quantity} units).")
        except ValueError:
            messages.error(request, "Invalid stock number provided.")
        return redirect("store_admin:inventory")

    paginator = Paginator(queryset, 20)
    page = request.GET.get("page", 1)
    products = paginator.get_page(page)

    context = {
        "products": products,
        "filter_status": filter_status,
        "search_query": search_query,
        "active_tab": "inventory",
    }
    return render(request, "store_admin/inventory.html", context)


# ==================== CUSTOMERS DIRECTORY ====================

@staff_member_required(login_url="store_admin:login")
def customer_list(request):
    customers = User.objects.filter(is_staff=False).annotate(
        order_count=Count("orders"),
        total_spend=Sum("orders__grand_total", filter=~Q(orders__status="CANCELLED")),
    ).order_by("-date_joined")

    search_query = request.GET.get("q", "").strip()
    if search_query:
        customers = customers.filter(
            Q(first_name__icontains=search_query)
            | Q(last_name__icontains=search_query)
            | Q(email__icontains=search_query)
            | Q(profile__phone_number__icontains=search_query)
        )

    paginator = Paginator(customers, 15)
    page = request.GET.get("page", 1)
    customer_page = paginator.get_page(page)

    context = {
        "customers": customer_page,
        "search_query": search_query,
        "active_tab": "customers",
    }
    return render(request, "store_admin/customer_list.html", context)


# ==================== STORE SETTINGS & HOMEPAGE ====================

@staff_member_required(login_url="store_admin:login")
def store_settings_view(request):
    settings = StoreSettings.get_settings()

    if request.method == "POST":
        settings.store_name = request.POST.get("store_name", settings.store_name).strip()
        settings.tagline = request.POST.get("tagline", settings.tagline).strip()
        settings.phone = request.POST.get("phone", settings.phone).strip()
        settings.whatsapp = request.POST.get("whatsapp", settings.whatsapp).strip()
        settings.email = request.POST.get("email", "").strip()
        settings.address = request.POST.get("address", settings.address).strip()
        settings.business_hours = request.POST.get("business_hours", settings.business_hours).strip()
        settings.google_maps_embed_url = request.POST.get("google_maps_embed_url", settings.google_maps_embed_url).strip()
        settings.google_maps_directions_url = request.POST.get("google_maps_directions_url", settings.google_maps_directions_url).strip()
        settings.instagram = request.POST.get("instagram", settings.instagram).strip()
        settings.facebook = request.POST.get("facebook", settings.facebook).strip()

        settings.announcement_text = request.POST.get("announcement_text", settings.announcement_text).strip()
        settings.is_announcement_active = request.POST.get("is_announcement_active") == "on"

        settings.is_shipping_enabled = request.POST.get("is_shipping_enabled") == "on"
        settings.delivery_fee = Decimal(request.POST.get("delivery_fee", str(settings.delivery_fee)))
        settings.free_delivery_threshold = Decimal(request.POST.get("free_delivery_threshold", str(settings.free_delivery_threshold)))
        settings.estimated_delivery_days_default = request.POST.get("estimated_delivery_days_default", settings.estimated_delivery_days_default).strip()

        settings.hero_heading = request.POST.get("hero_heading", settings.hero_heading).strip()
        settings.hero_subheading = request.POST.get("hero_subheading", settings.hero_subheading).strip()
        settings.hero_button_text_1 = request.POST.get("hero_button_text_1", settings.hero_button_text_1).strip()
        settings.hero_button_link_1 = request.POST.get("hero_button_link_1", settings.hero_button_link_1).strip()
        settings.hero_button_text_2 = request.POST.get("hero_button_text_2", settings.hero_button_text_2).strip()
        settings.hero_button_link_2 = request.POST.get("hero_button_link_2", settings.hero_button_link_2).strip()

        if "logo" in request.FILES:
            settings.logo = request.FILES["logo"]
        if "favicon" in request.FILES:
            settings.favicon = request.FILES["favicon"]
        if "hero_image" in request.FILES:
            settings.hero_image = request.FILES["hero_image"]

        settings.save()
        messages.success(request, "Store settings and homepage content saved successfully.")
        return redirect("store_admin:settings")

    context = {
        "settings": settings,
        "active_tab": "settings",
    }
    return render(request, "store_admin/settings.html", context)


# ==================== SHIPPING MANAGEMENT ====================

@staff_member_required(login_url="store_admin:login")
def shipping_settings_view(request):
    settings = StoreSettings.get_settings()
    rates = CityShippingRate.objects.all().order_by("city_name")

    if request.method == "POST":
        settings.is_shipping_enabled = request.POST.get("is_shipping_enabled") == "on"
        settings.delivery_fee = Decimal(request.POST.get("delivery_fee", str(settings.delivery_fee)))
        settings.free_delivery_threshold = Decimal(request.POST.get("free_delivery_threshold", str(settings.free_delivery_threshold)))
        settings.estimated_delivery_days_default = request.POST.get("estimated_delivery_days_default", settings.estimated_delivery_days_default).strip()
        settings.save()
        messages.success(request, "Global shipping parameters updated successfully.")
        return redirect("store_admin:shipping_settings")

    context = {
        "settings": settings,
        "rates": rates,
        "active_tab": "shipping",
    }
    return render(request, "store_admin/shipping.html", context)


@staff_member_required(login_url="store_admin:login")
def city_shipping_add(request):
    if request.method == "POST":
        city_name = request.POST.get("city_name", "").strip()
        delivery_fee = request.POST.get("delivery_fee", "250.00").strip()
        estimated_days = request.POST.get("estimated_delivery_days", "2 to 4 working days").strip()
        is_active = request.POST.get("is_active") == "on"

        if not city_name:
            messages.error(request, "City name is required.")
            return redirect("store_admin:shipping_settings")

        if CityShippingRate.objects.filter(city_name__iexact=city_name).exists():
            messages.error(request, f"Shipping rate for '{city_name}' already exists.")
            return redirect("store_admin:shipping_settings")

        try:
            fee_dec = Decimal(delivery_fee)
        except Exception:
            fee_dec = Decimal("250.00")

        CityShippingRate.objects.create(
            city_name=city_name,
            delivery_fee=fee_dec,
            estimated_delivery_days=estimated_days,
            is_active=is_active,
        )
        messages.success(request, f"City shipping rate for '{city_name}' created.")
    return redirect("store_admin:shipping_settings")


@staff_member_required(login_url="store_admin:login")
def city_shipping_edit(request, rate_id):
    rate = get_object_or_404(CityShippingRate, id=rate_id)
    if request.method == "POST":
        city_name = request.POST.get("city_name", rate.city_name).strip()
        delivery_fee = request.POST.get("delivery_fee", str(rate.delivery_fee)).strip()
        estimated_days = request.POST.get("estimated_delivery_days", rate.estimated_delivery_days).strip()
        is_active = request.POST.get("is_active") == "on"

        try:
            rate.delivery_fee = Decimal(delivery_fee)
        except Exception:
            pass

        rate.city_name = city_name
        rate.estimated_delivery_days = estimated_days
        rate.is_active = is_active
        rate.save()
        messages.success(request, f"Updated shipping rate for '{rate.city_name}'.")
    return redirect("store_admin:shipping_settings")


@staff_member_required(login_url="store_admin:login")
@require_POST
def city_shipping_toggle(request, rate_id):
    rate = get_object_or_404(CityShippingRate, id=rate_id)
    rate.is_active = not rate.is_active
    rate.save()
    status_str = "Enabled" if rate.is_active else "Disabled"
    messages.info(request, f"{status_str} shipping for '{rate.city_name}'.")
    return redirect("store_admin:shipping_settings")


@staff_member_required(login_url="store_admin:login")
@require_POST
def city_shipping_delete(request, rate_id):
    rate = get_object_or_404(CityShippingRate, id=rate_id)
    name = rate.city_name
    rate.delete()
    messages.success(request, f"Removed shipping rate for '{name}'.")
    return redirect("store_admin:shipping_settings")

