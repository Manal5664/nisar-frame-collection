from django.db import migrations, models
from django.db.models import Q


def normalize_primary_images(apps, schema_editor):
    ProductImage = apps.get_model("catalog", "ProductImage")
    alias = schema_editor.connection.alias
    product_ids = (
        ProductImage.objects.using(alias)
        .order_by()
        .values_list("product_id", flat=True)
        .distinct()
    )
    for product_id in product_ids.iterator():
        images = list(
            ProductImage.objects.using(alias)
            .filter(product_id=product_id)
            .order_by("-is_primary", "ordering", "pk")
            .values_list("pk", flat=True)
        )
        if images:
            ProductImage.objects.using(alias).filter(product_id=product_id).update(is_primary=False)
            ProductImage.objects.using(alias).filter(pk=images[0]).update(is_primary=True)


class Migration(migrations.Migration):
    # PostgreSQL must commit data updates before building the partial unique index.
    atomic = False

    dependencies = [("catalog", "0001_initial")]

    operations = [
        migrations.RunPython(normalize_primary_images, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="productimage",
            constraint=models.UniqueConstraint(
                fields=("product",),
                condition=Q(is_primary=True),
                name="catalog_one_primary_image_per_product",
            ),
        ),
    ]
