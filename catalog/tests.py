from decimal import Decimal
from django.test import TestCase, Client
from django.urls import reverse
from catalog.models import Category, Product, ProductImage


class CatalogModelTests(TestCase):
    def setUp(self):
        self.category = Category.objects.create(
            name="Wall Frames",
            slug="wall-frames",
            description="Premium handcrafted wall frames",
            is_active=True,
            is_featured=True,
        )

    def test_category_creation_and_slug(self):
        cat = Category.objects.create(name="Antique Mirrors")
        self.assertEqual(cat.slug, "antique-mirrors")
        self.assertIn("/category/antique-mirrors/", cat.get_absolute_url())

    def test_product_sku_and_slug_generation(self):
        frame = Product.objects.create(
            name="Solid Walnut Wall Frame",
            category=self.category,
            product_type="FRAME",
            regular_price=Decimal("4500.00"),
            stock_quantity=10,
        )
        self.assertTrue(frame.slug.startswith("solid-walnut-wall-frame"))
        self.assertTrue(frame.sku.startswith("TF-F-"))

        mirror = Product.objects.create(
            name="Arch Brass Wall Mirror",
            category=self.category,
            product_type="MIRROR",
            regular_price=Decimal("12000.00"),
            stock_quantity=5,
        )
        self.assertTrue(mirror.sku.startswith("TF-M-"))

    def test_product_pricing_and_discount(self):
        product = Product.objects.create(
            name="Carved Gold Frame",
            category=self.category,
            regular_price=Decimal("10000.00"),
            sale_price=Decimal("8000.00"),
            stock_quantity=5,
        )
        self.assertTrue(product.is_on_sale)
        self.assertEqual(product.price, Decimal("8000.00"))
        self.assertEqual(product.discount_percent, 20)

    def test_product_stock_status_logic(self):
        p_instock = Product.objects.create(
            name="In Stock Item",
            category=self.category,
            regular_price=Decimal("2000.00"),
            stock_quantity=15,
            low_stock_threshold=3,
        )
        self.assertTrue(p_instock.is_in_stock)
        self.assertEqual(p_instock.stock_status, "IN_STOCK")

        p_low = Product.objects.create(
            name="Low Stock Item",
            category=self.category,
            regular_price=Decimal("2000.00"),
            stock_quantity=2,
            low_stock_threshold=3,
        )
        self.assertTrue(p_low.is_in_stock)
        self.assertTrue(p_low.is_low_stock)
        self.assertEqual(p_low.stock_status, "LOW_STOCK")

        p_out = Product.objects.create(
            name="Out of Stock Item",
            category=self.category,
            regular_price=Decimal("2000.00"),
            stock_quantity=0,
            low_stock_threshold=3,
        )
        self.assertFalse(p_out.is_in_stock)
        self.assertEqual(p_out.stock_status, "OUT_OF_STOCK")


class CatalogViewTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.frame_cat = Category.objects.create(name="Picture Frames", slug="picture-frames", is_active=True)
        self.mirror_cat = Category.objects.create(name="Wall Mirrors", slug="wall-mirrors", is_active=True)

        self.frame = Product.objects.create(
            name="Dark Oak Frame",
            slug="dark-oak-frame",
            sku="TF-F-001",
            category=self.frame_cat,
            product_type="FRAME",
            regular_price=Decimal("3500.00"),
            material="Oak Wood",
            shape="rectangle",
            stock_quantity=8,
            is_active=True,
        )

        self.mirror = Product.objects.create(
            name="Round Sunburst Mirror",
            slug="round-sunburst-mirror",
            sku="TF-M-001",
            category=self.mirror_cat,
            product_type="MIRROR",
            regular_price=Decimal("9500.00"),
            material="Brass",
            shape="round",
            stock_quantity=4,
            is_active=True,
        )

    def test_shop_page(self):
        response = self.client.get(reverse("catalog:product_list"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Dark Oak Frame")
        self.assertContains(response, "Round Sunburst Mirror")

    def test_frames_only_page(self):
        response = self.client.get(reverse("catalog:frames_list"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Dark Oak Frame")
        self.assertNotContains(response, "Round Sunburst Mirror")

    def test_mirrors_only_page(self):
        response = self.client.get(reverse("catalog:mirrors_list"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Round Sunburst Mirror")
        self.assertNotContains(response, "Dark Oak Frame")

    def test_product_detail_page(self):
        response = self.client.get(reverse("catalog:product_detail", kwargs={"slug": self.frame.slug}))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Dark Oak Frame")
        self.assertContains(response, "TF-F-001")
        self.assertContains(response, "schema.org")

    def test_search_page(self):
        response = self.client.get(reverse("catalog:search"), {"q": "Sunburst"})
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Round Sunburst Mirror")
        self.assertNotContains(response, "Dark Oak Frame")

    def test_filter_by_shape(self):
        response = self.client.get(reverse("catalog:product_list"), {"shape": "round"})
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Round Sunburst Mirror")
        self.assertNotContains(response, "Dark Oak Frame")
