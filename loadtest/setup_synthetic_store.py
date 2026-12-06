"""Seed only the isolated load-test database; never imports production data."""
import os
import django
import sys
from io import BytesIO
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_ROOT))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings_loadtest")
django.setup()

from PIL import Image  # noqa: E402
from django.conf import settings  # noqa: E402
from django.core.files.base import ContentFile  # noqa: E402
from catalog.models import Category, Product, ProductImage  # noqa: E402
from core.models import StoreSettings  # noqa: E402

category, _ = Category.objects.get_or_create(
    slug="synthetic-load-test", defaults={"name": "Synthetic Load Test", "is_active": True}
)
product, _ = Product.objects.get_or_create(
    sku="TF-LOADTEST-001",
    defaults={
        "name": "Synthetic Load Test Frame", "slug": "synthetic-load-test-frame",
        "category": category, "product_type": "FRAME", "regular_price": "1250.00",
        "stock_quantity": 1_000_000, "is_active": True, "is_featured": True,
    },
)
product.stock_quantity = 1_000_000
product.is_active = True
product.save(update_fields=["stock_quantity", "is_active", "updated_at"])
StoreSettings.get_settings()
if not ProductImage.objects.filter(product=product).exists():
    image = Image.new("RGB", (720, 540), color=(224, 217, 204))
    pixels = image.load()
    for y in range(70, 470):
        for x in range(105, 615):
            if 128 <= x <= 592 and 93 <= y <= 447:
                pixels[x, y] = (126, 92, 55) if x < 155 or x > 565 or y < 130 or y > 410 else (244, 240, 232)
    buffer = BytesIO()
    image.save(buffer, format="WEBP", quality=80)
    row = ProductImage(product=product, is_primary=True, ordering=0, alt_text="Synthetic test frame")
    row.image.save("synthetic-loadtest.webp", ContentFile(buffer.getvalue()), save=True)
print({"synthetic_product_id": product.pk, "synthetic_image": True, "database": str(settings.DATABASES["default"]["NAME"])})
