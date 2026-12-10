'use strict';

/**
 * Bookmark panel subsystem.
 *
 * The whole browser bookmark tree is cached once; only expanded branches are
 * rendered, so a big collection stays cheap. The local search box filters
 * every bookmark (title + URL) and shows each hit with its folder path.
 * Read-only: the "bookmarks" permission is never used to modify anything.
 *
 * Classic script: functions and state live at top level, are loaded before
 * dashboard-runtime.js, and remain reachable through the same global names.
 */

/* ----------------------------------------------------------------
   BOOKMARKS PANEL — a tree of the browser's bookmarks, in the right rail

   The whole tree is cached once; only expanded branches are rendered, so a
   big bookmark collection stays cheap. A local search box filters every
   bookmark (title + URL) and shows each hit with its folder path. Read-only:
   the "bookmarks" permission is never used to modify anything.
   ---------------------------------------------------------------- */

const BOOKMARKS_EXPANDED_KEY = 'tabHarborBookmarksExpanded';
let bookmarksNodeMap = new Map();
let bookmarksTreeRootIds = [];
let bookmarksExpanded = new Set();
let bookmarksExpandedLoaded = false;
let bookmarksSearchQuery = '';
let lastBookmarksRenderHtml = '';
let bookmarksChangeSubscribed = false;
let bookmarksRenderTimer = 0;
let bookmarksSearchTimer = 0;

function bookmarksEscape(value) {
  return runtimeEscapeHtml ? runtimeEscapeHtml(String(value ?? '')) : String(value ?? '');
}

function bookmarksT(key, fallback) {
  if (runtimeT) {
    const value = runtimeT(key);
    if (value && value !== key) return value;
  }
  return fallback;
}

function loadBookmarksExpandedState() {
  if (bookmarksExpandedLoaded) return;
  bookmarksExpandedLoaded = true;
  try {
    const raw = localStorage.getItem(BOOKMARKS_EXPANDED_KEY);
    const ids = raw ? JSON.parse(raw) : [];
    if (Array.isArray(ids)) bookmarksExpanded = new Set(ids.map(String));
  } catch { /* storage unavailable */ }
}

function saveBookmarksExpandedState() {
  try {
    localStorage.setItem(
      BOOKMARKS_EXPANDED_KEY,
      JSON.stringify([...bookmarksExpanded].slice(0, 200))
    );
  } catch { /* quota / disabled storage */ }
}

async function ensureBookmarksTreeData(force = false) {
  if (typeof chrome.bookmarks?.getTree !== 'function') return false;
  if (!force && bookmarksNodeMap.size) return true;

  const tree = await chrome.bookmarks.getTree();
  const map = new Map();
  const rootIds = [];

  const walk = (node, depth, parentTitles) => {
    if (!node || node.id == null) return;
    const entry = {
      id: String(node.id),
      title: node.title || '',
      url: node.url || '',
      parentId: node.parentId || '',
      depth,
      parentTitles,
      folder: !node.url,
      children: [],
    };
    map.set(entry.id, entry);
    for (const child of node.children || []) {
      if (!child || child.id == null) continue;
      entry.children.push(String(child.id));
      walk(child, depth + 1, [...parentTitles, entry.title].filter(Boolean));
    }
  };

  for (const root of tree?.[0]?.children || []) {
    if (!root || root.id == null) continue;
    rootIds.push(String(root.id));
    walk(root, 0, []);
  }

  bookmarksNodeMap = map;
  bookmarksTreeRootIds = rootIds;

  // First visit: open the bookmarks bar so the panel is not a wall of roots.
  if (!bookmarksExpanded.size) {
    const bar = rootIds.find(id => /书签栏|bookmarks bar|favorites bar/i.test(map.get(id)?.title || ''))
      || rootIds[0];
    if (bar) bookmarksExpanded.add(bar);
  }
  return true;
}

const BOOKMARK_FOLDER_GLYPH = `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.7" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 6.75A1.5 1.5 0 0 1 5.25 5.25h3.69c.4 0 .78.16 1.06.44l1.31 1.31h6.44a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 17.75 19H5.25a1.5 1.5 0 0 1-1.5-1.5V6.75Z" />
        </svg>`;

