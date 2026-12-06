import os
import warnings
from pathlib import PurePosixPath

from PIL import Image, UnidentifiedImageError
from django.core.exceptions import ValidationError
from django.utils.text import get_valid_filename


MAX_PRODUCT_IMAGE_SIZE = 10 * 1024 * 1024
MAX_PRODUCT_IMAGE_PIXELS = 40_000_000
MAX_PRODUCT_IMAGES_PER_REQUEST = 20
MAX_PRODUCT_IMAGE_BATCH_SIZE = 50 * 1024 * 1024
SUPPORTED_IMAGE_FORMATS = {
    "JPEG": ".jpg",
    "PNG": ".png",
    "WEBP": ".webp",
}


def validate_product_images(files):
    files = list(files)
    if len(files) > MAX_PRODUCT_IMAGES_PER_REQUEST:
        raise ValidationError(f"Upload no more than {MAX_PRODUCT_IMAGES_PER_REQUEST} images at a time.")

    total_size = 0
    for uploaded in files:
        total_size += uploaded.size
        if uploaded.size <= 0:
            raise ValidationError(f"{uploaded.name}: the file is empty.")
        if uploaded.size > MAX_PRODUCT_IMAGE_SIZE:
            raise ValidationError(f"{uploaded.name}: each image must be 10 MB or smaller.")

        try:
            uploaded.seek(0)
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(uploaded) as image:
                    image_format = image.format
                    if image.width * image.height > MAX_PRODUCT_IMAGE_PIXELS:
                        raise ValidationError(f"{uploaded.name}: images must be 40 megapixels or smaller.")
                    image.verify()
            uploaded.seek(0)
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(uploaded) as image:
                    if image.width * image.height > MAX_PRODUCT_IMAGE_PIXELS:
                        raise ValidationError(f"{uploaded.name}: images must be 40 megapixels or smaller.")
                    image.load()
        except ValidationError:
            raise
        except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
            raise ValidationError(f"{uploaded.name}: this is not a valid, readable image.") from exc
        finally:
            uploaded.seek(0)

        extension = SUPPORTED_IMAGE_FORMATS.get(image_format)
        if not extension:
            raise ValidationError(f"{uploaded.name}: use a JPEG, PNG, or WebP image.")

        original_name = PurePosixPath(str(uploaded.name).replace("\\", "/")).name
        stem = get_valid_filename(os.path.splitext(original_name)[0])[:100] or "product-image"
        uploaded.name = f"{stem}{extension}"

    if total_size > MAX_PRODUCT_IMAGE_BATCH_SIZE:
        raise ValidationError("The combined image upload must be 50 MB or smaller.")
    return files
