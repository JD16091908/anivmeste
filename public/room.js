const CONFIG = window.AnivmesteConfig || {};
const SUPPORT_CONFIG = CONFIG.support || {};
const BOOSTY_URL = SUPPORT_CONFIG.boostyUrl || '#';
const DONATIONALERTS_URL = SUPPORT_CONFIG.donationAlertsUrl || '#';

if (window.location.pathname === '/room.html') {
  window.location.replace('/');
}

const roomId = decodeURIComponent(window.location.pathname.split('/room/')[1] || '');

const solo = roomId === 'solo';
const accessToken = location.hash.slice(1);
let soloLibrary = null;
let soloSelection = 0;
const socket = solo ? null : io({ autoConnect: false });

if (solo) {
  document.getElementById('roomPage').classList.add('solo-mode');
  document.querySelectorAll('.right-sidebar, #chatConsent, #catPicker, #copyLinkBtn, #hostBadge, #hostSearchHint, #syncStatus')
    .forEach(element => element.remove());
}

const SEARCH_ENDPOINTS = ['/api/kodik/search', '/api/yummy/search'];
const SELECT_ENDPOINTS = ['/api/kodik/anime/by-selection', '/api/yummy/anime/by-selection'];

const USER_TIME_STALE_MS = 15000;
const USER_KEY_STORAGE = 'anivmeste_user_key';

const SEARCH_MIN_LENGTH = 2;
const SEARCH_DEBOUNCE_MS = 230;
const SEARCH_CLIENT_CACHE_TTL_MS = 3 * 60 * 1000;
const SEARCH_CLIENT_CACHE_MAX = 70;

const clientSearchCache = new Map();

let username = solo ? '' : window.AniNick.enter(roomId);
let isHost = false;
let selectedAnime = null;
let latestSearchToken = 0;
let audioContext = null;
let latestRoomUsers = [];
let usersRenderTicker = null;
let showAllSearchResults = false;
let lastSearchResults = [];
let lastSearchQueryNormalized = '';
let activeSearchAbortController = null;
let lastRenderedSearchSignature = '';
let currentLoadedEmbedUrl = null;
let roomSupportCloseTimer = null;
let isUsersPanelOpen = false;
// Local preference key only. Room membership is authenticated by an HttpOnly cookie.
const consentOwner = solo ? null : getOrCreateUserKey();

const hostBadge = document.getElementById('hostBadge');
const usersList = document.getElementById('usersList');
const animeList = document.getElementById('animeList');
const searchInput = document.getElementById('searchInput');
const copyLinkBtn = document.getElementById('copyLinkBtn');
const cinemaModeBtn = document.getElementById('cinemaModeBtn');
const supportRoomBtn = document.getElementById('supportRoomBtn');
const roomPage = document.getElementById('roomPage');
const chatMessages = document.getElementById('chatMessages');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');
const searchStatus = document.getElementById('searchStatus');
const selectedAnimeInfo = document.getElementById('selectedAnimeInfo');
const hostSearchHint = document.getElementById('hostSearchHint');
const nicknameInput = document.getElementById('nicknameInput');
const saveNicknameBtn = document.getElementById('saveNicknameBtn');
const toggleUsersPanelBtn = document.getElementById('toggleUsersPanelBtn');
const usersDropdownPanel = document.getElementById('usersDropdownPanel');

const roomSupportModal = document.getElementById('roomSupportModal');
const roomSupportModalBackdrop = document.getElementById('roomSupportModalBackdrop');
const closeRoomSupportModalBtn = document.getElementById('closeRoomSupportModalBtn');
const roomSupportDescription = document.getElementById('roomSupportDescription');
const roomSupportThanks = document.getElementById('roomSupportThanks');
const roomSupportBoostyLink = document.getElementById('roomSupportBoostyLink');
const roomSupportDonationAlertsLink = document.getElementById('roomSupportDonationAlertsLink');

function updateRoomDocumentMeta(currentRoomId) {
  const title = currentRoomId === 'solo' ? 'Просмотр' : 'Комната просмотра';
  document.title = `${title} — Anivmeste`;

  const roomTitleEl = document.getElementById('roomTitle');
  if (roomTitleEl) roomTitleEl.textContent = title;
}

function safeLocalStorageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeLocalStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function sanitizeUsername(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').slice(0, 30);
}

function normalizeSearchQuery(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[×✕]/g, ' x ')
    .replace(/(^|[^\p{L}\p{N}])([xх])(?=$|[^\p{L}\p{N}])/giu, '$1 x')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ');
}

function getOrCreateUserKey() {
  let key = safeLocalStorageGet(USER_KEY_STORAGE);

  if (!key) {
    key = crypto.randomUUID();
    safeLocalStorageSet(USER_KEY_STORAGE, key);
  }

  return key;
}

function ensureAudioContext() {
  if (audioContext && audioContext.state !== 'closed') return audioContext;

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;

  audioContext = new AudioCtx();
  return audioContext;
}

function unlockAudioContext() {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}

const sendTone = solo || !window.Audio ? null : new Audio('/chat-send.wav');

function playSendSound() {
  if (!sendTone) return playChatSound({ outgoing: true });
  try {
    sendTone.currentTime = 0;
    sendTone.play()?.catch(() => playChatSound({ outgoing: true }));
  } catch {
    playChatSound({ outgoing: true });
  }
}

async function playChatSound({ outgoing = false } = {}) {
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    if (ctx.state !== 'running') await ctx.resume();

    const now = ctx.currentTime;
    if (outgoing) {
      // Two soft rising notes, with a short overlap and a click-free release.
      for (const [delay, hz, peak] of [[0, 660, 0.031], [0.055, 880, 0.027]]) {
        const start = now + delay;
        const tone = ctx.createOscillator();
        const volume = ctx.createGain();
        tone.type = 'sine';
        tone.frequency.setValueAtTime(hz * 0.95, start);
        tone.frequency.exponentialRampToValueAtTime(hz, start + 0.018);
        volume.gain.setValueAtTime(0, start);
        volume.gain.linearRampToValueAtTime(peak, start + 0.009);
        volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.13);
        volume.gain.linearRampToValueAtTime(0, start + 0.135);
        tone.connect(volume).connect(ctx.destination);
        tone.start(start);
        tone.stop(start + 0.135);
      }
      return;
    }

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    const gain2 = ctx.createGain();
    const masterGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(1320, now);
    osc1.frequency.exponentialRampToValueAtTime(1760, now + 0.045);
    osc2.frequency.setValueAtTime(990, now);
    osc2.frequency.exponentialRampToValueAtTime(1320, now + 0.05);

    gain1.gain.setValueAtTime(0.0001, now);
    gain1.gain.exponentialRampToValueAtTime(0.018, now + 0.006);
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

    gain2.gain.setValueAtTime(0.0001, now);
    gain2.gain.exponentialRampToValueAtTime(0.01, now + 0.006);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200, now);
    filter.Q.setValueAtTime(0.6, now);
    masterGain.gain.setValueAtTime(0.9, now);

    osc1.connect(gain1);
    osc2.connect(gain2);
    gain1.connect(filter);
    gain2.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.085);
    osc2.stop(now + 0.085);
  } catch (error) {
    console.warn('Не удалось воспроизвести звук чата:', error);
  }
}

