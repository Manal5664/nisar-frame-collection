from django.urls import path
from . import views

app_name = "orders"

urlpatterns = [
    path("checkout/", views.checkout, name="checkout"),
    path("calculate-shipping/", views.calculate_shipping_api, name="calculate_shipping_api"),
    path("order/success/<str:order_number>/", views.order_success, name="order_success"),
]
