from django.urls import path
from . import views

app_name = "store_admin"

urlpatterns = [
    path("login/", views.admin_login, name="login"),
    path("logout/", views.admin_logout, name="logout"),
    path("", views.dashboard, name="dashboard"),
    
    # Products
    path("products/", views.product_list, name="product_list"),
    path("products/create/", views.product_create, name="product_create"),
    path("products/<int:product_id>/edit/", views.product_edit, name="product_edit"),
    path("products/<int:product_id>/delete/", views.product_delete, name="product_delete"),
    path("products/<int:product_id>/toggle-status/", views.product_toggle_status, name="product_toggle_status"),
    path("images/<int:image_id>/delete/", views.product_image_delete, name="product_image_delete"),
    path("images/<int:image_id>/set-primary/", views.product_image_set_primary, name="product_image_set_primary"),
    path("images/<int:image_id>/move/<str:direction>/", views.product_image_move, name="product_image_move"),

    # Categories
    path("categories/", views.category_list, name="category_list"),
    path("categories/create/", views.category_create, name="category_create"),
    path("categories/<int:category_id>/edit/", views.category_edit, name="category_edit"),
    path("categories/<int:category_id>/delete/", views.category_delete, name="category_delete"),

    # Orders
    path("orders/", views.order_list, name="order_list"),
    path("orders/<str:order_number>/", views.order_detail, name="order_detail"),

    # Customers & Inventory
    path("inventory/", views.inventory, name="inventory"),
    path("customers/", views.customer_list, name="customer_list"),

    # Shipping Management
    path("shipping/", views.shipping_settings_view, name="shipping_settings"),
    path("shipping/rates/add/", views.city_shipping_add, name="city_shipping_add"),
    path("shipping/rates/<int:rate_id>/edit/", views.city_shipping_edit, name="city_shipping_edit"),
    path("shipping/rates/<int:rate_id>/toggle/", views.city_shipping_toggle, name="city_shipping_toggle"),
    path("shipping/rates/<int:rate_id>/delete/", views.city_shipping_delete, name="city_shipping_delete"),

    # Store Settings & Homepage
    path("settings/", views.store_settings_view, name="settings"),
]
