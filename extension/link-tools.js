'use strict';

/**
 * Small cross-surface tools: copy a group's links as Markdown, send links to
 * the scratchpad, pin a bookmark as a quick link, and focus mode.
 *
 * Focus mode is intentionally per-page-load: opening a new tab returns to the
 * full desk unless the user asks again. Classic script loaded before
 * tab-cards.js and dashboard-runtime.js; the tab-cards markup reads
 * zenModeEnabled for the toggle state.
 */

// Focus mode hides the workspace around the greeting, search and quick links.
let zenModeEnabled = false;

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
    : (next ? 'Minimal mode · press F to exit' : 'Minimal mode off'));
}

globalThis.TabHarborLinkTools = {
  appendTabsToScratchpad,
  applyZenModeState,
  buildGroupLinksText,
  copyGroupLinks,
  pinBookmarkAsQuickShortcut,
  setThemeAdvancedOpen,
  setZenMode,
};
