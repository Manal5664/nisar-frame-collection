(() => {
  const hero = document.querySelector('.home-hero');
  const video = hero?.querySelector('.home-hero-video');
  const toggle = hero?.querySelector('[data-hero-motion-toggle]');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  if ('IntersectionObserver' in window && !reducedMotion.matches) {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.14, rootMargin: '0px 0px -36px 0px' });
    document.documentElement.classList.add('reveal-enabled');
    document.querySelectorAll('[data-reveal]').forEach((element) => revealObserver.observe(element));
  }

  if (!hero || !video || !toggle) return;

  const label = toggle.querySelector('[data-hero-motion-label]');
  const icon = toggle.querySelector('[data-hero-motion-icon]');
  const saveData = navigator.connection?.saveData === true;

  const updateControl = () => {
    const playing = !video.paused && !video.ended;
    hero.classList.toggle('is-playing', playing);
    toggle.setAttribute('aria-pressed', String(!playing));
    toggle.setAttribute('aria-label', playing ? 'Pause background video' : 'Play background video');
    if (label) label.textContent = playing ? 'Pause motion' : 'Play motion';
    if (icon) icon.textContent = playing ? 'Ⅱ' : '▶';
  };

  const startVideo = async () => {
    try {
      await video.play();
      updateControl();
    } catch {
      video.pause();
      hero.classList.remove('is-playing');
      toggle.hidden = true;
    }
  };

  video.addEventListener('playing', updateControl);
  video.addEventListener('pause', updateControl);
  video.addEventListener('error', () => {
    hero.classList.remove('is-playing');
    toggle.hidden = true;
  });
  toggle.addEventListener('click', () => {
    if (video.paused) startVideo();
    else video.pause();
  });
  reducedMotion.addEventListener?.('change', () => {
    if (reducedMotion.matches) video.pause();
    else if (!saveData) startVideo();
  });

  if (reducedMotion.matches || saveData) video.pause();
  updateControl();
  if (!reducedMotion.matches && !saveData) startVideo();

})();
