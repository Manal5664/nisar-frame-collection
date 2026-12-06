from django.contrib.sitemaps import Sitemap
from django.urls import reverse
from catalog.models import Product, Category


class ProductSitemap(Sitemap):
    changefreq = "weekly"
    priority = 0.9

    def items(self):
        return Product.objects.filter(is_active=True).order_by("-updated_at")

    def lastmod(self, obj):
        return obj.updated_at

    def location(self, obj):
        return obj.get_absolute_url()


class CategorySitemap(Sitemap):
    changefreq = "weekly"
    priority = 0.8

    def items(self):
        return Category.objects.filter(is_active=True).order_by("name")

    def lastmod(self, obj):
        return obj.updated_at

    def location(self, obj):
        return obj.get_absolute_url()


class StaticViewSitemap(Sitemap):
    priority = 0.6
    changefreq = "monthly"

    def items(self):
        return [
            "core:home",
            "catalog:product_list",
            "catalog:frames_list",
            "catalog:mirrors_list",
            "core:about",
            "core:contact",
            "core:faq",
            "core:shipping_policy",
            "core:return_policy",
        ]

    def location(self, item):
        return reverse(item)
