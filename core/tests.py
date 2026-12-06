from django.test import TestCase, Client
from django.test import RequestFactory, override_settings
from django.core.cache import cache
from django.http import HttpResponse
from django.urls import reverse
from catalog.models import Category, Product
from core.models import StoreSettings
from core.security_middleware import SensitivePostRateLimitMiddleware


class CorePagesAndSeoTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.settings = StoreSettings.get_settings()
        self.category = Category.objects.create(name="Wall Frames", slug="wall-frames", is_active=True, is_featured=True)
        self.product = Product.objects.create(
            name="Antique Gold Frame",
            slug="antique-gold-frame",
            sku="TF-F-AG01",
            category=self.category,
            regular_price=5000,
            is_active=True,
            is_featured=True,
        )

    def test_homepage_view(self):
        response = self.client.get(reverse("core:home"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Nisar's Frame Collection")
        self.assertContains(response, "Timeless Frames.")
        self.assertContains(response, "Beautiful Spaces.")
        self.assertContains(response, "Explore Collection")
        self.assertContains(response, "Shop Mirrors")
        self.assertContains(response, "Antique Gold Frame")
        self.assertContains(response, "View Product")
        self.assertContains(response, "Add to Cart")
        self.assertContains(response, self.product.get_absolute_url())

    def test_homepage_shows_every_active_category_with_an_image(self):
        extra_category = Category.objects.create(
            name="Tabletop Frames",
            slug="tabletop-frames",
            is_active=True,
            is_featured=False,
        )

        response = self.client.get(reverse("core:home"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, self.category.get_absolute_url())
        self.assertContains(response, extra_category.get_absolute_url())
        categories = response.context["homepage_categories"]
        self.assertEqual(len(categories), 2)
        self.assertTrue(all(category.homepage_image_url for category in categories))
        self.assertContains(response, "gallery-wall-hero.webp")

    def test_static_informational_pages(self):
        pages = [
            ("core:about", "The Story of Nisar's Frame Collection"),
            ("core:contact", "Our Shop & Location"),
            ("core:faq", "Frequently Asked Questions"),
            ("core:shipping_policy", "Shipping & Packaging Policy"),
            ("core:return_policy", "Returns & Replacement Policy"),
            ("core:privacy_policy", "Privacy Policy"),
            ("core:terms", "Terms & Conditions"),
        ]
        for url_name, expected_text in pages:
            with self.subTest(url=url_name):
                res = self.client.get(reverse(url_name))
                self.assertEqual(res.status_code, 200)
                self.assertContains(res, expected_text)

    def test_contact_form_post(self):
        res = self.client.post(reverse("core:contact"), {
            "name": "Kamran Khan",
            "phone": "03001234567",
            "topic": "custom_frame",
            "message": "I need a 24x36 custom frame quote please.",
        })
        self.assertEqual(res.status_code, 302)

    def test_robots_txt(self):
        res = self.client.get(reverse("core:robots_txt"))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res["Content-Type"], "text/plain")
        content = res.content.decode()
        self.assertIn("Disallow: /", content)
        self.assertNotIn("Sitemap:", content)

    def test_healthcheck_reports_only_ready_or_unavailable(self):
        response = self.client.get(reverse("healthz"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_local_storefront_has_noindex(self):
        response = self.client.get(reverse("core:home"))
        self.assertContains(response, '<meta name="robots" content="noindex, nofollow">', html=True)

    @override_settings(AUTH_RATE_LIMIT_ENABLED=True, RATE_LIMIT_TRUST_PROXY_IP=True, SECRET_KEY="unit-test-secret")
    def test_sensitive_post_rate_limit_uses_validated_proxy_ip(self):
        cache.clear()
        factory = RequestFactory()
        middleware = SensitivePostRateLimitMiddleware(lambda request: HttpResponse("ok"))
        statuses = []
        for _ in range(11):
            request = factory.post("/account/login/")
            request.META["HTTP_X_REAL_IP"] = "203.0.113.9"
            statuses.append(middleware(request).status_code)
        self.assertEqual(statuses[:10], [200] * 10)
        self.assertEqual(statuses[10], 429)
        cache.clear()

    def test_sitemap_xml(self):
        res = self.client.get("/sitemap.xml")
        self.assertEqual(res.status_code, 200)
        self.assertIn("xml", res["Content-Type"])
        content = res.content.decode()
        self.assertIn("antique-gold-frame", content)
        self.assertIn("wall-frames", content)
