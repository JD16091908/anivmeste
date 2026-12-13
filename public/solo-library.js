// Loaded after room.js. Shared rooms never create the library or read its storage.
if (solo) soloLibrary = createSoloLibrary();

function createSoloLibrary() {
  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = '/solo-library.css?v=2';
  document.head.append(stylesheet);

  const key = 'anivmeste_solo_v1';
  const wide = matchMedia('(min-width: 1050px)');
  const panel = document.createElement('details');
  panel.className = 'library';
  panel.open = wide.matches;
  wide.addEventListener('change', () => { panel.open = wide.matches; });
  const heart = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 21 4 13C-3 5 7-1 12 6 17-1 27 5 20 13Z"/></svg>';
  const clock = '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  panel.innerHTML = `
    <summary><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 4v16M9 4v16M14 5l6 14"/></svg>Моя коллекция</summary>
    <div class="library-tabs">
      <button type="button" aria-pressed="true">${clock}История</button>
      <button type="button" aria-pressed="false">${heart}Избранное</button>
    </div>
    <div class="library-list"></div>
    <p class="library-note" role="status">Хранится в этом браузере</p>`;
  roomPage.querySelector('.room-layout-centered').prepend(panel);
  const list = panel.querySelector('.library-list');
  const note = panel.querySelector('.library-note');
  const tabs = panel.querySelectorAll('button');
  const like = document.createElement('button');
  like.type = 'button';
  like.id = 'soloLike';
  like.innerHTML = heart;
  like.hidden = true;
  roomPage.querySelector('.center-search-box').after(like);

  let favorites = false;
  let active = null;
  let resume = 0;
  let retryAt = 0;
  let lastSave = 0;
  let dirty = false;
  let records = read();
  let visibleTime;
  let storageAvailable = true;

  function read() {
    try {
      const data = JSON.parse(safeLocalStorageGet(key));
      if (Array.isArray(data)) return data.filter(r => typeof r?.animeId === 'string' && typeof r.title === 'string');
    } catch { /* Ignore a damaged entry. */ }
    return [];
  }

  function save(changed = active) {
    if (storageAvailable) {
      const others = read().filter(r => r.animeId !== changed.animeId);
      records = [changed, ...others.map(r => r.animeId === active?.animeId ? active : r)];
    }
    let remaining = 60;
    records.sort((a,b) => b.watched - a.watched);
    for (const r of records) {
      if (r.watched && --remaining < 0) clearProgress(r);
    }
    records = records.filter(r => r.favorite || r.watched);
    if (!safeLocalStorageSet(key, JSON.stringify(records))) {
      storageAvailable = false;
      note.textContent = 'Хранилище недоступно. Данные останутся только на этой странице.';
    }
  }

  function clearProgress(r) {
    r.watched = r.time = 0;
    r.finished = false;
    delete r.season;
    delete r.episode;
    delete r.voice;
    delete r.dubbing;
    if (r === active) resume = 0;
  }

  function flush() {
    if (!active || !dirty) return;
    dirty = false;
    lastSave = Date.now();
    save();
  }

  function render() {
    const liked = !!active?.favorite;
    like.hidden = !active;
    like.title = liked ? 'Убрать из избранного' : 'Добавить в избранное';
    like.setAttribute('aria-label', like.title);
    like.setAttribute('aria-pressed', String(liked));
    tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === Number(favorites))));
    const rows = records.filter(r => favorites ? r.favorite : r.watched)
      .sort((a,b) => favorites ? b.favorite - a.favorite : b.watched - a.watched);
    list.replaceChildren();
    visibleTime = null;
    if (!rows.length) {
      list.innerHTML = `<div class="library-empty">${favorites ? heart : clock}
        <strong>${favorites ? 'Здесь будет избранное' : 'История пока пуста'}</strong>
        <span>${favorites ? 'Нажмите на сердце рядом с поиском, чтобы сохранить аниме.' : 'Выберите аниме в поиске. Мы запомним серию и время просмотра.'}</span></div>`;
    }
    for (const r of rows) {
      const row = document.createElement('div');
      row.className = 'library-row';
      row.classList.toggle('is-current', r === active);
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'library-open';
      open.title = r.title;
      open.innerHTML = '<span class="library-art"></span><span class="library-copy"><strong></strong><small></small><small></small></span>';
      const art = open.firstChild;
      art.textContent = r.title.slice(0, 1);
      if (/^https:\/\//i.test(r.poster)) {
        const img = new Image();
        img.loading = 'lazy';
        img.alt = '';
        img.onerror = () => img.remove();
        img.src = r.poster;
        art.append(img);
      }
      open.querySelector('strong').textContent = r.title;
      const [episode, position] = open.querySelectorAll('small');
      if (r === active) visibleTime = position;
      if (r.watched) {
        episode.textContent = `Сезон ${r.season} · Серия ${r.episode}`;
        position.textContent = r.finished ? 'Просмотрено' : formatWatchTime(r.time);
      } else episode.textContent = r.year || 'В избранном';
      open.onclick = () => {
        if (!wide.matches) panel.open = false;
        if (r === active) return;
        searchInput.value = r.title;
        debouncedSearchAnime.cancel();
        clearSearchResultsUi();
        selectAnime(r);
      };
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'library-remove';
      remove.title = favorites ? 'Убрать из избранного' : 'Удалить из истории';
      remove.setAttribute('aria-label', remove.title + ' — ' + r.title);
      remove.innerHTML = favorites ? heart : '×';
      remove.onclick = () => {
        if (favorites) r.favorite = 0;
        else clearProgress(r);
        save(r);
        render();
      };
      row.append(open, remove);
      list.append(row);
    }
  }

  tabs.forEach((tab, i) => {
    tab.onclick = () => {
      favorites = Boolean(i);
      render();
      list.scrollTop = 0;
    };
  });
  like.onclick = () => {
    if (!active) return;
    active.favorite = active.favorite ? 0 : Date.now();
    if (!records.includes(active)) records.unshift(active);
    save();
    render();
  };

  function stop() {
    flush();
    active = null;
    resume = 0;
    render();
  }

  function start(item, anime, fallback) {
    flush();
    const animeId = item.animeId || anime.animeId;
    const r = records.find(entry => entry.animeId === animeId) || {};
    const matches = anime.videos.filter(v => r.watched && getIframeUrl(v) &&
      getSeasonNumber(v) === r.season && getEpisodeNumber(v) === r.episode);
    const video = matches.find(v => r.voice != null && String(v.translationId) === String(r.voice)) ||
      matches.find(v => getPlayerName(v) === r.dubbing) || matches[0] || fallback;
    resume = matches.length && !r.finished && Number.isFinite(r.time) ? r.time : 0;
    retryAt = 0;
    active = Object.assign(r, {
      animeId, animeUrl: item.animeUrl || anime.animeUrl, title: anime.title || item.title,
      poster: anime.poster || item.poster, year: anime.year || item.year,
      shikimoriId: item.shikimoriId || anime.shikimoriId, kodikId: item.kodikId || anime.kodikId,
      season: getSeasonNumber(video), episode: getEpisodeNumber(video),
      voice: video.translationId, dubbing: getPlayerName(video), time: resume,
      watched: Date.now(), finished: !!(matches.length && r.finished)
    });
    if (!records.includes(active)) records.unshift(active);
    save();
    render();
    return video;
  }

  function seek() {
    if (resume > 0 && player.ready && !player.ad) {
      player.command('seek', { time: resume, seconds: resume });
    }
  }
  window.addEventListener('player:ready', seek);
  window.addEventListener('player:advert', e => { if (!e.detail) seek(); });
  window.addEventListener('player:selection', ({detail: change}) => {
    if (!active?.watched || !change) return;
    const link = change.link || change.url || change.iframe_url || change.iframeUrl ||
      change.player_link || change.playerLink || change.src;
    const params = new URLSearchParams(String(link || '').split('?')[1]);
    const episode = Number(change.episode ?? change.episode_number ?? change.number ??
      params.get('episode')) || active.episode;
    const season = Number(change.season ?? params.get('season')) || active.season;
    if (episode !== active.episode || season !== active.season) {
      resume = active.time = 0;
      active.finished = false;
    }
    active.episode = episode;
    active.season = season;
    const voice = change.translation_id ?? change.translationId ?? change.translation?.id ?? params.get('translation');
    const label = change.translation_title || change.translationTitle || change.translation?.title ||
      (typeof change.translation === 'string' ? change.translation : '');
    if (voice != null || label) {
      const video = selectedAnime?.videos.find(v => voice != null
        ? String(v.translationId) === String(voice) : getPlayerName(v) === label);
      active.voice = voice ?? video?.translationId;
      active.dubbing = label || (video && getPlayerName(video));
    }
    save();
    render();
  });
  window.addEventListener('player:sample', ({detail}) => {
    if (!active || !active.watched || player.ad) return;
    // The iframe may send zero before it accepts seek commands.
    if (resume && !detail.ended && (!detail.time || Math.abs(detail.time - resume) > 2)) {
      if (!retryAt && detail.action !== 'pause') {
        retryAt = performance.now() + 4000;
        seek();
        return;
      }
      if (!detail.time || performance.now() < retryAt) return;
    }
    resume = 0;
    if (active.finished && detail.paused && !detail.ended) return;
    active.finished = !!detail.ended;
    active.time = Math.floor(detail.time);
    dirty = true;
    if (detail.action !== 'tick' || Date.now() - lastSave >= 5000) {
      flush();
      if (visibleTime) visibleTime.textContent = active.finished ? 'Просмотрено' : formatWatchTime(active.time);
    }
  });
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  render();
  return { start, stop };
}
