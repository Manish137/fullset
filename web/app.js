/* FullSet — Free Official Stand-Up Comedy PWA
 * Pure ES module, zero runtime dependencies, official YouTube IFrame Player API only.
 */

const STORAGE_KEYS = {
  myList: 'fullset_mylist_v1',
  progress: 'fullset_progress_v1',
  history: 'fullset_history_v1',
};

const SPEEDS = [0.75, 1, 1.25, 1.5];

const state = {
  acts: [],
  actsById: new Map(),
  comedians: [],
  comediansBySlug: new Map(),
  heroAct: null,
  activeView: 'home',
  prevView: 'home',
  activeComedianSlug: null,
  selectedTimeBucket: null,
  homeCountry: 'US',
  // Explore filters
  filters: {
    q: '',
    length: 'all',
    country: 'All',
    language: 'All',
    category: 'All',
    sort: 'trending',
    visibleLimit: 36,
  },
  // Comedians directory filter
  comedianQuery: '',
  comedianCountry: 'All',
  // Library tab
  libTab: 'mylist',
  // Persisted user data
  myList: new Set(),
  progress: {}, // { [id]: { seconds, duration, updatedAt } }
  history: [],  // [{ id, watchedAt }]
  // Player state
  currentAct: null,
  playerMode: 'watch', // 'watch' | 'listen'
  playerOpen: false,
  isPlaying: false,
  speedIdx: 1,
  ytApiReady: false,
  ytPlayer: null,
  ytReady: false,
  pendingVideo: null,
  progressTimer: null,
  // Sleep timer
  sleepMode: null, // null | 'countdown' | 'end'
  sleepEndTime: 0,
  sleepInterval: null,
  // Wake Lock
  wakeLock: null,
  wakeLockEnabled: false,
};

// ===== Utilities =====
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function slugify(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function timeBucketFor(mins) {
  if (mins <= 20) return '15';
  if (mins <= 37) return '30';
  if (mins <= 52) return '45';
  return '60+';
}

function formatViews(n) {
  if (!n || n < 1000) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  return `${Math.round(n / 1000)}K views`;
}

let toastTimer = null;
function showToast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2600);
}

// ===== Persistence =====
function loadStorage() {
  try {
    const rawList = JSON.parse(localStorage.getItem(STORAGE_KEYS.myList) || '[]');
    state.myList = new Set(Array.isArray(rawList) ? rawList : []);
  } catch {
    state.myList = new Set();
  }
  try {
    const rawProg = JSON.parse(localStorage.getItem(STORAGE_KEYS.progress) || '{}');
    state.progress = rawProg && typeof rawProg === 'object' ? rawProg : {};
  } catch {
    state.progress = {};
  }
  try {
    const rawHist = JSON.parse(localStorage.getItem(STORAGE_KEYS.history) || '[]');
    state.history = Array.isArray(rawHist) ? rawHist : [];
  } catch {
    state.history = [];
  }
}

function saveMyList() {
  try {
    localStorage.setItem(STORAGE_KEYS.myList, JSON.stringify([...state.myList]));
  } catch {}
}

function saveProgress() {
  try {
    localStorage.setItem(STORAGE_KEYS.progress, JSON.stringify(state.progress));
  } catch {}
}

function saveHistory() {
  try {
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(state.history.slice(0, 120)));
  } catch {}
}

function recordHistory(actId) {
  state.history = state.history.filter((h) => h.id !== actId);
  state.history.unshift({ id: actId, watchedAt: Date.now() });
  saveHistory();
}

function updateActProgress(actId, currentSec, durationSec) {
  if (!actId || !durationSec || durationSec < 60) return;
  const pct = currentSec / durationSec;
  if (pct >= 0.93) {
    // Finished — remove from Continue Watching
    if (state.progress[actId]) {
      delete state.progress[actId];
      saveProgress();
      renderContinueShelf();
    }
    return;
  }
  if (currentSec >= 8) {
    state.progress[actId] = {
      seconds: Math.floor(currentSec),
      duration: Math.floor(durationSec),
      updatedAt: Date.now(),
    };
    saveProgress();
  }
}

function toggleMyList(actId) {
  const act = state.actsById.get(actId);
  if (!act) return false;
  let saved;
  if (state.myList.has(actId)) {
    state.myList.delete(actId);
    saved = false;
    showToast(`Removed "${act.title}" from My List`);
  } else {
    state.myList.add(actId);
    saved = true;
    showToast(`Saved "${act.title}" to My List`);
  }
  saveMyList();
  syncBookmarkButtons(actId);
  if (state.activeView === 'library') renderLibrary();
  return saved;
}

function syncBookmarkButtons(actId) {
  const saved = state.myList.has(actId);
  $$(`[data-bookmark-id="${CSS.escape(actId)}"]`).forEach((btn) => {
    btn.setAttribute('aria-pressed', String(saved));
    btn.setAttribute('aria-label', saved ? 'Remove from My List' : 'Save to My List');
  });
  if (state.heroAct && state.heroAct.id === actId) {
    $('#hero-list-btn').setAttribute('aria-pressed', String(saved));
  }
  if (state.currentAct && state.currentAct.id === actId) {
    $('#player-mylist-btn').setAttribute('aria-pressed', String(saved));
    $('#player-mylist-label').textContent = saved ? 'In My List' : 'My List';
  }
}

