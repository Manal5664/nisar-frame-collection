from decimal import Decimal
from django.test import TestCase, Client
from django.urls import reverse
from django.contrib.auth.models import User
from orders.models import Order


class CustomerAccountTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.user1 = User.objects.create_user(
            username="customer1@example.com",
            email="customer1@example.com",
            password="password123",
            first_name="Ahmed",
            last_name="Raza",
        )
        self.user2 = User.objects.create_user(
            username="customer2@example.com",
            email="customer2@example.com",
            password="password123",
            first_name="Bilal",
            last_name="Saeed",
        )

        self.order1 = Order.objects.create(
            customer=self.user1,
            full_name="Ahmed Raza",
            phone_number="03001112233",
            email="customer1@example.com",
            address_line="Block A",
            city="Lahore",
            subtotal=Decimal("5000.00"),
            delivery_fee=Decimal("0.00"),
            grand_total=Decimal("5000.00"),
            status="PENDING",
        )

    def test_customer_registration(self):
        # Successful registration
        res = self.client.post(reverse("accounts:register"), {
            "first_name": "Hamza",
            "last_name": "Ali",
            "email": "newcustomer@example.com",
            "phone": "03111234567",
            "password": "securepass123",
            "confirm_password": "securepass123",
        })
        self.assertEqual(res.status_code, 302)
        new_u = User.objects.filter(email="newcustomer@example.com").first()
        self.assertIsNotNone(new_u)
        self.assertEqual(new_u.profile.phone_number, "03111234567")

        # Password mismatch error (ensure client is unauthenticated)
        self.client.logout()
        res_mismatch = self.client.post(reverse("accounts:register"), {
            "email": "mismatch@example.com",
            "password": "password1",
            "confirm_password": "password2",
        })
        self.assertEqual(res_mismatch.status_code, 200)
        self.assertContains(res_mismatch, "Passwords do not match")

    def test_customer_login_by_username_and_email(self):
        # Login by email
        res1 = self.client.post(reverse("accounts:login"), {
            "username": "customer1@example.com",
            "password": "password123",
        })
        self.assertEqual(res1.status_code, 302)
        self.assertEqual(res1.url, reverse("accounts:dashboard"))

        # Logout
        self.client.post(reverse("accounts:logout"))

        # Login with bad credentials fails
        res_fail = self.client.post(reverse("accounts:login"), {
            "username": "customer1@example.com",
            "password": "wrongpassword",
        })
        self.assertEqual(res_fail.status_code, 200)
        self.assertContains(res_fail, "Invalid email or password")

    def test_authorization_protection_between_customers(self):
        # User 2 logs in
        self.client.login(username="customer2@example.com", password="password123")

        # User 2 attempts to view User 1's order
        res = self.client.get(reverse("accounts:order_detail", kwargs={"order_number": self.order1.order_number}))
        # Must return 404 (Forbidden to access another user's private order)
        self.assertEqual(res.status_code, 404)

        # User 1 logs in
        self.client.login(username="customer1@example.com", password="password123")
        res_ok = self.client.get(reverse("accounts:order_detail", kwargs={"order_number": self.order1.order_number}))
        self.assertEqual(res_ok.status_code, 200)
        self.assertContains(res_ok, f"Order #{self.order1.order_number}")

    def test_profile_update(self):
        self.client.login(username="customer1@example.com", password="password123")
        res = self.client.post(reverse("accounts:profile"), {
            "first_name": "Ahmed Updated",
            "last_name": "Raza",
            "phone_number": "03009998877",
            "default_address": "New House 10",
            "city": "Islamabad",
            "postal_code": "44000",
        })
        self.assertEqual(res.status_code, 302)
        self.user1.refresh_from_db()
        self.assertEqual(self.user1.first_name, "Ahmed Updated")
        self.assertEqual(self.user1.profile.phone_number, "03009998877")
        self.assertEqual(self.user1.profile.city, "Islamabad")
