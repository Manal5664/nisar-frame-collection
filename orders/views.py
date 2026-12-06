from decimal import Decimal
from uuid import uuid4
from django.shortcuts import render, redirect, get_object_or_404
from django.contrib import messages
from django.db import transaction
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.http import JsonResponse, Http404
from cart.cart import Cart
from catalog.models import Product
from core.models import StoreSettings, CityShippingRate
from .models import Order, OrderItem, OrderStatusHistory


def checkout(request):
    cart = Cart(request)
    if len(cart) == 0:
        messages.warning(request, "Your cart is currently empty. Please add items before checking out.")
        return redirect("catalog:product_list")

    settings = StoreSettings.get_settings()
    city_rates = CityShippingRate.objects.filter(is_active=True).order_by("city_name")
    checkout_token = request.session.setdefault("checkout_token", uuid4().hex)

    # Pre-fill details if customer is authenticated
    initial_data = {}
    default_city = "Karachi"
    if request.user.is_authenticated:
        profile = getattr(request.user, "profile", None)
        if profile and profile.city:
            default_city = profile.city
        initial_data = {
            "full_name": f"{request.user.first_name} {request.user.last_name}".strip() or request.user.username,
            "email": request.user.email,
            "phone_number": profile.phone_number if profile else "",
            "address_line": profile.default_address if profile else "",
            "area": profile.area if profile else "",
            "city": default_city,
            "postal_code": profile.postal_code if profile else "",
        }
    else:
        initial_data = {"city": default_city}

    if request.method == "POST":
        full_name = request.POST.get("full_name", "").strip()
        phone_number = request.POST.get("phone_number", "").strip()
        email = request.POST.get("email", "").strip()
        address_line = request.POST.get("address_line", "").strip()
        area = request.POST.get("area", "").strip()
        city = request.POST.get("city", default_city).strip()
        postal_code = request.POST.get("postal_code", "").strip()
        delivery_notes = request.POST.get("delivery_notes", "").strip()

        # Validate all values before saving. Bound input sizes to the database fields.
        try:
            validate_email(email)
            valid_contact = (
                bool(full_name and phone_number and address_line and city)
                and len(full_name) <= 150 and len(phone_number) <= 40
                and len(email) <= 254 and len(address_line) <= 10000
                and len(area) <= 150 and len(city) <= 100
                and len(postal_code) <= 20 and len(delivery_notes) <= 10000
            )
        except ValidationError:
            valid_contact = False
        if not valid_contact:
            messages.error(request, "Please fill in all required shipping and contact details with a valid email, then try again.")
            initial_shipping = settings.calculate_shipping(
                city_name=city or default_city,
                subtotal=cart.get_subtotal(),
            )
            return render(request, "orders/checkout.html", {
                "cart": cart,
                "initial_data": request.POST,
                "city_rates": city_rates,
                "store_settings": settings,
                "initial_shipping": initial_shipping,
                "checkout_token": checkout_token,
            })

        checkout_token = request.POST.get("checkout_token", "").strip() or checkout_token
        existing_order = Order.objects.filter(checkout_token=checkout_token).first()
        if existing_order:
            request.session["last_order_checkout_token"] = checkout_token
            return redirect("orders:order_success", order_number=existing_order.order_number)

        # Lock in primary-key order to avoid deadlocks; price, stock and totals all
        # come from the locked database rows, never from the browser/session values.
        with transaction.atomic():
            raw_items = cart.cart.copy()
            if not raw_items:
                messages.error(request, "Your cart is empty. Add an item before placing an order.")
                return redirect("cart:cart_detail")
            quantities = {}
            for product_id, raw_item in raw_items.items():
                try:
                    quantity = int(raw_item.get("quantity", 0))
                except (AttributeError, TypeError, ValueError):
                    quantity = 0
                if quantity < 1 or quantity > 99:
                    messages.error(request, "A cart quantity is invalid. Please review your cart.")
                    return redirect("cart:cart_detail")
                quantities[product_id] = quantity

            product_ids = sorted(int(product_id) for product_id in quantities)
            locked_products = list(
                Product.objects.select_for_update().filter(pk__in=product_ids).order_by("pk")
            )
            products_by_id = {str(product.pk): product for product in locked_products}
            if len(products_by_id) != len(quantities):
                messages.error(request, "A cart item is no longer available. Please review your cart.")
                return redirect("cart:cart_detail")

            # A concurrent repeat may have waited for these product locks. Check
            # the unique form key again before creating any order or stock changes.
            existing_order = Order.objects.filter(checkout_token=checkout_token).first()
            if existing_order:
                request.session["last_order_checkout_token"] = checkout_token
                return redirect("orders:order_success", order_number=existing_order.order_number)

            cart_items = []
            subtotal = Decimal("0.00")
            for product_id, quantity in quantities.items():
                product = products_by_id[product_id]
                if not product.is_active:
                    messages.error(request, "A cart item is no longer available.")
                    return redirect("cart:cart_detail")
                if product.stock_quantity < quantity:
                    messages.error(request, "Stock changed while you were checking out. Review your cart and try again.")
                    return redirect("cart:cart_detail")
                unit_price = product.price
                line_total = unit_price * quantity
                subtotal += line_total
                cart_items.append({
                    "product": product,
                    "quantity": quantity,
                    "price": unit_price,
                    "line_total": line_total,
                })

            # Shipping and grand total are recalculated using the locked item prices.
            shipping_calc = settings.calculate_shipping(city_name=city, subtotal=subtotal)
            delivery_fee = shipping_calc["delivery_fee"]
            estimated_days = shipping_calc["estimated_delivery_days"]
            grand_total = subtotal + delivery_fee

            # Create Order
            order = Order.objects.create(
                checkout_token=checkout_token,
                customer=request.user if request.user.is_authenticated else None,
                full_name=full_name,
                phone_number=phone_number,
                email=email,
                address_line=address_line,
                area=area,
                city=city,
                postal_code=postal_code,
                delivery_notes=delivery_notes,
                payment_method="COD",
                subtotal=subtotal,
                delivery_fee=delivery_fee,
                grand_total=grand_total,
                estimated_delivery_days=estimated_days,
                status="PENDING",
            )

            # Create OrderItems snapshots and decrement stock safely
            for item in cart_items:
                product = item["product"]
                primary_img = product.primary_image
                img_url = primary_img.image.url if (primary_img and primary_img.image) else ""

                OrderItem.objects.create(
                    order=order,
                    product=product,
                    product_name_snapshot=product.name,
                    sku_snapshot=product.sku,
                    unit_price_snapshot=item["price"],
                    quantity=item["quantity"],
                    line_total=item["line_total"],
                    image_snapshot=img_url,
                )

                # Safely decrement stock
                product.stock_quantity -= item["quantity"]
                product.save()

            # Record initial status in history
            OrderStatusHistory.objects.create(
                order=order,
                status="PENDING",
                comment="Order placed by customer via website (Cash on Delivery).",
                updated_by=request.user if request.user.is_authenticated else None,
            )

            # If customer is authenticated and profile fields are empty, save defaults
            if request.user.is_authenticated and hasattr(request.user, "profile"):
                prof = request.user.profile
                if not prof.phone_number:
                    prof.phone_number = phone_number
                if not prof.default_address:
                    prof.default_address = address_line
                if not prof.city:
                    prof.city = city
                prof.save()

            # Clear session cart
            cart.clear()
            request.session["last_order_checkout_token"] = checkout_token
            request.session["checkout_token"] = uuid4().hex

        messages.success(request, f"Thank you! Your order #{order.order_number} has been placed successfully.")
        return redirect("orders:order_success", order_number=order.order_number)

    # Initial shipping calculation for initial_data city
    init_city = initial_data.get("city", default_city)
    initial_shipping = settings.calculate_shipping(city_name=init_city, subtotal=cart.get_subtotal())

    context = {
        "cart": cart,
        "initial_data": initial_data,
        "city_rates": city_rates,
        "store_settings": settings,
        "initial_shipping": initial_shipping,
        "checkout_token": checkout_token,
    }
    return render(request, "orders/checkout.html", context)