// ===== Card Builders =====
function buildActCard(act, { showRemoveContinue = false } = {}) {
  const prog = state.progress[act.id];
  const pct = prog && prog.duration ? Math.min(100, Math.round((prog.seconds / prog.duration) * 100)) : 0;
  const remainingMin = prog && prog.duration ? Math.max(1, Math.round((prog.duration - prog.seconds) / 60)) : 0;
  const saved = state.myList.has(act.id);

  const card = document.createElement('article');
  card.className = 'act-card';
  card.innerHTML = `
    <button type="button" class="act-thumb-btn" data-play-id="${escapeHtml(act.id)}" data-play-mode="watch" aria-label="Watch ${escapeHtml(act.comedian)} — ${escapeHtml(act.title)}">
      <img src="${escapeHtml(act.thumbnail)}" alt="${escapeHtml(act.comedian)} — ${escapeHtml(act.title)}" width="480" height="360" loading="lazy" decoding="async">
      <span class="thumb-scrim" aria-hidden="true"></span>
      <span class="thumb-country">${escapeHtml(act.country)} · ${escapeHtml(act.language)}</span>
      <span class="thumb-duration">${pct > 0 ? `${remainingMin}m left` : escapeHtml(act.lengthLabel)}</span>
      ${pct > 0 ? `<span class="thumb-progress" aria-label="${pct}% watched"><span class="thumb-progress-fill" style="width:${pct}%"></span></span>` : ''}
    </button>
    <div class="act-card-body">
      <button type="button" class="act-card-title" data-play-id="${escapeHtml(act.id)}" data-play-mode="watch">${escapeHtml(act.title)}</button>
      <button type="button" class="act-card-comedian" data-comedian-slug="${escapeHtml(slugify(act.comedian))}">${escapeHtml(act.comedian)}</button>
      <div class="act-card-meta">
        <span>${escapeHtml(act.categories[0] || act.channel)}</span>
        <div class="act-card-actions">
          <button type="button" class="card-mini-btn listen-quick" data-play-id="${escapeHtml(act.id)}" data-play-mode="listen" aria-label="Listen to ${escapeHtml(act.title)}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" aria-hidden="true"><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/></svg>
          </button>
          <button type="button" class="card-mini-btn" data-bookmark-id="${escapeHtml(act.id)}" aria-pressed="${saved}" aria-label="${saved ? 'Remove from My List' : 'Save to My List'}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="${saved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>
          </button>
          ${showRemoveContinue ? `<button type="button" class="card-mini-btn" data-remove-continue="${escapeHtml(act.id)}" aria-label="Remove from Resume">&times;</button>` : ''}
        </div>
      </div>
    </div>
  `;
  return card;
}

function buildComedianCard(c) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'comedian-card';
  btn.dataset.comedianSlug = c.slug;
  btn.innerHTML = `
    <span class="comedian-avatar">
      <img src="${escapeHtml(c.thumbnail)}" alt="${escapeHtml(c.name)}" width="148" height="148" loading="lazy" decoding="async">
    </span>
    <span class="comedian-name">${escapeHtml(c.name)}</span>
    <span class="comedian-sub">${c.acts.length} ${c.acts.length === 1 ? 'set' : 'sets'} · ${escapeHtml(c.country)}</span>
  `;
  return btn;
}

// ===== Home View Rendering =====
function pickDailyHero(offset = 0) {
  const pool = state.acts.filter((a) => a.lengthMinutes >= 22);
  const candidates = pool.length ? pool : state.acts;
  const daySeed = Math.floor(Date.now() / 86_400_000);
  const idx = (daySeed + offset) % candidates.length;
  return candidates[idx];
}

let heroOffset = 0;
function renderHero(act) {
  if (!act) return;
  state.heroAct = act;
  $('#hero-skeleton').hidden = true;
  $('#hero-card').hidden = false;

  const img = $('#hero-img');
  img.src = act.thumbnail;
  img.alt = `${act.comedian} — ${act.title}`;

  $('#hero-title').textContent = act.title;
  const comBtn = $('#hero-comedian-btn');
  comBtn.textContent = act.comedian;
  comBtn.dataset.comedianSlug = slugify(act.comedian);
  $('#hero-channel').textContent = act.channel;

  const chips = [
    `<span class="meta-pill amber">${escapeHtml(act.lengthLabel)}</span>`,
    `<span class="meta-pill">${escapeHtml(act.country)}</span>`,
    `<span class="meta-pill teal">${escapeHtml(act.language)}</span>`,
    ...act.categories.slice(0, 2).map((t) => `<span class="meta-pill">${escapeHtml(t)}</span>`),
  ];
  $('#hero-chips').innerHTML = chips.join('');
  $('#hero-list-btn').setAttribute('aria-pressed', String(state.myList.has(act.id)));
}

function renderContinueShelf() {
  const entries = Object.entries(state.progress)
    .map(([id, info]) => ({ act: state.actsById.get(id), info }))
    .filter((x) => x.act && x.info.seconds >= 8)
    .sort((a, b) => (b.info.updatedAt || 0) - (a.info.updatedAt || 0));

  const shelf = $('#shelf-continue');
  const track = $('#track-continue');
  if (!entries.length) {
    shelf.hidden = true;
    return;
  }
  shelf.hidden = false;
  track.innerHTML = '';
  const frag = document.createDocumentFragment();
  entries.slice(0, 12).forEach(({ act }) => frag.appendChild(buildActCard(act, { showRemoveContinue: true })));
  track.appendChild(frag);
}

function populateRow(selector, list, limit = 16) {
  const el = $(selector);
  el.innerHTML = '';
  const frag = document.createDocumentFragment();
  list.slice(0, limit).forEach((act) => frag.appendChild(buildActCard(act)));
  el.appendChild(frag);
}

function renderTimeCounts() {
  const counts = { '15': 0, '30': 0, '45': 0, '60+': 0 };
  state.acts.forEach((a) => {
    counts[timeBucketFor(a.lengthMinutes)] += 1;
  });
  Object.entries(counts).forEach(([k, n]) => {
    const el = document.getElementById(`count-bucket-${k}`);
    if (el) el.textContent = `${n} verified sets`;
  });
}

function selectTimeBucket(bucket) {
  if (state.selectedTimeBucket === bucket) {
    state.selectedTimeBucket = null;
    $$('.time-tile').forEach((t) => t.setAttribute('aria-pressed', 'false'));
    $('#time-results-shelf').hidden = true;
    $('#time-see-all-btn').hidden = true;
    return;
  }
  state.selectedTimeBucket = bucket;
  $$('.time-tile').forEach((t) => {
    t.setAttribute('aria-pressed', String(t.dataset.timeBucket === bucket));
  });
  const matching = state.acts.filter((a) => timeBucketFor(a.lengthMinutes) === bucket);
  populateRow('#time-results-track', matching, 18);
  $('#time-results-shelf').hidden = false;
  const seeAll = $('#time-see-all-btn');
  seeAll.hidden = false;
  seeAll.textContent = `See all ${matching.length} →`;
}

function renderHomeCountryRow(country) {
  state.homeCountry = country;
  $$('#home-country-chips .chip').forEach((ch) => {
    const active = ch.dataset.country === country;
    ch.classList.toggle('is-selected', active);
    ch.setAttribute('aria-selected', String(active));
  });
  const list = state.acts.filter((a) => a.country === country);
  populateRow('#track-country', list, 16);
}

