'use strict';

/**
 * Save-session picker: choose which tabs to save, name the session, or merge
 * into an existing one. Rendering is a pure string builder; the submit path
 * calls the runtime's session helpers at click time.
 *
 * Classic script loaded before tab-cards.js (the open-tabs area embeds the
 * picker markup when it is open) and before dashboard-runtime.js.
 */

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

globalThis.TabHarborSessionPicker = {
  closeTabSessionPicker,
  openTabSessionPicker,
  renderTabSessionPicker,
  submitTabSessionPicker,
};
