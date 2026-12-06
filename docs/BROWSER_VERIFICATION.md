# Browser verification

**Run date:** 2026-11-27. Edge DevTools Protocol opened the local storefront at `http://127.0.0.1:8001/`; CSS viewport scale and device pixel ratio were both 1 during measurement. The browser applied touch emulation at mobile widths.

The browser checked `/`, `/shop/`, a live product detail page, `/cart/`, and `/account/login/` at each of 320, 375, 390, 430, 768, 1024, and 1440 CSS pixels: **35 page/viewport combinations, no horizontal overflow**. Product imagery loaded without broken image URLs in those views. The home page included 51 image elements; the product listing had 24; the product detail had 12. A follow-up browser smoke check after adding the local favicon reported zero console errors.

On the product page, the gallery switched the main image from a thumbnail, advanced to the next image, opened the preview state, and exercised the swipe handler using dispatched touch events in Edge. No physical touch device was available. The fullscreen control is present; actual fullscreen entry was not invoked because browsers require a user gesture for that API.
