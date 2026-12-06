from django.db import models, transaction
from django.db.models import Q
from django.urls import reverse
from django.utils.text import slugify
import uuid


class Category(models.Model):
    name = models.CharField(max_length=150, unique=True)
    slug = models.SlugField(max_length=170, unique=True, db_index=True)
    description = models.TextField(blank=True)
    image = models.ImageField(upload_to="categories/", blank=True, null=True)
    is_featured = models.BooleanField(default=False, help_text="Show on homepage categories section")
    is_active = models.BooleanField(default=True, help_text="Visible in storefront")
    ordering = models.PositiveIntegerField(default=0)
    
    # SEO
    seo_title = models.CharField(max_length=200, blank=True)
    seo_description = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "Categories"
        ordering = ["ordering", "name"]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name)
        if not self.seo_title:
            self.seo_title = f"{self.name} | Nisar's Frame Collection"
        super().save(*args, **kwargs)

    def get_absolute_url(self):
        return reverse("catalog:category_detail", kwargs={"slug": self.slug})

    @property
    def active_products_count(self):
        return self.products.filter(is_active=True).count()


class Product(models.Model):
    PRODUCT_TYPES = [
        ("FRAME", "Frame"),
        ("MIRROR", "Mirror"),
        ("DECOR", "Home Decor"),
    ]

    SHAPES = [
        ("rectangle", "Rectangle"),
        ("square", "Square"),
        ("round", "Round"),
        ("arch", "Arch"),
        ("oval", "Oval"),
        ("irregular", "Irregular / Asymmetrical"),
    ]

    ORIENTATIONS = [
        ("both", "Both Portrait & Landscape"),
        ("portrait", "Portrait (Vertical)"),
        ("landscape", "Landscape (Horizontal)"),
    ]

    name = models.CharField(max_length=255, db_index=True)
    slug = models.SlugField(max_length=280, unique=True, db_index=True)
    sku = models.CharField(max_length=64, unique=True, db_index=True)
    product_type = models.CharField(max_length=20, choices=PRODUCT_TYPES, default="FRAME", db_index=True)
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="products")

    short_description = models.CharField(max_length=400, blank=True)
    full_description = models.TextField(blank=True)
    
    regular_price = models.DecimalField(max_digits=10, decimal_places=2, help_text="Regular price in PKR")
    sale_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True, help_text="Discounted price in PKR")

    # Specifications
    material = models.CharField(max_length=100, blank=True, help_text="e.g. Solid Walnut Wood, Brass, Composite, Metal")
    color = models.CharField(max_length=80, blank=True, help_text="e.g. Natural Walnut, Matte Black, Antique Gold, White Oak")
    size = models.CharField(max_length=100, blank=True, help_text="e.g. 16x20 inches / Large")
    shape = models.CharField(max_length=30, choices=SHAPES, default="rectangle", blank=True)
    
    # Dimensions
    width = models.CharField(max_length=50, blank=True, help_text="Width (e.g. 24 in / 60 cm)")
    height = models.CharField(max_length=50, blank=True, help_text="Height (e.g. 36 in / 90 cm)")
    depth = models.CharField(max_length=50, blank=True, help_text="Depth / Profile thickness (e.g. 1.2 in)")
    
    # Frame specific attributes
    photo_size = models.CharField(max_length=80, blank=True, help_text="Fit photo size, e.g. 8x10, 11x14, 12x18 in")
    frame_width = models.CharField(max_length=80, blank=True, help_text="Frame border moulding width, e.g. 1.5 in")
    orientation = models.CharField(max_length=30, choices=ORIENTATIONS, default="both", blank=True)

    # Mirror specific attributes
    diameter = models.CharField(max_length=80, blank=True, help_text="Diameter for circular/round mirrors (e.g. 30 in)")
    mounting_info = models.CharField(max_length=255, blank=True, help_text="e.g. Pre-installed D-ring hooks for vertical/horizontal hanging")
    care_instructions = models.TextField(
        blank=True,
        default="Dust lightly with a soft microfiber cloth. Avoid abrasive cleaners or excess moisture on natural wood finishes."
    )

    # Inventory
    stock_quantity = models.PositiveIntegerField(default=10)
    low_stock_threshold = models.PositiveIntegerField(default=3)

    # Merchandising Flags
    is_featured = models.BooleanField(default=False, db_index=True)
    is_best_seller = models.BooleanField(default=False, db_index=True)
    is_new_arrival = models.BooleanField(default=True, db_index=True)
    is_active = models.BooleanField(default=True, db_index=True, help_text="Published and viewable by public")

    # SEO
    seo_title = models.CharField(max_length=255, blank=True)
    seo_description = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["product_type", "is_active"]),
            models.Index(fields=["category", "is_active"]),
            models.Index(fields=["regular_price"]),
        ]

    def __str__(self):
        return f"{self.name} ({self.sku})"

    def save(self, *args, **kwargs):
        if not self.slug:
            base_slug = slugify(self.name)
            slug = base_slug
            counter = 1
            while Product.objects.filter(slug=slug).exclude(pk=self.pk).exists():
                slug = f"{base_slug}-{counter}"
                counter += 1
            self.slug = slug
        if not self.sku:
            prefix = "TF-M" if self.product_type == "MIRROR" else "TF-F"
            candidate = f"{prefix}-{uuid.uuid4().hex[:6].upper()}"
            while Product.objects.filter(sku=candidate).exclude(pk=self.pk).exists():
                candidate = f"{prefix}-{uuid.uuid4().hex[:6].upper()}"
            self.sku = candidate
        if not self.seo_title:
            self.seo_title = f"{self.name} | Nisar's Frame Collection"
        if not self.seo_description and self.short_description:
            self.seo_description = self.short_description[:160]
        super().save(*args, **kwargs)

    def get_absolute_url(self):
        return reverse("catalog:product_detail", kwargs={"slug": self.slug})

    @property
    def price(self):
        """Current effective price (sale price if active, otherwise regular price)."""
        if self.sale_price is not None and self.sale_price > 0 and self.sale_price < self.regular_price:
            return self.sale_price
        return self.regular_price

    @property
    def is_on_sale(self):
        return self.sale_price is not None and self.sale_price > 0 and self.sale_price < self.regular_price

    @property
    def discount_percent(self):
        if self.is_on_sale:
            diff = self.regular_price - self.sale_price
            return int(round((diff / self.regular_price) * 100))
        return 0

    @property
    def is_in_stock(self):
        return self.stock_quantity > 0

    @property
    def is_low_stock(self):
        return 0 < self.stock_quantity <= self.low_stock_threshold

    @property
    def stock_status(self):
        if self.stock_quantity <= 0:
            return "OUT_OF_STOCK"
        elif self.is_low_stock:
            return "LOW_STOCK"
        return "IN_STOCK"

    @property
    def primary_image(self):
        images = list(self.images.all())
        return next((image for image in images if image.is_primary), images[0] if images else None)

    @property
    def secondary_image(self):
        images = list(self.images.all())
        primary = self.primary_image
        return next((image for image in images if image.pk != getattr(primary, "pk", None)), None)


