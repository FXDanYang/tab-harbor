'use strict';

/**
 * Keyboard shortcut guide dialog (opened with "?").
 *
 * The shortcut list mirrors what the dashboard keydown handler actually does;
 * keep the two in sync when adding a binding. Classic script loaded before
 * dashboard-runtime.js.
 */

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
    ['f', '', runtimeT ? runtimeT('shortcutKeyFocusMode') : 'Minimal mode'],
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

globalThis.TabHarborShortcutsHelp = {
  renderShortcutsHelpGrid,
  setShortcutsHelpOpen,
};