function renderHome() {
  renderHero(pickDailyHero(heroOffset));
  renderTimeCounts();
  renderContinueShelf();

  // Trending (diverse mix of top acts across countries)
  const usTop = state.acts.filter((a) => a.country === 'US');
  const inTop = state.acts.filter((a) => a.country === 'India');
  const ukTop = state.acts.filter((a) => a.country === 'UK');
  const otherTop = state.acts.filter((a) => !['US', 'India', 'UK'].includes(a.country));
  const mixedTrending = [];
  for (let i = 0; i < 8; i++) {
    if (usTop[i]) mixedTrending.push(usTop[i]);
    if (inTop[i]) mixedTrending.push(inTop[i]);
    if (ukTop[i]) mixedTrending.push(ukTop[i]);
    if (otherTop[i]) mixedTrending.push(otherTop[i]);
  }
  populateRow('#track-trending', mixedTrending, 18);

  // New on the stage
  const newest = state.acts.filter((a) => a.isNew);
  if (newest.length) {
    $('#shelf-new').hidden = false;
    populateRow('#track-new', newest, 16);
  } else {
    $('#shelf-new').hidden = true;
  }

  // Spotlight Comedians
  const comTrack = $('#track-comedians');
  comTrack.innerHTML = '';
  const comFrag = document.createDocumentFragment();
  state.comedians.slice(0, 22).forEach((c) => comFrag.appendChild(buildComedianCard(c)));
  comTrack.appendChild(comFrag);

  // Country Switcher Chips
  const countryCounts = {};
  state.acts.forEach((a) => {
    countryCounts[a.country] = (countryCounts[a.country] || 0) + 1;
  });
  const orderedCountries = ['US', 'India', 'UK', 'Canada', 'Australia', 'South Africa'].filter((c) => countryCounts[c]);
  const chipWrap = $('#home-country-chips');
  chipWrap.innerHTML = orderedCountries
    .map(
      (c) =>
        `<button type="button" role="tab" class="chip ${c === state.homeCountry ? 'is-selected' : ''}" data-country="${escapeHtml(c)}" aria-selected="${c === state.homeCountry}">${escapeHtml(c)} (${countryCounts[c]})</button>`
    )
    .join('');
  renderHomeCountryRow(orderedCountries.includes(state.homeCountry) ? state.homeCountry : orderedCountries[0]);

  // Language shelves
  populateRow('#track-hindi', state.acts.filter((a) => a.language === 'Hindi'), 16);
  populateRow('#track-english', state.acts.filter((a) => a.language === 'English'), 16);

  // Clean comedy shelf
  populateRow('#track-clean', state.acts.filter((a) => a.categories.includes('Clean')), 16);

  $('#footer-stats').textContent = `${state.acts.length} verified official specials · ${state.comedians.length} comedians`;
  $('#about-count').textContent = String(state.acts.length);
}

// ===== Explore / Search View =====
function buildExploreFilters() {
  const countries = ['All', ...['US', 'India', 'UK', 'Canada', 'Australia', 'South Africa'].filter((c) => state.acts.some((a) => a.country === c))];
  const languages = ['All', ...Array.from(new Set(state.acts.map((a) => a.language)))];
  const catCounts = {};
  state.acts.forEach((a) => a.categories.forEach((t) => { catCounts[t] = (catCounts[t] || 0) + 1; }));
  const categories = ['All', ...Object.entries(catCounts).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k]) => k)];

  $('#filter-country').innerHTML = countries
    .map((c) => `<button type="button" class="chip ${c === 'All' ? 'is-selected' : ''}" data-val="${escapeHtml(c)}">${escapeHtml(c)}</button>`)
    .join('');
  $('#filter-language').innerHTML = languages
    .map((l) => `<button type="button" class="chip ${l === 'All' ? 'is-selected' : ''}" data-val="${escapeHtml(l)}">${escapeHtml(l)}</button>`)
    .join('');
  $('#filter-category').innerHTML = categories
    .map((t) => `<button type="button" class="chip ${t === 'All' ? 'is-selected' : ''}" data-val="${escapeHtml(t)}">${escapeHtml(t)}</button>`)
    .join('');
}

function syncFilterChipsUI() {
  const f = state.filters;
  $('#search-input').value = f.q;
  $('#search-clear-btn').hidden = !f.q;
  $('#sort-select').value = f.sort;

  $$('#filter-length .chip').forEach((b) => b.classList.toggle('is-selected', b.dataset.val === f.length));
  $$('#filter-country .chip').forEach((b) => b.classList.toggle('is-selected', b.dataset.val === f.country));
  $$('#filter-language .chip').forEach((b) => b.classList.toggle('is-selected', b.dataset.val === f.language));
  $$('#filter-category .chip').forEach((b) => b.classList.toggle('is-selected', b.dataset.val === f.category));

  const hasFilters = f.q || f.length !== 'all' || f.country !== 'All' || f.language !== 'All' || f.category !== 'All';
  $('#reset-filters-btn').hidden = !hasFilters;
}

