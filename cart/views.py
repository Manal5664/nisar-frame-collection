from django.shortcuts import render, redirect, get_object_or_404
from django.views.decorators.http import require_POST
from django.contrib import messages
from django.http import JsonResponse
from catalog.models import Product
from .cart import Cart


def cart_detail(request):
    cart = Cart(request)
    return render(request, "cart/cart_detail.html", {"cart": cart})


@require_POST
def cart_add(request, product_id):
    cart = Cart(request)
    product = get_object_or_404(Product, id=product_id, is_active=True)
    
    try:
        quantity = int(request.POST.get("quantity", 1))
    except (ValueError, TypeError):
        quantity = 1

    override = request.POST.get("override", "false").lower() == "true"
    buy_now = request.POST.get("buy_now", "false").lower() == "true"

    success, msg = cart.add(product=product, quantity=quantity, override_quantity=override)
    
    if success:
        messages.success(request, f"Added to your cart: {product.name}.")
    else:
        messages.warning(request, msg)

    if buy_now:
        return redirect("orders:checkout")

    # If AJAX request
    if request.headers.get("x-requested-with") == "XMLHttpRequest":
        return JsonResponse({
            "success": success,
            "message": msg,
            "cart_count": len(cart),
            "cart_subtotal": float(cart.get_subtotal()),
        })

    next_url = request.POST.get("next") or request.META.get("HTTP_REFERER") or "cart:cart_detail"
    if next_url and (next_url.startswith("http://") or next_url.startswith("https://") or next_url.startswith("//")):
        next_url = "cart:cart_detail"
    return redirect(next_url)


@require_POST
def cart_remove(request, product_id):
    cart = Cart(request)
    product = get_object_or_404(Product, id=product_id)
    cart.remove(product)
    messages.info(request, f"Removed '{product.name}' from your cart.")
    return redirect("cart:cart_detail")


@require_POST
def cart_update_qty(request, product_id):
    cart = Cart(request)
    product = get_object_or_404(Product, id=product_id, is_active=True)
    action = request.POST.get("action")  # 'increase' or 'decrease' or direct 'quantity'

    current_qty = cart.cart.get(str(product.id), {}).get("quantity", 1)
    if action == "increase":
        new_qty = current_qty + 1
    elif action == "decrease":
        new_qty = current_qty - 1
    else:
        try:
            new_qty = int(request.POST.get("quantity", current_qty))
        except (ValueError, TypeError):
            new_qty = current_qty

    cart.add(product=product, quantity=new_qty, override_quantity=True)
    return redirect("cart:cart_detail")


@require_POST
def cart_clear(request):
    cart = Cart(request)
    cart.clear()
    messages.info(request, "Your shopping cart has been cleared.")
    return redirect("cart:cart_detail")