class ProductImage(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="images")
    image = models.ImageField(upload_to="products/%Y/%m/")
    alt_text = models.CharField(max_length=200, blank=True)
    is_primary = models.BooleanField(default=False)
    ordering = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-is_primary", "ordering", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["product"],
                condition=Q(is_primary=True),
                name="catalog_one_primary_image_per_product",
            ),
        ]

    def __str__(self):
        return f"Image for {self.product.name}"

    def save(self, *args, **kwargs):
        if not self.alt_text:
            self.alt_text = f"{self.product.name} - Nisar's Frame Collection"
        has_other_primary = ProductImage.objects.filter(
            product_id=self.product_id,
            is_primary=True,
        ).exclude(pk=self.pk).exists()
        if self.is_primary or not has_other_primary:
            self.is_primary = True
            ProductImage.objects.filter(product=self.product, is_primary=True).exclude(pk=self.pk).update(is_primary=False)
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        storage = self.image.storage if self.image else None
        stored_name = self.image.name if self.image else ""
        was_primary = self.is_primary
        product_id = self.product_id

        with transaction.atomic():
            result = super().delete(*args, **kwargs)
            if was_primary:
                replacement = ProductImage.objects.filter(product_id=product_id).order_by("ordering", "pk").first()
                if replacement:
                    ProductImage.objects.filter(pk=replacement.pk).update(is_primary=True)
            if storage and stored_name:
                transaction.on_commit(lambda: storage.delete(stored_name))
        return result
