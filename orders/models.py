from django.db import models
from django.contrib.auth.models import User
from django.utils import timezone
import random


class Order(models.Model):
    STATUS_CHOICES = [
        ("PENDING", "Order Placed / Pending"),
        ("CONFIRMED", "Confirmed"),
        ("PROCESSING", "In Production / Processing"),
        ("PACKED", "Packed & Ready"),
        ("SHIPPED", "Dispatched / Shipped"),
        ("DELIVERED", "Delivered"),
        ("CANCELLED", "Cancelled"),
    ]

    PAYMENT_CHOICES = [
        ("COD", "Cash on Delivery (COD)"),
    ]

    order_number = models.CharField(max_length=32, unique=True, db_index=True)
    # Idempotency key for a single browser checkout form. Nullable for legacy and
    # staff-created orders; the unique constraint makes concurrent double submits safe.
    checkout_token = models.CharField(max_length=36, unique=True, null=True, blank=True, editable=False)
    customer = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="orders")

    # Delivery & Contact Details
    full_name = models.CharField(max_length=150)
    phone_number = models.CharField(max_length=40, db_index=True)
    email = models.EmailField(db_index=True)
    address_line = models.TextField(help_text="House / Apartment #, Street Address")
    area = models.CharField(max_length=150, blank=True, help_text="Area / Sector / Colony")
    city = models.CharField(max_length=100, default="Karachi")
    postal_code = models.CharField(max_length=20, blank=True)
    delivery_notes = models.TextField(blank=True)
    estimated_delivery_days = models.CharField(max_length=60, default="3 to 5 working days", blank=True)

    # Billing & Financial Snapshots
    payment_method = models.CharField(max_length=20, choices=PAYMENT_CHOICES, default="COD")
    subtotal = models.DecimalField(max_digits=12, decimal_places=2)
    delivery_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    grand_total = models.DecimalField(max_digits=12, decimal_places=2)

    # Order Lifecycle
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="PENDING", db_index=True)
    admin_notes = models.TextField(blank=True, help_text="Internal notes visible only to staff")

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status", "created_at"]),
            models.Index(fields=["email", "phone_number"]),
        ]

    def __str__(self):
        return f"Order #{self.order_number} - {self.full_name}"

    def save(self, *args, **kwargs):
        if not self.order_number:
            date_part = timezone.now().strftime("%Y%m%d")
            rand_part = f"{random.randint(1000, 9999)}"
            candidate = f"TF-{date_part}-{rand_part}"
            while Order.objects.filter(order_number=candidate).exists():
                rand_part = f"{random.randint(1000, 9999)}"
                candidate = f"TF-{date_part}-{rand_part}"
            self.order_number = candidate
        super().save(*args, **kwargs)

    @property
    def total_items_count(self):
        return sum(item.quantity for item in self.items.all())

    @property
    def status_step_index(self):
        steps = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED"]
        if self.status in steps:
            return steps.index(self.status) + 1
        return 0


class OrderItem(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey("catalog.Product", on_delete=models.SET_NULL, null=True, blank=True, related_name="order_items")
    
    # Immutable Snapshots
    product_name_snapshot = models.CharField(max_length=255)
    sku_snapshot = models.CharField(max_length=64)
    unit_price_snapshot = models.DecimalField(max_digits=10, decimal_places=2)
    quantity = models.PositiveIntegerField(default=1)
    line_total = models.DecimalField(max_digits=12, decimal_places=2)
    image_snapshot = models.CharField(max_length=500, blank=True)

    def __str__(self):
        return f"{self.quantity}x {self.product_name_snapshot} (#{self.order.order_number})"


class OrderStatusHistory(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="status_history")
    status = models.CharField(max_length=20, choices=Order.STATUS_CHOICES)
    comment = models.TextField(blank=True)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name_plural = "Order Status Histories"

    def __str__(self):
        return f"{self.order.order_number} -> {self.status} at {self.created_at.strftime('%Y-%m-%d %H:%M')}"
