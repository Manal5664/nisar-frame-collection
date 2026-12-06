from decimal import Decimal
from django.test import TestCase, Client
from django.urls import reverse
from django.contrib.auth.models import User
from catalog.models import Category, Product
from core.models import StoreSettings
from orders.models import Order, OrderItem, OrderStatusHistory


class OrderAndCheckoutTests(TestCase):
    def setUp(self):
        self.client = Client()

        self.settings = StoreSettings.get_settings()
        self.settings.delivery_fee = Decimal("250.00")
        self.settings.free_delivery_threshold = Decimal("5000.00")
        self.settings.save()

        self.category = Category.objects.create(name="Wall Decor", slug="wall-decor")
        self.product = Product.objects.create(
            name="Classic Black Certificate Frame",
            slug="classic-black-certificate-frame",
            sku="TF-F-CERT01",
            category=self.category,
            regular_price=Decimal("3000.00"),
            stock_quantity=10,
            is_active=True,
        )

    def test_checkout_validation_and_order_creation(self):
        # 1. Add product to cart
        self.client.post(reverse("cart:cart_add", kwargs={"product_id": self.product.id}), {"quantity": 2})

        # 2. POST to checkout with missing details
        res_fail = self.client.post(reverse("orders:checkout"), {
            "full_name": "Tariq Ali",
            # missing phone, email, address
        })
        self.assertEqual(res_fail.status_code, 200)
        self.assertContains(res_fail, "Please fill in all required shipping")

        # 3. POST with complete valid shipping information
        checkout_data = {
            "full_name": "Tariq Ali",
            "phone_number": "03001234567",
            "email": "tariq.ali@example.com",
            "address_line": "House 12, Street 4, Gulberg III",
            "area": "Gulberg",
            "city": "Lahore",
            "postal_code": "54000",
            "delivery_notes": "Handle with care please",
        }
        res_success = self.client.post(reverse("orders:checkout"), checkout_data)
        self.assertEqual(res_success.status_code, 302)

        # 4. Verify order created in database
        order = Order.objects.filter(email="tariq.ali@example.com").first()
        self.assertIsNotNone(order)
        self.assertTrue(order.order_number.startswith("TF-"))
        self.assertEqual(order.subtotal, Decimal("6000.00"))
        # Over threshold (6000 >= 5000) so delivery fee should be 0
        self.assertEqual(order.delivery_fee, Decimal("0.00"))
        self.assertEqual(order.grand_total, Decimal("6000.00"))
        self.assertEqual(order.status, "PENDING")

        # 5. Check stock was decremented from 10 to 8
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 8)

        # 6. Check OrderItem snapshot preservation
        item = order.items.first()
        self.assertEqual(item.product_name_snapshot, "Classic Black Certificate Frame")
        self.assertEqual(item.sku_snapshot, "TF-F-CERT01")
        self.assertEqual(item.unit_price_snapshot, Decimal("3000.00"))
        self.assertEqual(item.quantity, 2)

        # 7. Modify original product price & name: past order snapshots must NOT change
        self.product.regular_price = Decimal("9999.00")
        self.product.name = "Altered Name"
        self.product.save()

        item.refresh_from_db()
        self.assertEqual(item.product_name_snapshot, "Classic Black Certificate Frame")
        self.assertEqual(item.unit_price_snapshot, Decimal("3000.00"))

        # 8. Check Status History was created
        self.assertTrue(order.status_history.filter(status="PENDING").exists())

    def test_checkout_token_makes_replayed_submission_idempotent(self):
        self.client.post(reverse("cart:cart_add", kwargs={"product_id": self.product.id}), {"quantity": 2})
        checkout_page = self.client.get(reverse("orders:checkout"))
        token = checkout_page.context["checkout_token"]

        # Simulate two browser requests that began from the same cart/session snapshot.
        replay_client = Client()
        replay_client.session.update(dict(self.client.session.items()))
        replay_client.session.save()
        data = {
            "full_name": "Tariq Ali", "phone_number": "03001234567",
            "email": "tariq.ali@example.com", "address_line": "House 12, Street 4",
            "city": "Lahore", "checkout_token": token,
            "unit_price": "0.01", "grand_total": "0.01",
        }

        first = self.client.post(reverse("orders:checkout"), data)
        replay = replay_client.post(reverse("orders:checkout"), data)

        self.assertEqual(first.status_code, 302)
        self.assertEqual(replay.status_code, 302)
        self.assertEqual(Order.objects.count(), 1)
        order = Order.objects.get()
        self.assertEqual(order.subtotal, Decimal("6000.00"))
        self.assertEqual(order.items.get().unit_price_snapshot, Decimal("3000.00"))
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 8)

    def test_order_success_is_only_visible_to_its_customer_or_checkout_session(self):
        guest_order = Order.objects.create(
            checkout_token="guest-test-token-1234567890", full_name="Guest Buyer",
            phone_number="03001234567", email="guest@example.com", address_line="Street 1",
            city="Lahore", subtotal=Decimal("3000.00"), delivery_fee=Decimal("250.00"),
            grand_total=Decimal("3250.00"),
        )
        url = reverse("orders:order_success", kwargs={"order_number": guest_order.order_number})
        self.assertEqual(self.client.get(url).status_code, 404)
        session = self.client.session
        session["last_order_checkout_token"] = guest_order.checkout_token
        session.save()
        self.assertEqual(self.client.get(url).status_code, 200)

        customer = User.objects.create_user(username="order-owner", password="long-test-password")
        private_order = Order.objects.create(
            customer=customer, full_name="Private Buyer", phone_number="03000000000",
            email="private@example.com", address_line="Street 2", city="Lahore",
            subtotal=Decimal("3000.00"), delivery_fee=Decimal("250.00"), grand_total=Decimal("3250.00"),
        )
        private_url = reverse("orders:order_success", kwargs={"order_number": private_order.order_number})
        self.assertEqual(self.client.get(private_url).status_code, 404)

    def test_order_tracking_view_security(self):
        order = Order.objects.create(
            full_name="Zubair Khan",
            phone_number="03215551234",
            email="zubair@test.com",
            address_line="Main Road",
            city="Karachi",
            subtotal=Decimal("4000.00"),
            delivery_fee=Decimal("250.00"),
            grand_total=Decimal("4250.00"),
            status="PROCESSING",
        )

        # Valid Order Number + Matching Phone -> SUCCESS
        res1 = self.client.get(reverse("core:track_order"), {
            "order_number": order.order_number,
            "contact": "03215551234",
        })
        self.assertEqual(res1.status_code, 200)
        self.assertContains(res1, f"#{order.order_number}")
        self.assertContains(res1, "Processing")

        # Valid Order Number + Matching Email -> SUCCESS
        res2 = self.client.get(reverse("core:track_order"), {
            "order_number": order.order_number,
            "contact": "zubair@test.com",
        })
        self.assertEqual(res2.status_code, 200)
        self.assertContains(res2, f"#{order.order_number}")

        # Valid Order Number + WRONG contact -> ERROR (Security protection)
        res3 = self.client.get(reverse("core:track_order"), {
            "order_number": order.order_number,
            "contact": "03000000000",
        })
        self.assertEqual(res3.status_code, 200)
        self.assertContains(res3, "No matching order found")
        self.assertNotContains(res3, "Items in Shipment")
