from decimal import Decimal
from django.db import models


class StoreSettings(models.Model):
    """
    Singleton configuration for store contact, branding, delivery policies, and homepage text.
    """
    store_name = models.CharField(max_length=150, default="Nisar's Frame")
    tagline = models.CharField(max_length=255, default="Frame Your Moments. Reflect Your Style.")
    logo = models.ImageField(upload_to="store/", blank=True, null=True, help_text="Upload brand logo")
    favicon = models.ImageField(upload_to="store/", blank=True, null=True, help_text="Upload brand favicon")
    
    # Contact information
    phone = models.CharField(max_length=50, default="+92 3012581283")
    whatsapp = models.CharField(max_length=50, default="+92 3012581283", help_text="WhatsApp number with country code, e.g. +923012581283")
    email = models.EmailField(blank=True, default="", help_text="Store contact email (leave blank if unavailable)")
    address = models.TextField(default="Nisar's Frame Collection, Shop No. 2 Market, Gulberg, Karachi, Pakistan")
    business_hours = models.CharField(max_length=150, default="Monday – Saturday: 1:00 AM – 10:00 PM")
    
    # Google Maps Integration
    google_maps_embed_url = models.TextField(
        blank=True,
        default="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d14469.756291689234!2d67.0543204938361!3d24.934149257697368!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3eb33f114c2b77a7%3A0xe96884e9185c6c0a!2sGulberg%2C%20Karachi%2C%20Karachi%20City%2C%20Sindh!5e0!3m2!1sen!2spk!4v1729720000000!5m2!1sen!2spk",
        help_text="Google Maps iframe embed URL"
    )
    google_maps_directions_url = models.URLField(
        blank=True,
        max_length=500,
        default="https://www.google.com/maps/dir/?api=1&destination=Nisar%27s+Frame+Collection,+Shop+No.+2+Market,+Gulberg,+Karachi,+Pakistan",
        help_text="Google Maps directions link"
    )

    # Social links
    instagram = models.URLField(blank=True, default="https://instagram.com/nisarsframe")
    facebook = models.URLField(blank=True, default="https://facebook.com/nisarsframe")
    
    # Announcement Bar
    announcement_text = models.CharField(
        max_length=255,
        default="Premium Frames & Mirrors — Delivered Across Pakistan"
    )
    is_announcement_active = models.BooleanField(default=True)
    
    # Shipping & Delivery Management
    is_shipping_enabled = models.BooleanField(
        default=True,
        help_text="Master toggle to enable or disable nationwide shipping services"
    )
    delivery_fee = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal("250.00"),
        help_text="Standard fallback shipping rate in PKR"
    )
    free_delivery_threshold = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal("5000.00"),
        help_text="Order amount in PKR to qualify for free delivery"
    )
    estimated_delivery_days_default = models.CharField(
        max_length=60,
        default="3 to 5 working days",
        help_text="Standard estimated delivery timeline across Pakistan"
    )
    
    # Homepage Hero Banner Customization
    hero_heading = models.CharField(
        max_length=255,
        default="Frame Your Moments. Reflect Your Style."
    )
    hero_subheading = models.TextField(
        default="Beautifully crafted frames and mirrors designed to transform your walls and preserve what matters."
    )
    hero_button_text_1 = models.CharField(max_length=50, default="SHOP FRAMES")
    hero_button_link_1 = models.CharField(max_length=200, default="/frames/")
    hero_button_text_2 = models.CharField(max_length=50, default="SHOP MIRRORS")
    hero_button_link_2 = models.CharField(max_length=200, default="/mirrors/")
    hero_image = models.ImageField(upload_to="store/", blank=True, null=True)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Store Settings"
        verbose_name_plural = "Store Settings"

    def __str__(self):
        return self.store_name

    @classmethod
    def get_settings(cls):
        obj, created = cls.objects.get_or_create(id=1)
        return obj

    def calculate_shipping(self, city_name=None, subtotal=Decimal("0.00")):
        """
        Calculates shipping rate and estimated delivery days securely on the server.
        Handles:
        1. Shipping master enable/disable
        2. Free shipping threshold
        3. City-specific shipping rate overrides
        4. Standard nationwide fallback rate
        """
        subtotal = Decimal(str(subtotal or "0.00"))
        threshold = Decimal(str(self.free_delivery_threshold or "5000.00"))
        
        # 1. Master toggle
        if not self.is_shipping_enabled:
            return {
                "is_shipping_enabled": False,
                "delivery_fee": Decimal("0.00"),
                "estimated_delivery_days": "Shipping Currently Unavailable",
                "is_free": True,
                "city_name": (city_name or "").strip(),
                "threshold": threshold,
                "eligible_for_free": True,
                "amount_needed_for_free": Decimal("0.00"),
            }

        # 2. Free Delivery Check
        eligible_for_free = subtotal >= threshold if threshold > Decimal("0.00") else False
        amount_needed = max(Decimal("0.00"), threshold - subtotal) if threshold > Decimal("0.00") else Decimal("0.00")

        # 3. Resolve City Rate & Estimated Days
        delivery_fee = Decimal(str(self.delivery_fee))
        estimated_days = self.estimated_delivery_days_default

        cleaned_city = (city_name or "").strip()
        if cleaned_city:
            rate = CityShippingRate.objects.filter(is_active=True, city_name__iexact=cleaned_city).first()
            if rate:
                delivery_fee = Decimal(str(rate.delivery_fee))
                estimated_days = rate.estimated_delivery_days

        if eligible_for_free:
            final_fee = Decimal("0.00")
            is_free = True
        else:
            final_fee = delivery_fee
            is_free = False

        return {
            "is_shipping_enabled": True,
            "delivery_fee": final_fee,
            "base_delivery_fee": delivery_fee,
            "estimated_delivery_days": estimated_days,
            "is_free": is_free,
            "city_name": cleaned_city,
            "threshold": threshold,
            "eligible_for_free": eligible_for_free,
            "amount_needed_for_free": amount_needed,
        }


class CityShippingRate(models.Model):
    """
    City-wise shipping rates and estimated delivery timelines.
    Fully configurable from Admin Panel.
    """
    city_name = models.CharField(max_length=100, unique=True, help_text="City name, e.g. Karachi, Lahore, Islamabad")
    delivery_fee = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("250.00"), help_text="Delivery charges in PKR")
    estimated_delivery_days = models.CharField(max_length=60, default="2 to 4 working days", help_text="Estimated timeline for this city")
    is_active = models.BooleanField(default=True, help_text="Enable or disable delivery for this specific city")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["city_name"]
        verbose_name = "City Shipping Rate"
        verbose_name_plural = "City Shipping Rates"

    def __str__(self):
        return f"{self.city_name}: PKR {self.delivery_fee} ({self.estimated_delivery_days})"
