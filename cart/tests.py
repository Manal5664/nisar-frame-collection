from decimal import Decimal
from django.test import TestCase, Client, RequestFactory
from django.contrib.sessions.middleware import SessionMiddleware
from django.urls import reverse
from catalog.models import Category, Product
from core.models import StoreSettings
from cart.cart import Cart, CART_SESSION_ID


class CartUnitAndIntegrationTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.factory = RequestFactory()
        
        self.settings = StoreSettings.get_settings()
        self.settings.delivery_fee = Decimal("250.00")
        self.settings.free_delivery_threshold = Decimal("5000.00")
        self.settings.save()

        self.category = Category.objects.create(name="Frames", slug="frames")
        self.product = Product.objects.create(
            name="Teak Wall Frame",
            slug="teak-wall-frame",
            sku="TF-F-TK01",
            category=self.category,
            regular_price=Decimal("2000.00"),
            stock_quantity=5,
            is_active=True,
        )

    def _get_request_with_session(self):
        request = self.factory.get("/")
        middleware = SessionMiddleware(lambda req: None)
        middleware.process_request(request)
        request.session.save()
        return request

    def test_cart_add_and_stock_limits(self):
        request = self._get_request_with_session()
        cart = Cart(request)

        # Add 2 units
        success, msg = cart.add(self.product, quantity=2)
        self.assertTrue(success)
        self.assertEqual(len(cart), 2)
        self.assertEqual(cart.get_subtotal(), Decimal("4000.00"))

        # Try adding 10 more (available is 5 total)
        success, msg = cart.add(self.product, quantity=10)
        self.assertTrue(success)
        # Should be capped at available stock (5)
        self.assertEqual(len(cart), 5)
        self.assertEqual(cart.get_subtotal(), Decimal("10000.00"))

    def test_delivery_fee_and_free_threshold(self):
        request = self._get_request_with_session()
        cart = Cart(request)

        # Subtotal: 2000 (< 5000) -> delivery fee should be 250
        cart.add(self.product, quantity=1)
        self.assertEqual(cart.get_delivery_fee(), Decimal("250.00"))
        self.assertEqual(cart.get_grand_total(), Decimal("2250.00"))
        self.assertFalse(cart.is_free_delivery_eligible())

        # Subtotal: 6000 (>= 5000) -> delivery fee should be 0
        cart.add(self.product, quantity=3, override_quantity=True)
        self.assertEqual(cart.get_subtotal(), Decimal("6000.00"))
        self.assertEqual(cart.get_delivery_fee(), Decimal("0.00"))
        self.assertEqual(cart.get_grand_total(), Decimal("6000.00"))
        self.assertTrue(cart.is_free_delivery_eligible())

    def test_cart_views_add_and_remove(self):
        # Add to cart via POST
        response = self.client.post(reverse("cart:cart_add", kwargs={"product_id": self.product.id}), {
            "quantity": 2,
        })
        self.assertEqual(response.status_code, 302)

        # Check cart detail page
        response = self.client.get(reverse("cart:cart_detail"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Teak Wall Frame")
        self.assertContains(response, "Rs. 4,000")

        # Remove item
        response = self.client.post(reverse("cart:cart_remove", kwargs={"product_id": self.product.id}))
        self.assertEqual(response.status_code, 302)

        # Cart should be empty
        response = self.client.get(reverse("cart:cart_detail"))
        self.assertContains(response, "Your cart is currently empty")

    def test_cart_add_displays_success_toast(self):
        response = self.client.post(
            reverse("cart:cart_add", kwargs={"product_id": self.product.id}),
            {"quantity": 1},
            follow=True,
        )

        self.assertContains(response, f"Added to your cart: {self.product.name}.")
        self.assertContains(response, 'class="site-toast')

    def test_open_redirect_protection(self):
        # Attempt open redirect
        response = self.client.post(reverse("cart:cart_add", kwargs={"product_id": self.product.id}), {
            "quantity": 1,
            "next": "https://evil-attacker.com",
        })
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.url, reverse("cart:cart_detail"))
