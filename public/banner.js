(() => {
  const page = document.getElementById('roomPage');
  const player = document.getElementById('playerWrapper');
  const slot = document.getElementById('watchBanner');
  let size = '';
  let timer;

  function update() {
    const active = !page.classList.contains('cinema-mode') && player.querySelector('iframe');
    const width = active ? player.clientWidth : 0;
    const next = width >= 728 ? '728x90' : width >= 320 ? '320x50' : '';
    if (size === next) return;
    size = next;
    slot.hidden = true;
    slot.replaceChildren();
    if (!size) return;

    const frame = document.createElement('iframe');
    [frame.width, frame.height] = size.split('x');
    frame.title = 'Реклама';
    frame.loading = 'lazy';
    frame.referrerPolicy = 'no-referrer';
    frame.sandbox = 'allow-scripts allow-popups allow-popups-to-escape-sandbox';
    frame.src = '/ads/' + size;
    slot.append(frame);
    slot.hidden = false;
  }

  window.addEventListener('message', event => {
    if (event.data === 'banner-unavailable' && event.origin === 'null' &&
        event.source === slot.firstElementChild?.contentWindow) {
      slot.hidden = true;
      slot.replaceChildren();
    }
  });
  const observer = new MutationObserver(update);
  observer.observe(player, { childList: true });
  observer.observe(page, { attributes: true, attributeFilter: ['class'] });
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(update, 180);
  }).observe(player);
  update();
})();
