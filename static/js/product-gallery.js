window.productGallery = function () {
  return {
    images: [],
    activeIndex: 0,
    quantity: 1,
    previewOpen: false,
    zoomed: false,
    touchStartX: null,

    init() {
      const thumbnails = this.$refs.thumbnailList;
      if (!thumbnails) return;

      this.images = Array.from(thumbnails.querySelectorAll('[data-gallery-image]')).map((button) => ({
        url: button.dataset.imageUrl,
        alt: button.dataset.imageAlt,
        primary: button.dataset.imagePrimary === 'true',
      }));
      const primaryIndex = this.images.findIndex((image) => image.primary);
      this.activeIndex = primaryIndex >= 0 ? primaryIndex : 0;
    },

    setImage(index) {
      if (index < 0 || index >= this.images.length) return;
      this.activeIndex = index;
      this.zoomed = false;
    },

    next() {
      if (this.images.length < 2) return;
      this.setImage((this.activeIndex + 1) % this.images.length);
    },

    previous() {
      if (this.images.length < 2) return;
      this.setImage((this.activeIndex - 1 + this.images.length) % this.images.length);
    },

    openPreview() {
      if (!this.images.length) return;
      this.previewOpen = true;
      this.zoomed = false;
    },

    closePreview() {
      this.previewOpen = false;
      this.zoomed = false;
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    },

    async toggleFullscreen() {
      const stage = this.$refs.previewStage;
      if (!stage) return;
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (stage.requestFullscreen) {
          await stage.requestFullscreen();
        }
      } catch (_) {
        // Fullscreen can be blocked by the browser; the preview remains open.
      }
    },

    touchStart(event) {
      this.touchStartX = event.changedTouches[0].clientX;
    },

    touchEnd(event) {
      if (this.touchStartX === null) return;
      const distance = event.changedTouches[0].clientX - this.touchStartX;
      this.touchStartX = null;
      if (Math.abs(distance) < 40) return;
      if (distance < 0) this.next();
      else this.previous();
    },
  };
};
