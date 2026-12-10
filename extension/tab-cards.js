'use strict';

/**
 * Open-tab cards and their top-nav circles.
 *
 * Renders one card per domain / Chrome group: the title row, per-group
 * actions, up to eight visible rows plus the "+N more" expander, and the
 * matching circular icon in the top nav. All data comes from the runtime's
 * openTabs/domainGroups store through the global helpers; these functions are
 * pure string builders plus small DOM patches, so they stay testable without
 * a browser.
 *
 * Classic script loaded before dashboard-runtime.js.
 */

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

function buildOverflowChips(extraCount, group = null) {
  const overflowKey = `overflow:${String(group?.domain || '')}`;
  const safeOverflowKey = runtimeEscapeHtmlAttribute
    ? runtimeEscapeHtmlAttribute(overflowKey)
    : overflowKey.replace(/"/g, '&quot;');
  return `
    <button type="button" class="page-chip page-chip-overflow clickable" data-action="expand-chips" data-kb-overflow-key="${safeOverflowKey}">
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
    + (extraCount > 0 && !isOverflowExpanded ? buildOverflowChips(extraCount, group) : '');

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
      <button class="header-theme-trigger header-zen-trigger${zenEnabled ? ' is-active' : ''}" id="zenModeTrigger" type="button" data-action="toggle-zen-mode" data-tooltip="${runtimeT ? runtimeT('zenMode') : 'Minimal mode'}" aria-label="${runtimeT ? runtimeT('zenMode') : 'Minimal mode'}" aria-pressed="${zenEnabled ? 'true' : 'false'}">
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
  if (typeof restoreKeyboardFocusHighlight === 'function') restoreKeyboardFocusHighlight();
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
  if (typeof restoreKeyboardFocusHighlight === 'function') restoreKeyboardFocusHighlight();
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

globalThis.TabHarborTabCards = {
  buildPageChipHtml,
  renderDomainCard,
  renderGroupNav,
};
