from decimal import Decimal
from django.shortcuts import render, redirect, get_object_or_404
from django.contrib.auth import login, logout, authenticate, update_session_auth_hash
from django.contrib.auth.models import User
from django.contrib.auth.decorators import login_required
from django.contrib import messages
from django.contrib.auth.forms import PasswordChangeForm
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.views.decorators.http import require_POST
from django.db.models import Sum
from orders.models import Order
from .models import CustomerProfile


def register_view(request):
    if request.user.is_authenticated:
        return redirect("store_admin:dashboard" if request.user.is_staff else "accounts:dashboard")

    if request.method == "POST":
        first_name = request.POST.get("first_name", "").strip()
        last_name = request.POST.get("last_name", "").strip()
        email = request.POST.get("email", "").strip().lower()
        password = request.POST.get("password", "")
        confirm_password = request.POST.get("confirm_password", "")
        phone = request.POST.get("phone", "").strip()

        if not email or not password:
            messages.error(request, "Email and password are required.")
            return render(request, "accounts/register.html")

        if password != confirm_password:
            messages.error(request, "Passwords do not match.")
            return render(request, "accounts/register.html")

        try:
            validate_password(password)
        except ValidationError:
            messages.error(request, "Choose a stronger password that meets the password requirements.")
            return render(request, "accounts/register.html")

        if User.objects.filter(username=email).exists() or User.objects.filter(email=email).exists():
            messages.error(request, "An account with this email address already exists. Please log in.")
            return render(request, "accounts/register.html")

        # Create user
        user = User.objects.create_user(
            username=email,
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name,
        )

        # Profile gets auto-created via signal, now update phone
        profile = user.profile
        profile.phone_number = phone
        profile.save()

        # Log user in
        login(request, user)
        messages.success(request, f"Welcome to Nisar's Frame Collection, {user.first_name or user.username}!")
        return redirect("accounts:dashboard")

    return render(request, "accounts/register.html")


def login_view(request):
    if request.user.is_authenticated:
        return redirect("store_admin:dashboard" if request.user.is_staff else "accounts:dashboard")

    if request.method == "POST":
        email_or_user = request.POST.get("username", "").strip()
        password = request.POST.get("password", "")

        # Support login by username or email
        user = authenticate(request, username=email_or_user, password=password)
        if not user:
            # Check by email lookup
            user_obj = User.objects.filter(email__iexact=email_or_user).first()
            if user_obj:
                user = authenticate(request, username=user_obj.username, password=password)

        if user:
            login(request, user)
            messages.success(request, f"Welcome back, {user.first_name or user.username}!")
            return redirect("store_admin:dashboard" if user.is_staff else "accounts:dashboard")
        else:
            messages.error(request, "Invalid email or password. Please try again.")

    return render(request, "accounts/login.html")


@require_POST
def logout_view(request):
    logout(request)
    messages.info(request, "You have been logged out safely.")
    return redirect("core:home")


@login_required
def dashboard(request):
    profile, _ = CustomerProfile.objects.get_or_create(user=request.user)
    customer_orders = Order.objects.filter(customer=request.user).order_by("-created_at")
    recent_orders = customer_orders.prefetch_related("items")[:5]
    total_orders = customer_orders.count()
    active_orders_count = customer_orders.filter(
        status__in=["PENDING", "CONFIRMED", "PROCESSING", "SHIPPED"]
    ).count()
    latest_order = customer_orders.first()
    total_spent = (
        customer_orders.exclude(status="CANCELLED").aggregate(total=Sum("grand_total"))["total"]
        or Decimal("0.00")
    )

    context = {
        "profile": profile,
        "recent_orders": recent_orders,
        "total_orders": total_orders,
        "active_orders_count": active_orders_count,
        "latest_order": latest_order,
        "total_spent": total_spent,
        "active_section": "overview",
    }
    return render(request, "accounts/dashboard.html", context)


@login_required
def my_orders(request):
    orders = Order.objects.filter(customer=request.user).prefetch_related("items").order_by("-created_at")
    context = {
        "orders": orders,
        "active_section": "orders",
    }
    return render(request, "accounts/my_orders.html", context)


@login_required
def order_detail(request, order_number):
    # Customer can ONLY view their own orders
    order = get_object_or_404(
        Order.objects.prefetch_related("items", "status_history"),
        order_number=order_number,
        customer=request.user,
    )
    context = {
        "order": order,
        "active_section": "orders",
    }
    return render(request, "accounts/order_detail.html", context)


@login_required
def profile_edit(request):
    profile, _ = CustomerProfile.objects.get_or_create(user=request.user)
    
    if request.method == "POST":
        first_name = request.POST.get("first_name", "").strip()
        last_name = request.POST.get("last_name", "").strip()
        phone_number = request.POST.get("phone_number", "").strip()
        default_address = request.POST.get("default_address", "").strip()
        area = request.POST.get("area", "").strip()
        city = request.POST.get("city", "").strip()
        postal_code = request.POST.get("postal_code", "").strip()

        request.user.first_name = first_name
        request.user.last_name = last_name
        request.user.save()

        profile.phone_number = phone_number
        profile.default_address = default_address
        profile.area = area
        profile.city = city
        profile.postal_code = postal_code
        profile.save()

        messages.success(request, "Your profile details have been updated successfully.")
        return redirect("accounts:profile")

    from core.models import CityShippingRate
    city_rates = CityShippingRate.objects.filter(is_active=True).order_by("city_name")

    context = {
        "profile": profile,
        "city_rates": city_rates,
        "active_section": "profile",
    }
    return render(request, "accounts/profile_edit.html", context)


@login_required
def change_password(request):
    if request.method == "POST":
        form = PasswordChangeForm(request.user, request.POST)
        if form.is_valid():
            user = form.save()
            update_session_auth_hash(request, user)  # Keep user logged in
            messages.success(request, "Your password has been changed successfully.")
            return redirect("accounts:dashboard")
        else:
            for error in form.errors.values():
                messages.error(request, error)
    else:
        form = PasswordChangeForm(request.user)

    context = {
        "form": form,
        "active_section": "security",
    }
    return render(request, "accounts/change_password.html", context)
