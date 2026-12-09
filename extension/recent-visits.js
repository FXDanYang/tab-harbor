'use strict';

/**
 * Recent-visits tiles for the right rail.
 *
 * Eight recently visited pages from local history, shown as two rows of tiles.
 * History is read locally (the permission already exists); nothing leaves the
 * device. Loaded before dashboard-runtime.js; the dashboard renders the
 * skeleton immediately and fills the tiles once history returns.
 */

/* ----------------------------------------------------------------
   RECENT VISITS — the browser's recent pages, two compact rows

   Takes the place of the empty quick-links row: eight recently visited pages
   from local history, shown as two rows of tiles. History is read locally
   (the permission already exists); nothing leaves the device.
   ---------------------------------------------------------------- */

const RECENT_VISITS_LIMIT = 8;
const RECENT_VISITS_SCAN_LIMIT = 60;
const RECENT_VISITS_CACHE_MS = 60 * 1000;
let recentVisitsCache = [];
let recentVisitsCacheAt = 0;
let lastRecentVisitsRenderKey = '';
let recentVisitsTimer = 0;

function recentVisitsEscape(value) {
  return runtimeEscapeHtml ? runtimeEscapeHtml(String(value ?? '')) : String(value ?? '');
}

function getRecentVisitHost(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') {
      return runtimeT ? runtimeT('localFileLabel') : 'Local file';
    }
    return parsed.hostname.replace(/^www\./, '');
  } catch { return ''; }
}

function getRecentVisitDisplayTitle(rawTitle = '', url = '', host = '') {
  const isFile = /^file:/i.test(String(url || ''));
  if (isFile && (!rawTitle || rawTitle === url || rawTitle.startsWith('file://'))) {
    try {
      const pathname = decodeURIComponent(new URL(url).pathname || '');
      const segments = pathname.split('/').filter(Boolean);
      if (segments.length) return segments[segments.length - 1];
    } catch { /* fall through */ }
  }
  const stripped = typeof stripTitleNoise === 'function' ? stripTitleNoise(rawTitle) : rawTitle;
  const smart = typeof smartTitle === 'function' ? smartTitle(stripped, url) : stripped;
  const cleaned = typeof cleanTitle === 'function' ? cleanTitle(smart, host) : smart;
  return cleaned || host || url;
}

function renderRecentVisitCard(item) {
  const host = getRecentVisitHost(item.url);
  const iconSources = typeof runtimeGetIconSources === 'function'
    ? (runtimeGetIconSources({ url: item.url }, 16).sources || [])
    : [];
  const icon = iconSources[0] || '';
  const fallbackSrc = iconSources[1] || '';
  const title = getRecentVisitDisplayTitle(item.title || '', item.url || '', host);
  const fallbackLabel = typeof runtimeGetFallbackLabel === 'function'
    ? runtimeGetFallbackLabel(title, host)
    : (host || '?').slice(0, 1).toUpperCase();
  const safeUrl = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(item.url || '') : recentVisitsEscape(item.url);
  const safeFallback = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(fallbackSrc) : recentVisitsEscape(fallbackSrc);
  return `<button class="recent-visit-card" type="button" role="listitem"
      data-action="open-recent-visit" data-recent-url="${safeUrl}"
      title="${safeUrl}">
      ${icon ? `<img class="recent-visit-favicon" src="${recentVisitsEscape(icon)}" alt="" data-fallback-src="${safeFallback}">` : ''}
      <span class="recent-visit-favicon-fallback" aria-hidden="true"${icon ? ' style="display:none"' : ''}>${recentVisitsEscape(fallbackLabel)}</span>
      <span class="recent-visit-text">
        <span class="recent-visit-label">${recentVisitsEscape(title)}</span>
        <span class="recent-visit-host">${recentVisitsEscape(host)}</span>
      </span>
    </button>`;
}

async function loadRecentVisits(force = false) {
  if (!force && recentVisitsCache.length
    && Date.now() - recentVisitsCacheAt < RECENT_VISITS_CACHE_MS) {
    return recentVisitsCache;
  }
  if (typeof chrome.history?.search !== 'function') return [];
  try {
    const items = await chrome.history.search({
      text: '',
      maxResults: RECENT_VISITS_SCAN_LIMIT,
      startTime: Date.now() - 14 * 24 * 60 * 60 * 1000,
    });
    const seen = new Set();
    const picked = [];
    for (const item of Array.isArray(items) ? items : []) {
      const url = String(item?.url || '');
      if (!url || seen.has(url)) continue;
      if (runtimeIsRestorableTabUrl && !runtimeIsRestorableTabUrl(url)) continue;
      if (isTabHarborNewTabUrl && isTabHarborNewTabUrl(url)) continue;
      seen.add(url);
      picked.push({
        url,
        title: item.title || '',
        lastVisitTime: Number(item.lastVisitTime) || 0,
      });
      if (picked.length >= RECENT_VISITS_LIMIT) break;
    }
    picked.sort((a, b) => b.lastVisitTime - a.lastVisitTime);
    recentVisitsCache = picked;
    recentVisitsCacheAt = Date.now();
    return picked;
  } catch {
    return [];
  }
}

function renderRecentVisitsSkeleton(count = RECENT_VISITS_LIMIT) {
  const section = document.getElementById('recentVisitsSection');
  const grid = document.getElementById('recentVisitsGrid');
  if (!section || !grid || grid.children.length) return;
  section.hidden = false;
  grid.innerHTML = Array.from({ length: count }, () =>
    '<div class="recent-visit-skeleton" aria-hidden="true"></div>'
  ).join('');
}

async function renderRecentVisits(force = false) {
  const section = document.getElementById('recentVisitsSection');
  const grid = document.getElementById('recentVisitsGrid');
  const title = document.getElementById('recentVisitsTitle');
  if (!section || !grid) return;
  if (typeof themePreferences !== 'undefined' && themePreferences.recentVisitsEnabled === false) {
    section.hidden = true;
    grid.innerHTML = '';
    lastRecentVisitsRenderKey = '';
    syncBookmarksListHeight();
    return;
  }

  const items = await loadRecentVisits(force);
  if (title) title.textContent = runtimeT ? runtimeT('recentVisitsTitle') : 'Recent';
  if (!items.length) {
    section.hidden = true;
    grid.innerHTML = '';
    return;
  }
  const hadSkeleton = Boolean(grid.querySelector('.recent-visit-skeleton'));
  const wasHidden = section.hidden;
  section.hidden = false;
  const renderKey = JSON.stringify(items.map(item => [item.url, item.title]));
  if (renderKey !== lastRecentVisitsRenderKey || !grid.innerHTML) {
    lastRecentVisitsRenderKey = renderKey;
    grid.innerHTML = items.map(renderRecentVisitCard).join('');
  }
  if (wasHidden && !hadSkeleton) {
    section.classList.add('is-entering');
    section.addEventListener('animationend', () => section.classList.remove('is-entering'), { once: true });
  }
  syncBookmarksListHeight();
  requestAnimationFrame(syncBookmarksListHeight);
}

function scheduleRecentVisitsRefresh() {
  clearTimeout(recentVisitsTimer);
  recentVisitsTimer = setTimeout(() => { void renderRecentVisits(true); }, 1200);
}

if (chrome.history?.onVisited?.addListener) {
  chrome.history.onVisited.addListener(scheduleRecentVisitsRefresh);
}

globalThis.TabHarborRecentVisits = {
  loadRecentVisits,
  renderRecentVisits,
  renderRecentVisitsSkeleton,
  scheduleRecentVisitsRefresh,
};
