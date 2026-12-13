window.PlayerModule = (() => {
  let frame, origin, ready, ad, paused, time, stamp, duration;
  const emit = (type, detail) => window.dispatchEvent(new CustomEvent('player:' + type, { detail }));
  function reset() {
    frame = null;
    ready = ad = false;
    paused = true;
    time = 0;
    duration = 0;
    stamp = performance.now();
  }
  reset();

  function mountIframe(container, {src, title}) {
    reset();
    const url = new URL(src, location.href);
    if (url.protocol !== 'https:') return;
    origin = url.origin;
    frame = document.createElement('iframe');
    frame.title = title || 'Kodik';
    frame.allow = 'autoplay; fullscreen; picture-in-picture';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'origin';
    frame.src = url.href;
    frame.onload = event => {
      if (event.target === frame) markReady();
    };
    container.replaceChildren(frame);
  }

  function showPlaceholder(container, {title, description}) {
    reset();
    const wrapper = document.createElement('div');
    wrapper.className = 'placeholder';
    const body = document.createElement('div');
    body.className = 'placeholder-content';
    const h = document.createElement('h2');
    h.textContent = title;
    const p = document.createElement('p');
    p.textContent = description;
    body.append(h, p);
    wrapper.append(body);
    container.replaceChildren(wrapper);
  }

  function markReady() {
    if (ready) return;
    ready = true;
    emit('ready');
  }

  function command(method, args = {}) {
    if (!ready || ad || !frame) return;
    frame.contentWindow.postMessage({
      key: 'kodik_player_api', value: { method, ...args }
    }, origin);
  }

  function position() {
    return time + (paused || ad ? 0 : (performance.now() - stamp) / 1000);
  }

  window.addEventListener('message', event => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== origin) return;
    let data = event.data;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch { return; }
    }
    const raw = data?.key || data?.event || data?.type || data?.method;
    if (typeof raw !== 'string') return;
    const name = raw.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()
      .replace(/[:. -]/g, '_').replace(/^(kodik_)?player_/, '');
    const value = data.value ?? data.payload ?? data.data ?? data;
    if (new URLSearchParams(location.search).has('kodikDebug')) {
      console.debug('[Kodik]', raw.slice(0, 80), typeof value === 'object'
        ? Object.keys(value || {}).slice(0, 25) : typeof value);
    }
    const advert = /^(?:ad|ads|advertisement|vast|preroll)_(start|started|end|ended|complete|completed|skip|skipped|error)$/.exec(name);
    if (advert) {
      const active = advert[1].startsWith('start');
      if (ad === active) return;
      time = position();
      stamp = performance.now();
      ad = active;
      emit('advert', ad);
      return;
    }
    if (ad) return;
    if (name === 'ready') {
      if (ready) emit('ready');
      else markReady();
      return;
    }
    if (/^((current_(episode|translation|season))|(video|episode|translation|dubbing|season)_(change|changed)|change_(video|episode|translation|dubbing|season))$/.test(name)) {
      const change = typeof value === 'object' ? value :
        /episode/.test(name) ? { episode: value } :
        /translation|dubbing/.test(name) ? { translation_id: value } : { link: value };
      if (/translation|dubbing/.test(name)) {
        change.translation_id ??= change.id;
        change.translation_title ??= change.title || change.name;
      }
      if (/season/.test(name) && typeof value !== 'object') {
        delete change.link;
        change.season = value;
      }
      if (/episode|season|video/.test(name)) duration = 0;
      emit('selection', change);
      return;
    }
    const action = name.replace(/^video_/, '');
    const length = Number(value?.duration ?? (/^duration(_update|change)?$/.test(action) ? value : 0));
    if (Number.isFinite(length) && length > 0) duration = length;
    if (!['play','pause','end','ended','seek','seeked','time_update','timeupdate','time','current_time'].includes(action)) return;
    const number = typeof value === 'object'
      ? value.time ?? value.currentTime ?? value.current_time ?? value.seconds ?? value.position
      : value;
    const valid = (typeof number === 'number' || typeof number === 'string' && number.trim()) &&
      Number.isFinite(Number(number)) && Number(number) >= 0;
    if (!valid && !['play','pause','end','ended'].includes(action)) return;
    const previous = position();
    time = valid ? Number(number) : previous;
    stamp = performance.now();
    const control = action === 'play' ? 'play' : ['pause','end','ended'].includes(action) ? 'pause'
      : action.startsWith('seek') || Math.abs(previous - time) > 1.5 ? 'seek' : 'tick';
    if (control === 'play' || control === 'pause') paused = control === 'pause';
    ready = true;
    const ended = action === 'end' || action === 'ended';
    // Some embeds advance straight to the next episode without an end message.
    // Never use the duration estimate to pause or seek a shared player.
    const nearEnd = valid && duration > 30 && Math.abs(time - duration) <= 1 &&
      !action.startsWith('seek') && action !== 'play';
    if (ended || nearEnd) duration = 0;
    emit('sample', { action: control, time, paused, ended, nearEnd });
  });

  return {
    mountIframe, showPlaceholder, position, command,
    get ready() { return ready; },
    get paused() { return paused; },
    get ad() { return ad; }
  };
})();
