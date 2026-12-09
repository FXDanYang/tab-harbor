'use strict';

/**
 * Tab hover preview subsystem.
 *
 * Hovering a page row fills the right rail with what the browser exposes about
 * that tab (title, URL, window, strip position, status, pin/sleep/mute/audio
 * state, last access, native Chrome group) plus what the dashboard knows
 * (card group, duplicate count). No thumbnails: Chrome has no API for
 * background-tab images and this card adds no permissions.
 *
 * Classic script loaded before dashboard-runtime.js; the hover listeners are
 * registered here, so the preview works as soon as the dashboard renders.
 */

/* ----------------------------------------------------------------
   TAB HOVER PREVIEW — right-rail information card

   Hovering a page row fills the otherwise empty right rail with what the
   browser exposes about that tab (title, URL, window, strip position, status,
   pin/sleep/mute/audio state, last access, native Chrome group) plus what this
   dashboard knows (card group, duplicate count). There is no thumbnail API
   for background tabs, and this card deliberately adds no permissions.
   ---------------------------------------------------------------- */

const TAB_PREVIEW_DELAY_MS = 120;
const TAB_PREVIEW_WINDOW_CACHE_MS = 2000;
let tabPreviewTimer = 0;
let tabPreviewTabId = null;
let tabPreviewChipEl = null;
let tabPreviewWindowCache = { at: 0, ordinals: new Map() };
const tabPreviewChromeGroupCache = new Map();

function getTabPreviewCard() {
  return document.getElementById('tabPreviewCard');
}

function hideTabPreview() {
  clearTimeout(tabPreviewTimer);
  tabPreviewTimer = 0;
  tabPreviewTabId = null;
  tabPreviewChipEl = null;
  const card = getTabPreviewCard();
  if (!card) return;
  card.classList.remove('is-visible');
  card.setAttribute('aria-hidden', 'true');
}

async function getTabPreviewWindowOrdinals() {
  const now = Date.now();
  if (!tabPreviewWindowCache.ordinals.size || now - tabPreviewWindowCache.at > TAB_PREVIEW_WINDOW_CACHE_MS) {
    const ordinals = new Map();
    try {
      const windows = await chrome.windows.getAll();
      windows.forEach((win, index) => ordinals.set(Number(win.id), index + 1));
    } catch { /* window numbering is optional detail */ }
    tabPreviewWindowCache = { at: now, ordinals };
  }
  return tabPreviewWindowCache.ordinals;
}

async function getTabPreviewChromeGroup(groupId) {
  if (!Number.isInteger(groupId) || groupId < 0 || typeof chrome.tabGroups?.get !== 'function') return null;
  if (tabPreviewChromeGroupCache.has(groupId)) return tabPreviewChromeGroupCache.get(groupId);
  try {
    const group = await chrome.tabGroups.get(groupId);
    tabPreviewChromeGroupCache.set(groupId, group);
    return group;
  } catch {
    return null;
  }
}

