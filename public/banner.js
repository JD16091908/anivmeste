(() => {
  const page = document.getElementById('roomPage');
  const player = document.getElementById('playerWrapper');
  const slot = document.getElementById('watchBanner');
  const direct = location.pathname === '/room/solo' && window.top === window;
  if (direct) player.before(slot);
  const keys = {
    '728x90': '6d7bec153669e1da1eada8d618540e43',
    '320x50': 'f83518e67b9601d4e06834fefe24c981'
  };
  let size = '';
  let timer;
  let timeout;

  function showDirect() {
    const [width, height] = size.split('x').map(Number);
    const key = keys[size];
    const container = document.createElement('div');
    container.style.width = width + 'px';
    container.style.height = height + 'px';
    const script = document.createElement('script');
    script.setAttribute('data-cfasync', 'false');
    script.referrerPolicy = 'origin';
    script.src = 'https://bancadeltempoidea.org/22/' + key;
    function hideEmpty() {
      if (container.parentNode !== slot || container.querySelector('iframe,img,video,canvas')) return;
      slot.hidden = true;
      container.remove();
    }
    script.onerror = hideEmpty;
    script.onload = () => {
      if (container.parentNode === slot) timeout = setTimeout(hideEmpty, 8000);
    };
    window.atOptions = { key, format: 'iframe', width, height, params: {} };
    slot.append(container);
    slot.hidden = false;
    container.append(script);
  }

  function update() {
    const active = !page.classList.contains('cinema-mode') && player.querySelector('iframe');
    const width = active ? player.clientWidth : 0;
    const next = width >= 728 ? '728x90' : width >= 320 ? '320x50' : '';
    if (size === next) return;
    size = next;
    clearTimeout(timeout);
    slot.hidden = true;
    slot.replaceChildren();
    if (!size) return;
    if (direct) return showDirect();

    const frame = document.createElement('iframe');
    [frame.width, frame.height] = size.split('x');
    frame.title = 'Реклама';
    frame.loading = 'lazy';
    frame.referrerPolicy = 'origin';
    frame.sandbox = 'allow-scripts allow-popups allow-popups-to-escape-sandbox';
    frame.src = '/ads/' + size;
    slot.append(frame);
    slot.hidden = false;
  }

  window.addEventListener('message', event => {
    if (!direct && event.data === 'banner-unavailable' && event.origin === 'null' &&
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
