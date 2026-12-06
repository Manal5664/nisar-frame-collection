from decimal import Decimal
from io import BytesIO
import os
import tempfile

from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.test import TestCase, Client
from django.urls import reverse
from django.contrib.auth.models import User
from catalog.models import Category, Product
from orders.models import Order, OrderItem
from core.models import StoreSettings


class StoreAdminTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.staff_user = User.objects.create_user(
            username="staff_admin",
            email="staff@tahirsframe.pk",
            password="staffpassword123",
            is_staff=True,
        )
        self.regular_user = User.objects.create_user(
            username="regular_cust",
            email="regular@example.com",
            password="custpassword123",
            is_staff=False,
        )
        self.category = Category.objects.create(name="Wall Frames", slug="wall-frames")
        self.product = Product.objects.create(
            name="Archived Frame",
            slug="archived-frame",
            sku="TF-F-ARC01",
            category=self.category,
            regular_price=Decimal("4000.00"),
            stock_quantity=10,
            is_active=True,
        )

    def use_temporary_media(self):
        temporary_media = tempfile.TemporaryDirectory()
        self.addCleanup(temporary_media.cleanup)
        media_override = override_settings(MEDIA_ROOT=temporary_media.name)
        media_override.enable()
        self.addCleanup(media_override.disable)
        return temporary_media.name

    @staticmethod
    def make_image_upload(name, image_format, color):
        content = BytesIO()
        Image.new("RGB", (32, 24), color=color).save(content, format=image_format)
        extension = {"JPEG": "jpeg", "PNG": "png", "WEBP": "webp"}[image_format]
        mime = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}[image_format]
        return SimpleUploadedFile(f"{name}.{extension}", content.getvalue(), content_type=mime)

    def test_admin_access_protection(self):
        # Unauthenticated user redirected to admin login
        res1 = self.client.get(reverse("store_admin:dashboard"))
        self.assertEqual(res1.status_code, 302)
        self.assertTrue(reverse("store_admin:login") in res1.url)

        # Regular customer redirected away
        self.client.login(username="regular_cust", password="custpassword123")
        res2 = self.client.get(reverse("store_admin:dashboard"))
        self.assertEqual(res2.status_code, 302)

        # Staff user allowed
        self.client.login(username="staff_admin", password="staffpassword123")
        res3 = self.client.get(reverse("store_admin:dashboard"))
        self.assertEqual(res3.status_code, 200)
        self.assertContains(res3, "Dashboard Overview")

    def test_common_login_routes_staff_to_admin_and_customers_cannot_mutate(self):
        login_response = self.client.post(reverse("accounts:login"), {
            "username": "staff_admin",
            "password": "staffpassword123",
        })
        self.assertRedirects(login_response, reverse("store_admin:dashboard"), fetch_redirect_response=False)

        self.client.post(reverse("accounts:logout"))
        self.client.login(username="regular_cust", password="custpassword123")
        response = self.client.post(reverse("store_admin:product_toggle_status", args=[self.product.id]))
        self.assertEqual(response.status_code, 302)
        self.product.refresh_from_db()
        self.assertTrue(self.product.is_active)

    def test_product_crud_and_storefront_visibility(self):
        self.client.login(username="staff_admin", password="staffpassword123")

        # 1. Admin creates a new mirror product
        create_data = {
            "name": "Bespoke Arched Wall Mirror",
            "sku": "TF-M-ARCH99",
            "category": self.category.id,
            "product_type": "MIRROR",
            "shape": "arch",
            "regular_price": "14500.00",
            "sale_price": "12900.00",
            "stock_quantity": "7",
            "low_stock_threshold": "2",
            "is_active": "on",
            "is_featured": "on",
        }
        res_create = self.client.post(reverse("store_admin:product_create"), create_data)
        self.assertEqual(res_create.status_code, 302)

        created_mirror = Product.objects.filter(sku="TF-M-ARCH99").first()
        self.assertIsNotNone(created_mirror)
        self.assertTrue(created_mirror.is_active)

        # 2. Verify it appears on the public storefront
        res_store = self.client.get(reverse("catalog:mirrors_list"))
        self.assertContains(res_store, "Bespoke Arched Wall Mirror")

        # 3. Admin unpublishes the product
        res_toggle = self.client.post(reverse("store_admin:product_toggle_status", kwargs={"product_id": created_mirror.id}))
        self.assertEqual(res_toggle.status_code, 302)
        created_mirror.refresh_from_db()
        self.assertFalse(created_mirror.is_active)

        # 4. Product should disappear from the public storefront
        public_client = Client()
        res_store_after = public_client.get(reverse("catalog:mirrors_list"))
        self.assertNotContains(res_store_after, "Bespoke Arched Wall Mirror")

        # 5. Admin edits the product
        edit_data = create_data.copy()
        edit_data["name"] = "Bespoke Arched Wall Mirror V2"
        edit_data["is_active"] = "on"
        res_edit = self.client.post(reverse("store_admin:product_edit", kwargs={"product_id": created_mirror.id}), edit_data)
        self.assertEqual(res_edit.status_code, 302)
        created_mirror.refresh_from_db()
        self.assertEqual(created_mirror.name, "Bespoke Arched Wall Mirror V2")
        self.assertTrue(created_mirror.is_active)

        # 6. Admin deletes the product
        res_del = self.client.post(reverse("store_admin:product_delete", kwargs={"product_id": created_mirror.id}))
        self.assertEqual(res_del.status_code, 302)
        self.assertFalse(Product.objects.filter(sku="TF-M-ARCH99").exists())

    def test_multiple_product_image_upload_gallery_and_management(self):
        self.use_temporary_media()
        self.client.login(username="staff_admin", password="staffpassword123")
        payload = {
            "name": "Gallery Verification Frame",
            "sku": "TF-GALLERY-TEST",
            "category": self.category.pk,
            "product_type": "FRAME",
            "regular_price": "2400.00",
            "stock_quantity": "8",
            "low_stock_threshold": "2",
            "is_active": "on",
        }
        initial_uploads = [
            self.make_image_upload(f"view-{index}", image_format, color)
            for index, (image_format, color) in enumerate([
                ("JPEG", "red"), ("PNG", "green"), ("WEBP", "blue"),
                ("JPEG", "gold"), ("PNG", "purple"),
            ])
        ]
        created = self.client.post(
            reverse("store_admin:product_create"),
            {**payload, "images": initial_uploads},
        )
        self.assertEqual(created.status_code, 302)

        product = Product.objects.get(sku="TF-GALLERY-TEST")
        images = list(product.images.order_by("ordering", "pk"))
        self.assertEqual(len(images), 5)
        self.assertEqual(sum(image.is_primary for image in images), 1)
        for image in images:
            self.assertTrue(image.image.storage.exists(image.image.name))

        admin_gallery = self.client.get(reverse("store_admin:product_edit", args=[product.pk]))
        self.assertEqual(admin_gallery.status_code, 200)
        self.assertEqual(admin_gallery.content.count(b"data-product-image-id="), 5)
        product_page = self.client.get(product.get_absolute_url())
        self.assertEqual(product_page.status_code, 200)
        self.assertEqual(product_page.content.count(b"data-gallery-image"), 5)
        for image in images:
            self.assertContains(product_page, image.image.url)
        listing_page = self.client.get(reverse("catalog:product_list"))
        self.assertContains(listing_page, product.primary_image.image.url)
        self.assertContains(listing_page, product.secondary_image.image.url)

        additional_uploads = [
            self.make_image_upload("extra-one", "WEBP", "orange"),
            self.make_image_upload("extra-two", "PNG", "teal"),
        ]
        edit_payload = {
            **payload,
            "name": product.name,
            "sku": product.sku,
            "regular_price": str(product.regular_price),
        }
        edited = self.client.post(
            reverse("store_admin:product_edit", args=[product.pk]),
            {**edit_payload, "images": additional_uploads},
        )
        self.assertEqual(edited.status_code, 302)
        self.assertEqual(product.images.count(), 7)

        old_primary = product.images.get(is_primary=True)
        new_primary = product.images.exclude(pk=old_primary.pk).first()
        changed = self.client.post(reverse("store_admin:product_image_set_primary", args=[new_primary.pk]))
        self.assertEqual(changed.status_code, 302)
        product.refresh_from_db()
        self.assertEqual(product.images.filter(is_primary=True).count(), 1)
        self.assertEqual(product.images.get(is_primary=True).pk, new_primary.pk)

        before_move = list(product.images.order_by("ordering", "pk"))
        last_image = before_move[-1]
        moved = self.client.post(reverse("store_admin:product_image_move", args=[last_image.pk, "up"]))
        self.assertEqual(moved.status_code, 302)
        last_image.refresh_from_db()
        self.assertLess(last_image.ordering, before_move[-1].ordering + 1)
        self.assertEqual(list(product.images.order_by("ordering", "pk"))[-2].pk, last_image.pk)

        primary_to_delete = product.images.get(is_primary=True)
        deleted_file = primary_to_delete.image.path
        with self.captureOnCommitCallbacks(execute=True):
            deleted = self.client.post(reverse("store_admin:product_image_delete", args=[primary_to_delete.pk]))
        self.assertEqual(deleted.status_code, 302)
        self.assertFalse(os.path.exists(deleted_file))
        remaining = product.images.filter(is_primary=True)
        self.assertEqual(remaining.count(), 1)
        refreshed_gallery = self.client.get(reverse("store_admin:product_edit", args=[product.pk]))
        self.assertEqual(refreshed_gallery.content.count(b"data-product-image-id="), 6)

    def test_invalid_product_image_upload_is_reported_without_creating_product(self):
        self.client.login(username="staff_admin", password="staffpassword123")
        invalid = SimpleUploadedFile("not-an-image.jpg", b"not image data", content_type="image/jpeg")
        response = self.client.post(
            reverse("store_admin:product_create"),
            {
                "name": "Rejected Image Product",
                "sku": "TF-INVALID-IMAGE",
                "category": self.category.pk,
                "regular_price": "1000.00",
                "images": [invalid],
            },
            follow=True,
        )
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "not a valid, readable image")
        self.assertFalse(Product.objects.filter(sku="TF-INVALID-IMAGE").exists())

    def test_order_status_update_and_cancellation_stock_restoration(self):
        self.client.login(username="staff_admin", password="staffpassword123")

        # Create an order with 2 units of self.product (stock initially 10)
        self.product.stock_quantity = 8  # after purchase
        self.product.save()

        order = Order.objects.create(
            full_name="Farhan Saeed",
            phone_number="03001234999",
            email="farhan@test.pk",
            address_line="DHA Phase 6",
            city="Lahore",
            subtotal=Decimal("8000.00"),
            delivery_fee=Decimal("0.00"),
            grand_total=Decimal("8000.00"),
            status="PENDING",
        )
        OrderItem.objects.create(
            order=order,
            product=self.product,
            product_name_snapshot=self.product.name,
            sku_snapshot=self.product.sku,
            unit_price_snapshot=self.product.price,
            quantity=2,
            line_total=Decimal("8000.00"),
        )

        # Admin changes status to SHIPPED
        res_ship = self.client.post(reverse("store_admin:order_detail", kwargs={"order_number": order.order_number}), {
            "status": "SHIPPED",
            "note": "Handed to Call Courier",
            "admin_notes": "Internal verification complete",
        })
        self.assertEqual(res_ship.status_code, 302)
        order.refresh_from_db()
        self.assertEqual(order.status, "SHIPPED")
        self.assertEqual(order.admin_notes, "Internal verification complete")

        # Admin cancels order -> Stock must be restored from 8 to 10
        res_cancel = self.client.post(reverse("store_admin:order_detail", kwargs={"order_number": order.order_number}), {
            "status": "CANCELLED",
            "note": "Customer requested cancellation before dispatch",
        })
        self.assertEqual(res_cancel.status_code, 302)
        order.refresh_from_db()
        self.assertEqual(order.status, "CANCELLED")

        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 10)

    def test_inventory_quick_update(self):
        self.client.login(username="staff_admin", password="staffpassword123")
        res = self.client.post(reverse("store_admin:inventory"), {
            "product_id": self.product.id,
            "stock_quantity": 25,
        })
        self.assertEqual(res.status_code, 302)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 25)

    def test_store_settings_update(self):
        self.client.login(username="staff_admin", password="staffpassword123")
        res = self.client.post(reverse("store_admin:settings"), {
            "store_name": "Tahir's Frame Official",
            "tagline": "Finest Handcrafted Framing in Pakistan",
            "phone": "+92 42 35750000",
            "whatsapp": "+92 300 9999999",
            "email": "contact@tahirsframe.pk",
            "address": "Showroom 12, Main Boulevard, Gulberg, Lahore",
            "delivery_fee": "300.00",
            "free_delivery_threshold": "6000.00",
            "announcement_text": "Eid Festival Sale — Flat 15% Off Handcrafted Frames",
            "is_announcement_active": "on",
            "hero_heading": "Bespoke Art & Wall Mirror Studio",
            "hero_subheading": "Museum-grade framing designed for modern living.",
            "hero_button_text_1": "DISCOVER FRAMES",
            "hero_button_link_1": "/frames/",
            "hero_button_text_2": "DISCOVER MIRRORS",
            "hero_button_link_2": "/mirrors/",
        })
        self.assertEqual(res.status_code, 302)
        settings = StoreSettings.get_settings()
        self.assertEqual(settings.store_name, "Tahir's Frame Official")
        self.assertEqual(settings.delivery_fee, Decimal("300.00"))
        self.assertEqual(settings.free_delivery_threshold, Decimal("6000.00"))