function formatTabPreviewTime(timestamp) {
  if (!timestamp) return '';
  const minutes = Math.floor((Date.now() - timestamp) / 60000);
  if (minutes < 1) return runtimeT ? runtimeT('timeJustNow') : 'just now';
  if (minutes < 60) return runtimeT ? runtimeT('timeMinAgo', { count: minutes }) : `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    if (hours === 1) return runtimeT ? runtimeT('timeHourAgo') : '1 hr ago';
    return runtimeT ? runtimeT('timeHoursAgo', { count: hours }) : `${hours} hrs ago`;
  }
  const days = Math.floor(hours / 24);
  if (days === 1) return runtimeT ? runtimeT('timeYesterday') : 'yesterday';
  return runtimeT ? runtimeT('timeDaysAgo', { count: days }) : `${days} days ago`;
}

const TAB_PREVIEW_INFO_TTL_MS = 15000;
const tabPreviewInfoCache = new Map();

async function getTabPreviewInfo(url) {
  const now = Date.now();
  const cached = tabPreviewInfoCache.get(url);
  if (cached && now - cached.at < TAB_PREVIEW_INFO_TTL_MS) return cached;

  const [bookmark, history, readingList, sessionCount] = await Promise.all([
    getTabPreviewBookmarkInfo(url),
    getTabPreviewHistoryInfo(url),
    getTabPreviewReadingListInfo(url),
    getTabPreviewSavedSessionCount(url),
  ]);
  const info = { at: now, bookmark, history, readingList, sessionCount };
  if (tabPreviewInfoCache.size > 60) tabPreviewInfoCache.clear();
  tabPreviewInfoCache.set(url, info);
  return info;
}

async function getTabPreviewBookmarkInfo(url) {
  if (!url || typeof chrome.bookmarks?.search !== 'function') return null;
  try {
    const matches = await chrome.bookmarks.search({ url });
    const node = (matches || []).find(item => item && item.url === url) || matches?.[0];
    if (!node) return null;
    const parts = [];
    let parentId = node.parentId;
    for (let depth = 0; depth < 4 && parentId; depth += 1) {
      const [parent] = await chrome.bookmarks.get(parentId);
      if (!parent) break;
      if (parent.title) parts.unshift(parent.title);
      parentId = parent.parentId;
    }
    return { title: node.title || '', path: parts.join(' / ') };
  } catch {
    return null;
  }
}

async function getTabPreviewHistoryInfo(url) {
  if (!url || typeof chrome.history?.getVisits !== 'function') return null;
  try {
    const visits = await chrome.history.getVisits({ url });
    if (!visits?.length) return null;
    let last = 0;
    for (const visit of visits) {
      if (Number(visit.visitTime) > last) last = Number(visit.visitTime);
    }
    return { count: visits.length, last };
  } catch {
    return null;
  }
}

async function getTabPreviewReadingListInfo(url) {
  if (!url || typeof chrome.readingList?.query !== 'function') return null;
  try {
    const entries = await chrome.readingList.query({ url });
    return Array.isArray(entries) && entries.length ? entries[0] : null;
  } catch {
    return null;
  }
}

async function getTabPreviewSavedSessionCount(url) {
  if (!url || typeof runtimeGetSavedTabSessions !== 'function') return 0;
  try {
    const sessions = await runtimeGetSavedTabSessions();
    if (!Array.isArray(sessions)) return 0;
    return sessions.filter(session => (session.tabs || []).some(item => item && item.url === url)).length;
  } catch {
    return 0;
  }
}

async function getTabPreviewOpener(tab) {
  if (!tab?.openerTabId || typeof chrome.tabs?.get !== 'function') return null;
  try {
    const openerTab = await chrome.tabs.get(tab.openerTabId);
    if (!openerTab) return null;
    return { title: openerTab.title || '', url: openerTab.url || '' };
  } catch {
    return null;
  }
}

function getTabPreviewSameSiteCount(url) {
  let host = '';
  try { host = new URL(url || '').hostname || ''; } catch { host = ''; }
  if (!host) return 0;
  const tabs = getRealTabs() || [];
  if (getTabPreviewSameSiteCount.__tabsRef !== tabs) {
    const counts = new Map();
    for (const tab of tabs) {
      if (!tab?.url) continue;
      try {
        const tabHost = new URL(tab.url).hostname || '';
        if (tabHost) counts.set(tabHost, (counts.get(tabHost) || 0) + 1);
      } catch { /* ignore invalid tab URLs */ }
    }
    getTabPreviewSameSiteCount.__tabsRef = tabs;
    getTabPreviewSameSiteCount.__counts = counts;
  }
  return getTabPreviewSameSiteCount.__counts.get(host) || 0;
}

function tabPreviewT(key, params, fallback) {
  if (runtimeT) {
    const value = runtimeT(key, params);
    if (value && value !== key) return value;
  }
  return fallback;
}

function buildTabPreviewHtml(tab, {
  ordinal,
  chromeGroup,
  bookmark,
  history,
  readingList,
  sameSiteCount = 0,
  sessionCount = 0,
  opener,
} = {}) {
  const escape = (value) => runtimeEscapeHtml ? runtimeEscapeHtml(String(value ?? '')) : String(value ?? '');
  const escapeAttr = (value) => runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(String(value ?? '')) : String(value ?? '');

  let host = '';
  try { host = new URL(tab.url || '').hostname || ''; } catch { host = ''; }

  const duplicateCount = (getRealTabs() || []).filter(t => t && t.url === tab.url).length;
  const iconData = typeof runtimeGetIconSources === 'function'
    ? runtimeGetIconSources(tab, 32)
    : { sources: [], hostname: host };
  const favicon = iconData.sources?.[0] || '';
  const fallbackUrl = iconData.sources?.[1] || '';
  const fallbackLabel = typeof runtimeGetFallbackLabel === 'function'
    ? runtimeGetFallbackLabel(tab.title || host, iconData.hostname || host)
    : (host || '?').slice(0, 1).toUpperCase();

  const title = (tab.title || '').trim() || host || tabPreviewT('previewUntitled', null, 'Untitled page');

  const badges = [];
  if (tab.status === 'loading') badges.push(tabPreviewT('previewStatusLoading', null, 'Loading'));
  if (tab.pinned) badges.push(tabPreviewT('previewPinned', null, 'Pinned'));
  if (tab.discarded) badges.push(tabPreviewT('previewStatusDiscarded', null, 'Unloaded'));
  if (tab.isSuspended) badges.push(tabPreviewT('previewStatusSuspended', null, 'Suspended'));
  if (tab.muted) badges.push(tabPreviewT('previewMuted', null, 'Muted'));
  if (tab.audible) badges.push(tabPreviewT('previewAudible', null, 'Playing audio'));
  if (tab.incognito) badges.push(tabPreviewT('previewIncognito', null, 'Incognito'));
  if (bookmark) badges.push(tabPreviewT('previewBadgeBookmarked', null, 'Bookmarked'));
  if (readingList) badges.push(tabPreviewT('previewBadgeReadingList', null, 'Reading list'));

  const statusParts = [
    tab.active
      ? tabPreviewT('previewStatusActive', null, 'Active')
      : tabPreviewT('previewStatusBackground', null, 'Background'),
  ];
  if (tab.status === 'loading') statusParts.push(tabPreviewT('previewStatusLoading', null, 'Loading'));
  if (tab.discarded) statusParts.push(tabPreviewT('previewStatusDiscarded', null, 'Unloaded'));

  // Only information a person can act on: is it saved, how used is it, what is
  // around it. Raw ids, strip position and viewport size were noise.
  const rows = [];
  if (tab.url) rows.push({ label: tabPreviewT('previewUrlLabel', null, 'URL'), value: tab.url, kind: 'url' });
  if (bookmark) {
    rows.push({
      label: tabPreviewT('previewBookmarkLabel', null, 'Bookmark'),
      value: bookmark.path || bookmark.title || '',
    });
  }
  if (history && history.count > 0) {
    rows.push({
      label: tabPreviewT('previewHistoryLabel', null, 'Visited'),
      value: tabPreviewT('previewHistoryValue', {
        count: history.count,
        time: formatTabPreviewTime(history.last),
      }, `${history.count} times`),
    });
  }
  if (sameSiteCount > 1) {
    rows.push({
      label: tabPreviewT('previewSameSiteLabel', null, 'This site'),
      value: tabPreviewT('previewSameSiteValue', { count: sameSiteCount }, `${sameSiteCount} tabs open`),
    });
  }
  if (sessionCount > 0) {
    rows.push({
      label: tabPreviewT('previewSessionLabel', null, 'Saved sessions'),
      value: tabPreviewT('previewSessionValue', { count: sessionCount }, `${sessionCount} sessions`),
    });
  }
  if (readingList) {
    rows.push({
      label: tabPreviewT('previewReadingListLabel', null, 'Reading list'),
      value: tabPreviewT('previewReadingListValue', null, 'Saved'),
    });
  }
  if (opener) {
    rows.push({
      label: tabPreviewT('previewOpenerLabel', null, 'Opened from'),
      value: opener.title || opener.url || '',
    });
  }
  if (ordinal) {
    rows.push({ label: tabPreviewT('previewWindowLabel', null, 'Window'), value: tabPreviewT('previewWindowValue', { n: ordinal }, `Window ${ordinal}`) });
  } else if (tab.windowId != null) {
    rows.push({ label: tabPreviewT('previewWindowLabel', null, 'Window'), value: String(tab.windowId) });
  }
  if (chromeGroup) {
    rows.push({
      label: tabPreviewT('previewChromeGroupLabel', null, 'Chrome group'),
      value: [chromeGroup.title, chromeGroup.color].filter(Boolean).join(' · '),
    });
  }
  if (duplicateCount > 1) {
    rows.push({ label: tabPreviewT('previewDuplicatesLabel', null, 'Same URL'), value: tabPreviewT('previewSameUrlValue', { count: duplicateCount }, `${duplicateCount} tabs`) });
  }
  rows.push({ label: tabPreviewT('previewStatusLabel', null, 'Status'), value: statusParts.join(' · ') });
  const lastVisit = !history && formatTabPreviewTime(tab.lastAccessed);
  if (lastVisit) rows.push({ label: tabPreviewT('previewLastAccessLabel', null, 'Last visited'), value: lastVisit });

  return `
    <div class="tab-preview-head">
      ${favicon
        ? `<img class="tab-preview-icon" src="${escapeAttr(favicon)}" alt="" data-fallback-src="${escapeAttr(fallbackUrl)}">`
        : ''}
      <span class="tab-preview-icon-fallback" aria-hidden="true"${favicon ? ' style="display:none"' : ''}>${escape(fallbackLabel)}</span>
      <div class="tab-preview-heading">
        <div class="tab-preview-title">${escape(title)}</div>
        <div class="tab-preview-host">${escape(host || tabPreviewT('previewUntitled', null, 'Untitled page'))}</div>
      </div>
    </div>
    ${badges.length
      ? `<div class="tab-preview-badges">${badges
          .map((badge, index) => `<span class="tab-preview-badge${index === 0 ? ' tab-preview-badge--accent' : ''}">${escape(badge)}</span>`)
          .join('')}</div>`
      : ''}
    <div class="tab-preview-rows">
      ${rows
        .map(row => `<span class="tab-preview-row-label">${escape(row.label)}</span><span class="tab-preview-row-value${row.kind === 'url' ? ' tab-preview-row-value--url' : ''}">${escape(row.value)}</span>`)
        .join('')}
    </div>`;
}

function positionTabPreview(card, chip) {
  const chipRect = chip.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const header = document.querySelector('.dashboard-columns .page-header');
  let left = 0;
  let width = 0;

  if (header) {
    const rect = header.getBoundingClientRect();
    // Only use the rail when it actually sits to the right of the rows and is
    // wide enough to hold the card (single-column layouts fall back below).
    if (rect.width >= 260 && rect.left > chipRect.right) {
      width = Math.round(Math.min(Math.max(rect.width, 300), 380));
      left = Math.round(rect.left);
    }
  }
  if (!width) {
    const space = viewportWidth - chipRect.right - 24;
    if (space < 280) return false;
    width = Math.min(360, space);
    left = Math.round(chipRect.right + 12);
  }

  card.style.width = `${width}px`;
  card.style.left = `${Math.max(12, Math.min(left, viewportWidth - width - 12))}px`;
  const cardHeight = card.offsetHeight;
  const maxTop = Math.max(12, window.innerHeight - cardHeight - 12);
  card.style.top = `${Math.max(12, Math.min(Math.round(chipRect.top), maxTop))}px`;
  return true;
}

function showTabPreview(tabId, chip) {
  if (!chip || !chip.isConnected) return;
  const tab = openTabs.find(t => Number(t.id) === Number(tabId));
  const card = getTabPreviewCard();
  if (!tab || !card || !tab.url) return;

  tabPreviewTabId = tabId;
  tabPreviewChipEl = chip;

  const settle = (promise) => Promise.resolve(promise).then(
    (value) => ({ ok: true, value }),
    () => ({ ok: false, value: null })
  );

  Promise.all([
    settle(getTabPreviewWindowOrdinals()),
    settle(Number.isInteger(tab.groupId) && tab.groupId >= 0 ? getTabPreviewChromeGroup(tab.groupId) : null),
    settle(getTabPreviewInfo(tab.url)),
    settle(getTabPreviewOpener(tab)),
  ]).then(([ordinalsResult, chromeGroupResult, infoResult, openerResult]) => {
    if (tabPreviewTabId !== tabId) return;
    const ordinals = ordinalsResult.ok ? ordinalsResult.value : null;
    const info = infoResult.value || {};
    card.innerHTML = buildTabPreviewHtml(tab, {
      ordinal: ordinals instanceof Map ? ordinals.get(Number(tab.windowId)) : undefined,
      chromeGroup: chromeGroupResult.value,
      bookmark: info.bookmark,
      history: info.history,
      readingList: info.readingList,
      sessionCount: info.sessionCount || 0,
      opener: openerResult.value,
      sameSiteCount: getTabPreviewSameSiteCount(tab.url),
    });
    if (!positionTabPreview(card, chip)) {
      hideTabPreview();
      return;
    }
    card.classList.add('is-visible');
    card.setAttribute('aria-hidden', 'false');
  }).catch(() => hideTabPreview());
}

function scheduleTabPreview(chip) {
  const tabId = chip?.dataset?.tabId;
  if (!tabId) return;
  if (tabPreviewTabId === tabId) return;
  // Moving between children of the same row must not restart the delay.
  if (tabPreviewChipEl === chip && tabPreviewTimer) return;
  clearTimeout(tabPreviewTimer);
  tabPreviewChipEl = chip;
  tabPreviewTimer = setTimeout(() => {
    tabPreviewTimer = 0;
    showTabPreview(tabId, chip);
  }, TAB_PREVIEW_DELAY_MS);
}

document.addEventListener('pointerover', (event) => {
  if (document.hidden || pageChipDragState || event.pointerType === 'touch') return;
  const chip = event.target?.closest?.('.page-chip[data-tab-id]');
  if (!chip || chip.classList.contains('page-chip--placeholder')) {
    hideTabPreview();
    return;
  }
  scheduleTabPreview(chip);
}, true);

document.addEventListener('pointerout', (event) => {
  const chip = event.target?.closest?.('.page-chip[data-tab-id]');
  if (!chip || tabPreviewChipEl !== chip) return;
  const to = event.relatedTarget;
  if (to && to.closest && to.closest('.page-chip[data-tab-id]')) return;
  hideTabPreview();
}, true);

window.addEventListener('scroll', hideTabPreview, { passive: true, capture: true });
window.addEventListener('resize', hideTabPreview);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') hideTabPreview();
});
document.addEventListener('pointerdown', hideTabPreview, { capture: true, passive: true });

globalThis.TabHarborTabPreview = {
  hideTabPreview,
  scheduleTabPreview,
  showTabPreview,
};