def calculate_shipping_api(request):
    """
    AJAX endpoint returning dynamic delivery charges and timeline based on city.
    Calculated securely on the server.
    """
    cart = Cart(request)
    city = request.GET.get("city", "").strip()
    settings = StoreSettings.get_settings()
    subtotal = cart.get_subtotal()
    shipping_calc = settings.calculate_shipping(city_name=city, subtotal=subtotal)
    grand_total = subtotal + shipping_calc["delivery_fee"]

    return JsonResponse({
        "success": True,
        "city": city,
        "subtotal": float(subtotal),
        "delivery_fee": float(shipping_calc["delivery_fee"]),
        "base_delivery_fee": float(shipping_calc["base_delivery_fee"]),
        "estimated_delivery_days": shipping_calc["estimated_delivery_days"],
        "is_free": shipping_calc["is_free"],
        "is_shipping_enabled": shipping_calc["is_shipping_enabled"],
        "grand_total": float(grand_total),
        "amount_needed_for_free": float(shipping_calc["amount_needed_for_free"]),
        "threshold": float(shipping_calc["threshold"]),
    })


def order_success(request, order_number):
    order = get_object_or_404(Order.objects.prefetch_related("items", "status_history"), order_number=order_number)
    if order.customer_id:
        if not request.user.is_authenticated or request.user.pk != order.customer_id:
            raise Http404
    elif not order.checkout_token or request.session.get("last_order_checkout_token") != order.checkout_token:
        raise Http404
    return render(request, "orders/order_success.html", {"order": order})