function bookmarkDepthGuides(depth) {
  if (!depth) return '';
  return `<span class="bookmark-guides" aria-hidden="true">${'<span class="bookmark-guide"></span>'.repeat(depth)}</span>`;
}

function renderBookmarkFolderRow(node, depth) {
  const expanded = bookmarksExpanded.has(node.id);
  const childCount = node.children.length;
  return `<button class="bookmark-row bookmark-row--folder${expanded ? ' is-expanded' : ''}" type="button" role="listitem"
      data-action="toggle-bookmark-folder" data-bookmark-folder-id="${bookmarksEscape(node.id)}"
      aria-expanded="${expanded}"
      style="--bookmark-band-left:${depth ? depth * 14 - 2 : 0}px;padding-left:${8 + depth * 14}px">
      ${bookmarkDepthGuides(depth)}
      <span class="bookmark-row-chevron${expanded ? ' is-open' : ''}" aria-hidden="true">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" d="m9 6 6 6-6 6" />
        </svg>
      </span>
      <span class="bookmark-folder-icon" aria-hidden="true">${BOOKMARK_FOLDER_GLYPH}</span>
      <span class="bookmark-row-title">${bookmarksEscape(node.title || bookmarksT('bookmarksUntitledFolder', 'Untitled folder'))}</span>
      ${childCount ? `<span class="bookmark-row-count" aria-hidden="true">${childCount}</span>` : ''}
    </button>`;
}

function renderBookmarkLinkRow(node, { depth = 0 } = {}) {
  const iconData = typeof runtimeGetIconSources === 'function'
    ? runtimeGetIconSources({ url: node.url }, 16)
    : { sources: [], hostname: '' };
  const icon = iconData.sources?.[0] || '';
  const fallbackSrc = iconData.sources?.[1] || '';
  const title = node.title || node.url || '';
  const fallbackLabel = typeof runtimeGetFallbackLabel === 'function'
    ? runtimeGetFallbackLabel(title, iconData.hostname)
    : (title || '?').slice(0, 1).toUpperCase();
  const safeUrl = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(node.url || '') : bookmarksEscape(node.url);
  const safeFallback = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(fallbackSrc) : bookmarksEscape(fallbackSrc);
  const safeTitleForAttr = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(title) : bookmarksEscape(title);
  const pinLabel = bookmarksT('pinBookmark', 'Pin as quick link');
  const safePinLabel = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(pinLabel) : bookmarksEscape(pinLabel);
  return `<div class="bookmark-row" role="button" tabindex="0"
      data-action="open-bookmark" data-bookmark-url="${safeUrl}"
      title="${safeUrl}" style="padding-left:${8 + depth * 14}px">
      ${bookmarkDepthGuides(depth)}
      ${icon ? `<img class="bookmark-favicon" src="${bookmarksEscape(icon)}" alt="" data-fallback-src="${safeFallback}">` : ''}
      <span class="bookmark-favicon-fallback" aria-hidden="true"${icon ? ' style="display:none"' : ''}>${bookmarksEscape(fallbackLabel)}</span>
      <span class="bookmark-row-text">
        <span class="bookmark-row-title">${bookmarksEscape(title)}</span>
      </span>
      <button class="bookmark-pin" type="button" data-action="pin-bookmark"
        data-bookmark-url="${safeUrl}" data-bookmark-title="${safeTitleForAttr}"
        aria-label="${safePinLabel}" data-tooltip="${safePinLabel}">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" d="M12 5.25v13.5M5.25 12h13.5" />
        </svg>
      </button>
    </div>`;
}

function renderBookmarkChildren(node, depth) {
  if (!node?.children?.length) return '';
  const children = node.children
    .map(id => bookmarksNodeMap.get(id))
    .filter(Boolean)
    .map(child => renderBookmarkNode(child, depth + 1))
    .join('');
  if (!children) return '';
  return `<div class="bookmark-children"><div class="bookmark-children-inner">${children}</div></div>`;
}