const supportPrompt = document.getElementById('supportPrompt');
const supportPromptKey = 'anivmeste_support_prompt_at';
const supportCooldown = 7 * 24 * 60 * 60 * 1000;
let supportTimer = null;
let supportShownAt = 0;
let supportPending = false;
if (solo) supportPrompt.querySelector('strong').textContent = 'Понравился просмотр?';

function hideSupportPrompt() {
  clearTimeout(supportTimer);
  supportTimer = null;
  supportPending = false;
  supportPrompt.hidden = true;
}

function timeSupportPrompt() {
  clearTimeout(supportTimer);
  if (!supportPrompt.hidden && !document.hidden && !document.fullscreenElement &&
      !supportPrompt.matches(':hover, :focus-within')) {
    supportTimer = setTimeout(hideSupportPrompt, 20000);
  }
}

function showPendingSupport() {
  if (!supportPrompt.hidden) return timeSupportPrompt();
  if (!supportPending || document.hidden || document.fullscreenElement || player.ad ||
      rulesDialog?.open || catPicker?.open || roomSupportModal?.getAttribute('aria-hidden') === 'false') return;
  supportPending = false;
  const lastShown = Math.max(supportShownAt, Number(safeLocalStorageGet(supportPromptKey)) || 0);
  if (Date.now() - lastShown < supportCooldown) return;
  supportPrompt.hidden = false;
  supportShownAt = Date.now();
  safeLocalStorageSet(supportPromptKey, String(supportShownAt));
  timeSupportPrompt();
}

function scheduleSupportPrompt() {
  if (!supportPrompt.hidden) return;
  supportPending = true;
  showPendingSupport();
}

function openRoomSupportModal(event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  if (!roomSupportModal) return;
  hideSupportPrompt();

  if (roomSupportCloseTimer) {
    clearTimeout(roomSupportCloseTimer);
    roomSupportCloseTimer = null;
  }

  roomSupportModal.style.setProperty('display', 'flex', 'important');
  roomSupportModal.classList.remove('hidden', 'is-hiding');
  roomSupportModal.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');

  requestAnimationFrame(() => {
    roomSupportModal.classList.add('is-visible');
  });
}

function closeRoomSupportModal(event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  if (!roomSupportModal) return;

  if (roomSupportCloseTimer) {
    clearTimeout(roomSupportCloseTimer);
    roomSupportCloseTimer = null;
  }

  roomSupportModal.classList.remove('is-visible');
  roomSupportModal.classList.add('is-hiding');
  roomSupportModal.setAttribute('aria-hidden', 'true');

  roomSupportCloseTimer = setTimeout(() => {
    roomSupportModal.classList.add('hidden');
    roomSupportModal.classList.remove('is-hiding');
    roomSupportModal.style.setProperty('display', 'none', 'important');
    document.body.classList.remove('modal-open');
    roomSupportCloseTimer = null;
  }, 240);
}

function canControl() {
  return roomId === 'solo' || isHost;
}

