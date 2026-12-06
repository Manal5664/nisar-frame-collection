"""Synthetic shopper journey. Use only with config.settings_loadtest or staging."""
import os
import re
import uuid

from locust import HttpUser, between, task

PRODUCT_PATH = os.getenv("LOADTEST_PRODUCT_PATH", "/product/synthetic-load-test-frame/")


def csrf_token(response):
    found = re.search(r'name=["\']csrfmiddlewaretoken["\'][^>]*value=["\']([^"\']+)', response.text)
    if not found:
        found = re.search(r'value=["\']([^"\']+)["\'][^>]*name=["\']csrfmiddlewaretoken', response.text)
    return found.group(1) if found else ""


class StoreCustomer(HttpUser):
    wait_time = between(1, 2.5)

    def on_start(self):
        self.ordered = False
        self.client.get("/", name="homepage")
        self.client.get("/shop/", name="product listing")

    @task(5)
    def browse(self):
        self.client.get("/", name="homepage")
        self.client.get("/shop/", name="product listing")
        self.client.get("/search/?q=frame", name="search")
        self.client.get(PRODUCT_PATH, name="product detail")
        response = self.client.get(PRODUCT_PATH, name="product detail image page")
        match = re.search(r'<img[^>]+src=["\']([^"\']+/media/[^"\']+)', response.text)
        if match:
            self.client.get(match.group(1), name="product image")

    @task(1)
    def synthetic_customer_checkout(self):
        if os.getenv("LOADTEST_CHECKOUT_ENABLED", "1") != "1":
            self.client.get("/account/register/", name="registration form")
            self.client.get("/account/login/", name="login form")
            return
        if self.ordered:
            self.client.get("/cart/", name="cart")
            return
        self.ordered = True
        signup = self.client.get("/account/register/", name="registration form")
        token = csrf_token(signup)
        email = "load-" + uuid.uuid4().hex + "@example.invalid"
        headers = {"X-CSRFToken": token, "Referer": self.host + "/account/register/"}
        self.client.post(
            "/account/register/",
            {"first_name": "Load", "last_name": "Test", "email": email, "phone": "03000000000",
             "password": "Synthetic-Only-Password-4821", "confirm_password": "Synthetic-Only-Password-4821",
             "csrfmiddlewaretoken": token},
            headers=headers, name="synthetic registration",
        )
        product_page = self.client.get(PRODUCT_PATH, name="checkout product")
        csrf = self.client.cookies.get("csrftoken", "")
        add_action = re.search(r'action=["\'](/cart/add/\d+/)["\']', product_page.text)
        if not add_action:
            self.environment.events.request.fire(request_type="FLOW", name="synthetic checkout setup", response_time=0, response_length=0, exception=RuntimeError("Synthetic product was not listed"), context={})
            return
        cart_response = self.client.post(
            add_action.group(1), {"quantity": 1, "csrfmiddlewaretoken": csrf},
            headers={"X-CSRFToken": csrf, "Referer": self.host + PRODUCT_PATH},
            name="add to cart",
        )
        if cart_response.status_code >= 400:
            self.environment.events.request.fire(request_type="FLOW", name="synthetic checkout setup", response_time=0, response_length=0, exception=RuntimeError("Synthetic product/cart setup failed"), context={})
            return
        checkout = self.client.get("/checkout/", name="checkout page")
        checkout_csrf = self.client.cookies.get("csrftoken", "")
        token_match = re.search(r'name=["\']checkout_token["\'][^>]*value=["\']([^"\']+)', checkout.text)
        token_value = token_match.group(1) if token_match else ""
        payload = {
            "full_name": "Synthetic Load Customer", "phone_number": "03000000000",
            "email": email, "address_line": "Synthetic test address", "area": "Load test",
            "city": "Karachi", "postal_code": "00000", "delivery_notes": "Synthetic only",
            "checkout_token": token_value, "csrfmiddlewaretoken": checkout_csrf,
        }
        with self.client.post(
            "/checkout/", payload,
            headers={"X-CSRFToken": checkout_csrf, "Referer": self.host + "/checkout/"},
            name="synthetic checkout", catch_response=True,
        ) as response:
            if response.status_code not in (200, 302):
                response.failure(f"Checkout returned HTTP {response.status_code} at {response.url}: {response.text[:240].replace(chr(10), ' ')}")
            elif "/order/success/" not in response.url:
                response.failure(f"Checkout did not reach confirmation (HTTP {response.status_code}, {response.url}): {response.text[:240].replace(chr(10), ' ')}")
