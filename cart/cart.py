from decimal import Decimal
from catalog.models import Product
from core.models import StoreSettings


CART_SESSION_ID = "tahirs_frame_cart"


class Cart:
    def __init__(self, request):
        self.session = request.session
        cart = self.session.get(CART_SESSION_ID)
        if not cart:
            cart = self.session[CART_SESSION_ID] = {}
        self.cart = cart

    def add(self, product, quantity=1, override_quantity=False):
        """
        Add a product to the cart or update its quantity.
        Stock limits are enforced server-side.
        """
        product_id = str(product.id)
        if product.stock_quantity <= 0:
            return False, "This item is currently out of stock."

        current_qty = self.cart.get(product_id, {}).get("quantity", 0)
        
        if override_quantity:
            new_qty = quantity
        else:
            new_qty = current_qty + quantity

        # Enforce stock limit
        if new_qty > product.stock_quantity:
            new_qty = product.stock_quantity
            message = f"Only {product.stock_quantity} available in stock. Quantity adjusted."
        else:
            message = "Cart updated successfully."

        if new_qty <= 0:
            self.remove(product)
            return True, "Item removed from cart."

        # We do NOT store client-submitted prices. We only store product ID & quantity.
        self.cart[product_id] = {
            "quantity": new_qty,
        }
        self.save()
        return True, message

    def save(self):
        self.session[CART_SESSION_ID] = self.cart
        self.session.modified = True

    def remove(self, product):
        product_id = str(product.id)
        if product_id in self.cart:
            del self.cart[product_id]
            self.save()

    def clear(self):
        self.session[CART_SESSION_ID] = {}
        self.save()

    def __iter__(self):
        """
        Iterate over the items in the cart, fetching authoritative, fresh product
        data and prices directly from PostgreSQL.
        """
        product_ids = self.cart.keys()
        products = Product.objects.filter(id__in=product_ids)
        product_map = {str(p.id): p for p in products}

        cart_copy = self.cart.copy()
        for product_id, item in cart_copy.items():
            product = product_map.get(product_id)
            if not product or not product.is_active or product.stock_quantity <= 0:
                # Silently prune obsolete or out of stock items
                continue

            # Ensure quantity does not exceed real database stock
            real_quantity = min(item["quantity"], product.stock_quantity)
            price = Decimal(str(product.price))
            line_total = price * real_quantity

            yield {
                "product": product,
                "quantity": real_quantity,
                "price": price,
                "line_total": line_total,
                "product_id": product.id,
            }

    def __len__(self):
        """Return total count of valid items in the cart."""
        return sum(item["quantity"] for item in self)

    def get_subtotal(self):
        """Calculate authoritative subtotal from database prices."""
        return sum(item["line_total"] for item in self)

    def get_shipping_details(self, city_name=None):
        """Authoritative shipping calculation from StoreSettings & CityShippingRates."""
        settings = StoreSettings.get_settings()
        return settings.calculate_shipping(city_name=city_name, subtotal=self.get_subtotal())

    def get_delivery_fee(self, city_name=None):
        """Determine delivery fee using StoreSettings, city overrides, and free threshold."""
        if self.get_subtotal() == 0:
            return Decimal("0.00")
        return self.get_shipping_details(city_name=city_name)["delivery_fee"]

    def get_grand_total(self, city_name=None):
        """Subtotal + Delivery Fee."""
        return self.get_subtotal() + self.get_delivery_fee(city_name=city_name)

    def is_free_delivery_eligible(self):
        return self.get_shipping_details()["eligible_for_free"]

    def amount_needed_for_free_delivery(self):
        return self.get_shipping_details()["amount_needed_for_free"]

    def get_estimated_delivery_days(self, city_name=None):
        return self.get_shipping_details(city_name=city_name)["estimated_delivery_days"]
