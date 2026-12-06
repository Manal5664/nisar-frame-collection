from django.urls import path
from . import views

app_name = "catalog"

urlpatterns = [
    path("shop/", views.product_list, name="product_list"),
    path("frames/", views.frames_list, name="frames_list"),
    path("mirrors/", views.mirrors_list, name="mirrors_list"),
    path("category/<slug:slug>/", views.category_detail, name="category_detail"),
    path("product/<slug:slug>/", views.product_detail, name="product_detail"),
    path("search/", views.search, name="search"),
]