function renderBookmarkNode(node, depth) {
  if (!node.folder) return renderBookmarkLinkRow(node, { depth });
  const row = renderBookmarkFolderRow(node, depth);
  if (!bookmarksExpanded.has(node.id)) return row;
  return row + renderBookmarkChildren(node, depth);
}

function renderBookmarkTree() {
  return bookmarksTreeRootIds
    .map(id => bookmarksNodeMap.get(id))
    .filter(Boolean)
    .map(root => renderBookmarkNode(root, 0))
    .join('');
}

/**
 * toggleBookmarkFolderRow()
 *
 * Expand/collapse a folder in place: the children wrapper is inserted or
 * removed without re-rendering the list, and its height is animated from the
 * measured content height. Re-rendering on every click was what made the list
 * jump; this keeps scroll position and sibling rows still.
 */
function toggleBookmarkFolderRow(row, node) {
  if (!row || !node || row.dataset.animating === '1') return;
  const reducedMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
  const chevron = row.querySelector('.bookmark-row-chevron');
  const expanded = bookmarksExpanded.has(node.id);

  if (expanded) {
    bookmarksExpanded.delete(node.id);
    saveBookmarksExpandedState();
    row.classList.remove('is-expanded');
    row.setAttribute('aria-expanded', 'false');
    chevron?.classList.remove('is-open');

    const wrap = row.nextElementSibling;
    if (!wrap || !wrap.classList.contains('bookmark-children')) return;
    if (reducedMotion) {
      wrap.remove();
      return;
    }
    const height = wrap.getBoundingClientRect().height;
    wrap.style.height = `${height}px`;
    wrap.style.overflow = 'hidden';
    row.dataset.animating = '1';
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      wrap.remove();
      delete row.dataset.animating;
    };
    requestAnimationFrame(() => {
      wrap.style.transition = 'height 220ms cubic-bezier(0.22, 1, 0.36, 1)';
      wrap.style.height = '0px';
    });
    wrap.addEventListener('transitionend', finish, { once: true });
    setTimeout(finish, 320);
    return;
  }

  bookmarksExpanded.add(node.id);
  saveBookmarksExpandedState();
  row.classList.add('is-expanded');
  row.setAttribute('aria-expanded', 'true');
  chevron?.classList.add('is-open');

  const html = renderBookmarkChildren(node, node.depth);
  if (!html) return;
  row.insertAdjacentHTML('afterend', html);

  const wrap = row.nextElementSibling;
  if (!wrap || !wrap.classList.contains('bookmark-children')) return;
  if (reducedMotion) return;

  const target = wrap.firstElementChild ? wrap.firstElementChild.scrollHeight : wrap.scrollHeight;
  wrap.style.height = '0px';
  wrap.style.overflow = 'hidden';
  row.dataset.animating = '1';
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    wrap.style.height = '';
    wrap.style.overflow = '';
    wrap.style.transition = '';
    delete row.dataset.animating;
  };
  requestAnimationFrame(() => {
    wrap.style.transition = 'height 220ms cubic-bezier(0.22, 1, 0.36, 1)';
    wrap.style.height = `${target}px`;
  });
  wrap.addEventListener('transitionend', finish, { once: true });
  setTimeout(finish, 320);
}

function getBookmarkSearchResults(query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return [];
  const results = [];
  for (const node of bookmarksNodeMap.values()) {
    if (!node.url) continue;
    if ((node.title || '').toLowerCase().includes(needle)
      || node.url.toLowerCase().includes(needle)) {
      results.push(node);
    }
  }
  results.sort((a, b) => (a.title || a.url).localeCompare(b.title || b.url));
  return results.slice(0, 40);
}

