'use strict';

/**
 * Hitokoto (一言) line: cached locally, refreshed in the background, never
 * blocking the first dashboard paint.
 *
 * Classic script loaded before dashboard-runtime.js.
 */

const HITOKOTO_CACHE_KEY = 'hitokotoCache';
const HITOKOTO_CACHE_LIMIT = 5;

/* ----------------------------------------------------------------
   Hitokoto helper
   ---------------------------------------------------------------- */

async function fetchHitokoto(timeoutMs = 3000) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch('https://v1.hitokoto.cn/', { signal: controller.signal });
    clearTimeout(timeoutId);
    if (!response || !response.ok) return null;
    const data = await response.json();
    return data || null;
  } catch (err) {
    return null;
  }
}

function normalizeHitokotoEntry(data) {
  if (!data || typeof data !== 'object') return null;
  const hitokoto = String(data.hitokoto || '').trim();
  if (!hitokoto) return null;
  return {
    hitokoto,
    from_who: String(data.from_who || '').trim(),
    from: String(data.from || '').trim(),
  };
}

function getHitokotoCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HITOKOTO_CACHE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeHitokotoEntry).filter(Boolean).slice(0, HITOKOTO_CACHE_LIMIT);
  } catch (_err) {
    return [];
  }
}

function saveHitokotoCache(nextEntries) {
  try {
    const entries = Array.isArray(nextEntries) ? nextEntries : [];
    localStorage.setItem(HITOKOTO_CACHE_KEY, JSON.stringify(entries.slice(0, HITOKOTO_CACHE_LIMIT)));
  } catch (_err) {
    // Cache writes are best-effort; the dashboard should stay usable without them.
  }
}

function addHitokotoToCache(data) {
  const entry = normalizeHitokotoEntry(data);
  if (!entry) return null;
  const existing = getHitokotoCache().filter(item => item.hitokoto !== entry.hitokoto);
  saveHitokotoCache([entry, ...existing]);
  return entry;
}

function setHitokotoContent(textEl, fromEl, data) {
  const entry = normalizeHitokotoEntry(data);
  if (!entry || !textEl || !fromEl) return false;
  textEl.textContent = entry.hitokoto;
  const from = [entry.from_who, entry.from].filter(Boolean).join(' · ');
  fromEl.textContent = from ? ` — ${from}` : '';
  return true;
}

function renderCachedHitokoto(textEl, fromEl) {
  return setHitokotoContent(textEl, fromEl, getHitokotoCache()[0]);
}

function refreshHitokotoInBackground(textEl, fromEl) {
  fetchHitokoto().then(data => {
    if (typeof themePreferences !== 'undefined' && themePreferences.hitokotoEnabled === false) return;
    const entry = addHitokotoToCache(data);
    if (!entry) return;
    if (setHitokotoContent(textEl, fromEl, entry)) {
      const hitokotoEl = document.getElementById('hitokoto');
      if (hitokotoEl) hitokotoEl.style.display = '';
    }
  }).catch(() => { /* silently fail */ });
}

function warmHitokotoCacheInBackground() {
  fetchHitokoto().then(data => {
    if (typeof themePreferences !== 'undefined' && themePreferences.hitokotoEnabled === false) return;
    addHitokotoToCache(data);
  }).catch(() => { /* silently fail */ });
}

globalThis.TabHarborHitokoto = {
  fetchHitokoto,
  renderCachedHitokoto,
  warmHitokotoCacheInBackground,
};