function getFilteredActs() {
  const f = state.filters;
  const q = f.q.trim().toLowerCase();
  let list = state.acts.filter((a) => {
    if (f.length !== 'all' && timeBucketFor(a.lengthMinutes) !== f.length) return false;
    if (f.country !== 'All' && a.country !== f.country) return false;
    if (f.language !== 'All' && a.language !== f.language) return false;
    if (f.category !== 'All' && !a.categories.includes(f.category)) return false;
    if (q) {
      const hay = `${a.comedian} ${a.title} ${a.channel} ${a.country} ${a.language} ${a.categories.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  switch (f.sort) {
    case 'shortest':
      list = [...list].sort((a, b) => a.lengthSeconds - b.lengthSeconds);
      break;
    case 'longest':
      list = [...list].sort((a, b) => b.lengthSeconds - a.lengthSeconds);
      break;
    case 'newest':
      list = [...list].sort((a, b) => Number(b.isNew) - Number(a.isNew) || (b.views || 0) - (a.views || 0));
      break;
    case 'az':
      list = [...list].sort((a, b) => a.comedian.localeCompare(b.comedian) || a.title.localeCompare(b.title));
      break;
    default:
      list = [...list].sort((a, b) => (b.views || 0) - (a.views || 0));
  }
  return list;
}

function renderSearch() {
  syncFilterChipsUI();
  const list = getFilteredActs();
  $('#search-result-count').textContent = `Showing ${Math.min(list.length, state.filters.visibleLimit)} of ${list.length} specials`;

  const grid = $('#search-results-grid');
  const empty = $('#search-empty');
  const moreWrap = $('#search-load-more-wrap');

  if (!list.length) {
    grid.innerHTML = '';
    empty.hidden = false;
    moreWrap.hidden = true;
    return;
  }
  empty.hidden = true;
  grid.innerHTML = '';
  const frag = document.createDocumentFragment();
  list.slice(0, state.filters.visibleLimit).forEach((a) => frag.appendChild(buildActCard(a)));
  grid.appendChild(frag);
  moreWrap.hidden = list.length <= state.filters.visibleLimit;
}

function resetExploreFilters() {
  state.filters = { q: '', length: 'all', country: 'All', language: 'All', category: 'All', sort: 'trending', visibleLimit: 36 };
  renderSearch();
}

// ===== Comedians Directory & Detail Page =====
function renderComediansDirectory() {
  const countries = ['All', 'US', 'India', 'UK', 'Canada', 'Australia', 'South Africa'].filter(
    (c) => c === 'All' || state.comedians.some((com) => com.country === c)
  );
  $('#comedian-country-chips').innerHTML = countries
    .map((c) => `<button type="button" class="chip ${c === state.comedianCountry ? 'is-selected' : ''}" data-com-country="${escapeHtml(c)}">${escapeHtml(c)}</button>`)
    .join('');

  const q = state.comedianQuery.trim().toLowerCase();
  const filtered = state.comedians.filter((c) => {
    if (state.comedianCountry !== 'All' && c.country !== state.comedianCountry) return false;
    if (q && !c.name.toLowerCase().includes(q)) return false;
    return true;
  });

  $('#comedians-sub').textContent = `${filtered.length} comedians with verified full official sets.`;
  const grid = $('#comedians-grid');
  grid.innerHTML = '';
  const frag = document.createDocumentFragment();
  filtered.forEach((c) => frag.appendChild(buildComedianCard(c)));
  grid.appendChild(frag);
}

function openComedianPage(slug) {
  const c = state.comediansBySlug.get(slug);
  if (!c) return;
  if (state.playerOpen) minimizePlayer();
  state.activeComedianSlug = slug;
  const totalMins = c.acts.reduce((sum, a) => sum + a.lengthMinutes, 0);
  const langs = [...new Set(c.acts.map((a) => a.language))].join(', ');
  const topAct = c.acts[0];

  $('#comedian-detail-hero').innerHTML = `
    <div class="comedian-hero-avatar">
      <img src="${escapeHtml(c.thumbnail)}" alt="${escapeHtml(c.name)}" width="176" height="176">
    </div>
    <div class="comedian-hero-info">
      <h1>${escapeHtml(c.name)}</h1>
      <div class="comedian-hero-stats">
        <span class="meta-pill amber">${c.acts.length} ${c.acts.length === 1 ? 'Full Set' : 'Full Sets'}</span>
        <span class="meta-pill">${totalMins} total mins</span>
        <span class="meta-pill">${escapeHtml(c.country)}</span>
        <span class="meta-pill teal">${escapeHtml(langs)}</span>
      </div>
      <div class="hero-actions">
        <button type="button" class="btn btn-primary" data-play-id="${escapeHtml(topAct.id)}" data-play-mode="watch">Watch Top Set</button>
        <button type="button" class="btn btn-listen" data-play-id="${escapeHtml(topAct.id)}" data-play-mode="listen">Listen Now</button>
      </div>
    </div>
  `;

  const grid = $('#comedian-detail-grid');
  grid.innerHTML = '';
  const frag = document.createDocumentFragment();
  c.acts.forEach((a) => frag.appendChild(buildActCard(a)));
  grid.appendChild(frag);

  switchView('comedian-detail', { hash: `#comedian/${slug}` });
}

// ===== Library View =====
function renderLibrary() {
  const myListActs = [...state.myList].map((id) => state.actsById.get(id)).filter(Boolean);
  const continueActs = Object.entries(state.progress)
    .map(([id, info]) => ({ act: state.actsById.get(id), info }))
    .filter((x) => x.act && x.info.seconds >= 8)
    .sort((a, b) => (b.info.updatedAt || 0) - (a.info.updatedAt || 0))
    .map((x) => x.act);
  const historyActs = state.history.map((h) => state.actsById.get(h.id)).filter(Boolean);

  $('#badge-mylist').textContent = String(myListActs.length);
  $('#badge-continue').textContent = String(continueActs.length);
  $('#badge-history').textContent = String(historyActs.length);

  $$('.seg-tab').forEach((tab) => {
    const active = tab.dataset.libTab === state.libTab;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });

  let list = myListActs;
  let emptyTitle = 'Your My List is empty.';
  let emptySub = 'Tap the bookmark icon on any special to save it for later.';
  if (state.libTab === 'continue') {
    list = continueActs;
    emptyTitle = 'No half-watched specials.';
    emptySub = 'Any act you pause partway through appears here so you can pick right back up.';
  } else if (state.libTab === 'history') {
    list = historyActs;
    emptyTitle = 'No watch history yet.';
    emptySub = 'Specials you watch or listen to will be tracked here privately on your device.';
  }

  $('#library-toolbar').hidden = !(state.libTab === 'history' && historyActs.length > 0);
  const grid = $('#library-grid');
  const empty = $('#library-empty');
  if (!list.length) {
    grid.innerHTML = '';
    $('#library-empty-title').textContent = emptyTitle;
    $('#library-empty-sub').textContent = emptySub;
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  grid.innerHTML = '';
  const frag = document.createDocumentFragment();
  list.forEach((a) => frag.appendChild(buildActCard(a, { showRemoveContinue: state.libTab === 'continue' })));
  grid.appendChild(frag);
}

// ===== Navigation =====
function switchView(viewName, { hash = null } = {}) {
  if (viewName !== 'comedian-detail') state.prevView = viewName;
  state.activeView = viewName;

  const views = ['home', 'search', 'comedians', 'comedian-detail', 'library'];
  views.forEach((v) => {
    const el = document.getElementById(`view-${v}`);
    if (el) el.hidden = v !== viewName;
  });

  const navHighlight = viewName === 'comedian-detail' ? 'comedians' : viewName;
  $$('[data-nav]').forEach((btn) => {
    const active = btn.dataset.nav === navHighlight;
    btn.classList.toggle('is-active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  if (viewName === 'search') renderSearch();
  if (viewName === 'comedians') renderComediansDirectory();
  if (viewName === 'library') renderLibrary();
  if (viewName === 'home') renderContinueShelf();

  const targetHash = hash || `#${viewName}`;
  if (window.location.hash !== targetHash) {
    history.replaceState(null, '', targetHash);
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// ===== Official YouTube IFrame Player API =====
function loadYouTubeApi() {
  if (window.YT && window.YT.Player) {
    state.ytApiReady = true;
    return;
  }
  if ($('#yt-iframe-api-script')) return;
  const tag = document.createElement('script');
  tag.id = 'yt-iframe-api-script';
  tag.src = 'https://www.youtube.com/iframe_api';
  tag.async = true;
  document.head.appendChild(tag);
}

window.onYouTubeIframeAPIReady = () => {
  state.ytApiReady = true;
  if (state.pendingVideo) {
    const { id, startSeconds } = state.pendingVideo;
    state.pendingVideo = null;
    mountOrLoadYouTube(id, startSeconds);
  }
};

function mountOrLoadYouTube(videoId, startSeconds = 0) {
  $('#player-error-box').hidden = true;
  if (!state.ytApiReady || !window.YT || !window.YT.Player) {
    state.pendingVideo = { id: videoId, startSeconds };
    loadYouTubeApi();
    return;
  }

  if (state.ytPlayer && state.ytReady) {
    try {
      state.ytPlayer.loadVideoById({ videoId, startSeconds });
      state.ytPlayer.setPlaybackRate(SPEEDS[state.speedIdx]);
      return;
    } catch {}
  }

  // Fresh YT.Player instance
  const wrap = $('#yt-frame-wrap');
  wrap.innerHTML = '<div id="yt-player-mount"></div>';
  const playerVars = {
    autoplay: 1,
    playsinline: 1,
    rel: 0,
    modestbranding: 1,
    iv_load_policy: 3,
    start: Math.floor(startSeconds),
  };
  if (window.location.origin && window.location.origin.startsWith('http')) {
    playerVars.origin = window.location.origin;
  }

  state.ytReady = false;
  state.ytPlayer = new window.YT.Player('yt-player-mount', {
    videoId,
    playerVars,
    events: {
      onReady: (ev) => {
        state.ytReady = true;
        try {
          ev.target.setPlaybackRate(SPEEDS[state.speedIdx]);
          ev.target.playVideo();
        } catch {}
        startProgressPolling();
      },
      onStateChange: (ev) => {
        const YTState = window.YT.PlayerState;
        const playing = ev.data === YTState.PLAYING;
        state.isPlaying = playing;
        syncPlayPauseUI();
        if (ev.data === YTState.ENDED) {
          if (state.currentAct) {
            delete state.progress[state.currentAct.id];
            saveProgress();
            renderContinueShelf();
          }
          if (state.sleepMode === 'end') {
            clearSleepTimer();
            releaseWakeLock();
            showToast('Sleep timer ended after this set.');
          }
        }
      },
      onError: () => {
        $('#player-error-box').hidden = false;
        $('#player-error-msg').textContent = 'YouTube blocked embedded playback in this session. You can still watch it free on the official channel.';
        if (state.currentAct) {
          $('#player-yt-fallback-link').href = `https://www.youtube.com/watch?v=${state.currentAct.id}`;
        }
      },
    },
  });
}

function startProgressPolling() {
  clearInterval(state.progressTimer);
  state.progressTimer = setInterval(() => {
    if (!state.ytPlayer || !state.ytReady || !state.currentAct) return;
    try {
      const cur = state.ytPlayer.getCurrentTime() || 0;
      const dur = state.ytPlayer.getDuration() || state.currentAct.lengthSeconds;
      const scrubber = $('#listen-scrubber');
      if (dur > 0) {
        scrubber.max = String(Math.floor(dur));
        if (document.activeElement !== scrubber) {
          scrubber.value = String(Math.floor(cur));
        }
        $('#listen-time-cur').textContent = formatClock(cur);
        $('#listen-time-tot').textContent = formatClock(dur);
      }
      if (state.isPlaying) {
        updateActProgress(state.currentAct.id, cur, dur);
      }
    } catch {}
  }, 1000);
}

function syncPlayPauseUI() {
  const playing = state.isPlaying;
  $('#listen-play-svg').hidden = playing;
  $('#listen-pause-svg').hidden = !playing;
  $('#mini-play-icon').hidden = playing;
  $('#mini-pause-icon').hidden = !playing;
  $('#listen-eq').classList.toggle('is-playing', playing);
}

function setPlayerMode(mode) {
  state.playerMode = mode;
  const isListen = mode === 'listen';
  $('#stage-shell').dataset.mode = mode;
  $('#listen-controls').hidden = !isListen;
  $('#mode-watch-btn').classList.toggle('is-active', !isListen);
  $('#mode-watch-btn').setAttribute('aria-pressed', String(!isListen));
  $('#mode-listen-btn').classList.toggle('is-active', isListen);
  $('#mode-listen-btn').setAttribute('aria-pressed', String(isListen));
}

function openPlayer(actId, mode = 'watch') {
  const act = state.actsById.get(actId);
  if (!act) return;

  const isSame = state.currentAct && state.currentAct.id === act.id;
  state.currentAct = act;
  state.playerOpen = true;

  $('#player-overlay').hidden = false;
  $('#mini-player').hidden = true;
  setPlayerMode(mode);

  // Populate metadata
  $('#listen-art').src = act.thumbnail;
  $('#player-title').textContent = act.title;
  $('#dim-title').textContent = `${act.comedian} — ${act.title}`;

  const comLink = $('#player-comedian-link');
  comLink.textContent = `${act.comedian} →`;
  comLink.dataset.comedianSlug = slugify(act.comedian);

  const chLink = $('#player-channel-link');
  chLink.href = act.channelUrl || `https://www.youtube.com/watch?v=${act.id}`;
  chLink.textContent = `${act.channel} (Official) ↗`;

  $('#player-chips').innerHTML = [
    `<span class="meta-pill amber">${escapeHtml(act.lengthLabel)}</span>`,
    `<span class="meta-pill">${escapeHtml(act.country)}</span>`,
    `<span class="meta-pill teal">${escapeHtml(act.language)}</span>`,
    ...act.categories.map((t) => `<span class="meta-pill">${escapeHtml(t)}</span>`),
  ].join('');

  $('#listen-time-tot').textContent = formatClock(act.lengthSeconds);
  syncBookmarkButtons(act.id);

  // Mini-player metadata
  $('#mini-thumb').src = act.thumbnail;
  $('#mini-title').textContent = act.title;
  $('#mini-comedian').textContent = act.comedian;

  // Render Up Next queue (same comedian first, then same language/country)
  const queue = [
    ...state.acts.filter((a) => a.id !== act.id && a.comedian === act.comedian),
    ...state.acts.filter((a) => a.id !== act.id && a.comedian !== act.comedian && a.language === act.language),
  ].slice(0, 10);

  $('#up-next-list').innerHTML = queue
    .map(
      (q) => `
      <button type="button" class="up-next-item" data-play-id="${escapeHtml(q.id)}" data-play-mode="${escapeHtml(mode)}">
        <img src="${escapeHtml(q.thumbnail)}" alt="" width="112" height="63" class="up-next-thumb" loading="lazy">
        <span class="up-next-info">
          <span class="up-next-title">${escapeHtml(q.title)}</span>
          <span class="up-next-sub">${escapeHtml(q.comedian)} · ${escapeHtml(q.lengthLabel)}</span>
        </span>
      </button>`
    )
    .join('');

  if (!isSame) {
    recordHistory(act.id);
    const savedProg = state.progress[act.id];
    const startSec = savedProg && savedProg.seconds > 10 ? savedProg.seconds : 0;
    if (startSec > 10) {
      showToast(`Resuming from ${formatClock(startSec)}`);
    }
    mountOrLoadYouTube(act.id, startSec);
  }
}

function minimizePlayer() {
  state.playerOpen = false;
  $('#player-overlay').hidden = true;
  if (state.currentAct) {
    $('#mini-player').hidden = false;
  }
  renderContinueShelf();
}

function stopAndClosePlayer() {
  if (state.ytPlayer && state.ytReady) {
    try { state.ytPlayer.stopVideo(); } catch {}
  }
  state.isPlaying = false;
  state.playerOpen = false;
  state.currentAct = null;
  $('#player-overlay').hidden = true;
  $('#mini-player').hidden = true;
  releaseWakeLock();
  $('#night-dim-shield').hidden = true;
  syncPlayPauseUI();
  renderContinueShelf();
}

function togglePlayPause() {
  if (!state.ytPlayer || !state.ytReady) return;
  try {
    if (state.isPlaying) state.ytPlayer.pauseVideo();
    else state.ytPlayer.playVideo();
  } catch {}
}

function seekBy(deltaSec) {
  if (!state.ytPlayer || !state.ytReady) return;
  try {
    const cur = state.ytPlayer.getCurrentTime() || 0;
    const dur = state.ytPlayer.getDuration() || (state.currentAct?.lengthSeconds || 0);
    const next = Math.max(0, Math.min(dur, cur + deltaSec));
    state.ytPlayer.seekTo(next, true);
    $('#listen-time-cur').textContent = formatClock(next);
  } catch {}
}

// ===== Sleep Timer =====
function setSleepTimer(val) {
  clearInterval(state.sleepInterval);
  if (val === 'end') {
    state.sleepMode = 'end';
    state.sleepEndTime = 0;
    updateSleepTimerUI();
    showToast('Sleep timer set for end of this act');
    return;
  }
  const mins = Number(val);
  if (!mins || mins <= 0) {
    clearSleepTimer();
    return;
  }
  state.sleepMode = 'countdown';
  state.sleepEndTime = Date.now() + mins * 60_000;
  updateSleepTimerUI();
  showToast(`Sleep timer set for ${mins} minutes`);

  state.sleepInterval = setInterval(() => {
    const remMs = state.sleepEndTime - Date.now();
    if (remMs <= 0) {
      clearSleepTimer();
      if (state.ytPlayer && state.ytReady) {
        try { state.ytPlayer.pauseVideo(); } catch {}
      }
      releaseWakeLock();
      $('#night-dim-shield').hidden = true;
      showToast('Sleep timer ended — playback paused');
      return;
    }
    updateSleepTimerUI();
  }, 1000);
}

function clearSleepTimer() {
  clearInterval(state.sleepInterval);
  state.sleepInterval = null;
  state.sleepMode = null;
  state.sleepEndTime = 0;
  updateSleepTimerUI();
}

function updateSleepTimerUI() {
  const headerBtn = $('#sleep-timer-trigger');
  const playerBtn = $('#player-sleep-btn');
  const headerLbl = $('#header-timer-label');
  const playerLbl = $('#player-timer-label');
  const statusEl = $('#sleep-status-text');
  const cancelBtn = $('#sleep-cancel-timer-btn');
  const dimTimer = $('#dim-timer');

  if (!state.sleepMode) {
    headerBtn.classList.remove('is-timer-active');
    playerBtn.classList.remove('is-timer-active');
    headerLbl.textContent = 'Timer';
    playerLbl.textContent = 'Sleep';
    statusEl.textContent = 'Automatically pause playback and release screen wake lock when time is up.';
    cancelBtn.hidden = true;
    dimTimer.textContent = '';
    $$('.sleep-opt-btn').forEach((b) => b.classList.remove('is-active'));
    return;
  }

  headerBtn.classList.add('is-timer-active');
  playerBtn.classList.add('is-timer-active');
  cancelBtn.hidden = false;

  if (state.sleepMode === 'end') {
    headerLbl.textContent = 'End of act';
    playerLbl.textContent = 'End of act';
    statusEl.textContent = 'Playback will stop automatically when the current special finishes.';
    dimTimer.textContent = 'Sleep timer: end of this act';
  } else {
    const remSec = Math.max(0, Math.ceil((state.sleepEndTime - Date.now()) / 1000));
    const txt = formatClock(remSec);
    headerLbl.textContent = txt;
    playerLbl.textContent = txt;
    statusEl.textContent = `Pausing playback in ${txt}.`;
    dimTimer.textContent = `Sleep timer: ${txt} remaining`;
  }
}

// ===== Screen Wake Lock (Web Wake Lock API + Android WebView Native Bridge) =====
async function requestWakeLock() {
  if (window.FullSetAndroid && typeof window.FullSetAndroid.setKeepScreenOn === 'function') {
    try {
      window.FullSetAndroid.setKeepScreenOn(true);
      state.wakeLockEnabled = true;
      $('#wakelock-toggle').setAttribute('aria-pressed', 'true');
      $('#wakelock-label').textContent = 'Screen Awake: ON';
      showToast('Screen will stay awake while listening');
      return;
    } catch {}
  }
  if (!('wakeLock' in navigator)) {
    showToast('Screen Wake Lock is not supported in this browser.');
    return;
  }
  try {
    state.wakeLock = await navigator.wakeLock.request('screen');
    state.wakeLockEnabled = true;
    $('#wakelock-toggle').setAttribute('aria-pressed', 'true');
    $('#wakelock-label').textContent = 'Screen Awake: ON';
    state.wakeLock.addEventListener('release', () => {
      state.wakeLock = null;
      state.wakeLockEnabled = false;
      $('#wakelock-toggle').setAttribute('aria-pressed', 'false');
      $('#wakelock-label').textContent = 'Keep Screen Awake';
    });
    showToast('Screen will stay awake while listening');
  } catch {
    showToast('Could not lock screen awake right now.');
  }
}

async function releaseWakeLock() {
  if (window.FullSetAndroid && typeof window.FullSetAndroid.setKeepScreenOn === 'function') {
    try { window.FullSetAndroid.setKeepScreenOn(false); } catch {}
  }
  if (state.wakeLock) {
    try { await state.wakeLock.release(); } catch {}
    state.wakeLock = null;
  }
  state.wakeLockEnabled = false;
  $('#wakelock-toggle').setAttribute('aria-pressed', 'false');
  $('#wakelock-label').textContent = 'Keep Screen Awake';
}

// Native Android Back Button handler (returns true if handled in-app)
window.handleFullSetBack = () => {
  const openDialog = document.querySelector('dialog[open]');
  if (openDialog) {
    openDialog.close();
    return true;
  }
  if (!$('#night-dim-shield').hidden) {
    $('#night-dim-shield').hidden = true;
    return true;
  }
  if (state.playerOpen) {
    minimizePlayer();
    return true;
  }
  if (state.activeView === 'comedian-detail') {
    switchView(state.prevView === 'comedian-detail' ? 'comedians' : state.prevView);
    return true;
  }
  if (state.activeView !== 'home') {
    switchView('home');
    return true;
  }
  return false;
};

// ===== Dialog Light-Dismiss Fallback (Modern Web Guidance) =====
function installDialogLightDismissFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  $$('dialog[closedby="any"]').forEach((dialog) => {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dialog); });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  });
}

// ===== Event Wiring =====
function wireEvents() {
  // Primary nav + brand
  $('#brand-home-btn').addEventListener('click', () => switchView('home'));
  $$('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.nav));
  });

  // Hero actions
  $('#hero-shuffle-btn').addEventListener('click', () => {
    heroOffset += 1;
    renderHero(pickDailyHero(heroOffset));
  });
  $('#hero-watch-btn').addEventListener('click', () => state.heroAct && openPlayer(state.heroAct.id, 'watch'));
  $('#hero-listen-btn').addEventListener('click', () => state.heroAct && openPlayer(state.heroAct.id, 'listen'));
  $('#hero-list-btn').addEventListener('click', () => state.heroAct && toggleMyList(state.heroAct.id));
  $('#hero-comedian-btn').addEventListener('click', (e) => {
    const slug = e.currentTarget.dataset.comedianSlug;
    if (slug) openComedianPage(slug);
  });

  // Time picker
  $$('.time-tile').forEach((tile) => {
    tile.addEventListener('click', () => selectTimeBucket(tile.dataset.timeBucket));
  });
  $('#time-see-all-btn').addEventListener('click', () => {
    state.filters.length = state.selectedTimeBucket || 'all';
    state.filters.visibleLimit = 36;
    switchView('search');
  });

  // Home section jump links
  $('#all-comedians-btn').addEventListener('click', () => switchView('comedians'));
  $('#country-see-all-btn').addEventListener('click', () => {
    resetExploreFilters();
    state.filters.country = state.homeCountry;
    switchView('search');
  });
  $$('[data-explore-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      resetExploreFilters();
      state.filters.sort = btn.dataset.explorePreset === 'new' ? 'newest' : 'trending';
      switchView('search');
    });
  });
  $$('[data-explore-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      resetExploreFilters();
      state.filters.language = btn.dataset.exploreLang;
      switchView('search');
    });
  });
  $$('[data-explore-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      resetExploreFilters();
      state.filters.category = btn.dataset.exploreCat;
      switchView('search');
    });
  });
  $$('[data-jump-library]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.libTab = btn.dataset.jumpLibrary;
      switchView('library');
    });
  });

  // Home country chip switcher
  $('#home-country-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip && chip.dataset.country) renderHomeCountryRow(chip.dataset.country);
  });

  // Global delegated clicks for cards (play, bookmark, comedian link, remove continue)
  document.addEventListener('click', (e) => {
    const playEl = e.target.closest('[data-play-id]');
    if (playEl) {
      openPlayer(playEl.dataset.playId, playEl.dataset.playMode || 'watch');
      return;
    }
    const bmEl = e.target.closest('[data-bookmark-id]');
    if (bmEl) {
      toggleMyList(bmEl.dataset.bookmarkId);
      return;
    }
    const comEl = e.target.closest('[data-comedian-slug]');
    if (comEl && comEl.id !== 'hero-comedian-btn') {
      openComedianPage(comEl.dataset.comedianSlug);
      return;
    }
    const remEl = e.target.closest('[data-remove-continue]');
    if (remEl) {
      delete state.progress[remEl.dataset.removeContinue];
      saveProgress();
      renderContinueShelf();
      if (state.activeView === 'library') renderLibrary();
      showToast('Removed from Resume');
    }
  });

  // Explore Search & Filters
  let searchDebounce = null;
  $('#search-input').addEventListener('input', (e) => {
    state.filters.q = e.target.value;
    state.filters.visibleLimit = 36;
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(renderSearch, 110);
  });
  $('#search-clear-btn').addEventListener('click', () => {
    state.filters.q = '';
    renderSearch();
    $('#search-input').focus();
  });

  const bindChipFilter = (containerId, key) => {
    $(containerId).addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      state.filters[key] = chip.dataset.val;
      state.filters.visibleLimit = 36;
      renderSearch();
    });
  };
  bindChipFilter('#filter-length', 'length');
  bindChipFilter('#filter-country', 'country');
  bindChipFilter('#filter-language', 'language');
  bindChipFilter('#filter-category', 'category');

  $('#sort-select').addEventListener('change', (e) => {
    state.filters.sort = e.target.value;
    renderSearch();
  });
  $('#reset-filters-btn').addEventListener('click', resetExploreFilters);
  $('#empty-reset-btn').addEventListener('click', resetExploreFilters);
  $('#search-load-more-btn').addEventListener('click', () => {
    state.filters.visibleLimit += 36;
    renderSearch();
  });

  // Comedians directory filters
  $('#comedian-search-input').addEventListener('input', (e) => {
    state.comedianQuery = e.target.value;
    renderComediansDirectory();
  });
  $('#comedian-country-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    state.comedianCountry = chip.dataset.comCountry;
    renderComediansDirectory();
  });
  $('#comedian-back-btn').addEventListener('click', () => {
    switchView(state.prevView === 'comedian-detail' ? 'comedians' : state.prevView);
  });

  // Library tabs & Clear History dialog
  $$('.seg-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.libTab = tab.dataset.libTab;
      renderLibrary();
    });
  });
  $('#library-browse-btn').addEventListener('click', () => switchView('search'));

  const clearHistDialog = $('#clear-history-dialog');
  $('#clear-history-btn').addEventListener('click', () => clearHistDialog.showModal());
  clearHistDialog.addEventListener('close', () => {
    if (clearHistDialog.returnValue === 'confirm') {
      state.history = [];
      saveHistory();
      renderLibrary();
      showToast('Watch history cleared');
    }
    clearHistDialog.returnValue = '';
  });

  // Player controls
  $('#player-minimize-btn').addEventListener('click', minimizePlayer);
  $('#mini-expand-btn').addEventListener('click', () => {
    if (state.currentAct) openPlayer(state.currentAct.id, state.playerMode);
  });
  $('#mini-playpause-btn').addEventListener('click', togglePlayPause);
  $('#mini-close-btn').addEventListener('click', stopAndClosePlayer);

  $('#mode-watch-btn').addEventListener('click', () => setPlayerMode('watch'));
  $('#mode-listen-btn').addEventListener('click', () => setPlayerMode('listen'));

  $('#btn-listen-playpause').addEventListener('click', togglePlayPause);
  $('#btn-back-15').addEventListener('click', () => seekBy(-15));
  $('#btn-fwd-30').addEventListener('click', () => seekBy(30));
  $('#listen-scrubber').addEventListener('change', (e) => {
    if (state.ytPlayer && state.ytReady) {
      try { state.ytPlayer.seekTo(Number(e.target.value), true); } catch {}
    }
  });

  $('#player-mylist-btn').addEventListener('click', () => {
    if (state.currentAct) toggleMyList(state.currentAct.id);
  });
  $('#player-speed-btn').addEventListener('click', () => {
    state.speedIdx = (state.speedIdx + 1) % SPEEDS.length;
    const rate = SPEEDS[state.speedIdx];
    $('#player-speed-label').textContent = `${rate.toFixed(2).replace(/\.00$/, '.0').replace(/0$/, '')}× Speed`;
    if (state.ytPlayer && state.ytReady) {
      try { state.ytPlayer.setPlaybackRate(rate); } catch {}
    }
    showToast(`Playback speed: ${rate}×`);
  });
  $('#player-share-btn').addEventListener('click', async () => {
    if (!state.currentAct) return;
    const ytUrl = `https://www.youtube.com/watch?v=${state.currentAct.id}`;
    const text = `${state.currentAct.comedian} — ${state.currentAct.title} (${state.currentAct.lengthLabel}) on FullSet`;
    if (navigator.share) {
      try { await navigator.share({ title: text, text, url: ytUrl }); return; } catch {}
    }
    try {
      await navigator.clipboard.writeText(`${text} ${ytUrl}`);
      showToast('Official link copied to clipboard');
    } catch {
      showToast(ytUrl);
    }
  });

  // Wake Lock & OLED Night Dimmer
  $('#wakelock-toggle').addEventListener('click', () => {
    if (state.wakeLockEnabled) releaseWakeLock();
    else requestWakeLock();
  });
  $('#dim-night-toggle').addEventListener('click', () => {
    $('#night-dim-shield').hidden = false;
    if (!state.wakeLockEnabled) requestWakeLock();
  });
  $('#dim-wake-btn').addEventListener('click', () => {
    $('#night-dim-shield').hidden = true;
  });

  // Sleep Timer Dialog
  const sleepDialog = $('#sleep-dialog');
  $('#sleep-timer-trigger').addEventListener('click', () => sleepDialog.showModal());
  $('#player-sleep-btn').addEventListener('click', () => sleepDialog.showModal());
  $('#sleep-close-btn').addEventListener('click', () => sleepDialog.close());
  $('#sleep-options').addEventListener('click', (e) => {
    const btn = e.target.closest('.sleep-opt-btn');
    if (!btn) return;
    $$('.sleep-opt-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
    setSleepTimer(btn.dataset.minutes);
    sleepDialog.close();
  });
  $('#sleep-cancel-timer-btn').addEventListener('click', () => {
    clearSleepTimer();
    showToast('Sleep timer turned off');
    sleepDialog.close();
  });

  // About Dialog
  const aboutDialog = $('#about-dialog');
  $('#about-trigger').addEventListener('click', () => aboutDialog.showModal());
  $('#about-close-btn').addEventListener('click', () => aboutDialog.close());

  // Keyboard Escape minimizes player when no dialog is open
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.playerOpen && !document.querySelector('dialog[open]')) {
      minimizePlayer();
    }
  });

  // Offline / Online Banner
  const syncOnline = () => { $('#offline-banner').hidden = navigator.onLine; };
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
  syncOnline();

  // Re-acquire Wake Lock if tab returns visible while enabled
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.wakeLockEnabled && !state.wakeLock) {
      requestWakeLock();
    }
  });

  // Hash routing support (helps Android Back button in WebView)
  window.addEventListener('hashchange', handleHashRoute);
}