function sys(text) {
  if (!text) return;

  if (chatMessages && window.ChatModule) {
    window.ChatModule.appendSystemMessage(chatMessages, text);
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

async function readJsonSafely(response) {
  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();

  if (!contentType.includes('application/json')) {
    throw new Error(`Сервер вернул не JSON. HTTP ${response.status}`);
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Сервер вернул битый JSON');
  }
}

async function fetchJsonFallback(endpoints, options = {}) {
  let lastError = null;

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, options);
      const data = await readJsonSafely(response);

      if (!response.ok) {
        const error = new Error(data?.code || data?.error || `HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }

      return data;
    } catch (error) {
      if (error.name === 'AbortError' || error.status) throw error;
      lastError = error;
    }
  }

  throw lastError || new Error('Сервис временно недоступен');
}

function formatWatchTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getPlayerName(video) {
  return String(video?.player || video?.dubbing || 'unknown').trim();
}

function getEpisodeNumber(video) {
  return Number(video?.number) || Number(video?.index) || 0;
}

function getSeasonNumber(video) {
  const season = Number(video?.season);
  return season > 0 ? season : 1;
}

function getIframeUrl(video) {
  return video?.iframeUrl || video?.iframe_url || null;
}

function getUniquePlayers(videos) {
  const map = new Map();

  for (const video of videos || []) {
    const iframeUrl = getIframeUrl(video);
    if (!iframeUrl) continue;

    const name = getPlayerName(video);

    if (!map.has(name)) {
      map.set(name, {
        name,
        episodeNumbers: new Set()
      });
    }

    const epNum = getEpisodeNumber(video);
    if (epNum > 0) map.get(name).episodeNumbers.add(epNum);
  }

  return [...map.values()]
    .map((player) => ({
      name: player.name,
      count: player.episodeNumbers.size || 1
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name, 'ru');
    });
}

function getUniqueSeasons(videos) {
  const map = new Map();

  for (const video of videos || []) {
    const season = getSeasonNumber(video);

    if (!map.has(season)) {
      map.set(season, {
        season,
        count: 1
      });
    } else {
      map.get(season).count += 1;
    }
  }

  return [...map.values()].sort((a, b) => a.season - b.season);
}

function getUniqueEpisodes(videos) {
  const map = new Map();

  for (const video of videos || []) {
    const ep = getEpisodeNumber(video);
    const url = getIframeUrl(video);

    if (!ep || !url) continue;
    if (!map.has(ep)) map.set(ep, { ...video, episodeNumber: ep });
  }

  return [...map.values()].sort((a, b) => a.episodeNumber - b.episodeNumber);
}

function findDefaultContext(videos) {
  const players = getUniquePlayers(videos);
  if (!players.length) return null;

  const player = players[0].name;
  const byPlayer = (videos || []).filter((video) => getPlayerName(video) === player && !!getIframeUrl(video));
  const seasons = getUniqueSeasons(byPlayer);
  const season = seasons[0]?.season || 1;
  const bySeason = byPlayer.filter((video) => getSeasonNumber(video) === season);
  const episodes = getUniqueEpisodes(bySeason);
  const episode = episodes[0] || null;

  if (!episode) return null;

  return {
    player,
    season,
    episode
  };
}

const hostIcon = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6l5 4 4-7 4 7 5-4-2 11H5ZM6 21h12"/></svg>';
const viewerIcon = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0"/></svg>';

function updateControlState() {
  const disabled = !canControl() || !!currentState.adUsersCount;

  if (searchInput) {
    searchInput.disabled = disabled;
    searchInput.placeholder = disabled
      ? 'Только хост может искать аниме'
      : 'Введите название аниме...';
  }

  if (hostSearchHint) {
    hostSearchHint.textContent = disabled
      ? 'Искать и выбирать тайтл может только хост комнаты'
      : 'Вы можете искать тайтлы и запускать плеер для всей комнаты';
  }

  if (hostBadge) {
    hostBadge.classList.toggle('is-host', canControl() && !solo);
    hostBadge.innerHTML = canControl() ? hostIcon + ' Хост' : viewerIcon + ' Зритель';
  }

  animeList?.querySelectorAll('button').forEach((button) => {
    button.disabled = disabled;
  });

}

function updateSelectedAnimeInfoContent(anime = null) {
  if (!selectedAnimeInfo) return;

  if (!anime) {
    selectedAnimeInfo.innerHTML = `
      <div class="empty-selected-anime">
        <p>Пока ничего не выбрано</p>
        <p class="small-note">Начните поиск аниме в поле выше.</p>
      </div>
    `;
    return;
  }

  const players = getUniquePlayers(anime?.videos || []);
  const seasons = getUniqueSeasons(anime?.videos || []);
  const episodes = getUniqueEpisodes(anime?.videos || []);
  const descriptionContent = anime.description
    ? `<p class="selected-anime-description">${escapeHtml(anime.description)}</p>`
    : '';

  selectedAnimeInfo.innerHTML = `
    <div class="selected-anime-layout">
      ${anime.poster ? `<img class="selected-anime-poster" src="${escapeHtml(anime.poster)}" loading="lazy" alt="${escapeHtml(anime.title)}">` : ''}
      <div class="selected-anime-body">
        <h3 class="selected-anime-title">${escapeHtml(anime.title)}</h3>
        <div class="selected-anime-meta">
          ${anime.year ? escapeHtml(String(anime.year)) : ''}${anime.type ? ` • ${escapeHtml(anime.type)}` : ''}${anime.status ? ` • ${escapeHtml(anime.status)}` : ''}
        </div>
        ${descriptionContent}
        ${players.length ? `<div class="selected-anime-extra">Озвучек: ${players.length} • Сезонов: ${seasons.length} • Серий: ${episodes.length}</div>` : ''}
      </div>
    </div>
  `;
}

function showPlaceholderUi(title = 'Ничего не выбрано', description = 'Выберите аниме') {
  const playerWrapper = document.getElementById('playerWrapper');
  if (!playerWrapper || !window.PlayerModule) return;

  currentLoadedEmbedUrl = null;
  soloLibrary?.stop();
  window.PlayerModule.showPlaceholder(playerWrapper, {
    title,
    description
  });

}

function showBlockedAnimeMessage(message = 'Данное аниме запрещено на территории вашей страны') {
  selectedAnime = null;
  currentLoadedEmbedUrl = null;

  updateSelectedAnimeInfoContent(null);
  showPlaceholderUi('Просмотр недоступен', message);
}

function setUsersPanelOpen(nextOpen) {
  if (!usersDropdownPanel || !toggleUsersPanelBtn) return;

  isUsersPanelOpen = !!nextOpen;
  usersDropdownPanel.inert = !isUsersPanelOpen;
  toggleUsersPanelBtn.hidden = solo;
  toggleUsersPanelBtn.title = isUsersPanelOpen ? 'Скрыть участников' : 'Показать участников';
  if (isUsersPanelOpen) renderUsers();
  usersDropdownPanel.classList.toggle('is-open', isUsersPanelOpen);
  toggleUsersPanelBtn.setAttribute('aria-expanded', String(isUsersPanelOpen));
}

function extractTbIndex(title) {
  const value = String(title || '');
  const match = value.match(/\[(?:tb|тв|tv)[- ]?(\d+)\]/i) || value.match(/\b(?:tb|тв|tv)[- ]?(\d+)\b/i);

  if (!match) return null;

  const number = Number(match[1]);
  return Number.isFinite(number) ? number : null;
}

function getComparableYear(item) {
  const year = Number(item?.year);
  return Number.isFinite(year) && year > 0 ? year : 9999;
}

function getTitleMatchWeight(item, query) {
  const title = normalizeSearchQuery(item?.title || '');
  const q = normalizeSearchQuery(query || '');

  if (!q) return 0;
  if (title === q) return 0;
  if (title.startsWith(q)) return 1;
  if (title.includes(q)) return 2;

  const words = q.split(' ').filter(Boolean);
  if (words.length && words.every((word) => title.includes(word))) return 3;

  return 4;
}

function sortSearchResults(items, query = '') {
  const corrected = russianLayout(query);
  const rank = item => Math.min(getTitleMatchWeight(item, query),
    corrected ? getTitleMatchWeight(item, corrected) + 0.5 : Infinity);
  return [...(items || [])].sort((a, b) => {
    const matchA = rank(a);
    const matchB = rank(b);

    if (matchA !== matchB) return matchA - matchB;

    const yearA = getComparableYear(a);
    const yearB = getComparableYear(b);

    if (yearA !== yearB) return yearA - yearB;

    const tbA = extractTbIndex(a?.title);
    const tbB = extractTbIndex(b?.title);

    if (tbA !== null || tbB !== null) {
      if (tbA === null) return 1;
      if (tbB === null) return -1;
      if (tbA !== tbB) return tbA - tbB;
    }

    const scoreA = Number(a?.score) || 0;
    const scoreB = Number(b?.score) || 0;

    if (scoreB !== scoreA) return scoreB - scoreA;

    return String(a?.title || '').localeCompare(String(b?.title || ''), 'ru');
  });
}

function buildSearchSignature(items, expanded) {
  const ids = (items || [])
    .map((item) => `${item.animeId || ''}:${item.title || ''}:${item.year || ''}:${Number(item.score) || 0}`)
    .join('|');

  return `${expanded ? '1' : '0'}::${ids}`;
}

function pruneClientSearchCache() {
  const now = Date.now();

  for (const [key, entry] of clientSearchCache.entries()) {
    if (!entry || now - entry.createdAt > SEARCH_CLIENT_CACHE_TTL_MS) {
      clientSearchCache.delete(key);
    }
  }

  if (clientSearchCache.size <= SEARCH_CLIENT_CACHE_MAX) return;

  const entries = [...clientSearchCache.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);

  while (entries.length && clientSearchCache.size > SEARCH_CLIENT_CACHE_MAX) {
    const [oldestKey] = entries.shift();
    clientSearchCache.delete(oldestKey);
  }
}

function getClientCachedSearch(query) {
  pruneClientSearchCache();

  const entry = clientSearchCache.get(query);
  if (!entry) return null;

  if (Date.now() - entry.createdAt > SEARCH_CLIENT_CACHE_TTL_MS) {
    clientSearchCache.delete(query);
    return null;
  }

  return entry.data;
}

function setClientCachedSearch(query, data) {
  pruneClientSearchCache();
  clientSearchCache.set(query, {
    createdAt: Date.now(),
    data
  });
}

function clearSearchResultsUi() {
  if (animeList) {
    animeList.innerHTML = '';
    animeList.classList.remove('visible');
  }

  lastRenderedSearchSignature = '';
}

function hideSearchResultsUi() {
  animeList?.classList.remove('visible');
}

function renderAnimeResults(items) {
  if (!animeList) return;

  if (!items.length) {
    clearSearchResultsUi();
    return;
  }

  const corrected = russianLayout(lastSearchQueryNormalized);
  const showCorrection = corrected && (/[;[\]',.]/.test(lastSearchQueryNormalized) ||
    items.some(item => getTitleMatchWeight(item, corrected) < 4));
  const visibleItems = showAllSearchResults || showCorrection ? items : items.slice(0, 5);
  const needToggle = !showCorrection && items.length > 5;
  const nextSignature = lastSearchQueryNormalized + buildSearchSignature(items, showAllSearchResults);

  if (lastRenderedSearchSignature === nextSignature && animeList.innerHTML.trim()) {
    animeList.classList.add('visible');

    animeList.querySelectorAll('button').forEach((button) => {
      button.disabled = !canControl();
    });

    return;
  }

  animeList.innerHTML = `
    ${showCorrection ? `<button type="button" class="search-results-toggle" id="useRussianLayout">В русской раскладке — «${escapeHtml(corrected)}»</button>` : ''}
    ${visibleItems.map((item) => `
      <button
        type="button"
        class="search-result-item ${item.animeId === selectedAnime?.animeId ? 'active' : ''}"
        data-anime-id="${escapeHtml(item.animeId)}"
      >
        ${item.poster
          ? `<img class="search-result-poster" src="${escapeHtml(item.poster)}" loading="lazy" alt="${escapeHtml(item.title)}">`
          : '<div class="search-result-poster search-result-poster-empty"></div>'}
        <div class="search-result-content">
          <div class="search-result-title">${escapeHtml(item.title)}</div>
          <div class="search-result-meta">${escapeHtml(item.year || '')}${item.type ? ` • ${escapeHtml(item.type)}` : ''}</div>
        </div>
      </button>
    `).join('')}
    ${needToggle ? `
      <button type="button" class="search-results-toggle" id="searchResultsToggleBtn">
        ${showAllSearchResults ? 'СВЕРНУТЬ РЕЗУЛЬТАТЫ' : 'ОТКРЫТЬ ВСЕ РЕЗУЛЬТАТЫ'}
      </button>
    ` : ''}
  `;

  animeList.classList.add('visible');
  animeList.scrollTop = 0;
  lastRenderedSearchSignature = nextSignature;
  document.getElementById('useRussianLayout')?.addEventListener('click', () => {
    searchInput.value = corrected;
    triggerSearchNow(corrected);
  });

  animeList.querySelectorAll('.search-result-item').forEach((button) => {
    button.disabled = !canControl();

    button.addEventListener('click', async () => {
      const selectedItemFromResults = items.find((item) => item.animeId === button.dataset.animeId);
      if (!selectedItemFromResults) return;

      hideSearchResultsUi();
      await selectAnime(selectedItemFromResults);
    });
  });

  const toggleBtn = document.getElementById('searchResultsToggleBtn');

  if (toggleBtn) {
    toggleBtn.disabled = !canControl();

    toggleBtn.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });

    toggleBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();

      showAllSearchResults = !showAllSearchResults;
      lastRenderedSearchSignature = '';
      renderAnimeResults(lastSearchResults);

      animeList?.classList.add('visible');
    });
  }
}

async function fetchSearchResults(rawQuery, token) {
  const normalizedQuery = rawQuery.trim().toLowerCase();
  const cached = getClientCachedSearch(normalizedQuery);

  if (cached) {
    if (token !== latestSearchToken) return;

    lastSearchQueryNormalized = normalizedQuery;
    lastSearchResults = cached;
    renderAnimeResults(lastSearchResults);

    if (searchStatus) {
      searchStatus.textContent = lastSearchResults.length ? `Найдено: ${lastSearchResults.length}` : 'Ничего не найдено';
    }

    return;
  }

  if (activeSearchAbortController) activeSearchAbortController.abort();
  activeSearchAbortController = new AbortController();

  const queryString = `q=${encodeURIComponent(rawQuery)}`;
  const endpoints = SEARCH_ENDPOINTS.map((base) => `${base}?${queryString}`);

  const data = await fetchJsonFallback(endpoints, {
    signal: activeSearchAbortController.signal,
    headers: {
      Accept: 'application/json'
    }
  });

  if (token !== latestSearchToken) return;

  const prepared = sortSearchResults(Array.isArray(data) ? data : [], rawQuery);
  setClientCachedSearch(normalizedQuery, prepared);

  lastSearchQueryNormalized = normalizedQuery;
  lastSearchResults = prepared;
  renderAnimeResults(lastSearchResults);

  if (searchStatus) {
    searchStatus.textContent = lastSearchResults.length ? `Найдено: ${lastSearchResults.length}` : 'Ничего не найдено';
  }
}

async function triggerSearchNow(rawQuery) {
  const value = String(rawQuery || '').trim();
  const normalized = russianLayout(value) || normalizeSearchQuery(value);

  if (!value || normalized.length < SEARCH_MIN_LENGTH) return;
  if (!canControl()) return;

  latestSearchToken += 1;
  const token = latestSearchToken;
  showAllSearchResults = false;

  if (searchStatus) searchStatus.textContent = 'Поиск...';

  try {
    await fetchSearchResults(value, token);
  } catch (error) {
    if (token !== latestSearchToken) return;
    if (error?.name === 'AbortError') return;

    if (searchStatus) searchStatus.textContent = 'Ошибка поиска. Попробуйте ещё раз.';
    clearSearchResultsUi();
  }
}

function reopenSearchDropdownFromInput() {
  if (!searchInput || !canControl()) return;

  const rawQuery = String(searchInput.value || '').trim();
  const normalizedQuery = rawQuery.toLowerCase();

  if (!rawQuery || normalizedQuery.length < SEARCH_MIN_LENGTH) return;

  const cached = getClientCachedSearch(normalizedQuery);

  if (lastSearchResults.length && lastSearchQueryNormalized === normalizedQuery) {
    renderAnimeResults(lastSearchResults);
    if (searchStatus) searchStatus.textContent = `Найдено: ${lastSearchResults.length}`;
    return;
  }

  if (cached && cached.length) {
    lastSearchQueryNormalized = normalizedQuery;
    lastSearchResults = sortSearchResults(cached, rawQuery);
    renderAnimeResults(lastSearchResults);

    if (searchStatus) searchStatus.textContent = `Найдено: ${lastSearchResults.length}`;
    return;
  }

  triggerSearchNow(rawQuery);
}

if (!window.AnivmesteDebounce) {
  window.AnivmesteDebounce = function debounce(fn, wait = 300) {
    let timer = null;

    const wrapped = (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };

    wrapped.cancel = () => clearTimeout(timer);
    return wrapped;
  };
}

const debouncedSearchAnime = window.AnivmesteDebounce(async (query) => {
  const rawQuery = String(query || '').trim();
  const normalizedQuery = russianLayout(rawQuery) || normalizeSearchQuery(rawQuery);

  if (!rawQuery || normalizedQuery.length < SEARCH_MIN_LENGTH) {
    latestSearchToken += 1;

    if (activeSearchAbortController) {
      activeSearchAbortController.abort();
      activeSearchAbortController = null;
    }

    lastSearchResults = [];
    lastSearchQueryNormalized = '';
    showAllSearchResults = false;
    clearSearchResultsUi();

    if (searchStatus) searchStatus.textContent = 'Введите минимум 2 символа';
    return;
  }

  if (!canControl()) return;

  latestSearchToken += 1;
  const token = latestSearchToken;
  showAllSearchResults = false;

  if (searchStatus) searchStatus.textContent = 'Поиск...';

  try {
    await fetchSearchResults(rawQuery, token);
  } catch (error) {
    if (token !== latestSearchToken) return;
    if (error?.name === 'AbortError') return;

    if (searchStatus) searchStatus.textContent = 'Ошибка поиска. Попробуйте ещё раз.';
    clearSearchResultsUi();
  }
}, SEARCH_DEBOUNCE_MS);

async function selectAnime(item) {
  if (!item || !canControl() || currentState.adUsersCount) return;
  const request = solo ? ++soloSelection : 0;
  if (selectedAnimeInfo) selectedAnimeInfo.innerHTML = 'Загрузка...';

  try {
    const data = await fetchJsonFallback(SELECT_ENDPOINTS, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        animeUrl: item.animeUrl,
        animeId: item.animeId,
        title: item.title,
        year: item.year,
        shikimoriId: item.shikimoriId,
        kodikId: item.kodikId
      })
    });

    if (solo && request !== soloSelection) return;
    selectedAnime = {
      ...data,
      shikimoriId: item.shikimoriId || data.shikimoriId || null,
      videos: Array.isArray(data?.videos) ? data.videos : []
    };

    const context = findDefaultContext(selectedAnime.videos);

    if (!context) {
      updateSelectedAnimeInfoContent(selectedAnime);
      showPlaceholderUi('Нет доступных серий', 'Для выбранного тайтла не удалось найти рабочий плеер');
      return;
    }

    updateSelectedAnimeInfoContent(selectedAnime);
    const episode = soloLibrary?.start(item, selectedAnime, context.episode) || context.episode;
    launchEpisode(episode, selectedAnime);
    if (solo) {
      searchStatus.textContent = '';
      document.title = selectedAnime.title + ' — AniVmeste';
      searchInput.blur();
      hideSearchResultsUi();
    }
  } catch (error) {
    if (solo && request !== soloSelection) return;
    if (String(error?.message || '').includes('ANIME_BLOCKED_BY_COUNTRY')) {
      showBlockedAnimeMessage();
      return;
    }

    selectedAnime = null;
    updateSelectedAnimeInfoContent(null);
    showPlaceholderUi('Ошибка', error.message || 'Не удалось загрузить аниме');
  }
}

function saveNickname() {
  const newUsername = sanitizeUsername(nicknameInput?.value);

  if (!newUsername) {
    alert('Введите ник');
    nicknameInput?.focus();
    return;
  }

  const oldUsername = username;
  username = newUsername;

  window.AniNick.save(username);

  if (nicknameInput) nicknameInput.value = username;

  if (roomId !== 'solo') {
    socket.emit('change-username', {
      roomId,
      username
    });
  } else if (oldUsername !== username) {
    sys(`Теперь вы ${username}`);
  }
}

const watchStates = {
  playing: ['Смотрит', 'M7 4l12 8-12 8Z'],
  paused: ['На паузе', 'M8 5v14M16 5v14'],
  ad: ['Реклама', 'M3 5h18v14H3ZM7 9h10M7 13h6'],
  stale: ['Нет данных', 'M12 4v9M12 18v1'],
  waiting: ['Ожидает', 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2']
};

const catPicker = document.getElementById('catPicker');
const chooseCat = document.getElementById('chooseCat');
let ownStyle;
let catSignature = '';

function updateCats(users) {
  const signature = JSON.stringify([ownStyle, ...users.map(u => [u.chatStyle, u.catId])]);
  if (signature === catSignature) return;
  catSignature = signature;
  const own = users.find(u => u.chatStyle === ownStyle);
  if (!own || !Number.isInteger(own.catId)) return;
  chooseCat.disabled = false;
  chooseCat.replaceChildren(ChatModule.catIcon(own.catId, 30), 'Сменить котика');
  chooseCat.title = catCatalog[own.catId][0];
  const taken = new Set(users.map(u => u.catId));
  document.querySelectorAll('#catGrid button').forEach((btn, i) => {
    const mine = i === own.catId;
    btn.disabled = taken.has(i);
    btn.setAttribute('aria-pressed', String(mine));
    btn.title = catCatalog[i][0] + (mine ? ' — ваш котик' : btn.disabled ? ' — занят' : '');
  });
  document.getElementById('randomCat').disabled = taken.size >= catCatalog.length;
  const avatars = new Map(users.map(u => [u.chatStyle, u.catId]));
  chatMessages.querySelectorAll('.chat-entry').forEach(row => {
    const id = avatars.get(Number(row.dataset.style));
    if (id != null && row.firstChild.title !== catCatalog[id][0]) {
      row.firstChild.replaceWith(ChatModule.catIcon(id));
    }
  });
}

function bindCats() {
  const grid = document.getElementById('catGrid');
  const status = document.getElementById('catStatus');
  const change = catId => socket.emit('change-cat', { roomId, catId });
  catCatalog.forEach(([label], i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.append(ChatModule.catIcon(i, 50), label);
    button.onclick = () => change(i);
    grid.append(button);
  });
  chooseCat.onclick = () => {
    status.textContent = 'Занятые котики отмечены серым';
    catPicker.showModal();
  };
  document.getElementById('closeCats').onclick = () => catPicker.close();
  document.getElementById('randomCat').onclick = () => change('random');
  catPicker.addEventListener('close', showPendingSupport);
  socket.on('cat-saved', () => catPicker.close());
  socket.on('cat-error', () => { status.textContent = 'Котик уже занят. Выберите другого.'; });
}

function renderUsers(users) {
  if (!usersList || solo) return;
  if (Array.isArray(users)) {
    updateCats(users);
    latestRoomUsers = users.slice().sort((a, b) => Number(b.isHost) - Number(a.isHost));
    document.getElementById('viewerCount').textContent = latestRoomUsers.length;
  }
  if (!isUsersPanelOpen) return;

  const now = Date.now();
  const html = latestRoomUsers.map(user => {
    const age = Math.max(0, now - Number(user.timeUpdatedAt || 0));
    const state = user.inAdvertisement ? 'ad'
      : !currentState.embedUrl ? 'waiting'
      : age > USER_TIME_STALE_MS ? 'stale'
      : user.playbackPaused ? 'paused' : 'playing';
    const [label, path] = watchStates[state];
    const elapsed = state === 'playing' ? age / 1000 : 0;
    const time = state === 'waiting' ? '00:00' : formatWatchTime(Number(user.currentTime || 0) + elapsed);
    const name = escapeHtml(String(user.username || 'Гость'));
    return `<div class="watch-row" role="listitem">
      <div class="watch-name">${ChatModule.catIcon(user.catId, 23).outerHTML}${user.isHost ? `<span class="watch-host" title="Хост" role="img" aria-label="Хост">${hostIcon}</span>` : ''}<bdi>${name}</bdi></div>
      <span class="watch-status ${state}">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>${label}
      </span>
      <span class="watch-time">${time}</span>
    </div>`;
  }).join('') || '<div class="empty-state">Зрителей пока нет</div>';
  if (html !== lastViewerMarkup) {
    const scroll = usersList.scrollTop;
    usersList.innerHTML = html;
    usersList.scrollTop = scroll;
    lastViewerMarkup = html;
  }
}

let lastViewerMarkup = '';

function startUsersRenderTicker() {
  if (usersRenderTicker) clearInterval(usersRenderTicker);
  usersRenderTicker = setInterval(() => renderUsers(), 1000);
}

function initializeRoomSupportModal() {
  if (roomSupportDescription) roomSupportDescription.textContent = SUPPORT_CONFIG.description || '';
  if (roomSupportThanks) roomSupportThanks.textContent = SUPPORT_CONFIG.thanksText || '';
  if (roomSupportBoostyLink) roomSupportBoostyLink.href = BOOSTY_URL;
  if (roomSupportDonationAlertsLink) roomSupportDonationAlertsLink.href = DONATIONALERTS_URL;

  if (!roomSupportModal) return;

  roomSupportModal.classList.add('hidden');
  roomSupportModal.classList.remove('is-visible', 'is-hiding');
  roomSupportModal.setAttribute('aria-hidden', 'true');
  roomSupportModal.style.setProperty('display', 'none', 'important');
}

const player = window.PlayerModule;
const statusLine = document.getElementById('syncStatus');
let currentState = { version: -1, media: 0 };
let synced = false;
let receivedAt = 0;
let lastTick = 0;
let lastCorrection = -Infinity;
let restoring = false;
let pendingSelection = null;
let queuedSelection = null;
let queuedSample = null;
let waitingForAdRelease = false;

function targetTime() {
  const { currentTime, paused } = currentState.playback;
  return currentTime + (paused ? 0 : (performance.now() - receivedAt) / 1000);
}

function correct(force = false) {
  if (!synced || !currentState.embedUrl || !player.ready || player.ad || waitingForAdRelease) return;
  if (isHost && !restoring && !currentState.adUsersCount && !force) return;
  const now = performance.now();

  const goal = targetTime();
  const paused = currentState.playback.paused;
  const drift = Math.abs(goal - player.position());
  const seek = drift > (paused || force ? 0.35 : 1.4);
  if (!seek && paused === player.paused) restoring = false;
  if (!force && now - lastCorrection < 800) return;
  if (paused !== player.paused || force || seek) {
    lastCorrection = now;
    if (paused) player.command('pause');
    if (seek) player.command('seek', { time: goal, seconds: goal });
    if (!paused) player.command('play');
  }
}

function mount(state) {
  currentLoadedEmbedUrl = state.embedUrl;
  player.mountIframe(document.getElementById('playerWrapper'), {
    src: state.embedUrl, title: state.title
  });
}

function choose(data, internal = false) {
  if (solo) return mount(data);
  if (!isHost || !synced || currentState.adUsersCount || player.ad) return;
  pendingSelection = internal ? data : null;
  socket.emit('change-video', { ...data, roomId, media: currentState.media });
}

function launchEpisode(episode, anime) {
  choose({
    animeId: anime.animeId, animeUrl: anime.animeUrl, title: anime.title,
    episodeNumber: getEpisodeNumber(episode), season: getSeasonNumber(episode),
    translationId: episode.translationId, translationTitle: getPlayerName(episode),
    embedUrl: getIframeUrl(episode)
  });
}

function onSelection({ detail: change }) {
  if (!synced || !currentState.embedUrl || player.ad || !change) return;
  if (pendingSelection) {
    queuedSelection = change;
    return;
  }
  const state = currentState;
  const link = change.link || change.url || change.iframe_url || change.iframeUrl ||
    change.player_link || change.playerLink || change.src;
  let url;
  try { url = new URL(link || state.embedUrl, state.embedUrl); } catch { return; }
  const episodeNumber = Number(change.episode ?? change.episode_number ?? change.number ??
    url.searchParams.get('episode')) || state.episodeNumber;
  const season = Number(change.season ?? url.searchParams.get('season')) || state.season;
  const id = change.translation_id ?? change.translationId ?? change.translation?.id ??
    url.searchParams.get('translation');
  const label = change.translation_title || change.translationTitle || change.translation?.title ||
    (typeof change.translation === 'string' ? change.translation : '');
  const differentEpisode = episodeNumber !== state.episodeNumber || season !== state.season;
  const differentVoice = id != null ? String(id) !== String(state.translationId)
    : !!label && label !== state.translationTitle;
  const old = new URL(state.embedUrl);
  const differentPath = link && (old.pathname !== url.pathname || old.origin !== url.origin);
  if (!differentEpisode && !differentVoice && !differentPath && (!link || url.search === old.search || !url.search)) return;
  if (!isHost || currentState.adUsersCount) {
    if (differentEpisode || differentVoice || differentPath) mount(currentState);
    return;
  }
  const match = selectedAnime?.videos?.find(v => getEpisodeNumber(v) === episodeNumber &&
    getSeasonNumber(v) === season && (id != null ? String(v.translationId) === String(id)
    : getPlayerName(v) === (label || state.translationTitle)));
  if (!link && match) url = new URL(getIframeUrl(match), old);
  if (!link && differentVoice && !match && id == null) {
    sys('Kodik не передал ссылку или идентификатор озвучки.');
    return;
  }
  url.searchParams.set('season', season);
  url.searchParams.set('episode', episodeNumber);
  if (!link && !match && differentVoice) url.searchParams.set('translation', id);
  choose({
    animeId: state.animeId, animeUrl: state.animeUrl, title: state.title,
    translationId: id ?? match?.translationId ?? state.translationId,
    translationTitle: label || match?.translationTitle || state.translationTitle,
    episodeNumber, season, embedUrl: url.href,
    keepTime: !differentEpisode, playing: !player.paused
  }, true);
}

function receive(state, initial = false) {
  if (!initial && (!synced || state.version <= currentState.version)) return;
  const changed = state.media !== currentState.media || currentLoadedEmbedUrl !== state.embedUrl;
  const internal = pendingSelection && state.embedUrl === pendingSelection.embedUrl && !initial;
  const wasLocked = currentState.adUsersCount > 0;
  currentState = state;
  if (!initial && state.endedTogether) scheduleSupportPrompt();
  if (changed || initial) renderUsers();
  receivedAt = performance.now();
  if (initial) {
    isHost = state.isHost;
    synced = true;
    if (player.ad && !changed) reportAd(true);
  }
  if (initial || changed) {
    pendingSelection = null;
    if (internal) {
      if (player.ad) reportAd(true);
      if (queuedSelection) onSelection({ detail: queuedSelection });
      if (queuedSample && !pendingSelection && !player.ad) sendSample(queuedSample);
    }
    queuedSelection = queuedSample = null;
  }
  if (initial && isHost && state.embedUrl) restoring = true;
  if (!state.embedUrl) {
    showPlaceholderUi('Ничего не выбрано', isHost ? 'Выберите аниме' : 'Хост пока не запустил тайтл');
  } else if (changed || initial && !currentLoadedEmbedUrl) {
    waitingForAdRelease = false;
    restoring = initial && isHost;
    if (internal) currentLoadedEmbedUrl = state.embedUrl;
    else mount(state);
    if (!isHost || !selectedAnime) updateSelectedAnimeInfoContent({ title: state.title });
  }
  statusLine.textContent = state.adUsersCount
    ? 'Ждём окончания рекламы у зрителей (' + state.adUsersCount + ')'
    : state.embedUrl ? [state.translationTitle, 'Сезон ' + state.season, 'Серия ' + state.episodeNumber,
      !isHost && !state.playback.paused ? 'Если видео не началось, нажмите ▶ в плеере' : ''].filter(Boolean).join(' · ') : '';
  if (initial || changed || state.reason === 'ads') updateControlState();
  if (!state.embedUrl) return;
  if (state.reason === 'ads' || initial) waitingForAdRelease = false;
  if (wasLocked && !state.adUsersCount || state.reason === 'ads' && !state.adUsersCount) {
    restoring = isHost;
    correct(true);
  } else if (!isHost || restoring || state.adUsersCount) {
    correct(initial || ['pause','play','seek','ads'].includes(state.reason));
  }
}

function reportAd(active) {
  if (!synced || pendingSelection) return;
  waitingForAdRelease = !active;
  socket.emit('viewer-ad-state', { roomId, media: currentState.media, inAdvertisement: active });
}

function sendSample(detail) {
  const now = performance.now();
  if (detail.action === 'tick' && !detail.nearEnd && now - lastTick < 1200) return;
  lastTick = now;
  socket.emit('player-control', {
    roomId, media: currentState.media, version: currentState.version,
    action: detail.action, currentTime: detail.time, ended: detail.ended, nearEnd: detail.nearEnd
  });
}

function bindPlayerEvents() {
  window.addEventListener('player:sample', ({ detail }) => {
    if (detail.ended || detail.nearEnd) scheduleSupportPrompt();
  });
  window.addEventListener('player:advert', showPendingSupport);
  if (solo) return;
  window.addEventListener('player:advert', e => reportAd(e.detail));
  window.addEventListener('player:selection', onSelection);
  window.addEventListener('player:ready', () => {
    if (!isHost || restoring || currentState.adUsersCount) correct(true);
  });
  window.addEventListener('player:sample', ({ detail }) => {
    if (!synced || waitingForAdRelease || player.ad) return;
    if (pendingSelection) {
      if (detail.action !== 'tick') queuedSample = detail;
      return;
    }
    if (!isHost || currentState.adUsersCount || restoring) return correct();
    sendSample(detail);
  });
  setInterval(() => {
    if (!synced || !currentState.embedUrl || !player.ready || player.ad) return;
    correct();
    socket.emit('update-user-time', {
      roomId, media: currentState.media, currentTime: player.position(), paused: player.paused
    });
  }, 1200);
}

const rulesDialog = document.getElementById('chatConsent');
const rulesVersion = Number(rulesDialog?.dataset.version);
const consentKey = 'anivmeste_chat_rules_v' + rulesVersion + '_' + consentOwner;
let rulesAccepted = !solo && safeLocalStorageGet(consentKey) === 'yes';
let rulesCompatible = false;

function confirmRules() {
  if (rulesAccepted && synced && rulesCompatible && !solo) {
    socket.emit('accept-chat-rules', { roomId, rulesVersion });
  }
}

function bindSocketEvents() {
  if (solo) {
    isHost = true;
    return;
  }
  let refreshed = false;
  socket.on('connect', () => {
    refreshed = false;
    socket.emit('join-room', { roomId, username, token: accessToken });
  });
  socket.on('connect_error', async error => {
    if (error.message !== 'SESSION_REQUIRED') {
      statusLine.textContent = 'Не удалось подключиться к комнате. Повторяем попытку…';
      return;
    }
    if (!refreshed) {
      refreshed = true;
      try {
        const response = await fetch('/api/room-session', { cache: 'no-store' });
        if (response.ok) return socket.connect();
      } catch { /* Show the recovery message below. */ }
    }
    statusLine.textContent = 'Для входа в комнату разрешите cookie сайта и обновите страницу.';
  });
  socket.on('disconnect', () => {
    hideSupportPrompt();
    catPicker.close();
    chooseCat.disabled = true;
    catSignature = '';
    synced = isHost = false;
    updateControlState();
    statusLine.textContent = 'Соединение потеряно';
  });
  socket.on('join-error', ({ message }) => {
    socket.disconnect();
    statusLine.textContent = message;
    sys(message);
    copyLinkBtn.disabled = true;
  });
  socket.on('sync-state', state => {
    ownStyle = state.chatStyle;
    receive(state, true);
    rulesCompatible = state.rulesVersion === rulesVersion;
    if (!rulesCompatible) sys('Правила чата изменились. Обновите страницу для отправки сообщений.');
    confirmRules();
  });
  socket.on('room-state', state => receive(state));
  socket.on('room-users', renderUsers);

  socket.on('system-message', ({ text }) => sys(text));

  socket.on('chat-message', ({ username: author, message, time, chatStyle, catId, isSelf }) => {
    if (!chatMessages || !window.ChatModule) return;

    const isSelfMessage = isSelf === true;

    window.ChatModule.appendMessage(chatMessages, {
      username: author,
      chatStyle,
      catId,
      message,
      time,
      isSelf: isSelfMessage
    });

    if (!isSelfMessage) playChatSound();
  });
}

function bindChatEvents() {
  bindCats();
  const check = document.getElementById('agreeRules');
  const accept = document.getElementById('acceptRules');
  const cancel = document.getElementById('cancelRules');
  const rulesText = document.getElementById('rulesText');
  const contact = document.getElementById('rulesContact');
  const email = CONFIG.contacts?.email;
  if (email) {
    contact.href = 'mailto:' + email;
    contact.textContent = email;
    contact.hidden = false;
  }
  let pendingSend = false;
  function showRules(sendAfter) {
    if (rulesDialog.open) return;
    pendingSend = sendAfter;
    check.checked = false;
    accept.disabled = true;
    accept.hidden = rulesAccepted;
    document.getElementById('rulesCheck').hidden = rulesAccepted;
    cancel.textContent = rulesAccepted ? 'Закрыть' : 'Отмена';
    accept.textContent = sendAfter ? 'Принять и отправить' : 'Принять';
    rulesDialog.showModal();
    rulesText.scrollTop = 0;
    rulesText.focus({ preventScroll: true });
  }
  document.getElementById('openRules').onclick = () => showRules(false);
  check.onchange = () => { accept.disabled = !check.checked; };
  cancel.onclick = () => rulesDialog.close();
  accept.onclick = () => {
    if (!rulesDialog.open || !check.checked || rulesAccepted) return;
    rulesAccepted = true;
    safeLocalStorageSet(consentKey, 'yes');
    confirmRules();
    rulesDialog.close();
    if (pendingSend) sendBtn.click();
  };
  if (sendBtn && chatInput) {
    sendBtn.addEventListener('click', () => {
      const message = chatInput.value.trim();
      if (!message) return;
      if (!rulesCompatible && synced) {
        sys('Обновите страницу, чтобы принять актуальные правила чата.');
        return;
      }
      if (!rulesAccepted) {
        showRules(true);
        return;
      }
      if (!synced) return;

      playSendSound();

      socket.emit('chat-message', { rulesVersion, roomId, username, message });

      chatInput.value = '';
      chatInput.focus();
    });

    chatInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing && !event.repeat) sendBtn.click();
    });
  }
}

function bindUiEvents() {
  if (!solo) bindChatEvents();
  document.addEventListener('fullscreenchange', showPendingSupport);
  document.addEventListener('visibilitychange', showPendingSupport);
  rulesDialog?.addEventListener('close', showPendingSupport);
  for (const event of ['pointerenter', 'pointerleave', 'focusin', 'focusout']) {
    supportPrompt.addEventListener(event, () => requestAnimationFrame(timeSupportPrompt));
  }
  document.getElementById('dismissSupport')?.addEventListener('click', hideSupportPrompt);
  document.getElementById('supportServer')?.addEventListener('click', openRoomSupportModal);
  window.addEventListener('pointerdown', () => {
    unlockAudioContext();
  });

  window.addEventListener('keydown', () => {
    unlockAudioContext();
  });

  document.addEventListener('click', (event) => {
    const withinSearch = event.target.closest('.anime-search-section, .center-search-panel');
    if (!withinSearch) hideSearchResultsUi();

  });

  if (!solo && copyLinkBtn) {
    copyLinkBtn.addEventListener('click', () => {
      if (!synced || !socket.connected) return sys('Дождитесь подключения к комнате.');
      socket.emit('create-invite', { roomId });
    });
    socket.on('invite-created', async ({ token }) => {
      const inviteUrl = `${window.location.origin}/room/${encodeURIComponent(roomId)}#${token}`;

      try {
        await navigator.clipboard.writeText(inviteUrl);
        sys('Ссылка скопирована');
      } catch {
        window.prompt('Скопируйте ссылку:', inviteUrl);
      }
    });
  }

  if (cinemaModeBtn) {
    cinemaModeBtn.addEventListener('click', () => {
      const active = roomPage.classList.toggle('cinema-mode');
      cinemaModeBtn.setAttribute('aria-pressed', String(active));
      cinemaModeBtn.title = active ? 'Выйти из режима кинотеатра' : 'Режим кинотеатра';
      window.scrollTo(0, 0);
    });
  }

  if (supportRoomBtn) {
    supportRoomBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openRoomSupportModal(event);
    });
  }

  if (roomSupportModalBackdrop) {
    roomSupportModalBackdrop.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeRoomSupportModal(event);
    });
  }

  if (closeRoomSupportModalBtn) {
    closeRoomSupportModalBtn.addEventListener('click', closeRoomSupportModal);
  }

  if (roomSupportModal) {
    roomSupportModal.addEventListener('click', (event) => {
      if (event.target === roomSupportModal) {
        closeRoomSupportModal(event);
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (roomPage.classList.contains('cinema-mode') && !rulesDialog?.open && !catPicker?.open && roomSupportModal?.classList.contains('hidden')) {
        cinemaModeBtn.click();
      }
      if (roomSupportModal && !roomSupportModal.classList.contains('hidden')) {
        closeRoomSupportModal(event);
      }

    }
  });

  if (toggleUsersPanelBtn) {
    toggleUsersPanelBtn.addEventListener('click', () => {
      setUsersPanelOpen(!isUsersPanelOpen);
    });
  }

  if (saveNicknameBtn) {
    saveNicknameBtn.addEventListener('click', saveNickname);
  }

  if (nicknameInput) {
    nicknameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') saveNickname();
    });
  }

  if (searchInput) {
    searchInput.addEventListener('input', () => {
      latestSearchToken++;
      activeSearchAbortController?.abort();
      clearSearchResultsUi();
      const value = searchInput.value;
      const corrected = russianLayout(value);
      searchStatus.textContent = corrected && /[;[\]',.]/.test(value)
        ? 'Ищем также «' + corrected + '»' : '';
      debouncedSearchAnime(value);
    });
    searchInput.addEventListener('click', () => reopenSearchDropdownFromInput());
    searchInput.addEventListener('focus', () => reopenSearchDropdownFromInput());

    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        hideSearchResultsUi();
        searchInput.blur();
        debouncedSearchAnime.cancel();
      }

      if (event.key === 'Enter') {
        event.preventDefault();
        debouncedSearchAnime.cancel();
        triggerSearchNow(searchInput.value);
      }
    });
  }

  window.addEventListener('beforeunload', () => {
    if (usersRenderTicker) {
      clearInterval(usersRenderTicker);
      usersRenderTicker = null;
    }

    if (activeSearchAbortController) {
      activeSearchAbortController.abort();
      activeSearchAbortController = null;
    }

    if (roomSupportCloseTimer) {
      clearTimeout(roomSupportCloseTimer);
      roomSupportCloseTimer = null;
    }
  });
}

function initRoomPage() {
  updateRoomDocumentMeta(roomId);

  if (nicknameInput) nicknameInput.value = username;

  initializeRoomSupportModal();
  bindPlayerEvents();
  bindSocketEvents();
  bindUiEvents();
  if (!solo && !accessToken) {
    copyLinkBtn.disabled = true;
    statusLine.textContent = 'Для входа нужна полная ссылка-приглашение. Старые комнаты нужно создать заново.';
    sys(statusLine.textContent);
  } else {
    socket?.connect();
  }

  setUsersPanelOpen(false);
  updateControlState();
  updateSelectedAnimeInfoContent(null);
  showPlaceholderUi('Ничего не выбрано', isHost ? 'Выберите аниме' : 'Хост пока не запустил тайтл');
  if (solo) {
    searchInput.setAttribute('aria-label', 'Поиск аниме');
    cinemaModeBtn.setAttribute('aria-pressed', 'false');
    if (window.matchMedia('(pointer: fine)').matches) searchInput.focus();
  } else {
    renderUsers([]);
    startUsersRenderTicker();
  }

}

initRoomPage();
