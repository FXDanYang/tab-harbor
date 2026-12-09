/* ================================================================
   Tab Harbor — Dashboard App (Pure Extension Edition)

   This file is the brain of the dashboard. Now that the dashboard
   IS the extension page (not inside an iframe), it can call
   chrome.tabs and chrome.storage directly — no postMessage bridge needed.

   What this file does:
   1. Reads open browser tabs directly via chrome.tabs.query()
   2. Groups tabs by domain with a landing pages category
   3. Renders domain cards, banners, and stats
   4. Handles all user actions (close tabs, saved sessions, focus tab)
   5. Stores dashboard preferences and workspace state in chrome.storage.local
   ================================================================ */

'use strict';

const {
  getLanguagePreference: runtimeGetLanguagePreference,
  setLanguagePreference: runtimeSetLanguagePreference,
  t: runtimeT,
} = globalThis.TabHarborI18n || {};

const {
  escapeHtml: runtimeEscapeHtml,
  escapeHtmlAttribute: runtimeEscapeHtmlAttribute,
  getFallbackLabel: runtimeGetFallbackLabel,
  getGroupIcon: runtimeGetGroupIcon,
  getIconSources: runtimeGetIconSources,
  getPrimaryDomain: runtimeGetPrimaryDomain,
} = globalThis.TabOutIconUtils || {};

const {
  addSessionGroup,
  assignTabToSessionGroup,
  clearTabSessionGroup,
  normalizeSessionGroups,
  pruneSessionGroups,
  renameSessionGroup,
  transferSessionGroupAssignment: runtimeTransferSessionGroupAssignment,
} = globalThis.TabOutSessionGroups || {};

const {
  applyGroupOrder,
  createReorderedKeys,
  normalizeGroupOrderState,
} = globalThis.TabOutGroupOrder || {};

const {
  clampTriggerTop: runtimeClampTriggerTop,
} = globalThis.TabOutDeferredTriggerPosition || {};

const {
  loadChromeTabGroupsSetting,
  saveChromeTabGroupsSetting,
  syncChromeTabGroups,
  collapseChromeTabGroupsInWindow,
  syncChromeTabGroupExpansionForTab,
  isChromeTabGroupsEnabled,
  populateChromeGroupMap,
  queryExistingChromeGroups,
  queryUserChromeGroups,
  getManagedChromeGroupIds,
  getChromeGroupsLastError,
  reorderGroupedTabs,
  muteChromeGroupEvents,
  setImportMode,
  subscribeToChromeTabGroupChanges,
  assignGroupColor: runtimeAssignGroupColor,
} = globalThis.TabOutChromeTabGroups || {};

const {
  setImageFallbackAttributes: runtimeSetImageFallbackAttributes,
} = globalThis;

const {
  EMPTY_META: runtimeEmptyChromeImportedMeta = { entries: [] },
  normalizeChromeImportedGroupMeta,
  reconcileChromeTabGroupImports,
} = globalThis.TabOutChromeTabGroupImport || {};

const {
  reorderSubsetByIds,
} = globalThis.TabOutListOrder || {};

const {
  compressImageFileForStorage,
} = globalThis.TabOutBackgroundImage || {};

const {
  SEARCH_ENGINE_PRESETS: runtimeSearchEnginePresets,
  buildSearchUrlForQuery: runtimeBuildSearchUrlForQuery,
  getSavedSessionRestoreMode: runtimeGetSavedSessionRestoreMode,
  getSearchEngine: runtimeGetSearchEngine,
} = globalThis.TabOutThemeControls || {};

const SEARCH_ENGINE_LABEL_KEYS = {
  google: 'searchEngineGoogle',
  bing: 'searchEngineBing',
  baidu: 'searchEngineBaidu',
  sogou: 'searchEngineSogou',
  duckduckgo: 'searchEngineDuckDuckGo',
  brave: 'searchEngineBrave',
  yandex: 'searchEngineYandex',
};

const {
  getCanonicalTabUrl: runtimeGetCanonicalTabUrl,
  isRestorableTabUrl: runtimeIsRestorableTabUrl,
  parseSuspendedTabUrl: runtimeParseSuspendedTabUrl,
} = globalThis.TabHarborTabUrlUtils || {};

const {
  addSavedTabSession: runtimeAddSavedTabSession,
  appendSavedTabSessionTabs: runtimeAppendSavedTabSessionTabs,
  updateSavedTabSessionTabs: runtimeUpdateSavedTabSessionTabs,
  buildSessionSnapshot: runtimeBuildSessionSnapshot,
  createRestoredSessionGroups: runtimeCreateRestoredSessionGroups,
  getSavedTabSessions: runtimeGetSavedTabSessions,
} = globalThis.TabHarborTabSessions || {};

/* ----------------------------------------------------------------
   CHROME TABS — Direct API Access

   Since this page IS the extension's new tab page, it has full
   access to chrome.tabs and chrome.storage. No middleman needed.
   ---------------------------------------------------------------- */

// Visible open tabs for this dashboard window — populated by fetchOpenTabs()
let openTabs = [];
// Open-tabs scope: 'window' lists this window only; 'all' lists every window.
// Persisted so the choice survives reloads and new tabs.
const OPEN_TABS_SCOPE_KEY = 'openTabsScope';
let openTabsScope = 'window';
// Focus mode hides the workspace around the greeting, search and quick links.
// It is intentionally per-page-load: opening a new tab should return to the
// full desk unless the user asks again.
let zenModeEnabled = false;
let allOpenTabIds = [];
// A failed Chrome query must never be interpreted as proof that every tab was
// closed. Session-group pruning is destructive, so it requires this snapshot.
let hasAuthoritativeOpenTabsSnapshot = false;
// Keep the read-prune-write path ordered with explicit group saves. Without
// this, an older load can overwrite a just-saved manual assignment.
let sessionGroupsMutationQueue = Promise.resolve();
let sessionGroupTabReplacementListenerAttached = false;
const pendingSessionGroupTabReplacementMigrations = new Set();
const pendingSleepTabReplacementFallbacks = new Map();
let sleepTabReplacementFallbackCleanupTimer = null;
let sessionGroupsState = normalizeSessionGroups ? normalizeSessionGroups() : { groups: [], assignments: {} };
const MANUAL_GROUP_PREFIX = '__session_group__:';
const CHROME_GROUP_PREFIX = '__chrome_group__:';
// Chrome tab group color names → dashboard accent colors (used to tint the
// card name and the tab rows' drag handles of user-created Chrome group cards).
const CHROME_GROUP_COLOR_MAP = {
  grey: '#8f9a9f',
  blue: '#5b8def',
  red: '#d98080',
  yellow: '#d9b45b',
  green: '#7ba05b',
  pink: '#cf7a9e',
  purple: '#9a7acf',
  cyan: '#5ba8b3',
  orange: '#d98a4b',
};
const PAGE_CHIP_DRAG_DEBUG = false;
const PAGE_CHIP_EDGE_SCROLL_ZONE = 64;
const PAGE_CHIP_EDGE_SCROLL_SPEED = 12;
// Merged Chrome groups cycle through the accent palette instead of always
// landing on the first color (grey). Starts past grey so the FIRST merge is
// already visibly colored, then rotates through red/green/pink/...
let chromeGroupMergeColorIndex = 1;
const SESSION_GROUPS_KEY = 'sessionGroups';
const IMPORTED_CHROME_GROUPS_KEY = 'importedChromeSessionGroups';
let groupOrderState = normalizeGroupOrderState ? normalizeGroupOrderState() : { sessionOrder: [], pinnedOrder: [], pinEnabled: false };
const GROUP_ORDER_KEY = 'groupOrder';
let groupTabOrderState = {};
const GROUP_TAB_ORDER_KEY = 'groupTabOrder';
let groupLabelOverrides = {};
const GROUP_LABEL_OVERRIDES_KEY = 'groupLabelOverrides';
let groupRenameEditorState = null;
let draggedGroupId = '';
let dragStartPoint = null;
let suppressJumpUntil = 0;
let suppressPageChipClickUntil = 0;
// Handle-click selection: clicking a row's drag handle toggles it into the
// selection; dragging a selected row then reorders the whole selection
// together within its group.
let selectedPageChipIds = new Set();
// Cards whose "+N more" overflow rows were expanded. Kept for the session so
// re-renders after a drag (or any other refresh) do not silently re-collapse
// the rows the user opened.
let expandedPageChipGroupKeys = new Set();
// Last toggled/selected row id — the anchor for Shift+click / Shift+Space
// range selection within the same card.
let pageChipSelectionAnchorId = '';
// Suppresses the synthesized click (detail 0 on some touch/pen devices) that
// follows a pointerup toggle, so a tap does not toggle the row twice.
let pageChipPointerToggleGuard = { key: '', until: 0 };
let draggedGroupButtonEl = null;
let dragPlaceholderEl = null;
let draggedDrawerItemId = '';
let draggedDrawerItemEl = null;
let drawerItemDragState = null;
let drawerItemPlaceholderEl = null;
let draggedPageChipId = '';
let draggedPageChipEl = null;
let pageChipDragState = null;
let pageChipPlaceholderEl = null;
let pageChipNewGroupSlotEl = null;
let pageChipAutoScrollRaf = 0;
let pageChipCommitInFlight = false;
let batchActionInFlight = false;
// Card-level (per-domain / section-header) actions run without the batch
// bar's begin/finish wrapper, so they get their own re-entrancy guard:
// double-clicks or rapid keyboard activation must not run the same
// side-effecting action twice (merge would re-create the group).
let cardActionInFlight = false;
let tabSessionPickerState = {
  open: false,
  mode: 'new',
  source: 'current-window',
  selectedTabIds: [],
  newSessionName: '',
  targetSessionId: '',
  windowId: null,
  groups: [],
  savedSessions: [],
};
let chromeTabGroupsEnabled = false;
let sleepControlEnabled = false;
let importedChromeGroupMeta = normalizeChromeImportedGroupMeta
  ? normalizeChromeImportedGroupMeta(runtimeEmptyChromeImportedMeta)
  : { entries: [] };
let chromeTabGroupsImportTimer = null;
let chromeTabGroupsUnsubscribe = null;
let chromeTabGroupsImportInFlight = false;
let suppressChromeTabGroupsImportUntil = 0;
// Search-field suggestion panel state. openSuggestions tracks visibility;
// suggestionHistoryCache debounces chrome.history lookups while the panel is
// open so we never query on every keystroke.
let searchSuggestionsOpen = false;
let searchSuggestionsQuery = '';
let searchSuggestionsSelectedIndex = -1;
let searchSuggestionsRows = [];
let searchSuggestionsHistoryCache = null;
let searchSuggestionsHistoryCacheTime = 0;
// Cross-window radar: a short-lived snapshot of every window's tabs, used to
// flag suggestions that are already open somewhere else.
let searchElsewhereTabsCache = null;
let searchElsewhereTabsCacheTime = 0;
const SEARCH_ELSEWHERE_CACHE_TTL_MS = 4000;
let searchSuggestionsDebounceTimer = null;
let searchSuggestionsFocusGuardUntil = 0;
// True while the input method editor is composing a candidate in the search
// field (compositionstart fired, compositionend not yet). Enter during
// composition confirms the IME candidate and must not submit the search.
let searchSuggestionsIsComposing = false;
// True while the Enter keydown handler has already started the search
// navigation, so the following form submit does not run it a second time.
let searchSubmitInFlight = false;
// Incremented whenever the suggestion panel is invalidated (search submit,
// outside click, Escape). In-flight refreshSearchSuggestions calls compare
// their captured generation against this and discard stale results, so their
// chrome.* calls never contend with a navigation's chrome.* calls.
let searchSuggestionsGeneration = 0;
let currentDashboardTabId = null;
let currentDashboardWindowId = null;
let dashboardStartupTabChangeIgnoreUntil = 0;
const ENTRY_ANIMATIONS_CLASS = 'entry-animations-enabled';
let entryAnimationsTimer = null;
const CHROME_TAB_GROUPS_DEBUG_KEY = 'chromeTabGroupsDebug';
const HITOKOTO_CACHE_KEY = 'hitokotoCache';
const HITOKOTO_CACHE_LIMIT = 5;

function reorderVisibleItemsByIds(items, orderIds, includeItem) {
  if (reorderSubsetByIds) {
    return reorderSubsetByIds(items, orderIds, includeItem);
  }

  if (!Array.isArray(items)) return [];
  const list = items.slice();
  const shouldInclude = typeof includeItem === 'function' ? includeItem : () => true;
  const subset = list.filter(shouldInclude);
  const normalizedOrder = Array.isArray(orderIds) ? orderIds.map(id => String(id)).filter(Boolean) : [];
  if (!subset.length || subset.length !== normalizedOrder.length) return list;

  const subsetMap = new Map(subset.map(item => [String(item.id), item]));
  if (normalizedOrder.some(id => !subsetMap.has(id))) return list;

  let nextIndex = 0;
  return list.map(item => {
    if (!shouldInclude(item)) return item;
    const nextItem = subsetMap.get(normalizedOrder[nextIndex]);
    nextIndex += 1;
    return nextItem || item;
  });
}

function normalizeGroupTabOrderState(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};

  return Object.fromEntries(
    Object.entries(input)
      .map(([groupKey, orderIds]) => [
        String(groupKey),
        Array.isArray(orderIds)
          ? [...new Set(orderIds.map(id => String(id)).filter(Boolean))]
          : [],
      ])
      .filter(([, orderIds]) => orderIds.length > 0)
  );
}

function normalizeGroupLabelOverrides(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};

  return Object.fromEntries(
    Object.entries(input)
      .map(([groupKey, label]) => [String(groupKey), String(label || '').trim()])
      .filter(([, label]) => Boolean(label))
  );
}

function getTabOrderTokens(tab) {
  const tokens = [];
  if (tab?.id != null) tokens.push(String(tab.id));
  if (tab?.url) tokens.push(String(tab.url));
  return [...new Set(tokens.filter(Boolean))];
}

function getPrimaryTabOrderToken(tab) {
  return getTabOrderTokens(tab)[0] || '';
}

function pruneGroupTabOrderState(state, groups = []) {
  const normalized = normalizeGroupTabOrderState(state);
  const groupMap = new Map(
    groups.map(group => [
      String(group.domain),
      new Set(
        (group.tabs || [])
          .flatMap(tab => getTabOrderTokens(tab))
          .filter(Boolean)
      ),
    ])
  );

  return Object.fromEntries(
    Object.entries(normalized)
      .map(([groupKey, orderIds]) => {
        const validTokens = groupMap.get(String(groupKey));
        if (!validTokens) return null;
        const filtered = orderIds.filter(token => validTokens.has(token));
        return filtered.length > 0 ? [String(groupKey), filtered] : null;
      })
      .filter(Boolean)
  );
}

async function loadGroupTabOrder(groups = []) {
  const stored = await chrome.storage.local.get(GROUP_TAB_ORDER_KEY);
  const rawStored = stored[GROUP_TAB_ORDER_KEY];
  const nextState = normalizeGroupTabOrderState(rawStored);
  const prunedState = pruneGroupTabOrderState(nextState, groups);
  groupTabOrderState = prunedState;
  if (JSON.stringify(prunedState) !== JSON.stringify(rawStored && typeof rawStored === 'object' ? rawStored : {})) {
    await chrome.storage.local.set({ [GROUP_TAB_ORDER_KEY]: prunedState });
  }
  return prunedState;
}

async function saveGroupTabOrder(nextState) {
  groupTabOrderState = normalizeGroupTabOrderState(nextState);
  await chrome.storage.local.set({ [GROUP_TAB_ORDER_KEY]: groupTabOrderState });
  return groupTabOrderState;
}

async function loadGroupLabelOverrides() {
  const stored = await chrome.storage.local.get(GROUP_LABEL_OVERRIDES_KEY);
  groupLabelOverrides = normalizeGroupLabelOverrides(stored[GROUP_LABEL_OVERRIDES_KEY]);
  return groupLabelOverrides;
}

async function saveGroupLabelOverrides(nextState) {
  groupLabelOverrides = normalizeGroupLabelOverrides(nextState);
  await chrome.storage.local.set({ [GROUP_LABEL_OVERRIDES_KEY]: groupLabelOverrides });
  return groupLabelOverrides;
}

function reorderGroupTabsByStoredUrls(tabs, groupKey) {
  const orderIds = groupTabOrderState[String(groupKey)] || [];
  if (!Array.isArray(tabs) || !tabs.length || !orderIds.length) return Array.isArray(tabs) ? tabs.slice() : [];

  const orderIndex = new Map(orderIds.map((id, index) => [String(id), index]));
  return tabs
    .map((tab, originalIndex) => {
      const match = getTabOrderTokens(tab)
        .map(token => orderIndex.get(token))
        .find(index => Number.isInteger(index));
      return {
        tab,
        originalIndex,
        order: Number.isInteger(match) ? match : Number.MAX_SAFE_INTEGER,
      };
    })
    .sort((a, b) => a.order - b.order || a.originalIndex - b.originalIndex)
    .map(entry => entry.tab);
}

function getOrderedUniqueTabsForGroup(group) {
  const tabs = Array.isArray(group?.tabs) ? group.tabs : [];
  // User-created Chrome group cards always follow the native strip order
  // (tabs come from queryUserChromeGroups, already strip-ordered). Applying
  // the dashboard's stored tab order would keep a stale snapshot after the
  // user reorders the group in the browser (C22).
  if (group?.isChromeGroup) return tabs.slice();
  return reorderGroupTabsByStoredUrls(tabs, group?.domain);
}

function getTabsOrderedForChromeSync(group) {
  const tabs = Array.isArray(group?.tabs) ? group.tabs : [];
  const orderIds = groupTabOrderState[String(group?.domain)] || [];
  if (!orderIds.length) return tabs.slice();

  const orderIndex = new Map(orderIds.map((id, index) => [String(id), index]));
  return tabs
    .map((tab, originalIndex) => ({
      tab,
      originalIndex,
      order: (() => {
        const match = getTabOrderTokens(tab)
          .map(token => orderIndex.get(token))
          .find(index => Number.isInteger(index));
        return Number.isInteger(match) ? match : Number.MAX_SAFE_INTEGER;
      })(),
    }))
    .sort((a, b) => a.order - b.order || a.originalIndex - b.originalIndex)
    .map(entry => entry.tab);
}

function getChromeSyncGroups(groups = domainGroups) {
  return (Array.isArray(groups) ? groups : []).map(group => ({
    ...group,
    tabs: getTabsOrderedForChromeSync(group),
  }));
}

function isManualGroupKey(groupKey = '') {
  return String(groupKey || '').startsWith(MANUAL_GROUP_PREFIX);
}

function getManualGroupIdFromGroupKey(groupKey = '') {
  return isManualGroupKey(groupKey) ? String(groupKey).slice(MANUAL_GROUP_PREFIX.length) : '';
}

function getDomainGroupByKey(groupKey = '') {
  return domainGroups.find(group => String(group?.domain) === String(groupKey)) || null;
}

function getGroupDisplayLabel(group) {
  if (!group) return 'Group';
  if (group.domain === '__landing-pages__') {
    return groupLabelOverrides[group.domain] || (runtimeT ? runtimeT('homepagesLabel') : 'Homepages');
  }
  return String(groupLabelOverrides[group.domain] || group.label || friendlyDomain(group.domain) || 'Group').trim() || 'Group';
}

function createUniqueSessionGroupName(baseName, groups = sessionGroupsState.groups, excludeGroupId = '') {
  const fallbackName = String(baseName || 'Group').trim() || 'Group';
  const lowerFallback = fallbackName.toLowerCase();
  const takenNames = new Set(
    (groups || [])
      .filter(group => group && String(group.id || '') !== String(excludeGroupId || ''))
      .map(group => String(group.name || '').trim().toLowerCase())
      .filter(Boolean)
  );

  if (!takenNames.has(lowerFallback)) return fallbackName;

  let suffix = 2;
  while (takenNames.has(`${lowerFallback} ${suffix}`)) suffix += 1;
  return `${fallbackName} ${suffix}`;
}

function openGroupRenameEditor(groupKey, manualGroupId = '') {
  const group = getDomainGroupByKey(groupKey);
  if (!group) return;
  groupRenameEditorState = {
    groupKey: String(groupKey || ''),
    manualGroupId: String(manualGroupId || ''),
    value: getGroupDisplayLabel(group),
    shouldFocus: true,
  };
  void renderDashboard();
}

function closeGroupRenameEditor() {
  groupRenameEditorState = null;
}

async function submitGroupRenameEditor() {
  if (!groupRenameEditorState) return;

  const { groupKey, manualGroupId } = groupRenameEditorState;
  const group = getDomainGroupByKey(groupKey);
  if (!group) {
    closeGroupRenameEditor();
    return;
  }

  const currentLabel = getGroupDisplayLabel(group);
  const cleanName = String(groupRenameEditorState.value || '').trim();
  if (!cleanName || cleanName === currentLabel) {
    closeGroupRenameEditor();
    await renderDashboard();
    return;
  }

  try {
    if (group.isChromeGroup && group.chromeGroupId != null) {
      // Renaming a user-created Chrome group card renames the native group.
      if (typeof muteChromeGroupEvents === 'function') muteChromeGroupEvents();
      await chrome.tabGroups.update(Number(group.chromeGroupId), { title: cleanName });
    } else if (manualGroupId) {
      const nextState = renameSessionGroup(sessionGroupsState, manualGroupId, cleanName);
      await saveSessionGroups(nextState);
    } else {
      await saveGroupLabelOverrides({
        ...groupLabelOverrides,
        [groupKey]: cleanName,
      });
    }
    closeGroupRenameEditor();
    await renderDashboard();
    showToast(runtimeT ? runtimeT('toastRenamedGroup', { name: cleanName }) : `Renamed to ${cleanName}`);
  } catch (err) {
    showToast(err.message || (runtimeT ? runtimeT('toastCouldNotCreateGroup') : 'Could not create group'));
  }
}

function deriveDraggedTabGroupName(tab) {
  const rawTitle = cleanTitle(
    smartTitle(stripTitleNoise(tab?.title || ''), tab?.url || ''),
    tab?.url || ''
  );
  const title = String(rawTitle || '').trim();
  if (title) return title;

  try {
    const parsed = new URL(String(tab?.url || ''));
    return friendlyDomain(parsed.hostname || parsed.host || parsed.href || 'Group');
  } catch {
    return 'Group';
  }
}

function getTabIdsForGroupChip(groupKey, chipSortId) {
  const group = getDomainGroupByKey(groupKey);
  if (!group) return [];

  return (group.tabs || [])
    .filter(tab => getTabOrderTokens(tab).includes(String(chipSortId || '')))
    .map(tab => Number(tab?.id))
    .filter(Number.isFinite);
}

/**
 * findGroupKeyForChip(chipId)
 *
 * Locates the domain group that currently owns a chip's tabs, so a drag
 * selection spanning several cards can move every selected row from its own
 * source group into the target.
 */
function findGroupKeyForChip(chipId) {
  const key = String(chipId || '');
  if (!key) return '';
  for (const group of domainGroups) {
    if ((group.tabs || []).some(tab => getTabOrderTokens(tab).includes(key))) {
      return String(group.domain || '');
    }
  }
  return '';
}

/**
 * orderChipIdsByDom(ids)
 *
 * Returns the given chip ids ordered by their current visual (DOM) position,
 * card by card. Same-group reorders and cross-group moves then share the same
 * "visual order" semantics for a batch (a batch never flips the order the user
 * sees, regardless of the order rows were toggled).
 */
function orderChipIdsByDom(ids) {
  const set = new Set((ids || []).map(String).filter(Boolean));
  if (!set.size) return [];
  const ordered = [];
  const seen = new Set();
  document.querySelectorAll('.mission-card').forEach(card => {
    card.querySelectorAll('.page-chip[data-chip-sort-id]').forEach(row => {
      const id = String(row.dataset.chipSortId || '');
      if (set.has(id) && !seen.has(id)) {
        ordered.push(id);
        seen.add(id);
      }
    });
  });
  // Ids with no rendered row (rare) keep their original relative order at the end.
  for (const id of set) {
    if (!seen.has(id)) ordered.push(id);
  }
  return ordered;
}

/**
 * getMovingPageChipIds()
 *
 * The chips participating in the current drag: the whole highlight-only
 * selection when the dragged row is part of it, otherwise just the dragged
 * row. Same-group reorders and cross-group moves all use this set, always in
 * visual (DOM) order.
 */
function getMovingPageChipIds() {
  const draggedChipId = String(draggedPageChipId || '');
  // Prefer the snapshot captured when the drag armed — the selection must
  // not change mid-drag, so commit-time logic uses the same set throughout.
  let ids;
  if (pageChipDragState?.movingChipIds?.length) {
    ids = [...pageChipDragState.movingChipIds];
  } else if (selectedPageChipIds.size > 0 && selectedPageChipIds.has(draggedChipId)) {
    ids = [...selectedPageChipIds].map(String).filter(Boolean);
  } else {
    ids = [draggedChipId].filter(Boolean);
  }
  return orderChipIdsByDom(ids);
}

/**
 * collectMovingTabIds(movingChipIds, fallbackGroupKey)
 *
 * Returns { tabIds, groupsById } for every moving chip, resolving each chip's
 * own source group (chips from other cards are collected from their cards).
 */
function collectMovingTabIds(movingChipIds, fallbackGroupKey = '') {
  const tabIds = [];
  const groupsById = {};
  for (const chipId of movingChipIds) {
    const chipGroupKey = findGroupKeyForChip(chipId) || String(fallbackGroupKey || '');
    if (!chipGroupKey) continue;
    groupsById[chipGroupKey] = groupsById[chipGroupKey] || new Set();
    groupsById[chipGroupKey].add(String(chipId));
    tabIds.push(...getTabIdsForGroupChip(chipGroupKey, chipId));
  }
  return { tabIds, groupsById };
}

function getOrderedIdsForGroup(groupKey) {
  const group = getDomainGroupByKey(groupKey);
  return getOrderedUniqueTabsForGroup(group).map(tab => getPrimaryTabOrderToken(tab)).filter(Boolean);
}

function buildOrderedIdsFromList(listEl, draggedId) {
  if (!listEl) return [];

  return [...listEl.children]
    .map(node => {
      if (node === pageChipPlaceholderEl) return String(draggedId || '');
      return node.dataset?.chipSortId || '';
    })
    .filter(Boolean);
}

/**
 * buildBatchOrderedIdsFromList(listEl, movingIds)
 *
 * Rebuilds the list order with every moving chip placed consecutively at the
 * placeholder (drop) position, preserving their relative order.
 */
function buildBatchOrderedIdsFromList(listEl, movingIds) {
  if (!listEl) return [];
  const movingSet = new Set((movingIds || []).map(String).filter(Boolean));
  const children = [...listEl.children];
  const rest = [];
  const moving = [];
  for (const node of children) {
    if (node === pageChipPlaceholderEl) continue;
    const id = node.dataset?.chipSortId || '';
    if (id && movingSet.has(id)) moving.push(id);
    else if (id) rest.push(id);
  }
  const placeholderIdx = children.findIndex(node => node === pageChipPlaceholderEl);
  // Count only id-bearing nodes that will stay in the final order, so non-chip
  // children (e.g. the overflow "+N more" row) cannot skew the insert index.
  const dropPos = placeholderIdx === -1
    ? rest.length
    : children.slice(0, placeholderIdx)
        .filter(n => n !== pageChipPlaceholderEl && rest.includes(String(n.dataset?.chipSortId || '')))
        .length;
  rest.splice(dropPos, 0, ...moving);
  return rest;
}

function logPageChipDragDebug(stage, details = {}) {
  if (!PAGE_CHIP_DRAG_DEBUG) return;

  const payload = Object.entries(details)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ');
  void (payload ? `${stage} ${payload}` : stage);
}

function clearPageChipDropPreview() {
  document.querySelectorAll('.mission-card.is-drop-target').forEach(card => {
    card.classList.remove('is-drop-target');
  });
  document.body.classList.remove('page-chip-drop-new-group');
  pageChipNewGroupSlotEl?.remove();
  pageChipNewGroupSlotEl = null;
}

function setPageChipDropPreview(cardEl, {
  createNewGroup = false,
  newGroupPlacement = 'after',
  insertBeforeCardEl = null,
} = {}) {
  clearPageChipDropPreview();
  if (cardEl) cardEl.classList.add('is-drop-target');
  if (createNewGroup) {
    document.body.classList.add('page-chip-drop-new-group');
    const missionsEl = document.getElementById('openTabsMissions');
    if (missionsEl) {
      pageChipNewGroupSlotEl = document.createElement('div');
      pageChipNewGroupSlotEl.className = 'mission-drop-new-group-slot';
      pageChipNewGroupSlotEl.innerHTML = '<span class="mission-drop-new-group-line"></span>';
      const firstCard = missionsEl.querySelector('.mission-card');
      if (insertBeforeCardEl) {
        missionsEl.insertBefore(pageChipNewGroupSlotEl, insertBeforeCardEl);
      } else if (newGroupPlacement === 'before' && firstCard) {
        missionsEl.insertBefore(pageChipNewGroupSlotEl, firstCard);
      } else {
        missionsEl.appendChild(pageChipNewGroupSlotEl);
      }
    }
  }
}

function getPageChipDropTarget(clientX, clientY) {
  const missionsEl = document.getElementById('openTabsMissions');
  const missionCards = missionsEl ? [...missionsEl.querySelectorAll('.mission-card')] : [];
  if (!missionsEl || !missionCards.length) return null;

  const firstCardRect = missionCards[0].getBoundingClientRect();
  const lastCardRect = missionCards[missionCards.length - 1].getBoundingClientRect();
  const edgeThreshold = 18;
  const gapThreshold = 24;

  if (clientY <= firstCardRect.top + edgeThreshold) {
    return { kind: 'new-group', placement: 'before', reason: 'top-edge' };
  }

  if (clientY >= lastCardRect.bottom - edgeThreshold) {
    return { kind: 'new-group', placement: 'after', reason: 'bottom-edge' };
  }

  for (let index = 0; index < missionCards.length - 1; index += 1) {
    const currentRect = missionCards[index].getBoundingClientRect();
    const nextCardEl = missionCards[index + 1];
    const nextRect = nextCardEl.getBoundingClientRect();
    const gapTop = currentRect.bottom - gapThreshold;
    const gapBottom = nextRect.top + gapThreshold;
    if (clientY >= gapTop && clientY <= gapBottom) {
      return {
        kind: 'new-group',
        placement: 'before',
        insertBeforeCardEl: nextCardEl,
        reason: 'card-gap',
      };
    }
  }

  for (const cardEl of missionCards) {
    const rect = cardEl.getBoundingClientRect();
    const withinCardY = clientY >= rect.top && clientY <= rect.bottom;
    if (!withinCardY) continue;

    const listEl = cardEl.querySelector('.mission-pages');
    const groupKey = cardEl.dataset?.groupId || '';
    const listRect = listEl?.getBoundingClientRect?.();
    const sourceGroupKey = pageChipDragState?.sourceGroupKey || '';
    const isSourceGroup = groupKey === sourceGroupKey;
    const cardEdgeThreshold = 16;

    if (listEl && groupKey && listRect && isSourceGroup) {
      if (clientY <= listRect.top - cardEdgeThreshold) {
        return { kind: 'new-group', placement: 'before', insertBeforeCardEl: cardEl, reason: 'source-card-top-gap' };
      }
      if (clientY >= listRect.bottom + cardEdgeThreshold) {
        return { kind: 'new-group', placement: 'after', reason: 'source-card-bottom-gap' };
      }
    }

    if (listEl && groupKey) {
      return { kind: 'group', cardEl, listEl, groupKey };
    }
  }

  return null;
}

function reassignTabsToSessionGroup(state, tabIds, groupId) {
  let nextState = state;
  for (const tabId of tabIds) {
    nextState = assignTabToSessionGroup(nextState, tabId, groupId);
  }
  return nextState;
}

function clearTabsFromSessionGroups(state, tabIds) {
  let nextState = state;
  for (const tabId of tabIds) {
    nextState = clearTabSessionGroup(nextState, tabId);
  }
  return nextState;
}

function ensureManualDropGroup(state, targetGroupKey) {
  const targetManualGroupId = getManualGroupIdFromGroupKey(targetGroupKey);
  if (targetManualGroupId) {
    return {
      nextState: state,
      groupId: targetManualGroupId,
      groupName: state.groups.find(group => group.id === targetManualGroupId)?.name || '',
    };
  }

  const targetGroup = getDomainGroupByKey(targetGroupKey);
  if (!targetGroup) throw new Error('Group not found');

  const baseName = getGroupDisplayLabel(targetGroup);
  const nextName = createUniqueSessionGroupName(baseName, state.groups);
  const created = addSessionGroup(state, nextName);
  const targetTabIds = (targetGroup.tabs || [])
    .map(tab => Number(tab?.id))
    .filter(Number.isFinite);

  return {
    nextState: reassignTabsToSessionGroup(created.state, targetTabIds, created.group.id),
    groupId: created.group.id,
    groupName: created.group.name,
  };
}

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

async function loadOpenTabsScope() {
  try {
    const stored = await chrome.storage.local.get(OPEN_TABS_SCOPE_KEY);
    openTabsScope = stored?.[OPEN_TABS_SCOPE_KEY] === 'all' ? 'all' : 'window';
  } catch {
    openTabsScope = 'window';
  }
}

async function saveOpenTabsScope(nextScope) {
  openTabsScope = nextScope === 'all' ? 'all' : 'window';
  try {
    await chrome.storage.local.set({ [OPEN_TABS_SCOPE_KEY]: openTabsScope });
  } catch { /* persistence is best-effort; the session keeps working */ }
}

/**
 * fetchOpenTabs()
 *
 * Reads the open tabs of the dashboard's window directly from Chrome
 * (all windows when the dashboard window id is unavailable, or when the
 * open-tabs scope is switched to "all"). Flags Tab Harbor's own pages via
 * isTabOut so duplicate new tabs can be detected.
 */
async function fetchOpenTabs() {
  await waitForSessionGroupTabReplacementMigrations();
  try {
    const currentWindowId = await getDashboardWindowIdForOpenTabs();
    const tabs = await chrome.tabs.query({});
    allOpenTabIds = tabs.map(tab => tab?.id).filter(tabId => tabId != null);
    hasAuthoritativeOpenTabsSnapshot = true;
    const visibleTabs = openTabsScope === 'all' || currentWindowId == null
      ? tabs
      : tabs.filter(t => t.windowId === currentWindowId);

    openTabs = visibleTabs.map(t => {
      const rawUrl = t.url || '';
      const suspended = runtimeParseSuspendedTabUrl
        ? runtimeParseSuspendedTabUrl(rawUrl)
        : { isSuspended: false, originalUrl: '', title: '' };
      const canonicalUrl = runtimeGetCanonicalTabUrl
        ? runtimeGetCanonicalTabUrl(rawUrl)
        : rawUrl;

      return {
        id:       t.id,
        rawUrl,
        url:      canonicalUrl,
        title:    suspended.title || t.title,
        windowId: t.windowId,
        active:   t.active,
        pinned:   Boolean(t.pinned),
        // Native Chrome tab group membership + strip position: used to render
        // user-created Chrome groups as first-class cards and to order cards
        // like the tab strip.
        groupId:  Number.isInteger(t.groupId) && t.groupId >= 0 ? t.groupId : -1,
        index:    Number.isInteger(t.index) ? t.index : 0,
        favIconUrl: t.favIconUrl || '',
        isSuspended: Boolean(suspended.isSuspended),
        discarded: t.discarded || false,
        // Extra live tab state for the hover preview card.
        audible: Boolean(t.audible),
        muted: Boolean(t.mutedInfo?.muted),
        status: t.status || '',
        incognito: Boolean(t.incognito),
        openerTabId: Number.isInteger(t.openerTabId) ? Number(t.openerTabId) : null,
        lastAccessed: Number.isFinite(t.lastAccessed) ? Number(t.lastAccessed) : null,
        tabWidth: Number.isFinite(t.width) ? Number(t.width) : null,
        tabHeight: Number.isFinite(t.height) ? Number(t.height) : null,
        // Flag Tab Harbor's own pages so we can detect duplicate new tabs
        isTabOut: isTabHarborNewTabUrl(rawUrl),
      };
    });
    return true;
  } catch (error) {
    // Do not let a transient API failure turn into a persisted "all tabs are
    // gone" snapshot. The next successful refresh will safely prune stale ids.
    openTabs = [];
    allOpenTabIds = [];
    hasAuthoritativeOpenTabsSnapshot = false;
    console.warn('[tab-harbor] fetchOpenTabs failed; retaining session groups:', error);
    return false;
  }
}

function getOpenTabIdsForSessionPruning() {
  return allOpenTabIds.length > 0 ? allOpenTabIds : openTabs.map(tab => tab.id);
}

function enqueueSessionGroupsMutation(operation) {
  const result = sessionGroupsMutationQueue.then(operation, operation);
  // Do not poison later mutations if this one fails, while returning the real
  // result to the caller that initiated the operation.
  sessionGroupsMutationQueue = result.catch(() => {});
  return result;
}

function pruneExpiredSleepTabReplacementFallbacks(now = Date.now()) {
  for (const [tabId, fallback] of pendingSleepTabReplacementFallbacks.entries()) {
    if (!fallback || fallback.expiresAt <= now) {
      pendingSleepTabReplacementFallbacks.delete(tabId);
    }
  }
}

function scheduleSleepTabReplacementFallbackCleanup() {
  if (sleepTabReplacementFallbackCleanupTimer != null) {
    clearTimeout(sleepTabReplacementFallbackCleanupTimer);
    sleepTabReplacementFallbackCleanupTimer = null;
  }

  let nextExpiry = Infinity;
  for (const fallback of pendingSleepTabReplacementFallbacks.values()) {
    if (Number.isFinite(fallback?.expiresAt)) {
      nextExpiry = Math.min(nextExpiry, fallback.expiresAt);
    }
  }
  if (!Number.isFinite(nextExpiry)) return;

  const cleanupTimer = setTimeout(() => {
    sleepTabReplacementFallbackCleanupTimer = null;
    pruneExpiredSleepTabReplacementFallbacks();
    scheduleSleepTabReplacementFallbackCleanup();
  }, Math.max(0, nextExpiry - Date.now()));
  // Browsers return a numeric timer id; Node returns a Timeout object. The
  // latter must not keep standalone regression tests alive for 15 seconds.
  if (typeof cleanupTimer?.unref === 'function') cleanupTimer.unref();
  sleepTabReplacementFallbackCleanupTimer = cleanupTimer;
}

function rememberSleepTabReplacementFallback(tabId) {
  pruneExpiredSleepTabReplacementFallbacks();
  const numericTabId = Number(tabId);
  if (!Number.isFinite(numericTabId) || numericTabId < 0) return;
  const groupId = sessionGroupsState?.assignments?.[String(numericTabId)];
  if (!groupId) return;
  const group = sessionGroupsState.groups.find(entry => entry.id === groupId);
  if (!group) return;

  pendingSleepTabReplacementFallbacks.set(String(numericTabId), {
    groupId,
    group: { ...group },
    expiresAt: Date.now() + 15000,
  });
  scheduleSleepTabReplacementFallbackCleanup();
}

function getSleepTabReplacementFallback(tabId) {
  const key = String(Number(tabId));
  const fallback = pendingSleepTabReplacementFallbacks.get(key);
  if (!fallback) return null;
  if (fallback.expiresAt <= Date.now()) {
    pendingSleepTabReplacementFallbacks.delete(key);
    scheduleSleepTabReplacementFallbackCleanup();
    return null;
  }
  return fallback;
}

function clearSleepTabReplacementFallback(tabId) {
  pendingSleepTabReplacementFallbacks.delete(String(Number(tabId)));
  scheduleSleepTabReplacementFallbackCleanup();
}

async function migrateSessionGroupAssignmentForTabReplacement(addedTabId, removedTabId) {
  const targetId = Number(addedTabId);
  const sourceId = Number(removedTabId);
  if (typeof runtimeTransferSessionGroupAssignment !== 'function'
    || !Number.isFinite(targetId) || targetId < 0
    || !Number.isFinite(sourceId) || sourceId < 0
    || targetId === sourceId) {
    return false;
  }
  const fallback = getSleepTabReplacementFallback(sourceId);

  return enqueueSessionGroupsMutation(async () => {
    const stored = await chrome.storage.local.get(SESSION_GROUPS_KEY);
    let currentState = normalizeSessionGroups(stored[SESSION_GROUPS_KEY]);
    // A successful sleep can race a browser replacement event. If an earlier
    // refresh already pruned the old id, restore only the just-captured manual
    // membership before applying Chrome's authoritative replacement relation.
    if (!currentState.assignments[String(sourceId)] && fallback) {
      const hasGroup = currentState.groups.some(group => group.id === fallback.groupId);
      currentState = {
        ...currentState,
        groups: hasGroup ? currentState.groups : [...currentState.groups, fallback.group],
        assignments: { ...currentState.assignments, [String(sourceId)]: fallback.groupId },
      };
    }

    const nextState = runtimeTransferSessionGroupAssignment(currentState, sourceId, targetId);
    const moved = Boolean(currentState.assignments[String(sourceId)])
      && !nextState.assignments[String(sourceId)]
      && Boolean(nextState.assignments[String(targetId)]);
    if (!moved) return false;

    sessionGroupsState = nextState;
    await chrome.storage.local.set({ [SESSION_GROUPS_KEY]: nextState });
    clearSleepTabReplacementFallback(sourceId);
    return true;
  });
}

function queueSessionGroupTabReplacementMigration(addedTabId, removedTabId) {
  const task = migrateSessionGroupAssignmentForTabReplacement(addedTabId, removedTabId)
    .catch(error => {
      console.warn('[tab-harbor] Could not preserve manual group across tab replacement:', error);
      return false;
    });
  pendingSessionGroupTabReplacementMigrations.add(task);
  task.finally(() => pendingSessionGroupTabReplacementMigrations.delete(task));
  return task;
}

async function waitForSessionGroupTabReplacementMigrations() {
  const pending = [...pendingSessionGroupTabReplacementMigrations];
  if (pending.length > 0) await Promise.allSettled(pending);
}

function ensureSessionGroupTabReplacementSubscription() {
  if (sessionGroupTabReplacementListenerAttached) return;
  const onReplaced = globalThis.chrome?.tabs?.onReplaced;
  if (!onReplaced || typeof onReplaced.addListener !== 'function') return;
  onReplaced.addListener((addedTabId, removedTabId) => {
    void queueSessionGroupTabReplacementMigration(addedTabId, removedTabId);
  });
  sessionGroupTabReplacementListenerAttached = true;
}

async function queryTabsForDashboardWindow() {
  if (openTabsScope === 'all') {
    try {
      return await chrome.tabs.query({});
    } catch {
      return [];
    }
  }
  const currentWindowId = await getDashboardWindowIdForOpenTabs();
  if (currentWindowId == null) return chrome.tabs.query({});

  try {
    return await chrome.tabs.query({ windowId: currentWindowId });
  } catch {
    return chrome.tabs.query({});
  }
}

async function loadSessionGroups(openTabIds = []) {
  // Capture this at request time: a later failed/successful refresh must not
  // change whether this particular id list is safe to use for pruning.
  const mayPrune = hasAuthoritativeOpenTabsSnapshot;
  const snapshotTabIds = Array.isArray(openTabIds) ? openTabIds.slice() : [];

  return enqueueSessionGroupsMutation(async () => {
    const stored = await chrome.storage.local.get(SESSION_GROUPS_KEY);
    const nextState = normalizeSessionGroups(stored[SESSION_GROUPS_KEY]);
    const resolvedState = mayPrune
      ? pruneSessionGroups(nextState, snapshotTabIds)
      : nextState;
    sessionGroupsState = resolvedState;

    // A load with an untrusted snapshot is read-only. This preserves manual
    // groups across transient query failures during a sleep/discard action.
    if (mayPrune) {
      const rawStored = stored[SESSION_GROUPS_KEY];
      if (JSON.stringify(resolvedState) !== JSON.stringify(rawStored && typeof rawStored === 'object' ? rawStored : { groups: [], assignments: {} })) {
        await chrome.storage.local.set({ [SESSION_GROUPS_KEY]: resolvedState });
      }
    }
    return resolvedState;
  });
}

async function saveSessionGroups(nextState) {
  const normalizedState = normalizeSessionGroups(nextState);
  return enqueueSessionGroupsMutation(async () => {
    sessionGroupsState = normalizedState;
    await chrome.storage.local.set({ [SESSION_GROUPS_KEY]: sessionGroupsState });
    return sessionGroupsState;
  });
}

async function loadImportedChromeGroupMeta() {
  if (typeof normalizeChromeImportedGroupMeta !== 'function') {
    importedChromeGroupMeta = { entries: [] };
    return importedChromeGroupMeta;
  }
  const stored = await chrome.storage.local.get(IMPORTED_CHROME_GROUPS_KEY);
  importedChromeGroupMeta = normalizeChromeImportedGroupMeta(stored[IMPORTED_CHROME_GROUPS_KEY]);
  return importedChromeGroupMeta;
}

async function saveImportedChromeGroupMeta(nextMeta) {
  if (typeof normalizeChromeImportedGroupMeta !== 'function') {
    importedChromeGroupMeta = { entries: [] };
    return importedChromeGroupMeta;
  }
  importedChromeGroupMeta = normalizeChromeImportedGroupMeta(nextMeta);
  await chrome.storage.local.set({ [IMPORTED_CHROME_GROUPS_KEY]: importedChromeGroupMeta });
  return importedChromeGroupMeta;
}

async function saveChromeTabGroupsDebug(snapshot) {
  await chrome.storage.local.set({
    [CHROME_TAB_GROUPS_DEBUG_KEY]: {
      ...snapshot,
      updatedAt: new Date().toISOString(),
    },
  });
}

function suppressChromeTabGroupsImport(durationMs = 1200) {
  suppressChromeTabGroupsImportUntil = Math.max(
    suppressChromeTabGroupsImportUntil,
    Date.now() + Math.max(0, Number(durationMs) || 0)
  );
  if (chromeTabGroupsImportTimer) {
    clearTimeout(chromeTabGroupsImportTimer);
    chromeTabGroupsImportTimer = null;
  }
}

function isChromeTabGroupsImportSuppressed() {
  return Date.now() < suppressChromeTabGroupsImportUntil;
}

function disableEntryAnimations() {
  if (entryAnimationsTimer) {
    clearTimeout(entryAnimationsTimer);
    entryAnimationsTimer = null;
  }
  document.body.classList.remove(ENTRY_ANIMATIONS_CLASS);
}

function primeEntryAnimations(durationMs = 1200) {
  if (!document.body) return;
  document.body.classList.add(ENTRY_ANIMATIONS_CLASS);
  if (entryAnimationsTimer) clearTimeout(entryAnimationsTimer);
  entryAnimationsTimer = setTimeout(() => {
    document.body.classList.remove(ENTRY_ANIMATIONS_CLASS);
    entryAnimationsTimer = null;
  }, Math.max(0, Number(durationMs) || 0));
}

async function syncChromeTabGroupsWithoutImportEcho() {
  if (typeof syncChromeTabGroups !== 'function') return;
  suppressChromeTabGroupsImport();
  await syncChromeTabGroups(getChromeSyncGroups(domainGroups));
}

function disableChromeTabGroupsImportModeForLocalEdits() {
  if (!chromeTabGroupsEnabled) return;
  if (typeof setImportMode === 'function') setImportMode(false);
}

function shouldImportChromeGroupsIntoSessionState() {
  // Retired: native Chrome groups are recognized live as first-class cards
  // (queryUserChromeGroups) instead of being imported into session state,
  // which would mark them managed and hide the cards. Keeping the function
  // lets the toggle/refresh wiring short-circuit cleanly.
  return false;
}

function ensureChromeTabGroupsSubscription() {
  if (typeof subscribeToChromeTabGroupChanges !== 'function') {
    if (chromeTabGroupsImportTimer) {
      clearTimeout(chromeTabGroupsImportTimer);
      chromeTabGroupsImportTimer = null;
    }
    if (chromeTabGroupsUnsubscribe) {
      chromeTabGroupsUnsubscribe();
      chromeTabGroupsUnsubscribe = null;
    }
    return;
  }

  if (chromeTabGroupsUnsubscribe) return;
  chromeTabGroupsUnsubscribe = subscribeToChromeTabGroupChanges((event = {}) => {
    tabPreviewChromeGroupCache.clear();
    // C14: a tab dragged into a native group OUTSIDE the dashboard (browser
    // strip drag, another window's new-tab page, context menu) leaves a stale
    // manual-group assignment behind. When the event carries a tab that now
    // belongs to a native group, drop it from the manual session groups so the
    // next render cannot show it in two cards.
    const eventTab = event?.tab;
    const eventGroupId = eventTab?.groupId ?? event?.changeInfo?.groupId ?? event?.attachInfo?.groupId ?? -1;
    // tabs.onAttached carries tabId + attachInfo (no tab object and no
    // groupId): resolve the raw id against the live tab once so cross-window
    // attach-to-group is cleaned too. Guard the lookup for that event source
    // explicitly — attachInfo has no groupId, so a groupId-only guard makes
    // the whole path unreachable.
    const rawTabId = eventTab?.id != null ? Number(eventTab.id) : (event?.tabId != null ? Number(event.tabId) : null);
    const isAttachEvent = event?.source === 'tabs.onAttached';
    const resolveCleanup = async (tabId) => {
      if (tabId == null) return;
      let liveGroupId = Number(eventGroupId);
      if (eventTab?.id == null) {
        try {
          const live = await chrome.tabs.get(tabId);
          liveGroupId = live?.groupId != null ? Number(live.groupId) : -1;
        } catch { liveGroupId = -1; }
      }
      if (Number(liveGroupId) < 0) return;
      const currentAssignment = sessionGroupsState?.assignments?.[String(tabId)];
      if (!currentAssignment) return;
      let nextState = clearTabsFromSessionGroups(sessionGroupsState, [tabId]);
      nextState = pruneSessionGroups(nextState, getOpenTabIdsForSessionPruning());
      // saveSessionGroups already normalizes and assigns sessionGroupsState;
      // do NOT write the raw nextState back in a .then (it could clobber the
      // normalized shape or a newer state under race).
      void saveSessionGroups(nextState);
    };
    if (rawTabId != null && (Number(eventGroupId) >= 0 || isAttachEvent)) {
      void resolveCleanup(rawTabId);
    }

    // Live card recognition is a pure read — never gate it on the push/import
    // suppression windows (those exist to stop sync echo). Browser group
    // changes re-render the cards even when the sync toggle is off.
    if (Date.now() >= (window.__suppressAutoRefreshUntil || 0)) {
      if (window.__chromeGroupCardRefreshTimer) clearTimeout(window.__chromeGroupCardRefreshTimer);
      window.__chromeGroupCardRefreshTimer = setTimeout(() => {
        window.__chromeGroupCardRefreshTimer = null;
        void renderDashboard();
      }, 200);
    }
    // Push/import side stays gated by the toggle and the echo windows.
    if (chromeTabGroupsEnabled && !isChromeTabGroupsImportSuppressed()) {
      scheduleChromeTabGroupsImport();
    }
  });
}

async function importChromeNativeGroupsIntoSessionGroups() {
  if (!chromeTabGroupsEnabled ||
      typeof reconcileChromeTabGroupImports !== 'function' ||
      typeof queryExistingChromeGroups !== 'function') {
    await saveChromeTabGroupsDebug({
      stage: 'import-skipped',
      enabled: chromeTabGroupsEnabled,
      hasReconcile: typeof reconcileChromeTabGroupImports === 'function',
      hasQuery: typeof queryExistingChromeGroups === 'function',
    });
    return 0;
  }

  const chromeGroups = await queryExistingChromeGroups();
  const nativeGroups = [];

  for (const chromeGroup of chromeGroups) {
    const groupedTabs = await chrome.tabs.query({ groupId: chromeGroup.id }).catch(() => []);
    const tabIds = groupedTabs.map(tab => tab.id).filter(tabId => tabId != null);
    if (!tabIds.length) continue;
    nativeGroups.push({
      chromeGroupId: chromeGroup.id,
      windowId: chromeGroup.windowId != null ? chromeGroup.windowId : (groupedTabs[0]?.windowId ?? 0),
      title: chromeGroup.title || 'Group',
      color: chromeGroup.color || 'grey',
      tabIds,
    });
  }

  const result = reconcileChromeTabGroupImports({
    currentState: sessionGroupsState,
    importedMeta: importedChromeGroupMeta,
    nativeGroups,
  });

  await saveSessionGroups(result.state);
  await saveImportedChromeGroupMeta(result.importedMeta);
  if (typeof populateChromeGroupMap === 'function') {
    await populateChromeGroupMap(result.mappings);
  }
  await saveChromeTabGroupsDebug({
    stage: 'import-finished',
    chromeGroupCount: chromeGroups.length,
    importedNativeGroupCount: nativeGroups.length,
    sessionGroupCount: result.state.groups.length,
    assignmentCount: Object.keys(result.state.assignments).length,
    importedMetaCount: result.importedMeta.entries.length,
    chromeGroupTitles: chromeGroups.map(group => group?.title || '(untitled)'),
    nativeGroups,
  });
  return nativeGroups.length;
}

function scheduleChromeTabGroupsImport() {
  if (!chromeTabGroupsEnabled) return;
  if (chromeTabGroupsImportTimer) clearTimeout(chromeTabGroupsImportTimer);
  chromeTabGroupsImportTimer = setTimeout(async () => {
    chromeTabGroupsImportTimer = null;
    if (chromeTabGroupsImportInFlight) {
      scheduleChromeTabGroupsImport();
      return;
    }

    // The import pipeline is retired; do not pay for fetch/load/storage work
    // on every Chrome group event just to discover that (C17).
    if (!shouldImportChromeGroupsIntoSessionState()) {
      disableChromeTabGroupsImportModeForLocalEdits();
      return;
    }

    chromeTabGroupsImportInFlight = true;
    try {
      await fetchOpenTabs();
      const realTabs = getRealTabs();
      await loadSessionGroups(getOpenTabIdsForSessionPruning());
      await loadImportedChromeGroupMeta();
      if (!shouldImportChromeGroupsIntoSessionState()) {
        disableChromeTabGroupsImportModeForLocalEdits();
        return;
      }
      const importedCount = await importChromeNativeGroupsIntoSessionGroups();
      if (typeof setImportMode === 'function') setImportMode(importedCount > 0);
      disableChromeTabGroupsImportModeForLocalEdits();
      window.__suppressAutoRefreshUntil = Date.now() + 2000;
      await renderDashboard();
      if (window.__tabRefreshTimeout) {
        clearTimeout(window.__tabRefreshTimeout);
        window.__tabRefreshTimeout = null;
      }
      window.__suppressAutoRefreshUntil = 0;
    } finally {
      chromeTabGroupsImportInFlight = false;
    }
  }, 120);
}

async function applyChromeTabGroupsToggle(nextEnabled) {
  const enable = Boolean(nextEnabled);
  await saveChromeTabGroupsSetting(enable);
  chromeTabGroupsEnabled = enable;

  await fetchOpenTabs();
  const realTabs = getRealTabs();
  await loadSessionGroups(getOpenTabIdsForSessionPruning());
  await loadImportedChromeGroupMeta();

  let importedCount = 0;
  if (enable && shouldImportChromeGroupsIntoSessionState()) {
    importedCount = await importChromeNativeGroupsIntoSessionGroups();
  } else if (!enable && typeof reconcileChromeTabGroupImports === 'function') {
    // The import pipeline is retired: importedChromeGroupMeta entries are
    // historical records, and the session groups they point to are now
    // ordinary manual groups the user may still be using. Turning the toggle
    // off must not delete those groups — only clear the stale metadata.
    const cleared = reconcileChromeTabGroupImports({
      currentState: sessionGroupsState,
      importedMeta: importedChromeGroupMeta,
      nativeGroups: [],
    });
    await saveImportedChromeGroupMeta(cleared.importedMeta);
  }

  // When the user turns the Chrome-group sync toggle off, also tear down the
  // dashboard-managed mirror groups instead of leaving them hidden and
  // unmanageable (C16). syncChromeTabGroups sees cachedEnabled=false and calls
  // removeAllChromeGroups().
  if (!enable) {
    await syncChromeTabGroupsWithoutImportEcho();
  }

  ensureChromeTabGroupsSubscription();
  if (typeof setImportMode === 'function') setImportMode(importedCount > 0);
  disableChromeTabGroupsImportModeForLocalEdits();
  window.__suppressAutoRefreshUntil = Date.now() + 2000;
  await renderDashboard();
  if (window.__tabRefreshTimeout) {
    clearTimeout(window.__tabRefreshTimeout);
    window.__tabRefreshTimeout = null;
  }
  window.__suppressAutoRefreshUntil = 0;
  showToast(enable
    ? (runtimeT ? runtimeT('toastChromeTabGroupsOn') : 'Chrome tab groups on')
    : (runtimeT ? runtimeT('toastChromeTabGroupsOff') : 'Chrome tab groups off'));
}

async function loadGroupOrder() {
  const stored = await chrome.storage.local.get(GROUP_ORDER_KEY);
  groupOrderState = normalizeGroupOrderState(stored[GROUP_ORDER_KEY]);
  // Chrome-group card keys are session-local and must never live in the
  // durable card order. Clean any residue written before the filter was
  // centralized here (C23).
  const chromeKey = /^__chrome_group__:/;
  const cleanSessionOrder = (groupOrderState.sessionOrder || []).filter(key => !chromeKey.test(String(key)));
  const cleanPinnedOrder = (groupOrderState.pinnedOrder || []).filter(key => !chromeKey.test(String(key)));
  if (cleanSessionOrder.length !== (groupOrderState.sessionOrder || []).length ||
      cleanPinnedOrder.length !== (groupOrderState.pinnedOrder || []).length) {
    groupOrderState = normalizeGroupOrderState({
      ...groupOrderState,
      sessionOrder: cleanSessionOrder,
      pinnedOrder: cleanPinnedOrder,
    });
    await chrome.storage.local.set({ [GROUP_ORDER_KEY]: groupOrderState });
  }
  return groupOrderState;
}

async function saveGroupOrder(nextState) {
  const chromeKey = /^__chrome_group__:/;
  const cleanSessionOrder = (nextState?.sessionOrder || []).map(String).filter(key => key && !chromeKey.test(key));
  const cleanPinnedOrder = (nextState?.pinnedOrder || []).map(String).filter(key => key && !chromeKey.test(key));
  groupOrderState = normalizeGroupOrderState({
    ...nextState,
    sessionOrder: cleanSessionOrder,
    pinnedOrder: cleanPinnedOrder,
  });
  await chrome.storage.local.set({ [GROUP_ORDER_KEY]: groupOrderState });
  return groupOrderState;
}

function updateGroupNavButtonIcon(groupKey) {
  const group = domainGroups.find(item => String(item.domain) === String(groupKey));
  const button = document.querySelector(`.group-nav-button[data-group-id="${CSS.escape(String(groupKey))}"]`);
  if (!group || !button || !runtimeGetGroupIcon) return;

  const label = group.domain === '__landing-pages__' ? (runtimeT ? runtimeT('homepagesLabel') : 'Homepages') : (group.label || friendlyDomain(group.domain));
  const orderedGroup = {
    ...group,
    tabs: getOrderedUniqueTabsForGroup(group),
  };
  const iconData = runtimeGetGroupIcon(orderedGroup, label, 32);
  const img = button.querySelector('.group-nav-icon');
  const fallback = button.querySelector('.group-nav-fallback');

  if (img && iconData.src) {
    img.src = iconData.src;
    if (typeof runtimeSetImageFallbackAttributes === 'function') {
      runtimeSetImageFallbackAttributes(img, iconData.fallbackSources || iconData.fallbackSrc);
    }
    img.style.display = '';
    if (fallback) {
      fallback.textContent = iconData.fallbackLabel;
      fallback.style.display = 'none';
    }
    return;
  }

  if (img) img.style.display = 'none';
  if (fallback) {
    fallback.textContent = iconData.fallbackLabel;
    fallback.style.display = '';
  }
}

function animatePageChipItems(listEl, previousRects) {
  listEl?.querySelectorAll('[data-chip-sort-id]').forEach(item => {
    if (item.classList.contains('is-dragging')) return;

    const key = item.dataset.chipSortId || '';
    const previousRect = previousRects.get(key);
    if (!previousRect) return;

    const nextRect = item.getBoundingClientRect();
    const deltaX = previousRect.left - nextRect.left;
    const deltaY = previousRect.top - nextRect.top;
    if (!deltaX && !deltaY) return;

    item.style.transition = 'none';
    item.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
    requestAnimationFrame(() => {
      item.style.transition = 'transform 0.16s ease';
      item.style.transform = '';
    });
  });
}

function syncGroupOrderState(orderKeys) {
  // A reorder applies to the whole strip: both the session and pinned orders
  // follow the new key order, and pinning is disabled so a pinned subset
  // cannot retain a stale order after the reorder.
  groupOrderState = normalizeGroupOrderState({
    ...groupOrderState,
    sessionOrder: orderKeys,
    pinnedOrder: orderKeys,
    pinEnabled: false,
  });
  return groupOrderState;
}

function getStableGroupId(groupKey) {
  return 'domain-' + String(groupKey).replace(/[^a-z0-9]/g, '-');
}

function getTabIdValue(tabId) {
  const id = Number(tabId);
  return Number.isFinite(id) ? id : null;
}

async function getCurrentWindowId() {
  const currentWindow = await chrome.windows.getCurrent();
  return currentWindow?.id;
}

async function getDashboardWindowIdForOpenTabs() {
  const currentTab = await resolveCurrentDashboardTab();
  if (currentTab?.windowId != null) {
    currentDashboardWindowId = currentTab.windowId;
    return currentDashboardWindowId;
  }

  try {
    currentDashboardWindowId = await getCurrentWindowId();
  } catch {
    currentDashboardWindowId = null;
  }
  return currentDashboardWindowId;
}

function getTabCanonicalUrl(tab) {
  return runtimeGetCanonicalTabUrl ? runtimeGetCanonicalTabUrl(tab?.url || '') : String(tab?.url || '');
}

function getTabsByIds(tabIds = [], tabs = openTabs) {
  const selectedIds = new Set((tabIds || []).map(String).filter(Boolean));
  return (Array.isArray(tabs) ? tabs : []).filter(tab => selectedIds.has(String(tab?.id)));
}

function getPageChipTabIdMap() {
  const map = new Map();
  document.querySelectorAll('.page-chip[data-chip-sort-id]').forEach(row => {
    const chipId = String(row.dataset.chipSortId || '');
    const tabId = Number(row.dataset.tabId);
    if (chipId && Number.isFinite(tabId)) map.set(chipId, tabId);
  });
  return map;
}

function getSelectedBatchTabIds() {
  const collected = collectMovingTabIds([...selectedPageChipIds], '');
  return [...new Set(collected.tabIds.map(Number).filter(Number.isFinite))];
}

async function refreshTabData() {
  await fetchOpenTabs();
  await loadSessionGroups(getOpenTabIdsForSessionPruning());
}

async function runWithSuppressedRefresh(task) {
  window.__suppressAutoRefreshUntil = Date.now() + 2000;
  try {
    return await task();
  } finally {
    window.__suppressAutoRefreshUntil = 0;
  }
}

function beginBatchAction() {
  window.__suppressAutoRefreshUntil = Date.now() + 2000;
}

async function finishBatchAction({ clearSelection = false, keptChipIds = null } = {}) {
  if (clearSelection) {
    selectedPageChipIds.clear();
    pageChipSelectionAnchorId = '';
  } else if (keptChipIds) {
    selectedPageChipIds = new Set(keptChipIds);
    pageChipSelectionAnchorId = '';
  }
  // Sync the selection UI immediately (batch bar/highlight), then render.
  // The finally guarantees the refresh-suppression window is always closed,
  // even when renderDashboard rejects.
  refreshPageChipSelectionClasses();
  try {
    await renderDashboard();
    updateBackToTopVisibility();
  } finally {
    window.__suppressAutoRefreshUntil = 0;
  }
}

async function closeTabsSafely(tabIds, { playSound = true } = {}) {
  let closedCount = 0;
  const closedTabIds = new Set();
  if (tabIds.length) {
    const allTabs = await queryTabsForDashboardWindow();
    const safeToClose = ensureWindowsKeepLastTab(allTabs, tabIds);
    // Close in parallel so large batch operations do not degrade to N serial
    // Chrome API round-trips; individual failures are still isolated.
    const results = await Promise.allSettled(safeToClose.map(tabId => chrome.tabs.remove(tabId)));
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        closedCount += 1;
        closedTabIds.add(Number(safeToClose[index]));
      }
      // Rejected tabs may already be gone; if they are still open, the
      // re-render and selection-preservation paths keep them visible/selected.
    });
    if (closedCount > 0 && playSound) playCloseSound();
  }
  return { closedCount, closedTabIds };
}

async function closeTabsByUrlsSafely(urls, { exact = false, playSound = true } = {}) {
  if (!urls || urls.length === 0) return { closedCount: 0, closedTabIds: new Set() };

  const allTabs = await queryTabsForDashboardWindow();
  let matched = [];

  if (exact) {
    const urlSet = new Set(urls.map(url => runtimeGetCanonicalTabUrl ? runtimeGetCanonicalTabUrl(url) : url));
    matched = allTabs.filter(t => urlSet.has(getTabCanonicalUrl(t))).map(t => t.id);
  } else {
    // Separate file:// URLs (exact match) from regular URLs (hostname match).
    const targetHostnames = [];
    const exactUrls = new Set();
    for (const u of urls) {
      const canonicalUrl = runtimeGetCanonicalTabUrl ? runtimeGetCanonicalTabUrl(u) : u;
      if (canonicalUrl.startsWith('file://')) {
        exactUrls.add(canonicalUrl);
      } else {
        try { targetHostnames.push(new URL(canonicalUrl).hostname); }
        catch { /* skip unparseable */ }
      }
    }
    matched = allTabs
      .filter(tab => {
        const tabUrl = getTabCanonicalUrl(tab);
        if (tabUrl.startsWith('file://') && exactUrls.has(tabUrl)) return true;
        try {
          const tabHostname = new URL(tabUrl).hostname;
          return tabHostname && targetHostnames.includes(tabHostname);
        } catch { return false; }
      })
      .map(tab => tab.id);
  }

  return closeTabsSafely(matched, { playSound });
}

async function closeDuplicatesByUrls(urls, { keepOne = true, playSound = true } = {}) {
  if (!urls || urls.length === 0) return { closedCount: 0, closedTabIds: new Set() };
  const allTabs = await queryTabsForDashboardWindow();
  const toClose = [];

  for (const url of urls) {
    const targetUrl = runtimeGetCanonicalTabUrl ? runtimeGetCanonicalTabUrl(url) : url;
    const matching = allTabs.filter(t => getTabCanonicalUrl(t) === targetUrl);
    if (keepOne) {
      const keep = matching.find(t => t.active) || matching[0];
      for (const tab of matching) {
        if (tab.id !== keep.id) toClose.push(tab.id);
      }
    } else {
      for (const tab of matching) toClose.push(tab.id);
    }
  }

  return closeTabsSafely(toClose, { playSound });
}

async function closeDuplicatesInSelection(tabIds, { playSound = true } = {}) {
  const selectedTabs = getTabsByIds(tabIds);
  const byUrl = new Map();
  for (const tab of selectedTabs) {
    const url = getTabCanonicalUrl(tab);
    if (!url) continue;
    if (!byUrl.has(url)) byUrl.set(url, []);
    byUrl.get(url).push(tab);
  }
  const toClose = [];
  for (const tabs of byUrl.values()) {
    if (tabs.length < 2) continue;
    const keep = tabs.find(t => t.active) || tabs[0];
    for (const tab of tabs) {
      if (tab.id !== keep.id) toClose.push(tab.id);
    }
  }
  return closeTabsSafely(toClose, { playSound });
}

// Saving a session persists first and then closes its source tabs. Preserve
// that durable snapshot even if the best-effort close phase cannot obtain a
// fresh tab snapshot, and expose only the ids Chrome actually closed.
async function closeSavedSessionSourceTabs(tabIds = []) {
  try {
    const result = await closeTabsSafely(tabIds, { playSound: false });
    return {
      closedCount: result?.closedCount || 0,
      closedTabIds: result?.closedTabIds || new Set(),
      closeError: false,
    };
  } catch (error) {
    console.warn('[tab-harbor] Saved-session source tabs could not be closed:', error);
    return { closedCount: 0, closedTabIds: new Set(), closeError: true };
  }
}

async function mergeTabsIntoChromeGroup(tabIds, { title, color }) {
  // The write is muted so the dashboard's own group event cannot echo.
  if (typeof muteChromeGroupEvents === 'function') muteChromeGroupEvents();
  const { groupId, mergedTabIds } = await groupTabsWithStaleRetry(tabIds);
  // `title` may be a function (mergedIds) => label: count-based labels must
  // use the ACTUAL merged ids — stale ids dropped by groupTabsWithStaleRetry
  // would otherwise inflate the count in the group title.
  const label = typeof title === 'function' ? title(mergedTabIds) : title;
  // The group is already created at this point. A rename/color failure must
  // not be reported as "could not create the group" — the caller needs to
  // know the side effect happened so it can still clean up (C5).
  let updated = true;
  try {
    await chrome.tabGroups.update(groupId, { title: label, color });
  } catch (err) {
    updated = false;
    console.warn('[tab-harbor] mergeTabsIntoChromeGroup: group created but update failed:', err);
  }
  return { groupId, updated, mergedTabIds };
}

async function sleepTabsByIds(tabIds, { skipActive = true } = {}) {
  let discarded = 0;
  let failed = 0;
  let skippedActive = 0;
  let stale = 0;
  const resultsByTabId = new Map();

  const tasks = (tabIds || []).map(async (rawTabId) => {
    const tabId = Number(rawTabId);
    if (!Number.isFinite(tabId)) return { tabId: null, status: 'stale' };

    let liveTab = null;
    try { liveTab = await chrome.tabs.get(tabId); } catch { liveTab = null; }
    if (!liveTab) return { tabId, status: 'stale' };
    if (skipActive && liveTab?.active) return { tabId, status: 'skipped-active' };
    // Keep the exact manual membership briefly in case Chrome replaces this
    // tab while the discard event is being delivered.
    rememberSleepTabReplacementFallback(tabId);
    const ok = await discardTab(tabId);
    return { tabId, status: ok ? 'discarded' : 'failed' };
  });

  const settled = await Promise.all(tasks);
  for (const result of settled) {
    if (result.status === 'discarded') discarded += 1;
    else if (result.status === 'failed') failed += 1;
    else if (result.status === 'skipped-active') skippedActive += 1;
    else if (result.status === 'stale') stale += 1;
    if (result.tabId != null) resultsByTabId.set(result.tabId, { status: result.status });
  }

  return { discarded, failed, skippedActive, stale, resultsByTabId };
}

async function openSessionPickerForTabs(tabIds, source) {
  const normalizedTabIds = (tabIds || []).map(String).filter(Boolean);
  if (!normalizedTabIds.length) return;
  await openTabSessionPicker({
    source,
    initialTabIds: normalizedTabIds,
    scopeTabIds: normalizedTabIds,
  });
}

function getTabGroupLookup(groups = domainGroups) {
  const lookup = new Map();
  for (const group of Array.isArray(groups) ? groups : []) {
    const groupEntry = {
      key: String(group?.domain || ''),
      label: getGroupDisplayLabel(group),
      manualGroupId: String(group?.manualGroupId || ''),
      chromeGroupColor: String(group?.chromeGroupColor || ''),
    };
    for (const tab of Array.isArray(group?.tabs) ? group.tabs : []) {
      if (tab?.id != null) lookup.set(String(tab.id), groupEntry);
      if (tab?.url) lookup.set(String(tab.url), groupEntry);
    }
  }
  return lookup;
}

async function refreshTabSessionModel() {
  await fetchOpenTabs();
  const realTabs = getRealTabs();
  await loadSessionGroups(getOpenTabIdsForSessionPruning());
  await loadGroupOrder();
  await loadGroupLabelOverrides();
  await buildDomainGroups(realTabs);
  return realTabs;
}

async function saveTabsAsSession(tabs, selectedTabIds, source = 'manual', name = '', { closeSources = true } = {}) {
  if (!runtimeBuildSessionSnapshot || !runtimeAddSavedTabSession) {
    throw new Error('Session storage is unavailable');
  }

  const selectedIds = new Set((selectedTabIds || []).map(String).filter(Boolean));
  const snapshot = runtimeBuildSessionSnapshot({
    tabs,
    groupLookup: getTabGroupLookup(),
    selectedTabIds: [...selectedIds],
    source,
    name,
    now: new Date().toISOString(),
  });

  const savedSessions = await runtimeAddSavedTabSession(snapshot);
  const tabIdsToClose = (Array.isArray(tabs) ? tabs : [])
    .filter(tab => selectedIds.has(String(tab?.id)) && (runtimeIsRestorableTabUrl ? runtimeIsRestorableTabUrl(tab?.url || '') : true))
    .map(tab => getTabIdValue(tab?.id))
    .filter(Number.isFinite);

  const closeResult = closeSources
    ? await closeSavedSessionSourceTabs(tabIdsToClose)
    : { closedCount: 0, closedTabIds: [], closeError: null };

  await renderDashboard();

  return {
    session: snapshot,
    sessions: savedSessions,
    closedCount: closeResult.closedCount,
    closedTabIds: [...closeResult.closedTabIds],
    closeError: closeResult.closeError,
  };
}

function getWorkspaceDefaultName() {
  const stamp = new Date().toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const base = runtimeT ? runtimeT('workspaceDefaultName') : 'Workspace';
  return `${base} · ${stamp}`;
}

async function saveCurrentWindowAsWorkspace() {
  const realTabs = await refreshTabSessionModel();
  const currentWindowId = (await getDashboardWindowIdForOpenTabs()) ?? (await getCurrentWindowId());
  const windowTabs = currentWindowId != null
    ? realTabs.filter(tab => tab.windowId === currentWindowId)
    : realTabs;
  if (!windowTabs.length) {
    showToast(runtimeT ? runtimeT('workspaceEmpty') : 'No tabs to save');
    return null;
  }
  const result = await saveTabsAsSession(
    windowTabs,
    windowTabs.map(tab => String(tab.id)),
    'workspace',
    getWorkspaceDefaultName(),
    { closeSources: false }
  );
  if (typeof renderReadingListPanel === 'function') await renderReadingListPanel();
  showToast(runtimeT
    ? runtimeT('toastWorkspaceSaved', { count: windowTabs.length })
    : `Saved workspace (${windowTabs.length} tabs)`);
  return result;
}

async function saveCurrentWindowTabSession() {
  const realTabs = await refreshTabSessionModel();
  const currentWindowId = (await getDashboardWindowIdForOpenTabs()) ?? (await getCurrentWindowId());
  const windowTabs = currentWindowId != null
    ? realTabs.filter(tab => tab.windowId === currentWindowId)
    : realTabs;
  const result = await saveTabsAsSession(
    windowTabs,
    windowTabs.map(tab => String(tab.id)),
    'current-window'
  );
  return result;
}

async function saveSelectedTabSession(tabIds = [], source = 'selected', name = '') {
  const realTabs = await refreshTabSessionModel();
  const selectedTabs = getTabsByIds(tabIds, realTabs);
  const result = await saveTabsAsSession(selectedTabs, tabIds, source, name);
  return result;
}

async function appendTabsToExistingSavedSession(sessionId, tabIds = []) {
  if (!runtimeBuildSessionSnapshot || !runtimeAppendSavedTabSessionTabs) {
    throw new Error('Session storage is unavailable');
  }

  const realTabs = await refreshTabSessionModel();
  const selectedTabs = getTabsByIds(tabIds, realTabs);
  const selectedIds = new Set((tabIds || []).map(String).filter(Boolean));
  const snapshot = runtimeBuildSessionSnapshot({
    tabs: selectedTabs,
    groupLookup: getTabGroupLookup(),
    selectedTabIds: [...selectedIds],
    source: 'append-existing',
    now: new Date().toISOString(),
  });

  const result = await runtimeAppendSavedTabSessionTabs(sessionId, snapshot.tabs, {
    skipDuplicateUrls: true,
  });
  const tabIdsToClose = selectedTabs
    .filter(tab => selectedIds.has(String(tab?.id)) && (runtimeIsRestorableTabUrl ? runtimeIsRestorableTabUrl(tab?.url || '') : true))
    .map(tab => getTabIdValue(tab?.id))
    .filter(Number.isFinite);

  const closeResult = await closeSavedSessionSourceTabs(tabIdsToClose);

  return {
    ...result,
    selectedCount: snapshot.tabs.length,
    closedCount: closeResult.closedCount,
    closedTabIds: [...closeResult.closedTabIds],
    closeError: closeResult.closeError,
  };
}

async function replaceTabsInExistingSavedSession(sessionId, tabIds = []) {
  if (!runtimeBuildSessionSnapshot || !runtimeUpdateSavedTabSessionTabs) {
    throw new Error('Session storage is unavailable');
  }

  const realTabs = await refreshTabSessionModel();
  const selectedTabs = getTabsByIds(tabIds, realTabs);
  const selectedIds = new Set((tabIds || []).map(String).filter(Boolean));
  const snapshot = runtimeBuildSessionSnapshot({
    tabs: selectedTabs,
    groupLookup: getTabGroupLookup(),
    selectedTabIds: [...selectedIds],
    source: 'replace-existing',
    now: new Date().toISOString(),
  });

  const sessions = await runtimeUpdateSavedTabSessionTabs(sessionId, snapshot.tabs);
  const tabIdsToClose = selectedTabs
    .filter(tab => selectedIds.has(String(tab?.id)) && (runtimeIsRestorableTabUrl ? runtimeIsRestorableTabUrl(tab?.url || '') : true))
    .map(tab => getTabIdValue(tab?.id))
    .filter(Number.isFinite);
  const closeResult = await closeSavedSessionSourceTabs(tabIdsToClose);

  return {
    sessions,
    session: sessions.find(session => String(session?.id || '') === String(sessionId || '')) || null,
    selectedCount: snapshot.tabs.length,
    closedCount: closeResult.closedCount,
    closedTabIds: [...closeResult.closedTabIds],
    closeError: closeResult.closeError,
  };
}

async function submitTodoEditor() {
  const editorState = getTodoEditorState ? getTodoEditorState() : {};
  const title = String(editorState.title || '').trim();
  const description = String(editorState.description || '').trim();

  if (!title) {
    setTodoEditorError(runtimeT ? runtimeT('todoTitleRequired') : 'Add a title before saving.');
    await renderDeferredColumn();
    focusTodoEditorTitle();
    return;
  }

  if (editorState.mode === 'edit') {
    if (!editorState.todoId) return;
    await updateTodoItem(editorState.todoId, { title, description });
    closeTodoEditor();
    showToast(runtimeT ? runtimeT('toastTodoUpdated') : 'Todo updated');
    await renderDeferredColumn();
    return;
  }

  await createTodoItem({ title, description });
  closeTodoEditor();
  drawerView = 'todos';
  todoDetailId = '';
  await renderDeferredColumn();
}

async function getTabSessionPickerContext({ includeAllVisibleWindows = false } = {}) {
  await refreshTabSessionModel();
  const currentWindowId = (await getDashboardWindowIdForOpenTabs()) ?? (await getCurrentWindowId());
  const limitToCurrentWindow = !includeAllVisibleWindows && openTabsScope !== 'all' && currentWindowId != null;
  const groups = domainGroups
    .map(group => ({
      key: String(group.domain),
      label: getGroupDisplayLabel(group),
      manualGroupId: String(group.manualGroupId || ''),
      tabs: getOrderedUniqueTabsForGroup(group)
        .filter(tab => !limitToCurrentWindow || tab.windowId === currentWindowId)
        .filter(tab => runtimeIsRestorableTabUrl ? runtimeIsRestorableTabUrl(tab.url || '') : true)
        .map(tab => ({
          id: tab.id,
          url: tab.url,
          rawUrl: tab.rawUrl || tab.url,
          title: tab.title || tab.url,
          favIconUrl: tab.favIconUrl || '',
          windowId: tab.windowId,
        })),
    }))
    .filter(group => group.tabs.length > 0);

  return { groups };
}

function getTabSessionPickerSelectedIds() {
  return [...new Set((tabSessionPickerState.selectedTabIds || []).map(String).filter(Boolean))];
}

function getTabSessionPickerAllIds(groups = []) {
  return [...new Set((Array.isArray(groups) ? groups : [])
    .flatMap(group => Array.isArray(group?.tabs) ? group.tabs : [])
    .map(tab => String(tab?.id || ''))
    .filter(Boolean))];
}

function getScopedTabSessionPickerGroups(groups = [], scopeTabIds = null) {
  if (!Array.isArray(scopeTabIds)) return Array.isArray(groups) ? groups : [];
  const scopeIds = new Set(scopeTabIds.map(id => String(id)).filter(Boolean));
  if (!scopeIds.size) return [];
  return (Array.isArray(groups) ? groups : [])
    .map(group => ({
      ...group,
      tabs: (Array.isArray(group?.tabs) ? group.tabs : [])
        .filter(tab => scopeIds.has(String(tab?.id || ''))),
    }))
    .filter(group => group.tabs.length > 0);
}

function getTabSessionPickerGroupIds(groupKey = '', groups = []) {
  const group = (Array.isArray(groups) ? groups : [])
    .find(item => String(item?.key || item?.domain || '') === String(groupKey || ''));
  return (group?.tabs || [])
    .map(tab => String(tab?.id || ''))
    .filter(Boolean);
}

function getSavedSessionOptionLabel(session = {}) {
  const tabCount = Array.isArray(session?.tabs) ? session.tabs.length : 0;
  const tabWord = runtimeT
    ? (tabCount === 1 ? runtimeT('tabsWordSingular') : runtimeT('tabsWordPlural'))
    : `tab${tabCount === 1 ? '' : 's'}`;
  return `${session.name || 'Saved tabs'} (${tabCount} ${tabWord})`;
}

async function openTabSessionPicker({
  source = 'current-window',
  initialTabIds = null,
  scopeTabIds = null,
} = {}) {
  const includeAllVisibleWindows = openTabsScope === 'all' || (Array.isArray(scopeTabIds) && scopeTabIds.length > 0);
  const context = await getTabSessionPickerContext({ includeAllVisibleWindows });
  const savedSessions = runtimeGetSavedTabSessions ? await runtimeGetSavedTabSessions() : [];
  const scopedGroups = getScopedTabSessionPickerGroups(context.groups, scopeTabIds);
  const allIds = getTabSessionPickerAllIds(scopedGroups);
  const allIdSet = new Set(allIds);
  const initialSelectedIds = Array.isArray(initialTabIds)
    ? [...new Set(initialTabIds.map(id => String(id)).filter(id => allIdSet.has(id)))]
    : allIds;
  tabSessionPickerState = {
    open: true,
    mode: ['existing', 'replace'].includes(tabSessionPickerState.mode) && savedSessions.length
      ? tabSessionPickerState.mode
      : 'new',
    source,
    selectedTabIds: initialSelectedIds,
    newSessionName: tabSessionPickerState.newSessionName || '',
    targetSessionId: tabSessionPickerState.targetSessionId || String(savedSessions[0]?.id || ''),
    alsoAddToReadingList: Boolean(tabSessionPickerState.alsoAddToReadingList),
    windowId: (await getDashboardWindowIdForOpenTabs()) ?? (await getCurrentWindowId()),
    groups: scopedGroups,
    savedSessions,
  };
  renderOpenTabsArea();
}

function closeTabSessionPicker() {
  tabSessionPickerState = {
    open: false,
    mode: 'new',
    source: 'current-window',
    selectedTabIds: [],
    newSessionName: '',
    targetSessionId: '',
    alsoAddToReadingList: false,
    windowId: null,
    groups: [],
    savedSessions: [],
  };
  renderOpenTabsArea();
}

function renderTabSessionPicker(groups = tabSessionPickerState.groups) {
  if (!tabSessionPickerState.open) return '';
  const pickerGroups = Array.isArray(groups) ? groups : [];
  const savedSessions = Array.isArray(tabSessionPickerState.savedSessions)
    ? tabSessionPickerState.savedSessions
    : [];
  const selectedIds = new Set(getTabSessionPickerSelectedIds());
  const selectedCount = selectedIds.size;
  const existingDisabled = savedSessions.length === 0;
  const mode = ['existing', 'replace'].includes(tabSessionPickerState.mode) && !existingDisabled ? tabSessionPickerState.mode : 'new';
  const targetSessionId = tabSessionPickerState.targetSessionId || String(savedSessions[0]?.id || '');
  const safeTargetSessionId = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(targetSessionId) : targetSessionId.replace(/"/g, '&quot;');
  const safeSelectLabel = runtimeEscapeHtmlAttribute
    ? runtimeEscapeHtmlAttribute(runtimeT ? runtimeT('sessionPickerTargetSessionLabel') : 'Target session')
    : 'Target session';
  const newSessionName = String(tabSessionPickerState.newSessionName || '');
  const safeNewSessionName = runtimeEscapeHtmlAttribute
    ? runtimeEscapeHtmlAttribute(newSessionName)
    : newSessionName.replace(/"/g, '&quot;');
  const namePlaceholder = runtimeT ? runtimeT('sessionPickerNewSessionNamePlaceholder') : 'Group title (optional)';
  const safeNamePlaceholder = runtimeEscapeHtmlAttribute
    ? runtimeEscapeHtmlAttribute(namePlaceholder)
    : namePlaceholder.replace(/"/g, '&quot;');
  const listHtml = pickerGroups.length
    ? pickerGroups.map(group => {
      const groupKey = String(group.key || group.domain || '');
      const safeGroupKey = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(groupKey) : groupKey.replace(/"/g, '&quot;');
      const tabs = Array.isArray(group.tabs)
        ? (group.key ? group.tabs : getOrderedUniqueTabsForGroup(group))
          .filter(tab => runtimeIsRestorableTabUrl ? runtimeIsRestorableTabUrl(tab.url || '') : true)
        : [];
      const groupIds = tabs.map(tab => String(tab?.id || '')).filter(Boolean);
      const checked = groupIds.length > 0 && groupIds.every(id => selectedIds.has(id));
      const rawGroupLabel = group.label || (group.domain ? getGroupDisplayLabel(group) : 'Group');
      const groupLabel = runtimeEscapeHtml ? runtimeEscapeHtml(rawGroupLabel) : rawGroupLabel;
      return `
        <section class="session-picker-group">
          <label class="session-picker-group-header">
            <input type="checkbox" data-action="toggle-session-picker-group" data-group-key="${safeGroupKey}"${checked ? ' checked' : ''}>
            <span class="session-picker-group-title">${groupLabel}</span>
            <span class="session-picker-group-count">${tabs.length}</span>
          </label>
          <div class="session-picker-tabs">
            ${tabs.map(tab => {
              const tabId = String(tab?.id || '');
              const safeTabId = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(tabId) : tabId.replace(/"/g, '&quot;');
              const safeTitle = runtimeEscapeHtml ? runtimeEscapeHtml(tab.title || tab.url || 'Tab') : tab.title || tab.url || 'Tab';
              const safeUrlText = runtimeEscapeHtml ? runtimeEscapeHtml(getTabCanonicalUrl(tab)) : getTabCanonicalUrl(tab);
              const iconData = runtimeGetIconSources ? runtimeGetIconSources(tab, 16) : { sources: [], hostname: '' };
              const faviconUrl = iconData.sources?.[0] || '';
              const fallbackUrl = iconData.sources?.[1] || '';
              const fallbackSrcset = iconData.sources?.length > 2
                ? (runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(JSON.stringify(iconData.sources.slice(2))) : JSON.stringify(iconData.sources.slice(2)).replace(/"/g, '&quot;'))
                : '';
              const fallbackLabel = runtimeGetFallbackLabel ? runtimeGetFallbackLabel(tab.title || tab.url || '', iconData.hostname || '') : '?';
              return `
                <label class="session-picker-tab-row">
                  <input type="checkbox" data-action="toggle-session-picker-tab" data-tab-id="${safeTabId}"${selectedIds.has(tabId) ? ' checked' : ''}>
                  <span class="session-picker-tab-title">
                    ${faviconUrl ? `<img src="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(faviconUrl) : faviconUrl}" alt="" data-fallback-src="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(fallbackUrl) : fallbackUrl}"${fallbackSrcset ? ` data-fallback-srcset="${fallbackSrcset}"` : ''}>` : ''}
                    <span class="inline-favicon-fallback"${faviconUrl ? ' style="display:none"' : ''}>${runtimeEscapeHtml ? runtimeEscapeHtml(fallbackLabel) : fallbackLabel}</span>
                    <span>${safeTitle}</span>
                  </span>
                  <span class="session-picker-tab-url">${safeUrlText}</span>
                </label>`;
            }).join('')}
          </div>
        </section>`;
    }).join('')
    : `<div class="session-picker-empty">${runtimeT ? runtimeT('sessionPickerEmpty') : 'No restorable tabs in this window.'}</div>`;

  return `
    <section class="session-picker" id="tabSessionPicker" aria-label="${runtimeT ? runtimeT('sessionPickerTitle') : 'Choose what to save'}">
      <div class="session-picker-header">
        <div>
          <div class="session-picker-title">${runtimeT ? runtimeT('sessionPickerTitle') : 'Choose what to save'}</div>
        </div>
        <button class="group-action-icon group-action-close" type="button" data-action="close-session-picker" aria-label="${runtimeT ? runtimeT('sessionPickerClose') : 'Close tab picker'}">
          ${ICONS.close}
        </button>
      </div>
      <div class="session-picker-list">${listHtml}</div>
      ${pickerGroups.length ? `
      <div class="session-picker-footer">
        <span class="session-picker-count">${runtimeT ? runtimeT('sessionPickerSelectedCount', { count: selectedCount }) : `${selectedCount} selected`}</span>
        <div class="session-picker-save-mode" role="group" aria-label="${runtimeT ? runtimeT('sessionPickerModeLabel') : 'Save mode'}">
          <button class="session-picker-mode-button${mode === 'new' ? ' is-active' : ''}" type="button" data-action="select-session-picker-mode" data-session-picker-mode="new" aria-pressed="${mode === 'new'}">${runtimeT ? runtimeT('sessionPickerNewSession') : 'New group'}</button>
          <button class="session-picker-mode-button${mode === 'existing' ? ' is-active' : ''}" type="button" data-action="select-session-picker-mode" data-session-picker-mode="existing" aria-pressed="${mode === 'existing'}"${existingDisabled ? ' disabled' : ''}>${runtimeT ? runtimeT('sessionPickerExistingSession') : 'Join existing group'}</button>
          <button class="session-picker-mode-button${mode === 'replace' ? ' is-active' : ''}" type="button" data-action="select-session-picker-mode" data-session-picker-mode="replace" aria-pressed="${mode === 'replace'}"${existingDisabled ? ' disabled' : ''}>${runtimeT ? runtimeT('sessionPickerReplaceSession') : 'Replace group'}</button>
        </div>
        <input class="session-picker-name-input" type="text" data-action="change-session-picker-new-name" value="${safeNewSessionName}" placeholder="${safeNamePlaceholder}" aria-label="${safeNamePlaceholder}"${mode === 'new' ? '' : ' hidden disabled'}>
        <select class="session-picker-target-select" data-action="change-session-picker-target" aria-label="${safeSelectLabel}"${['existing', 'replace'].includes(mode) && !existingDisabled ? '' : ' hidden disabled'}>
          ${savedSessions.length
            ? savedSessions.map(session => {
              const id = String(session?.id || '');
              const safeId = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(id) : id.replace(/"/g, '&quot;');
              const label = getSavedSessionOptionLabel(session);
              return `<option value="${safeId}"${id === targetSessionId ? ' selected' : ''}>${runtimeEscapeHtml ? runtimeEscapeHtml(label) : label}</option>`;
            }).join('')
            : `<option value="">${runtimeT ? runtimeT('sessionPickerNoSavedSessions') : 'No saved sessions yet'}</option>`}
        </select>
        <label class="session-picker-sync-toggle">
          <input type="checkbox" data-action="toggle-session-picker-sync-reading"${tabSessionPickerState.alsoAddToReadingList ? ' checked' : ''}>
          <span>${runtimeT ? runtimeT('sessionPickerAlsoSyncReading') : 'Also add to Chrome Reading List'}</span>
        </label>
        <button class="action-btn save-tabs" type="button" data-action="save-selected-session-tabs"${selectedCount ? '' : ' disabled'}>
          ${mode === 'replace'
            ? (runtimeT ? runtimeT('sessionPickerReplaceExisting') : 'Replace group')
            : mode === 'existing'
            ? (runtimeT ? runtimeT('sessionPickerAddToExisting') : 'Add to session')
            : (runtimeT ? runtimeT('sessionPickerSaveAndClose') : 'Save and close')}
        </button>
      </div>` : ''}
    </section>`;
}

async function syncTabsToChromeReadingList(tabs = []) {
  if (typeof addReadingListEntry !== 'function') return 0;
  let added = 0;
  for (const tab of Array.isArray(tabs) ? tabs : []) {
    if (!tab?.url) continue;
    try {
      const ok = await addReadingListEntry(tab.url, tab.title || '', { render: false });
      if (ok) added += 1;
    } catch { /* ignore individual entry errors */ }
  }
  return added;
}

async function submitTabSessionPicker() {
  const selectedIds = getTabSessionPickerSelectedIds();
  if (!selectedIds.length) {
    showToast(runtimeT ? runtimeT('toastNoSessionTabsSelected') : 'Select at least one tab');
    return;
  }

  const alsoSyncReading = Boolean(tabSessionPickerState.alsoAddToReadingList);
  const pickerMode = tabSessionPickerState.mode;
  const selectedIdSet = new Set(selectedIds);
  const selectedTabsForSync = (Array.isArray(tabSessionPickerState.groups) ? tabSessionPickerState.groups : [])
    .flatMap(group => Array.isArray(group?.tabs) ? group.tabs : [])
    .filter(tab => selectedIdSet.has(String(tab?.id || '')));

  try {
    if (pickerMode === 'existing' || pickerMode === 'replace') {
      const targetSessionId = tabSessionPickerState.targetSessionId || String(tabSessionPickerState.savedSessions?.[0]?.id || '');
      if (!targetSessionId) throw new Error('Session not found');
      const result = pickerMode === 'replace'
        ? await replaceTabsInExistingSavedSession(targetSessionId, selectedIds)
        : await appendTabsToExistingSavedSession(targetSessionId, selectedIds);
      tabSessionPickerState = {
        ...tabSessionPickerState,
        open: false,
        newSessionName: '',
      };
      if (alsoSyncReading) await syncTabsToChromeReadingList(selectedTabsForSync);
      await renderDashboard();
      if (typeof openDrawerToWatchlist === 'function') {
        await openDrawerToWatchlist({ highlightSessionId: targetSessionId });
      }
      const skipped = result?.skippedDuplicateCount || 0;
      const closedCount = result?.closedCount || 0;
      if (pickerMode === 'replace') {
        showToast(runtimeT
          ? runtimeT('toastSessionReplaced', { count: result?.selectedCount || 0, closedCount })
          : `Replaced group with ${result?.selectedCount || 0} tabs; closed ${closedCount} originals`);
      } else {
        showToast(runtimeT
          ? runtimeT('toastSessionTabsAdded', { count: result?.appendedCount || 0, closedCount, skipped })
          : `Added ${result?.appendedCount || 0} tabs; closed ${closedCount} originals${skipped ? `, skipped ${skipped} duplicates` : ''}`);
      }
      return;
    }

    const newSessionName = String(tabSessionPickerState.newSessionName || '').trim();
    const pickerSource = tabSessionPickerState.source || 'selected';
    tabSessionPickerState = {
      ...tabSessionPickerState,
      open: false,
      newSessionName: '',
    };
    const result = await saveSelectedTabSession(
      selectedIds,
      pickerSource,
      newSessionName
    );
    if (alsoSyncReading) {
      await syncTabsToChromeReadingList(result?.session?.tabs || selectedTabsForSync);
    }
    if (typeof openDrawerToWatchlist === 'function') {
      await openDrawerToWatchlist({ highlightSessionId: result?.session?.id || '' });
    }
    showToast(runtimeT
      ? runtimeT('toastSessionSaved', {
        count: result?.session?.tabs?.length || 0,
        closedCount: result?.closedCount || 0,
      })
      : `Saved ${result?.session?.tabs?.length || 0} tabs; closed ${result?.closedCount || 0} originals`);
  } catch (err) {
    console.error('[tab-harbor] Failed to save selected tabs:', err);
    showToast(runtimeT ? runtimeT('toastSessionActionFailed') : 'Could not update saved tabs');
  }
}

async function openSavedTabsInCurrentWindow(tabs = []) {
  const entries = (Array.isArray(tabs) ? tabs : []).map((tab, sourceIndex) => ({ tab, sourceIndex }));
  const [firstEntry, ...restEntries] = entries;
  const firstTab = firstEntry?.tab;
  if (!firstTab?.url) return { restoredTabs: [], windowId: null, backgroundTabDiscards: [] };

  const currentWindowId = (await getDashboardWindowIdForOpenTabs()) ?? (await getCurrentWindowId());
  const firstCreatedTab = currentWindowId != null
    ? await chrome.tabs.create({
      windowId: currentWindowId,
      url: firstTab.url,
      active: true,
    })
    : await chrome.tabs.create({
      url: firstTab.url,
      active: true,
    });
  const targetWindowId = firstCreatedTab?.windowId ?? currentWindowId ?? null;
  const restoredTabs = firstCreatedTab?.id != null
    ? [{ id: firstCreatedTab.id, url: firstTab.url, sourceIndex: firstEntry.sourceIndex, groupKey: firstTab.groupKey }]
    : [];
  // Queue the active first tab too. Chrome will reject it while it is active,
  // but once the user switches away the shared retry path can sleep it just
  // like every other restored tab.
  const backgroundTabDiscards = firstCreatedTab?.id != null
    ? [{ tabId: firstCreatedTab.id, url: firstTab.url }]
    : [];

  for (const { tab, sourceIndex } of restEntries) {
    const createdTab = await chrome.tabs.create({
      windowId: targetWindowId,
      url: tab.url,
      active: false,
    });
    if (createdTab?.id != null) {
      backgroundTabDiscards.push({ tabId: createdTab.id, url: tab.url });
    }
    restoredTabs.push({
      id: createdTab.id,
      url: tab.url,
      sourceIndex,
      groupKey: tab.groupKey,
    });
  }

  return { restoredTabs, windowId: targetWindowId, backgroundTabDiscards };
}

async function openSavedTabsInNewWindow(tabs = []) {
  const entries = (Array.isArray(tabs) ? tabs : []).map((tab, sourceIndex) => ({ tab, sourceIndex }));
  const [firstEntry, ...restEntries] = entries;
  const firstTab = firstEntry?.tab;
  if (!firstTab?.url) return { restoredTabs: [], windowId: null, backgroundTabDiscards: [] };

  const createdWindow = await chrome.windows.create({
    url: firstTab.url,
    focused: true,
  });
  const restoredTabs = [];
  const firstCreatedTab = Array.isArray(createdWindow?.tabs) ? createdWindow.tabs[0] : null;
  if (firstCreatedTab?.id != null) {
    restoredTabs.push({
      id: firstCreatedTab.id,
      url: firstTab.url,
      sourceIndex: firstEntry.sourceIndex,
      groupKey: firstTab.groupKey,
    });
  } else if (createdWindow?.id != null) {
    const createdWindowTabs = await chrome.tabs.query({ windowId: createdWindow.id });
    const queriedFirstTab = createdWindowTabs?.[0];
    if (queriedFirstTab?.id != null) {
      restoredTabs.push({
        id: queriedFirstTab.id,
        url: firstTab.url,
        sourceIndex: firstEntry.sourceIndex,
        groupKey: firstTab.groupKey,
      });
    }
  }
  // The first tab is active in the newly focused window, so it cannot be
  // discarded yet. Keep it in the same queue and sleep it after focus moves.
  const backgroundTabDiscards = firstCreatedTab?.id != null
    ? [{ tabId: firstCreatedTab.id, url: firstTab.url }]
    : [];

  for (const { tab, sourceIndex } of restEntries) {
    const createdTab = await chrome.tabs.create({
      windowId: createdWindow.id,
      url: tab.url,
      active: false,
    });
    if (createdTab?.id != null) {
      backgroundTabDiscards.push({ tabId: createdTab.id, url: tab.url });
    }
    restoredTabs.push({
      id: createdTab.id,
      url: tab.url,
      sourceIndex,
      groupKey: tab.groupKey,
    });
  }

  return { restoredTabs, windowId: createdWindow?.id ?? null, backgroundTabDiscards };
}

function scheduleRestoredSessionBackgroundDiscards(backgroundTabDiscards = []) {
  for (const item of Array.isArray(backgroundTabDiscards) ? backgroundTabDiscards : []) {
    if (item?.tabId != null) {
      discardRestoredTabAfterCommit(item.tabId, item.url);
    }
  }
}

async function restoreSavedTabToBrowser(tabUrl) {
  if (!tabUrl) return null;
  const restoreMode = runtimeGetSavedSessionRestoreMode ? runtimeGetSavedSessionRestoreMode() : 'new-window';
  if (restoreMode === 'current-window') {
    const opened = await openSavedTabsInCurrentWindow([{ url: tabUrl }]);
    scheduleRestoredSessionBackgroundDiscards(opened.backgroundTabDiscards);
    const { windowId } = opened;
    return { windowId, restoreMode };
  }
  const opened = await openSavedTabsInNewWindow([{ url: tabUrl }]);
  scheduleRestoredSessionBackgroundDiscards(opened.backgroundTabDiscards);
  const { windowId } = opened;
  return { windowId, restoreMode };
}

async function restoreSavedTabSession(sessionId) {
  if (!runtimeGetSavedTabSessions || !runtimeCreateRestoredSessionGroups) {
    throw new Error('Session restore is unavailable');
  }

  const sessions = await runtimeGetSavedTabSessions();
  const session = sessions.find(item => item.id === String(sessionId));
  if (!session || !Array.isArray(session.tabs) || !session.tabs.length) {
    throw new Error('Session not found');
  }

  const restoreMode = runtimeGetSavedSessionRestoreMode ? runtimeGetSavedSessionRestoreMode() : 'new-window';

  // Run under the refresh-suppression window: the burst of tabs.create and the
  // deferred discard events echo back as tabs-changed → debounced renderDashboard
  // calls. The restore already renders explicitly below, so suppressing that
  // echo avoids a redundant post-restore refresh. The explicit renderDashboard
  // call is unaffected — suppression only gates the event-driven refresh path.
  return runWithSuppressedRefresh(async () => {
    const { restoredTabs, windowId, backgroundTabDiscards } = restoreMode === 'current-window'
      ? await openSavedTabsInCurrentWindow(session.tabs)
      : await openSavedTabsInNewWindow(session.tabs);

    const { state: nextSessionGroups, chromeGroupPlans } = runtimeCreateRestoredSessionGroups({
      existingState: sessionGroupsState,
      session,
      restoredTabs,
      now: new Date().toISOString(),
    });
    let chromeGroupRestore = { attempted: 0, restored: [], failures: [] };
    try {
      // Re-create native Chrome groups that were saved with the session:
      // fresh groups with the recorded title/color, tabs in the recorded
      // order. The result records a partial native-group restore instead of
      // hiding a group that was created successfully but could not be
      // named/colored.
      chromeGroupRestore = await restoreChromeGroupsForSession(chromeGroupPlans, windowId);
    } finally {
      // Restored background tabs transition to asleep only after native Chrome
      // grouping/metadata/order has finished. That keeps Chrome's group APIs
      // operating on live, just-created tabs instead of racing tab discard.
      scheduleRestoredSessionBackgroundDiscards(backgroundTabDiscards);
    }

    await saveSessionGroups(nextSessionGroups);
    await renderDashboard();

    // Close the originating new tab only after the restored workspace is saved.
    if (restoredTabs.length > 0) {
      await closeDashboardAfterTabFocus(restoredTabs[0].id);
    }

    return {
      restoredCount: restoredTabs.length,
      windowId,
      chromeGroupRestore,
    };
  });
}

/**
 * restoreChromeGroupsForSession(plans, windowId)
 *
 * Executes saved-session Chrome-group plans: creates a fresh native Chrome
 * group per plan (the recorded group id is session-local and cannot be
 * reused), restores its title/color and orders the tabs as recorded. A
 * same-title group already in the window gets a " (2)"/" (3)" suffix so the
 * restored group stays independent instead of merging. Writes are muted so
 * the dashboard's own group events cannot echo.
 */
async function restoreChromeGroupsForSession(plans, windowId) {
  const result = { attempted: 0, restored: [], failures: [] };
  if (!Array.isArray(plans) || !plans.length) return result;
  let existingTitles = new Set();
  try {
    // Same-title conflict check is scoped to the restore target window; let
    // the API filter instead of pulling every window's groups.
    const groups = windowId != null
      ? await chrome.tabGroups.query({ windowId: Number(windowId) })
      : await chrome.tabGroups.query({});
    existingTitles = new Set(groups
      .map(g => String(g.title || ''))
      .filter(Boolean));
  } catch { /* keep the empty set: creation still proceeds */ }

  for (const plan of plans) {
    const planTabIds = (Array.isArray(plan?.tabIds) ? plan.tabIds : [])
      .map(Number)
      .filter(Number.isFinite);
    if (!planTabIds.length) continue;
    result.attempted += 1;

    let title = String(plan?.title || '').trim();
    // Same-title group already in the window → independent group with a
    // " (N)" suffix instead of merging into the existing one.
    if (title && existingTitles.has(title)) {
      let suffix = 2;
      let candidate = `${title} (${suffix})`;
      while (existingTitles.has(candidate)) {
        suffix += 1;
        candidate = `${title} (${suffix})`;
      }
      title = candidate;
    }
    if (title) existingTitles.add(title);

    let groupId = null;
    if (typeof muteChromeGroupEvents === 'function') muteChromeGroupEvents();
    try {
      // Chrome creates the new group in the CALLER's window by default, which
      // would drag tabs created in the restore target window across windows
      // (observed: new-window restore split the session across two windows,
      // chrome-group tabs flashing into the dashboard window). Pinning the new
      // group to the target window via createProperties.windowId keeps every
      // restored tab in place — the group appears directly in the target
      // window with no tab relocation.
      const groupOptions = windowId != null
        ? { tabIds: planTabIds, createProperties: { windowId: Number(windowId) } }
        : { tabIds: planTabIds };
      groupId = await chrome.tabs.group(groupOptions);
      if (groupId == null) {
        result.failures.push({ stage: 'create', title, tabIds: planTabIds });
        console.warn('[tab-harbor] restoreChromeGroupsForSession: Chrome returned no group id');
        continue;
      }
    } catch (err) {
      result.failures.push({ stage: 'create', title, tabIds: planTabIds });
      console.warn('[tab-harbor] restoreChromeGroupsForSession: group creation failed:', err);
      continue;
    }

    const restored = {
      groupId: Number(groupId),
      title,
      tabIds: planTabIds,
      metadataApplied: false,
      orderApplied: false,
    };
    result.restored.push(restored);
    try {
      await chrome.tabGroups.update(groupId, {
        title,
        color: String(plan?.color || 'grey'),
      });
      restored.metadataApplied = true;
    } catch (err) {
      // The native group and its membership now exist, so report that exact
      // half-success to the caller rather than swallowing it as a generic
      // console warning.
      result.failures.push({ stage: 'metadata', groupId: Number(groupId), title, tabIds: planTabIds });
      console.warn('[tab-harbor] restoreChromeGroupsForSession: group metadata update failed:', err);
    }

    // The tabs were created in recorded order; reorder the native group to
    // match the saved in-group order exactly. Ordering is independent of the
    // cosmetic metadata write, so still attempt it after a metadata failure.
    if (typeof reorderGroupedTabs === 'function') {
      try {
        await reorderGroupedTabs(groupId, planTabIds.map(String), windowId);
        restored.orderApplied = true;
      } catch (err) {
        result.failures.push({ stage: 'order', groupId: Number(groupId), title, tabIds: planTabIds });
        console.warn('[tab-harbor] restoreChromeGroupsForSession: group ordering failed:', err);
      }
    } else {
      restored.orderApplied = true;
    }
  }
  return result;
}

async function removeOpenTabByIdOrUrl(tabId, tabUrl) {
  const numericTabId = getTabIdValue(tabId);
  if (numericTabId != null) {
    try {
      await chrome.tabs.remove(numericTabId);
      return numericTabId;
    } catch { /* tab already gone — treat as removed */ }
    return null;
  }

  const allTabs = await queryTabsForDashboardWindow();
  const targetUrl = runtimeGetCanonicalTabUrl ? runtimeGetCanonicalTabUrl(tabUrl || '') : tabUrl;
  const match = allTabs.find(tab => {
    const canonicalUrl = getTabCanonicalUrl(tab);
    return tab.url === tabUrl || canonicalUrl === targetUrl;
  });
  if (match?.id != null) {
    try {
      await chrome.tabs.remove(match.id);
      return match.id;
    } catch { /* tab already gone — treat as removed */ }
  }
  return null;
}

function animateNavButtonNode(button, previousRect) {
  if (!button || !previousRect || button.classList.contains('is-dragging')) return;

  const nextRect = button.getBoundingClientRect();
  const deltaX = previousRect.left - nextRect.left;
  const deltaY = previousRect.top - nextRect.top;
  if (!deltaX && !deltaY) return;
  // Never fling icons from far offscreen or across massive re-layouts.
  if (Math.hypot(deltaX, deltaY) > 420) return;

  const travel = Math.hypot(deltaX, deltaY);
  const duration = prefersReducedMotion()
    ? 0
    : Math.min(320, Math.max(190, Math.round(172 + travel * 0.28)));

  button.style.transition = 'none';
  button.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0)`;
  requestAnimationFrame(() => {
    button.style.transition = duration
      ? `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1)`
      : 'none';
    button.style.transform = '';
    if (duration) {
      button.addEventListener('transitionend', () => {
        button.style.transition = '';
      }, { once: true });
    }
  });
}

function animateNavButtonEnter(button, index = 0) {
  if (!button || prefersReducedMotion()) return;
  // Shared fadeUp entrance cadence (matching mission cards & bookmarks panel).
  button.style.setProperty('--nav-enter-delay', `${Math.min(index * 12, 120)}ms`);
  button.classList.add('is-appearing');
  const cleanup = () => {
    button.classList.remove('is-appearing');
    button.style.removeProperty('--nav-enter-delay');
  };
  button.addEventListener('animationend', cleanup, { once: true });
  setTimeout(cleanup, 720);
}

function animateNavButtonExit(node, rect) {
  if (!node || !rect || prefersReducedMotion()) return;
  const clone = node.cloneNode(true);
  clone.classList.add('is-exiting');
  clone.setAttribute('aria-hidden', 'true');
  Object.assign(clone.style, {
    position: 'fixed',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: '0',
    zIndex: '5',
    pointerEvents: 'none',
    transition: 'none',
  });
  document.body.appendChild(clone);
  requestAnimationFrame(() => {
    // Calm dissolve in place so disappearing icons never shoot across the header.
    clone.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    clone.style.opacity = '0';
    clone.style.transform = 'scale(0.96)';
  });
  setTimeout(() => clone.remove(), 220);
}

function animateNavButtons(navListEl, previousRects) {
  navListEl?.querySelectorAll('.group-nav-button').forEach(button => {
    const key = button.dataset.groupId || '';
    animateNavButtonNode(button, previousRects.get(key));
  });
}

function animateMissionCards(missionsEl, previousRects) {
  missionsEl?.querySelectorAll('.mission-card').forEach(card => {
    const key = card.dataset.groupId || '';
    const previousRect = previousRects.get(key);
    if (!previousRect) return;

    const nextRect = card.getBoundingClientRect();
    const deltaX = previousRect.left - nextRect.left;
    const deltaY = previousRect.top - nextRect.top;
    if (!deltaX && !deltaY) return;

    const travel = Math.hypot(deltaX, deltaY);
    const duration = prefersReducedMotion()
      ? 0
      : Math.min(220, Math.max(140, Math.round(150 + travel * 0.18)));

    card.style.transition = 'none';
    card.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0)`;
    requestAnimationFrame(() => {
      card.style.transition = duration
        ? `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1)`
        : 'none';
      card.style.transform = '';
    });
  });
}

function buildPreviewGroupOrderFromDom(insertedGroupKey = '') {
  const missionsEl = document.getElementById('openTabsMissions');
  if (!missionsEl) return [];

  return [...missionsEl.children]
    .map(node => {
      if (node === pageChipNewGroupSlotEl) return insertedGroupKey;
      if (node.classList?.contains('mission-card')) return node.dataset?.groupId || '';
      return '';
    })
    .filter(Boolean);
}

function buildPersistentGroupOrderWithInsertedGroup(insertedGroupKey, {
  insertBeforeGroupKey = '',
  placement = 'after',
} = {}) {
  const normalizedInsertedKey = String(insertedGroupKey || '');
  if (!normalizedInsertedKey) return [];

  const currentKeys = domainGroups
    .map(group => String(group?.domain || ''))
    .filter(Boolean)
    .filter(key => key !== normalizedInsertedKey);

  const normalizedBeforeKey = String(insertBeforeGroupKey || '');
  if (normalizedBeforeKey) {
    const insertIndex = currentKeys.indexOf(normalizedBeforeKey);
    if (insertIndex >= 0) {
      currentKeys.splice(insertIndex, 0, normalizedInsertedKey);
      return currentKeys;
    }
  }

  if (placement === 'before') {
    currentKeys.unshift(normalizedInsertedKey);
    return currentKeys;
  }

  currentKeys.push(normalizedInsertedKey);
  return currentKeys;
}

function buildPersistentGroupOrderReplacingKey(replacementGroupKey, replacedGroupKey) {
  const normalizedReplacementKey = String(replacementGroupKey || '');
  const normalizedReplacedKey = String(replacedGroupKey || '');
  if (!normalizedReplacementKey) return [];

  const isChromeGroupKey = key => String(key || '').startsWith('__chrome_group__:');
  const currentKeys = domainGroups
    .map(group => String(group?.domain || ''))
    .filter(Boolean)
    .filter(key => key !== normalizedReplacementKey)
    .filter(key => !isChromeGroupKey(key));

  // Chrome-group cards are ordered by the browser tab strip, not by the
  // dashboard's persisted group order, so they must never enter that order.
  if (isChromeGroupKey(normalizedReplacementKey)) return currentKeys;

  if (!normalizedReplacedKey) {
    currentKeys.push(normalizedReplacementKey);
    return currentKeys;
  }

  const replaceIndex = currentKeys.indexOf(normalizedReplacedKey);
  if (replaceIndex >= 0) {
    currentKeys.splice(replaceIndex, 1, normalizedReplacementKey);
    return currentKeys;
  }

  currentKeys.push(normalizedReplacementKey);
  return currentKeys;
}

async function persistGroupOrder(orderKeys = []) {
  const normalizedKeys = [...new Set((orderKeys || []).map(key => String(key)).filter(Boolean))]
    .filter(key => !key.startsWith('__chrome_group__:'));
  if (!normalizedKeys.length) return groupOrderState;

  return saveGroupOrder({
    ...groupOrderState,
    sessionOrder: normalizedKeys,
    pinnedOrder: normalizedKeys,
    pinEnabled: false,
  });
}

function applyLiveGroupOrder(orderKeys, options = {}) {
  const keyOrder = orderKeys.map(String);
  const groupMap = new Map(domainGroups.map(group => [String(group.domain), group]));
  domainGroups = keyOrder.map(key => groupMap.get(key)).filter(Boolean);
  syncGroupOrderState(domainGroups.map(group => group.domain));

  const missionsEl = document.getElementById('openTabsMissions');
  const navListEl = document.querySelector('#workspaceTopNav .group-nav-list[data-nav-kind="open-tabs"]');
  if (options.reorderCards !== false) {
    const previousMissionRects = new Map();
    missionsEl?.querySelectorAll('.mission-card').forEach(card => {
      previousMissionRects.set(card.dataset.groupId || '', card.getBoundingClientRect());
    });

    keyOrder.forEach(key => {
      const card = missionsEl?.querySelector(`.mission-card[data-group-id="${CSS.escape(String(key))}"]`);
      if (card) missionsEl.appendChild(card);
    });

    animateMissionCards(missionsEl, previousMissionRects);
  }

  if (options.reorderNav === false || !navListEl) return;

  const previousNavRects = new Map();
  navListEl.querySelectorAll('.group-nav-button').forEach(button => {
    previousNavRects.set(button.dataset.groupId || '', button.getBoundingClientRect());
  });

  keyOrder.forEach(key => {
    const button = navListEl.querySelector(`.group-nav-button[data-group-id="${CSS.escape(String(key))}"]`);
    if (button) navListEl.appendChild(button);
  });

  animateNavButtons(navListEl, previousNavRects);
}

function clearGroupDragState() {
  draggedGroupId = '';
  dragStartPoint = null;
  draggedGroupButtonEl = null;
  dragPlaceholderEl?.remove();
  dragPlaceholderEl = null;
  document.body.classList.remove('group-dragging');
  document.querySelectorAll('.group-nav-button.is-dragging').forEach(button => {
    button.classList.remove('is-dragging');
    button.style.removeProperty('--drag-left');
    button.style.removeProperty('--drag-top');
  });
}

function animateDrawerListItems(listEl, previousRects) {
  listEl?.querySelectorAll('[data-drawer-sort-id]').forEach(item => {
    if (item.classList.contains('is-dragging')) return;

    const key = item.dataset.drawerSortId || '';
    const previousRect = previousRects.get(key);
    if (!previousRect) return;

    const nextRect = item.getBoundingClientRect();
    const deltaX = previousRect.left - nextRect.left;
    const deltaY = previousRect.top - nextRect.top;
    if (!deltaX && !deltaY) return;

    item.style.transition = 'none';
    item.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
    requestAnimationFrame(() => {
      item.style.transition = 'transform 0.16s ease';
      item.style.transform = '';
    });
  });
}

function ensureDrawerItemPlaceholder() {
  if (drawerItemPlaceholderEl || !draggedDrawerItemEl) return drawerItemPlaceholderEl;

  drawerItemPlaceholderEl = document.createElement('div');
  drawerItemPlaceholderEl.className = 'drawer-reorder-placeholder';
  drawerItemPlaceholderEl.style.height = `${draggedDrawerItemEl.getBoundingClientRect().height}px`;
  draggedDrawerItemEl.insertAdjacentElement('afterend', drawerItemPlaceholderEl);
  return drawerItemPlaceholderEl;
}

function clearDrawerItemDragState() {
  draggedDrawerItemId = '';
  drawerItemDragState = null;
  drawerItemPlaceholderEl?.remove();
  drawerItemPlaceholderEl = null;
  document.body.classList.remove('drawer-list-dragging');

  if (draggedDrawerItemEl) {
    draggedDrawerItemEl.classList.remove('is-dragging');
    draggedDrawerItemEl.style.removeProperty('--drag-left');
    draggedDrawerItemEl.style.removeProperty('--drag-top');
    draggedDrawerItemEl.style.removeProperty('--drag-width');
  }

  draggedDrawerItemEl = null;
}

function ensurePageChipPlaceholder(listEl = pageChipDragState?.dropListEl || pageChipDragState?.sourceListEl) {
  if (!draggedPageChipEl) return null;

  if (!pageChipPlaceholderEl) {
    pageChipPlaceholderEl = document.createElement('div');
    pageChipPlaceholderEl.className = 'chip-reorder-placeholder';
    pageChipPlaceholderEl.style.height = `${draggedPageChipEl.getBoundingClientRect().height}px`;
  }

  if (listEl && pageChipPlaceholderEl.parentElement !== listEl) {
    listEl.appendChild(pageChipPlaceholderEl);
  }

  return pageChipPlaceholderEl;
}

function clampPageChipClientPoint(clientX, clientY) {
  const maxX = Math.max(0, window.innerWidth - 1);
  const maxY = Math.max(0, window.innerHeight - 1);
  return {
    clientX: Math.min(Math.max(Number(clientX) || 0, 0), maxX),
    clientY: Math.min(Math.max(Number(clientY) || 0, 0), maxY),
  };
}

function stopPageChipAutoScroll() {
  if (pageChipAutoScrollRaf) {
    cancelAnimationFrame(pageChipAutoScrollRaf);
    pageChipAutoScrollRaf = 0;
  }
}

function updatePageChipAutoScroll(clientX, clientY) {
  if (!pageChipDragState || !draggedPageChipId) return;
  pageChipDragState.lastClientX = clientX;
  pageChipDragState.lastClientY = clientY;

  const viewportHeight = window.innerHeight;
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - viewportHeight);
  if (maxScroll <= 0) {
    stopPageChipAutoScroll();
    return;
  }

  const bottomZone = viewportHeight - PAGE_CHIP_EDGE_SCROLL_ZONE;
  let delta = 0;
  if (clientY < PAGE_CHIP_EDGE_SCROLL_ZONE) {
    const intensity = 1 - Math.max(0, clientY) / PAGE_CHIP_EDGE_SCROLL_ZONE;
    delta = -Math.max(2, Math.round(PAGE_CHIP_EDGE_SCROLL_SPEED * intensity));
    if (window.scrollY <= 0) delta = 0;
  } else if (clientY > bottomZone) {
    const intensity = Math.min(1, (clientY - bottomZone) / PAGE_CHIP_EDGE_SCROLL_ZONE);
    delta = Math.max(2, Math.round(PAGE_CHIP_EDGE_SCROLL_SPEED * intensity));
    if (window.scrollY >= maxScroll) delta = 0;
  }

  if (!delta) {
    stopPageChipAutoScroll();
    return;
  }

  if (pageChipAutoScrollRaf) return;

  pageChipAutoScrollRaf = requestAnimationFrame(() => {
    pageChipAutoScrollRaf = 0;
    if (!pageChipDragState || !draggedPageChipId) return;
    const x = pageChipDragState.lastClientX;
    const y = pageChipDragState.lastClientY;
    if (x == null || y == null) return;
    window.scrollBy(0, delta);
    // The page moved under a stationary pointer, so the drop target must be
    // resolved again at the same viewport point.
    previewPageChipOrder(x, y);
    updatePageChipAutoScroll(x, y);
  });
}

function clearPageChipDragState({ removeNode = false } = {}) {
  stopPageChipAutoScroll();
  const handleEl = pageChipDragState?.handleEl || null;
  const pointerId = pageChipDragState?.pointerId;
  draggedPageChipId = '';
  clearPageChipDropPreview();
  pageChipPlaceholderEl?.remove();
  pageChipPlaceholderEl = null;
  document.body.classList.remove('page-chip-list-dragging');
  document.body.classList.remove('page-chip-drag-armed');

  if (draggedPageChipEl) {
    if (removeNode) draggedPageChipEl.remove();
    draggedPageChipEl.classList.remove('is-dragging');
    draggedPageChipEl.style.removeProperty('--drag-left');
    draggedPageChipEl.style.removeProperty('--drag-top');
    draggedPageChipEl.style.removeProperty('--drag-width');
  }

  if (handleEl && pointerId != null && typeof handleEl.releasePointerCapture === 'function') {
    try {
      if (handleEl.hasPointerCapture?.(pointerId)) handleEl.releasePointerCapture(pointerId);
    } catch {}
  }

  pageChipDragState = null;
  draggedPageChipEl = null;
  document.getElementById('pageChipDragBadge')?.remove();
}

function updateDraggedPageChipPosition(clientX, clientY) {
  if (!draggedPageChipEl || !pageChipDragState) return;
  const clampedPoint = clampPageChipClientPoint(clientX, clientY);

  draggedPageChipEl.style.setProperty('--drag-left', `${clampedPoint.clientX - pageChipDragState.offsetX}px`);
  draggedPageChipEl.style.setProperty('--drag-top', `${clampedPoint.clientY - pageChipDragState.offsetY}px`);

  const badge = document.getElementById('pageChipDragBadge');
  if (badge) {
    badge.style.left = `${clampedPoint.clientX + 14}px`;
    badge.style.top = `${clampedPoint.clientY - 22}px`;
  }
}

function startPageChipDragVisuals() {
  if (!draggedPageChipEl || !pageChipDragState || pageChipDragState.moved) return;
  disableEntryAnimations();
  pageChipDragState.moved = true;
  document.body.classList.add('page-chip-list-dragging');
  draggedPageChipEl.classList.add('is-dragging');
  draggedPageChipEl.style.setProperty('--drag-width', `${draggedPageChipEl.getBoundingClientRect().width}px`);
  ensurePageChipPlaceholder();
  // Batch feedback: show how many rows are moving.
  updatePageChipDragBadge(pageChipDragState.movingChipIds?.length || 1);
  logPageChipDragDebug('drag-start', {
    groupKey: pageChipDragState.sourceGroupKey,
    chip: draggedPageChipId,
  });
}

function updatePageChipDragBadge(count) {
  let badge = document.getElementById('pageChipDragBadge');
  if (!badge) {
    badge = document.createElement('div');
    badge.id = 'pageChipDragBadge';
    badge.className = 'page-chip-drag-badge';
    document.body.appendChild(badge);
  }
  badge.textContent = count > 1 ? `×${count}` : '';
  badge.style.display = count > 1 ? '' : 'none';
}

function syncPageChipDropTarget(clientX, clientY) {
  const clampedPoint = clampPageChipClientPoint(clientX, clientY);
  const dropTarget = getPageChipDropTarget(clampedPoint.clientX, clampedPoint.clientY);
  if (!pageChipDragState || !draggedPageChipId) return;

  if (!dropTarget) {
    const previous = pageChipDragState.debugTargetSignature || '';
    pageChipDragState.dropGroupKey = '';
    pageChipDragState.dropListEl = null;
    pageChipDragState.dropCardEl = null;
    pageChipDragState.createNewGroup = false;
    pageChipDragState.newGroupPlacement = '';
    pageChipDragState.insertBeforeCardEl = null;
    pageChipDragState.lastResolvedDropTarget = null;
    pageChipPlaceholderEl?.remove();
    clearPageChipDropPreview();
    pageChipDragState.debugTargetSignature = 'none';
    if (previous !== 'none') {
      logPageChipDragDebug('target', { kind: 'none', x: Math.round(clampedPoint.clientX), y: Math.round(clampedPoint.clientY) });
    }
    return;
  }

  if (dropTarget.kind === 'new-group') {
    pageChipDragState.dropGroupKey = '';
    pageChipDragState.dropListEl = null;
    pageChipDragState.dropCardEl = null;
    pageChipDragState.createNewGroup = true;
    pageChipDragState.newGroupPlacement = dropTarget.placement || 'after';
    pageChipDragState.insertBeforeCardEl = dropTarget.insertBeforeCardEl || null;
    pageChipDragState.lastResolvedDropTarget = {
      kind: 'new-group',
      placement: pageChipDragState.newGroupPlacement,
      insertBeforeCardEl: pageChipDragState.insertBeforeCardEl,
      reason: dropTarget.reason || '',
    };
    pageChipPlaceholderEl?.remove();
    setPageChipDropPreview(null, {
      createNewGroup: true,
      newGroupPlacement: pageChipDragState.newGroupPlacement,
      insertBeforeCardEl: pageChipDragState.insertBeforeCardEl,
    });
    const signature = `new:${pageChipDragState.newGroupPlacement}:${dropTarget.reason || ''}`;
    if (pageChipDragState.debugTargetSignature !== signature) {
      pageChipDragState.debugTargetSignature = signature;
      logPageChipDragDebug('target', {
        kind: 'new-group',
        placement: pageChipDragState.newGroupPlacement,
        reason: dropTarget.reason || '',
        x: Math.round(clampedPoint.clientX),
        y: Math.round(clampedPoint.clientY),
      });
    }
    return;
  }

  const { cardEl, listEl, groupKey } = dropTarget;
  pageChipDragState.dropGroupKey = groupKey;
  pageChipDragState.dropListEl = listEl;
  pageChipDragState.dropCardEl = cardEl;
  pageChipDragState.createNewGroup = false;
  pageChipDragState.newGroupPlacement = '';
  pageChipDragState.insertBeforeCardEl = null;
  pageChipDragState.lastResolvedDropTarget = {
    kind: 'group',
    groupKey,
    cardEl,
    listEl,
  };
  setPageChipDropPreview(cardEl);
  // Keep the count badge honest per drop context: when dropping back on the
  // source group only the rows present in this list actually reorder, while a
  // cross-group drop moves the whole batch.
  if (groupKey === pageChipDragState.sourceGroupKey) {
    const movingIds = Array.isArray(pageChipDragState.movingChipIds) ? pageChipDragState.movingChipIds : [];
    const inListCount = movingIds.filter(id => [...listEl.children].some(n => String(n.dataset?.chipSortId || '') === String(id))).length;
    updatePageChipDragBadge(inListCount);
  } else {
    updatePageChipDragBadge(Array.isArray(pageChipDragState.movingChipIds) ? pageChipDragState.movingChipIds.length : 1);
  }
  const signature = `group:${groupKey}`;
  if (pageChipDragState.debugTargetSignature !== signature) {
    pageChipDragState.debugTargetSignature = signature;
      logPageChipDragDebug('target', {
        kind: 'group',
        groupKey,
        x: Math.round(clampedPoint.clientX),
        y: Math.round(clampedPoint.clientY),
      });
    }

  return dropTarget;
}

function previewPageChipOrder(clientX, clientY) {
  const dropTarget = syncPageChipDropTarget(clientX, clientY);
  if (!dropTarget || dropTarget.kind !== 'group') return;
  const { listEl } = dropTarget;

  const placeholder = ensurePageChipPlaceholder(listEl);
  const previousRects = new Map();
  // Collapsed overflow rows are hidden (zero-size) and sit after every visible
  // row; they must not be insertion candidates, or a drop at the bottom of the
  // visible list would land the batch inside the collapsed section.
  const items = [...listEl.querySelectorAll('[data-chip-sort-id]:not(.is-dragging):not(.page-chip--collapsed)')];

  items.forEach(item => {
    previousRects.set(item.dataset.chipSortId || '', item.getBoundingClientRect());
  });

  let insertBeforeItem = null;
  for (const item of items) {
    const rect = item.getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) {
      insertBeforeItem = item;
      break;
    }
  }

  if (insertBeforeItem) {
    listEl.insertBefore(placeholder, insertBeforeItem);
  } else {
    // Dropping below the last visible row: park the placeholder right before
    // the collapsed block (i.e. as the last visible row), not at the end.
    const firstCollapsed = listEl.querySelector('.page-chip--collapsed');
    if (firstCollapsed) listEl.insertBefore(placeholder, firstCollapsed);
    else listEl.appendChild(placeholder);
  }

  animatePageChipItems(listEl, previousRects);
}

async function saveGroupTabRowOrder(groupKey, orderIds) {
  if (!groupKey || !Array.isArray(orderIds) || !orderIds.length) return;
  // Chrome-group card rows are session-local and follow the native strip
  // order; never persist their keys into the durable per-group tab order.
  if (String(groupKey || '').startsWith('__chrome_group__:')) return;

  await saveGroupTabOrder({
    ...groupTabOrderState,
    [String(groupKey)]: orderIds.map(id => String(id)).filter(Boolean),
  });
}

function createSessionGroupFromDraggedTab(state, tab) {
  const nextName = createUniqueSessionGroupName(deriveDraggedTabGroupName(tab), state.groups);
  return addSessionGroup(state, nextName);
}

async function saveCrossGroupTabRowOrder(sourceGroupKey, targetGroupKey, targetListEl, movingIds) {
  const ids = Array.isArray(movingIds)
    ? movingIds.map(id => String(id)).filter(Boolean)
    : [String(movingIds || '')].filter(Boolean);
  if (!ids.length) return;

  // Remove every moving chip from its own source group's stored order, so a
  // selection spanning several cards cleans up every card it left.
  const chipsByGroup = {};
  for (const id of ids) {
    const groupKey = findGroupKeyForChip(id) || String(sourceGroupKey || '');
    if (!groupKey) continue;
    chipsByGroup[groupKey] = chipsByGroup[groupKey] || [];
    chipsByGroup[groupKey].push(id);
  }
  const nextState = { ...groupTabOrderState };
  for (const [groupKey, chipIds] of Object.entries(chipsByGroup)) {
    const chipSet = new Set(chipIds);
    nextState[groupKey] = getOrderedIdsForGroup(groupKey).filter(id => !chipSet.has(String(id || '')));
  }
  nextState[String(targetGroupKey)] = targetListEl
    ? buildCrossGroupTargetOrder(targetListEl, ids)
    : ids;

  await saveGroupTabOrder(nextState);
}

function buildCrossGroupTargetOrder(targetListEl, movingIds) {
  const children = [...targetListEl.children];
  const movingSet = new Set((movingIds || []).map(String).filter(Boolean));
  // Chips already in the target card are part of the batch: remove them from
  // the pre-existing order so the whole batch lands contiguously at the drop
  // point without duplicates (the batch order wins over the old position).
  const targetIds = children
    .filter(n => n.dataset?.chipSortId)
    .map(n => String(n.dataset.chipSortId))
    .filter(id => !movingSet.has(id));
  const placeholderIdx = children.findIndex(n => n === pageChipPlaceholderEl);
  const insertAt = placeholderIdx === -1
    ? targetIds.length
    : Math.min(
        children.slice(0, placeholderIdx)
          .filter(n => n.dataset?.chipSortId && !movingSet.has(String(n.dataset.chipSortId)))
          .length,
        targetIds.length
      );
  targetIds.splice(insertAt, 0, ...(movingIds || []).map(String).filter(Boolean));
  return targetIds;
}

async function moveDraggedPageChipToGroup(targetGroupKey, targetListEl = null) {
  const sourceGroupKey = pageChipDragState?.sourceGroupKey || '';
  const draggedChipId = draggedPageChipId;
  // Move the whole selection together when the dragged row is selected,
  // resolving each chip's own source card (cross-card selections work).
  const movingChipIds = getMovingPageChipIds();
  const collected = collectMovingTabIds(movingChipIds, sourceGroupKey);
  const draggedTabIds = collected.tabIds;
  const sourceGroupKeys = Object.keys(collected.groupsById);
  if (!sourceGroupKey || !draggedChipId || !draggedTabIds.length) return null;
  const targetWasManualGroup = isManualGroupKey(targetGroupKey);
  const targetGroup = getDomainGroupByKey(targetGroupKey);

  logPageChipDragDebug('move-group-begin', {
    sourceGroupKey,
    targetGroupKey,
    draggedChipId,
    movingChips: movingChipIds.join(','),
    tabIds: draggedTabIds.join(','),
  });

  // Dropping into a user-created Chrome group card joins that native group —
  // the tabs leave their previous dashboard/Chrome membership behind.
  if (targetGroup?.isChromeGroup && targetGroup.chromeGroupId != null) {
    if (typeof muteChromeGroupEvents === 'function') muteChromeGroupEvents();
    // The native group write is the source of truth. If it fails (stale tab,
    // pinned tab, deleted target group, API error), abort the move instead of
    // silently clearing saved session assignments (C1).
    try {
      await groupTabsWithStaleRetryIntoGroup(Number(targetGroup.chromeGroupId), draggedTabIds);
    } catch (err) {
      console.warn('[tab-harbor] move-to-chrome-group: join failed:', err);
      showToast(runtimeT ? runtimeT('toastGroupCreateFailed') : 'Could not join Chrome tab group');
      return null;
    }
    // Persist the FULL drop order into the native group too:
    // chrome.tabs.group appends the batch at the group tail, which would
    // diverge from the panel order when the drop lands mid-card. Build the
    // whole target order (existing rows + batch at the placeholder) and
    // reorder the native group to match it, so the strip follows the cards.
    try {
      const firstWindowId = draggedTabIds.length
        ? (await chrome.tabs.get(draggedTabIds[0]).catch(() => null))?.windowId
        : null;
      if (firstWindowId != null && typeof reorderGroupedTabs === 'function') {
        const fullTargetOrder = targetListEl
          ? buildCrossGroupTargetOrder(targetListEl, movingChipIds)
          : [];
        const orderForNative = fullTargetOrder.length
          ? fullTargetOrder
          : draggedTabIds.map(String);
        await reorderGroupedTabs(Number(targetGroup.chromeGroupId), orderForNative.map(String), Number(firstWindowId));
      }
    } catch (err) {
      // The join already succeeded; a reorder failure must not roll back the
      // move or clear the session state. Keep it observable in the console.
      console.warn('[tab-harbor] move-to-chrome-group: reorder failed:', err);
    }
    let nextState = clearTabsFromSessionGroups(sessionGroupsState, draggedTabIds);
    nextState = pruneSessionGroups(nextState, getOpenTabIdsForSessionPruning());
    try {
      await saveSessionGroups(nextState);
    } catch (err) {
      console.warn('[tab-harbor] move-to-chrome-group: session cleanup failed:', err);
      showToast(runtimeT ? runtimeT('toastBatchMergeCleanupFailed') : 'Merged tabs, but could not update saved groups');
    }
    logPageChipDragDebug('move-group-join-chrome', {
      groupId: targetGroup.chromeGroupId,
      tabCount: draggedTabIds.length,
    });
    return {
      groupKey: targetGroupKey,
      groupName: targetGroup.label || 'Group',
      targetWasManualGroup: false,
      sourceGroupKeys,
    };
  }

  // Leaving a user-created Chrome group card (dropping into a domain/manual
  // card or a new group) detaches the batch from its native group first.
  const sourceGroups = sourceGroupKeys
    .map(key => getDomainGroupByKey(key))
    .filter(Boolean);
  if (sourceGroups.some(group => group?.isChromeGroup)) {
    if (typeof muteChromeGroupEvents === 'function') muteChromeGroupEvents();
    try {
      await ungroupTabsWithStaleRetry(draggedTabIds);
    } catch (err) {
      console.warn('[tab-harbor] move-to-group: ungroup failed:', err);
      showToast(runtimeT ? runtimeT('toastGroupCreateFailed') : 'Could not leave Chrome tab group');
      return null;
    }
    logPageChipDragDebug('move-group-ungroup-chrome', {
      tabCount: draggedTabIds.length,
    });
  }

  let nextState = clearTabsFromSessionGroups(sessionGroupsState, draggedTabIds);
  const dropTarget = ensureManualDropGroup(nextState, targetGroupKey);
  nextState = reassignTabsToSessionGroup(dropTarget.nextState, draggedTabIds, dropTarget.groupId);
  nextState = pruneSessionGroups(nextState, getOpenTabIdsForSessionPruning());
  logPageChipDragDebug('move-group-save-session', {
    groupId: dropTarget.groupId,
    groupName: dropTarget.groupName,
  });
  try {
    await saveSessionGroups(nextState);
  } catch (err) {
    console.warn('[tab-harbor] move-to-manual-group: session cleanup failed:', err);
    showToast(runtimeT ? runtimeT('toastBatchMergeCleanupFailed') : 'Merged tabs, but could not update saved groups');
  }
  logPageChipDragDebug('move-group-end', {
    groupId: dropTarget.groupId,
    groupName: dropTarget.groupName,
  });

  return {
    groupKey: `${MANUAL_GROUP_PREFIX}${dropTarget.groupId}`,
    groupName: dropTarget.groupName,
    targetWasManualGroup,
    sourceGroupKeys,
  };
}

async function createSessionGroupFromDraggedPageChip() {
  const sourceGroupKey = pageChipDragState?.sourceGroupKey || '';
  const draggedChipId = draggedPageChipId;
  // Create the group from the whole selection when the dragged row is
  // selected, resolving each chip's own source card.
  const movingChipIds = getMovingPageChipIds();
  const collected = collectMovingTabIds(movingChipIds, sourceGroupKey);
  const draggedTabIds = collected.tabIds;
  const sourceGroupKeys = Object.keys(collected.groupsById);
  const movingSet = new Set(movingChipIds);
  const draggedTabs = (domainGroups || [])
    .flatMap(group => group.tabs || [])
    .filter(tab => getTabOrderTokens(tab).some(token => movingSet.has(String(token))));
  if (!sourceGroupKey || !draggedChipId || !draggedTabs.length || !draggedTabIds.length) return null;

  logPageChipDragDebug('create-group-begin', {
    sourceGroupKey,
    draggedChipId,
    movingChips: movingChipIds.join(','),
    tabIds: draggedTabIds.join(','),
  });
  let nextState = clearTabsFromSessionGroups(sessionGroupsState, draggedTabIds);
  const created = createSessionGroupFromDraggedTab(nextState, draggedTabs[0]);
  nextState = reassignTabsToSessionGroup(created.state, draggedTabIds, created.group.id);
  nextState = pruneSessionGroups(nextState, getOpenTabIdsForSessionPruning());
  logPageChipDragDebug('create-group-save-session', {
    groupId: created.group.id,
    groupName: created.group.name,
  });
  await saveSessionGroups(nextState);
  logPageChipDragDebug('create-group-save-order', {
    groupId: created.group.id,
    groupName: created.group.name,
  });
  await saveCrossGroupTabRowOrder(sourceGroupKey, `${MANUAL_GROUP_PREFIX}${created.group.id}`, null, getMovingPageChipIds());
  logPageChipDragDebug('create-group-end', {
    groupId: created.group.id,
    groupName: created.group.name,
    sourceGroups: sourceGroupKeys.join(','),
  });

  return { ...created.group, sourceGroupKeys };
}

async function finishPageChipDrag() {
  if (!draggedPageChipId || !pageChipDragState) return false;

  // Stop edge auto-scroll before the async commit so a scheduled frame cannot
  // change the drop target mid-commit.
  stopPageChipAutoScroll();

  // While a commit is in flight, Escape must not clear pageChipDragState —
  // the commit reads that state after await points (C9).
  pageChipCommitInFlight = true;

  const moved = pageChipDragState.moved;
  const sourceGroupKey = pageChipDragState.sourceGroupKey;
  const targetGroupKey = pageChipDragState.dropGroupKey || '';
  const targetListEl = pageChipDragState.dropListEl;
  const createNewGroup = pageChipDragState.createNewGroup;
  logPageChipDragDebug('finish-begin', {
    moved,
    sourceGroupKey,
    targetGroupKey,
    createNewGroup,
    placement: pageChipDragState.newGroupPlacement || '',
  });

  try {
    const changedGroupKeys = new Set();
    let requiresOpenTabsRebuild = true;
    if (moved) {
      if (targetGroupKey && targetGroupKey === sourceGroupKey && targetListEl) {
        // Batch reorder: the whole selection (snapshot taken when the drag
        // armed) moves together to the drop point. Rows from other cards are
        // simply not present in this list, so they are ignored here.
        const movingIds = getMovingPageChipIds();
        const orderIds = buildBatchOrderedIdsFromList(targetListEl, movingIds);
        logPageChipDragDebug('finish-reorder-save', { orderCount: orderIds.length, moving: movingIds.join(',') });
        await saveGroupTabRowOrder(sourceGroupKey, orderIds);
        if (pageChipPlaceholderEl && movingIds.length) {
          const movingSet = new Set(movingIds);
          const movingEls = [...targetListEl.querySelectorAll('[data-chip-sort-id]')]
            .filter(el => movingSet.has(String(el.dataset.chipSortId || '')));
          for (const el of movingEls) targetListEl.insertBefore(el, pageChipPlaceholderEl);
        }
        // User-created Chrome group cards persist their in-group order to the
        // native group too (syncChromeTabGroups skips them by design).
        const sourceGroup = getDomainGroupByKey(sourceGroupKey);
        if (sourceGroup?.isChromeGroup && sourceGroup.chromeGroupId != null
            && typeof reorderGroupedTabs === 'function') {
          const windowId = sourceGroup.tabs?.[0]?.windowId;
          if (windowId != null) {
            await reorderGroupedTabs(Number(sourceGroup.chromeGroupId), orderIds.map(String), windowId);
          }
        }
        // Defensive: the order was persisted from the placeholder position; if
        // the placeholder is somehow missing, fall back to a full re-render so
        // the DOM cannot diverge from the stored order.
        requiresOpenTabsRebuild = !pageChipPlaceholderEl;
      } else if (targetGroupKey) {
        const movedGroup = await moveDraggedPageChipToGroup(targetGroupKey, targetListEl);
        if (movedGroup) {
          disableChromeTabGroupsImportModeForLocalEdits();
          changedGroupKeys.add(sourceGroupKey);
          for (const g of (movedGroup.sourceGroupKeys || [])) changedGroupKeys.add(g);
          changedGroupKeys.add(movedGroup.groupKey);
          if (!movedGroup.targetWasManualGroup) {
            const nextGroupOrder = buildPersistentGroupOrderReplacingKey(movedGroup.groupKey, targetGroupKey);
            await persistGroupOrder(nextGroupOrder);
          }
          logPageChipDragDebug('finish-save-cross-order', { groupKey: movedGroup.groupKey });
          await saveCrossGroupTabRowOrder(sourceGroupKey, movedGroup.groupKey, targetListEl, getMovingPageChipIds());
          logPageChipDragDebug('finish-group-move', { groupKey: movedGroup.groupKey, groupName: movedGroup.groupName });
          // The rows left their cards — clear the selection so no residual
          // highlight lingers in the new group and invites an accidental re-drag.
          clearPageChipSelection();
        }
      } else if (createNewGroup) {
        // Leaving a user-created Chrome group card detaches the batch from its
        // native group; the new manual group stays dashboard-internal.
        // Ungroup EVERY moving tab that currently lives in a Chrome group, not
        // just the anchor chip's source card (C23).
        if (typeof muteChromeGroupEvents === 'function') muteChromeGroupEvents();
        const allMovingCollected = collectMovingTabIds(getMovingPageChipIds(), '');
        const chromeOwnedMovingTabIds = allMovingCollected.tabIds.filter(id => {
          const tab = openTabs.find(t => Number(t.id) === Number(id));
          return tab && Number.isInteger(tab.groupId) && tab.groupId >= 0;
        });
        if (chromeOwnedMovingTabIds.length) {
          try {
            await ungroupTabsWithStaleRetry(chromeOwnedMovingTabIds);
          } catch (err) {
            console.warn('[tab-harbor] create-new-group: ungroup failed:', err);
            showToast(runtimeT ? runtimeT('toastGroupCreateFailed') : 'Could not leave Chrome tab group');
            clearPageChipDragState({ removeNode: false });
            return false;
          }
        }
        const createdGroup = await createSessionGroupFromDraggedPageChip();
        if (createdGroup) {
          disableChromeTabGroupsImportModeForLocalEdits();
          changedGroupKeys.add(sourceGroupKey);
          for (const g of (createdGroup.sourceGroupKeys || [])) changedGroupKeys.add(g);
          const createdGroupKey = `${MANUAL_GROUP_PREFIX}${createdGroup.id}`;
          changedGroupKeys.add(createdGroupKey);
          const nextGroupOrder = buildPersistentGroupOrderWithInsertedGroup(createdGroupKey, {
            insertBeforeGroupKey: pageChipDragState.insertBeforeCardEl?.dataset?.groupId || '',
            placement: pageChipDragState.newGroupPlacement || 'after',
          });
          await persistGroupOrder(nextGroupOrder);
          logPageChipDragDebug('create-group-save-group-order', {
            orderCount: nextGroupOrder.length,
          });
          logPageChipDragDebug('finish-new-group', { groupName: createdGroup.name });
          // Same as cross-group moves: the batch now lives in a fresh group,
          // so drop the selection to avoid residual highlights.
          clearPageChipSelection();
        }
      } else {
        // Dropped outside any valid target (dead zone): cancel the drag and
        // restore the rows. Removing them here would hide open tabs from the
        // view until the next full render, since the source card is not
        // patched in this path.
        logPageChipDragDebug('finish-dead-zone-cancel', { moved });
        clearPageChipDragState({ removeNode: false });
        return true;
      }

      clearPageChipDragState({ removeNode: requiresOpenTabsRebuild });
      suppressPageChipClickUntil = Date.now() + 250;
      if (!requiresOpenTabsRebuild) {
        logPageChipDragDebug('finish-local-reorder-commit', { groupKey: sourceGroupKey });
        await syncChromeTabGroupsWithoutImportEcho();
      } else {
        logPageChipDragDebug('finish-open-tabs-patch-begin', { moved, changedGroups: [...changedGroupKeys].join(',') });
        await renderOpenTabsLayout({
          rebuildGroups: true,
          syncChrome: true,
          patchDom: true,
          changedGroupKeys: [...changedGroupKeys],
        });
        logPageChipDragDebug('finish-open-tabs-patch-end', { moved });
      }
    } else {
      clearPageChipDragState({ removeNode: moved });
    }

    logPageChipDragDebug('finish-end', { moved });
    return true;
  } catch (error) {
    logPageChipDragDebug('finish-error', {
      message: error?.message || String(error),
    });
    throw error;
  } finally {
    pageChipCommitInFlight = false;
  }
}

function updateDraggedDrawerItemPosition(clientX, clientY) {
  if (!draggedDrawerItemEl || !drawerItemDragState) return;

  draggedDrawerItemEl.style.setProperty('--drag-left', `${clientX - drawerItemDragState.offsetX}px`);
  draggedDrawerItemEl.style.setProperty('--drag-top', `${clientY - drawerItemDragState.offsetY}px`);
}

function previewDrawerItemOrder(clientY) {
  const listEl = drawerItemDragState?.listEl;
  if (!listEl || !draggedDrawerItemId) return;

  const placeholder = ensureDrawerItemPlaceholder();
  const previousRects = new Map();
  const items = [...listEl.querySelectorAll('[data-drawer-sort-id]:not(.is-dragging)')];

  items.forEach(item => {
    previousRects.set(item.dataset.drawerSortId || '', item.getBoundingClientRect());
  });

  let insertBeforeItem = null;
  for (const item of items) {
    const rect = item.getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) {
      insertBeforeItem = item;
      break;
    }
  }

  if (insertBeforeItem) {
    listEl.insertBefore(placeholder, insertBeforeItem);
  } else {
    listEl.appendChild(placeholder);
  }

  animateDrawerListItems(listEl, previousRects);
}

async function reorderTodoItems(orderIds) {
  const todos = await getTodos();
  const nextTodos = reorderVisibleItemsByIds(
    todos,
    orderIds,
    todo => todo && todo.id && !todo.completed && !todo.dismissed
  );
  return saveTodos(nextTodos);
}

async function saveDrawerItemOrder(kind, orderIds) {
  if (!Array.isArray(orderIds) || !orderIds.length) return;

  if (kind === 'todo') {
    await reorderTodoItems(orderIds);
  }
}

function updateDraggedButtonPosition(clientX, clientY) {
  if (!draggedGroupButtonEl || !dragStartPoint) return;
  draggedGroupButtonEl.style.setProperty('--drag-left', `${clientX - dragStartPoint.offsetX}px`);
  draggedGroupButtonEl.style.setProperty('--drag-top', `${clientY - dragStartPoint.offsetY}px`);
}

function ensureDragPlaceholder() {
  if (dragPlaceholderEl || !draggedGroupButtonEl) return dragPlaceholderEl;

  dragPlaceholderEl = document.createElement('div');
  dragPlaceholderEl.className = 'group-nav-placeholder';
  draggedGroupButtonEl.insertAdjacentElement('afterend', dragPlaceholderEl);
  return dragPlaceholderEl;
}

function previewDraggedOrder(clientX) {
  const navListEl = document.querySelector('#workspaceTopNav .group-nav-list[data-nav-kind="open-tabs"]');
  if (!navListEl || !draggedGroupId) return;

  const placeholder = ensureDragPlaceholder();
  const buttons = [...navListEl.querySelectorAll('.group-nav-button:not(.is-dragging)')];
  let insertBeforeButton = null;

  for (const button of buttons) {
    const rect = button.getBoundingClientRect();
    if (clientX < rect.left + rect.width / 2) {
      insertBeforeButton = button;
      break;
    }
  }

  if (insertBeforeButton) {
    navListEl.insertBefore(placeholder, insertBeforeButton);
  } else {
    navListEl.appendChild(placeholder);
  }

  const previewOrderKeys = [...navListEl.children]
    .map(node => {
      if (node === placeholder) return draggedGroupId;
      if (node.classList?.contains('group-nav-button') && !node.classList.contains('is-dragging')) {
        return node.dataset.groupId || '';
      }
      return '';
    })
    .filter(Boolean);

  if (previewOrderKeys.length > 0) {
    applyLiveGroupOrder(previewOrderKeys, { reorderCards: false, reorderNav: false });
  }
}

async function removeTabAssignments(tabIds = []) {
  if (!tabIds.length) return sessionGroupsState;

  let nextState = sessionGroupsState;
  for (const tabId of tabIds) {
    nextState = clearTabSessionGroup(nextState, tabId);
  }

  nextState = pruneSessionGroups(nextState, getOpenTabIdsForSessionPruning());
  return saveSessionGroups(nextState);
}

/**
 * ensureWindowsKeepLastTab(allTabs, toCloseIds)
 *
 * Never close the last tab of any window: removing a window's final tab
 * closes the window, and removing the final tab of the last window exits
 * the browser. Returns the ids that may safely be closed.
 */
function ensureWindowsKeepLastTab(allTabs, toCloseIds) {
  const toCloseSet = new Set(toCloseIds || []);
  const winIds = new Set(allTabs.filter(t => toCloseSet.has(t.id)).map(t => t.windowId));
  for (const winId of winIds) {
    const winTabs = allTabs.filter(t => t.windowId === winId);
    if (winTabs.length > 0 && winTabs.every(t => toCloseSet.has(t.id))) {
      const keep = winTabs.find(t => t.active) || winTabs[0];
      toCloseSet.delete(keep.id);
    }
  }
  return [...toCloseSet];
}

/**
 * focusTab(url, tabId = null)
 *
 * Switches Chrome to a tab: a numeric tabId wins, otherwise the URL is
 * matched (exact match first, then hostname fallback). Also brings the
 * window to the front.
 */
async function closeDashboardAfterTabFocus(targetTabId) {
  if (currentDashboardTabId == null || currentDashboardTabId === targetTabId) return;
  try {
    const dashboardTab = await chrome.tabs.get(currentDashboardTabId);
    if (isTabHarborNewTabUrl(dashboardTab.url || '')) {
      await chrome.tabs.remove(dashboardTab.id);
    }
  } catch { /* Closing the dashboard must not undo a successful tab switch. */ }
}

async function focusTab(url, tabId = null) {
  if (!url && !tabId) return;
  const numericTabId = getTabIdValue(tabId);
  if (numericTabId != null) {
    try {
      const targetTab = await chrome.tabs.get(numericTabId);
      if (targetTab?.id != null) {
        await chrome.tabs.update(targetTab.id, { active: true });
        await chrome.windows.update(targetTab.windowId, { focused: true });
        if (typeof syncChromeTabGroupExpansionForTab === 'function') {
          await syncChromeTabGroupExpansionForTab(targetTab);
        }
        await closeDashboardAfterTabFocus(targetTab.id);
        return true;
      }
    } catch { /* fall back to URL matching */ }
  }

  const allTabs = await queryTabsForDashboardWindow();
  const targetUrl = runtimeGetCanonicalTabUrl ? runtimeGetCanonicalTabUrl(url || '') : url;

  // Try exact URL match first
  let matches = allTabs.filter(t => getTabCanonicalUrl(t) === targetUrl || t.url === url);

  // Fall back to hostname match
  if (matches.length === 0) {
    try {
      const targetHost = new URL(targetUrl).hostname;
      matches = allTabs.filter(t => {
        try { return new URL(getTabCanonicalUrl(t)).hostname === targetHost; }
        catch { return false; }
      });
    } catch {}
  }

  if (matches.length === 0) return false;

  const match = matches.find(t => t.active) || matches[0];
  await chrome.tabs.update(match.id, { active: true });
  await chrome.windows.update(match.windowId, { focused: true });
  if (typeof syncChromeTabGroupExpansionForTab === 'function') {
    await syncChromeTabGroupExpansionForTab(match);
  }
  await closeDashboardAfterTabFocus(match.id);
  return true;
}

/**
 * normalizeNewTabUrlForComparison(url)
 *
 * The focus-redirect appends `?focus=1` to the new-tab page URL (see
 * focus-redirect.js). A Tab Harbor new-tab page may therefore appear with or
 * without that query across different tabs/windows. Strip query + hash so the
 * comparison identifies the page regardless of the focus parameter.
 */
function normalizeNewTabUrlForComparison(rawUrl = '') {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return String(rawUrl).split(/[?#]/)[0] || rawUrl;
  }
}

function isTabHarborNewTabUrl(rawUrl = '') {
  const url = String(rawUrl || '');
  // Chrome maps the overridden new tab to chrome://newtab/; Edge (which can
  // also load this extension) maps it to edge://newtab/. When the auto-focus
  // redirect is disabled the tab keeps that URL, so it must still count as a
  // Tab Harbor page for the duplicate count and the close-extras banner.
  if (url === 'chrome://newtab/' || url === 'edge://newtab/') return true;
  // The current page IS a Tab Harbor new-tab page; compare normalized forms so
  // the ?focus=1 query (and any hash) does not break the match.
  return normalizeNewTabUrlForComparison(url) === normalizeNewTabUrlForComparison(window.location.href);
}

async function navigateCurrentTabToUrl(url) {
  if (!url) return false;
  // Prefer the dashboard's own cached tab id when it is still live — this
  // skips a chrome.tabs.query round-trip so the search navigation starts
  // immediately (a real-perceived-latency win on the search submit path).
  if (currentDashboardTabId != null) {
    try {
      await chrome.tabs.update(currentDashboardTabId, { url });
      return true;
    } catch {
      // Tab was replaced/closed; fall through to the query path.
    }
  }
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!activeTab?.id) return false;
  await chrome.tabs.update(activeTab.id, { url });
  return true;
}

async function openOrFocusUrl(url) {
  if (!url) return false;
  await chrome.tabs.create({ url, active: true });
  return true;
}

function syncSearchPlaceholder() {
  const input = document.getElementById('headerSearchInput');
  if (!input) return;
  const engine = runtimeGetSearchEngine ? runtimeGetSearchEngine() : 'default';
  let placeholder = '';
  if (engine === 'custom') {
    const customUrl = ((typeof themePreferences !== 'undefined' && themePreferences.customSearchUrl) || '').trim();
    placeholder = customUrl
      ? (runtimeT ? runtimeT('searchPlaceholderCustom') : 'Search with a custom engine...')
      : (runtimeT ? runtimeT('searchPlaceholderDefault') : 'Search with your default engine...');
  } else if (engine !== 'default') {
    const labelKey = SEARCH_ENGINE_LABEL_KEYS[engine] || '';
    const engineName = labelKey
      ? (runtimeT ? runtimeT(labelKey) : (runtimeSearchEnginePresets?.[engine]?.name || ''))
      : (runtimeSearchEnginePresets?.[engine]?.name || '');
    placeholder = runtimeT
      ? runtimeT('searchPlaceholderEngine', { engine: engineName })
      : `Search with ${engineName}...`;
  } else {
    placeholder = runtimeT ? runtimeT('searchPlaceholderDefault') : 'Search with your default engine...';
  }
  input.setAttribute('placeholder', placeholder);
  const hint = document.getElementById('headerSearchSuggestionsHint');
  if (hint) {
    hint.textContent = runtimeT ? runtimeT('suggestHintArrows') : 'Use ↑↓ to move, Enter to open';
  }
}

async function runDefaultSearch(query) {
  const text = String(query || '').trim();
  if (!text) return;

  const searchUrl = runtimeBuildSearchUrlForQuery ? runtimeBuildSearchUrlForQuery(text) : '';
  if (searchUrl) {
    let validSearchUrl = false;
    try {
      validSearchUrl = /^https?:$/.test(new URL(searchUrl).protocol);
    } catch {
      validSearchUrl = false;
    }
    if (validSearchUrl) {
      const navigated = await navigateCurrentTabToUrl(searchUrl).catch(() => false);
      if (navigated) return;
      // Navigation failed (rare) — fall through to the browser search path.
    } else {
      showToast(runtimeT ? runtimeT('toastInvalidCustomSearchUrl') : 'Invalid custom search URL, using browser default');
    }
  }

  if (chrome.search?.query) {
    await chrome.search.query({
      text,
      disposition: 'CURRENT_TAB',
    });
    return;
  }

  const fallbackUrl = `https://www.google.com/search?q=${encodeURIComponent(text)}`;
  await navigateCurrentTabToUrl(fallbackUrl);
}

/* ----------------------------------------------------------------
   SEARCH SUGGESTIONS — inline panel under the header search field
   ----------------------------------------------------------------
   Sources (union, de-duplicated by URL):
     1. open tabs in the current window (type 'tab')
     2. quick shortcuts (type 'shortcut')
     3. saved session tabs (type 'session')
     4. browser history (type 'history') — only when chrome.history exists
   The panel is keyboard-navigable (ArrowUp/Down, Enter, Escape) and follows
   the quiet visual language of the rest of the dashboard.
   ---------------------------------------------------------------- */

const SEARCH_SUGGESTION_SOURCES = ['tab', 'shortcut', 'bookmark', 'session', 'closed', 'history'];
const SEARCH_SUGGESTIONS_MAX = 12;
const SEARCH_HISTORY_CACHE_TTL_MS = 30000;
const SEARCH_SUGGESTION_DEBOUNCE_MS = 90;

function getSearchSuggestionsInput() {
  return document.getElementById('headerSearchInput');
}

function getSearchSuggestionsPanel() {
  return document.getElementById('headerSearchSuggestions');
}

function syncHeaderSearchChrome() {
  const input = getSearchSuggestionsInput();
  const clearBtn = document.getElementById('headerSearchClear');
  const kbdHint = document.getElementById('headerSearchKbd');
  const hasValue = Boolean(input && input.value.length > 0);
  if (clearBtn) clearBtn.hidden = !hasValue;
  if (kbdHint) kbdHint.hidden = hasValue;
}

function searchSuggestionsAvailable() {
  return typeof chrome !== 'undefined' && !!chrome.history && typeof chrome.history.search === 'function';
}

function getSearchSuggestionSectionLabel(type) {
  switch (type) {
    case 'tab': return runtimeT ? runtimeT('suggestSectionTabs') : 'Open tabs';
    case 'shortcut': return runtimeT ? runtimeT('suggestSectionShortcuts') : 'Quick links';
    case 'bookmark': return runtimeT ? runtimeT('suggestSectionBookmarks') : 'Bookmarks';
    case 'session': return runtimeT ? runtimeT('suggestSectionSessions') : 'Saved sessions';
    case 'closed': return runtimeT ? runtimeT('suggestSectionRecentlyClosed') : 'Recently closed';
    case 'history': return runtimeT ? runtimeT('suggestSectionHistory') : 'History';
    default: return '';
  }
}

let searchSuggestionSourcesCache = {
  shortcuts: null,
  sessions: null,
  listenerBound: false,
};

function bindSearchSuggestionCacheInvalidation() {
  if (searchSuggestionSourcesCache.listenerBound || !chrome.storage?.onChanged?.addListener) return;
  searchSuggestionSourcesCache.listenerBound = true;
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName && areaName !== 'local') return;
    if (Object.prototype.hasOwnProperty.call(changes, 'quickShortcuts')) {
      searchSuggestionSourcesCache.shortcuts = null;
    }
    if (Object.prototype.hasOwnProperty.call(changes, 'savedTabSessions')) {
      searchSuggestionSourcesCache.sessions = null;
      if (typeof renderReadingListPanel === 'function' && (deferredPanelOpen && drawerView === 'readingList')) {
        void renderReadingListPanel();
      }
    }
  });
}

async function loadSearchSuggestionSources() {
  bindSearchSuggestionCacheInvalidation();
  // Tabs come from the dashboard's own in-memory snapshot (already filtered to
  // the current window and canonicalized).
  const tabs = getRealTabs().map(tab => ({
    id: tab.id,
    url: tab.url,
    title: tab.title,
    favIconUrl: tab.favIconUrl || '',
    windowId: tab.windowId,
  }));

  const [shortcuts, sessions, closed] = await Promise.all([
    (async () => {
      if (Array.isArray(searchSuggestionSourcesCache.shortcuts)) {
        return searchSuggestionSourcesCache.shortcuts;
      }
      if (typeof globalThis.TabOutThemeControls?.getQuickShortcuts === 'function') {
        const loaded = await globalThis.TabOutThemeControls.getQuickShortcuts();
        searchSuggestionSourcesCache.shortcuts = Array.isArray(loaded) ? loaded : [];
        return searchSuggestionSourcesCache.shortcuts;
      }
      return [];
    })(),
    (async () => {
      if (Array.isArray(searchSuggestionSourcesCache.sessions)) {
        return searchSuggestionSourcesCache.sessions;
      }
      if (typeof runtimeGetSavedTabSessions === 'function') {
        const loaded = await runtimeGetSavedTabSessions();
        searchSuggestionSourcesCache.sessions = Array.isArray(loaded) ? loaded : [];
        return searchSuggestionSourcesCache.sessions;
      }
      return [];
    })(),
    (async () => {
      if (typeof getRecentlyClosedTabsList === 'function') {
        return await getRecentlyClosedTabsList().catch(() => []);
      }
      return [];
    })(),
  ]);

  const bookmarks = [];
  if (typeof bookmarksNodeMap !== 'undefined' && bookmarksNodeMap instanceof Map) {
    for (const node of bookmarksNodeMap.values()) {
      if (node && !node.folder && node.url) {
        bookmarks.push({
          url: node.url,
          title: node.title || node.url,
          label: Array.isArray(node.parentTitles) ? node.parentTitles.join(' / ') : '',
        });
      }
    }
  }

  return { tabs, shortcuts, bookmarks, sessions, closed };
}

async function loadSearchElsewhereTabs() {
  // Only the "current window" scope needs the radar — the all-windows scope
  // already lists those tabs as first-class suggestions.
  if (openTabsScope !== 'window') return [];
  const now = Date.now();
  if (searchElsewhereTabsCache && now - searchElsewhereTabsCacheTime < SEARCH_ELSEWHERE_CACHE_TTL_MS) {
    return searchElsewhereTabsCache;
  }
  try {
    const tabs = await chrome.tabs.query({});
    searchElsewhereTabsCache = (tabs || [])
      .filter(tab => tab?.url && /^(https?|file):/i.test(tab.url))
      .map(tab => ({ id: tab.id, url: tab.url, windowId: tab.windowId }));
    searchElsewhereTabsCacheTime = now;
    return searchElsewhereTabsCache;
  } catch {
    searchElsewhereTabsCache = null;
    searchElsewhereTabsCacheTime = 0;
    return [];
  }
}

async function loadSearchHistoryCache() {  if (!searchSuggestionsAvailable()) {
    searchSuggestionsHistoryCache = null;
    return [];
  }
  const now = Date.now();
  if (searchSuggestionsHistoryCache && now - searchSuggestionsHistoryCacheTime < SEARCH_HISTORY_CACHE_TTL_MS) {
    return searchSuggestionsHistoryCache;
  }
  try {
    // Empty text returns the most recent browsing history — exactly what a
    // default (no-query) suggestion panel wants. Deeper filtering happens
    // client-side against this bounded cache.
    const items = await chrome.history.search({
      text: '',
      maxResults: 20,
      startTime: 0,
    });
    searchSuggestionsHistoryCache = items.map(item => ({
      url: item.url,
      title: item.title || item.url,
      visitCount: item.visitCount || 0,
      lastVisitTime: item.lastVisitTime || 0,
    }));
    searchSuggestionsHistoryCacheTime = now;
    return searchSuggestionsHistoryCache;
  } catch (err) {
    if (isExtensionContextInvalidated(err)) recoverFromInvalidatedExtensionContext();
    console.warn('[tab-harbor] history search failed:', err);
    searchSuggestionsHistoryCache = null;
    return [];
  }
}

async function refreshSearchSuggestions(force = false) {
  const input = getSearchSuggestionsInput();
  const panel = getSearchSuggestionsPanel();
  if (!input || !panel) return;

  // Capture the generation at start; if the user submits the search (or the
  // page otherwise invalidates suggestions) mid-refresh, the in-flight
  // chrome.* calls become stale and their results are discarded instead of
  // being rendered — this keeps the suggestion refresh from contending with
  // the navigation's chrome.* calls in the extension page's API queue.
  const gen = searchSuggestionsGeneration;

  const query = input.value || '';
  if (query === searchSuggestionsQuery && !force) return;

  // The panel only ever shows for a non-empty query: empty input means no
  // suggestions, no matter who calls refresh (focus, tab change, debounce).
  if (!query) {
    closeSearchSuggestions();
    return;
  }

  searchSuggestionsQuery = query;

  const [sources, history] = await Promise.all([
    loadSearchSuggestionSources(),
    loadSearchHistoryCache(),
  ]);
  // A search was submitted (or the panel otherwise invalidated) while we were
  // awaiting chrome.* — discard this stale refresh instead of rendering it.
  if (gen !== searchSuggestionsGeneration) return;
  const allRows = [
    ...sources.tabs.map(tab => ({ type: 'tab', url: tab.url, title: tab.title || tab.url, favIconUrl: tab.favIconUrl, tabId: tab.id, windowId: tab.windowId })),
    ...sources.shortcuts.map(shortcut => ({ type: 'shortcut', url: shortcut.url, title: shortcut.label || shortcut.url, label: shortcut.label || '', favIconUrl: shortcut.icon || '' })),
    ...(sources.bookmarks || []).map(bm => ({ type: 'bookmark', url: bm.url, title: bm.title || bm.url, label: bm.label || '', favIconUrl: '' })),
    ...sources.sessions.map(session => ({
      type: 'session',
      url: session.url,
      title: session.title || session.url,
      label: session.label || '',
      favIconUrl: session.favIconUrl || '',
    })),
    ...(sources.closed || []).map(item => ({ type: 'closed', url: item.url, title: item.title || item.url, favIconUrl: item.favIconUrl || '' })),
    ...history.map(item => ({ type: 'history', url: item.url, title: item.title || item.url, favIconUrl: '', visitCount: item.visitCount, lastVisitTime: item.lastVisitTime })),
  ];

  let rows;
  if (typeof globalThis.TabHarborSearchSuggestions?.filterSuggestions === 'function') {
    rows = globalThis.TabHarborSearchSuggestions.filterSuggestions(allRows, query);
  } else {
    rows = allRows.slice(0, SEARCH_SUGGESTIONS_MAX);
  }

  // Flag suggestions already open in another window so the panel can say so
  // and activation can jump there instead of opening a duplicate.
  if (openTabsScope === 'window' && typeof globalThis.TabHarborSearchSuggestions?.annotateOpenElsewhere === 'function') {
    const radarTabs = await loadSearchElsewhereTabs();
    if (gen !== searchSuggestionsGeneration) return;
    const currentWindowIdForRadar = currentDashboardWindowId ?? openTabs[0]?.windowId ?? null;
    rows = globalThis.TabHarborSearchSuggestions.annotateOpenElsewhere(rows, radarTabs, currentWindowIdForRadar);
  }

  searchSuggestionsRows = rows;

  if (!rows.length) {
    closeSearchSuggestions();
    return;
  }

  openSearchSuggestions();
  renderSearchSuggestions(rows, query);
}

function renderSearchSuggestions(rows = [], query = '') {
  const panel = getSearchSuggestionsPanel();
  if (!panel) return;

  if (!rows.length) {
    panel.innerHTML = '';
    panel.hidden = true;
    const input = getSearchSuggestionsInput();
    if (input) input.setAttribute('aria-expanded', 'false');
    return;
  }

  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.type)) grouped.set(row.type, []);
    grouped.get(row.type).push(row);
  }

  let html = '';
  for (const type of SEARCH_SUGGESTION_SOURCES) {
    const groupRows = grouped.get(type);
    if (!groupRows || !groupRows.length) continue;
    const label = getSearchSuggestionSectionLabel(type);
    html += `<div class="header-search-suggestion-section" data-suggestion-section="${type}">`;
    if (label) html += `<div class="header-search-suggestion-section-label">${runtimeEscapeHtml ? runtimeEscapeHtml(label) : label}</div>`;
    groupRows.forEach(row => {
      const safeTitle = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(row.title || row.url || '') : String(row.title || row.url || '').replace(/"/g, '&quot;');
      const safeUrl = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(row.url || '') : String(row.url || '').replace(/"/g, '&quot;');
      const iconData = runtimeGetIconSources ? runtimeGetIconSources(row, 16, { allowExternalFavicon: row.type !== 'history' }) : { sources: [] };
      const faviconUrl = iconData.sources?.[0] || '';
      const fallbackUrl = iconData.sources?.[1] || '';
      const fallbackLabel = runtimeGetFallbackLabel ? runtimeGetFallbackLabel(row.title || row.url, iconData.hostname) : '';
      const safeFaviconUrl = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(faviconUrl) : String(faviconUrl).replace(/"/g, '&quot;');
      const safeFallbackUrl = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(fallbackUrl) : String(fallbackUrl).replace(/"/g, '&quot;');
      const elsewhere = row.openElsewhere || null;
      const elsewhereAttrs = elsewhere
        ? ` data-elsewhere-tab-id="${elsewhere.tabId != null ? elsewhere.tabId : ''}" data-elsewhere-window-id="${elsewhere.windowId != null ? elsewhere.windowId : ''}"`
        : '';
      const elsewhereLabel = runtimeT ? runtimeT('suggestionOpenElsewhere') : 'Other window';
      const elsewhereBadge = elsewhere
        ? `<span class="header-search-suggestion-badge">${runtimeEscapeHtml ? runtimeEscapeHtml(elsewhereLabel) : elsewhereLabel}</span>`
        : '';
      html += `<div class="header-search-suggestion-row" role="option" data-suggestion-type="${row.type}" data-suggestion-url="${safeUrl}" data-suggestion-tab-id="${row.tabId != null ? row.tabId : ''}"${elsewhereAttrs} aria-selected="false" tabindex="-1">
        <span class="header-search-suggestion-icon">${faviconUrl ? `<img src="${safeFaviconUrl}" alt="" data-fallback-src="${safeFallbackUrl}">` : ''}</span>
        <span class="header-search-suggestion-title">${runtimeEscapeHtml ? runtimeEscapeHtml(row.title || row.url) : String(row.title || row.url)}</span>
        <span class="header-search-suggestion-url">${runtimeEscapeHtml ? runtimeEscapeHtml(row.url || '') : String(row.url || '')}</span>
        ${elsewhereBadge}
      </div>`;
    });
    html += '</div>';
  }

  panel.innerHTML = html;
  panel.hidden = false;
  const input = getSearchSuggestionsInput();
  if (input) input.setAttribute('aria-expanded', 'true');
  setupSearchSuggestionImageFallbacks(panel);
}

function setupSearchSuggestionImageFallbacks(panel) {
  panel.querySelectorAll('img[data-fallback-src]').forEach(img => {
    if (img.dataset.errorHandlerAttached) return;
    img.addEventListener('error', function handleSuggestionIconError() {
      const fallbackSrc = this.dataset.fallbackSrc;
      if (fallbackSrc && this.dataset.fallbackApplied !== 'true') {
        this.dataset.fallbackApplied = 'true';
        this.src = fallbackSrc;
        return;
      }
      this.style.display = 'none';
    });
    img.dataset.errorHandlerAttached = 'true';
  });
}

function openSearchSuggestions() {
  const panel = getSearchSuggestionsPanel();
  if (!panel) return;
  searchSuggestionsOpen = true;
  searchSuggestionsSelectedIndex = -1;
  panel.hidden = false;
}

function closeSearchSuggestions({ restoreFocus = false } = {}) {
  const panel = getSearchSuggestionsPanel();
  if (panel) {
    panel.hidden = true;
    panel.innerHTML = '';
  }
  const input = getSearchSuggestionsInput();
  if (input) input.setAttribute('aria-expanded', 'false');
  searchSuggestionsOpen = false;
  searchSuggestionsSelectedIndex = -1;
  searchSuggestionsRows = [];
  searchSuggestionsQuery = '';
  if (searchSuggestionsDebounceTimer) {
    clearTimeout(searchSuggestionsDebounceTimer);
    searchSuggestionsDebounceTimer = null;
  }
  // Invalidate any in-flight suggestion refresh so its pending chrome.* calls
  // are discarded (their results would be stale anyway) and do not contend
  // with the navigation's chrome.* calls in the extension page API queue.
  searchSuggestionsGeneration += 1;
  if (restoreFocus && input) input.focus({ preventScroll: true });
}

function selectSearchSuggestionIndex(nextIndex) {
  const rows = Array.from(document.querySelectorAll('.header-search-suggestion-row'));
  if (!rows.length) return;
  const count = rows.length;
  if (nextIndex < 0) nextIndex = count - 1;
  if (nextIndex >= count) nextIndex = 0;
  searchSuggestionsSelectedIndex = nextIndex;

  rows.forEach((row, index) => {
    const selected = index === nextIndex;
    row.classList.toggle('is-selected', selected);
    row.setAttribute('aria-selected', String(selected));
    if (selected) {
      row.scrollIntoView({ block: 'nearest' });
    }
  });
}

async function focusSearchSuggestionTab(numericTabId) {
  try {
    const targetTab = await chrome.tabs.get(numericTabId);
    if (targetTab?.id == null) return false;
    await chrome.tabs.update(targetTab.id, { active: true });
    await chrome.windows.update(targetTab.windowId, { focused: true });
    if (typeof syncChromeTabGroupExpansionForTab === 'function') {
      await syncChromeTabGroupExpansionForTab(targetTab);
    }
    return true;
  } catch {
    return false;
  }
}

async function activateSearchSuggestion(row, { openInNewTab = false } = {}) {
  if (!row) return;
  const type = row.dataset.suggestionType || '';
  const url = row.dataset.suggestionUrl || '';
  const tabId = row.dataset.suggestionTabId || '';
  const elsewhereTabId = row.dataset.elsewhereTabId || '';

  // Already open in another window: jump there instead of opening a duplicate.
  if (elsewhereTabId && !openInNewTab) {
    const numericElsewhereTabId = getTabIdValue(elsewhereTabId);
    if (numericElsewhereTabId != null) {
      closeSearchSuggestions();
      if (await focusSearchSuggestionTab(numericElsewhereTabId)) return;
    }
  }

  if (type === 'tab' && tabId && !openInNewTab) {
    const numericTabId = getTabIdValue(tabId);
    if (numericTabId != null) {
      closeSearchSuggestions();
      if (await focusSearchSuggestionTab(numericTabId)) return;
    }
  }

  if (!url) return;
  closeSearchSuggestions();
  if (openInNewTab) {
    await chrome.tabs.create({ url, active: false }).catch(err => {
      if (isExtensionContextInvalidated(err)) recoverFromInvalidatedExtensionContext();
      console.warn('[tab-harbor] failed to open suggestion in new tab:', err);
    });
    return;
  }
  await openOrFocusUrl(url);
}

async function handleSearchSuggestionKeydown(e) {
  const input = getSearchSuggestionsInput();
  if (!input || document.activeElement !== input) return;

  // An Enter while the input method editor (IME) is composing a candidate —
  // e.g. a Chinese/Japanese input method where Enter confirms the chosen
  // word — must NOT submit the search. Block the default submit and return;
  // the search runs only on a "real" Enter outside composition.
  if (e.key === 'Enter' && (searchSuggestionsIsComposing || e.isComposing)) {
    e.preventDefault();
    return;
  }

  // Enter always starts the search here (one event-loop turn earlier than the
  // form submit), whether or not the suggestion panel is open. The panel is
  // only relevant for picking a highlighted row.
  if (e.key === 'Enter') {
    // A key-repeat or fast double-press can fire a second Enter keydown while
    // the first search is still awaiting its chrome.* calls. Guard the keydown
    // path itself (the flag also gates the form-submit duplicate).
    if (searchSubmitInFlight) {
      e.preventDefault();
      return;
    }
    if (searchSuggestionsOpen) {
      const selected = document.querySelector('.header-search-suggestion-row.is-selected');
      if (selected) {
        e.preventDefault();
        await activateSearchSuggestion(selected, { openInNewTab: e.ctrlKey || e.metaKey });
        return;
      }
    }
    // Nothing selected: start the search immediately from the keydown so the
    // navigation begins a full event-loop turn earlier than waiting for the
    // form submit. Prevent the submit listener from running it a second time.
    e.preventDefault();
    const query = input.value || '';
    closeSearchSuggestions();
    // Stop any pending self-focus retries before we navigate away — a timer
    // firing during the teardown adds nothing and can contend with the
    // navigation's chrome.* calls.
    cancelSearchFocusRetryIfInteracting();
    searchSubmitInFlight = true;
    try {
      await runDefaultSearch(query);
    } finally {
      // preventDefault on keydown stops the form submit, so the flag is never
      // consumed by the submit listener; clear it here (a navigation usually
      // unloads the page anyway, but an empty query must not leave it stuck).
      searchSubmitInFlight = false;
    }
    return;
  }

  if (!searchSuggestionsOpen) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    selectSearchSuggestionIndex(searchSuggestionsSelectedIndex + 1);
    return;
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    selectSearchSuggestionIndex(searchSuggestionsSelectedIndex - 1);
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    closeSearchSuggestions({ restoreFocus: true });
    return;
  }
}

function shouldAutoFocusSearchField() {
  const active = document.activeElement;
  if (!active) return true;
  if (active.id === 'headerSearchInput') return false;
  // Never steal focus from another form field the user may be typing in.
  const tag = active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false;
  if (active.isContentEditable) return false;
  return true;
}

// Retry schedule for claiming the search-field focus on new-tab load.
// Chrome focuses the omnibox after a fresh newtab (Ctrl+T) renders, which can
// override an earlier focus() call. Refresh-on-the-same-tab usually keeps the
// focus, which is why Ctrl+T behaves differently. We retry across a wide
// window (up to ~5s) with increasing delays, and stop as soon as the input
// holds focus or the user interacts with the page.
const SEARCH_FOCUS_RETRY_DELAYS_MS = [150, 400, 900, 1800, 3200, 5000];
let searchFocusRetryTimer = null;
let searchFocusRetryAttempt = 0;

function focusSearchFieldOnForeground() {
  // The auto-focus search toggle (Desk settings → Features) gates all
  // foreground auto-focus, including the window focus / visibilitychange
  // listeners below.
  if (typeof themePreferences !== 'undefined' && themePreferences.autoFocusSearchEnabled === false) return;
  if (!shouldAutoFocusSearchField()) return;
  const input = getSearchSuggestionsInput();
  if (!input) return;
  // Avoid re-focusing in the same tick as a user click that just landed on
  // another control (focusin fires after pointerdown on some platforms).
  if (Date.now() < searchSuggestionsFocusGuardUntil) return;
  input.focus({ preventScroll: true });
  // Verify the focus actually landed; if the browser grabbed it back (e.g. the
  // omnibox on a fresh newtab), retry on a short schedule.
  scheduleSearchFocusVerification();
}

function scheduleSearchFocusVerification() {
  if (searchFocusRetryTimer) clearTimeout(searchFocusRetryTimer);
  searchFocusRetryTimer = null;
  searchFocusRetryAttempt = 0;
  const verify = () => {
    const input = getSearchSuggestionsInput();
    // The user took over (clicked elsewhere / typed) — stop retrying.
    if (!input || document.activeElement === input) return;
    if (!shouldAutoFocusSearchField()) return;
    if (Date.now() < searchSuggestionsFocusGuardUntil) return;
    if (searchFocusRetryAttempt >= SEARCH_FOCUS_RETRY_DELAYS_MS.length) return;
    const delay = SEARCH_FOCUS_RETRY_DELAYS_MS[searchFocusRetryAttempt];
    searchFocusRetryAttempt += 1;
    searchFocusRetryTimer = setTimeout(() => {
      searchFocusRetryTimer = null;
      // Re-check right before focusing: if the user has since taken over
      // (keyboard-navigated into another form field or contenteditable), do
      // not yank focus away from them.
      if (!shouldAutoFocusSearchField()) return;
      input.focus({ preventScroll: true });
      verify();
    }, delay);
  };
  verify();
}

// A user interaction with the page (focus landed back on a page control) means
// the user is using the workspace, not aiming at self-focus; stop retrying so
// we never yank focus mid-session.
function cancelSearchFocusRetryIfInteracting() {
  if (searchFocusRetryTimer) clearTimeout(searchFocusRetryTimer);
  searchFocusRetryTimer = null;
  searchFocusRetryAttempt = SEARCH_FOCUS_RETRY_DELAYS_MS.length; // exhausted
}

/**
 * Setup search-field focus + suggestion panel wiring. Called once from
 * initializeDashboardRuntime so all listeners attach after the DOM is ready.
 */
function setupSearchSuggestions() {
  const input = getSearchSuggestionsInput();
  const panel = getSearchSuggestionsPanel();
  if (!input || !panel) return;

  const onFocus = () => {
    // Focus alone must NOT open the panel — suggestions appear only once the
    // user starts typing (see the input listener below).
    if (getSearchSuggestionsInput()?.value) {
      void refreshSearchSuggestions(true);
    }
  };
  input.addEventListener('focus', onFocus);

  // IME composition tracking: Enter inside composition confirms the selected
  // candidate (e.g. Chinese input methods) and must not submit the search.
  input.addEventListener('compositionstart', () => {
    searchSuggestionsIsComposing = true;
  });
  input.addEventListener('compositionend', () => {
    searchSuggestionsIsComposing = false;
  });

  input.addEventListener('input', () => {
    syncHeaderSearchChrome();
    // Only a non-empty query shows suggestions; clearing the field hides them.
    const query = input.value || '';
    if (!query) {
      closeSearchSuggestions();
      return;
    }
    if (searchSuggestionsDebounceTimer) clearTimeout(searchSuggestionsDebounceTimer);
    searchSuggestionsDebounceTimer = setTimeout(() => {
      searchSuggestionsDebounceTimer = null;
      void refreshSearchSuggestions(true);
    }, SEARCH_SUGGESTION_DEBOUNCE_MS);
  });
  syncHeaderSearchChrome();

  input.addEventListener('keydown', (e) => {
    void handleSearchSuggestionKeydown(e);
  });

  // Clicking anywhere in the pill shell (the icon or the surrounding padding,
  // but not the input itself) focuses the search input. Clicking the input is
  // already handled natively; clicking a suggestion row is handled by the
  // panel listener below and must not be redirected here.
  const shell = document.querySelector('.header-search-shell');
  if (shell) {
    shell.addEventListener('click', (e) => {
      if (e.target.closest('#headerSearchInput')) return;
      cancelSearchFocusRetryIfInteracting();
      input.focus({ preventScroll: true });
    });
  }

  // Clicking a suggestion row activates it (Ctrl/Cmd opens in new tab).
  panel.addEventListener('mousedown', (e) => {
    // Prevent the input from losing focus before the click handler runs.
    e.preventDefault();
  });
  panel.addEventListener('click', async (e) => {
    const row = e.target.closest('.header-search-suggestion-row');
    if (!row) return;
    e.preventDefault();
    e.stopPropagation();
    await activateSearchSuggestion(row, { openInNewTab: e.ctrlKey || e.metaKey });
  });

  // Close when the user clicks anywhere outside the search form.
  document.addEventListener('pointerdown', (e) => {
    if (!searchSuggestionsOpen) return;
    if (e.target.closest('#headerSearchForm')) return;
    closeSearchSuggestions();
  });

  // The user clicked into the page: they are using the workspace, not waiting
  // for the search field to claim focus. Stop the self-focus retry loop.
  document.addEventListener('pointerdown', () => {
    cancelSearchFocusRetryIfInteracting();
  }, { capture: true, passive: true });

  // Same for keyboard navigation: once the user presses a key (Tab, arrows,
  // typing elsewhere), they have taken over — never steal focus on the next
  // retry tick.
  document.addEventListener('keydown', () => {
    cancelSearchFocusRetryIfInteracting();
  }, { capture: true, passive: true });

  // Refresh the panel when tabs change (openTabs re-render) so open-tab
  // suggestions stay current while the panel is open.
  if (typeof window.__tabHarborSuggestionsRefresh === 'undefined') {
    window.__tabHarborSuggestionsRefresh = () => {
      if (searchSuggestionsOpen) void refreshSearchSuggestions(true);
    };
  }
}


/**
 * groupTabsWithStaleRetry(tabIds)
 *
 * chrome.tabs.group fails atomically when any id is invalid (a tab closed or
 * was replaced between render and click). Drop ids that no longer exist —
 * verified with chrome.tabs.get — and retry once with the survivors; if that
 * still fails (or nothing was stale), rethrow so the caller can toast.
 * Returns { groupId, mergedTabIds } so callers can report/clean up using the
 * actual tabs that were grouped, not the pre-retry list.
 */
async function groupTabsWithStaleRetry(tabIds) {
  const initialIds = (tabIds || []).map(Number).filter(Number.isFinite);
  try {
    const groupId = await chrome.tabs.group({ tabIds: initialIds });
    return { groupId, mergedTabIds: initialIds };
  } catch (err) {
    const liveIds = [];
    for (const id of initialIds) {
      try { await chrome.tabs.get(id); liveIds.push(id); } catch { /* stale */ }
    }
    if (liveIds.length === 0 || liveIds.length === initialIds.length) throw err;
    const groupId = await chrome.tabs.group({ tabIds: liveIds });
    return { groupId, mergedTabIds: liveIds };
  }
}

/**
 * groupTabsWithStaleRetryIntoGroup(groupId, tabIds)
 *
 * Same stale-retry contract as groupTabsWithStaleRetry, but joins an existing
 * Chrome tab group instead of creating a new one. Used by drag-into-Chrome-group
 * so a single closed tab cannot silently abort the whole move while still
 * surfacing real API failures (e.g. pinned tabs).
 */
async function groupTabsWithStaleRetryIntoGroup(groupId, tabIds) {
  const initialIds = (tabIds || []).map(Number).filter(Number.isFinite);
  try {
    return await chrome.tabs.group({ groupId, tabIds: initialIds });
  } catch (err) {
    const liveIds = [];
    for (const id of initialIds) {
      try { await chrome.tabs.get(id); liveIds.push(id); } catch { /* stale */ }
    }
    if (liveIds.length === 0 || liveIds.length === initialIds.length) throw err;
    return chrome.tabs.group({ groupId, tabIds: liveIds });
  }
}

/**
 * ungroupTabsWithStaleRetry(tabIds)
 *
 * Retry ungroup with only live tab ids when the first atomic call fails. If no
 * ids survive or none were stale, rethrow so callers can show a failure instead
 * of silently writing local state that contradicts the browser.
 */
async function ungroupTabsWithStaleRetry(tabIds) {
  const initialIds = (tabIds || []).map(Number).filter(Number.isFinite);
  if (!initialIds.length) return;
  try {
    return await chrome.tabs.ungroup(initialIds);
  } catch (err) {
    const liveIds = [];
    for (const id of initialIds) {
      try { await chrome.tabs.get(id); liveIds.push(id); } catch { /* stale */ }
    }
    if (liveIds.length === 0 || liveIds.length === initialIds.length) throw err;
    return chrome.tabs.ungroup(liveIds);
  }
}

/**
 * closeTabOutDupes()
 *
 * Closes all duplicate Tab Harbor new-tab pages except the current one.
 * The close itself goes through closeTabsSafely so the shared
 * window-last-tab protection applies: a window whose ONLY tab would be
 * closed keeps it instead of closing the window.
 */
async function closeTabOutDupes() {
  const allTabs = await queryTabsForDashboardWindow();
  const currentWindow = await chrome.windows.getCurrent();
  const tabOutTabs = allTabs.filter(t => isTabHarborNewTabUrl(t.url));

  if (tabOutTabs.length <= 1) return;

  // Keep the active Tab Harbor tab in the CURRENT window — that's the one the
  // user is looking at right now. Falls back to any active one, then the first.
  const keep =
    tabOutTabs.find(t => t.active && t.windowId === currentWindow.id) ||
    tabOutTabs.find(t => t.active) ||
    tabOutTabs[0];
  const toClose = tabOutTabs.filter(t => t.id !== keep.id).map(t => t.id);
  if (toClose.length > 0) await closeTabsSafely(toClose, { playSound: false });
  await fetchOpenTabs();
}

/**
 * discardTab(tabId)
 *
 * Discards (unloads) a tab to free memory while keeping it in the tab bar.
 * Chrome's discard API puts the tab to sleep; clicking it later will reload.
 */
async function discardTab(tabId) {
  if (!tabId) return false;
  try {
    const discardedTab = await chrome.tabs.discard(Number(tabId));
    const returnedTabId = Number(discardedTab?.id);
    if (Number.isFinite(returnedTabId) && returnedTabId >= 0 && returnedTabId !== Number(tabId)) {
      await queueSessionGroupTabReplacementMigration(returnedTabId, Number(tabId));
    }
    return true;
  } catch (err) {
    console.error('Failed to discard tab:', err);
    return false;
  }
}

// Restoring a session can create many background tabs at once. Keep one
// event-driven queue for their post-navigation sleep operation instead of one
// 100 ms polling loop per tab. The timeout is only the first retry deadline;
// it must never silently abandon a tab that is still loading.
const RESTORED_TAB_DISCARD_TIMEOUT_MS = 15000;
const RESTORED_TAB_DISCARD_RETRY_MS = 1000;
const restoredTabDiscardQueue = new Map();
let restoredTabDiscardDeadlineTimer = null;
let restoredTabDiscardListenersAttached = false;

function getRestoredTabNavigationIdentity(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (typeof runtimeGetCanonicalTabUrl === 'function') {
    try {
      return String(runtimeGetCanonicalTabUrl(raw) || raw);
    } catch {}
  }
  try {
    return new URL(raw).href;
  } catch {
    return raw;
  }
}

// Only a real web destination proves a committed navigation worth sleeping.
// Error and interstitial pages (chrome-error://chromewebdata/,
// about:blank#blocked, browser-internal urls) also report status 'complete',
// but discarding one would sleep a tab that holds no restored content and can
// never reload the saved URL.
function isWebNavigationUrl(url) {
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'http:' || protocol === 'https:' || protocol === 'file:' || protocol === 'ftp:';
  } catch {
    return false;
  }
}

function isRestoredTabNavigationReady(liveTab, targetUrl, changeInfo = {}) {
  const liveUrl = String(changeInfo?.url || liveTab?.url || '').trim();
  if (!liveUrl || liveUrl === 'about:blank' || liveUrl === 'chrome://newtab/' || liveUrl === 'edge://newtab/') return false;

  // The normal case should match the saved URL. A completed redirect is also
  // safe to sleep: the tab has a committed destination, while a loading
  // redirect is left alone until Chrome reports the completed state.
  if (getRestoredTabNavigationIdentity(liveUrl) === getRestoredTabNavigationIdentity(targetUrl)) return true;
  // The completed-redirect fallback must never accept an error page: a failed
  // load lands on chrome-error://chromewebdata/ with status 'complete', which
  // looks exactly like a finished redirect unless the destination is checked.
  if (!isWebNavigationUrl(getRestoredTabNavigationIdentity(liveUrl))) return false;
  return changeInfo?.status === 'complete' || liveTab?.status === 'complete';
}

function removeRestoredTabDiscard(tabId) {
  restoredTabDiscardQueue.delete(Number(tabId));
  scheduleRestoredTabDiscardDeadline();
}

function scheduleRestoredTabDiscardDeadline() {
  if (restoredTabDiscardDeadlineTimer != null) {
    clearTimeout(restoredTabDiscardDeadlineTimer);
    restoredTabDiscardDeadlineTimer = null;
  }
  let nextDeadline = Infinity;
  for (const entry of restoredTabDiscardQueue.values()) {
    nextDeadline = Math.min(nextDeadline, entry.deadline);
  }
  if (!Number.isFinite(nextDeadline)) return;

  restoredTabDiscardDeadlineTimer = setTimeout(() => {
    restoredTabDiscardDeadlineTimer = null;
    const now = Date.now();
    for (const [tabId, entry] of restoredTabDiscardQueue.entries()) {
      if (entry.deadline > now) continue;
      // A slow navigation must not opt out of the restore-sleep contract. The
      // normal path is tabs.onUpdated; this state check is the missed-event
      // fallback. If the tab is still blank/active or Chrome rejects the
      // discard, keep it queued and retry instead of leaving a fully-live
      // restored page behind forever.
      entry.deadline = now + RESTORED_TAB_DISCARD_RETRY_MS;
      void chrome.tabs.get(Number(tabId))
        .then(liveTab => tryDiscardRestoredTabAfterCommit(Number(tabId), liveTab))
        .catch(() => removeRestoredTabDiscard(Number(tabId)));
    }
    scheduleRestoredTabDiscardDeadline();
  }, Math.max(0, nextDeadline - Date.now()));
}

async function tryDiscardRestoredTabAfterCommit(tabId, liveTab, changeInfo = {}) {
  const numericId = Number(tabId);
  const entry = restoredTabDiscardQueue.get(numericId);
  if (!entry) return false;
  if (!isRestoredTabNavigationReady(liveTab, entry.targetUrl, changeInfo)) return false;
  // Chrome refuses to discard the active tab. Keep the request alive so a
  // transient activation during restore does not permanently defeat sleep.
  if (liveTab?.active === true) return false;

  const discarded = await discardTab(numericId);
  if (discarded) {
    removeRestoredTabDiscard(numericId);
  } else {
    entry.deadline = Date.now() + RESTORED_TAB_DISCARD_RETRY_MS;
    scheduleRestoredTabDiscardDeadline();
  }
  return discarded;
}

function ensureRestoredTabDiscardListeners() {
  if (restoredTabDiscardListenersAttached || typeof chrome === 'undefined') return;
  const onUpdated = chrome.tabs?.onUpdated;
  const onRemoved = chrome.tabs?.onRemoved;
  if (!onUpdated || typeof onUpdated.addListener !== 'function') return;

  onUpdated.addListener((tabId, changeInfo, tab) => {
    void tryDiscardRestoredTabAfterCommit(tabId, tab, changeInfo);
  });
  if (onRemoved && typeof onRemoved.addListener === 'function') {
    onRemoved.addListener(tabId => removeRestoredTabDiscard(tabId));
  }
  const onActivated = chrome.tabs?.onActivated;
  if (onActivated && typeof onActivated.addListener === 'function') {
    onActivated.addListener(activeInfo => {
      const tabId = Number(activeInfo?.tabId);
      if (!Number.isFinite(tabId) || !restoredTabDiscardQueue.has(tabId)) return;
      void chrome.tabs.get(tabId)
        .then(liveTab => tryDiscardRestoredTabAfterCommit(tabId, liveTab))
        .catch(() => removeRestoredTabDiscard(tabId));
    });
  }
  restoredTabDiscardListenersAttached = true;
}

/**
 * discardRestoredTabAfterCommit(tabId, targetUrl)
 *
 * Discards a freshly-created restored tab once its navigation has committed
 * (the tab's url is no longer blank/about:blank). Discarding a tab while its
 * navigation is still pending cancels the navigation and resets the tab to
 * about:blank in Edge — the recorded URL is lost and activating the tab later
 * would reload a blank page instead of the saved page. A one-time current-tab
 * check handles an already-committed navigation; otherwise tabs.onUpdated
 * drives the work. A shared retry timer handles missed update events and
 * transient active/discard failures; the request is removed only after a
 * successful discard or tab removal. Fire-and-forget: the restored id list
 * is unaffected (discard keeps the tab id), and failures are retried quietly.
 */
function discardRestoredTabAfterCommit(tabId, targetUrl) {
  const numericId = Number(tabId);
  if (!Number.isFinite(numericId)) return;
  restoredTabDiscardQueue.set(numericId, {
    targetUrl: String(targetUrl || ''),
    deadline: Date.now() + RESTORED_TAB_DISCARD_TIMEOUT_MS,
  });
  ensureRestoredTabDiscardListeners();
  scheduleRestoredTabDiscardDeadline();

  // The navigation may have committed before tabs.create resolved, in which
  // case Chrome will not emit another update for us. Check exactly once; do
  // not turn that race into a per-tab polling loop.
  void chrome.tabs.get(numericId)
    .then(liveTab => tryDiscardRestoredTabAfterCommit(numericId, liveTab))
    .catch(() => removeRestoredTabDiscard(numericId));
}


/* ----------------------------------------------------------------
   IN-MEMORY STORE FOR OPEN-TAB GROUPS
   ---------------------------------------------------------------- */
let domainGroups = [];


/* ----------------------------------------------------------------
   HELPER: filter out browser-internal pages
   ---------------------------------------------------------------- */

/**
 * getRealTabs()
 *
 * Returns tabs that are real web pages — no chrome://, extension
 * pages, about:blank, etc.
 */
function getRealTabs() {
  return openTabs.filter(t => {
    const url = t.url || '';
    if (runtimeIsRestorableTabUrl) return runtimeIsRestorableTabUrl(url);
    return (
      !url.startsWith('chrome://') &&
      !url.startsWith('chrome-extension://') &&
      !url.startsWith('about:') &&
      !url.startsWith('edge://') &&
      !url.startsWith('brave://')
    );
  });
}


/**
 * updateOpenTabsStat(realTabs)
 *
 * Footer "open tabs" count. Counts the same tabs the cards list, so Tab
 * Harbor's own page and other browser-internal pages are not included.
 */
function updateOpenTabsStat(realTabs = getRealTabs()) {
  const statTabs = document.getElementById('statTabs');
  if (statTabs) statTabs.textContent = realTabs.length;
}


async function appendTabsToScratchpad(tabs = []) {
  const text = buildGroupLinksText(tabs, { markdown: true });
  if (!text) {
    showToast(runtimeT ? runtimeT('copyGroupLinksEmpty') : 'No links to copy');
    return;
  }
  try {
    const stored = await chrome.storage.local.get('deskScratchpad');
    const base = String(stored?.deskScratchpad || '').replace(/\s+$/, '');
    const next = base ? `${base}\n\n${text}` : text;
    await chrome.storage.local.set({ deskScratchpad: next });
    const input = document.getElementById('deskScratchpadInput');
    if (input) {
      input.value = next;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (typeof switchDeskDrawerView === 'function') await switchDeskDrawerView('todos');
    if (typeof setDeferredPanelOpen === 'function') setDeferredPanelOpen(true);
    showToast(runtimeT
      ? runtimeT('toastLinksAddedToNotes', { count: text.split('\n').length })
      : 'Added to notes');
  } catch {
    showToast(runtimeT ? runtimeT('toastNoteSaveFailed') : 'Could not update notes');
  }
}

function buildGroupLinksText(tabs = [], { markdown = true } = {}) {
  const lines = [];
  const seen = new Set();
  for (const tab of tabs) {
    const url = String(tab?.url || '').trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = String(tab?.title || '').trim() || url;
    lines.push(markdown
      ? `- [${title.replace(/([\[\]])/g, '\\$1')}](${url})`
      : url);
  }
  return lines.join('\n');
}

async function pinBookmarkAsQuickShortcut(url, label = '') {
  const controls = globalThis.TabOutThemeControls;
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return;
  if (!controls?.getQuickShortcuts || !controls?.saveQuickShortcuts) {
    showToast(runtimeT ? runtimeT('toastBookmarkPinFailed') : 'Could not add quick link');
    return;
  }
  try {
    const shortcuts = await controls.getQuickShortcuts();
    if (shortcuts.some(item => item.url === cleanUrl)) {
      showToast(runtimeT ? runtimeT('toastBookmarkAlreadyPinned') : 'Already a quick link');
      return;
    }
    await controls.saveQuickShortcuts([
      ...shortcuts,
      { url: cleanUrl, label: String(label || '').trim(), icon: '', iconKind: 'site' },
    ]);
    if (typeof renderQuickShortcuts === 'function') await renderQuickShortcuts();
    showToast(runtimeT ? runtimeT('toastBookmarkPinned') : 'Pinned as quick link');
  } catch {
    showToast(runtimeT ? runtimeT('toastBookmarkPinFailed') : 'Could not add quick link');
  }
}

async function copyGroupLinks(tabs = [], { markdown = true } = {}) {
  const text = buildGroupLinksText(tabs, { markdown });
  if (!text) {
    showToast(runtimeT ? runtimeT('copyGroupLinksEmpty') : 'No links to copy');
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    showToast(runtimeT ? runtimeT('toastCopyFailed') : 'Could not copy');
    return false;
  }
  const count = text.split('\n').length;
  showToast(runtimeT
    ? runtimeT(markdown ? 'toastGroupLinksCopiedMarkdown' : 'toastGroupLinksCopiedUrls', { count })
    : `Copied ${count} links`);
  return true;
}

function applyZenModeState() {
  document.body.classList.toggle('zen-mode', zenModeEnabled);
  const trigger = document.getElementById('zenModeTrigger');
  if (!trigger) return;
  trigger.setAttribute('aria-pressed', zenModeEnabled ? 'true' : 'false');
  trigger.classList.toggle('is-active', zenModeEnabled);
}

function setThemeAdvancedOpen(open) {
  themeAdvancedOpen = Boolean(open);
  const panel = document.getElementById('themeMenuAppearancePanel');
  if (panel) panel.dataset.advancedOpen = themeAdvancedOpen ? 'true' : 'false';
  document.querySelectorAll('[data-action="toggle-theme-advanced"]').forEach(button => {
    button.setAttribute('aria-expanded', String(themeAdvancedOpen));
  });
}

function setZenMode(enabled) {
  const next = Boolean(enabled);
  if (next === zenModeEnabled) return;
  zenModeEnabled = next;
  if (next) {
    // Focus mode is a dead end if a floating panel stays open behind it.
    if (typeof setThemeMenuOpen === 'function') setThemeMenuOpen(false);
    if (typeof setDeferredPanelOpen === 'function') setDeferredPanelOpen(false);
    if (typeof setLeftDrawerOpen === 'function') setLeftDrawerOpen(false);
  }
  applyZenModeState();
  showToast(runtimeT
    ? runtimeT(next ? 'zenModeOn' : 'zenModeOff')
    : (next ? 'Focus mode · press F to exit' : 'Focus mode off'));
}

/* ----------------------------------------------------------------
   OVERFLOW CHIPS ("+N more" expand button in domain cards)
   ---------------------------------------------------------------- */

/**
 * buildPageChipHtml(tab, group, urlCounts, collapsed)
 *
 * Renders one open-tab row. Used for both the visible rows and the overflow
 * rows (collapsed = true) so every row is identical: drag handle, sort id,
 * group id, selection highlight and aria state. Collapsed rows stay in the
 * list as direct children — hidden with a CSS class — so the drag machinery
 * (placeholder, drop index, order save) treats them like any other row.
 */
function buildPageChipHtml(tab, group, urlCounts = {}, collapsed = false) {
  // Placeholder rows represent a tab id the openTabs snapshot has not
  // materialized yet. They must not look like a real row with destructive
  // controls (sleep) or an empty accessible name (C16).
  const isPlaceholder = !tab.url && !tab.title && tab.id != null;
  let label = isPlaceholder
    ? (runtimeT ? runtimeT('chromeGroupPlaceholder') : 'Loading…')
    : cleanTitle(smartTitle(stripTitleNoise(tab.title || ''), tab.url), group?.domain || '');
  // For localhost tabs, prepend port number so you can tell projects apart
  if (!isPlaceholder) {
    try {
      const parsed = new URL(tab.url);
      if (parsed.hostname === 'localhost' && parsed.port) label = `${parsed.port} ${label}`;
    } catch {}
  }
  const count    = urlCounts[tab.url] || 1;
  const sortId = getPrimaryTabOrderToken(tab);
  const isSelected = selectedPageChipIds.has(String(sortId || ''));
  const isActiveTab = Boolean(tab.active);
  const isAudible = Boolean(tab.audible);
  const isPinned = Boolean(tab.pinned);
  // Tabs untouched for a day fade a touch so the desk quietly shows what has
  // been left open; the row stays fully functional and readable.
  const isStale = !isPlaceholder
    && !isActiveTab
    && !tab.discarded
    && Number.isFinite(Number(tab.lastAccessed))
    && Date.now() - Number(tab.lastAccessed) > 24 * 60 * 60 * 1000;
  const chipClass = `${count > 1 ? ' chip-has-dupes' : ''}${tab.discarded ? ' page-chip--discarded' : ''}${isActiveTab ? ' page-chip--active' : ''}${isSelected ? ' is-selected' : ''}${isPlaceholder ? ' page-chip--placeholder' : ''}${isStale ? ' is-stale' : ''}${collapsed ? ' page-chip--collapsed' : ''}`;
  const statusIndicators = !isPlaceholder && (isActiveTab || isAudible || isPinned)
    ? `<span class="chip-status-dots">${isActiveTab ? `<span class="chip-status-dot is-active" title="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(runtimeT ? runtimeT('activeTabIndicatorLabel') : 'Current tab') : 'Current tab'}"></span>` : ''}${isAudible ? `<span class="chip-status-dot is-audible" title="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(runtimeT ? runtimeT('audibleIndicatorLabel') : 'Playing audio') : 'Playing audio'}"></span>` : ''}${isPinned ? `<span class="chip-status-dot is-pinned" title="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(runtimeT ? runtimeT('pinIndicatorLabel') : 'Pinned') : 'Pinned'}"></span>` : ''}</span>`
    : '';
  const safeUrl   = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(tab.url || '') : (tab.url || '').replace(/"/g, '&quot;');
  const safeTitle = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(label) : label.replace(/"/g, '&quot;');
  const safeLabel = runtimeEscapeHtml ? runtimeEscapeHtml(label) : label;
  const safeSortId = (runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(sortId) : String(sortId).replace(/"/g, '&quot;'));
  const safeGroupId = (runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(group?.domain || '') : String(group?.domain || '').replace(/"/g, '&quot;'));
  const iconData = runtimeGetIconSources(tab, 16);
  const faviconUrl = iconData.sources[0] || '';
  const fallbackUrl = iconData.sources[1] || '';
  const fallbackLabel = runtimeGetFallbackLabel(label, iconData.hostname);
  const safeFallbackUrl = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(fallbackUrl) : fallbackUrl.replace(/"/g, '&quot;');
  // Chrome group cards tint their row drag handles with the native group
  // color. The tint is exposed as a CSS variable (not an inline color) so the
  // sheet's hover/focus rules can still recolor the handle (C29).
  const chromeGroupColor = group?.isChromeGroup
    ? (CHROME_GROUP_COLOR_MAP[group.chromeGroupColor] || (String(group.chromeGroupColor || '').startsWith('#') ? group.chromeGroupColor : ''))
    : '';
  return `<div class="page-chip clickable${chipClass}" data-action="focus-tab" data-tab-id="${tab.id}" data-tab-url="${safeUrl}" data-chip-sort-id="${safeSortId}" data-chip-group-id="${safeGroupId}" aria-label="${safeTitle}">
      <button class="drawer-reorder-handle chip-reorder-handle" type="button" data-chip-drag-handle="tab" aria-pressed="${isSelected ? 'true' : 'false'}" aria-label="${runtimeT ? runtimeT('dragReorderTabSelect') : 'Drag to reorder; Enter or Space to select'}"${chromeGroupColor ? ` style="--chrome-group-color:${chromeGroupColor}"` : ''}>
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M8 6h.01M8 12h.01M8 18h.01M16 6h.01M16 12h.01M16 18h.01" /></svg>
      </button>
      ${faviconUrl ? `<img class="chip-favicon" src="${faviconUrl}" alt="" data-fallback-src="${safeFallbackUrl}" data-fallback-srcset="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(JSON.stringify(iconData.sources.slice(2))) : JSON.stringify(iconData.sources.slice(2)).replace(/"/g, '&quot;')}">` : ''}
      <span class="chip-favicon chip-favicon-fallback"${faviconUrl ? ' style="display:none"' : ''}>${fallbackLabel}</span>
      <span class="chip-text">${safeLabel}</span>
      ${statusIndicators}
      <div class="chip-actions">
        ${sleepControlEnabled && !tab.active && !tab.discarded && !isPlaceholder ? `<button class="chip-action chip-discard" data-action="discard-tab" data-tab-id="${tab.id}" aria-label="${runtimeT ? runtimeT('discardTab') : 'Sleep tab'}" data-tooltip="${runtimeT ? runtimeT('discardTab') : 'Sleep tab'}">
          ${ICONS.moon}
        </button>` : ''}
        ${!isPlaceholder ? `<button class="chip-action chip-session-save" data-action="save-single-tab-session" data-tab-id="${tab.id}" data-tab-url="${safeUrl}" data-tab-title="${safeTitle}" aria-label="${runtimeT ? runtimeT('saveTabSession') : 'Save tab session'}" data-tooltip="${runtimeT ? runtimeT('saveTabSession') : 'Save tab session'}">
          ${ICONS.archive}
        </button>` : ''}
        ${!isPlaceholder ? `<button class="chip-action chip-close" data-action="close-single-tab" data-tab-id="${tab.id}" data-tab-url="${safeUrl}" aria-label="${runtimeT ? runtimeT('closeThisTab') : 'Close this tab'}" data-tooltip="${runtimeT ? runtimeT('closeThisTab') : 'Close this tab'}">
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
        </button>` : ''}
      </div>
    </div>`;
}

function buildOverflowChips(extraCount) {
  return `
    <button type="button" class="page-chip page-chip-overflow clickable" data-action="expand-chips">
      <span class="chip-text">${runtimeT ? runtimeT('moreCount', { count: extraCount }) : `+${extraCount} more`}</span>
    </button>`;
}


/* ----------------------------------------------------------------
   DOMAIN CARD RENDERER
   ---------------------------------------------------------------- */

/**
 * renderDomainCard(group)
 *
 * Builds the HTML for one domain group card (domain, manual or Chrome group).
 */
function renderDomainCard(group) {
  const tabs      = group.tabs || [];
  const tabCount  = tabs.length;
  const stableId  = getStableGroupId(group.domain);
  const groupTitle = getGroupDisplayLabel(group);
  const renameEditorOpen = groupRenameEditorState?.groupKey === String(group.domain);
  const renameEditorValue = renameEditorOpen ? (groupRenameEditorState?.value || groupTitle) : groupTitle;
  const safeRenameValue = runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(renameEditorValue) : String(renameEditorValue).replace(/"/g, '&quot;');

  // Count duplicates (exact URL match). Placeholder rows have no URL yet and
  // must never look like duplicate tabs (C13).
  const urlCounts = {};
  for (const tab of tabs) {
    if (!tab.url) continue;
    urlCounts[tab.url] = (urlCounts[tab.url] || 0) + 1;
  }
  const dupeUrls   = Object.entries(urlCounts).filter(([, c]) => c > 1);
  const hasDupes   = dupeUrls.length > 0;
  const totalExtras = dupeUrls.reduce((s, [, c]) => s + c - 1, 0);

  const dupeBadge = hasDupes
    ? `<button class="duplicate-count-action" type="button" data-action="dedup-keep-one" data-dupe-urls="${dupeUrls.map(([url]) => encodeURIComponent(url)).join(',')}" aria-label="${runtimeT ? runtimeT('closedDuplicatesCount', { count: totalExtras, suffix: totalExtras !== 1 ? 's' : '' }) : `Close ${totalExtras} duplicate${totalExtras !== 1 ? 's' : ''}`}">
        ${runtimeT
          ? runtimeT('closedDuplicatesCount', {
              count: totalExtras,
              suffix: totalExtras !== 1 ? 's' : '',
            })
          : `Close ${totalExtras} duplicate${totalExtras !== 1 ? 's' : ''}`}
      </button>`
    : '';

  const orderedTabs = getOrderedUniqueTabsForGroup(group);
  const extraCount  = Math.max(0, orderedTabs.length - 8);

  // Mirror the per-row sleep rule (buildPageChipHtml): a row offers sleep
  // only when its tab is awake, not active and materialized. When no row in
  // the card can be slept — every tab asleep, active or a placeholder — the
  // header's "sleep all in group" button is a guaranteed no-op and hides
  // exactly like the rows' own sleep indicators do.
  const hasSleepableTabs = orderedTabs.some(tab =>
    !tab.active && !tab.discarded && !(!tab.url && !tab.title && tab.id != null));

  // Every row (visible + overflow) goes through the same renderer, so the
  // expanded "+N more" rows look and behave exactly like the first eight.
  // Overflow rows are direct list children hidden with a CSS class — they
  // keep their drag handles, sort ids and stored order. Cards whose overflow
  // was expanded stay expanded across re-renders (drag commits, refreshes).
  const isOverflowExpanded = expandedPageChipGroupKeys.has(String(group.domain));
  const pageChips = orderedTabs.map((tab, index) => buildPageChipHtml(tab, group, urlCounts, index >= 8 && !isOverflowExpanded)).join('')
    + (extraCount > 0 && !isOverflowExpanded ? buildOverflowChips(extraCount) : '');

  const saveGroupButton = `
      <button class="group-action-icon" type="button" data-action="save-domain-session" data-domain-id="${stableId}" aria-label="${runtimeT ? runtimeT('saveGroupSession') : 'Save group session'}" data-tooltip="${runtimeT ? runtimeT('saveGroupSession') : 'Save group session'}">
        ${ICONS.archive}
      </button>`;
  const copyGroupButton = `
      <button class="group-action-icon" type="button" data-action="copy-domain-links" data-domain-id="${stableId}" aria-label="${runtimeT ? runtimeT('copyGroupLinks') : 'Copy group links'}" data-tooltip="${runtimeT ? runtimeT('copyGroupLinksHint') : 'Click for Markdown · Shift-click for plain URLs'}">
        ${ICONS.copyLink}
      </button>`;
  const closeAllButton = `
      <button class="group-action-icon group-action-close" type="button" data-action="close-domain-tabs" data-domain-id="${stableId}" aria-label="${runtimeT ? runtimeT('closeGroup') : 'Close group'}" data-tooltip="${runtimeT ? runtimeT('closeGroup') : 'Close group'}">
        ${ICONS.close}
      </button>`;

  // Header actions, left to right: close duplicates, merge into a Chrome
  // group, sleep all in group, save session, close group. All are icon
  // buttons in the same quiet header style (30×30, muted → ink on hover).
  // A card that IS a Chrome group has no "merge into Chrome group" action.
  const mergeGroupButton = group.isChromeGroup ? '' : `
    <button class="group-action-icon" type="button" data-action="group-card-tabs" data-domain-id="${stableId}" aria-label="${runtimeT ? runtimeT('groupCardTabsLabel') : 'Merge into Chrome group'}" data-tooltip="${runtimeT ? runtimeT('groupCardTabsLabel') : 'Merge into Chrome group'}">
      ${ICONS.mergeGroup}
    </button>`;
  // Duplicate cleanup is the single visible text action beside the group
  // title. Keep the action out of the icon-only header controls so the count
  // and consequence are clear without relying on a tooltip.
  const dedupButton = '';

  // Chrome tab group colors: named enum colors map to dashboard accents, and
  // Chrome 132+ custom colors come back as raw hex (#rrggbb) — pass those
  // through unchanged so user group cards always wear their real color.
  const chromeColor = group.isChromeGroup
    ? (CHROME_GROUP_COLOR_MAP[group.chromeGroupColor] || (String(group.chromeGroupColor || '').startsWith('#') ? group.chromeGroupColor : ''))
    : '';
  return `
    <div class="mission-card domain-card ${hasDupes ? 'has-amber-bar' : 'has-neutral-bar'}${group.isChromeGroup ? ' chrome-group-card' : ''}" data-domain-id="${stableId}" data-group-id="${group.domain}"${group.chromeGroupId != null ? ` data-chrome-group-id="${group.chromeGroupId}"` : ''}${chromeColor ? ` style="--chrome-group-color:${chromeColor}"` : ''}>
      <div class="status-bar"></div>
      <div class="mission-content">
        <div class="mission-top">
          <div class="mission-heading">
            <span class="mission-title-wrap">
              ${renameEditorOpen ? `
                <form class="mission-rename-form" data-action="submit-group-rename" data-group-key="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(group.domain) : String(group.domain).replace(/"/g, '&quot;')}"${group.manualGroupId ? ` data-manual-group-id="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(group.manualGroupId) : String(group.manualGroupId).replace(/"/g, '&quot;')}"` : ''}>
                  <input class="mission-rename-input" type="text" value="${safeRenameValue}" data-group-rename-input="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(group.domain) : String(group.domain).replace(/"/g, '&quot;')}" aria-label="${runtimeT ? runtimeT('renameGroup') : 'Rename group'}" autocomplete="off">
                </form>
              ` : `
                <button class="mission-rename-trigger" type="button" data-action="rename-session-group" data-group-key="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(group.domain) : String(group.domain).replace(/"/g, '&quot;')}"${group.manualGroupId ? ` data-manual-group-id="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(group.manualGroupId) : String(group.manualGroupId).replace(/"/g, '&quot;')}"` : ''} aria-label="${runtimeT ? runtimeT('renameGroup') : 'Rename group'}" title="${runtimeT ? runtimeT('renameGroup') : 'Rename group'}">
                  <span class="mission-name">${runtimeEscapeHtml ? runtimeEscapeHtml(groupTitle) : groupTitle}</span>
                </button>
              `}
            </span>
            <span class="mission-tab-count" aria-hidden="true">${tabCount}</span>
            ${dupeBadge}
          </div>
          <div class="mission-actions">
            ${dedupButton}
            ${mergeGroupButton}
            ${sleepControlEnabled && hasSleepableTabs ? `
            <button class="group-action-icon" type="button" data-action="sleep-domain-tabs" data-domain-id="${stableId}" aria-label="${runtimeT ? runtimeT('sleepAllTabsButton') : 'Sleep all tabs in group'}" data-tooltip="${runtimeT ? runtimeT('sleepAllTabsButton') : 'Sleep all tabs in group'}">
              ${ICONS.moon}
            </button>` : ''}
            ${copyGroupButton}
            ${saveGroupButton}
            ${closeAllButton}
          </div>
        </div>
        <div class="mission-pages">${pageChips}</div>
      </div>
      <div class="mission-meta">
        <div class="mission-page-count">${tabCount}</div>
        <div class="mission-page-label">${runtimeT ? runtimeT('tabsLabel') : 'tabs'}</div>
      </div>
    </div>`;
}

function renderGroupNav(group) {
  const stableId = getStableGroupId(group.domain);
  const label = getGroupDisplayLabel(group);
  const orderedGroup = {
    ...group,
    tabs: getOrderedUniqueTabsForGroup(group),
  };
  const iconData = runtimeGetGroupIcon(orderedGroup, label, 32);
  const safeTooltip = runtimeEscapeHtmlAttribute(label);

  return `
    <button
      class="group-nav-button"
      data-action="jump-to-domain"
      data-nav-kind="open-tabs"
      data-group-id="${group.domain}"
      data-domain-id="${stableId}"
      data-tooltip="${safeTooltip}"
      aria-label="${runtimeT ? runtimeT('jumpToLabel', { label: safeTooltip }) : `Jump to ${safeTooltip}` }"
      draggable="false"
    >
      ${iconData.src
        ? `<img class="group-nav-icon" src="${iconData.src}" alt="" draggable="false" data-fallback-src="${runtimeEscapeHtmlAttribute(iconData.fallbackSrc)}" data-fallback-srcset="${runtimeEscapeHtmlAttribute(JSON.stringify(iconData.fallbackSources?.slice(1) || []))}">`
        : ''}
      <span class="group-nav-fallback"${iconData.src ? ' style="display:none"' : ''}>${iconData.fallbackLabel}</span>
    </button>`;
}

function renderWorkspaceThemeTools() {
  const languagePreference = runtimeGetLanguagePreference ? runtimeGetLanguagePreference() : 'auto';
  const zenEnabled = typeof zenModeEnabled !== 'undefined' && Boolean(zenModeEnabled);
  const advancedOpen = typeof themeAdvancedOpen !== 'undefined' && Boolean(themeAdvancedOpen);
  const wallpaperPrefs = typeof normalizeThemePreferences === 'function'
    ? normalizeThemePreferences(typeof themePreferences !== 'undefined' ? themePreferences : {})
    : {};
  const wallpaperSeedHue = wallpaperPrefs.wallpaperSeedHue ?? wallpaperPrefs.wallpaperTheme?.seedHue ?? 25;
  const videoLimitsMb = Math.round((globalThis.TabHarborVideoWallpaper?.MAX_VIDEO_BYTES || 62914560) / 1048576);
  const videoLimitsSec = Math.round(globalThis.TabHarborVideoWallpaper?.MAX_VIDEO_SECONDS || 120);
  const imageLimitsKb = Math.round((globalThis.TabOutBackgroundImage?.MAX_BACKGROUND_BYTES || 921600) / 1024);
  const activeMaterial = wallpaperPrefs.material || 'default';
  const activeMaterialIntensity = wallpaperPrefs.materialIntensity ?? 50;
  const activeBackgroundType = wallpaperPrefs.backgroundType || 'none';
  const activeColorSource = wallpaperPrefs.colorSource || 'preset';
  const activeVideoPlayback = wallpaperPrefs.videoPlayback || 'playing';
  const videoMeta = wallpaperPrefs.videoMeta || null;
  const hasImage = Boolean(wallpaperPrefs.customBackground);
  const hasVideo = Boolean(wallpaperPrefs.videoPoster) || Boolean(videoMeta);
  const videoLimitsHint = runtimeT
    ? runtimeT('videoLimitsHint', { mb: videoLimitsMb, sec: videoLimitsSec })
    : `Up to ${videoLimitsMb} MB · ${videoLimitsSec}s`;
  const imageLimitsHint = runtimeT
    ? runtimeT('imageLimitsHint', { kb: imageLimitsKb })
    : `Up to ${imageLimitsKb} KB`;
  const videoMetaText = videoMeta
    ? `${videoMeta.name || 'Video'} · ${Math.round((videoMeta.size || 0) / 1048576)} MB · ${Math.round(videoMeta.duration || 0)}s`
    : '';
  return `
    <div class="group-nav-tools">
      <button class="header-theme-trigger header-zen-trigger${zenEnabled ? ' is-active' : ''}" id="zenModeTrigger" type="button" data-action="toggle-zen-mode" data-tooltip="${runtimeT ? runtimeT('zenMode') : 'Focus mode'}" aria-label="${runtimeT ? runtimeT('zenMode') : 'Focus mode'}" aria-pressed="${zenEnabled ? 'true' : 'false'}">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.75" stroke="currentColor" aria-hidden="true">
          <circle cx="12" cy="12" r="8.25" opacity="0.55" />
          <circle cx="12" cy="12" r="3.5" />
        </svg>
      </button>
      <button class="header-theme-trigger" id="themeMenuTrigger" type="button" data-action="toggle-theme-menu" data-tooltip="${runtimeT ? runtimeT('deskSettings') : 'Desk settings'}" aria-label="${runtimeT ? runtimeT('deskSettings') : 'Desk settings'}" aria-expanded="false" aria-controls="themeMenuPanel">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.75" stroke="currentColor" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 7.5h15m-12 4.5h9m-6 4.5h3" />
          <circle cx="7.5" cy="7.5" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="16.5" cy="12" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="10.5" cy="16.5" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      </button>
      <div class="theme-menu" id="themeMenuPanel" hidden role="dialog" aria-label="${runtimeT ? runtimeT('deskSettingsPanel') : 'Desk settings panel'}">
        <div class="theme-menu-tabs" role="tablist" aria-label="${runtimeT ? runtimeT('deskSettingsPanel') : 'Desk settings panel'}">
          <button class="theme-menu-tab" id="themeMenuAppearanceTab" type="button" role="tab" data-action="select-theme-menu-tab" data-theme-menu-tab="appearance" aria-controls="themeMenuAppearancePanel" aria-selected="true">${runtimeT ? runtimeT('settingsTabAppearance') : 'Appearance'}</button>
          <button class="theme-menu-tab" id="themeMenuFeaturesTab" type="button" role="tab" data-action="select-theme-menu-tab" data-theme-menu-tab="features" aria-controls="themeMenuFeaturesPanel" aria-selected="false">${runtimeT ? runtimeT('settingsTabFeatures') : 'Features'}</button>
        </div>
        <div class="theme-menu-panel" id="themeMenuAppearancePanel" role="tabpanel" aria-labelledby="themeMenuAppearanceTab" data-theme-menu-panel="appearance" data-advanced-open="${advancedOpen ? 'true' : 'false'}">
          <div class="theme-menu-section">
            <div class="theme-menu-row theme-menu-row-inline-choices">
              <div class="theme-menu-label">${runtimeT ? runtimeT('appearanceMode') : 'Appearance mode'}</div>
              <div class="theme-mode-options" id="themeModeOptions" role="group" aria-label="${runtimeT ? runtimeT('appearanceMode') : 'Appearance mode'}"></div>
            </div>
          </div>
          <div class="theme-menu-section">
            <div class="theme-menu-row theme-menu-row-inline-choices">
              <div class="theme-menu-label">${runtimeT ? runtimeT('colorSourceLabel') : 'Theme colors'}</div>
              <div class="theme-mode-options" role="group" aria-label="${runtimeT ? runtimeT('colorSourceLabel') : 'Theme colors'}">
                <button class="theme-mode-option ${activeColorSource === 'preset' ? 'is-active' : ''}" type="button" data-action="select-color-source" data-source="preset" aria-pressed="${activeColorSource === 'preset'}">${runtimeT ? runtimeT('colorSourcePreset') : 'Preset'}</button>
                <button class="theme-mode-option ${activeColorSource === 'wallpaper' ? 'is-active' : ''}" type="button" data-action="select-color-source" data-source="wallpaper" aria-pressed="${activeColorSource === 'wallpaper'}">${runtimeT ? runtimeT('colorSourceWallpaper') : 'Wallpaper'}</button>
              </div>
            </div>
          </div>
          <div class="theme-menu-section" id="wallpaperSeedSection"${activeColorSource === 'wallpaper' ? '' : ' style="display:none"'}>
            <div class="theme-menu-row theme-menu-row-inline-range">
              <div class="theme-menu-label">${runtimeT ? runtimeT('wallpaperSeedHueLabel') : 'Wallpaper hue'}</div>
              <input
                class="theme-range"
                id="themeWallpaperSeedRange"
                type="range"
                aria-label="${runtimeT ? runtimeT('wallpaperSeedHueLabel') : 'Wallpaper hue'}"
                min="0"
                max="359"
                step="1"
                value="${wallpaperSeedHue}"
              >
              <div class="theme-range-value" id="themeWallpaperSeedValue">${wallpaperSeedHue}°</div>
            </div>
            ${!wallpaperPrefs.wallpaperTheme ? `<div class="theme-menu-label theme-menu-hint">${runtimeT ? runtimeT('wallpaperSeedHint') : 'Upload an image or video to sample its colors'}</div>` : ''}
          </div>
          <div class="theme-menu-section"${activeColorSource === 'wallpaper' ? ' style="display:none"' : ''} data-wallpaper-when-color-source="preset">
            <div class="theme-menu-label">${runtimeT ? runtimeT('deskPalette') : 'Desk palette'}</div>
            <div class="theme-options" id="themeOptions"></div>
          </div>
          <div class="theme-menu-section">
            <div class="theme-menu-row theme-menu-row-inline-choices">
              <div class="theme-menu-label">${runtimeT ? runtimeT('materialLabel') : 'Glass'}</div>
              <div class="theme-mode-options" role="group" aria-label="${runtimeT ? runtimeT('materialLabel') : 'Glass'}">
                <button class="theme-mode-option ${activeMaterial === 'default' ? 'is-active' : ''}" type="button" data-action="select-material" data-material="default" aria-pressed="${activeMaterial === 'default'}">${runtimeT ? runtimeT('materialDefault') : 'Default'}</button>
                <button class="theme-mode-option ${activeMaterial === 'frosted' ? 'is-active' : ''}" type="button" data-action="select-material" data-material="frosted" aria-pressed="${activeMaterial === 'frosted'}">${runtimeT ? runtimeT('materialFrosted') : 'Frosted'}</button>
                <button class="theme-mode-option ${activeMaterial === 'clear' ? 'is-active' : ''}" type="button" data-action="select-material" data-material="clear" aria-pressed="${activeMaterial === 'clear'}">${runtimeT ? runtimeT('materialClear') : 'Clear'}</button>
              </div>
            </div>
          </div>
          <div class="theme-menu-section" id="materialIntensitySection"${activeMaterial === 'default' ? ' style="display:none"' : ''}>
            <div class="theme-menu-row theme-menu-row-inline-range">
              <div class="theme-menu-label" id="themeMaterialIntensityLabel">${getMaterialIntensityLabel(activeMaterial)}</div>
              <input
                class="theme-range"
                id="themeMaterialIntensityRange"
                type="range"
                aria-labelledby="themeMaterialIntensityLabel"
                min="0"
                max="100"
                step="1"
                value="${activeMaterialIntensity}"
              >
              <div class="theme-range-value" id="themeMaterialIntensityValue">${activeMaterialIntensity}%</div>
            </div>
          </div>
          <div class="theme-menu-section">
            <div class="theme-menu-row theme-menu-row-inline-choices">
              <div class="theme-menu-label">${runtimeT ? runtimeT('backgroundTypeLabel') : 'Backdrop'}</div>
              <div class="theme-mode-options" role="group" aria-label="${runtimeT ? runtimeT('backgroundTypeLabel') : 'Backdrop'}">
                <button class="theme-mode-option ${activeBackgroundType === 'none' ? 'is-active' : ''}" type="button" data-action="select-background-type" data-background-type="none" aria-pressed="${activeBackgroundType === 'none'}">${runtimeT ? runtimeT('backgroundTypeNone') : 'None'}</button>
                <button class="theme-mode-option ${activeBackgroundType === 'image' ? 'is-active' : ''}" type="button" data-action="select-background-type" data-background-type="image" aria-pressed="${activeBackgroundType === 'image'}">${runtimeT ? runtimeT('backgroundTypeImage') : 'Image'}</button>
                <button class="theme-mode-option ${activeBackgroundType === 'video' ? 'is-active' : ''}" type="button" data-action="select-background-type" data-background-type="video" aria-pressed="${activeBackgroundType === 'video'}">${runtimeT ? runtimeT('backgroundTypeVideo') : 'Video'}</button>
              </div>
            </div>
          </div>
          <div class="theme-menu-section theme-menu-advanced-toggle-row">
            <button class="theme-menu-advanced-toggle" type="button" data-action="toggle-theme-advanced" aria-expanded="${advancedOpen ? 'true' : 'false'}" aria-controls="themeMenuAppearancePanel">
              <span>${runtimeT ? runtimeT('advancedSettings') : 'Fine-tuning'}</span>
              <svg class="theme-menu-advanced-chevron" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
              </svg>
            </button>
          </div>
          <div class="theme-menu-section" data-advanced-section>
            <div class="theme-menu-row theme-menu-row-inline-range">
              <label class="theme-menu-label" for="themeWallpaperOverlayRange">${runtimeT ? runtimeT('wallpaperOverlayLabel') : 'Wallpaper overlay'}</label>
              <input class="theme-range" id="themeWallpaperOverlayRange" type="range" min="0" max="100" step="1" value="${wallpaperPrefs.wallpaperOverlay}">
              <div class="theme-range-value" id="themeWallpaperOverlayValue">${wallpaperPrefs.wallpaperOverlay}%</div>
            </div>
          </div>
          <div class="theme-menu-section" data-wallpaper-when="image"${activeBackgroundType === 'image' ? '' : ' style="display:none"'}>
            <div class="theme-menu-label">${runtimeT ? runtimeT('deskBackdrop') : 'Desk backdrop'}</div>
            <div class="theme-menu-actions">
              <button class="theme-menu-action" type="button" data-action="open-background-picker">${runtimeT ? runtimeT('uploadImage') : 'Upload image'}</button>
              <button class="theme-menu-action is-secondary" type="button" data-action="clear-custom-background"${hasImage ? '' : ' disabled'}>${runtimeT ? runtimeT('clearText') : 'Clear'}</button>
            </div>
            <div class="theme-menu-label theme-menu-hint">${imageLimitsHint}</div>
          </div>
          <div class="theme-menu-section" data-wallpaper-when="video"${activeBackgroundType === 'video' ? '' : ' style="display:none"'}>
            <div class="theme-menu-label">${runtimeT ? runtimeT('backgroundTypeVideo') : 'Video'}</div>
            <div class="theme-menu-actions">
              <button class="theme-menu-action" type="button" data-action="open-video-picker">${runtimeT ? runtimeT('uploadVideo') : 'Upload video'}</button>
              <button class="theme-menu-action" type="button" data-action="toggle-video-playback" aria-pressed="${activeVideoPlayback === 'paused'}">${runtimeT ? runtimeT(activeVideoPlayback === 'paused' ? 'videoPlaybackPlay' : 'videoPlaybackPause') : (activeVideoPlayback === 'paused' ? 'Play' : 'Pause')}</button>
              <button class="theme-menu-action is-secondary" type="button" data-action="clear-video-wallpaper"${hasVideo ? '' : ' disabled'}>${runtimeT ? runtimeT('clearText') : 'Clear'}</button>
            </div>
            <div class="theme-menu-label theme-menu-hint">${videoLimitsHint}</div>
            ${videoMetaText ? `<div class="theme-menu-label theme-menu-hint">${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(videoMetaText) : videoMetaText}</div>` : ''}
          </div>
          <div class="theme-menu-section">
            <div class="theme-menu-row theme-menu-row-inline-choices">
              <div class="theme-menu-label">${runtimeT ? runtimeT('languageLabel') : 'Language'}</div>
              <div class="theme-language-options" role="group" aria-label="${runtimeT ? runtimeT('languageLabel') : 'Language'}">
                <button class="theme-language-option ${languagePreference === 'auto' ? 'is-active' : ''}" type="button" data-action="select-language" data-language="auto" aria-pressed="${languagePreference === 'auto'}">${runtimeT ? runtimeT('languageAuto') : 'Auto'}</button>
                <button class="theme-language-option ${languagePreference === 'en' ? 'is-active' : ''}" type="button" data-action="select-language" data-language="en" aria-pressed="${languagePreference === 'en'}">${runtimeT ? runtimeT('languageEnglish') : 'English'}</button>
                <button class="theme-language-option ${languagePreference === 'zh-CN' ? 'is-active' : ''}" type="button" data-action="select-language" data-language="zh-CN" aria-pressed="${languagePreference === 'zh-CN'}">${runtimeT ? runtimeT('languageChinese') : 'Chinese'}</button>
              </div>
            </div>
          </div>
          <div class="theme-menu-section" data-advanced-section>
            <div class="theme-menu-row theme-menu-row-inline-range">
              <div class="theme-menu-label">${runtimeT ? runtimeT('surfaceDepth') : 'Surface depth'}</div>
              <input
                class="theme-range"
                id="themeTransparencyRange"
                type="range"
                aria-label="${runtimeT ? runtimeT('surfaceDepth') : 'Surface depth'}"
                min="2"
                max="60"
                step="1"
                value="14"
              >
              <div class="theme-range-value" id="themeTransparencyValue">14%</div>
            </div>
          </div>
          <div class="theme-menu-section" data-advanced-section>
            <div class="theme-menu-row theme-menu-row-inline-range">
              <div class="theme-menu-label">${runtimeT ? runtimeT('uiScaleLabel') : 'Text size'}</div>
              <input
                class="theme-range"
                id="themeUiScaleRange"
                type="range"
                aria-label="${runtimeT ? runtimeT('uiScaleLabel') : 'Text size'}"
                min="100"
                max="120"
                step="1"
                value="100"
              >
              <div class="theme-range-value" id="themeUiScaleValue">100%</div>
            </div>
          </div>
          <div class="theme-menu-section" data-advanced-section>
            <div class="theme-menu-row theme-menu-row-inline-range">
              <div class="theme-menu-label">${runtimeT ? runtimeT('shortcutScaleLabel') : 'Shortcut size'}</div>
              <input
                class="theme-range"
                id="themeShortcutScaleRange"
                type="range"
                aria-label="${runtimeT ? runtimeT('shortcutScaleLabel') : 'Shortcut size'}"
                min="100"
                max="130"
                step="1"
                value="100"
              >
              <div class="theme-range-value" id="themeShortcutScaleValue">100%</div>
            </div>
          </div>
          <div class="theme-menu-section" data-advanced-section>
            <div class="theme-menu-row theme-menu-row-inline-choices">
              <div class="theme-menu-label">${runtimeT ? runtimeT('quickShortcutColsLabel') : 'Quick links per row'}</div>
              <div class="theme-mode-options" role="group" aria-label="${runtimeT ? runtimeT('quickShortcutColsLabel') : 'Quick links per row'}">
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.quickShortcutCols === 'auto') ? 'is-active' : ''}" type="button" data-action="select-quick-shortcut-cols" data-cols="auto" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.quickShortcutCols === 'auto') ? 'true' : 'false'}">${runtimeT ? runtimeT('quickShortcutColsAuto') : 'Auto'}</button>
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.quickShortcutCols === '4') ? 'is-active' : ''}" type="button" data-action="select-quick-shortcut-cols" data-cols="4" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.quickShortcutCols === '4') ? 'true' : 'false'}">${runtimeT ? runtimeT('quickShortcutCols4') : '4 columns'}</button>
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.quickShortcutCols === '5') ? 'is-active' : ''}" type="button" data-action="select-quick-shortcut-cols" data-cols="5" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.quickShortcutCols === '5') ? 'true' : 'false'}">${runtimeT ? runtimeT('quickShortcutCols5') : '5 columns'}</button>
              </div>
            </div>
            <p class="theme-menu-hint">${runtimeT ? runtimeT('quickShortcutEmptyHint') : 'With no quick links, the rail shows recent visits.'}</p>
            <div class="theme-menu-actions">
              <button class="theme-menu-action is-secondary" type="button" data-action="add-quick-shortcut">${runtimeT ? runtimeT('addQuickTab') : 'Add quick link'}</button>
            </div>
          </div>
        </div>
        <div class="theme-menu-panel" id="themeMenuFeaturesPanel" role="tabpanel" aria-labelledby="themeMenuFeaturesTab" data-theme-menu-panel="features" hidden>
          <div class="theme-menu-section">
            <label class="theme-menu-toggle-label theme-menu-toggle-button-row">
              <button class="theme-toggle-switch ${chromeTabGroupsEnabled ? 'is-active' : ''}" type="button" data-action="toggle-chrome-tab-groups" aria-pressed="${chromeTabGroupsEnabled ? 'true' : 'false'}" aria-label="${runtimeT ? runtimeT('chromeTabGroupsLabel') : 'Chrome tab groups'}"></button>
              <span class="theme-menu-label theme-menu-toggle-text">${runtimeT ? runtimeT('chromeTabGroupsLabel') : 'Chrome tab groups'}</span>
            </label>
          </div>
          <div class="theme-menu-section">
            <label class="theme-menu-toggle-label theme-menu-toggle-button-row">
              <button class="theme-toggle-switch ${(typeof themePreferences !== 'undefined' && themePreferences.hitokotoEnabled !== false) ? 'is-active' : ''}" type="button" data-action="toggle-hitokoto" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.hitokotoEnabled !== false) ? 'true' : 'false'}" aria-label="${runtimeT ? runtimeT('hitokotoLabel') : 'Hitokoto'}"></button>
              <span class="theme-menu-label theme-menu-toggle-text">${runtimeT ? runtimeT('hitokotoLabel') : 'Hitokoto'}</span>
            </label>
          </div>
          <div class="theme-menu-section">
            <label class="theme-menu-toggle-label theme-menu-toggle-button-row">
              <button class="theme-toggle-switch ${(typeof themePreferences !== 'undefined' && themePreferences.recentVisitsEnabled !== false) ? 'is-active' : ''}" type="button" data-action="toggle-recent-visits" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.recentVisitsEnabled !== false) ? 'true' : 'false'}" aria-label="${runtimeT ? runtimeT('showRecentVisitsLabel') : 'Show recent visits'}"></button>
              <span class="theme-menu-label theme-menu-toggle-text">${runtimeT ? runtimeT('showRecentVisitsLabel') : 'Show recent visits'}</span>
            </label>
          </div>
          <div class="theme-menu-section">
            <label class="theme-menu-toggle-label theme-menu-toggle-button-row">
              <button class="theme-toggle-switch ${(typeof themePreferences !== 'undefined' && themePreferences.bookmarksEnabled !== false) ? 'is-active' : ''}" type="button" data-action="toggle-bookmarks" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.bookmarksEnabled !== false) ? 'true' : 'false'}" aria-label="${runtimeT ? runtimeT('showBookmarksLabel') : 'Show bookmarks'}"></button>
              <span class="theme-menu-label theme-menu-toggle-text">${runtimeT ? runtimeT('showBookmarksLabel') : 'Show bookmarks'}</span>
            </label>
          </div>
          <div class="theme-menu-section">
            <label class="theme-menu-toggle-label theme-menu-toggle-button-row">
              <button class="theme-toggle-switch ${sleepControlEnabled ? 'is-active' : ''}" type="button" data-action="toggle-sleep-control" aria-pressed="${sleepControlEnabled ? 'true' : 'false'}" aria-label="${runtimeT ? runtimeT('sleepControlLabel') : 'Manual sleep control'}"></button>
              <span class="theme-menu-label theme-menu-toggle-text">${runtimeT ? runtimeT('sleepControlLabel') : 'Manual sleep control'}</span>
            </label>
          </div>
          <div class="theme-menu-section">
            <label class="theme-menu-toggle-label theme-menu-toggle-button-row">
              <button class="theme-toggle-switch ${(typeof themePreferences !== 'undefined' && themePreferences.closeDuplicateNewTabsEnabled) ? 'is-active' : ''}" type="button" data-action="toggle-close-duplicate-new-tabs" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.closeDuplicateNewTabsEnabled) ? 'true' : 'false'}" aria-label="${runtimeT ? runtimeT('closeDuplicateNewTabsLabel') : 'Auto-close duplicate Tab Harbors'}"></button>
              <span class="theme-menu-label theme-menu-toggle-text">${runtimeT ? runtimeT('closeDuplicateNewTabsLabel') : 'Auto-close duplicate Tab Harbors'}</span>
            </label>
          </div>
          <div class="theme-menu-section">
            <label class="theme-menu-toggle-label theme-menu-toggle-button-row">
              <button class="theme-toggle-switch ${(typeof themePreferences !== 'undefined' && themePreferences.autoFocusSearchEnabled) ? 'is-active' : ''}" type="button" data-action="toggle-auto-focus-search" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.autoFocusSearchEnabled) ? 'true' : 'false'}" aria-label="${runtimeT ? runtimeT('autoFocusSearchLabel') : 'Auto-focus search on new tab'}"></button>
              <span class="theme-menu-label theme-menu-toggle-text">${runtimeT ? runtimeT('autoFocusSearchLabel') : 'Auto-focus search on new tab'}</span>
            </label>
          </div>
          <div class="theme-menu-section">
            <label class="theme-menu-toggle-label theme-menu-toggle-button-row">
              <button class="theme-toggle-switch ${(typeof themePreferences !== 'undefined' && themePreferences.quickShortcutOpenMode === 'current-tab') ? 'is-active' : ''}" type="button" data-action="toggle-quick-shortcut-open-mode" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.quickShortcutOpenMode === 'current-tab') ? 'true' : 'false'}" aria-label="${runtimeT ? runtimeT('quickShortcutOpenModeLabel') : 'Open quick links in current tab'}"></button>
              <span class="theme-menu-label theme-menu-toggle-text">${runtimeT ? runtimeT('quickShortcutOpenModeLabel') : 'Open quick links in current tab'}</span>
            </label>
          </div>
          <div class="theme-menu-section">
            <div class="theme-menu-row theme-menu-row-inline-choices">
              <div class="theme-menu-label">${runtimeT ? runtimeT('searchEngineLabel') : 'Search engine'}</div>
              <div class="theme-mode-options" role="group" aria-label="${runtimeT ? runtimeT('searchEngineLabel') : 'Search engine'}">
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'default') ? 'is-active' : ''}" type="button" data-action="select-search-engine" data-engine="default" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'default') ? 'true' : 'false'}">${runtimeT ? runtimeT('searchEngineDefault') : 'Browser default'}</button>
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'google') ? 'is-active' : ''}" type="button" data-action="select-search-engine" data-engine="google" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'google') ? 'true' : 'false'}">${runtimeT ? runtimeT('searchEngineGoogle') : 'Google'}</button>
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'bing') ? 'is-active' : ''}" type="button" data-action="select-search-engine" data-engine="bing" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'bing') ? 'true' : 'false'}">${runtimeT ? runtimeT('searchEngineBing') : 'Bing'}</button>
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'baidu') ? 'is-active' : ''}" type="button" data-action="select-search-engine" data-engine="baidu" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'baidu') ? 'true' : 'false'}">${runtimeT ? runtimeT('searchEngineBaidu') : 'Baidu'}</button>
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'sogou') ? 'is-active' : ''}" type="button" data-action="select-search-engine" data-engine="sogou" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'sogou') ? 'true' : 'false'}">${runtimeT ? runtimeT('searchEngineSogou') : 'Sogou'}</button>
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'duckduckgo') ? 'is-active' : ''}" type="button" data-action="select-search-engine" data-engine="duckduckgo" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'duckduckgo') ? 'true' : 'false'}">${runtimeT ? runtimeT('searchEngineDuckDuckGo') : 'DuckDuckGo'}</button>
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'brave') ? 'is-active' : ''}" type="button" data-action="select-search-engine" data-engine="brave" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'brave') ? 'true' : 'false'}">${runtimeT ? runtimeT('searchEngineBrave') : 'Brave'}</button>
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'yandex') ? 'is-active' : ''}" type="button" data-action="select-search-engine" data-engine="yandex" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'yandex') ? 'true' : 'false'}">${runtimeT ? runtimeT('searchEngineYandex') : 'Yandex'}</button>
                <button class="theme-mode-option ${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'custom') ? 'is-active' : ''}" type="button" data-action="select-search-engine" data-engine="custom" aria-pressed="${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'custom') ? 'true' : 'false'}">${runtimeT ? runtimeT('searchEngineCustom') : 'Custom'}</button>
              </div>
            </div>
          </div>
          <div class="theme-menu-section" id="customSearchUrlSection"${(typeof themePreferences !== 'undefined' && themePreferences.searchEngine === 'custom') ? '' : ' style="display:none"'}>
            <div class="theme-menu-row theme-menu-row-inline-select">
              <label class="theme-menu-label" for="customSearchUrlInput">${runtimeT ? runtimeT('customSearchUrlLabel') : 'Custom search URL'}</label>
              <input class="theme-menu-text-input" id="customSearchUrlInput" type="text" data-action="change-custom-search-url" value="${runtimeEscapeHtmlAttribute ? runtimeEscapeHtmlAttribute(((typeof themePreferences !== 'undefined' && themePreferences.customSearchUrl) || '')) : ''}" placeholder="https://example.com/search?q={query}" aria-label="${runtimeT ? runtimeT('customSearchUrlLabel') : 'Custom search URL'}" aria-describedby="customSearchUrlHint" spellcheck="false">
            </div>
            <div class="theme-menu-row theme-menu-row-inline-select">
              <div class="theme-menu-label theme-menu-hint" id="customSearchUrlHint">${runtimeT ? runtimeT('customSearchUrlHint') : 'Use {query} or %s as the placeholder'}</div>
            </div>
          </div>
          <div class="theme-menu-section">
            <div class="theme-menu-label">${runtimeT ? runtimeT('settingsExportImport') : 'Configuration backup'}</div>
            <div class="theme-menu-actions">
              <button class="theme-menu-action" type="button" data-action="export-config">${runtimeT ? runtimeT('settingsExport') : 'Export'}</button>
              <button class="theme-menu-action is-secondary" type="button" data-action="import-config">${runtimeT ? runtimeT('settingsImport') : 'Import'}</button>
            </div>
          </div>
        </div>
        <input type="file" id="themeBackgroundInput" accept="image/*" hidden>
        <input type="file" id="themeVideoInput" accept="video/*" hidden>
        <input type="file" id="configImportInput" accept="application/json,.json" hidden>
      </div>
    </div>`;
}

async function handleExportConfig() {
  const configSync = globalThis.TabHarborConfigSync;
  if (!configSync) {
    showToast('Config sync unavailable');
    return;
  }
  try {
    const json = await configSync.exportConfig();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const a = document.createElement('a');
    a.href = url;
    a.download = `tab-harbor-config-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setThemeMenuOpen(false, { restoreFocus: true });
    showToast(runtimeT ? runtimeT('toastConfigExported') : 'Config exported');
  } catch (err) {
    console.error('[tab-harbor] Export failed:', err);
    showToast(runtimeT ? runtimeT('toastConfigExportFailed') : 'Export failed');
  }
}

async function handleConfigImportInput(inputEl) {
  const configSync = globalThis.TabHarborConfigSync;
  if (!configSync) {
    showToast('Config sync unavailable');
    return;
  }
  const file = inputEl.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const result = await configSync.importConfig(text);
    setThemeMenuOpen(false, { restoreFocus: true });
    // Reset the input so selecting the same file again re-triggers change.
    inputEl.value = '';
    showToast(runtimeT
      ? runtimeT('toastConfigImported', { keys: result.importedKeys.length })
      : `Imported ${result.importedKeys.length} setting${result.importedKeys.length !== 1 ? 's' : ''}`);
    globalThis.location?.reload?.();
  } catch (err) {
    console.error('[tab-harbor] Import failed:', err);
    showToast(err?.message || (runtimeT ? runtimeT('toastConfigImportFailed') : 'Import failed'));
  }
}

function renderTabOutDupeBanner(dupeExtras) {
  // Only rendered when there are extra Tab Harbor tabs open (dupeExtras > 0).
  // The banner sits to the left of the Home / Saved tabs page switch in the
  // top nav; it re-renders with the nav on every openTabs refresh so it
  // appears/disappears automatically.
  if (!dupeExtras || dupeExtras <= 0) return '';
  const label = runtimeT
    ? runtimeT('closeExtrasLabel', { count: dupeExtras, suffix: dupeExtras !== 1 ? 's' : '' })
    : `Close ${dupeExtras} extra tab${dupeExtras !== 1 ? 's' : ''}`;
  return `
    <div class="tab-cleanup-banner" id="tabOutDupeBanner">
      <button class="tab-cleanup-btn" type="button" data-action="close-tabout-dupes" aria-label="${label}">
        ${label}
      </button>
    </div>`;
}

function renderGroupNavArea(groups) {
  // Count extra Tab Harbor tabs (all but the current one) to decide whether
  // the cleanup banner shows and what number it carries.
  const tabOutTabs = openTabs.filter(t => t.isTabOut);
  const dupeExtras = tabOutTabs.length > 1 ? tabOutTabs.length - 1 : 0;
  return `
    <div class="group-nav-list" data-nav-kind="open-tabs">
      ${groups.map(group => renderGroupNav(group)).join('')}
    </div>
    ${renderTabOutDupeBanner(dupeExtras)}
    ${renderWorkspaceThemeTools()}`;
}

function buildElementFromHtml(html) {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  return template.content.firstElementChild || null;
}

function getWorkspaceTopNavHost() {
  return document.getElementById('workspaceTopNav');
}

let lastWorkspaceTopNavMarkup = '';
let navAnimationSuppressedUntil = 0;
let lastRenderedNavScope = '';
let pendingScopeNavTransition = false;

function suppressNavAnimations(durationMs = 450) {
  navAnimationSuppressedUntil = Date.now() + Math.max(0, Number(durationMs) || 0);
}

function isRectVisibleInsideNavList(rect, listRect) {
  if (!rect || !listRect) return true;
  return rect.right > listRect.left + 1 && rect.left < listRect.right - 1;
}

function syncWorkspaceTopNavMarkup(markup = '', visible = true) {
  const navHost = getWorkspaceTopNavHost();
  if (!navHost) return;

  const previousListEl = navHost.querySelector('.group-nav-list');
  const previousKind = previousListEl?.dataset.navKind || '';
  const previousScrollLeft = previousListEl?.scrollLeft || 0;
  const previousListRect = previousListEl ? previousListEl.getBoundingClientRect() : null;
  const previousButtons = new Map();
  navHost.querySelectorAll('.group-nav-button').forEach(button => {
    previousButtons.set(button.dataset.groupId || '', {
      node: button,
      rect: button.getBoundingClientRect(),
    });
  });

  const wasRevealing = navHost.querySelector('.group-nav-button.is-appearing') !== null;
  const changed = markup !== lastWorkspaceTopNavMarkup;
  lastWorkspaceTopNavMarkup = markup;

  if (changed) {
    navHost.innerHTML = markup;
    const nextListEl = navHost.querySelector('.group-nav-list');
    const nextKind = nextListEl?.dataset.navKind || '';
    const isScopeTransition = nextKind === 'open-tabs' && (
      pendingScopeNavTransition ||
      (lastRenderedNavScope !== '' && lastRenderedNavScope !== openTabsScope)
    );
    if (nextKind === 'open-tabs') {
      pendingScopeNavTransition = false;
      lastRenderedNavScope = openTabsScope;
    }

    if (nextListEl && !isScopeTransition && previousKind === nextKind) {
      nextListEl.scrollLeft = previousScrollLeft;
    }

    const animationsAllowed = Date.now() >= navAnimationSuppressedUntil;
    // Refresh entry, scope switches and page-kind swaps all use the same bloom
    // wave; only same-kind incremental changes get FLIP. This keeps the very
    // first paint indistinguishable from later switches. A rebuild that lands
    // while the wave is still running replays the same bloom instead of
    // snapping the new circles in opaque.
    const isBulkReveal = previousKind === ''
      || previousKind !== nextKind
      || isScopeTransition
      || wasRevealing;

    if (isBulkReveal && animationsAllowed) {
      // Swap the full icon set as one bloom wave — never FLIP surviving
      // circles across unrelated positions or spawn flying exit clones.
      let enterIndex = 0;
      const nextListRect = nextListEl ? nextListEl.getBoundingClientRect() : null;
      navHost.querySelectorAll('.group-nav-button').forEach(button => {
        const rect = nextListRect ? button.getBoundingClientRect() : null;
        if (!nextListRect || isRectVisibleInsideNavList(rect, nextListRect)) {
          animateNavButtonEnter(button, enterIndex++);
        }
      });
    } else {
      // Switching workspace pages swaps the whole strip (open tabs ↔ saved
      // sessions). Animating that diff would flash every icon and leave flying
      // clones behind, so only same-kind updates animate.
      const animate = previousKind !== ''
        && previousKind === nextKind
        && animationsAllowed;

      if (animate) {
        const nextIds = new Set();
        const nextListRect = nextListEl ? nextListEl.getBoundingClientRect() : null;
        let enterIndex = 0;
        navHost.querySelectorAll('.group-nav-button').forEach(button => {
          const id = button.dataset.groupId || '';
          nextIds.add(id);
          const previous = previousButtons.get(id);
          if (previous) {
            if (isRectVisibleInsideNavList(previous.rect, previousListRect)
              && isRectVisibleInsideNavList(button.getBoundingClientRect(), nextListRect)) {
              animateNavButtonNode(button, previous.rect);
            }
          } else {
            animateNavButtonEnter(button, enterIndex++);
          }
        });
        previousButtons.forEach((previous, id) => {
          if (!nextIds.has(id) && isRectVisibleInsideNavList(previous.rect, previousListRect)) {
            animateNavButtonExit(previous.node, previous.rect);
          }
        });
      }
    }
  }

  navHost.style.display = visible ? 'flex' : 'none';
  if (typeof renderThemeMenu === 'function') renderThemeMenu();
}

function buildOpenTabsSectionActions() {
  // Section header above ALL cards, left to right: close duplicates (only
  // while some card-visible URL is duplicated anywhere in the window), merge
  // every open tab into one Chrome tab group, sleep all, save session, close
  // all. Duplicates are counted over getRealTabs() — the same restorable-tab
  // scope the cards show — so internal pages (chrome://, the dashboard's own
  // new-tab page) never inflate the count.
  //
  // In the all-windows scope the window-bound actions disappear: Chrome tab
  // groups cannot span windows, "save session" only captures this window, and
  // "close all tabs" would close every window at once. The remaining actions
  // (dedup, sleep) squeeze to the left of the relocated scope label.
  const hideWindowOnlyActions = openTabsScope === 'all';
  const counts = {};
  for (const tab of getRealTabs()) {
    if (!tab?.url) continue;
    counts[tab.url] = (counts[tab.url] || 0) + 1;
  }
  const dupeUrls = Object.entries(counts)
    .filter(([, c]) => c > 1)
    .map(([url]) => url);
  const totalExtras = dupeUrls.reduce((sum, url) => sum + counts[url] - 1, 0);
  const dedupLabel = runtimeT
    ? runtimeT('closedDuplicatesCount', { count: totalExtras, suffix: totalExtras !== 1 ? 's' : '' })
    : `Close ${totalExtras} duplicate${totalExtras !== 1 ? 's' : ''}`;
  const dupeUrlsEncoded = dupeUrls.map(url => encodeURIComponent(url)).join(',');

  return `
    ${dupeUrls.length > 0 ? `<button class="section-icon-action" type="button" data-action="dedup-keep-one" data-dupe-urls="${dupeUrlsEncoded}" aria-label="${dedupLabel}" data-tooltip="${dedupLabel}">
      ${ICONS.closeDuplicates}
    </button>` : ''}
    ${hideWindowOnlyActions ? '' : `<button class="section-icon-action" type="button" data-action="group-card-tabs" data-scope="all" aria-label="${runtimeT ? runtimeT('groupCardTabsLabel') : 'Merge into Chrome group'}" data-tooltip="${runtimeT ? runtimeT('groupCardTabsLabel') : 'Merge into Chrome group'}">
      ${ICONS.mergeGroup}
    </button>`}
    ${sleepControlEnabled ? `<button class="section-icon-action" type="button" data-action="sleep-all-open-tabs" aria-label="${runtimeT ? runtimeT('sleepAllOpenTabsButton') : 'Sleep all tabs'}" data-tooltip="${runtimeT ? runtimeT('sleepAllOpenTabsButton') : 'Sleep all tabs'}">${ICONS.moon}</button>` : ''}
    ${hideWindowOnlyActions ? '' : `<button class="section-icon-action" type="button" data-action="save-current-window-session" aria-label="${runtimeT ? runtimeT('saveSessionButton') : 'Save session'}" data-tooltip="${runtimeT ? runtimeT('saveSessionButton') : 'Save session'}">${ICONS.archive}</button>
    <button class="section-icon-action section-icon-action-close" type="button" data-action="close-all-open-tabs" aria-label="${runtimeT ? runtimeT('closeAllTabsButton') : 'Close all tabs'}" data-tooltip="${runtimeT ? runtimeT('closeAllTabsButton') : 'Close all tabs'}">${ICONS.close}</button>`}`;
}

function getOpenTabsScopeLabel() {
  if (openTabsScope === 'all') return runtimeT ? runtimeT('openTabsScopeAll') : 'All tabs';
  return runtimeT ? runtimeT('openTabsSectionTitle') : 'Current window tabs';
}

function syncOpenTabsScopeUi() {
  const section = document.getElementById('openTabsSection');
  const toggle = document.getElementById('openTabsScopeToggle');
  const title = document.getElementById('openTabsSectionTitle');
  const isAll = openTabsScope === 'all';

  if (section) section.classList.toggle('is-all-scope', isAll);
  if (title) title.textContent = getOpenTabsScopeLabel();
  if (toggle) {
    const label = isAll
      ? (runtimeT ? runtimeT('openTabsSwitchToWindowTooltip') : 'Show only this window')
      : (runtimeT ? runtimeT('openTabsSwitchToAllTooltip') : 'Show tabs from all windows');
    toggle.setAttribute('aria-pressed', String(isAll));
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
  }
}

/**
 * toggleOpenTabsScope()
 *
 * Swaps between this window's tabs and every window's tabs. The header label
 * relocates (CSS `order`) and a FLIP transform makes the jump read as a slide;
 * reduced-motion users get the state change without the movement.
 */
async function toggleOpenTabsScope() {
  const toggle = document.getElementById('openTabsScopeToggle');
  const actions = document.getElementById('openTabsSectionCount');
  const prefersReducedMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
  const rectOf = (el) => (el ? el.getBoundingClientRect() : null);
  const beforeToggle = rectOf(toggle);
  const beforeActions = rectOf(actions);

  const nextScope = openTabsScope === 'all' ? 'window' : 'all';
  openTabsScope = nextScope;
  pendingScopeNavTransition = true;
  lastOpenTabsCardOrder = [];
  lastOpenTabsCardSignatures = new Map();
  syncOpenTabsScopeUi();
  // Swap the action set in the same frame so the flip measures final widths.
  const actionsEl = document.getElementById('openTabsSectionCount');
  if (actionsEl) actionsEl.innerHTML = buildOpenTabsSectionActions();

  // Move the header immediately; the slower tab re-query and card rebuild run
  // after the flip has started so the interaction never waits on them.
  if (!prefersReducedMotion) {
    playScopeFlip(toggle, beforeToggle, rectOf(toggle));
    playScopeFlip(actions, beforeActions, rectOf(actions));
  }

  await saveOpenTabsScope(nextScope);
  await fetchOpenTabs();
  await renderDashboard();
}

function playScopeFlip(el, before, after) {
  if (!el || !before || !after) return;
  const deltaX = before.left - after.left;
  const deltaY = before.top - after.top;
  if (!deltaX && !deltaY) return;

  // Same distance-aware duration and curve the group-nav icons use.
  const travel = Math.hypot(deltaX, deltaY);
  const duration = prefersReducedMotion()
    ? 0
    : Math.min(320, Math.max(190, Math.round(172 + travel * 0.28)));

  el.style.transition = 'none';
  el.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0)`;
  requestAnimationFrame(() => {
    el.style.transition = duration
      ? `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1)`
      : 'none';
    el.style.transform = '';
    el.addEventListener('transitionend', () => {
      el.style.transition = '';
    }, { once: true });
  });
}

function renderOpenTabsSummary(realTabs = getRealTabs()) {
  const openTabsSection      = document.getElementById('openTabsSection');
  const openTabsSectionCount = document.getElementById('openTabsSectionCount');
  const openTabsMissionsEl   = document.getElementById('openTabsMissions');

  if (!openTabsSection) return;
  syncOpenTabsScopeUi();

  if (domainGroups.length > 0) {
    if (openTabsSectionCount) {
      openTabsSectionCount.innerHTML = buildOpenTabsSectionActions();
    }
    syncWorkspaceTopNavMarkup(renderGroupNavArea(domainGroups), true);
    if (openTabsMissionsEl) {
      openTabsMissionsEl.querySelector('#tabSessionPicker')?.remove();
      if (tabSessionPickerState.open) {
        openTabsMissionsEl.insertAdjacentHTML('afterbegin', renderTabSessionPicker());
      }
    }
    openTabsSection.style.display = 'block';
    return;
  }

  syncWorkspaceTopNavMarkup(renderGroupNavArea([]), true);
  openTabsSection.style.display = 'block';
  if (openTabsMissionsEl) openTabsMissionsEl.innerHTML = renderMissionsEmptyState();
  if (openTabsSectionCount) openTabsSectionCount.textContent = runtimeT ? runtimeT('emptyTabsCount') : '0 domains';
}

function replaceElementPayload(node, fresh) {
  if (!node || !fresh) return;
  // Update an existing node in place instead of swapping it out: replacing the
  // element cancels CSS animations that are still running (the entrance wave,
  // for one), which made live updates pop mid-animation.
  const freshAttributes = new Set();
  for (const { name, value } of [...fresh.attributes]) {
    freshAttributes.add(name);
    node.setAttribute(name, value);
  }
  for (const { name } of [...node.attributes]) {
    if (!freshAttributes.has(name)) node.removeAttribute(name);
  }
  node.innerHTML = fresh.innerHTML;
}

function patchOpenTabsDomFromGroups(realTabs = getRealTabs(), changedGroupKeys = []) {
  const missionsEl = document.getElementById('openTabsMissions');
  const navHost = getWorkspaceTopNavHost();
  const navListEl = navHost?.querySelector('.group-nav-list[data-nav-kind="open-tabs"]');
  if (!missionsEl || !navHost || !navListEl) {
    renderOpenTabsArea(realTabs);
    return;
  }

  const changedKeys = new Set((changedGroupKeys || []).map(String).filter(Boolean));

  const existingCards = new Map(
    [...missionsEl.querySelectorAll('.mission-card')].map(card => [card.dataset.groupId || '', card])
  );
  const existingButtons = new Map(
    [...navListEl.querySelectorAll('.group-nav-button')].map(button => [button.dataset.groupId || '', button])
  );
  const desiredKeys = domainGroups.map(group => String(group.domain));

  existingCards.forEach((card, key) => {
    if (!desiredKeys.includes(key)) card.remove();
  });
  existingButtons.forEach((button, key) => {
    if (!desiredKeys.includes(key)) button.remove();
  });

  const previousNavRects = new Map();
  navListEl.querySelectorAll('.group-nav-button').forEach(button => {
    previousNavRects.set(button.dataset.groupId || '', button.getBoundingClientRect());
  });

  for (const group of domainGroups) {
    const key = String(group.domain);
    const currentCard = existingCards.get(key) || null;
    let nextCardNode = currentCard;
    if (!currentCard) {
      nextCardNode = buildElementFromHtml(renderDomainCard(group));
    } else if (changedKeys.has(key)) {
      replaceElementPayload(currentCard, buildElementFromHtml(renderDomainCard(group)));
    }
    if (nextCardNode) missionsEl.appendChild(nextCardNode);

    const currentButton = existingButtons.get(key) || null;
    let nextButtonNode = currentButton;
    if (!currentButton) {
      nextButtonNode = buildElementFromHtml(renderGroupNav(group));
    } else if (changedKeys.has(key)) {
      replaceElementPayload(currentButton, buildElementFromHtml(renderGroupNav(group)));
    }
    if (nextButtonNode) navListEl.appendChild(nextButtonNode);
  }

  animateNavButtons(navListEl, previousNavRects);
  // The icons were updated in place above, so the strip already matches this
  // markup; remember it or the summary re-render would swap every button.
  lastWorkspaceTopNavMarkup = renderGroupNavArea(domainGroups);
  renderOpenTabsSummary(realTabs);
}

async function buildDomainGroups(realTabs = getRealTabs()) {
  // Landing pages (Gmail front page, Twitter home, etc.) get their own special group
  // so they can be closed together without affecting content tabs on the same domain.
  // Gmail inbox/sent/search views count as content tabs, not landing pages.
  const LANDING_PAGE_PATTERNS = [
    { hostname: 'mail.google.com', test: (p, h) =>
        !h.includes('#inbox') && !h.includes('#sent') && !h.includes('#search/') },
    { hostname: 'x.com',               pathExact: ['/home'] },
    { hostname: 'www.linkedin.com',    pathExact: ['/'] },
    { hostname: 'github.com',          pathExact: ['/'] },
    { hostname: 'www.youtube.com',     pathExact: ['/'] },
    ...(typeof LOCAL_LANDING_PAGE_PATTERNS !== 'undefined' ? LOCAL_LANDING_PAGE_PATTERNS : []),
  ];

  function isLandingPage(url) {
    try {
      const parsed = new URL(url);
      return LANDING_PAGE_PATTERNS.some(p => {
        const hostnameMatch = p.hostname
          ? parsed.hostname === p.hostname
          : p.hostnameEndsWith
            ? parsed.hostname.endsWith(p.hostnameEndsWith)
            : false;
        if (!hostnameMatch) return false;
        if (p.test)       return p.test(parsed.pathname, url);
        if (p.pathPrefix) return parsed.pathname.startsWith(p.pathPrefix);
        if (p.pathExact)  return p.pathExact.includes(parsed.pathname);
        return parsed.pathname === '/';
      });
    } catch { return false; }
  }

  domainGroups = [];
  // User-created Chrome tab groups render as first-class cards regardless of
  // the sync toggle (the toggle only controls pushing domain mirror groups).
  // Their tabs never fall into domain/landing grouping.
  // In the all-windows scope the dashboard lists every window's groups; ask
  // for an unfiltered query (NaN makes queryUserChromeGroups skip the window
  // filter) so native group cards from other windows still render.
  let userChromeGroups = [];
  if (typeof queryUserChromeGroups === 'function') {
    try {
      const windowId = openTabsScope === 'all'
        ? NaN
        : await getDashboardWindowIdForOpenTabs();
      if (openTabsScope === 'all' || windowId != null) {
        userChromeGroups = await queryUserChromeGroups(
          Number.isFinite(Number(windowId)) ? Number(windowId) : NaN
        );
      } else {
        console.warn('[tab-harbor] buildDomainGroups: no dashboard window id — skipping Chrome group cards');
      }
    } catch (err) {
      console.warn('[tab-harbor] buildDomainGroups: Chrome group detection failed:', err);
    }
  }
  // Distinguish "API failure" from "genuinely no groups": surface a throttled
  // toast ONLY when the whole query failed (no groups came back at all). A
  // single group's transient query failure must not misreport the entire
  // result as unavailable — the snapshot fallback below still protects the
  // affected tabs.
  if (typeof getChromeGroupsLastError === 'function'
      && getChromeGroupsLastError()
      && (userChromeGroups || []).length === 0) {
    const lastToastAt = window.__chromeGroupsErrorToastAt || 0;
    if (Date.now() - lastToastAt > 15000) {
      window.__chromeGroupsErrorToastAt = Date.now();
      showToast(runtimeT ? runtimeT('toastChromeGroupsUnavailable') : 'Could not read Chrome tab groups');
    }
  }
  const chromeOwnedTabIds = new Set((userChromeGroups || []).flatMap(g => g.tabIds || []));
  // When queryUserChromeGroups failed or partially failed (C7), tabs that the
  // openTabs snapshot already knows live in an UNMANAGED native Chrome group
  // must never fall into domain or manual cards — otherwise syncChromeTabGroups
  // could move them out of the user's real group into a dashboard mirror.
  // Managed mirror groups are intentionally NOT treated as user-owned: their
  // tabs belong to domain cards. The fallback is gated on the query failing:
  // on a fully successful query the live tab list is authoritative, and a
  // snapshot that lags behind a tab having LEFT a user group must not hide it
  // from every card until the next fetch.
  const chromeGroupsQueryFailed = typeof getChromeGroupsLastError === 'function' && Boolean(getChromeGroupsLastError());
  if (chromeGroupsQueryFailed) {
    const managedChromeGroupIds = typeof getManagedChromeGroupIds === 'function'
      ? getManagedChromeGroupIds()
      : new Set();
    for (const tab of realTabs) {
      if (Number.isInteger(tab?.groupId) && tab.groupId >= 0 && !managedChromeGroupIds.has(tab.groupId)) {
        chromeOwnedTabIds.add(Number(tab.id));
      }
    }
  }
  const manualGroupMap = Object.fromEntries(
    sessionGroupsState.groups.map(group => [
      group.id,
      {
        domain: `${MANUAL_GROUP_PREFIX}${group.id}`,
        label: group.name,
        tabs: [],
        isManual: true,
        manualGroupId: group.id,
        createdAt: group.createdAt,
      },
    ])
  );
  const groupMap    = {};
  const landingTabs = [];
  const customGroups = typeof LOCAL_CUSTOM_GROUPS !== 'undefined' ? LOCAL_CUSTOM_GROUPS : [];

  function matchCustomGroup(url) {
    try {
      const parsed = new URL(url);
      return customGroups.find(r => {
        const hostMatch = r.hostname
          ? parsed.hostname === r.hostname
          : r.hostnameEndsWith
            ? parsed.hostname.endsWith(r.hostnameEndsWith)
            : false;
        if (!hostMatch) return false;
        if (r.pathPrefix) return parsed.pathname.startsWith(r.pathPrefix);
        return true;
      }) || null;
    } catch { return null; }
  }

  for (const tab of realTabs) {
    // A tab inside a user-created Chrome group belongs to that group's card.
    if (chromeOwnedTabIds.has(tab.id)) continue;
    try {
      const assignedGroupId = sessionGroupsState.assignments[String(tab.id)];
      if (assignedGroupId && manualGroupMap[assignedGroupId]) {
        manualGroupMap[assignedGroupId].tabs.push({
          ...tab,
          manualGroupId: assignedGroupId,
        });
        continue;
      }

      if (isLandingPage(tab.url)) {
        landingTabs.push(tab);
        continue;
      }

      const customRule = matchCustomGroup(tab.url);
      if (customRule) {
        const key = customRule.groupKey;
        if (!groupMap[key]) groupMap[key] = { domain: key, label: customRule.groupLabel, tabs: [] };
        groupMap[key].tabs.push(tab);
        continue;
      }

      let hostname;
      if (tab.url && tab.url.startsWith('file://')) {
        hostname = 'local-files';
      } else {
        const rawHostname = new URL(tab.url).hostname;
        hostname = runtimeGetPrimaryDomain ? runtimeGetPrimaryDomain(rawHostname) : rawHostname;
      }
      if (!hostname) continue;

      if (!groupMap[hostname]) groupMap[hostname] = { domain: hostname, tabs: [] };
      groupMap[hostname].tabs.push(tab);
    } catch {
      // Skip malformed URLs
    }
  }

  if (landingTabs.length > 0) {
    groupMap['__landing-pages__'] = { domain: '__landing-pages__', tabs: landingTabs };
  }

  const landingHostnames = new Set(LANDING_PAGE_PATTERNS.map(p => p.hostname).filter(Boolean));
  const landingSuffixes = LANDING_PAGE_PATTERNS.map(p => p.hostnameEndsWith).filter(Boolean);
  function isLandingDomain(domain) {
    if (landingHostnames.has(domain)) return true;
    return landingSuffixes.some(s => domain.endsWith(s));
  }

  const manualGroups = Object.values(manualGroupMap)
    .filter(group => group.tabs.length > 0)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  const automaticGroups = Object.values(groupMap).sort((a, b) => {
    const aIsLanding = a.domain === '__landing-pages__';
    const bIsLanding = b.domain === '__landing-pages__';
    if (aIsLanding !== bIsLanding) return aIsLanding ? -1 : 1;

    const aIsPriority = isLandingDomain(a.domain);
    const bIsPriority = isLandingDomain(b.domain);
    if (aIsPriority !== bIsPriority) return aIsPriority ? -1 : 1;

    return b.tabs.length - a.tabs.length;
  });

  for (const group of automaticGroups) {
    if (groupLabelOverrides[group.domain]) {
      group.label = groupLabelOverrides[group.domain];
    }
  }

  // Chrome-group cards mirror the browser's tab strip: one card per
  // user-created group, ordered by the group's first tab position.
  // C12: the openTabs snapshot can lag (async/edge timing), so a tab id the
  // snapshot has not materialized yet must not silently empty the card — keep
  // a minimal placeholder so the card still renders and the next refresh
  // fills the rows in.
  const chromeCards = (userChromeGroups || [])
    .map(group => ({
      domain: `${CHROME_GROUP_PREFIX}${group.id}`,
      label: group.title || 'Group',
      tabs: (group.tabIds || []).map(id => {
        const live = openTabs.find(t => Number(t.id) === Number(id));
        return live || { id: Number(id), url: '', title: '', windowId: Number(group.windowId), groupId: Number(group.id) };
      }),
      isChromeGroup: true,
      chromeGroupId: group.id,
      chromeGroupColor: group.color,
      chromeGroupCollapsed: group.collapsed,
      chromePosition: group.minIndex,
    }))
    .filter(group => group.tabs.length > 0);

  if (chromeCards.length > 0) {
    domainGroups = [...chromeCards, ...applyGroupOrder([...manualGroups, ...automaticGroups], groupOrderState)];
  } else {
    domainGroups = applyGroupOrder([...manualGroups, ...automaticGroups], groupOrderState);
  }
  await loadGroupTabOrder(domainGroups);
  return domainGroups;
}

let lastOpenTabsCardSignatures = new Map();
let lastOpenTabsCardOrder = [];
let lastOpenTabsSectionActionsHtml = '';
let renderDashboardInFlightPromise = null;
let renderDashboardRerunRequested = false;

function getDomainGroupRenderSignature(group) {
  const orderedTabs = getOrderedUniqueTabsForGroup(group);
  const groupKey = String(group?.domain || '');
  const expanded = expandedPageChipGroupKeys.has(groupKey) ? '1' : '0';
  const localeTag = globalThis.TabHarborI18n?.locale || 'en';
  const tabsSig = orderedTabs.map(tab => {
    const id = tab?.id ?? '';
    const url = tab?.url || '';
    const title = tab?.title || '';
    const discarded = tab?.discarded ? '1' : '0';
    const active = tab?.active ? '1' : '0';
    const audible = tab?.audible ? '1' : '0';
    const pinned = tab?.pinned ? '1' : '0';
    const fav = tab?.favIconUrl || '';
    return `${id}~${url}~${title}~${discarded}${active}${audible}${pinned}~${fav}`;
  }).join('|');
  return [
    groupKey,
    getGroupDisplayLabel(group),
    group?.isChromeGroup ? `cg:${group.chromeGroupId}:${group.chromeGroupColor}:${group.chromeGroupCollapsed ? 1 : 0}` : '',
    sleepControlEnabled ? 's1' : 's0',
    expanded,
    localeTag,
    tabsSig,
  ].join('::');
}

function renderOpenTabsArea(realTabs = getRealTabs()) {
  const openTabsSection      = document.getElementById('openTabsSection');
  const openTabsMissionsEl   = document.getElementById('openTabsMissions');
  const openTabsSectionCount = document.getElementById('openTabsSectionCount');

  if (domainGroups.length > 0 && openTabsSection) {
    syncOpenTabsScopeUi();
    const actionsHtml = buildOpenTabsSectionActions();
    if (openTabsSectionCount && actionsHtml !== lastOpenTabsSectionActionsHtml) {
      lastOpenTabsSectionActionsHtml = actionsHtml;
      openTabsSectionCount.innerHTML = actionsHtml;
    }

    const canIncrementalPatch = Boolean(
      openTabsMissionsEl &&
      !tabSessionPickerState.open &&
      !groupRenameEditorState &&
      lastOpenTabsCardOrder.length > 0 &&
      !openTabsMissionsEl.querySelector('#tabSessionPicker') &&
      !openTabsMissionsEl.querySelector('.missions-empty-state') &&
      openTabsMissionsEl.querySelectorAll('.mission-card').length === lastOpenTabsCardOrder.length
    );

    if (canIncrementalPatch) {
      const nextSignatures = new Map();
      const nextOrder = [];
      const changedKeys = [];
      for (const group of domainGroups) {
        const key = String(group.domain);
        const sig = getDomainGroupRenderSignature(group);
        nextOrder.push(key);
        nextSignatures.set(key, sig);
        if (lastOpenTabsCardSignatures.get(key) !== sig) {
          changedKeys.push(key);
        }
      }
      const sameOrder = nextOrder.length === lastOpenTabsCardOrder.length
        && nextOrder.every((key, idx) => key === lastOpenTabsCardOrder[idx]);

      if (changedKeys.length === 0 && sameOrder) {
        lastOpenTabsCardSignatures = nextSignatures;
        lastOpenTabsCardOrder = nextOrder;
        syncWorkspaceTopNavMarkup(renderGroupNavArea(domainGroups), true);
        openTabsSection.style.display = 'block';
      } else {
        const navHost = getWorkspaceTopNavHost();
        const navListEl = navHost?.querySelector('.group-nav-list[data-nav-kind="open-tabs"]');
        if (navListEl && changedKeys.length < nextOrder.length) {
          lastOpenTabsCardSignatures = nextSignatures;
          lastOpenTabsCardOrder = nextOrder;
          patchOpenTabsDomFromGroups(realTabs, changedKeys);
          updateOpenTabsStat(realTabs);
          for (const key of expandedPageChipGroupKeys) {
            if (!domainGroups.some(group => String(group.domain) === key)) expandedPageChipGroupKeys.delete(key);
          }
          refreshPageChipSelectionClasses();
          return;
        }
      }
    }

    if (!canIncrementalPatch || !lastOpenTabsCardOrder.length || openTabsMissionsEl?.querySelectorAll('.mission-card').length !== domainGroups.length) {
      lastOpenTabsCardSignatures = new Map();
      lastOpenTabsCardOrder = [];
      for (const group of domainGroups) {
        const key = String(group.domain);
        lastOpenTabsCardOrder.push(key);
        lastOpenTabsCardSignatures.set(key, getDomainGroupRenderSignature(group));
      }
      if (openTabsMissionsEl) openTabsMissionsEl.innerHTML = `${renderTabSessionPicker()}${domainGroups.map(g => renderDomainCard(g)).join('')}`;
      syncWorkspaceTopNavMarkup(renderGroupNavArea(domainGroups), true);
      openTabsSection.style.display = 'block';
    }
  } else if (openTabsSection) {
    lastOpenTabsCardSignatures = new Map();
    lastOpenTabsCardOrder = [];
    lastOpenTabsSectionActionsHtml = '';
    syncWorkspaceTopNavMarkup(renderGroupNavArea([]), true);
    openTabsSection.style.display = 'block';
    if (openTabsMissionsEl) openTabsMissionsEl.innerHTML = renderMissionsEmptyState();
    if (openTabsSectionCount) openTabsSectionCount.textContent = runtimeT ? runtimeT('emptyTabsCount') : '0 domains';
  }

  updateOpenTabsStat(realTabs);

  if (groupRenameEditorState?.shouldFocus) {
    const focusKey = String(groupRenameEditorState.groupKey || '');
    requestAnimationFrame(() => {
      const renameInput = document.querySelector(`[data-group-rename-input="${CSS.escape(focusKey)}"]`);
      if (!renameInput) return;
      renameInput.focus();
      renameInput.select?.();
      if (groupRenameEditorState && groupRenameEditorState.groupKey === focusKey) {
        groupRenameEditorState.shouldFocus = false;
      }
    });
  }

  for (const key of expandedPageChipGroupKeys) {
    if (!domainGroups.some(group => String(group.domain) === key)) expandedPageChipGroupKeys.delete(key);
  }
  // Re-apply the selection highlight and prune ids whose rows are gone; this
  // also re-syncs the batch bar so the header title stays consistent.
  refreshPageChipSelectionClasses();
}

async function renderOpenTabsLayout({ rebuildGroups = true, syncChrome = false, patchDom = false, changedGroupKeys = [] } = {}) {
  const realTabs = getRealTabs();
  if (rebuildGroups) {
    await buildDomainGroups(realTabs);
  }
  if (patchDom) {
    patchOpenTabsDomFromGroups(realTabs, changedGroupKeys);
    refreshPageChipSelectionClasses();
  } else {
    renderOpenTabsArea(realTabs);
  }
  setupImageErrorHandlers();
  if (syncChrome) {
    await syncChromeTabGroupsWithoutImportEcho();
  }
}

/* ----------------------------------------------------------------
   MAIN DASHBOARD RENDERER
   ---------------------------------------------------------------- */

/**
 * renderStaticDashboard()
 *
 * The main render function:
 * 1. Paints greeting + date
 * 2. Fetches open tabs via chrome.tabs.query()
 * 3. Groups tabs by domain (with landing pages pulled out to their own group)
 * 4. Renders domain cards
 * 5. Updates footer stats
 * 6. Renders the todos drawer (deferred column)
 */
async function renderStaticDashboard() {
  // --- Header ---
  const greetingEl = document.getElementById('greeting');
  const dateEl     = document.getElementById('dateDisplay');
  if (greetingEl) greetingEl.textContent = getGreeting();
  if (dateEl)     dateEl.textContent     = getDateDisplay();

  // --- Hitokoto (一言) ---
  const hitokotoEnabled = typeof themePreferences !== 'undefined' ? themePreferences.hitokotoEnabled : true;
  const hitokotoEl     = document.getElementById('hitokoto');
  const hitokotoTextEl = document.getElementById('hitokotoText');
  const hitokotoFromEl = document.getElementById('hitokotoFrom');
  if (hitokotoEnabled && hitokotoEl && hitokotoTextEl && hitokotoFromEl) {
    // Keep the line reserved even before the first quote arrives; showing it
    // later must not push the search field down.
    renderCachedHitokoto(hitokotoTextEl, hitokotoFromEl);
    hitokotoEl.style.display = '';
    void warmHitokotoCacheInBackground();
  } else if (hitokotoEl) {
    hitokotoEl.style.display = 'none';
  }

  renderThemeMenu();

  // --- Fetch tabs & metadata in parallel ---
  await Promise.all([
    renderQuickShortcuts(),
    fetchOpenTabs(),
    loadGroupOrder(),
    loadGroupLabelOverrides(),
  ]);
  const realTabs = getRealTabs();
  await loadSessionGroups(getOpenTabIdsForSessionPruning());
  await buildDomainGroups(realTabs);
  renderOpenTabsArea(realTabs);

  // --- Render the desk & recently-closed drawers ---
  await Promise.all([
    renderDeferredColumn(),
    typeof renderLeftRecentlyClosedColumn === 'function' ? renderLeftRecentlyClosedColumn() : Promise.resolve(),
  ]);
  
  // Setup image error handlers for CSP compliance
  setupImageErrorHandlers();
}

async function renderDashboard() {
  // Re-renders replace the row nodes, so an open preview would point at a
  // detached chip; close it first.
  hideTabPreview();
  if (renderDashboardInFlightPromise) {
    renderDashboardRerunRequested = true;
    return renderDashboardInFlightPromise;
  }

  const runPass = async () => {
    do {
      renderDashboardRerunRequested = false;
      await renderStaticDashboard();
      if (chromeTabGroupsEnabled) {
        await syncChromeTabGroupsWithoutImportEcho();
      }
    } while (renderDashboardRerunRequested);
  };

  renderDashboardInFlightPromise = runPass().finally(() => {
    renderDashboardInFlightPromise = null;
  });
  return renderDashboardInFlightPromise;
}

async function resolveCurrentDashboardTab() {
  let currentTab = null;
  try {
    currentTab = await chrome.tabs.getCurrent();
  } catch {
    currentTab = null;
  }

  if (!currentTab?.id || !currentTab?.windowId) {
    try {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      currentTab = activeTab || currentTab || null;
    } catch {
      currentTab = currentTab || null;
    }
  }

  return currentTab;
}

function shouldSkipStartupTabChange(message = {}) {
  if (Date.now() > dashboardStartupTabChangeIgnoreUntil) return false;
  if (message.source !== 'tabs.onCreated' && message.source !== 'tabs.onUpdated') return false;
  if (currentDashboardTabId == null || message.triggerTabId == null) return false;
  return Number(message.triggerTabId) === Number(currentDashboardTabId);
}

async function collapseChromeGroupsForCurrentTabHarborTab() {
  if (typeof collapseChromeTabGroupsInWindow !== 'function') return;

  const currentTab = await resolveCurrentDashboardTab();

  const isTabHarborTab = isTabHarborNewTabUrl(currentTab?.url);
  if (!currentTab?.windowId || !isTabHarborTab) return;
  await collapseChromeTabGroupsInWindow(currentTab.windowId);
}

function updateBackToTopVisibility() {
  const button = document.getElementById('backToTopBtn');
  if (!button) return;
  const shouldShow = window.scrollY > 320;
  button.classList.toggle('visible', shouldShow);
}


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

document.addEventListener('keydown', (event) => {
  if (event.target?.id === 'bookmarksSearchInput') {
    if (event.key === 'Escape' && bookmarksSearchQuery) {
      event.preventDefault();
      event.stopPropagation();
      bookmarksSearchQuery = '';
      event.target.value = '';
      void renderBookmarksPanel();
      return;
    }
    if (event.key === 'Enter' && !event.isComposing) {
      const firstHit = document.querySelector('#bookmarksList .bookmark-row[data-action="open-bookmark"]');
      if (firstHit) {
        event.preventDefault();
        firstHit.click();
      }
      return;
    }
    return;
  }

  if (
    event.key === '/' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey
  ) {
    const activeEl = document.activeElement;
    const isEditable = Boolean(
      activeEl && (
        activeEl.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName)
      )
    );
    if (isEditable || themeMenuOpen || deferredPanelOpen || leftDrawerOpen || tabPickerOpen || shortcutEditorState?.open) {
      return;
    }
    const searchInput = document.getElementById('headerSearchInput');
    if (searchInput && !searchInput.closest('[hidden]')) {
      event.preventDefault();
      searchInput.focus({ preventScroll: true });
      searchInput.select?.();
    }
  }
}, true);

document.addEventListener('auxclick', async (event) => {
  if (event.button !== 1) return;
  const actionEl = event.target?.closest?.('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  let url = '';
  if (action === 'open-recent-visit') url = actionEl.dataset.recentUrl || '';
  else if (action === 'open-bookmark') url = actionEl.dataset.bookmarkUrl || '';
  else if (action === 'open-quick-shortcut') url = actionEl.dataset.shortcutUrl || '';
  else if (action === 'open-recently-closed-tab') url = actionEl.dataset.closedUrl || '';
  else if (action === 'open-reading-list-entry') url = actionEl.dataset.readingUrl || '';
  if (!url) return;
  event.preventDefault();
  if (chrome?.tabs?.create) {
    await chrome.tabs.create({ url, active: false });
  } else {
    window.open(url, '_blank', 'noopener');
  }
});

document.addEventListener('input', (event) => {
  if (event.target?.id !== 'bookmarksSearchInput') return;
  bookmarksSearchQuery = event.target.value || '';
  clearTimeout(bookmarksSearchTimer);
  bookmarksSearchTimer = setTimeout(() => { void renderBookmarksPanel(); }, 120);
});

// Bookmark rows are divs (role="button") so they can host the inline pin
// control; keep Enter/Space activation working like the old native button.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const row = event.target?.closest?.('.bookmark-row[data-action="open-bookmark"]');
  if (!row || event.target !== row) return;
  event.preventDefault();
  row.click();
});


/* ----------------------------------------------------------------
   EVENT HANDLERS — using event delegation

   One listener on document handles ALL button clicks.
   Think of it as one security guard watching the whole building
   instead of one per door.
   ---------------------------------------------------------------- */

document.addEventListener('click', async (e) => {
  // Clicking outside the tab cards (and the batch action bar) clears the
  // highlight-only selection. Any click clears in-page keyboard focus highlight.
  if (typeof clearKeyboardElementFocus === 'function') {
    clearKeyboardElementFocus();
  }
  if (selectedPageChipIds.size > 0 && !e.target.closest('.mission-card') && !e.target.closest('#pageChipBatchBar')) {
    clearPageChipSelection();
  }
  if (e.target.closest('.chip-reorder-handle')) {
    // Keyboard activation (Enter/Space) toggles the row in the selection;
    // pointer clicks are already handled by the pointerup path.
    if (e.detail === 0 && !(draggedPageChipId && pageChipDragState)) {
      const chip = e.target.closest('[data-chip-sort-id]');
      if (chip) {
        const key = String(chip.dataset.chipSortId || '');
        // A touch/pen tap already toggled this row in the pointerup path — the
        // synthesized click must not toggle it a second time. Keyboard clicks
        // are preceded by a keydown, so they never hit this guard.
        if (pageChipPointerToggleGuard.key === key
          && Date.now() < pageChipPointerToggleGuard.until
          && Date.now() - pageChipLastKeydownAt > 120) return;
        if (e.shiftKey && pageChipSelectionAnchorId) selectPageChipRange(key, pageChipSelectionAnchorId);
        else togglePageChipSelection(key);
      }
    }
    return;
  }
  // Walk up the DOM to find the nearest element with data-action
  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;

  const action = actionEl.dataset.action;

  if (action === 'toggle-zen-mode') {
    e.preventDefault();
    setZenMode(!zenModeEnabled);
    return;
  }

  if (action === 'toggle-theme-advanced') {
    e.preventDefault();
    setThemeAdvancedOpen(!themeAdvancedOpen);
    return;
  }

  if (action === 'toggle-theme-menu') {
    setThemeMenuOpen(!themeMenuOpen);
    return;
  }

  if (action === 'select-theme-menu-tab') {
    themeMenuActiveTab = actionEl.dataset.themeMenuTab === 'features' ? 'features' : 'appearance';
    renderThemeMenu();
    return;
  }

  if (action === 'select-theme') {
    const paletteId = actionEl.dataset.paletteId || 'paper';
    await saveThemePreferences({ paletteId });
    setThemeMenuOpen(false);
    showToast(runtimeT ? runtimeT('toastThemeUpdated') : 'Theme updated');
    return;
  }

  if (action === 'select-theme-mode') {
    const mode = actionEl.dataset.themeMode || 'system';
    await saveThemePreferences({ mode });
    setThemeMenuOpen(false);
    const modeLabelKey = {
      system: 'themeModeSystem',
      light: 'themeModeLight',
      dark: 'themeModeDark',
    }[mode] || 'themeModeSystem';
    const modeLabel = runtimeT
      ? runtimeT(modeLabelKey)
      : mode;
    showToast(runtimeT ? runtimeT('toastThemeModeUpdated', { mode: modeLabel }) : `Appearance mode: ${modeLabel}`);
    return;
  }

  if (action === 'select-color-source') {
    const colorSource = actionEl.dataset.source === 'wallpaper' ? 'wallpaper' : 'preset';
    // Extraction and preference persistence share the ordered save queue.
    await saveThemePreferences({ colorSource });
    showToast(runtimeT ? runtimeT('toastThemeUpdated') : 'Theme updated');
    return;
  }

  if (action === 'select-material') {
    const material = ['default', 'frosted', 'clear'].includes(actionEl.dataset.material) ? actionEl.dataset.material : 'default';
    await saveThemePreferences({ material });
    // Keep the menu open so the intensity slider can be adjusted in place.
    return;
  }

  if (action === 'select-background-type') {
    const backgroundType = ['none', 'image', 'video'].includes(actionEl.dataset.backgroundType) ? actionEl.dataset.backgroundType : 'none';
    // Image/video with no media yet: guide the user to the upload flow.
    if (backgroundType === 'image' && !(themePreferences && themePreferences.customBackground)) {
      document.getElementById('themeBackgroundInput')?.click();
      return;
    }
    if (backgroundType === 'video' && !(themePreferences && (themePreferences.videoPoster || themePreferences.videoMeta))) {
      document.getElementById('themeVideoInput')?.click();
      return;
    }
    await saveThemePreferences({ backgroundType });
    return;
  }

  if (action === 'open-video-picker') {
    document.getElementById('themeVideoInput')?.click();
    return;
  }

  if (action === 'toggle-video-playback') {
    const nextPlayback = themePreferences && themePreferences.videoPlayback === 'paused' ? 'playing' : 'paused';
    await saveThemePreferences({ videoPlayback: nextPlayback });
    return;
  }

  if (action === 'clear-video-wallpaper') {
    const resourceId = themePreferences.videoMeta?.resourceId || '';
    await saveThemePreferences({
      backgroundType: 'none',
      videoPoster: '',
      videoMeta: null,
      videoPlayback: 'playing',
    });
    await globalThis.TabHarborVideoWallpaperStore?.clearVideoBlob(resourceId).catch(() => {});
    setThemeMenuOpen(false);
    showToast(runtimeT ? runtimeT('toastVideoWallpaperCleared') : 'Video wallpaper cleared');
    return;
  }

  if (action === 'select-quick-shortcut-cols') {
    const cols = ['auto', '4', '5'].includes(actionEl.dataset.cols) ? actionEl.dataset.cols : 'auto';
    await saveThemePreferences({ quickShortcutCols: cols });
    // renderThemeMenu does not know about this choice row, so patch it in place.
    document.querySelectorAll('[data-action="select-quick-shortcut-cols"]').forEach(option => {
      const isActive = option.dataset.cols === cols;
      option.classList.toggle('is-active', isActive);
      option.setAttribute('aria-pressed', String(isActive));
    });
    setThemeMenuOpen(false);
    return;
  }

  if (action === 'select-search-engine') {
    const engine = ['default', 'google', 'bing', 'baidu', 'sogou', 'duckduckgo', 'brave', 'yandex', 'custom'].includes(actionEl.dataset.engine) ? actionEl.dataset.engine : 'default';
    await saveThemePreferences({ searchEngine: engine });
    syncSearchPlaceholder();
    // renderThemeMenu does not know about this choice row, so patch it in place.
    document.querySelectorAll('[data-action="select-search-engine"]').forEach(option => {
      const isActive = option.dataset.engine === engine;
      option.classList.toggle('is-active', isActive);
      option.setAttribute('aria-pressed', String(isActive));
    });
    const customSection = document.getElementById('customSearchUrlSection');
    if (customSection) customSection.style.display = engine === 'custom' ? '' : 'none';
    return;
  }

  if (action === 'open-background-picker') {
    document.getElementById('themeBackgroundInput')?.click();
    return;
  }

  if (action === 'clear-custom-background') {
    await saveThemePreferences({ customBackground: '', backgroundType: 'none' });
    setThemeMenuOpen(false);
    showToast(runtimeT ? runtimeT('toastBackgroundCleared') : 'Background cleared');
    return;
  }

  if (action === 'export-config') {
    e.preventDefault();
    await handleExportConfig();
    return;
  }

  if (action === 'import-config') {
    e.preventDefault();
    document.getElementById('configImportInput')?.click();
    return;
  }

  if (action === 'select-language') {
    const language = actionEl.dataset.language || 'auto';
    if (runtimeSetLanguagePreference) {
      await runtimeSetLanguagePreference(language, { reload: true });
      return;
    }
  }

  // ---- Close duplicate Tab Harbor tabs ----
  if (action === 'close-tabout-dupes') {
    // Suppress auto-refresh to prevent animation spam
    window.__suppressAutoRefreshUntil = Date.now() + 2000;

    await closeTabOutDupes();
    await renderDashboard();
    if (window.__tabRefreshTimeout) {
      clearTimeout(window.__tabRefreshTimeout);
      window.__tabRefreshTimeout = null;
    }
    window.__suppressAutoRefreshUntil = 0;
    updateBackToTopVisibility();
    playCloseSound();
    const banner = document.getElementById('tabOutDupeBanner');
    if (banner) {
      banner.style.transition = 'opacity 0.4s';
      banner.style.opacity = '0';
      setTimeout(() => { banner.style.display = 'none'; banner.style.opacity = '1'; }, 400);
    }
    showToast(runtimeT ? runtimeT('toastClosedExtraTabHarborTabs') : 'Closed extra Tab Harbor tabs');
    return;
  }

  if (action === 'toggle-chrome-tab-groups') {
    const nextEnabled = !chromeTabGroupsEnabled;
    if (typeof setThemeMenuOpen === 'function') setThemeMenuOpen(false);
    await applyChromeTabGroupsToggle(nextEnabled);
    return;
  }

  if (action === 'toggle-hitokoto') {
    const nextEnabled = !(typeof themePreferences !== 'undefined' && themePreferences.hitokotoEnabled);
    await saveThemePreferences({ hitokotoEnabled: nextEnabled });
    const hitokotoEl = document.getElementById('hitokoto');
    const hitokotoTextEl = document.getElementById('hitokotoText');
    const hitokotoFromEl = document.getElementById('hitokotoFrom');
    if (hitokotoEl) hitokotoEl.style.display = nextEnabled ? '' : 'none';
    if (nextEnabled && hitokotoTextEl && hitokotoFromEl) {
      const hasCachedHitokoto = renderCachedHitokoto(hitokotoTextEl, hitokotoFromEl);
      if (hitokotoEl) hitokotoEl.style.display = hasCachedHitokoto ? '' : 'none';
      void refreshHitokotoInBackground(hitokotoTextEl, hitokotoFromEl);
    } else if (!nextEnabled && hitokotoTextEl && hitokotoFromEl) {
      hitokotoTextEl.textContent = '';
      hitokotoFromEl.textContent = '';
    }
    // Sync toggle switch visual state (renderThemeMenu does not know about this switch)
    const toggleSwitch = document.querySelector('[data-action="toggle-hitokoto"]');
    if (toggleSwitch) {
      toggleSwitch.classList.toggle('is-active', nextEnabled);
      toggleSwitch.setAttribute('aria-pressed', String(nextEnabled));
    }
    return;
  }

  if (action === 'toggle-recent-visits') {
    const nextEnabled = !(typeof themePreferences !== 'undefined' && themePreferences.recentVisitsEnabled !== false);
    await saveThemePreferences({ recentVisitsEnabled: nextEnabled });
    const toggleSwitch = document.querySelector('[data-action="toggle-recent-visits"]');
    if (toggleSwitch) {
      toggleSwitch.classList.toggle('is-active', nextEnabled);
      toggleSwitch.setAttribute('aria-pressed', String(nextEnabled));
    }
    await renderRecentVisits(true);
    return;
  }

  if (action === 'toggle-bookmarks') {
    const nextEnabled = !(typeof themePreferences !== 'undefined' && themePreferences.bookmarksEnabled !== false);
    await saveThemePreferences({ bookmarksEnabled: nextEnabled });
    const toggleSwitch = document.querySelector('[data-action="toggle-bookmarks"]');
    if (toggleSwitch) {
      toggleSwitch.classList.toggle('is-active', nextEnabled);
      toggleSwitch.setAttribute('aria-pressed', String(nextEnabled));
    }
    await renderBookmarksPanel();
    return;
  }

  if (action === 'clear-header-search') {
    e.preventDefault();
    const searchInput = getSearchSuggestionsInput();
    if (searchInput) {
      searchInput.value = '';
      syncHeaderSearchChrome();
      closeSearchSuggestions({ restoreFocus: true });
    }
    return;
  }

  if (action === 'copy-desk-scratchpad') {
    e.preventDefault();
    const scratchEl = document.getElementById('deskScratchpadInput');
    const text = String(scratchEl?.value || '').trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast(runtimeT ? runtimeT('toastNoteCopied') : 'Note copied');
    } catch { /* clipboard unavailable */ }
    return;
  }

  if (action === 'toggle-shortcuts-help') {
    e.preventDefault();
    setShortcutsHelpOpen(!shortcutsHelpOpen);
    return;
  }

  if (action === 'close-shortcuts-help') {
    e.preventDefault();
    setShortcutsHelpOpen(false, { restoreFocus: true });
    return;
  }

  if (action === 'toggle-sleep-control') {
    const nextEnabled = sleepControlEnabled !== true;
    await saveThemePreferences({ sleepControlEnabled: nextEnabled });
    sleepControlEnabled = nextEnabled;
    await renderDashboard();
    return;
  }

  if (action === 'toggle-close-duplicate-new-tabs') {
    const nextEnabled = !(typeof themePreferences !== 'undefined' && themePreferences.closeDuplicateNewTabsEnabled);
    await saveThemePreferences({ closeDuplicateNewTabsEnabled: nextEnabled });
    const toggleSwitch = document.querySelector('[data-action="toggle-close-duplicate-new-tabs"]');
    if (toggleSwitch) {
      toggleSwitch.classList.toggle('is-active', nextEnabled);
      toggleSwitch.setAttribute('aria-pressed', String(nextEnabled));
    }
    return;
  }

  if (action === 'toggle-auto-focus-search') {
    const nextEnabled = !(typeof themePreferences !== 'undefined' && themePreferences.autoFocusSearchEnabled);
    await saveThemePreferences({ autoFocusSearchEnabled: nextEnabled });
    // Mirror the toggle into localStorage so focus-redirect.js (the first
    // <head> script, which runs before chrome.storage is readable) can decide
    // synchronously whether to self-navigate. '0' = off.
    try {
      localStorage.setItem('tabHarborAutoFocusSearch', nextEnabled ? '1' : '0');
    } catch { /* ignore */ }
    const toggleSwitch = document.querySelector('[data-action="toggle-auto-focus-search"]');
    if (toggleSwitch) {
      toggleSwitch.classList.toggle('is-active', nextEnabled);
      toggleSwitch.setAttribute('aria-pressed', String(nextEnabled));
    }
    return;
  }

  if (action === 'toggle-quick-shortcut-open-mode') {
    const nextMode = (typeof themePreferences !== 'undefined' && themePreferences.quickShortcutOpenMode === 'current-tab') ? 'new-tab' : 'current-tab';
    await saveThemePreferences({ quickShortcutOpenMode: nextMode });
    const toggleSwitch = document.querySelector('[data-action="toggle-quick-shortcut-open-mode"]');
    if (toggleSwitch) {
      toggleSwitch.classList.toggle('is-active', nextMode === 'current-tab');
      toggleSwitch.setAttribute('aria-pressed', String(nextMode === 'current-tab'));
    }
    return;
  }

  if (action === 'toggle-open-tabs-scope') {
    e.preventDefault();
    await toggleOpenTabsScope();
    return;
  }

  if (action === 'open-recent-visit') {
    e.preventDefault();
    const url = actionEl.dataset.recentUrl;
    if (!url) return;
    if (e.ctrlKey || e.metaKey) {
      await chrome.tabs.create({ url, active: false });
      return;
    }
    if (e.shiftKey) {
      await chrome.windows.create({ url, focused: true });
      return;
    }
    await openOrFocusUrl(url);
    return;
  }

  if (action === 'open-bookmark') {
    e.preventDefault();
    const url = actionEl.dataset.bookmarkUrl;
    if (!url) return;
    if (e.ctrlKey || e.metaKey) {
      await chrome.tabs.create({ url, active: false });
      return;
    }
    if (e.shiftKey) {
      await chrome.windows.create({ url, focused: true });
      return;
    }
    await openOrFocusUrl(url);
    return;
  }

  if (action === 'pin-bookmark') {
    e.preventDefault();
    e.stopPropagation();
    await pinBookmarkAsQuickShortcut(
      actionEl.dataset.bookmarkUrl || '',
      actionEl.dataset.bookmarkTitle || ''
    );
    return;
  }

  if (action === 'toggle-bookmark-folder') {
    e.preventDefault();
    const node = bookmarksNodeMap.get(String(actionEl.dataset.bookmarkFolderId || ''));
    if (node) toggleBookmarkFolderRow(actionEl, node);
    return;
  }

  if (action === 'clear-bookmark-search') {
    e.preventDefault();
    bookmarksSearchQuery = '';
    const searchInput = document.getElementById('bookmarksSearchInput');
    if (searchInput) searchInput.value = '';
    await renderBookmarksPanel();
    return;
  }

  if (action === 'switch-drawer-view') {
    e.preventDefault();
    if (typeof switchDeskDrawerView === 'function') {
      await switchDeskDrawerView(actionEl.dataset.view || 'todos');
    }
    return;
  }

  if (action === 'toggle-reading-list-add') {
    e.preventDefault();
    readingListAddOpen = !readingListAddOpen;
    if (typeof renderReadingListPanel === 'function') {
      await renderReadingListPanel();
      if (readingListAddOpen) {
        document.getElementById('readingListUrlInput')?.focus?.({ preventScroll: true });
      }
    }
    return;
  }

  if (action === 'open-reading-list-entry') {
    e.preventDefault();
    const url = actionEl.dataset.readingUrl || '';
    if (!url) return;
    if (e.ctrlKey || e.metaKey) {
      await chrome.tabs.create({ url, active: false });
      return;
    }
    await openOrFocusUrl(url);
    return;
  }

  if (action === 'toggle-reading-list-read') {
    e.preventDefault();
    const url = actionEl.dataset.readingUrl || '';
    const hasRead = actionEl.dataset.hasRead === '1';
    if (url && typeof toggleReadingListEntryRead === 'function') {
      await toggleReadingListEntryRead(url, hasRead);
    }
    return;
  }

  if (action === 'remove-reading-list-entry') {
    e.preventDefault();
    const url = actionEl.dataset.readingUrl || '';
    if (url && typeof removeReadingListEntryByUrl === 'function') {
      await removeReadingListEntryByUrl(url);
      showToast(runtimeT ? runtimeT('toastReadingListRemoved') : 'Removed from reading list');
    }
    return;
  }

  if (action === 'save-window-workspace') {
    e.preventDefault();
    await saveCurrentWindowAsWorkspace();
    return;
  }

  if (action === 'save-current-window-session-drawer') {
    e.preventDefault();
    await openTabSessionPicker({ source: 'current-window' });
    return;
  }

  if (action === 'toggle-watch-group') {
    e.preventDefault();
    const sessionId = actionEl.dataset.savedSessionId || '';
    if (sessionId && typeof toggleWatchGroupExpanded === 'function') {
      toggleWatchGroupExpanded(sessionId);
      if (typeof renderReadingListPanel === 'function') await renderReadingListPanel();
    }
    return;
  }

  if (action === 'restore-watch-group') {
    e.preventDefault();
    const sessionId = actionEl.dataset.savedSessionId || '';
    if (!sessionId) return;
    try {
      const result = await restoreSavedTabSession(sessionId);
      showToast(runtimeT
        ? runtimeT('toastSessionRestored', { count: result?.restoredCount || 0 })
        : `Restored ${result?.restoredCount || 0} tabs`);
    } catch {
      showToast(runtimeT ? runtimeT('toastSessionActionFailed') : 'Could not update saved tabs');
    }
    return;
  }

  if (action === 'sync-watch-group-to-reading') {
    e.preventDefault();
    const sessionId = actionEl.dataset.savedSessionId || '';
    if (!sessionId || !runtimeGetSavedTabSessions) return;
    const sessions = await runtimeGetSavedTabSessions();
    const target = sessions.find(item => String(item?.id || '') === String(sessionId));
    const added = await syncTabsToChromeReadingList(target?.tabs || []);
    if (typeof renderReadingListPanel === 'function') await renderReadingListPanel();
    showToast(runtimeT
      ? runtimeT('toastWatchGroupSyncedReading', { count: added })
      : `Added ${added} tabs to Chrome Reading List`);
    return;
  }

  if (action === 'delete-watch-group') {
    e.preventDefault();
    const sessionId = actionEl.dataset.savedSessionId || '';
    const deleteApi = globalThis.TabHarborTabSessions?.deleteSavedTabSession;
    if (!sessionId || typeof deleteApi !== 'function') return;
    await deleteApi(sessionId);
    if (typeof renderReadingListPanel === 'function') await renderReadingListPanel();
    showToast(runtimeT ? runtimeT('toastSessionDeleted') : 'Session deleted');
    return;
  }

  if (action === 'open-watch-group-tab') {
    e.preventDefault();
    const url = actionEl.dataset.tabUrl || '';
    if (!url) return;
    await restoreSavedTabToBrowser(url);
    showToast(runtimeT ? runtimeT('toastSavedSessionTabRestored') : 'Restored tab');
    return;
  }

  if (action === 'push-watch-tab-to-reading') {
    e.preventDefault();
    const url = actionEl.dataset.tabUrl || '';
    const title = actionEl.dataset.tabTitle || '';
    if (url && typeof addReadingListEntry === 'function') {
      await addReadingListEntry(url, title);
      showToast(runtimeT ? runtimeT('toastReadingListAdded') : 'Added to reading list');
    }
    return;
  }

  if (action === 'remove-watch-group-tab') {
    e.preventDefault();
    const sessionId = actionEl.dataset.savedSessionId || '';
    const tabIndex = Number(actionEl.dataset.savedTabIndex);
    const sessionsApi = globalThis.TabHarborTabSessions;
    if (!sessionId || !Number.isInteger(tabIndex) || !sessionsApi?.getSavedTabSessions) return;
    const sessions = await sessionsApi.getSavedTabSessions();
    const session = sessions.find(item => String(item?.id || '') === String(sessionId));
    if (!session || !Array.isArray(session.tabs)) return;
    const nextTabs = session.tabs.filter((_, idx) => idx !== tabIndex);
    if (nextTabs.length === 0 && typeof sessionsApi.deleteSavedTabSession === 'function') {
      await sessionsApi.deleteSavedTabSession(sessionId);
    } else if (typeof sessionsApi.updateSavedTabSessionTabs === 'function') {
      await sessionsApi.updateSavedTabSessionTabs(sessionId, nextTabs);
    }
    if (typeof renderReadingListPanel === 'function') await renderReadingListPanel();
    return;
  }

  if (action === 'toggle-left-drawer') {
    e.preventDefault();
    if (typeof setLeftDrawerOpen === 'function') {
      setLeftDrawerOpen(!leftDrawerOpen);
    }
    return;
  }

  if (action === 'close-left-drawer') {
    e.preventDefault();
    if (typeof setLeftDrawerOpen === 'function') {
      setLeftDrawerOpen(false);
    }
    return;
  }

  if (action === 'toggle-recently-closed-search') {
    e.preventDefault();
    recentlyClosedSearchOpen = !recentlyClosedSearchOpen;
    if (!recentlyClosedSearchOpen) recentlyClosedSearchQuery = '';
    if (typeof renderRecentlyClosedPanel === 'function') {
      await renderRecentlyClosedPanel();
      if (recentlyClosedSearchOpen) {
        document.getElementById('recentlyClosedSearchInput')?.focus?.({ preventScroll: true });
      }
    }
    return;
  }

  if (action === 'clear-recently-closed') {
    e.preventDefault();
    if (typeof clearRecentlyClosedTabEntries === 'function') {
      await clearRecentlyClosedTabEntries();
      showToast(runtimeT ? runtimeT('toastClosedTabsCleared') : 'Recently closed cleared');
    }
    return;
  }

  if (action === 'open-recently-closed-tab') {
    e.preventDefault();
    const url = actionEl.dataset.closedUrl || '';
    if (!url) return;
    if (e.ctrlKey || e.metaKey) {
      await chrome.tabs.create({ url, active: false });
      return;
    }
    if (typeof openOrFocusUrl === 'function') {
      await openOrFocusUrl(url);
    } else if (chrome?.tabs?.create) {
      await chrome.tabs.create({ url, active: true });
    }
    return;
  }

  if (action === 'dismiss-recently-closed-tab') {
    e.preventDefault();
    const url = actionEl.dataset.closedUrl || '';
    if (url && typeof removeRecentlyClosedTabEntry === 'function') {
      await removeRecentlyClosedTabEntry(url);
    }
    return;
  }

  const card = actionEl.closest('.mission-card');

  if (action === 'save-current-window-session') {
    if (!actionEl.closest('#homePage')) return;
    e.preventDefault();
    await openTabSessionPicker({ source: 'current-window' });
    return;
  }

  if (action === 'close-session-picker') {
    e.preventDefault();
    closeTabSessionPicker();
    return;
  }

  if (action === 'select-session-picker-mode') {
    e.preventDefault();
    const requestedMode = actionEl.dataset.sessionPickerMode || 'new';
    const nextMode = ['existing', 'replace'].includes(requestedMode) ? requestedMode : 'new';
    if ((nextMode === 'existing' || nextMode === 'replace') && !tabSessionPickerState.savedSessions?.length) return;
    tabSessionPickerState = {
      ...tabSessionPickerState,
      mode: nextMode,
      targetSessionId: tabSessionPickerState.targetSessionId || String(tabSessionPickerState.savedSessions?.[0]?.id || ''),
    };
    renderOpenTabsArea();
    return;
  }

  if (action === 'toggle-session-picker-sync-reading') {
    tabSessionPickerState = {
      ...tabSessionPickerState,
      alsoAddToReadingList: Boolean(actionEl.checked),
    };
    return;
  }

  if (action === 'toggle-session-picker-group') {
    const groupKey = actionEl.dataset.groupKey || '';
    const groupIds = getTabSessionPickerGroupIds(groupKey, tabSessionPickerState.groups);
    const selected = new Set(getTabSessionPickerSelectedIds());
    const checked = groupIds.length > 0 && groupIds.every(id => selected.has(id));
    groupIds.forEach(id => {
      if (checked) selected.delete(id);
      else selected.add(id);
    });
    tabSessionPickerState = {
      ...tabSessionPickerState,
      selectedTabIds: [...selected],
    };
    renderOpenTabsArea();
    return;
  }

  if (action === 'toggle-session-picker-tab') {
    const tabId = String(actionEl.dataset.tabId || '');
    if (!tabId) return;
    const selected = new Set(getTabSessionPickerSelectedIds());
    if (selected.has(tabId)) selected.delete(tabId);
    else selected.add(tabId);
    tabSessionPickerState = {
      ...tabSessionPickerState,
      selectedTabIds: [...selected],
    };
    renderOpenTabsArea();
    return;
  }

  if (action === 'save-selected-session-tabs') {
    e.preventDefault();
    await submitTabSessionPicker();
    return;
  }

  if (action === 'rename-session-group') {
    e.stopPropagation();
    const groupKey = actionEl.dataset.groupKey || '';
    const manualGroupId = actionEl.dataset.manualGroupId || '';
    openGroupRenameEditor(groupKey, manualGroupId);
    return;
  }

  if (action === 'cancel-group-rename') {
    e.stopPropagation();
    closeGroupRenameEditor();
    await renderDashboard();
    return;
  }

  // ---- Expand overflow chips ("+N more") ----
  if (action === 'expand-chips') {
    const cardEl = actionEl.closest('.mission-card');
    const collapsed = cardEl ? [...cardEl.querySelectorAll('.page-chip--collapsed')] : [];
    collapsed.forEach(chip => chip.classList.remove('page-chip--collapsed'));
    actionEl.remove();
    // Remember the expansion so drag commits and refreshes keep it open.
    const groupKey = String(cardEl?.dataset?.groupId || '');
    if (groupKey) expandedPageChipGroupKeys.add(groupKey);
    // Keyboard activation should hand focus to the newly revealed rows
    // instead of dropping it to the page body.
    if (e.detail === 0) {
      const firstHandle = collapsed[0]?.querySelector('[data-chip-drag-handle="tab"]');
      if (firstHandle) firstHandle.focus();
    }
    return;
  }

  // ---- Focus a specific tab ----
  if (action === 'focus-tab') {
    if (Date.now() < suppressPageChipClickUntil) return;
    const chip = actionEl.closest('[data-chip-sort-id]');
    const key = chip ? String(chip.dataset.chipSortId || '') : '';
    // The pointerup path already handled this gesture as a click (a toggle);
    // the click that follows must not toggle the row again — or jump to the
    // tab the user just deselected. Row bodies are not keyboard-focusable, so
    // no keydown bypass is needed here (unlike the handle branch above).
    const toggleGuardHit = Boolean(key)
      && pageChipPointerToggleGuard.key === key
      && Date.now() < pageChipPointerToggleGuard.until;
    if (toggleGuardHit) return;
    // While a multi-selection exists, clicking a row toggles it in the
    // selection instead of activating the tab — batch mode never jumps.
    if (selectedPageChipIds.size > 0) {
      if (key) {
        if (e.shiftKey && pageChipSelectionAnchorId) {
          selectPageChipRange(key, pageChipSelectionAnchorId);
        } else {
          togglePageChipSelection(key);
        }
      }
      return;
    }
    const tabUrl = actionEl.dataset.tabUrl;
    const tabId = actionEl.dataset.tabId || '';
    if (tabUrl || tabId) await focusTab(tabUrl, tabId);
    return;
  }

  if (action === 'toggle-chrome-tab-groups') {
    return;
  }

  if (action === 'jump-to-domain') {
    if (Date.now() < suppressJumpUntil) return;
    const domainId = actionEl.dataset.domainId;
    if (!domainId) return;
    const target = document.querySelector(`.mission-card[data-domain-id="${domainId}"]`);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.classList.add('group-nav-target');
    setTimeout(() => target.classList.remove('group-nav-target'), 1200);
    return;
  }

  // ---- Close a single tab ----
  if (action === 'close-single-tab') {
    e.stopPropagation(); // don't trigger parent chip's focus-tab
    const tabUrl = actionEl.dataset.tabUrl;
    const tabId = actionEl.dataset.tabId || '';
    if (!tabUrl && !tabId) return;

    // Close the tab in Chrome directly. Prefer id so suspended/canonical URLs
    // and duplicate pages cannot close the wrong tab.
    await runWithSuppressedRefresh(async () => {
      await removeOpenTabByIdOrUrl(tabId, tabUrl);
      await fetchOpenTabs();
      await loadSessionGroups(getOpenTabIdsForSessionPruning());
    });

    playCloseSound();

    // Animate the chip row out
    const chip = actionEl.closest('.page-chip');
    const parentCard = chip?.closest('.mission-card');
    
    if (chip) {
      const rect = chip.getBoundingClientRect();
      shootConfetti(rect.left + rect.width / 2, rect.top + rect.height / 2);
      
      // First phase: fade and scale down
      chip.style.transition = 'opacity 0.15s ease, transform 0.15s ease';
      chip.style.opacity    = '0';
      chip.style.transform  = 'scale(0.95)';
      
      setTimeout(() => {
        // Second phase: collapse height to 0 for smooth upward slide
        chip.style.transition = 'height 0.2s ease-out, margin 0.2s ease-out, padding 0.2s ease-out, opacity 0.1s';
        chip.style.height     = '0';
        chip.style.marginTop  = '0';
        chip.style.marginBottom = '0';
        chip.style.paddingTop = '0';
        chip.style.paddingBottom = '0';
        chip.style.overflow   = 'hidden';
        
        setTimeout(() => {
          chip.remove();
          
          // Check if card is now empty and animate it out
          if (parentCard) {
            const remainingChips = parentCard.querySelectorAll('.page-chip[data-action="focus-tab"]');
            
            if (remainingChips.length === 0) {
              // Card is empty - wait a brief moment for layout to settle, then animate card out
              setTimeout(() => {
                animateCardOut(parentCard);
              }, 50);
            }
          }
        }, 200);
      }, 150);
    }

    // Update footer
    updateOpenTabsStat();

    const closedUrl = tabUrl && (!runtimeIsRestorableTabUrl || runtimeIsRestorableTabUrl(tabUrl)) ? tabUrl : '';
    showToast(
      runtimeT ? runtimeT('toastTabClosed') : 'Tab closed',
      closedUrl ? {
        action: {
          label: runtimeT ? runtimeT('undoButton') : 'Undo',
          fn: async () => {
            await chrome.tabs.create({ url: closedUrl, active: true });
          },
        },
      } : undefined
    );
    return;
  }

  // ---- Discard (sleep) a single tab ----
  if (action === 'discard-tab') {
    e.stopPropagation();
    const tabId = actionEl.dataset.tabId;
    if (!tabId) return;

    window.__suppressAutoRefreshUntil = Date.now() + 2000;

    // A chip can outlive its tab when the tab is replaced/closed without a
    // refresh (e.g. an OAuth/redirect flow swaps the tab id). Sleeping a ghost
    // id would silently no-op, and the re-render would then drop the dangling
    // manual-group assignment — making the card structure look wrong. Detect it
    // up front: re-render to drop the ghost row, and let the refresh prune any
    // dangling assignment.
    const { discarded, failed, stale } = await sleepTabsByIds([tabId], { skipActive: false });
    if (stale > 0) {
      // The chip outlived its tab: prune the dangling assignment right away
      // (same as the success branch) so the re-render drops both the ghost
      // row and its stale manual-group entry, even if the background refresh
      // message is suppressed by the window below.
      await fetchOpenTabs();
      await loadSessionGroups(getOpenTabIdsForSessionPruning());
      await renderDashboard();
      updateBackToTopVisibility();
      window.__suppressAutoRefreshUntil = 0;
      showToast(runtimeT ? runtimeT('toastTabAlreadyClosed') || 'Tab already closed' : 'Tab already closed');
      return;
    }

    if (failed > 0 || discarded === 0) {
      window.__suppressAutoRefreshUntil = 0;
      showToast(runtimeT ? runtimeT('toastTabDiscardFailed') || 'Failed to sleep tab' : 'Failed to sleep tab');
      return;
    }

    await fetchOpenTabs();
    await loadSessionGroups(getOpenTabIdsForSessionPruning());
    await renderDashboard();
    updateBackToTopVisibility();
    window.__suppressAutoRefreshUntil = 0;

    showToast(runtimeT ? runtimeT('toastTabDiscarded') : 'Tab sleeping');
    return;
  }

  // ---- Save a single tab as its own session snapshot (then close it) ----
  if (action === 'save-single-tab-session') {
    e.stopPropagation();
    const tabId = actionEl.dataset.tabId || '';
    if (!tabId) return;

    await openSessionPickerForTabs([tabId], 'single-tab');
    return;
  }

  // ---- Batch actions for the handle multi-selection ----
  if (action === 'batch-close-tabs') {
    e.stopPropagation();
    if (batchActionInFlight) return;
    batchActionInFlight = true;
    try {
      beginBatchAction();
      const tabIds = getSelectedBatchTabIds();
      const { closedCount } = await closeTabsSafely(tabIds);
      await finishBatchAction({ clearSelection: true });
      showToast(runtimeT ? runtimeT('toastBatchClosed', { count: closedCount }) : `${closedCount} tabs closed`);
      return;
    } finally {
      batchActionInFlight = false;
      window.__suppressAutoRefreshUntil = 0;
    }
  }

  if (action === 'batch-discard-tabs') {
    e.stopPropagation();
    if (!sleepControlEnabled) return;
    if (batchActionInFlight) return;
    batchActionInFlight = true;
    try {
      beginBatchAction();
      // Resolve each selected chip to its live tab id through the current DOM,
      // then keep the ORIGINAL chip sort ids for every tab that survives. This
      // preserves selection across all cards even when a chip sort id is not a
      // plain tab id (e.g. URL-based tokens or placeholder rows).
      const chipTabIds = getPageChipTabIdMap();
      const tabIds = [...selectedPageChipIds]
        .map(chipId => chipTabIds.get(String(chipId)))
        .filter(tabId => tabId != null);
      const { discarded, failed, skippedActive, stale, resultsByTabId } = await sleepTabsByIds(tabIds, { skipActive: true });
      // Chips that could not be resolved to a numeric tab id did not take
      // part in the sleep, so they were not affected — keep them selected.
      // Chips whose tab was processed stay selected when the tab survived
      // (stale/failed/skipped-active included); rows that are really gone
      // are pruned by refreshPageChipSelectionClasses after the render.
      const keptChipIds = [...selectedPageChipIds].filter(chipId => {
        const tabId = chipTabIds.get(String(chipId));
        return tabId == null || resultsByTabId.has(tabId);
      });
      await finishBatchAction({ keptChipIds });
      if (discarded > 0) {
        showToast(runtimeT ? runtimeT('toastTabsDiscarded', { count: discarded }) : `${discarded} tabs sleeping`);
      } else if (failed > 0) {
        showToast(runtimeT ? runtimeT('toastTabDiscardFailed') : 'Failed to sleep tab');
      } else if (skippedActive > 0) {
        showToast(runtimeT ? runtimeT('toastBatchSleepNone') : 'Selected tabs are active');
      } else if (stale > 0) {
        showToast(runtimeT ? runtimeT('toastTabAlreadyClosed') : 'Tab already closed');
      }
      return;
    } finally {
      batchActionInFlight = false;
      window.__suppressAutoRefreshUntil = 0;
    }
  }

  // ---- Deduplicate within the selection, keep one copy per URL ----
  if (action === 'batch-dedup-selection') {
    e.stopPropagation();
    if (batchActionInFlight) return;
    batchActionInFlight = true;
    try {
      beginBatchAction();
      const chipTabIds = getPageChipTabIdMap();
      const tabIds = getSelectedBatchTabIds();
      const { closedCount, closedTabIds } = await closeDuplicatesInSelection(tabIds);
      // Keep the ORIGINAL chip sort ids that survive dedup, so selection is
      // preserved on every card even when a chip id is not a plain tab id.
      // Chips without a resolvable numeric tab id did not take part in the
      // dedup — keep them selected. refreshPageChipSelectionClasses prunes
      // any id that no longer has a row.
      const keptChipIds = [...selectedPageChipIds].filter(chipId => {
        const tabId = chipTabIds.get(String(chipId));
        return tabId == null || !closedTabIds.has(tabId);
      });
      await finishBatchAction({ keptChipIds });
      if (closedCount > 0) {
        showToast(runtimeT
          ? runtimeT('toastBatchClosedDuplicates', { count: closedCount })
          : `Closed ${closedCount} duplicate tabs`);
      } else {
        showToast(runtimeT ? runtimeT('toastBatchNoDuplicates') : 'No duplicate tabs in selection');
      }
      return;
    } finally {
      batchActionInFlight = false;
      window.__suppressAutoRefreshUntil = 0;
    }
  }

  if (action === 'batch-copy-links') {
    e.stopPropagation();
    const selectedTabs = getSelectedBatchTabIds()
      .map(id => (openTabs || []).find(tab => Number(tab.id) === Number(id)))
      .filter(Boolean);
    await copyGroupLinks(selectedTabs, { markdown: !e.shiftKey });
    return;
  }

  if (action === 'batch-append-notes') {
    e.stopPropagation();
    const selectedTabs = getSelectedBatchTabIds()
      .map(id => (openTabs || []).find(tab => Number(tab.id) === Number(id)))
      .filter(Boolean);
    await appendTabsToScratchpad(selectedTabs);
    return;
  }

  if (action === 'batch-save-session') {
    e.stopPropagation();
    const tabIds = getSelectedBatchTabIds().map(String);
    if (!tabIds.length) return;
    await openSessionPickerForTabs(tabIds, 'selected');
    return;
  }

  // ---- Merge the whole selection into ONE new Chrome tab group ----
  if (action === 'batch-merge-chrome-group') {
    e.stopPropagation();
    if (batchActionInFlight) return;
    batchActionInFlight = true;
    try {
      // Skip pinned tabs (Chrome cannot group them). Tabs already inside a
      // Chrome group ARE merged: chrome.tabs.group without a groupId moves them
      // out of their source group and into the newly created group.
      const pinnedIds = new Set((openTabs || []).filter(t => t?.pinned).map(t => Number(t.id)));
      const allSelected = getSelectedBatchTabIds();
      const tabIds = allSelected.filter(id => !pinnedIds.has(id));
      const skippedCount = allSelected.length - tabIds.length;
      if (!tabIds.length) {
        showToast(runtimeT ? runtimeT('toastBatchMergeNoEligible') : 'No eligible tabs to merge');
        return;
      }
      beginBatchAction();

      let mergeResult;
      try {
        // Resolve the name from the ACTUAL merged ids: stale ids dropped by
        // groupTabsWithStaleRetry must not drive the group name.
        const title = (mergedIds) => buildBatchMergeGroupTitle(mergedIds);
        const color = typeof runtimeAssignGroupColor === 'function'
          ? runtimeAssignGroupColor('all', chromeGroupMergeColorIndex++)
          : 'blue';
        mergeResult = await mergeTabsIntoChromeGroup(tabIds, { title, color });
      } catch (err) {
        window.__suppressAutoRefreshUntil = 0;
        showToast(runtimeT ? runtimeT('toastGroupCreateFailed') : 'Could not create Chrome tab group');
        return;
      }

      // Tabs moving into a native group drop their dashboard manual-group
      // assignments (same cleanup as the drag-into-Chrome-group path). The
      // group side effect has already happened, so a storage failure must not
      // leave the selection/suppression dangling (C6/C22).
      const mergedTabIds = mergeResult?.mergedTabIds || tabIds;
      try {
        let nextState = clearTabsFromSessionGroups(sessionGroupsState, mergedTabIds);
        nextState = pruneSessionGroups(nextState, getOpenTabIdsForSessionPruning());
        await saveSessionGroups(nextState);
      } catch (err) {
        console.warn('[tab-harbor] batch merge: session cleanup failed after group creation:', err);
        await finishBatchAction({ clearSelection: true });
        showToast(runtimeT ? runtimeT('toastBatchMergeCleanupFailed') : 'Merged tabs, but could not update saved groups');
        return;
      }

      await finishBatchAction({ clearSelection: true });
      if (!mergeResult.updated) {
        showToast(runtimeT
          ? runtimeT('toastBatchMergedGroupRenameFailed', { count: mergedTabIds.length })
          : `Merged ${mergedTabIds.length} tabs, but could not name the group`);
      } else if (skippedCount > 0) {
        showToast(runtimeT
          ? runtimeT('toastBatchMergedChromeGroupWithSkipped', { count: mergedTabIds.length, skipped: skippedCount })
          : `Merged ${mergedTabIds.length} tabs into a Chrome tab group (${skippedCount} skipped)`);
      } else {
        showToast(runtimeT
          ? runtimeT('toastBatchMergedChromeGroup', { count: mergedTabIds.length })
          : `Merged ${mergedTabIds.length} tabs into a Chrome tab group`);
      }
      return;
    } finally {
      batchActionInFlight = false;
      window.__suppressAutoRefreshUntil = 0;
    }
  }

  if (action === 'clear-chip-selection') {
    e.stopPropagation();
    clearPageChipSelection();
    return;
  }

  // ---- Close all tabs in a domain group ----
  if (action === 'close-domain-tabs') {
    if (cardActionInFlight) return;
    cardActionInFlight = true;
    try {
      const domainId = actionEl.dataset.domainId;
      const group    = domainGroups.find(g => {
        return 'domain-' + g.domain.replace(/[^a-z0-9]/g, '-') === domainId;
      });
      if (!group) return;

      // Suppress auto-refresh to prevent animation spam
      window.__suppressAutoRefreshUntil = Date.now() + 2000;

      const urls      = group.tabs.map(t => t.url);
      // Landing pages and custom groups (whose domain key isn't a real hostname)
      // must use exact URL matching to avoid closing unrelated tabs. Chrome-group
      // cards are scoped by their own tab ids: URL matching would close same-URL
      // tabs outside the group (C12).
      const useExact  = group.domain === '__landing-pages__' || !!group.label;

      // Start the card exit immediately so the close feels instant; the tabs
      // close in the background below (the suppressed refresh syncs the rest).
      if (card) {
        playCloseSound();
        animateCardOut(card);
      }

      // Remove from in-memory groups
      const idx = domainGroups.indexOf(group);
      if (idx !== -1) domainGroups.splice(idx, 1);

      // Close the tabs in the background (the card is already exiting), then
      // rebuild so the nav and remaining cards reflect the closed group.
      let closeResult = { closedCount: 0 };
      try {
        if (group.isChromeGroup) {
          const tabIds = group.tabs.map(t => Number(t.id)).filter(Number.isFinite);
          closeResult = await closeTabsSafely(tabIds, { playSound: false });
        } else {
          closeResult = await closeTabsByUrlsSafely(urls, { exact: useExact, playSound: false });
        }
      } catch { /* swallow: tabs may already be gone */ }
      await renderDashboard();
      window.__suppressAutoRefreshUntil = 0;

      const closedCount = closeResult.closedCount;
      const groupLabel = group.domain === '__landing-pages__'
        ? (runtimeT ? runtimeT('homepagesLabel') : 'Homepages')
        : (group.label || friendlyDomain(group.domain));
      const tabsWord = runtimeT
        ? (closedCount === 1 ? runtimeT('tabsWordSingular') : runtimeT('tabsWordPlural'))
        : `tab${closedCount !== 1 ? 's' : ''}`;
      showToast(runtimeT
        ? runtimeT('closedTabsFromGroup', { count: closedCount, tabsWord, groupLabel })
        : `Closed ${closedCount} ${tabsWord} from ${groupLabel}`);

      updateOpenTabsStat();
      return;
    } finally {
      // A rejected close/query/render must not strand the event-driven tab
      // refresh behind a stale suppression deadline.
      window.__suppressAutoRefreshUntil = 0;
      cardActionInFlight = false;
    }
  }

  // ---- Copy a whole group as a Markdown list (Shift: plain URLs) ----
  if (action === 'copy-domain-links') {
    e.preventDefault();
    e.stopPropagation();
    const domainId = actionEl.dataset.domainId || '';
    const group = domainGroups.find(g => getStableGroupId(g.domain) === domainId);
    if (!group) return;
    await copyGroupLinks(getOrderedUniqueTabsForGroup(group), { markdown: !e.shiftKey });
    return;
  }

  // ---- Save a whole domain group as one session snapshot (then close it) ----
  if (action === 'save-domain-session') {
    e.preventDefault();
    const domainId = actionEl.dataset.domainId || '';
    const group = domainGroups.find(g => getStableGroupId(g.domain) === domainId);
    if (!group) return;

    const tabIds = getOrderedUniqueTabsForGroup(group)
      .map(tab => String(tab?.id || ''))
      .filter(Boolean);
    if (!tabIds.length) return;

    await openSessionPickerForTabs(tabIds, 'group');
    return;
  }

  // ---- Sleep all tabs in a domain group ----
  if (action === 'sleep-domain-tabs') {
    if (cardActionInFlight) return;
    cardActionInFlight = true;
    try {
      const domainId = actionEl.dataset.domainId || '';
      const group = domainGroups.find(g => getStableGroupId(g.domain) === domainId);
      if (!group) return;

      // Already-discarded rows have no sleep button and cannot be discarded
      // again; filter them out so "nothing left to sleep" is a silent no-op
      // instead of a misleading failure toast.
      const tabIds = getOrderedUniqueTabsForGroup(group).filter(t => !t.active && !t.discarded).map(t => t.id);
      if (!tabIds.length) return;

      window.__suppressAutoRefreshUntil = Date.now() + 2000;

      const { discarded } = await sleepTabsByIds(tabIds, { skipActive: true });
      if (discarded === 0) {
        window.__suppressAutoRefreshUntil = 0;
        showToast(runtimeT ? runtimeT('toastTabDiscardFailed') || 'Failed to sleep tabs' : 'Failed to sleep tabs');
        return;
      }

      await fetchOpenTabs();
      await loadSessionGroups(getOpenTabIdsForSessionPruning());
      await renderDashboard();
      window.__suppressAutoRefreshUntil = 0;

      showToast(runtimeT
        ? runtimeT('toastTabsDiscarded', { count: discarded })
        : `${discarded} tabs sleeping`);
      return;
    } finally {
      cardActionInFlight = false;
    }
  }

  // ---- Sleep all open tabs ----
  if (action === 'sleep-all-open-tabs') {
    // Same as the per-group path: already-discarded tabs are not sleepable
    // again, so an all-slept window is a silent no-op, not a false failure.
    const tabIds = getRealTabs().filter(t => !t.active && !t.discarded).map(t => t.id);
    if (!tabIds.length) return;

    window.__suppressAutoRefreshUntil = Date.now() + 2000;

    const { discarded } = await sleepTabsByIds(tabIds, { skipActive: true });
    if (discarded === 0) {
      window.__suppressAutoRefreshUntil = 0;
      showToast(runtimeT ? runtimeT('toastTabDiscardFailed') || 'Failed to sleep tabs' : 'Failed to sleep tabs');
      return;
    }

    await fetchOpenTabs();
    await loadSessionGroups(getOpenTabIdsForSessionPruning());
    await renderDashboard();
    window.__suppressAutoRefreshUntil = 0;

    showToast(runtimeT
      ? runtimeT('toastTabsDiscarded', { count: discarded })
      : `${discarded} tabs sleeping`);
    return;
  }

  // ---- Merge tabs into one Chrome tab group ----
  if (action === 'group-card-tabs') {
    if (cardActionInFlight) return;
    cardActionInFlight = true;
    try {
      const scope = actionEl.dataset.scope || '';
      const domainId = actionEl.dataset.domainId || '';
      const group = scope === 'all' ? null : domainGroups.find(g => getStableGroupId(g.domain) === domainId);
      if (scope !== 'all' && !group) return;

      const tabIds = [];
      if (scope === 'all') {
        // Section-header variant: merge every open tab (all cards) into one
        // Chrome tab group. Pinned tabs and existing Chrome-group cards stay
        // outside the merged group.
        for (const g of domainGroups) {
          if (g.isChromeGroup) continue;
          for (const tab of getOrderedUniqueTabsForGroup(g)) {
            const id = Number(tab?.id);
            if (!Number.isInteger(id) || id <= 0) continue;
            if (tab?.pinned) continue;
            tabIds.push(id);
          }
        }
      } else if (group) {
        // Per-domain merge: pinned tabs stay outside the merged Chrome group,
        // matching the section-header merge-all path (Chrome cannot group them).
        for (const tab of getOrderedUniqueTabsForGroup(group)) {
          const id = Number(tab?.id);
          if (!Number.isInteger(id) || id <= 0) continue;
          if (tab?.pinned) continue;
          tabIds.push(id);
        }
      }
      if (!tabIds.length) return;

      // Suppress auto-refresh to prevent animation spam
      window.__suppressAutoRefreshUntil = Date.now() + 2000;
      // The dashboard's own group write must not echo through the event
      // subscription (same mute contract as every other group write path).
      if (typeof muteChromeGroupEvents === 'function') muteChromeGroupEvents();

      let mergeResult;
      try {
        // The merge-all label is count-based: resolve it from the ACTUAL merged
        // ids so stale ids dropped by groupTabsWithStaleRetry cannot inflate the
        // count in the group title.
        const label = scope === 'all'
          ? (mergedIds) => (runtimeT ? runtimeT('mergeAllGroupTitle', { count: mergedIds.length }) : `Open tabs (${mergedIds.length})`)
          : getGroupDisplayLabel(group);
        // Merged groups rotate through the accent palette (not always grey):
        // both the section-header merge-all and the per-domain merge use the
        // same shared counter so consecutive merges get different colors.
        const color = typeof runtimeAssignGroupColor === 'function'
          ? runtimeAssignGroupColor(scope === 'all' ? 'all' : group.domain, chromeGroupMergeColorIndex++)
          : 'blue';
        mergeResult = await mergeTabsIntoChromeGroup(tabIds, { title: label, color });
      } catch (err) {
        window.__suppressAutoRefreshUntil = 0;
        showToast(runtimeT ? runtimeT('toastGroupCreateFailed') : 'Could not create Chrome tab group');
        return;
      }

      // Tabs moving into a native group drop their dashboard manual-group
      // assignments, matching the batch-merge and drag-into-Chrome-group paths
      // (C2). Use the actual merged ids so stale tabs are not carried forward.
      const mergedTabIds = mergeResult?.mergedTabIds || tabIds;
      let cleanupFailed = false;
      try {
        let nextState = clearTabsFromSessionGroups(sessionGroupsState, mergedTabIds);
        nextState = pruneSessionGroups(nextState, getOpenTabIdsForSessionPruning());
        await saveSessionGroups(nextState);
      } catch (err) {
        cleanupFailed = true;
        console.warn('[tab-harbor] group-card merge: session cleanup failed:', err);
      }

      // The merge consumes the selection (matching the batch-merge path, which
      // calls finishBatchAction({ clearSelection: true })): without this the
      // handle multi-selection would keep highlighting rows that now live in
      // the native group.
      clearPageChipSelection();

      // Rebuild so the card reflects the new native group right away.
      await renderDashboard();
      window.__suppressAutoRefreshUntil = 0;

      if (cleanupFailed) {
        showToast(runtimeT ? runtimeT('toastBatchMergeCleanupFailed') : 'Merged tabs, but could not update saved groups');
      } else if (mergeResult.updated) {
        showToast(runtimeT ? runtimeT('toastGroupCreated') : 'Created Chrome tab group');
      } else {
        showToast(runtimeT
          ? runtimeT('toastBatchMergedGroupRenameFailed', { count: mergedTabIds.length })
          : `Merged ${mergedTabIds.length} tabs, but could not name the group`);
      }
      return;
    } finally {
      cardActionInFlight = false;
    }
  }

  // ---- Close duplicates, keep one copy ----
  if (action === 'dedup-keep-one') {
    if (cardActionInFlight) return;
    cardActionInFlight = true;
    try {
      // Chrome-group cards dedup within their own tab set only; URL-wide
      // matching would close same-URL tabs outside the group (C12).
      const chromeCard = actionEl.closest('.mission-card.chrome-group-card');
      const chromeGroupId = chromeCard?.dataset?.chromeGroupId;
      const chromeGroup = chromeGroupId
        ? domainGroups.find(g => g.isChromeGroup && String(g.chromeGroupId) === String(chromeGroupId))
        : null;
      const urlsEncoded = actionEl.dataset.dupeUrls || '';
      const urls = urlsEncoded.split(',').map(u => decodeURIComponent(u)).filter(Boolean);
      const chromeTabIds = chromeGroup
        ? chromeGroup.tabs.map(t => Number(t.id)).filter(Number.isFinite)
        : [];

      // No-op selections must return BEFORE the refresh-suppression window is
      // raised: an early return can never leak a 2s auto-refresh block.
      if (chromeGroup ? chromeTabIds.length === 0 : urls.length === 0) return;

      // Suppress auto-refresh to prevent animation spam
      window.__suppressAutoRefreshUntil = Date.now() + 2000;

      const closeResult = chromeGroup
        ? await closeDuplicatesInSelection(chromeTabIds, { playSound: false })
        : await closeDuplicatesByUrls(urls, { keepOne: true, playSound: false });
      if (closeResult.closedCount > 0) {
        playCloseSound();
      }

      // Rebuild the open-tabs area right away so the kept copy shows
      // immediately. The suppression above deliberately drops the event-driven
      // refresh, so without this call the stale duplicate chips would stay
      // visible until the next unsuppressed tab event (~2s later).
      await renderDashboard();
      window.__suppressAutoRefreshUntil = 0;

      showToast(closeResult.closedCount > 0
        ? (runtimeT ? runtimeT('toastClosedDuplicatesKeptOne') : 'Closed duplicates, kept one copy each')
        : (runtimeT ? runtimeT('toastNoDuplicatesClosed') : 'No duplicate tabs were closed'));
      return;
    } finally {
      // The close operation or the immediate re-render can reject. Always
      // release refresh suppression before allowing another card action.
      window.__suppressAutoRefreshUntil = 0;
      cardActionInFlight = false;
    }
  }

  // ---- Close ALL open tabs ----
  if (action === 'close-all-open-tabs') {
    if (cardActionInFlight) return;
    cardActionInFlight = true;
    try {
      await runWithSuppressedRefresh(async () => {
        const allUrls = openTabs
          .filter(t => t.url && !t.url.startsWith('chrome') && !t.url.startsWith('about:'))
          .map(t => t.url);
        const closeResult = await closeTabsByUrlsSafely(allUrls, { playSound: false });
        await refreshTabData();
        const remainingCount = getRealTabs().length;
        if (closeResult.closedCount > 0) playCloseSound();

        if (remainingCount === 0) {
          document.querySelectorAll('#openTabsMissions .mission-card').forEach(c => {
            shootConfetti(
              c.getBoundingClientRect().left + c.offsetWidth / 2,
              c.getBoundingClientRect().top  + c.offsetHeight / 2
            );
            animateCardOut(c);
          });
        } else {
          await renderDashboard();
        }

        showToast(remainingCount === 0
          ? (runtimeT ? runtimeT('toastAllTabsClosed') : 'All tabs closed. Fresh start.')
          : (runtimeT
            ? runtimeT('toastTabsClosedWithRemaining', { closedCount: closeResult.closedCount, remainingCount })
            : `Closed ${closeResult.closedCount} tabs; ${remainingCount} remain open`));
      });
    } catch (error) {
      console.warn('[tab-harbor] Could not close all tabs:', error);
      showToast(runtimeT ? runtimeT('toastTabsCloseFailed') : 'Could not close tabs');
    } finally {
      cardActionInFlight = false;
    }
    return;
  }
});

document.addEventListener('click', (e) => {
  const themeTrigger = document.getElementById('themeMenuTrigger');
  const themePanel = document.getElementById('themeMenuPanel');
  if (
    themeMenuOpen &&
    themePanel &&
    !themePanel.contains(e.target) &&
    !themeTrigger?.contains(e.target)
  ) {
    setThemeMenuOpen(false);
  }

});

document.addEventListener('click', (e) => {
  const todoTrigger = e.target.closest('#todoTrigger');
  if (todoTrigger) {
    if (Date.now() < deferredTriggerSuppressClickUntil) return;
    const nextOpen = !deferredPanelOpen;
    setDeferredPanelOpen(nextOpen);
    return;
  }

  if (e.target.closest('#deferredOverlay')) {
    setDeferredPanelOpen(false);
  }

  if (e.target.closest('#leftDrawerOverlay')) {
    if (typeof setLeftDrawerOpen === 'function') setLeftDrawerOpen(false);
  }

  if (e.target.closest('#shortcutsHelpBackdrop')) {
    setShortcutsHelpOpen(false);
  }
});

let shortcutsHelpOpen = false;
let shortcutsHelpFocusReturnEl = null;

function renderShortcutsHelpGrid() {
  const grid = document.getElementById('shortcutsHelpGrid');
  if (!grid) return;
  const rows = [
    ['/', '⌘K', runtimeT ? runtimeT('shortcutKeySearch') : 'Focus search'],
    ['j', 'k', runtimeT ? runtimeT('shortcutKeyNextPrevTab') : 'Next / previous tab'],
    ['[', ']', runtimeT ? runtimeT('shortcutKeyNextPrevGroup') : 'Next / previous group'],
    ['Enter', '', runtimeT ? runtimeT('shortcutKeyOpenTab') : 'Open focused tab'],
    ['Space', '', runtimeT ? runtimeT('shortcutKeySelectTab') : 'Toggle selection'],
    ['c', '', runtimeT ? runtimeT('shortcutKeyCopyUrl') : 'Copy focused link'],
    ['x', '', runtimeT ? runtimeT('shortcutKeyCloseTab') : 'Close focused tab'],
    ['z', '', runtimeT ? runtimeT('shortcutKeySleepTab') : 'Sleep focused tab'],
    ['r', '', runtimeT ? runtimeT('shortcutKeyLeftDrawer') : 'Recently closed drawer'],
    ['d', '', runtimeT ? runtimeT('shortcutKeyRightDrawer') : 'Watchlist & notes drawer'],
    ['f', '', runtimeT ? runtimeT('shortcutKeyFocusMode') : 'Focus mode'],
    ['Esc', '', runtimeT ? runtimeT('shortcutKeyDismiss') : 'Close panel or clear focus'],
    ['?', '', runtimeT ? runtimeT('shortcutKeyHelp') : 'Show this guide'],
  ];
  grid.innerHTML = rows.map(([k1, k2, desc]) => `
    <div class="shortcuts-help-row">
      <span class="shortcuts-help-keys">
        <kbd>${k1}</kbd>${k2 ? `<kbd>${k2}</kbd>` : ''}
      </span>
      <span class="shortcuts-help-desc">${runtimeEscapeHtml ? runtimeEscapeHtml(desc) : desc}</span>
    </div>`).join('');
}

function setShortcutsHelpOpen(nextOpen, { restoreFocus = false } = {}) {
  const backdrop = document.getElementById('shortcutsHelpBackdrop');
  const dialog = document.getElementById('shortcutsHelpDialog');
  if (!backdrop || !dialog) return;
  const shouldOpen = Boolean(nextOpen);
  if (shouldOpen) {
    shortcutsHelpFocusReturnEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    renderShortcutsHelpGrid();
  }
  shortcutsHelpOpen = shouldOpen;
  backdrop.hidden = !shouldOpen;
  dialog.hidden = !shouldOpen;
  if (shouldOpen) {
    dialog.focus({ preventScroll: true });
    return;
  }
  if (restoreFocus) {
    shortcutsHelpFocusReturnEl?.focus?.({ preventScroll: true });
  }
  shortcutsHelpFocusReturnEl = null;
}

let keyboardFocusedChipKey = '';
let keyboardFocusedGroupId = '';

function clearKeyboardElementFocus() {
  keyboardFocusedChipKey = '';
  keyboardFocusedGroupId = '';
  document.querySelectorAll('.page-chip.is-kb-focused, .mission-card.is-kb-focused, .group-nav-button.is-kb-focused')
    .forEach(el => el.classList.remove('is-kb-focused'));
}

function getVisibleKeyboardChips() {
  return [...document.querySelectorAll('#openTabsMissions .page-chip[data-chip-sort-id]:not(.page-chip--collapsed)')];
}

function getVisibleKeyboardCards() {
  return [...document.querySelectorAll('#openTabsMissions .mission-card')];
}

function applyKeyboardElementFocus(targetChip, targetCard = null) {
  document.querySelectorAll('.page-chip.is-kb-focused, .mission-card.is-kb-focused, .group-nav-button.is-kb-focused')
    .forEach(el => el.classList.remove('is-kb-focused'));

  const card = targetChip ? targetChip.closest('.mission-card') : targetCard;
  if (targetChip) {
    keyboardFocusedChipKey = String(targetChip.dataset.chipSortId || '');
    targetChip.classList.add('is-kb-focused');
    targetChip.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'nearest', block: 'nearest' });
  } else {
    keyboardFocusedChipKey = '';
  }

  if (card) {
    const groupId = String(card.dataset.groupId || '');
    keyboardFocusedGroupId = groupId;
    card.classList.add('is-kb-focused');
    if (groupId) {
      const navBtn = document.querySelector(`.group-nav-button[data-nav-kind="open-tabs"][data-group-id="${CSS.escape(groupId)}"]`);
      navBtn?.classList.add('is-kb-focused');
      navBtn?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'nearest', inline: 'nearest', block: 'nearest' });
    }
    if (!targetChip) {
      card.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
    }
  } else {
    keyboardFocusedGroupId = '';
  }
}

function resolveCurrentKeyboardChip() {
  if (!keyboardFocusedChipKey) return null;
  return document.querySelector(`#openTabsMissions .page-chip[data-chip-sort-id="${CSS.escape(keyboardFocusedChipKey)}"]`);
}

function moveKeyboardChipSelection(delta) {
  const chips = getVisibleKeyboardChips();
  if (!chips.length) return;
  const current = resolveCurrentKeyboardChip();
  let nextIdx = delta > 0 ? 0 : chips.length - 1;
  if (current) {
    const idx = chips.indexOf(current);
    if (idx !== -1) {
      nextIdx = (idx + delta + chips.length) % chips.length;
    }
  }
  applyKeyboardElementFocus(chips[nextIdx]);
}

function moveKeyboardGroupSelection(delta) {
  const cards = getVisibleKeyboardCards();
  if (!cards.length) return;
  const currentChip = resolveCurrentKeyboardChip();
  const currentCard = currentChip
    ? currentChip.closest('.mission-card')
    : (keyboardFocusedGroupId
      ? document.querySelector(`#openTabsMissions .mission-card[data-group-id="${CSS.escape(keyboardFocusedGroupId)}"]`)
      : null);
  let nextIdx = delta > 0 ? 0 : cards.length - 1;
  if (currentCard) {
    const idx = cards.indexOf(currentCard);
    if (idx !== -1) {
      nextIdx = (idx + delta + cards.length) % cards.length;
    }
  }
  const targetCard = cards[nextIdx];
  const firstChip = targetCard?.querySelector('.page-chip[data-chip-sort-id]:not(.page-chip--collapsed)') || null;
  applyKeyboardElementFocus(firstChip, targetCard);
}

document.addEventListener('pointerdown', (e) => {
  if (!groupRenameEditorState) return;
  if (e.target.closest('.mission-rename-form') || e.target.closest('[data-action="rename-session-group"]')) return;
  void submitGroupRenameEditor();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && shortcutsHelpOpen) {
    setShortcutsHelpOpen(false, { restoreFocus: true });
    return;
  }

  if (e.key === 'Escape' && themeMenuOpen) {
    setThemeMenuOpen(false, { restoreFocus: true });
    return;
  }

  if (e.key === 'Escape' && leftDrawerOpen) {
    if (typeof setLeftDrawerOpen === 'function') setLeftDrawerOpen(false, { restoreFocus: true });
    return;
  }

  if (e.key === 'Escape' && groupRenameEditorState) {
    closeGroupRenameEditor();
    void renderDashboard();
    return;
  }

  if (e.key === 'Escape' && deferredPanelOpen && todoEditorState?.open) {
    closeTodoEditor();
    void renderDeferredColumn();
    return;
  }

  if (e.key === 'Escape' && deferredPanelOpen) {
    setDeferredPanelOpen(false, { restoreFocus: true });
    return;
  }

  if (e.key === 'Escape' && (keyboardFocusedChipKey || keyboardFocusedGroupId)) {
    clearKeyboardElementFocus();
    return;
  }

  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
    const searchInput = getSearchSuggestionsInput();
    if (searchInput && !searchInput.closest('[hidden]')) {
      e.preventDefault();
      searchInput.focus({ preventScroll: true });
      searchInput.select?.();
    }
    return;
  }

  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const activeEl = document.activeElement;
  const isEditable = Boolean(
    activeEl && (
      activeEl.isContentEditable ||
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName)
    )
  );
  if (e.key === '?' && !isEditable && !themeMenuOpen && !deferredPanelOpen && !leftDrawerOpen && !tabPickerOpen && !shortcutEditorState?.open) {
    e.preventDefault();
    setShortcutsHelpOpen(!shortcutsHelpOpen);
    return;
  }
  if (isEditable || themeMenuOpen || deferredPanelOpen || leftDrawerOpen || tabPickerOpen || shortcutEditorState?.open || shortcutsHelpOpen) {
    return;
  }
  if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    setZenMode(!zenModeEnabled);
    return;
  }
  if (document.body.classList.contains('showing-saved-tabs-page')) return;

  if (e.key === 'j' || e.key === 'ArrowDown') {
    e.preventDefault();
    moveKeyboardChipSelection(1);
    return;
  }
  if (e.key === 'k' || e.key === 'ArrowUp') {
    e.preventDefault();
    moveKeyboardChipSelection(-1);
    return;
  }
  if (e.key === ']') {
    e.preventDefault();
    moveKeyboardGroupSelection(1);
    return;
  }
  if (e.key === '[') {
    e.preventDefault();
    moveKeyboardGroupSelection(-1);
    return;
  }
  if (e.key === 'r' || e.key === 'R') {
    if (typeof setLeftDrawerOpen === 'function') {
      e.preventDefault();
      setLeftDrawerOpen(true);
    }
    return;
  }
  if (e.key === 'd' || e.key === 'D') {
    e.preventDefault();
    setDeferredPanelOpen(true);
    return;
  }

  const chip = resolveCurrentKeyboardChip();
  if (!chip) return;

  if (e.key === 'Enter') {
    e.preventDefault();
    const tabUrl = chip.dataset.tabUrl || '';
    const tabId = chip.dataset.tabId || '';
    if (tabUrl || tabId) void focusTab(tabUrl, tabId);
    return;
  }
  if (e.key === ' ') {
    e.preventDefault();
    const key = String(chip.dataset.chipSortId || '');
    if (key) togglePageChipSelection(key);
    return;
  }
  if (e.key === 'x' || e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    const chips = getVisibleKeyboardChips();
    const curIdx = chips.indexOf(chip);
    const nextChip = chips[curIdx + 1] || chips[curIdx - 1] || null;
    const nextKey = nextChip ? String(nextChip.dataset.chipSortId || '') : '';
    const closeBtn = chip.querySelector('[data-action="close-single-tab"]');
    if (closeBtn) {
      closeBtn.click();
      keyboardFocusedChipKey = nextKey;
      if (nextChip) applyKeyboardElementFocus(nextChip);
    }
    return;
  }
  if (e.key === 'c') {
    const tabUrl = chip.dataset.tabUrl || '';
    if (tabUrl && navigator.clipboard?.writeText) {
      e.preventDefault();
      void navigator.clipboard.writeText(tabUrl).then(() => {
        showToast(runtimeT ? runtimeT('toastUrlCopied') : 'Link copied');
      }).catch(() => {});
    }
    return;
  }
  if (e.key === 'z') {
    const discardBtn = chip.querySelector('[data-action="discard-tab"]');
    if (discardBtn) {
      e.preventDefault();
      discardBtn.click();
    }
  }
});

document.addEventListener('pointerdown', (e) => {
  const trigger = e.target.closest('.deferred-trigger');
  const triggerStack = document.getElementById('drawerTriggerStack');
  if (!trigger || !triggerStack || isMobileDeferredLayout() || e.button !== 0) return;

  const rect = triggerStack.getBoundingClientRect();
  deferredTriggerDragState = {
    startY: e.clientY,
    offsetY: e.clientY - rect.top,
    moved: false,
  };
});

document.addEventListener('pointermove', (e) => {
  if (!deferredTriggerDragState || isMobileDeferredLayout()) return;

  const triggerStack = document.getElementById('drawerTriggerStack');
  if (!triggerStack) return;

  const distance = Math.abs(e.clientY - deferredTriggerDragState.startY);
  if (!deferredTriggerDragState.moved && distance < 6) return;

  deferredTriggerDragState.moved = true;
  const nextTop = runtimeClampTriggerTop(
    e.clientY - deferredTriggerDragState.offsetY,
    window.innerHeight,
    triggerStack.offsetHeight || 96,
    24
  );
  if (nextTop == null) return;

  deferredTriggerPosition = { top: nextTop };
  triggerStack.style.top = `${nextTop}px`;
});

document.addEventListener('pointerup', async () => {
  if (!deferredTriggerDragState) return;

  if (deferredTriggerDragState.moved) {
    await saveDeferredTriggerPosition(deferredTriggerPosition);
    deferredTriggerSuppressClickUntil = Date.now() + 250;
  }

  deferredTriggerDragState = null;
});

document.addEventListener('click', (e) => {
  const backToTopBtn = e.target.closest('#backToTopBtn');
  if (!backToTopBtn) return;

  window.scrollTo({
    top: 0,
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
  });
});

// @lat: [[features#Tab row multi-select and batch drag]]
/**
 * togglePageChipSelection(chipId)
 *
 * Handle-click toggles a row into the highlight-only selection. Selected
 * rows reorder together when one of them is dragged within its group.
 */
function togglePageChipSelection(chipId) {
  const key = String(chipId || '');
  if (!key) return;
  if (selectedPageChipIds.has(key)) selectedPageChipIds.delete(key);
  else selectedPageChipIds.add(key);
  pageChipSelectionAnchorId = key;
  refreshPageChipSelectionClasses();
}

function refreshPageChipSelectionClasses() {
  const seen = new Set();
  document.querySelectorAll('.page-chip[data-chip-sort-id]').forEach(row => {
    const id = String(row.dataset.chipSortId || '');
    seen.add(id);
    const selected = selectedPageChipIds.has(id);
    row.classList.toggle('is-selected', selected);
    const handle = row.querySelector('[data-chip-drag-handle="tab"]');
    if (handle) handle.setAttribute('aria-pressed', selected ? 'true' : 'false');
  });
  // Prune ids whose rows are gone (closed tabs) so stale selections cannot
  // linger, inflate the batch count, or highlight an unrelated tab later.
  for (const id of selectedPageChipIds) {
    if (!seen.has(id)) {
      selectedPageChipIds.delete(id);
      if (pageChipSelectionAnchorId === id) pageChipSelectionAnchorId = '';
    }
  }
  syncPageChipBatchBar();
}

function clearPageChipSelection() {
  selectedPageChipIds.clear();
  pageChipSelectionAnchorId = '';
  refreshPageChipSelectionClasses();
}

/**
 * selectPageChipRange(targetId, anchorId)
 *
 * Shift+click / Shift+Space selects every row between the anchor (last toggled
 * row) and the target within the same card, inclusive. Cross-card targets fall
 * back to a plain toggle.
 */
function selectPageChipRange(targetId, anchorId) {
  const targetKey = String(targetId || '');
  const anchorKey = String(anchorId || '');
  if (!targetKey) return;
  const targetEl = document.querySelector(`.page-chip[data-chip-sort-id="${CSS.escape(targetKey)}"]`);
  const anchorEl = anchorKey ? document.querySelector(`.page-chip[data-chip-sort-id="${CSS.escape(anchorKey)}"]`) : null;
  if (!targetEl) return;
  if (!anchorEl || targetEl.closest('.mission-card') !== anchorEl.closest('.mission-card')) {
    togglePageChipSelection(targetKey);
    return;
  }
  const card = targetEl.closest('.mission-card');
  // Collapsed overflow rows are not part of the visible range.
  const rows = [...card.querySelectorAll('.page-chip[data-chip-sort-id]:not(.page-chip--collapsed)')];
  const start = rows.indexOf(anchorEl);
  const end = rows.indexOf(targetEl);
  if (start === -1 || end === -1) {
    togglePageChipSelection(targetKey);
    return;
  }
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  for (let i = lo; i <= hi; i += 1) {
    selectedPageChipIds.add(String(rows[i].dataset.chipSortId));
  }
  pageChipSelectionAnchorId = targetKey;
  refreshPageChipSelectionClasses();
}

/**
 * buildBatchMergeGroupTitle(tabIds)
 *
 * Names a new Chrome tab group from the SELECTED tabs' content: the most
 * frequent domain wins (single-domain selections use the bare site name, e.g.
 * "GitHub"; mixed selections append the count, e.g. "GitHub ×3"), falling back
 * to the first tab's title when no domain is resolvable, then to the generic
 * "Selected (N)" label. Chrome exposes no content-aware naming API, so the
 * heuristic runs locally.
 */
function buildBatchMergeGroupTitle(tabIds) {
  // Keep common brand names in their canonical casing; friendlyDomain would
  // otherwise turn "github.com" into "Github".
  const BRAND_DOMAIN_LABELS = {
    'github.com': 'GitHub',
    'youtube.com': 'YouTube',
  };
  const tabs = getTabsByIds(tabIds);
  const counts = new Map();
  for (const tab of tabs) {
    const rawUrl = String(tab?.url || '');
    // Internal pages (chrome://, about:) never drive the group name.
    if (/^(chrome|about|edge|brave|opera):/i.test(rawUrl)) continue;
    let hostname = '';
    try { hostname = new URL(rawUrl).hostname || ''; } catch { hostname = ''; }
    if (!hostname) continue;
    hostname = hostname.replace(/^www\./, '');
    if (!hostname) continue;
    counts.set(hostname, (counts.get(hostname) || 0) + 1);
  }
  if (counts.size > 0) {
    let topDomain = '';
    let topCount = 0;
    for (const [domain, count] of counts) {
      if (count > topCount) {
        topDomain = domain;
        topCount = count;
      }
    }
    const label = BRAND_DOMAIN_LABELS[topDomain] || friendlyDomain(topDomain) || topDomain || 'Group';
    return counts.size === 1 ? label : `${label} ×${topCount}`;
  }
  const firstTitle = tabs.find(t => t?.title)?.title;
  if (firstTitle) return firstTitle.trim().slice(0, 40) || 'Group';
  return runtimeT ? runtimeT('batchMergeGroupTitle', { count: tabIds.length }) : `Selected (${tabIds.length})`;
}

/**
 * syncPageChipBatchBar()
 *
 * While a multi-selection exists, the open-tabs section header transforms in
 * place: the title becomes the selection count and the header's icon actions
 * are replaced by the batch action bar (clear / dedup / merge / sleep / save
 * / close). The row keeps the section header's height and quiet style — no
 * separate strip is appended.
 */
function syncPageChipBatchBar() {
  const count = selectedPageChipIds.size;
  const section = document.getElementById('openTabsSection');
  const header = section ? section.querySelector('.section-header') : null;
  const titleEl = document.getElementById('openTabsSectionTitle');
  const countEl = document.getElementById('openTabsSectionCount');
  if (!section || !header || !titleEl || !countEl) return;
  // The title carries the selection count while selected; announce the swap.
  titleEl.setAttribute('aria-live', 'polite');
  let bar = document.getElementById('pageChipBatchBar');
  if (count === 0) {
    section.classList.remove('has-chip-selection');
    if (bar) bar.remove();
    syncOpenTabsScopeUi();
    countEl.style.display = '';
    return;
  }
  section.classList.add('has-chip-selection');
  titleEl.textContent = runtimeT ? runtimeT('batchSelectedCount', { count }) : `${count} selected`;
  countEl.style.display = 'none';
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'pageChipBatchBar';
    bar.className = 'page-chip-batch-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', runtimeT ? runtimeT('batchBarLabel') : 'Selected tabs');
    bar.innerHTML = `
      <button type="button" class="page-chip-batch-action" data-action="clear-chip-selection" aria-label="${runtimeT ? runtimeT('batchClearSelection') : 'Clear selection'}" data-tooltip="${runtimeT ? runtimeT('batchClearSelection') : 'Clear selection'}">${ICONS.deselect}</button>
      <button type="button" class="page-chip-batch-action" data-action="batch-dedup-selection" aria-label="${runtimeT ? runtimeT('batchCloseDuplicates') : 'Close selected duplicates'}" data-tooltip="${runtimeT ? runtimeT('batchCloseDuplicates') : 'Close selected duplicates'}">${ICONS.closeDuplicates}</button>
      <button type="button" class="page-chip-batch-action" data-action="batch-merge-chrome-group" aria-label="${runtimeT ? runtimeT('batchMergeChromeGroup') : 'Merge into Chrome group'}" data-tooltip="${runtimeT ? runtimeT('batchMergeChromeGroup') : 'Merge into Chrome group'}">${ICONS.mergeGroup}</button>
      ${sleepControlEnabled ? `<button type="button" class="page-chip-batch-action" data-action="batch-discard-tabs" aria-label="${runtimeT ? runtimeT('batchSleepTabs') : 'Sleep selected'}" data-tooltip="${runtimeT ? runtimeT('batchSleepTabs') : 'Sleep selected'}">${ICONS.moon}</button>` : ''}
      <button type="button" class="page-chip-batch-action" data-action="batch-copy-links" aria-label="${runtimeT ? runtimeT('copyGroupLinks') : 'Copy group links'}" data-tooltip="${runtimeT ? runtimeT('copyGroupLinksHint') : 'Click for Markdown · Shift-click for plain URLs'}">${ICONS.copyLink}</button>
      <button type="button" class="page-chip-batch-action" data-action="batch-append-notes" aria-label="${runtimeT ? runtimeT('batchAppendNotes') : 'Add to notes'}" data-tooltip="${runtimeT ? runtimeT('batchAppendNotes') : 'Add to notes'}">${ICONS.note}</button>
      <button type="button" class="page-chip-batch-action" data-action="batch-save-session" aria-label="${runtimeT ? runtimeT('batchSaveSession') : 'Save session'}" data-tooltip="${runtimeT ? runtimeT('batchSaveSession') : 'Save session'}">${ICONS.archive}</button>
      <button type="button" class="page-chip-batch-action" data-action="batch-close-tabs" aria-label="${runtimeT ? runtimeT('batchCloseTabs') : 'Close selected'}" data-tooltip="${runtimeT ? runtimeT('batchCloseTabs') : 'Close selected'}">${ICONS.close}</button>
    `;
    header.insertBefore(bar, countEl);
  }
}

// Escape clears the highlight-only selection; a drag in flight is cancelled
// first so it cannot commit a stale batch. Space on a focused reorder handle
// is left to the native <button> activation (keyup → click), which already
// suppresses page scrolling for buttons — preventing the keydown would cancel
// that activation and break the keyboard toggle.
let pageChipLastKeydownAt = 0;
document.addEventListener('keydown', (e) => {
  pageChipLastKeydownAt = Date.now();
  if (e.key !== 'Escape') return;
  // A commit is in flight: leave both the drag state and the selection alone.
  // Clearing pageChipDragState mid-commit makes the commit read null after an
  // await and leaves a half-applied move (C9).
  if (pageChipCommitInFlight) return;
  if (draggedPageChipId && pageChipDragState) {
    clearPageChipDragState({ removeNode: false });
  }
  if (selectedPageChipIds.size > 0) {
    clearPageChipSelection();
  }
});

document.addEventListener('click', async (e) => {
  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;

  const action = actionEl.dataset.action;

  if (action === 'toggle-todo-search') {
    todoSearchOpen = !todoSearchOpen;
    if (!todoSearchOpen) todoSearchQuery = '';
    await renderDeferredColumn();
    return;
  }

  if (action === 'create-todo') {
    drawerView = 'todos';
    todoDetailId = '';
    openTodoEditor({ mode: 'create' });
    await renderDeferredColumn();
    focusTodoEditorTitle();
    return;
  }

  if (action === 'edit-todo') {
    const id = actionEl.dataset.todoId;
    if (!id) return;
    const todos = await getTodos();
    const todo = todos.find(item => item.id === id && !item.dismissed);
    if (!todo) return;
    drawerView = 'todos';
    openTodoEditor({
      mode: 'edit',
      todo,
    });
    await renderDeferredColumn();
    focusTodoEditorTitle();
    return;
  }

  if (action === 'update-todo-editor-field') {
    setTodoEditorField(actionEl.dataset.field || '', actionEl.value || '');
    return;
  }

  if (action === 'submit-todo-editor') {
    e.preventDefault();
    await submitTodoEditor();
    return;
  }

  if (action === 'cancel-todo-editor') {
    closeTodoEditor();
    await renderDeferredColumn();
    return;
  }

  if (action === 'open-todo-detail') {
    todoDetailId = actionEl.dataset.todoId || '';
    await renderDeferredColumn();
    return;
  }

  if (action === 'close-todo-detail') {
    todoDetailId = '';
    await renderDeferredColumn();
    return;
  }

  if (action === 'complete-todo') {
    const id = actionEl.dataset.todoId;
    if (!id) return;
    await completeTodoItem(id);
    if (todoDetailId === id) todoDetailId = '';
    await renderDeferredColumn();
    return;
  }

  if (action === 'delete-todo') {
    const id = actionEl.dataset.todoId;
    if (!id) return;
    await deleteTodoItem(id);
    if (todoDetailId === id) todoDetailId = '';
    if (todoEditorState?.todoId === id) closeTodoEditor();
    showToast(runtimeT ? runtimeT('toastTodoDeleted') : 'Todo deleted');
    await renderDeferredColumn();
    return;
  }

  if (action === 'delete-todo-archive') {
    const id = actionEl.dataset.todoId;
    if (!id) return;
    await deleteTodoItem(id);
    await renderDeferredColumn();
    return;
  }

  if (action === 'clear-todo-archive') {
    await clearTodoArchiveItems();
    await renderDeferredColumn();
    return;
  }

  if (action === 'close-drawer') {
    setDeferredPanelOpen(false);
    return;
  }
});

document.addEventListener('pointerdown', (e) => {
  const chipHandle = e.target.closest('[data-chip-drag-handle="tab"]');
  const chipItem = e.target.closest('[data-chip-sort-id]');
  const chipAction = e.target.closest('.chip-actions');
  // The whole row is the drag surface — the handle is just the visible grip.
  // A press that never moves is a click: the handle toggles the row in the
  // selection, and the row body activates the tab (unless a multi-selection
  // is active, in which case it toggles the row too). A press that moves
  // drags the row (or the whole selection) no matter where it started; the
  // click that follows a completed drag is suppressed in the pointerup path.
  if (chipItem && !chipAction && e.button === 0) {
    // Re-entrancy guard: a second pointer must not clobber an in-flight drag
    // (first drag would be silently lost and its capture never released).
    if (pageChipDragState || draggedPageChipId) return;
    const item = chipItem;
    const listEl = item?.parentElement;
    const groupKey = item?.dataset.chipGroupId || '';
    if (!item || !listEl || !groupKey) return;

    e.preventDefault();
    e.stopPropagation();
    draggedPageChipId = item.dataset.chipSortId || '';
    draggedPageChipEl = item;
    const dragHandleEl = chipHandle || item;
    document.body.classList.add('page-chip-drag-armed');

    const rect = item.getBoundingClientRect();
    pageChipDragState = {
      sourceGroupKey: groupKey,
      sourceListEl: listEl,
      dropGroupKey: groupKey,
      dropListEl: listEl,
      dropCardEl: item.closest('.mission-card'),
      createNewGroup: false,
      newGroupPlacement: '',
      handleEl: dragHandleEl,
      // Handle presses toggle on click; body presses only toggle while a
      // multi-selection is already active (otherwise the click jumps).
      originatedFromHandle: Boolean(chipHandle),
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      moved: false,
      movingChipIds: getMovingPageChipIds(),
    };
    logPageChipDragDebug('pointerdown', {
      groupKey,
      chip: draggedPageChipId,
      x: Math.round(e.clientX),
      y: Math.round(e.clientY),
      pointerId: e.pointerId,
      moving: pageChipDragState.movingChipIds.length,
    });
    if (typeof dragHandleEl.setPointerCapture === 'function' && e.pointerId != null) {
      try {
        dragHandleEl.setPointerCapture(e.pointerId);
        logPageChipDragDebug('capture', { pointerId: e.pointerId });
      } catch {}
    }
    return;
  }

  const drawerHandle = e.target.closest('.drawer-reorder-handle');
  if (!drawerHandle || e.button !== 0) return;

  const item = drawerHandle.closest('[data-drawer-sort-id]');
  const listEl = item?.parentElement;
  const kind = item?.dataset.drawerSortKind || '';
  if (!item || !listEl || !kind) return;

  e.preventDefault();
  draggedDrawerItemId = item.dataset.drawerSortId || '';
  draggedDrawerItemEl = item;

  const rect = item.getBoundingClientRect();
  drawerItemDragState = {
    kind,
    listEl,
    x: e.clientX,
    y: e.clientY,
    offsetX: e.clientX - rect.left,
    offsetY: e.clientY - rect.top,
    moved: false,
  };
});

document.addEventListener('pointermove', (e) => {
  if (draggedPageChipId && pageChipDragState) {
    const distance = Math.hypot(e.clientX - pageChipDragState.x, e.clientY - pageChipDragState.y);
    if (!pageChipDragState.moved && distance >= 4) {
      startPageChipDragVisuals();
    }

    if (pageChipDragState.moved) {
      pageChipDragState.lastClientX = e.clientX;
      pageChipDragState.lastClientY = e.clientY;
      updateDraggedPageChipPosition(e.clientX, e.clientY);
      previewPageChipOrder(e.clientX, e.clientY);
      updatePageChipAutoScroll(e.clientX, e.clientY);
    }
    return;
  }

  if (!draggedDrawerItemId || !drawerItemDragState) return;

  const distance = Math.hypot(e.clientX - drawerItemDragState.x, e.clientY - drawerItemDragState.y);
  if (!drawerItemDragState.moved && distance < 4) return;

  if (!drawerItemDragState.moved) {
    drawerItemDragState.moved = true;
    document.body.classList.add('drawer-list-dragging');
    draggedDrawerItemEl?.classList.add('is-dragging');
    draggedDrawerItemEl?.style.setProperty('--drag-width', `${draggedDrawerItemEl.getBoundingClientRect().width}px`);
    ensureDrawerItemPlaceholder();
  }

  updateDraggedDrawerItemPosition(e.clientX, e.clientY);
  previewDrawerItemOrder(e.clientY);
});

document.addEventListener('pointerup', async (e) => {
  if (draggedPageChipId && pageChipDragState) {
    if (pageChipDragState.pointerId != null && e.pointerId != null && pageChipDragState.pointerId !== e.pointerId) return;
    logPageChipDragDebug('pointerup', {
      x: Math.round(e.clientX),
      y: Math.round(e.clientY),
      pointerId: e.pointerId,
      moved: pageChipDragState.moved,
    });
    // A press that never moved is a click, not a drag. The handle always
    // toggles the row in the highlight-only selection (Shift extends the
    // range from the anchor); the row body only toggles while a selection is
    // already active — a plain body click stays a click so the synthesized
    // click event can activate the tab.
    const finalDistance = Math.hypot(e.clientX - pageChipDragState.x, e.clientY - pageChipDragState.y);
    if (!pageChipDragState.moved && finalDistance < 4) {
      const toggleAsClick = pageChipDragState.originatedFromHandle
        || selectedPageChipIds.size > 0
        || e.shiftKey;
      if (toggleAsClick) {
        // Guard the synthesized click that follows on touch/pen devices so the
        // row is not toggled twice.
        pageChipPointerToggleGuard = { key: String(draggedPageChipId || ''), until: Date.now() + 400 };
        if (e.shiftKey && pageChipSelectionAnchorId) {
          selectPageChipRange(draggedPageChipId, pageChipSelectionAnchorId);
        } else {
          togglePageChipSelection(draggedPageChipId);
        }
      } else {
        // No toggle happened, so there is no synthesized click to guard — a
        // stale guard must not swallow the click that activates the tab.
        pageChipPointerToggleGuard = { key: '', until: 0 };
      }
      clearPageChipDragState({ removeNode: false });
      return;
    }
    if (!pageChipDragState.moved) {
      const distance = Math.hypot(e.clientX - pageChipDragState.x, e.clientY - pageChipDragState.y);
      if (distance >= 4) {
        startPageChipDragVisuals();
      }
    }
    // A completed drag must not let the click that follows it activate the
    // tab (the click lands on the row under the pointer). Suppress it here,
    // synchronously, because the click is dispatched before the async commit
    // inside finishPageChipDrag finishes.
    suppressPageChipClickUntil = Date.now() + 250;
    updateDraggedPageChipPosition(e.clientX, e.clientY);
    const stickyTarget = pageChipDragState.lastResolvedDropTarget;
    const stickyIsNonSource = stickyTarget && (
      stickyTarget.kind === 'new-group'
      || (stickyTarget.kind === 'group' && stickyTarget.groupKey && stickyTarget.groupKey !== pageChipDragState.sourceGroupKey)
    );
    if (!stickyIsNonSource) {
      // Resolve the drop target and park the placeholder at the actual release
      // point even when no pointermove preceded (fast flick), so the batch
      // lands where the pointer was released instead of at the list end.
      previewPageChipOrder(e.clientX, e.clientY);
    } else {
      logPageChipDragDebug('pointerup-keep-target', {
        kind: stickyTarget.kind,
        groupKey: stickyTarget.groupKey || '',
        placement: stickyTarget.placement || '',
      });
    }
    await finishPageChipDrag();
    return;
  }

  if (!draggedDrawerItemId || !drawerItemDragState) return;

  const moved = drawerItemDragState.moved;
  if (moved) {
    const orderIds = [...drawerItemDragState.listEl.children]
      .map(node => {
        if (node === drawerItemPlaceholderEl) return draggedDrawerItemId;
        return node.dataset?.drawerSortId || '';
      })
      .filter(Boolean);

    await saveDrawerItemOrder(drawerItemDragState.kind, orderIds);
  }

  const draggedKind = drawerItemDragState.kind;
  clearDrawerItemDragState();

  if (moved) {
    if (draggedKind === 'todo') {
      await renderTodoPanel();
    }
  }
});

document.addEventListener('pointercancel', async (e) => {
  if (!draggedPageChipId || !pageChipDragState) return;
  if (pageChipDragState.pointerId != null && e.pointerId != null && pageChipDragState.pointerId !== e.pointerId) return;
  logPageChipDragDebug('pointercancel', { pointerId: e.pointerId });
  await finishPageChipDrag();
});

document.addEventListener('pointerdown', (e) => {
  const button = e.target.closest('.group-nav-button[data-nav-kind="open-tabs"]');
  if (!button) return;

  const groupId = button.dataset.groupId || '';
  // Chrome-group cards follow the native browser strip and are intentionally
  // not persisted in the dashboard group order; do not start a drag that can
  // never be saved (C18).
  if (String(groupId).startsWith('__chrome_group__:')) return;

  draggedGroupId = groupId;
  draggedGroupButtonEl = button;
  const rect = button.getBoundingClientRect();
  dragStartPoint = {
    x: e.clientX,
    y: e.clientY,
    offsetX: e.clientX - rect.left,
    offsetY: e.clientY - rect.top,
    moved: false,
    lastTargetId: draggedGroupId,
  };
});

document.addEventListener('pointermove', (e) => {
  if (!draggedGroupId || !dragStartPoint) return;

  const distance = Math.hypot(e.clientX - dragStartPoint.x, e.clientY - dragStartPoint.y);
  if (!dragStartPoint.moved && distance < 2) return;

  if (!dragStartPoint.moved) {
    dragStartPoint.moved = true;
    document.body.classList.add('group-dragging');
    draggedGroupButtonEl?.classList.add('is-dragging');
    ensureDragPlaceholder();
  }

  updateDraggedButtonPosition(e.clientX, e.clientY);
  previewDraggedOrder(e.clientX);
});

document.addEventListener('pointerup', async () => {
  if (!draggedGroupId) return;

  const moved = dragStartPoint?.moved;
  const nextGroupOrder = groupOrderState.sessionOrder?.slice() || domainGroups.map(group => String(group.domain));
  if (dragStartPoint?.moved) {
    await saveGroupOrder(groupOrderState);
    suppressJumpUntil = Date.now() + 250;
  }

  clearGroupDragState();

  if (moved) {
    applyLiveGroupOrder(nextGroupOrder, { reorderCards: true, reorderNav: true });
    await syncChromeTabGroupsWithoutImportEcho();
  }
});

document.addEventListener('click', (e) => {
  const toggle = e.target.closest('#todoArchiveToggle');
  if (!toggle) return;

  const nextOpen = !toggle.classList.contains('open');
  toggle.classList.toggle('open', nextOpen);
  toggle.setAttribute('aria-expanded', String(nextOpen));
  const body = document.getElementById('todoArchiveBody');
  if (body) {
    body.hidden = !nextOpen;
    body.style.display = nextOpen ? 'block' : 'none';
  }
});

let sliderStoragePersistTimer = 0;

function scheduleSliderThemeStorageWrite() {
  clearTimeout(sliderStoragePersistTimer);
  sliderStoragePersistTimer = setTimeout(() => {
    void chrome.storage.local.set({ [THEME_PREFERENCES_KEY]: themePreferences }).catch(() => {});
  }, 120);
}

// ---- Archive search — filter archived items as user types ----
document.addEventListener('input', async (e) => {
  const customSearchUrlInput = e.target.closest('[data-action="change-custom-search-url"]');
  if (customSearchUrlInput) {
    themePreferences = normalizeThemePreferences({
      ...themePreferences,
      customSearchUrl: customSearchUrlInput.value,
    });
    await chrome.storage.local.set({ [THEME_PREFERENCES_KEY]: themePreferences });
    syncSearchPlaceholder();
    return;
  }

  if (e.target.id === 'themeWallpaperSeedRange') {
    // Regenerate against the cache current when this queued save executes.
    await saveThemePreferences({ wallpaperSeedHue: Number(e.target.value) });
    return;
  }

  if (e.target.id === 'themeWallpaperOverlayRange') {
    await saveThemePreferences({ wallpaperOverlay: Number(e.target.value) });
    return;
  }

  if (e.target.id === 'themeMaterialIntensityRange') {
    await saveThemePreferences({ materialIntensity: Number(e.target.value) });
    return;
  }

  if (e.target.id === 'themeTransparencyRange') {
    themePreferences = normalizeThemePreferences({
      ...themePreferences,
      surfaceOpacity: Number(e.target.value),
    });
    applyThemePreferences();
    const valueEl = document.getElementById('themeTransparencyValue');
    if (valueEl) valueEl.textContent = `${themePreferences.surfaceOpacity}%`;
    scheduleSliderThemeStorageWrite();
    return;
  }

  if (e.target.id === 'themeUiScaleRange') {
    themePreferences = normalizeThemePreferences({
      ...themePreferences,
      uiScale: Number(e.target.value),
    });
    applyThemePreferences();
    const valueEl = document.getElementById('themeUiScaleValue');
    if (valueEl) valueEl.textContent = `${themePreferences.uiScale}%`;
    scheduleSliderThemeStorageWrite();
    return;
  }

  if (e.target.id === 'themeShortcutScaleRange') {
    themePreferences = normalizeThemePreferences({
      ...themePreferences,
      shortcutScale: Number(e.target.value),
    });
    applyThemePreferences();
    const valueEl = document.getElementById('themeShortcutScaleValue');
    if (valueEl) valueEl.textContent = `${themePreferences.shortcutScale}%`;
    scheduleSliderThemeStorageWrite();
    return;
  }

  const sessionPickerNameInput = e.target.closest('[data-action="change-session-picker-new-name"]');
  if (sessionPickerNameInput) {
    tabSessionPickerState = {
      ...tabSessionPickerState,
      newSessionName: sessionPickerNameInput.value || '',
    };
    return;
  }

  return;
});

document.addEventListener('input', (e) => {
  const renameInput = e.target.closest('.mission-rename-input');
  if (!renameInput || !groupRenameEditorState) return;
  groupRenameEditorState = {
    ...groupRenameEditorState,
    value: renameInput.value,
    shouldFocus: false,
  };
});

document.addEventListener('focusout', (e) => {
  const renameInput = e.target.closest('.mission-rename-input');
  if (!renameInput || !groupRenameEditorState) return;
  const nextFocused = e.relatedTarget;
  if (nextFocused && nextFocused.closest?.('.mission-rename-form')) return;
  void submitGroupRenameEditor();
});

document.addEventListener('input', async (e) => {
  const todoEditorInput = e.target.closest('[data-action="update-todo-editor-field"]');
  if (todoEditorInput) {
    setTodoEditorField(todoEditorInput.dataset.field || '', todoEditorInput.value || '');
    return;
  }

  if (e.target.id === 'deskScratchpadInput') {
    if (typeof scheduleSaveDeskScratchpad === 'function') {
      scheduleSaveDeskScratchpad(e.target.value || '');
    }
    return;
  }

  if (e.target.id === 'recentlyClosedSearchInput') {
    recentlyClosedSearchQuery = e.target.value || '';
    if (typeof renderRecentlyClosedPanel === 'function') {
      await renderRecentlyClosedPanel();
    }
    return;
  }

  if (e.target.id !== 'todoSearchInput') return;
  todoSearchQuery = e.target.value.trim();
  await renderDeferredColumn();
});

document.addEventListener('change', async (e) => {
  const sessionPickerTarget = e.target.closest('[data-action="change-session-picker-target"]');
  if (sessionPickerTarget) {
    tabSessionPickerState = {
      ...tabSessionPickerState,
      targetSessionId: sessionPickerTarget.value || '',
    };
    return;
  }

  if (e.target.id === 'configImportInput') {
    await handleConfigImportInput(e.target);
    e.target.value = '';
    return;
  }

  if (e.target.id === 'themeVideoInput') {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || e.target.disabled) return;
    const input = e.target;
    input.disabled = true;
    let updates;
    let committed = false;
    const previousResourceId = themePreferences.videoMeta?.resourceId;
    try {
      if (!globalThis.TabHarborWallpaperRuntime) throw new Error('toastVideoWallpaperUnavailable');
      updates = await globalThis.TabHarborWallpaperRuntime.importVideoWallpaper(file);
      await saveThemePreferences(updates);
      committed = true;
      // Playback uses the explicit ID. Pointer maintenance is best-effort
      // after commit and must never roll back the now-active resource.
      await globalThis.TabHarborVideoWallpaperStore?.promoteVideoBlob(updates.videoMeta.resourceId).catch(() => {});
      if (previousResourceId && previousResourceId !== updates.videoMeta.resourceId) {
        await globalThis.TabHarborVideoWallpaperStore?.clearVideoBlob(previousResourceId).catch(() => {});
      }
      setThemeMenuOpen(false, { restoreFocus: true });
      showToast(runtimeT ? runtimeT('toastVideoWallpaperImported') : 'Video wallpaper updated');
    } catch (err) {
      if (!committed && updates?.videoMeta?.resourceId) {
        await globalThis.TabHarborVideoWallpaperStore?.clearVideoBlob(updates.videoMeta.resourceId).catch(() => {});
      }
      const key = /^toastVideoWallpaper/.test(err?.message || '') ? err.message : 'toastVideoWallpaperSaveFailed';
      showToast(runtimeT ? runtimeT(key, { sec: globalThis.TabHarborVideoWallpaper?.MAX_VIDEO_SECONDS || 120 }) : 'Could not save video wallpaper');
    } finally {
      input.disabled = false;
    }
    return;
  }

  if (e.target.id !== 'themeBackgroundInput') return;

  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;

  try {
    if (!compressImageFileForStorage) {
      throw new Error('Background compression is unavailable');
    }
    const customBackground = await compressImageFileForStorage(file);
    const wallpaperTheme = await globalThis.TabHarborWallpaperRuntime?.extractThemeFromImageDataUrl(customBackground, 'image');
    await saveThemePreferences({ customBackground, backgroundType: 'image',
      wallpaperTheme: wallpaperTheme || null, wallpaperSeedHue: wallpaperTheme?.seedHue ?? null });
    setThemeMenuOpen(false, { restoreFocus: true });
    showToast(runtimeT ? runtimeT('toastBackgroundUpdated') : 'Background updated');
  } catch (err) {
    showToast(err?.message || 'Could not load background');
  }
});

document.addEventListener('submit', async (e) => {
  if (e.target.matches('.mission-rename-form')) {
    e.preventDefault();
    await submitGroupRenameEditor();
    return;
  }

  if (e.target.id === 'readingListAddForm') {
    e.preventDefault();
    const input = document.getElementById('readingListUrlInput');
    const url = input?.value?.trim() || '';
    if (!url || typeof addReadingListEntry !== 'function') return;
    try {
      await addReadingListEntry(url);
      if (input) input.value = '';
      readingListAddOpen = false;
      await renderReadingListPanel();
      showToast(runtimeT ? runtimeT('toastReadingListAdded') : 'Added to reading list');
    } catch { /* ignore invalid url */ }
    return;
  }

  if (e.target.matches('.todo-editor-form')) {
    e.preventDefault();
    await submitTodoEditor();
    return;
  }

  if (e.target.id !== 'headerSearchForm') return;

  e.preventDefault();
  // An IME-confirmation Enter (composition active) must not submit a search.
  // The keydown handler blocks the default submit, but guard here too in case
  // a browser still dispatches submit during composition.
  if (searchSuggestionsIsComposing || e.isComposing) {
    searchSubmitInFlight = false;
    return;
  }
  // Enter was already handled by the input's keydown listener (which starts
  // the navigation one event-loop turn earlier). A submit still fires as the
  // form's default action; skip the duplicate run.
  if (searchSubmitInFlight) {
    searchSubmitInFlight = false;
    return;
  }
  const input = document.getElementById('headerSearchInput');
  const query = input?.value || '';
  closeSearchSuggestions();
  cancelSearchFocusRetryIfInteracting();
  await runDefaultSearch(query);
});


/* ----------------------------------------------------------------
   INITIALIZE
   ---------------------------------------------------------------- */

/**
 * injectDynamicAnimationStyles()
 *
 * Dynamically generates CSS animation rules for staggered entry animations.
 * This avoids hardcoding dozens of nth-child selectors in the CSS file.
 * 
 * Strategy: Stagger first 10 elements, then cap delay to avoid excessive wait times.
 */
function injectDynamicAnimationStyles() {
  // Check if styles already injected to avoid duplicates
  if (document.getElementById('dynamic-animation-styles')) return;

  const styleEl = document.createElement('style');
  styleEl.id = 'dynamic-animation-styles';

  const rules = [];
  const MAX_STAGGER_COUNT = 10; // Only stagger first 10 elements
  const STAGGER_INCREMENT = 0.05; // 50ms between each element

  // Active section mission cards - start at 0.25s, stagger first 10, then cap
  for (let i = 1; i <= MAX_STAGGER_COUNT; i++) {
    const delay = 0.25 + (i - 1) * STAGGER_INCREMENT;
    rules.push(
      `body.${ENTRY_ANIMATIONS_CLASS} .active-section .missions .mission-card:nth-child(${i}) { animation: fadeUp 0.4s ease ${delay.toFixed(2)}s both; }`
    );
  }
  rules.push(
    `body.${ENTRY_ANIMATIONS_CLASS} .active-section .missions .mission-card:nth-child(n + ${MAX_STAGGER_COUNT + 1}) { animation: fadeUp 0.4s ease ${(0.25 + (MAX_STAGGER_COUNT - 1) * STAGGER_INCREMENT).toFixed(2)}s both; }`
  );

  // Deferred list items - stagger first 10, then cap at 0.5s
  for (let i = 1; i <= MAX_STAGGER_COUNT; i++) {
    const delay = i * STAGGER_INCREMENT;
    rules.push(
      `.deferred-list .deferred-item:nth-child(${i}) { animation-delay: ${delay.toFixed(2)}s; }`
    );
  }
  rules.push(
    `.deferred-list .deferred-item:nth-child(n + ${MAX_STAGGER_COUNT + 1}) { animation-delay: ${(MAX_STAGGER_COUNT * STAGGER_INCREMENT).toFixed(2)}s; }`
  );

  styleEl.textContent = rules.join('\n');
  document.head.appendChild(styleEl);
}

/**
 * setupImageErrorHandlers()
 *
 * Delegated capture-phase error fallback lives globally in ui-helpers.js.
 */
function setupImageErrorHandlers() {
  // Handled globally by document-level capture listener in ui-helpers.js.
}

async function initializeDashboardRuntime() {
  injectDynamicAnimationStyles();
  primeEntryAnimations();
  const [currentTab] = await Promise.all([
    resolveCurrentDashboardTab(),
    loadThemePreferences(),
    loadOpenTabsScope(),
    loadImportedChromeGroupMeta(),
    (async () => {
      if (typeof loadChromeTabGroupsSetting === 'function') {
        chromeTabGroupsEnabled = await loadChromeTabGroupsSetting();
      }
    })(),
  ]);
  currentDashboardTabId = currentTab?.id ?? null;
  currentDashboardWindowId = currentTab?.windowId ?? null;
  dashboardStartupTabChangeIgnoreUntil = Date.now() + 2000;
  window.__suppressAutoRefreshUntil = Math.max(
    window.__suppressAutoRefreshUntil || 0,
    Date.now() + 2000
  );
  syncSearchPlaceholder();
  subscribeBookmarkChanges();
  if (typeof themePreferences === 'undefined' || themePreferences.recentVisitsEnabled !== false) {
    renderRecentVisitsSkeleton();
  }
  globalThis.TabHarborWallpaperRuntime?.init();
  sleepControlEnabled = (typeof themePreferences !== 'undefined' && themePreferences.sleepControlEnabled === true);

  const navHost = getWorkspaceTopNavHost();
  if (navHost && !navHost.dataset.wheelHijackAttached) {
    navHost.dataset.wheelHijackAttached = '1';
    // The nav scrollbars are hidden; let the vertical wheel scroll the
    // group lists horizontally (delegated so it survives re-renders) — but
    // only when the list can actually scroll, so a wheel over a short nav
    // passes through instead of trapping the page.
    navHost.addEventListener('wheel', (e) => {
      const list = e.target.closest('.group-nav-list');
      if (!list) return;
      if (list.scrollWidth <= list.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        list.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }

  ensureSessionGroupTabReplacementSubscription();
  const rightRailStartupPromise = Promise.all([
    (async () => { await renderRecentVisits(); })(),
    (async () => { await renderBookmarksPanel(); })(),
  ]);

  if (chromeTabGroupsEnabled) {
    await fetchOpenTabs();
    await loadSessionGroups(getOpenTabIdsForSessionPruning());
    if (shouldImportChromeGroupsIntoSessionState()) {
      const importedCount = await importChromeNativeGroupsIntoSessionGroups();
      if (typeof setImportMode === 'function') setImportMode(importedCount > 0);
    }
  }
  ensureChromeTabGroupsSubscription();
  disableChromeTabGroupsImportModeForLocalEdits();
  await Promise.all([
    renderDashboard(),
    rightRailStartupPromise,
  ]);
  await collapseChromeGroupsForCurrentTabHarborTab();
  updateBackToTopVisibility();

  // Search-field auto-focus + inline suggestions.
  const autoFocusEnabled = !(typeof themePreferences !== 'undefined' && themePreferences.autoFocusSearchEnabled === false);
  // Mirror the toggle into localStorage so focus-redirect.js (head-first,
  // runs before chrome.storage is readable) sees the persisted value on every
  // load — not only when the user toggles it here. '0' = off.
  try {
    localStorage.setItem('tabHarborAutoFocusSearch', autoFocusEnabled ? '1' : '0');
  } catch { /* ignore */ }
  setupSearchSuggestions();
  if (autoFocusEnabled) {
    focusSearchFieldOnForeground();
    // Chrome focuses the omnibox shortly after a newtab page finishes loading,
    // which can override the focus above. Re-claim the search field once the
    // window has fully loaded.
    if (document.readyState === 'complete') {
      scheduleSearchFocusVerification();
    } else {
      window.addEventListener('load', scheduleSearchFocusVerification, { once: true });
    }
  }

  // Listen for tab change notifications from background script
  setupTabChangeListener();
}

/**
 * isExtensionContextInvalidated(err)
 *
 * True when the extension was reloaded/updated/disabled while this page was
 * still open: every chrome.* call then throws "Extension context invalidated".
 * The page cannot do anything useful until it rebinds to a live context.
 */
function isExtensionContextInvalidated(err) {
  return Boolean(err && /Extension context invalidated/i.test(String(err?.message || err)));
}

// Reload only once per invalidation — if the extension is disabled, the next
// new-tab load falls back to the default page, so a single attempt cannot loop.
let extensionContextInvalidatedHandled = false;
function recoverFromInvalidatedExtensionContext() {
  if (extensionContextInvalidatedHandled) return;
  extensionContextInvalidatedHandled = true;
  console.warn('[tab-harbor] Extension context invalidated — reloading dashboard to rebind.');
  try { location.reload(); } catch { /* page may already be tearing down */ }
}

/**
 * setupTabChangeListener()
 * 
 * Listens for messages from background.js when tabs change,
 * and refreshes the dashboard to show updated tab list.
 */
function setupTabChangeListener() {
  const DEBUG = false;
  if (DEBUG) console.log('[tab-harbor] Setting up tab change listener');

  if (chrome?.storage?.onChanged?.addListener) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName && areaName !== 'local') return;
      if (Object.prototype.hasOwnProperty.call(changes, 'recentlyClosedTabs')) {
        if (typeof renderRecentlyClosedPanel === 'function') {
          void renderRecentlyClosedPanel();
        }
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'deskScratchpad')) {
        const scratchEl = document.getElementById('deskScratchpadInput');
        if (scratchEl && document.activeElement !== scratchEl) {
          scratchEl.value = typeof changes.deskScratchpad.newValue === 'string'
            ? changes.deskScratchpad.newValue
            : '';
        }
      }
    });
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (DEBUG) console.log('[tab-harbor] Received message:', message);

    if (message.action === 'tabs-changed') {
      if (message.source === 'tabs.onReplaced') {
        void queueSessionGroupTabReplacementMigration(message.triggerTabId, message.replacedTabId);
      }
      if (shouldSkipStartupTabChange(message)) {
        return;
      }

      // Skip refresh if we just performed a tab action ourselves
      // This prevents animation spam when closing tabs from the dashboard
      if (Date.now() < (window.__suppressAutoRefreshUntil || 0)) {
        return;
      }

      if (DEBUG) console.log('[tab-harbor] Tab changed, scheduling refresh...');

      // Debounce rapid changes (e.g., closing multiple tabs)
      if (window.__tabRefreshTimeout) {
        clearTimeout(window.__tabRefreshTimeout);
      }

      window.__tabRefreshTimeout = setTimeout(async () => {
        try {
          if (DEBUG) console.log('[tab-harbor] Refreshing dashboard...');
          await renderDashboard();
          updateBackToTopVisibility();
          if (typeof window.__tabHarborSuggestionsRefresh === 'function') {
            window.__tabHarborSuggestionsRefresh();
          }
          if (DEBUG) console.log('[tab-harbor] Dashboard refreshed successfully');
        } catch (err) {
          console.warn('[tab-harbor] Failed to refresh dashboard:', err);
          if (isExtensionContextInvalidated(err)) recoverFromInvalidatedExtensionContext();
        }
      }, 300); // Wait 300ms after last tab change
    }
  });
}

function setupGroupNavFloatingTooltip() {
  if (typeof document === 'undefined' || document.__tabHarborGroupNavTooltipBound) return;
  document.__tabHarborGroupNavTooltipBound = true;

  let tooltipEl = null;
  let activeButton = null;

  const ensureTooltipEl = () => {
    if (tooltipEl && tooltipEl.isConnected) return tooltipEl;
    tooltipEl = document.getElementById('groupNavFloatingTooltip');
    if (!tooltipEl) {
      tooltipEl = document.createElement('div');
      tooltipEl.id = 'groupNavFloatingTooltip';
      tooltipEl.className = 'group-nav-floating-tooltip';
      tooltipEl.setAttribute('role', 'tooltip');
      tooltipEl.setAttribute('aria-hidden', 'true');
      document.body.appendChild(tooltipEl);
    }
    return tooltipEl;
  };

  const hideTooltip = () => {
    activeButton = null;
    if (!tooltipEl) return;
    tooltipEl.classList.remove('is-visible');
    tooltipEl.setAttribute('aria-hidden', 'true');
  };

  const showForButton = button => {
    if (!button || button.classList.contains('is-dragging') || draggedGroupId) {
      hideTooltip();
      return;
    }
    const text = String(button.dataset.tooltip || '').trim();
    if (!text) {
      hideTooltip();
      return;
    }
    activeButton = button;
    const el = ensureTooltipEl();
    el.textContent = text;
    const rect = button.getBoundingClientRect();
    el.style.top = `${Math.round(rect.bottom + 8)}px`;
    const center = Math.round(rect.left + rect.width / 2);
    el.style.left = `${Math.max(48, Math.min(center, window.innerWidth - 48))}px`;
    el.classList.add('is-visible');
    el.setAttribute('aria-hidden', 'false');
  };

  document.addEventListener('pointerover', event => {
    const button = event.target?.closest?.('.group-nav-list .group-nav-button[data-tooltip]');
    if (!button) return;
    showForButton(button);
  }, { passive: true });

  document.addEventListener('pointerout', event => {
    if (!activeButton) return;
    const related = event.relatedTarget;
    if (related && activeButton.contains(related)) return;
    if (event.target?.closest?.('.group-nav-list .group-nav-button') === activeButton) {
      hideTooltip();
    }
  }, { passive: true });

  document.addEventListener('focusin', event => {
    const button = event.target?.closest?.('.group-nav-list .group-nav-button[data-tooltip]');
    if (button && button.matches(':focus-visible')) {
      showForButton(button);
    }
  });

  document.addEventListener('focusout', event => {
    if (activeButton && event.target === activeButton) {
      hideTooltip();
    }
  });

  document.addEventListener('pointerdown', hideTooltip, { capture: true, passive: true });
  window.addEventListener('scroll', hideTooltip, { passive: true });
}

function mountDashboardRuntime() {
  if (!window.__tabHarborRuntimeMounted) {
    document.addEventListener('pointerdown', disableEntryAnimations, { capture: true, passive: true });
    setupGroupNavFloatingTooltip();
    window.addEventListener('scroll', updateBackToTopVisibility, { passive: true });
    // Any chrome.* call after the extension reloaded throws; a rejected promise
    // from a user action would otherwise leave the page as a silent zombie.
    window.addEventListener('unhandledrejection', (event) => {
      if (isExtensionContextInvalidated(event?.reason)) recoverFromInvalidatedExtensionContext();
    });
    window.addEventListener('focus', () => {
      void collapseChromeGroupsForCurrentTabHarborTab();
      focusSearchFieldOnForeground();
      scheduleRecentVisitsRefresh();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void collapseChromeGroupsForCurrentTabHarborTab();
        focusSearchFieldOnForeground();
        scheduleRecentVisitsRefresh();
      }
    });
    window.__tabHarborRuntimeMounted = true;
  }
  return initializeDashboardRuntime();
}

globalThis.TabHarborDashboardRuntime = {
  initializeDashboardRuntime,
  mountDashboardRuntime,
  fetchOpenTabs,
  getTabSessionPickerContext,
  getOpenTabs: () => openTabs,
  renderDashboard,
  renderWorkspaceThemeTools,
  syncWorkspaceTopNavMarkup,
  suppressNavAnimations,
  restoreSavedTabToBrowser,
  restoreSavedTabSession,
  saveCurrentWindowTabSession,
  saveSelectedTabSession,
};