function groupBookmarkSearchResults(results) {
  const groups = new Map();
  for (const node of results) {
    const path = (node.parentTitles || []).join(' / ')
      || bookmarksT('bookmarksTitle', 'Bookmarks');
    if (!groups.has(path)) groups.set(path, []);
    groups.get(path).push(node);
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function renderBookmarkSearchResults(query) {
  const results = getBookmarkSearchResults(query);
  if (!results.length) {
    return `<div class="bookmarks-empty">${bookmarksEscape(bookmarksT('bookmarksNoResults', 'No matching bookmarks'))}</div>`;
  }
  return groupBookmarkSearchResults(results).map(([path, nodes]) => `
    <div class="bookmark-result-group" role="group">
      <div class="bookmark-result-head">
        <span class="bookmark-folder-icon" aria-hidden="true">${BOOKMARK_FOLDER_GLYPH}</span>
        <span class="bookmark-result-path">${bookmarksEscape(path)}</span>
        <span class="bookmark-row-count" aria-hidden="true">${nodes.length}</span>
      </div>
      ${nodes.map(node => renderBookmarkLinkRow(node, { depth: 1 })).join('')}
    </div>`).join('');
}

/**
 * syncBookmarksListHeight()
 *
 * The list must end above the viewport bottom regardless of what sits above it
 * (greeting, search, recent visits). A fixed calc() could not know that offset,
 * so measure the list's current top and cap its height to the remaining space.
 */
function syncBookmarksListHeight() {
  const panel = document.getElementById('bookmarksPanel');
  const list = document.getElementById('bookmarksList');
  if (!panel || !list || panel.hidden) return;

  const panelRect = panel.getBoundingClientRect();
  const listRect = list.getBoundingClientRect();
  const listTop = listRect.top;
  const previous = panel.previousElementSibling;
  const previousRect = previous && !previous.hidden && previous.getBoundingClientRect().height > 0
    ? previous.getBoundingClientRect()
    : null;

  // Symmetric vertical rhythm: the gap above the panel equals the gap from the
  // panel's bottom edge to the viewport bottom.
  const topGap = previousRect
    ? Math.max(12, Math.round(panelRect.top - previousRect.bottom))
    : 22;
  const panelStyles = window.getComputedStyle ? window.getComputedStyle(panel) : null;
  const padBottom = parseFloat(panelStyles?.paddingBottom) || 12;
  const borderBottom = parseFloat(panelStyles?.borderBottomWidth) || 0;
  const listStyles = window.getComputedStyle ? window.getComputedStyle(list) : null;
  const listPadTop = parseFloat(listStyles?.paddingTop) || 0;
  const listPadBottom = parseFloat(listStyles?.paddingBottom) || 0;
  const firstRow = list.querySelector('.bookmark-row');
  const rowHeight = firstRow ? firstRow.getBoundingClientRect().height : 0;

  const available = (window.innerHeight - topGap)
    - listTop
    - padBottom
    - borderBottom;
  let height = Math.max(180, Math.min(Math.floor(available), 560));

  // Snap to whole rows so the panel never ends on a half-cut bookmark.
  if (rowHeight >= 8) {
    const chromeHeight = listPadTop + listPadBottom;
    const fullRows = Math.max(1, Math.floor((height - chromeHeight) / rowHeight));
    height = Math.min(height, Math.floor(fullRows * rowHeight + chromeHeight));
  }
  const nextMaxHeight = `${height}px`;
  if (list.style.maxHeight !== nextMaxHeight) {
    list.style.maxHeight = nextMaxHeight;
  }
}

window.addEventListener('resize', () => {
  clearTimeout(syncBookmarksListHeight.__timer);
  syncBookmarksListHeight.__timer = setTimeout(syncBookmarksListHeight, 150);
});

window.addEventListener('scroll', () => {
  const header = document.querySelector('.dashboard-columns .page-header');
  if (!header) return;
  const top = Math.round(header.getBoundingClientRect().top);
  if (top !== syncBookmarksListHeight.__lastHeaderTop) {
    syncBookmarksListHeight.__lastHeaderTop = top;
    requestAnimationFrame(syncBookmarksListHeight);
  }
}, { passive: true });

let bookmarksHeightObserver = null;

// Quick links / recent visits sit above the bookmarks panel; when they grow or
// shrink (adding, deleting or reordering a shortcut, theme scale changes),
// re-measure the panel so its list fills the freed space without a refresh.
function observeBookmarksHeightSources() {
  if (bookmarksHeightObserver || typeof ResizeObserver !== 'function') return;
  const targets = [
    document.getElementById('quickTabsSection'),
    document.getElementById('recentVisitsSection'),
  ].filter(Boolean);
  if (!targets.length) return;
  bookmarksHeightObserver = new ResizeObserver(() => {
    clearTimeout(syncBookmarksListHeight.__timer);
    syncBookmarksListHeight.__timer = setTimeout(syncBookmarksListHeight, 60);
  });
  targets.forEach(el => bookmarksHeightObserver.observe(el));
}

async function renderBookmarksPanel() {
  const section = document.getElementById('bookmarksPanel');
  const list = document.getElementById('bookmarksList');
  const titleEl = document.getElementById('bookmarksTitle');
  const input = document.getElementById('bookmarksSearchInput');
  const clearBtn = document.getElementById('bookmarksSearchClear');
  if (!section || !list) return;
  if (titleEl) titleEl.textContent = bookmarksT('bookmarksTitle', 'Bookmarks');
  if (typeof themePreferences !== 'undefined' && themePreferences.bookmarksEnabled === false) {
    section.hidden = true;
    section.classList.remove('is-awaiting-reveal');
    return;
  }

  try {
    loadBookmarksExpandedState();
    const ready = await ensureBookmarksTreeData();
    if (!ready || !bookmarksNodeMap.size) {
      section.hidden = true;
      section.classList.remove('is-awaiting-reveal');
      return;
    }
    const wasHidden = section.hidden;
    if (wasHidden) {
      section.hidden = false;
      // Invisible but laid out, so the first measurement and paint agree.
      section.classList.add('is-awaiting-reveal');
    }

    const query = bookmarksSearchQuery.trim();
    if (input) {
      input.placeholder = bookmarksT('bookmarksSearchPlaceholder', 'Search bookmarks');
      if (input.value !== bookmarksSearchQuery) input.value = bookmarksSearchQuery;
    }
    if (clearBtn) {
      clearBtn.hidden = !query;
      clearBtn.setAttribute('aria-label', bookmarksT('clearBookmarkSearch', 'Clear search'));
    }

    let nextHtml;
    if (query) {
      nextHtml = renderBookmarkSearchResults(query);
    } else {
      const treeHtml = renderBookmarkTree();
      nextHtml = treeHtml
        || `<div class="bookmarks-empty">${bookmarksEscape(bookmarksT('bookmarksEmpty', 'No bookmarks in this folder'))}</div>`;
    }
    if (nextHtml !== lastBookmarksRenderHtml || !list.innerHTML) {
      list.innerHTML = nextHtml;
      lastBookmarksRenderHtml = nextHtml;
    }
    syncBookmarksListHeight();
    observeBookmarksHeightSources();
    if (!wasHidden) {
      requestAnimationFrame(syncBookmarksListHeight);
    } else {
      requestAnimationFrame(() => {
        syncBookmarksListHeight();
        setTimeout(() => {
          syncBookmarksListHeight();
          section.classList.remove('is-awaiting-reveal');
          section.classList.add('is-entering');
          section.addEventListener('animationend', () => {
            section.classList.remove('is-entering');
          }, { once: true });
        }, 80);
      });
    }
  } catch {
    section.hidden = true;
    section.classList.remove('is-awaiting-reveal');
  }
}

function subscribeBookmarkChanges() {
  if (bookmarksChangeSubscribed || !chrome.bookmarks?.onCreated) return;
  bookmarksChangeSubscribed = true;
  const refresh = () => {
    bookmarksNodeMap = new Map();
    lastBookmarksRenderHtml = '';
    clearTimeout(bookmarksRenderTimer);
    bookmarksRenderTimer = setTimeout(() => { void renderBookmarksPanel(); }, 250);
  };
  ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered', 'onImportEnded'].forEach(name => {
    try { chrome.bookmarks[name]?.addListener(refresh); } catch { /* event not available */ }
  });
}

globalThis.TabHarborBookmarks = {
  ensureBookmarksTreeData,
  observeBookmarksHeightSources,
  getBookmarkSearchResults,
  groupBookmarkSearchResults,
  renderBookmarkSearchResults,
  renderBookmarkTree,
  renderBookmarksPanel,
  subscribeBookmarkChanges,
  toggleBookmarkFolderRow,
};
