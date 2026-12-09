'use strict';

/**
 * Search-field suggestion logic — pure, testable helpers.
 *
 * This module only builds and filters suggestion rows. Rendering and Chrome
 * API access live in dashboard-runtime.js; everything here is a pure function
 * of its inputs so it can run under `node --test` without a browser.
 */

/* ----------------------------------------------------------------
   Normalization
   ---------------------------------------------------------------- */

function normalizeSuggestionText(value = '') {
  return String(value || '').trim().toLowerCase();
}

/**
 * Simple relevance score: 0 = no match, higher = better.
 * Matches title, URL, hostname and label with prefix/word bonuses.
 */
function scoreSuggestion(item, queryTokens, tokenBoundaryRegexes = null) {
  const title = item.title || item.label || item.url || '';
  const text = normalizeSuggestionText(title);
  if (!text || !queryTokens.length) return 0;

  let score = 0;
  const haystack = text;
  const urlText = normalizeSuggestionText(item.url || '');

  for (let i = 0; i < queryTokens.length; i += 1) {
    const token = queryTokens[i];
    if (!token) continue;
    const inTitle = haystack.includes(token);
    const inUrl = urlText.includes(token);
    if (!inTitle && !inUrl) return 0;
    if (haystack.startsWith(token)) score += 8;
    else if (inTitle) score += 4;
    if (inUrl) score += 2;
    const wordMatch = tokenBoundaryRegexes
      ? tokenBoundaryRegexes[i]
      : new RegExp(`(^|[\\s./:_-])${escapeRegExp(token)}`, 'i');
    if (wordMatch.test(haystack)) score += 3;
  }
  return score;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* ----------------------------------------------------------------
   Source builders
   ---------------------------------------------------------------- */

function buildOpenTabSuggestions(tabs = []) {
  const seen = new Set();
  const rows = [];
  for (const tab of tabs) {
    if (!tab || !tab.url) continue;
    if (seen.has(tab.url)) continue;
    seen.add(tab.url);
    rows.push({
      type: 'tab',
      url: tab.url,
      title: tab.title || tab.url,
      favIconUrl: tab.favIconUrl || '',
      tabId: tab.id != null ? tab.id : null,
      windowId: tab.windowId,
    });
  }
  return rows;
}

function buildQuickShortcutSuggestions(shortcuts = []) {
  const seen = new Set();
  const rows = [];
  for (const shortcut of shortcuts || []) {
    if (!shortcut || !shortcut.url) continue;
    if (seen.has(shortcut.url)) continue;
    seen.add(shortcut.url);
    rows.push({
      type: 'shortcut',
      url: shortcut.url,
      title: shortcut.label || shortcut.url,
      label: shortcut.label || '',
      favIconUrl: shortcut.icon || '',
    });
  }
  return rows;
}

function buildSessionTabSuggestions(sessions = []) {
  const seen = new Set();
  const rows = [];
  for (const session of sessions || []) {
    const sessionName = (session && session.name) || '';
    for (const tab of (session && session.tabs) || []) {
      if (!tab || !tab.url) continue;
      if (seen.has(tab.url)) continue;
      seen.add(tab.url);
      rows.push({
        type: 'session',
        url: tab.url,
        title: tab.title || tab.url,
        label: sessionName,
        favIconUrl: tab.favIconUrl || '',
      });
    }
  }
  return rows;
}

function buildHistorySuggestions(historyItems = []) {
  const seen = new Set();
  const rows = [];
  for (const item of historyItems || []) {
    if (!item || !item.url) continue;
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    rows.push({
      type: 'history',
      url: item.url,
      title: item.title || item.url,
      favIconUrl: '',
      visitCount: item.visitCount || 0,
      lastVisitTime: item.lastVisitTime || 0,
    });
  }
  return rows;
}

function buildBookmarkSuggestions(bookmarks = []) {
  const seen = new Set();
  const rows = [];
  for (const item of bookmarks || []) {
    if (!item || !item.url) continue;
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    rows.push({
      type: 'bookmark',
      url: item.url,
      title: item.title || item.url,
      label: item.label || '',
      favIconUrl: '',
    });
  }
  return rows;
}

function buildRecentlyClosedSuggestions(closedItems = []) {
  const seen = new Set();
  const rows = [];
  for (const item of closedItems || []) {
    if (!item || !item.url) continue;
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    rows.push({
      type: 'closed',
      url: item.url,
      title: item.title || item.url,
      favIconUrl: item.favIconUrl || '',
    });
  }
  return rows;
}

/* ----------------------------------------------------------------
   Cross-window radar
   ---------------------------------------------------------------- */

/**
 * Mark suggestions whose URL is already open in another window. Rows for tabs
 * in the current window are left alone — they are already "here".
 */
function annotateOpenElsewhere(rows = [], tabs = [], currentWindowId = null) {
  if (!Array.isArray(rows) || !rows.length) return rows;
  const byUrl = new Map();
  for (const tab of tabs || []) {
    if (!tab || !tab.url) continue;
    if (currentWindowId != null && Number(tab.windowId) === Number(currentWindowId)) continue;
    if (!byUrl.has(tab.url)) {
      byUrl.set(tab.url, {
        tabId: tab.id != null ? tab.id : null,
        windowId: tab.windowId != null ? tab.windowId : null,
      });
    }
  }
  if (!byUrl.size) return rows;
  return rows.map(row => {
    if (!row || row.type === 'tab' || !row.url) return row;
    const match = byUrl.get(row.url);
    return match ? { ...row, openElsewhere: match } : row;
  });
}

/* ----------------------------------------------------------------
   Query filtering
   ---------------------------------------------------------------- */

const SUGGESTION_SOURCE_ORDER = ['tab', 'shortcut', 'bookmark', 'session', 'closed', 'history'];

function filterSuggestions(rows = [], query = '') {
  const q = normalizeSuggestionText(query);
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  if (!tokens.length) return rows.slice(0, 12);

  const tokenRegexes = tokens.map(token => new RegExp(`(^|[\\s./:_-])${escapeRegExp(token)}`, 'i'));
  const scored = [];
  for (const item of rows) {
    const score = scoreSuggestion(item, tokens, tokenRegexes);
    if (score > 0) scored.push({ item, score });
  }
  scored.sort((a, b) => {
    // Same source → score desc; different sources keep stable source order.
    if (a.item.type !== b.item.type) {
      return SUGGESTION_SOURCE_ORDER.indexOf(a.item.type) - SUGGESTION_SOURCE_ORDER.indexOf(b.item.type);
    }
    return b.score - a.score;
  });
  const seenUrls = new Set();
  const deduped = [];
  for (const entry of scored) {
    const url = entry.item.url || '';
    if (url && seenUrls.has(url)) continue;
    if (url) seenUrls.add(url);
    deduped.push(entry.item);
    if (deduped.length >= 12) break;
  }
  return deduped;
}

/* ----------------------------------------------------------------
   Assembly
   ---------------------------------------------------------------- */

function assembleSuggestions({ tabs = [], shortcuts = [], bookmarks = [], sessions = [], closed = [], history = [] }, query = '') {
  const all = [
    ...buildOpenTabSuggestions(tabs),
    ...buildQuickShortcutSuggestions(shortcuts),
    ...buildBookmarkSuggestions(bookmarks),
    ...buildSessionTabSuggestions(sessions),
    ...buildRecentlyClosedSuggestions(closed),
    ...buildHistorySuggestions(history),
  ];
  return filterSuggestions(all, query);
}

/* ----------------------------------------------------------------
   Test exposure
   ---------------------------------------------------------------- */

globalThis.TabHarborSearchSuggestions = {
  annotateOpenElsewhere,
  assembleSuggestions,
  buildBookmarkSuggestions,
  buildHistorySuggestions,
  buildOpenTabSuggestions,
  buildQuickShortcutSuggestions,
  buildRecentlyClosedSuggestions,
  buildSessionTabSuggestions,
  filterSuggestions,
  scoreSuggestion,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    annotateOpenElsewhere,
    assembleSuggestions,
    buildBookmarkSuggestions,
    buildHistorySuggestions,
    buildOpenTabSuggestions,
    buildQuickShortcutSuggestions,
    buildRecentlyClosedSuggestions,
    buildSessionTabSuggestions,
    filterSuggestions,
    scoreSuggestion,
  };
}
