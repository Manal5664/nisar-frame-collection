# Homepage imagery

The homepage uses the locally stored gallery-wall photograph in an editorial split layout. The text sits on a warm ivory panel; the image fills the right-hand panel without an overlay.

- Hero image: `static/images/gallery-wall-hero.webp` (951 × 533, approximately 85 KB).
- The hero image is loaded eagerly with high fetch priority. Images below the hero use lazy loading.
- Product and category imagery is rendered from the current catalog records. The inspiration gallery is editorial and is not a product list.
- No homepage video or external image URL is used.

Only replace the hero asset with an image the business has rights to use. Keep the local static path, descriptive alternative text, and intrinsic dimensions in `templates/core/home.html`.