function handleHashRoute() {
  const h = window.location.hash || '#home';
  if (h.startsWith('#comedian/')) {
    const slug = h.slice('#comedian/'.length);
    if (state.comediansBySlug.has(slug)) {
      openComedianPage(slug);
      return;
    }
  }
  const clean = h.replace('#', '');
  if (['home', 'search', 'comedians', 'library'].includes(clean)) {
    if (state.activeView !== clean) switchView(clean);
  }
}

// ===== Bootstrap =====
async function init() {
  loadStorage();
  installDialogLightDismissFallback();
  wireEvents();

  // Register Service Worker for offline shell
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  try {
    const resp = await fetch('./data/catalog.json');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    state.acts = Array.isArray(data.acts) ? data.acts : [];
  } catch (err) {
    $('#hero-skeleton').hidden = true;
    showToast('Failed to load catalog. Check connection.');
    console.error(err);
    return;
  }

  // Index acts & build Comedians directory
  const comMap = new Map();
  state.acts.forEach((act) => {
    state.actsById.set(act.id, act);
    const slug = slugify(act.comedian);
    if (!comMap.has(slug)) {
      comMap.set(slug, {
        name: act.comedian,
        slug,
        country: act.country,
        thumbnail: act.thumbnail,
        totalViews: 0,
        acts: [],
      });
    }
    const c = comMap.get(slug);
    c.acts.push(act);
    c.totalViews += act.views || 0;
  });

  state.comedians = [...comMap.values()].sort((a, b) => b.acts.length - a.acts.length || b.totalViews - a.totalViews);
  state.comedians.forEach((c) => state.comediansBySlug.set(c.slug, c));

  buildExploreFilters();
  renderHome();
  handleHashRoute();

  // Preload YouTube IFrame API asynchronously after first paint
  setTimeout(loadYouTubeApi, 400);
}

init();
