(() => {
  const facade = document.querySelector('[data-video-facade]');
  const play = facade && facade.querySelector('[data-video-play]');
  if (!play) return;
  const load = () => {
    if (facade.dataset.loaded) return;
    const id = facade.getAttribute('data-video-id');
    if (!id) return;
    const iframe = document.createElement('iframe');
    iframe.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0&playsinline=1';
    iframe.title = facade.getAttribute('data-video-title') || '';
    iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture');
    iframe.setAttribute('allowfullscreen', '');
    facade.replaceChildren(iframe);
    facade.dataset.loaded = '1';
    iframe.focus();
  };
  const activate = (event) => {
    if (event.type === 'click' && (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    if (event.type === 'keydown') {
      if (event.key !== ' ' && event.key !== 'Spacebar') return;
      event.preventDefault();
    } else {
      event.preventDefault();
    }
    load();
  };
  play.addEventListener('click', activate);
  play.addEventListener('keydown', activate);
  facade.addEventListener('click', (event) => {
    if (!event.target.closest('[data-video-play]')) activate(event);
  });
})();
