'use strict';

const {
  escapeHtmlAttribute: drawerEscapeHtmlAttribute,
  escapeHtml: drawerEscapeHtml,
} = globalThis.TabOutIconUtils || {};

const {
  t: drawerT,
} = globalThis.TabHarborI18n || {};

const {
  clampTriggerTop: drawerClampTriggerTop,
  normalizeTriggerPosition: drawerNormalizeTriggerPosition,
} = globalThis.TabOutDeferredTriggerPosition || {};

const {
  clearArchivedTodos: drawerClearArchivedTodos,
  completeTodo: drawerCompleteTodo,
  createTodo: drawerCreateTodo,
  deleteTodo: drawerDeleteTodo,
  normalizeTodos: drawerNormalizeTodos,
  searchTodos: drawerSearchTodos,
  splitTodos: drawerSplitTodos,
  updateTodo: drawerUpdateTodo,
} = globalThis.TabOutTodosStore || {};

let deferredPanelOpen = false;
let deferredTriggerPosition = drawerNormalizeTriggerPosition ? drawerNormalizeTriggerPosition() : { top: null };
const DEFERRED_TRIGGER_POSITION_KEY = 'deferredTriggerPosition';
let deferredTriggerDragState = null;
let deferredTriggerSuppressClickUntil = 0;
let drawerView = 'todos';
let todoDetailId = '';
let todoSearchOpen = false;
let todoSearchQuery = '';
let drawerFocusReturnEl = null;
let deferredDrawerInitialized = false;
let lastTodoListRenderKey = '';
let lastTodoArchiveRenderKey = '';
let readingListAddOpen = false;
let readingListLoadedOnce = false;
let readingListChangeSubscribed = false;
let expandedWatchGroupIds = new Set();
let highlightedWatchGroupId = '';
let deskScratchpadLoaded = false;
let deskScratchpadSaveTimer = 0;

let leftDrawerOpen = false;
let leftDrawerFocusReturnEl = null;
let leftDrawerInitialized = false;
let recentlyClosedSearchOpen = false;
let recentlyClosedSearchQuery = '';
let lastRecentlyClosedRenderKey = '';

const TODOS_KEY = 'todos';
const DESK_SCRATCHPAD_KEY = 'deskScratchpad';
const DESK_DRAWER_VIEW_KEY = 'tabHarborDeskDrawerView';
const RECENTLY_CLOSED_TABS_KEY = 'recentlyClosedTabs';

function createTodoEditorState(input = {}) {
  return {
    open: Boolean(input.open),
    mode: input.mode === 'edit' ? 'edit' : 'create',
    todoId: input.todoId || '',
    title: input.title || '',
    description: input.description || '',
    error: input.error || '',
  };
}

let todoEditorState = createTodoEditorState();

function drawerTodoText(key, fallback) {
  return drawerT ? drawerT(key) : fallback;
}

