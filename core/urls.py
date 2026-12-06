from django.urls import path
from . import views

app_name = "core"

urlpatterns = [
    path("", views.home, name="home"),
    path("about-us/", views.about, name="about"),
    path("contact/", views.contact, name="contact"),
    path("faq/", views.faq, name="faq"),
    path("track-order/", views.track_order, name="track_order"),
    path("shipping-policy/", views.shipping_policy, name="shipping_policy"),
    path("return-policy/", views.return_policy, name="return_policy"),
    path("privacy-policy/", views.privacy_policy, name="privacy_policy"),
    path("terms-and-conditions/", views.terms, name="terms"),
    path("robots.txt", views.robots_txt, name="robots_txt"),
]