function drawerEscapeAttr(value = '') {
  if (drawerEscapeHtmlAttribute) return drawerEscapeHtmlAttribute(value);
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function openTodoEditor({ mode = 'create', todo = null } = {}) {
  todoEditorState = createTodoEditorState({
    open: true,
    mode,
    todoId: mode === 'edit' ? String(todo?.id || '') : '',
    title: mode === 'edit' ? String(todo?.title || '') : '',
    description: mode === 'edit' ? String(todo?.description || '') : '',
  });
}

function closeTodoEditor() {
  todoEditorState = createTodoEditorState();
}

function getTodoEditorState() {
  return { ...todoEditorState };
}

function setTodoEditorField(field, value) {
  if (field !== 'title' && field !== 'description') return;
  todoEditorState = {
    ...todoEditorState,
    [field]: String(value || ''),
    error: '',
  };
}

function setTodoEditorError(error) {
  todoEditorState = {
    ...todoEditorState,
    error: String(error || ''),
  };
}

function focusTodoEditorTitle() {
  const titleInput = document.querySelector('#todoEditorView [name="title"]');
  if (titleInput?.focus) titleInput.focus({ preventScroll: true });
}

async function loadDeferredTriggerPosition() {
  const stored = await chrome.storage.local.get(DEFERRED_TRIGGER_POSITION_KEY);
  deferredTriggerPosition = drawerNormalizeTriggerPosition(stored[DEFERRED_TRIGGER_POSITION_KEY]);
  return deferredTriggerPosition;
}

async function saveDeferredTriggerPosition(nextState) {
  deferredTriggerPosition = drawerNormalizeTriggerPosition(nextState);
  await chrome.storage.local.set({ [DEFERRED_TRIGGER_POSITION_KEY]: deferredTriggerPosition });
  return deferredTriggerPosition;
}

function isMobileDeferredLayout() {
  return window.matchMedia('(max-width: 960px)').matches;
}

function applyDeferredTriggerPosition() {
  const triggerStack = document.getElementById('drawerTriggerStack');
  if (!triggerStack) return;

  if (isMobileDeferredLayout()) {
    triggerStack.style.removeProperty('top');
    return;
  }

  const triggerHeight = triggerStack.offsetHeight || 94;
  const normalizedTop = drawerClampTriggerTop(
    deferredTriggerPosition.top ?? window.innerHeight / 2 - triggerHeight / 2,
    window.innerHeight,
    triggerHeight,
    24
  );
  triggerStack.style.top = `${normalizedTop}px`;
}

async function getTodos() {
  const stored = await chrome.storage.local.get(TODOS_KEY);
  return drawerNormalizeTodos(stored[TODOS_KEY]);
}

async function saveTodos(todos) {
  const normalized = drawerNormalizeTodos(todos);
  await chrome.storage.local.set({ [TODOS_KEY]: normalized });
  return normalized;
}

async function createTodoItem(payload) {
  const todos = await getTodos();
  return saveTodos(drawerCreateTodo(todos, payload));
}

async function completeTodoItem(id) {
  const todos = await getTodos();
  return saveTodos(drawerCompleteTodo(todos, id));
}

async function deleteTodoItem(id) {
  const todos = await getTodos();
  return saveTodos(drawerDeleteTodo(todos, id));
}

async function updateTodoItem(id, payload) {
  const todos = await getTodos();
  return saveTodos(drawerUpdateTodo(todos, id, payload));
}

async function clearTodoArchiveItems() {
  const todos = await getTodos();
  return saveTodos(drawerClearArchivedTodos(todos));
}

function renderTodoArchiveItem(todo) {
  const ago = todo.completedAt ? timeAgo(todo.completedAt) : timeAgo(todo.createdAt);
  return `
    <div class="archive-item">
      <div class="archive-item-main">
        <div class="archive-item-title">${drawerEscapeHtml ? drawerEscapeHtml(todo.title) : todo.title}</div>
        <span class="archive-item-date">${ago}</span>
      </div>
      <button class="archive-item-delete" type="button" data-action="delete-todo-archive" data-todo-id="${todo.id}" aria-label="Delete archived todo" title="Delete archived todo">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
      </button>
    </div>`;
}

function renderTodoListItem(todo, { dragEnabled = true } = {}) {
  const ago = timeAgo(todo.createdAt);
  const dragHandle = dragEnabled
    ? `<button class="drawer-reorder-handle todo-reorder-handle" type="button" data-drag-handle="todo" aria-label="Drag to reorder todo">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.2" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M8 6h.01M8 12h.01M8 18h.01M16 6h.01M16 12h.01M16 18h.01" /></svg>
      </button>`
    : '';
  return `
    <div class="todo-item" data-todo-id="${todo.id}" data-drawer-sort-id="${todo.id}" data-drawer-sort-kind="todo">
      <input type="checkbox" class="todo-checkbox" data-action="complete-todo" data-todo-id="${todo.id}">
      <button class="todo-main" type="button" data-action="open-todo-detail" data-todo-id="${todo.id}">
        <span class="todo-title">${drawerEscapeHtml ? drawerEscapeHtml(todo.title) : todo.title}</span>
        <span class="todo-meta">${ago}</span>
      </button>
      <div class="todo-actions">
        <button class="todo-action-btn todo-edit" type="button" data-action="edit-todo" data-todo-id="${todo.id}" aria-label="Edit todo" data-tooltip="Edit todo">
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.9" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z" /></svg>
        </button>
        <button class="todo-action-btn todo-delete" type="button" data-action="delete-todo" data-todo-id="${todo.id}" aria-label="Delete todo" data-tooltip="Delete todo">
          ${ICONS.close}
        </button>
        ${dragHandle}
      </div>
    </div>`;
}

function renderTodoDetail(todo) {
  return `
    <div class="todo-detail">
      <button class="todo-back-btn" type="button" data-action="close-todo-detail">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
        Back to list
      </button>
      <div class="todo-detail-card">
        <h3>${drawerEscapeHtml ? drawerEscapeHtml(todo.title) : todo.title}</h3>
        <p>${drawerEscapeHtml ? drawerEscapeHtml(todo.description || 'Add a note when this task needs more context.') : (todo.description || 'Add a note when this task needs more context.')}</p>
        <div class="todo-detail-meta">Created ${timeAgo(todo.createdAt)}</div>
        <div class="todo-detail-actions">
          <button class="todo-action-btn todo-edit" type="button" data-action="edit-todo" data-todo-id="${todo.id}" aria-label="Edit todo" data-tooltip="Edit todo">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.9" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z" /></svg>
          </button>
          <button class="todo-action-btn todo-delete" type="button" data-action="delete-todo" data-todo-id="${todo.id}" aria-label="Delete todo" data-tooltip="Delete todo">
            ${ICONS.close}
          </button>
        </div>
      </div>
    </div>`;
}

function renderTodoEditor() {
  const isEdit = todoEditorState.mode === 'edit';
  const editorTitle = isEdit
    ? drawerTodoText('todoEditorEditTitle', 'Edit todo')
    : drawerTodoText('todoEditorCreateTitle', 'New todo');
  const titleLabel = drawerTodoText('todoTitleLabel', 'Title');
  const descriptionLabel = drawerTodoText('todoDescriptionLabel', 'Details');
  const titlePlaceholder = drawerTodoText('todoEditorTitlePlaceholder', 'What needs attention?');
  const descriptionPlaceholder = drawerTodoText('todoEditorDescriptionPlaceholder', 'Add notes, context, or a next step.');
  const titleValue = drawerEscapeAttr(todoEditorState.title);
  const descriptionValue = drawerEscapeHtml ? drawerEscapeHtml(todoEditorState.description) : todoEditorState.description;
  const errorHtml = todoEditorState.error
    ? `<div class="todo-editor-error" id="todoEditorError">${drawerEscapeHtml ? drawerEscapeHtml(todoEditorState.error) : todoEditorState.error}</div>`
    : '<div class="todo-editor-error" id="todoEditorError" aria-live="polite"></div>';

  return `
    <div class="todo-editor-view" id="todoEditorView" role="group" aria-label="${drawerEscapeAttr(editorTitle)}">
      <form class="todo-editor-form" data-action="submit-todo-editor" novalidate>
        <div class="todo-editor-head">
          <h3>${drawerEscapeHtml ? drawerEscapeHtml(editorTitle) : editorTitle}</h3>
        </div>
        <label class="todo-editor-field">
          <span class="todo-editor-label">${drawerEscapeHtml ? drawerEscapeHtml(titleLabel) : titleLabel}</span>
          <input name="title" class="todo-editor-input" type="text" value="${titleValue}" placeholder="${drawerEscapeAttr(titlePlaceholder)}" data-action="update-todo-editor-field" data-field="title" aria-describedby="todoEditorError" autocomplete="off">
        </label>
        <label class="todo-editor-field">
          <span class="todo-editor-label">${drawerEscapeHtml ? drawerEscapeHtml(descriptionLabel) : descriptionLabel}</span>
          <textarea name="description" class="todo-editor-input todo-editor-textarea" placeholder="${drawerEscapeAttr(descriptionPlaceholder)}" data-action="update-todo-editor-field" data-field="description">${descriptionValue}</textarea>
        </label>
        ${errorHtml}
        <div class="todo-editor-actions">
          <button class="theme-menu-action is-secondary" type="button" data-action="cancel-todo-editor">${drawerTodoText('cancelButton', 'Cancel')}</button>
          <button class="theme-menu-action" type="submit" data-action="submit-todo-editor">${drawerTodoText('saveButton', 'Save')}</button>
        </div>
      </form>
    </div>`;
}

async function renderTodoPanel() {
  const panel = document.getElementById('todoPanel');
  const countEl = document.getElementById('todoCount');
  const list = document.getElementById('todoList');
  const empty = document.getElementById('todoEmpty');
  const archive = document.getElementById('todoArchive');
  const archiveCount = document.getElementById('todoArchiveCount');
  const archiveList = document.getElementById('todoArchiveList');
  const clearArchiveBtn = document.getElementById('clearTodoArchiveBtn');
  const detail = document.getElementById('todoDetailView');
  const searchWrap = document.getElementById('todoSearchWrap');
  const searchInput = document.getElementById('todoSearchInput');
  const todoSearchToggle = document.getElementById('todoSearchToggle');
  const todoArchiveToggle = document.getElementById('todoArchiveToggle');
  const todoArchiveBody = document.getElementById('todoArchiveBody');

  if (!panel) return;

  const todos = await getTodos();
  const { active, archived } = drawerSplitTodos(todos);
  const filtered = drawerSearchTodos(active, todoSearchQuery);
  const todoDragEnabled = !todoSearchQuery.trim() && !todoDetailId && !todoEditorState.open;
  let editor = document.getElementById('todoEditorView');

  countEl.textContent = `${active.length}`;
  if (todoSearchToggle) {
    todoSearchToggle.setAttribute('aria-expanded', String(todoSearchOpen));
  }
  searchWrap.style.display = todoSearchOpen ? 'block' : 'none';
  searchWrap.hidden = !todoSearchOpen;
  if (searchInput && searchInput.value !== todoSearchQuery) searchInput.value = todoSearchQuery;
  if (todoArchiveToggle && todoArchiveBody) {
    const archiveExpanded = todoArchiveBody.style.display !== 'none' && !todoArchiveBody.hidden;
    todoArchiveToggle.setAttribute('aria-expanded', String(archiveExpanded));
  }

  if (todoEditorState.open) {
    if (editor) {
      const wrapper = document.createElement('div');
      wrapper.innerHTML = renderTodoEditor().trim();
      editor.replaceWith(wrapper.firstElementChild);
    } else {
      detail.insertAdjacentHTML('beforebegin', renderTodoEditor());
    }
    editor = document.getElementById('todoEditorView');
    if (editor) editor.style.display = 'block';
    detail.style.display = 'none';
    list.style.display = 'none';
    empty.style.display = 'none';
  } else if (editor) {
    editor.style.display = 'none';
    editor.innerHTML = '';
  }

  if (!todoEditorState.open && todoDetailId) {
    const todo = active.find(item => item.id === todoDetailId);
    if (todo) {
      detail.innerHTML = renderTodoDetail(todo);
      detail.style.display = 'block';
      list.style.display = 'none';
      empty.style.display = 'none';
    } else {
      todoDetailId = '';
      detail.style.display = 'none';
    }
  } else {
    detail.style.display = 'none';
  }

  if (!todoEditorState.open && !todoDetailId) {
    if (filtered.length > 0) {
      const nextListKey = `${todoDragEnabled}|${filtered.map(todo => `${todo.id}:${todo.title}:${todo.createdAt}`).join('|')}`;
      if (nextListKey !== lastTodoListRenderKey || !list.innerHTML) {
        lastTodoListRenderKey = nextListKey;
        list.innerHTML = filtered.map(todo => renderTodoListItem(todo, { dragEnabled: todoDragEnabled })).join('');
      }
      list.style.display = 'block';
      empty.style.display = 'none';
    } else {
      lastTodoListRenderKey = '';
      list.style.display = 'none';
      empty.style.display = 'block';
    }
  }

  if (todoEditorState.open) {
    archive.style.display = 'none';
    if (clearArchiveBtn) clearArchiveBtn.style.display = 'none';
  } else if (archived.length > 0) {
    archiveCount.textContent = `(${archived.length})`;
    const nextArchiveKey = archived.map(todo => `${todo.id}:${todo.title}:${todo.completedAt || todo.createdAt}`).join('|');
    if (nextArchiveKey !== lastTodoArchiveRenderKey || !archiveList.innerHTML) {
      lastTodoArchiveRenderKey = nextArchiveKey;
      archiveList.innerHTML = archived.map(todo => renderTodoArchiveItem(todo)).join('');
    }
    archive.style.display = 'block';
    if (clearArchiveBtn) clearArchiveBtn.style.display = 'inline-flex';
  } else {
    lastTodoArchiveRenderKey = '';
    archive.style.display = 'none';
    if (clearArchiveBtn) clearArchiveBtn.style.display = 'none';
  }
}

async function renderDeferredColumn() {
  const column = document.getElementById('drawerColumn');
  const triggerStack = document.getElementById('drawerTriggerStack');
  const todoTrigger = document.getElementById('todoTrigger');
  const overlay = document.getElementById('deferredOverlay');

  if (!column) return;

  try {
    await getTodos();
    await loadDeferredTriggerPosition();
    if (!deferredDrawerInitialized) {
      try {
        const savedView = localStorage.getItem(DESK_DRAWER_VIEW_KEY);
        if (savedView === 'readingList' || savedView === 'todos') {
          drawerView = savedView;
        } else if (typeof chrome?.readingList?.query === 'function') {
          drawerView = 'readingList';
        }
      } catch { /* ignore */ }
    }
    column.style.display = 'block';
    if (triggerStack) triggerStack.style.display = 'flex';
    if (todoTrigger) todoTrigger.style.display = 'inline-flex';
    if (!deferredPanelOpen && document.activeElement instanceof HTMLElement && column.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    column.classList.toggle('open', deferredPanelOpen);
    column.inert = !deferredPanelOpen;
    column.setAttribute('aria-hidden', String(!deferredPanelOpen));
    if (todoTrigger) {
      todoTrigger.setAttribute('aria-expanded', String(deferredPanelOpen));
      todoTrigger.setAttribute('aria-label', deferredPanelOpen ? 'Close todos' : 'Open todos');
    }
    overlay.hidden = !deferredPanelOpen;
    overlay.classList.toggle('visible', deferredPanelOpen);
    applyDeferredTriggerPosition();
    syncDeskDrawerViewUi();

    if (deferredPanelOpen || !deferredDrawerInitialized) {
      deferredDrawerInitialized = true;
      subscribeReadingListChanges();
      await loadDeskScratchpad();
      if (drawerView === 'readingList') {
        await renderReadingListPanel();
      } else {
        await renderTodoPanel();
      }
    }
  } catch (err) {
    console.warn('[tab-harbor] Could not load todos:', err);
    column.style.display = 'none';
    if (triggerStack) triggerStack.style.display = 'none';
    overlay.hidden = true;
    overlay.classList.remove('visible');
  }
}

function syncDeskDrawerViewUi() {
  const activeView = drawerView === 'readingList' ? 'readingList' : 'todos';
  const readingTab = document.getElementById('deskReadingTab');
  const todosTab = document.getElementById('deskTodosTab');
  const readingPanel = document.getElementById('readingListPanel');
  const todoPanel = document.getElementById('todoPanel');

  if (readingTab) {
    const active = activeView === 'readingList';
    readingTab.classList.toggle('is-active', active);
    readingTab.setAttribute('aria-selected', String(active));
  }
  if (todosTab) {
    const active = activeView === 'todos';
    todosTab.classList.toggle('is-active', active);
    todosTab.setAttribute('aria-selected', String(active));
  }
  if (readingPanel) {
    const active = activeView === 'readingList';
    readingPanel.classList.toggle('is-active', active);
    readingPanel.hidden = !active;
  }
  if (todoPanel) {
    const active = activeView === 'todos';
    todoPanel.classList.toggle('is-active', active);
    todoPanel.hidden = !active;
  }
}

async function switchDeskDrawerView(nextView) {
  drawerView = nextView === 'readingList' ? 'readingList' : 'todos';
  try {
    localStorage.setItem(DESK_DRAWER_VIEW_KEY, drawerView);
  } catch { /* ignore */ }
  syncDeskDrawerViewUi();
  if (drawerView === 'readingList') {
    await renderReadingListPanel();
  } else {
    await loadDeskScratchpad();
    await renderTodoPanel();
  }
}

function syncDeskScratchpadUi(input) {
  if (!input) return;
  input.style.height = 'auto';
  const nextHeight = Math.min(240, Math.max(76, input.scrollHeight));
  input.style.height = `${nextHeight}px`;
  const copyBtn = document.getElementById('deskScratchpadCopyBtn');
  if (copyBtn) {
    copyBtn.hidden = !String(input.value || '').trim();
  }
}

async function loadDeskScratchpad() {
  const input = document.getElementById('deskScratchpadInput');
  if (!input || deskScratchpadLoaded) return;
  deskScratchpadLoaded = true;
  try {
    const stored = await chrome.storage.local.get(DESK_SCRATCHPAD_KEY);
    const text = typeof stored?.[DESK_SCRATCHPAD_KEY] === 'string' ? stored[DESK_SCRATCHPAD_KEY] : '';
    if (input.value !== text) input.value = text;
    syncDeskScratchpadUi(input);
  } catch { /* ignore */ }
}

function scheduleSaveDeskScratchpad(value) {
  const input = document.getElementById('deskScratchpadInput');
  if (input) syncDeskScratchpadUi(input);
  const statusEl = document.getElementById('deskScratchpadStatus');
  if (statusEl) statusEl.textContent = '';
  clearTimeout(deskScratchpadSaveTimer);
  deskScratchpadSaveTimer = setTimeout(async () => {
    try {
      await chrome.storage.local.set({ [DESK_SCRATCHPAD_KEY]: String(value || '') });
      if (statusEl) {
        statusEl.textContent = drawerTodoText('deskScratchpadSaved', 'Saved');
      }
    } catch { /* ignore */ }
  }, 280);
}

function subscribeReadingListChanges() {
  if (readingListChangeSubscribed || !chrome?.readingList?.onEntryAdded) return;
  readingListChangeSubscribed = true;
  const onChange = () => {
    readingListLoadedOnce = false;
    if (deferredPanelOpen && drawerView === 'readingList') {
      void renderReadingListPanel();
    }
  };
  ['onEntryAdded', 'onEntryRemoved', 'onEntryUpdated'].forEach(name => {
    try { chrome.readingList[name]?.addListener(onChange); } catch { /* ignore */ }
  });
}

function getDrawerFaviconHtml(url, title, imgClass, fallbackClass) {
  const iconData = typeof globalThis.TabOutIconUtils?.getIconSources === 'function'
    ? globalThis.TabOutIconUtils.getIconSources({ url }, 16)
    : { sources: [], hostname: '' };
  const iconUrl = iconData.sources?.[0] || '';
  const fallbackSrc = iconData.sources?.[1] || '';
  const fallbackLabel = typeof globalThis.TabOutIconUtils?.getFallbackLabel === 'function'
    ? globalThis.TabOutIconUtils.getFallbackLabel(title, iconData.hostname)
    : String(title || '?').slice(0, 1).toUpperCase();
  const safeIcon = drawerEscapeAttr(iconUrl);
  const safeFallback = drawerEscapeAttr(fallbackSrc);
  const safeLabel = drawerEscapeHtml ? drawerEscapeHtml(fallbackLabel) : fallbackLabel;
  return `${iconUrl ? `<img class="${imgClass}" src="${safeIcon}" alt="" data-fallback-src="${safeFallback}">` : ''}<span class="${fallbackClass}" aria-hidden="true"${iconUrl ? ' style="display:none"' : ''}>${safeLabel}</span>`;
}

function getUrlHostLabel(rawUrl = '') {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

async function getOrderedWatchlistSessions() {
  const api = globalThis.TabHarborTabSessions;
  if (typeof api?.getSavedTabSessions !== 'function') return [];
  let sessions = [];
  try {
    sessions = await api.getSavedTabSessions();
  } catch {
    sessions = [];
  }
  const list = Array.isArray(sessions) ? sessions : [];
  const manager = globalThis.TabHarborSessionManager;
  if (typeof manager?.applySavedTabSessionOrder === 'function') {
    try {
      const orderKey = manager.SAVED_TAB_SESSION_ORDER_KEY || 'savedTabSessionOrder';
      const stored = await chrome.storage.local.get(orderKey);
      return manager.applySavedTabSessionOrder(list, stored?.[orderKey]);
    } catch { /* fallback to saved order */ }
  }
  return list;
}

function toggleWatchGroupExpanded(sessionId = '') {
  const id = String(sessionId || '').trim();
  if (!id) return;
  if (expandedWatchGroupIds.has(id)) expandedWatchGroupIds.delete(id);
  else expandedWatchGroupIds.add(id);
}

async function openDrawerToWatchlist({ highlightSessionId = '' } = {}) {
  const cleanId = String(highlightSessionId || '').trim();
  if (cleanId) {
    expandedWatchGroupIds.add(cleanId);
    highlightedWatchGroupId = cleanId;
  }
  readingListLoadedOnce = false;
  drawerView = 'readingList';
  try {
    localStorage.setItem(DESK_DRAWER_VIEW_KEY, 'readingList');
  } catch { /* ignore */ }
  syncDeskDrawerViewUi();
  setDeferredPanelOpen(true);
  if (cleanId) {
    setTimeout(() => {
      if (highlightedWatchGroupId === cleanId) highlightedWatchGroupId = '';
    }, 1800);
  }
}

function renderWatchGroupCard(session = {}) {
  const id = String(session?.id || '');
  const safeId = drawerEscapeAttr(id);
  const title = session?.name || 'Saved tabs';
  const safeTitle = drawerEscapeHtml ? drawerEscapeHtml(title) : title;
  const isWorkspace = String(session?.source || '') === 'workspace';
  const workspaceBadgeLabel = drawerTodoText('watchWorkspaceBadge', 'Workspace');
  const safeWorkspaceBadge = drawerEscapeHtml ? drawerEscapeHtml(workspaceBadgeLabel) : workspaceBadgeLabel;
  const tabs = Array.isArray(session?.tabs) ? session.tabs : [];
  const isExpanded = expandedWatchGroupIds.has(id);
  const justSaved = highlightedWatchGroupId && highlightedWatchGroupId === id;
  const savedMeta = session?.savedAt ? timeAgo(new Date(session.savedAt).getTime()) : '';
  const safeMeta = drawerEscapeHtml ? drawerEscapeHtml(savedMeta) : savedMeta;
  const restoreLabel = drawerEscapeAttr(drawerTodoText('watchGroupRestore', 'Restore group'));
  const syncLabel = drawerEscapeAttr(drawerTodoText('watchGroupSyncReading', 'Add group to Chrome Reading List'));
  const deleteLabel = drawerEscapeAttr(drawerTodoText('watchGroupDelete', 'Delete group'));
  const syncTabLabel = drawerEscapeAttr(drawerTodoText('watchTabSyncReading', 'Add to Chrome Reading List'));
  const removeTabLabel = drawerEscapeAttr(drawerTodoText('readingListRemove', 'Remove'));

  const tabsHtml = isExpanded
    ? `<div class="watch-group-tabs">
        ${tabs.map((tab, index) => {
          const tabTitle = tab?.title || getUrlHostLabel(tab?.url || '') || tab?.url || 'Tab';
          const safeTabTitle = drawerEscapeHtml ? drawerEscapeHtml(tabTitle) : tabTitle;
          const host = getUrlHostLabel(tab?.url || '');
          const safeHost = drawerEscapeHtml ? drawerEscapeHtml(host) : host;
          const safeUrlAttr = drawerEscapeAttr(tab?.url || '');
          const safeTitleAttr = drawerEscapeAttr(tabTitle);
          return `
            <div class="watch-group-tab-row">
              <button class="watch-group-tab-open" type="button" data-action="open-watch-group-tab"
                data-saved-session-id="${safeId}" data-saved-tab-index="${index}" data-tab-url="${safeUrlAttr}"
                title="${safeUrlAttr}">
                ${getDrawerFaviconHtml(tab?.url || '', tabTitle, 'reading-list-favicon', 'reading-list-favicon-fallback')}
                <span class="watch-group-tab-text">
                  <span class="watch-group-tab-title">${safeTabTitle}</span>
                  ${safeHost ? `<span class="watch-group-tab-host">${safeHost}</span>` : ''}
                </span>
              </button>
              <div class="watch-group-tab-actions">
                <button class="todo-action-btn" type="button" data-action="push-watch-tab-to-reading"
                  data-tab-url="${safeUrlAttr}" data-tab-title="${safeTitleAttr}"
                  aria-label="${syncTabLabel}" data-tooltip="${syncTabLabel}">
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.8" stroke="currentColor" aria-hidden="true">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" />
                  </svg>
                </button>
                <button class="todo-action-btn todo-delete" type="button" data-action="remove-watch-group-tab"
                  data-saved-session-id="${safeId}" data-saved-tab-index="${index}"
                  aria-label="${removeTabLabel}">
                  ${ICONS.close}
                </button>
              </div>
            </div>`;
        }).join('')}
      </div>`
    : '';

  return `
    <article class="watch-group-card${isExpanded ? ' is-expanded' : ''}${justSaved ? ' is-just-saved' : ''}${isWorkspace ? ' is-workspace' : ''}" data-saved-session-id="${safeId}">
      <div class="watch-group-header">
        <button class="watch-group-toggle" type="button" data-action="toggle-watch-group" data-saved-session-id="${safeId}"
          aria-expanded="${String(isExpanded)}">
          <svg class="watch-group-chevron" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
          </svg>
          <span class="watch-group-title">${safeTitle}</span>
          ${isWorkspace ? `<span class="watch-group-badge">${safeWorkspaceBadge}</span>` : ''}
          <span class="watch-group-count">${tabs.length}</span>
          ${safeMeta ? `<span class="watch-group-time">${safeMeta}</span>` : ''}
        </button>
        <div class="watch-group-actions">
          <button class="todo-action-btn" type="button" data-action="restore-watch-group" data-saved-session-id="${safeId}"
            aria-label="${restoreLabel}" data-tooltip="${restoreLabel}">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.8" stroke="currentColor" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
            </svg>
          </button>
          <button class="todo-action-btn" type="button" data-action="sync-watch-group-to-reading" data-saved-session-id="${safeId}"
            aria-label="${syncLabel}" data-tooltip="${syncLabel}">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.8" stroke="currentColor" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" />
            </svg>
          </button>
          <button class="todo-action-btn todo-delete" type="button" data-action="delete-watch-group" data-saved-session-id="${safeId}"
            aria-label="${deleteLabel}" data-tooltip="${deleteLabel}">
            ${ICONS.close}
          </button>
        </div>
      </div>
      ${tabsHtml}
    </article>`;
}

async function renderReadingListPanel() {
  const listEl = document.getElementById('readingListItems');
  const groupsWrapEl = document.getElementById('savedWatchGroupsWrap');
  const countEl = document.getElementById('readingListCount');
  const emptyEl = document.getElementById('readingListEmpty');
  const addForm = document.getElementById('readingListAddForm');
  const addBtn = document.getElementById('readingListAddBtn');
  if (!listEl) return;

  if (addForm) addForm.hidden = !readingListAddOpen;
  if (addBtn) addBtn.setAttribute('aria-expanded', String(readingListAddOpen));

  const [entries, savedGroups] = await Promise.all([
    (async () => {
      if (typeof chrome?.readingList?.query !== 'function') return [];
      try {
        return await chrome.readingList.query({});
      } catch {
        return [];
      }
    })(),
    getOrderedWatchlistSessions(),
  ]);
  readingListLoadedOnce = true;

  if (savedGroups.length && expandedWatchGroupIds.size === 0 && !highlightedWatchGroupId) {
    expandedWatchGroupIds.add(String(savedGroups[0].id || ''));
  }

  const sorted = (Array.isArray(entries) ? entries : [])
    .slice()
    .sort((a, b) => Number(Boolean(a.hasBeenRead)) - Number(Boolean(b.hasBeenRead))
      || (Number(b.creationTime || 0) - Number(a.creationTime || 0)));

  const unread = sorted.filter(item => !item.hasBeenRead);
  const read = sorted.filter(item => item.hasBeenRead);
  if (countEl) countEl.textContent = String(unread.length + savedGroups.length);

  if (groupsWrapEl) {
    if (savedGroups.length) {
      const workspaces = savedGroups.filter(group => String(group?.source || '') === 'workspace');
      const ordinaryGroups = savedGroups.filter(group => String(group?.source || '') !== 'workspace');
      let groupsHtml = '';
      if (workspaces.length) {
        const workspacesLabelText = drawerTodoText('watchWorkspacesSection', 'Workspaces');
        const safeWorkspacesLabel = drawerEscapeHtml ? drawerEscapeHtml(workspacesLabelText) : workspacesLabelText;
        groupsHtml += `<div class="watch-section-label">${safeWorkspacesLabel}</div>${workspaces.map(renderWatchGroupCard).join('')}`;
      }
      if (ordinaryGroups.length) {
        const groupsLabelText = drawerTodoText('watchGroupsSection', 'Saved groups');
        const safeGroupsLabel = drawerEscapeHtml ? drawerEscapeHtml(groupsLabelText) : groupsLabelText;
        groupsHtml += `<div class="watch-section-label">${safeGroupsLabel}</div>${ordinaryGroups.map(renderWatchGroupCard).join('')}`;
      }
      groupsWrapEl.hidden = false;
      groupsWrapEl.innerHTML = groupsHtml;
    } else {
      groupsWrapEl.hidden = true;
      groupsWrapEl.innerHTML = '';
    }
  }

  if (!sorted.length && !savedGroups.length) {
    listEl.innerHTML = '';
    if (emptyEl) emptyEl.style.display = 'block';
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';

  if (!sorted.length) {
    listEl.innerHTML = '';
    if (typeof setupImageErrorHandlers === 'function') setupImageErrorHandlers();
    return;
  }

  const renderEntry = item => {
    const safeUrl = drawerEscapeAttr(item.url || '');
    const title = item.title || getUrlHostLabel(item.url) || item.url;
    const safeTitle = drawerEscapeHtml ? drawerEscapeHtml(title) : title;
    const host = getUrlHostLabel(item.url);
    const metaParts = [host, item.creationTime ? timeAgo(item.creationTime) : ''].filter(Boolean).join(' · ');
    const safeMeta = drawerEscapeHtml ? drawerEscapeHtml(metaParts) : metaParts;
    const toggleLabel = item.hasBeenRead
      ? drawerTodoText('readingListMarkUnread', 'Mark as unread')
      : drawerTodoText('readingListMarkRead', 'Mark as read');
    const removeLabel = drawerTodoText('readingListRemove', 'Remove from reading list');
    return `
      <div class="reading-list-item${item.hasBeenRead ? ' is-read' : ''}" data-reading-url="${safeUrl}">
        <button class="reading-list-open" type="button" data-action="open-reading-list-entry" data-reading-url="${safeUrl}" title="${safeUrl}">
          ${getDrawerFaviconHtml(item.url, title, 'reading-list-favicon', 'reading-list-favicon-fallback')}
          <span class="reading-list-item-text">
            <span class="reading-list-item-title">${safeTitle}</span>
            <span class="reading-list-item-meta">${safeMeta}</span>
          </span>
        </button>
        <div class="reading-list-actions">
          <button class="todo-action-btn" type="button" data-action="toggle-reading-list-read"
            data-reading-url="${safeUrl}" data-has-read="${item.hasBeenRead ? '1' : '0'}"
            aria-label="${drawerEscapeAttr(toggleLabel)}" data-tooltip="${drawerEscapeAttr(toggleLabel)}">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5" />
            </svg>
          </button>
          <button class="todo-action-btn todo-delete" type="button" data-action="remove-reading-list-entry"
            data-reading-url="${safeUrl}" aria-label="${drawerEscapeAttr(removeLabel)}" data-tooltip="${drawerEscapeAttr(removeLabel)}">
            ${ICONS.close}
          </button>
        </div>
      </div>`;
  };

  let html = '';
  if (savedGroups.length && sorted.length) {
    const chromeLabel = drawerEscapeHtml
      ? drawerEscapeHtml(drawerTodoText('chromeReadingSection', 'Chrome Reading List'))
      : 'Chrome Reading List';
    html += `<div class="watch-section-label">${chromeLabel}</div>`;
  }
  html += unread.map(renderEntry).join('');
  if (read.length) {
    const readLabel = drawerEscapeHtml ? drawerEscapeHtml(drawerTodoText('readingListReadSection', 'Read')) : 'Read';
    html += `<div class="reading-list-group-label">${readLabel}</div>${read.map(renderEntry).join('')}`;
  }
  listEl.innerHTML = html;
  if (typeof setupImageErrorHandlers === 'function') setupImageErrorHandlers();
}

async function addReadingListEntry(rawUrl, rawTitle = '', { render = true } = {}) {
  if (typeof chrome?.readingList?.addEntry !== 'function') return false;
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  const normalized = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let title = String(rawTitle || '').trim();
  if (!title) title = getUrlHostLabel(normalized) || normalized;
  try {
    await chrome.readingList.addEntry({
      url: normalized,
      title,
      hasBeenRead: false,
    });
  } catch (err) {
    // Entry may already exist in Chrome Reading List; ensure it is marked unread.
    if (typeof chrome?.readingList?.updateEntry === 'function') {
      try {
        await chrome.readingList.updateEntry({ url: normalized, title, hasBeenRead: false });
      } catch {
        return false;
      }
    } else {
      return false;
    }
  }
  if (render) await renderReadingListPanel();
  return true;
}

async function toggleReadingListEntryRead(url, currentlyRead) {
  if (!url || typeof chrome?.readingList?.updateEntry !== 'function') return;
  await chrome.readingList.updateEntry({
    url,
    hasBeenRead: !currentlyRead,
  });
  await renderReadingListPanel();
}

async function removeReadingListEntryByUrl(url) {
  if (!url || typeof chrome?.readingList?.removeEntry !== 'function') return;
  await chrome.readingList.removeEntry({ url });
  await renderReadingListPanel();
}

async function getRecentlyClosedTabsList() {
  let localItems = [];
  try {
    const stored = await chrome.storage.local.get(RECENTLY_CLOSED_TABS_KEY);
    if (Array.isArray(stored?.[RECENTLY_CLOSED_TABS_KEY])) {
      localItems = stored[RECENTLY_CLOSED_TABS_KEY];
    }
  } catch { /* ignore */ }

  return localItems
    .filter(item => item && typeof item.url === 'string' && item.url.trim())
    .slice(0, 40);
}

async function removeRecentlyClosedTabEntry(targetUrl) {
  if (!targetUrl) return;
  const items = await getRecentlyClosedTabsList();
  const next = items.filter(item => item.url !== targetUrl);
  await chrome.storage.local.set({ [RECENTLY_CLOSED_TABS_KEY]: next });
  lastRecentlyClosedRenderKey = '';
  await renderRecentlyClosedPanel();
}

async function clearRecentlyClosedTabEntries() {
  await chrome.storage.local.set({ [RECENTLY_CLOSED_TABS_KEY]: [] });
  lastRecentlyClosedRenderKey = '';
  await renderRecentlyClosedPanel();
}

async function renderRecentlyClosedPanel() {
  const listEl = document.getElementById('recentlyClosedList');
  const countEl = document.getElementById('recentlyClosedCount');
  const emptyEl = document.getElementById('recentlyClosedEmpty');
  const searchWrap = document.getElementById('recentlyClosedSearchWrap');
  const searchInput = document.getElementById('recentlyClosedSearchInput');
  const searchToggle = document.getElementById('recentlyClosedSearchToggle');
  if (!listEl) return;

  if (searchToggle) searchToggle.setAttribute('aria-expanded', String(recentlyClosedSearchOpen));
  if (searchWrap) searchWrap.hidden = !recentlyClosedSearchOpen;
  if (searchInput && searchInput.value !== recentlyClosedSearchQuery) {
    searchInput.value = recentlyClosedSearchQuery;
  }

  const allItems = await getRecentlyClosedTabsList();
  if (countEl) countEl.textContent = String(allItems.length);

  const query = recentlyClosedSearchQuery.trim().toLowerCase();
  const visible = query
    ? allItems.filter(item =>
      String(item.title || '').toLowerCase().includes(query) ||
      String(item.url || '').toLowerCase().includes(query))
    : allItems;

  const renderKey = JSON.stringify(visible.map(item => [item.url, item.title, Math.floor((item.closedAt || 0) / 30000)]));
  if (renderKey === lastRecentlyClosedRenderKey && (listEl.innerHTML || visible.length === 0)) {
    return;
  }
  lastRecentlyClosedRenderKey = renderKey;

  if (!visible.length) {
    listEl.innerHTML = '';
    if (emptyEl) emptyEl.style.display = 'block';
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';

  listEl.innerHTML = visible.map(item => {
    const safeUrl = drawerEscapeAttr(item.url);
    const title = item.title || getUrlHostLabel(item.url) || item.url;
    const safeTitle = drawerEscapeHtml ? drawerEscapeHtml(title) : title;
    const host = getUrlHostLabel(item.url);
    const metaParts = [host, item.closedAt ? timeAgo(item.closedAt) : ''].filter(Boolean).join(' · ');
    const safeMeta = drawerEscapeHtml ? drawerEscapeHtml(metaParts) : metaParts;
    return `
      <div class="recently-closed-item" data-closed-url="${safeUrl}">
        <button class="recently-closed-open" type="button" data-action="open-recently-closed-tab"
          data-closed-url="${safeUrl}" title="${safeUrl}">
          ${getDrawerFaviconHtml(item.url, title, 'recently-closed-favicon', 'recently-closed-favicon-fallback')}
          <span class="recently-closed-text">
            <span class="recently-closed-title">${safeTitle}</span>
            <span class="recently-closed-meta">${safeMeta}</span>
          </span>
        </button>
        <div class="recently-closed-actions">
          <button class="todo-action-btn todo-delete" type="button" data-action="dismiss-recently-closed-tab"
            data-closed-url="${safeUrl}" aria-label="Remove">
            ${ICONS.close}
          </button>
        </div>
      </div>`;
  }).join('');
}

async function renderLeftRecentlyClosedColumn() {
  const column = document.getElementById('recentlyClosedColumn');
  const triggerStack = document.getElementById('leftDrawerTriggerStack');
  const trigger = document.getElementById('recentlyClosedTrigger');
  const overlay = document.getElementById('leftDrawerOverlay');
  if (!column) return;

  column.style.display = 'block';
  if (triggerStack) triggerStack.style.display = 'flex';
  if (trigger) {
    trigger.setAttribute('aria-expanded', String(leftDrawerOpen));
  }
  if (!leftDrawerOpen && document.activeElement instanceof HTMLElement && column.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  column.classList.toggle('open', leftDrawerOpen);
  column.inert = !leftDrawerOpen;
  column.setAttribute('aria-hidden', String(!leftDrawerOpen));
  if (overlay) {
    overlay.hidden = !leftDrawerOpen;
    overlay.classList.toggle('visible', leftDrawerOpen);
  }

  if (leftDrawerOpen || !leftDrawerInitialized) {
    leftDrawerInitialized = true;
    await renderRecentlyClosedPanel();
  }
}

function setLeftDrawerOpen(nextOpen, { restoreFocus = false } = {}) {
  const shouldOpen = Boolean(nextOpen);
  if (shouldOpen) {
    leftDrawerFocusReturnEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  leftDrawerOpen = shouldOpen;
  renderLeftRecentlyClosedColumn().then(() => {
    if (leftDrawerOpen) {
      const target = document.getElementById(recentlyClosedSearchOpen ? 'recentlyClosedSearchInput' : 'recentlyClosedColumn');
      if (target?.focus) target.focus({ preventScroll: true });
      return;
    }
    if (restoreFocus) {
      leftDrawerFocusReturnEl?.focus?.({ preventScroll: true });
    }
    leftDrawerFocusReturnEl = null;
  });
}

function setDeferredPanelOpen(nextOpen, { restoreFocus = false } = {}) {
  const shouldOpen = Boolean(nextOpen);
  if (shouldOpen) {
    drawerFocusReturnEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  deferredPanelOpen = shouldOpen;
  renderDeferredColumn().then(() => {
    if (deferredPanelOpen) {
      const preferredFocusId = drawerView === 'readingList'
        ? 'readingListPanel'
        : (todoSearchOpen ? 'todoSearchInput' : 'todoPanel');
      const preferredTarget = document.getElementById(preferredFocusId);
      if (preferredTarget?.focus) {
        preferredTarget.focus({ preventScroll: true });
      } else {
        focusFirstElement(document.getElementById('drawerColumn'));
      }
      return;
    }

    if (restoreFocus) {
      drawerFocusReturnEl?.focus?.({ preventScroll: true });
    }
    drawerFocusReturnEl = null;
  });
}
