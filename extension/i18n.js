'use strict';

(function attachTabHarborI18n(globalScope) {
  const LANGUAGE_PREFERENCE_KEY = 'languagePreference';
  const LANGUAGE_OPTIONS = new Set(['auto', 'en', 'zh-CN']);
  const i18nNavigator = globalScope.navigator || {};
  const i18nLanguage = String(i18nNavigator.language || i18nNavigator.userLanguage || 'en').toLowerCase();

  function resolveAutoLocale() {
    return i18nLanguage.startsWith('zh') ? 'zh-CN' : 'en';
  }

  function normalizeLanguagePreference(input) {
    const value = String(input || 'auto');
    return LANGUAGE_OPTIONS.has(value) ? value : 'auto';
  }

  function resolveLocaleByPreference(preference) {
    const normalizedPreference = normalizeLanguagePreference(preference);
    if (normalizedPreference === 'en') return 'en';
    if (normalizedPreference === 'zh-CN') return 'zh-CN';
    return resolveAutoLocale();
  }

  let i18nLanguagePreference = 'auto';
  let i18nLocale = resolveLocaleByPreference(i18nLanguagePreference);

  const i18nMessages = {
    en: {
      emptyTitle: 'Inbox zero, but for tabs.',
      emptySubtitle: "You're free.",
      greetingMorning: 'Good morning',
      greetingAfternoon: 'Good afternoon',
      greetingEvening: 'Good evening',
      timeJustNow: 'just now',
      timeMinAgo: '{count} min ago',
      timeHourAgo: '1 hr ago',
      timeHoursAgo: '{count} hrs ago',
      timeYesterday: 'yesterday',
      timeDaysAgo: '{count} days ago',
      tabsWordSingular: 'tab',
      tabsWordPlural: 'tabs',
      groupsWordSingular: 'group',
      groupsWordPlural: 'groups',
      openTabsSectionTitle: 'Current window tabs',
      popupTabsViewLabel: 'All tabs',
      openTabsScopeAll: 'All tabs',
      openTabsSwitchToAllTooltip: 'Show tabs from all windows',
      openTabsSwitchToWindowTooltip: 'Show only this window',
      previewStatusActive: 'Active',
      previewStatusBackground: 'Background',
      previewStatusLoading: 'Loading',
      previewStatusDiscarded: 'Unloaded',
      previewStatusSuspended: 'Suspended',
      previewPinned: 'Pinned',
      previewMuted: 'Muted',
      previewAudible: 'Playing audio',
      previewIncognito: 'Incognito',
      previewUrlLabel: 'URL',
      previewWindowLabel: 'Window',
      previewWindowValue: 'Window {n}',
      previewChromeGroupLabel: 'Chrome group',
      previewDuplicatesLabel: 'Same URL',
      previewSameUrlValue: '{count} tabs',
      previewStatusLabel: 'Status',
      previewLastAccessLabel: 'Last visited',
      previewUntitled: 'Untitled page',
      previewBookmarkLabel: 'Bookmark',
      previewHistoryLabel: 'Visited',
      previewHistoryValue: '{count} times · last {time}',
      previewSameSiteLabel: 'This site',
      previewSameSiteValue: '{count} tabs open',
      previewSessionLabel: 'Saved sessions',
      previewSessionValue: '{count} sessions',
      previewReadingListLabel: 'Reading list',
      previewReadingListValue: 'Saved',
      previewOpenerLabel: 'Opened from',
      previewBadgeBookmarked: 'Bookmarked',
      previewBadgeReadingList: 'Reading list',
      recentVisitsTitle: 'Recent',
      bookmarksTitle: 'Bookmarks',
      bookmarksEmpty: 'No bookmarks in this folder',
      bookmarksSearchPlaceholder: 'Search bookmarks',
      bookmarksNoResults: 'No matching bookmarks',
      pinBookmark: 'Pin as quick link',
      toastBookmarkPinned: 'Pinned as quick link',
      toastBookmarkAlreadyPinned: 'Already a quick link',
      toastBookmarkPinFailed: 'Could not add quick link',
      bookmarksUntitledFolder: 'Untitled folder',
      clearBookmarkSearch: 'Clear search',
      sectionSummary: '{tabs} {tabsWord} across {groups} {groupsWord}',
      workspacePageHome: 'Home',
      workspacePageSavedTabs: 'Saved tabs',
      saveSessionButton: 'Save session',
      closeAllTabsButton: 'Close all tabs',
      emptyTabsCount: '0 domains',
      promptNewGroupName: 'New group name',
      promptRenameGroupName: 'Rename group',
      promptTodoTitle: 'Todo title',
      promptTodoDetails: 'Todo details (optional)',
      editTodo: 'Edit todo',
      deleteTodo: 'Delete todo',
      todoEditorCreateTitle: 'New todo',
      todoEditorEditTitle: 'Edit todo',
      todoTitleLabel: 'Title',
      todoDescriptionLabel: 'Details',
      todoEditorTitlePlaceholder: 'What needs attention?',
      todoEditorDescriptionPlaceholder: 'Add notes, context, or a next step.',
      todoTitleRequired: 'Add a title before saving.',
      toastTodoUpdated: 'Todo updated',
      toastTodoDeleted: 'Todo deleted',
      toastThemeUpdated: 'Theme updated',
      toastThemeModeUpdated: 'Appearance mode: {mode}',
      toastBackgroundCleared: 'Background cleared',
      toastClosedExtraTabHarborTabs: 'Closed extra Tab Harbor tabs',
      closeExtrasLabel: 'Close {count} extra Tab Harbor{suffix}',
      toastMovedTo: 'Moved to {name}',
      toastCreatedGroup: 'Created {name}',
      toastRenamedGroup: 'Renamed to {name}',
      toastCouldNotCreateGroup: 'Could not create group',
      toastMovedBackToOriginalGroup: 'Moved back to original group',
      toastPinnedOrder: 'Pinned current order',
      toastPinOrderOff: 'Pin order turned off',
      toastTabClosed: 'Tab closed',
      toastRestoredToOpenTabs: 'Restored to open tabs',
      toastClosedDuplicatesKeptOne: 'Closed duplicates, kept one copy each',
      toastNoDuplicatesClosed: 'No duplicate tabs were closed',
      toastAllTabsClosed: 'All tabs closed. Fresh start.',
      toastTabsClosedWithRemaining: 'Closed {closedCount} tabs; {remainingCount} remain open',
      toastTabsCloseFailed: 'Could not close tabs',
      toastQuickTabRemoved: 'Quick tab removed',
      toastShortcutIconPasted: 'Shortcut icon pasted',
      toastSvgIconPasted: 'SVG icon pasted',
      toastClipboardNoImage: 'Clipboard does not contain an image or SVG',
      toastClipboardUsePasteShortcut: 'Use Cmd/Ctrl+V inside the editor if direct clipboard access is unavailable',
      toastClipboardTemporaryRef: 'This clipboard image is a temporary file reference. Use Cmd/Ctrl+V instead.',
      toastShortcutIconUpdated: 'Shortcut icon updated',
      toastCouldNotUseShortcutImage: 'Could not use shortcut image',
      toastCouldNotPasteShortcutImage: 'Could not paste shortcut image',
      toastQuickTabUpdated: 'Quick tab updated',
      toastQuickTabAdded: 'Quick tab added',
      toastCouldNotSaveShortcut: 'Could not save shortcut',
      errorImageCompressionUnavailable: 'Image compression is unavailable',
      errorPleaseEnterValidUrl: 'Please enter a valid URL',
      addByUrlTitle: 'Add by URL',
      shortcutEditTitle: 'Edit shortcut',
      shortcutAddTitle: 'Add shortcut',
      shortcutPreviewFallbackLabel: 'Shortcut',
      shortcutPreviewCustomImageIcon: 'Custom image icon',
      shortcutPreviewSvgIcon: 'SVG icon',
      shortcutPreviewEmojiIcon: 'Emoji icon',
      shortcutPreviewWebsiteIcon: 'Website icon',
      shortcutPreviewHasCustomIcon: 'Custom icon will replace the site favicon.',
      shortcutPreviewNoCustomIcon: 'Upload or paste an image, or type an emoji.',
      closedTabsFromGroup: 'Closed {count} {tabsWord} from {groupLabel}',
      closedDuplicatesCount: 'Close {count} duplicate{suffix}',
      duplicatesCount: '{count} duplicate{suffix}',
      tabsOpenBadge: '{count} {tabsWord} open',
      tabsLabel: 'tabs',
      moreCount: '+{count} more',
      jumpToLabel: 'Jump to {label}',
      homepagesLabel: 'Homepages',
      moveToGroup: 'Move to group',
      renameGroup: 'Rename group',
      saveButton: 'Save',
      cancelButton: 'Cancel',
      noGroupsYet: 'No groups yet',
      newGroupButton: '+ New group',
      backToOriginalGroup: 'Back to original group',
      saveGroupSession: 'Save group session',
      copyGroupLinks: 'Copy group links',
      copyGroupLinksHint: 'Click for Markdown · Shift-click for plain URLs',
      copyGroupLinksEmpty: 'No links to copy',
      toastGroupLinksCopiedMarkdown: 'Copied {count} links as Markdown',
      toastGroupLinksCopiedUrls: 'Copied {count} link URLs',
      toastCopyFailed: 'Could not copy',
      zenMode: 'Minimal mode',
      zenModeOn: 'Minimal mode · press F to exit',
      zenModeOff: 'Minimal mode off',
      saveTabSession: 'Save tab session',
      closeThisTab: 'Close this tab',
      discardTab: 'Sleep tab',
      toastTabDiscarded: 'Tab sleeping',
      toastTabDiscardFailed: 'Failed to sleep tab',
      toastTabsDiscarded: '{count} tabs sleeping',
      dragReorderTab: 'Drag to reorder tab',
      dragReorderTabSelect: 'Drag to reorder; Enter or Space to select',
      batchBarLabel: 'Selected tabs',
      batchSelectedCount: '{count} selected',
      batchCloseTabs: 'Close selected',
      batchSleepTabs: 'Sleep selected',
      batchMergeChromeGroup: 'Merge into Chrome group',
      batchSaveSession: 'Save session',
      batchAppendNotes: 'Add to notes',
      toastLinksAddedToNotes: 'Added {count} links to notes',
      toastNoteSaveFailed: 'Could not update notes',
      batchClearSelection: 'Clear selection',
      batchCloseDuplicates: 'Close selected duplicates',
      batchMergeGroupTitle: 'Selected ({count})',
      toastBatchClosed: 'Closed {count} tabs',
      toastBatchSleepNone: 'Selected tabs are active',
      toastBatchClosedDuplicates: 'Closed {count} duplicate tabs',
      toastBatchNoDuplicates: 'No duplicate tabs in selection',
      toastBatchMergedChromeGroup: 'Merged {count} tabs into a Chrome tab group',
      toastBatchMergedChromeGroupWithSkipped: 'Merged {count} tabs into a Chrome tab group ({skipped} skipped)',
      toastBatchMergedGroupRenameFailed: 'Merged {count} tabs, but could not name the group',
      toastBatchMergeNoEligible: 'No eligible tabs to merge',
      toastBatchMergeCleanupFailed: 'Merged tabs, but could not update saved groups',
      toastChromeGroupsUnavailable: 'Could not read Chrome tab groups',
      toastTabAlreadyClosed: 'Tab already closed',
      closeGroup: 'Close group',
      pinnedOrder: 'Pinned order',
      pinOrder: 'Pin order',
      deskSettings: 'Desk settings',
      deskSettingsPanel: 'Desk settings panel',
      settingsTabAppearance: 'Appearance',
      advancedSettings: 'Fine-tuning',
      settingsTabFeatures: 'Features',
      appearanceMode: 'Appearance mode',
      themeModeSystem: 'System',
      themeModeLight: 'Light',
      themeModeDark: 'Dark',
      themeModeFollowingLight: 'Following system: light',
      themeModeFollowingDark: 'Following system: dark',
      deskPalette: 'Desk palette',
      deskBackdrop: 'Desk backdrop',
      uploadImage: 'Upload image',
      clearText: 'Clear',
      surfaceDepth: 'Surface depth',
      colorSourceLabel: 'Theme colors',
      colorSourcePreset: 'Preset',
      colorSourceWallpaper: 'Wallpaper',
      wallpaperSeedHueLabel: 'Wallpaper hue',
      wallpaperSeedHint: 'Upload an image or video to sample its colors',
      materialLabel: 'Glass',
      materialDefault: 'Default',
      materialFrosted: 'Frosted',
      materialClear: 'Clear',
      materialIntensityLabel: 'Glass strength',
      materialFrostedIntensityLabel: 'Frosted strength',
      materialClearIntensityLabel: 'Transparency strength',
      wallpaperOverlayLabel: 'Wallpaper overlay',
      backgroundTypeLabel: 'Backdrop',
      backgroundTypeNone: 'None',
      backgroundTypeImage: 'Image',
      backgroundTypeVideo: 'Video',
      uploadVideo: 'Upload video',
      videoPlaybackPause: 'Pause',
      videoPlaybackPlay: 'Play',
      videoLimitsHint: 'Up to {mb} MB · {sec}s',
      imageLimitsHint: 'Up to {kb} KB',
      toastVideoWallpaperImported: 'Video wallpaper updated',
      toastVideoWallpaperSaveFailed: 'Could not save video wallpaper. Free some storage and try again.',
      toastBackgroundUpdated: 'Background updated',
      toastVideoWallpaperCleared: 'Video wallpaper cleared',
      toastVideoWallpaperUnavailable: 'Video wallpaper is unavailable',
      toastVideoWallpaperInvalidType: 'Choose a video file',
      toastVideoWallpaperTooLarge: 'Video file is too large',
      toastVideoWallpaperTooLong: 'Video is longer than {sec}s',
      toastVideoWallpaperUnreadable: 'Could not read this video',
      toastVideoWallpaperMissing: 'Video is not stored on this device — showing its poster',
      uiScaleLabel: 'UI text size',
      shortcutScaleLabel: 'Quick link icon size',
      hitokotoLabel: 'Hitokoto',
      editQuickTab: 'Edit quick tab',
      removeQuickTab: 'Remove quick tab',
      addQuickTab: 'Add quick tab',
      addLink: 'Add link',
      languageLabel: 'Language',
      languageAuto: 'Auto',
      languageEnglish: 'English',
      languageChinese: 'Chinese',
      chromeTabGroupsLabel: 'Chrome tab groups',
      toastChromeTabGroupsOn: 'Chrome tab group sync enabled',
      toastChromeTabGroupsOff: 'Chrome tab group sync disabled',
      shortcutsLabel: 'Shortcuts',
      popupShortcutsEmpty: 'No shortcuts yet.',
      popupTabsEmpty: 'No tabs to display.',
      ungroupedLabel: 'Ungrouped',
      closeTabButton: 'Close',
      popupRefreshLabel: 'Refresh popup content',
      sessionWordSingular: 'session',
      sessionWordPlural: 'sessions',
      restoreSessionButton: 'Restore',
      savedSessionSettings: 'Session settings',
      savedSessionSettingsPanel: 'Session settings panel',
      savedSessionRestoreModeLabel: 'Default open',
      savedSessionRestoreModeCurrentWindow: 'Current window',
      savedSessionRestoreModeNewWindow: 'New window',
      savedSessionNavDisplayModeLabel: 'Top nav display',
      savedSessionNavDisplayModeIcon: 'Icon',
      savedSessionNavDisplayModeName: 'Group name',
      sleepControlLabel: 'Manual sleep control',
      closeDuplicateNewTabsLabel: 'Auto-close duplicate Tab Harbors',
      autoFocusSearchLabel: 'Auto-focus search on new tab',
      chromeGroupPlaceholder: 'Loading…',
      groupCardTabsLabel: 'Merge into Chrome group',
      mergeAllGroupTitle: 'Open tabs ({count})',
      toastGroupCreated: 'Created Chrome tab group',
      toastGroupCreateFailed: 'Could not create Chrome tab group',
      quickShortcutOpenModeLabel: 'Open quick links in current tab',
      quickShortcutColsLabel: 'Quick links per row',
      quickShortcutEmptyHint: 'With no quick links, the rail shows recent visits.',
      quickShortcutColsAuto: 'Auto',
      quickShortcutCols4: '4 columns',
      quickShortcutCols5: '5 columns',
      searchEngineLabel: 'Search engine',
      searchEngineDefault: 'Browser default',
      searchEngineGoogle: 'Google',
      searchEngineBing: 'Bing',
      searchEngineBaidu: 'Baidu',
      searchEngineSogou: 'Sogou',
      searchEngineDuckDuckGo: 'DuckDuckGo',
      searchEngineBrave: 'Brave',
      searchEngineYandex: 'Yandex',
      searchEngineCustom: 'Custom',
      customSearchUrlLabel: 'Custom search URL',
      customSearchUrlHint: 'Use {query} or %s as the placeholder',
      searchPlaceholderDefault: 'Search with your default engine...',
      searchPlaceholderEngine: 'Search with {engine}...',
      searchPlaceholderCustom: 'Search with a custom engine...',
      suggestSectionTabs: 'Open tabs',
      suggestionOpenElsewhere: 'Other window',
      suggestSectionShortcuts: 'Quick links',
      suggestSectionSessions: 'Saved sessions',
      suggestSectionHistory: 'History',
      suggestHintArrows: 'Use ↑↓ to move, Enter to open',
      toastInvalidCustomSearchUrl: 'Invalid custom search URL, using browser default',
      settingsExportImport: 'Configuration backup',
      settingsExport: 'Export',
      settingsImport: 'Import',
      toastConfigExported: 'Config exported',
      toastConfigExportFailed: 'Could not export config',
      toastConfigImported: 'Imported {keys} settings',
      toastConfigImportFailed: 'Could not import config',
      sleepAllTabsButton: 'Sleep all tabs in group',
      sleepAllOpenTabsButton: 'Sleep all tabs',
      deleteSessionButton: 'Delete session',
      sessionPickerTitle: 'Choose what to save',
      sessionPickerClose: 'Close tab picker',
      sessionPickerModeLabel: 'Save mode',
      sessionPickerNewSession: 'New group',
      sessionPickerNewSessionNamePlaceholder: 'Group title (optional)',
      sessionPickerExistingSession: 'Join existing group',
      sessionPickerReplaceSession: 'Replace group',
      sessionPickerReplaceExisting: 'Replace group',
      sessionPickerTargetSessionLabel: 'Target session',
      sessionPickerNoSavedSessions: 'No saved sessions yet',
      sessionPickerAddToExisting: 'Add to session',
      sessionPickerSaveAndClose: 'Save and close',
      sessionPickerSelectedCount: '{count} selected',
      sessionPickerEmpty: 'No restorable web tabs found here (browser and extension pages are excluded).',
      sessionPickerAlsoSyncReading: 'Also add to Chrome Reading List',
      toastSessionSaved: 'Saved {count} tabs; closed {closedCount} originals',
      toastSessionTabsAdded: 'Added {count} tabs to saved session; closed {closedCount} originals; skipped {skipped} duplicates',
      toastSessionReplaced: 'Replaced group with {count} tabs; closed {closedCount} originals',
      toastNoSessionTabsSelected: 'Select at least one tab',
      toastSessionRestored: 'Restored {count} tabs',
      toastSessionRestoredWithGroupWarning: 'Restored {count} tabs; {failed} Chrome groups need attention',
      toastSessionRestoredWithGroupCreateWarning: 'Restored {count} tabs; {failed} Chrome groups could not be recreated',
      toastSessionRestoredWithGroupMetadataWarning: 'Restored {count} tabs; {failed} Chrome groups kept their tabs but need name or color attention',
      toastSessionRestoredWithGroupOrderWarning: 'Restored {count} tabs; {failed} Chrome groups may need tab order attention',
      toastSavedSessionTabRestored: 'Restored tab',
      toastSessionDeleted: 'Session deleted',
      toastSessionActionFailed: 'Could not update saved tabs',
      recentlyClosedTitle: 'Recently closed',
      recentlyClosedEmpty: 'No recently closed tabs yet.',
      deskTabReadingList: 'Watchlist',
      deskTabNotesTodos: 'Notes & Todos',
      readingListTitle: 'Watchlist',
      readingListEmpty: 'Nothing in your watchlist yet. Save open tabs or click + to add a link.',
      watchGroupsSection: 'Saved groups',
      watchWorkspacesSection: 'Workspaces',
      watchWorkspaceBadge: 'Workspace',
      workspaceSaveLabel: 'Save current window as a workspace',
      workspaceDefaultName: 'Workspace',
      workspaceEmpty: 'No tabs to save',
      toastWorkspaceSaved: 'Saved workspace · {count} tabs',
      chromeReadingSection: 'Chrome Reading List',
      watchGroupSaveCurrentBtn: 'Save open tabs to watchlist',
      watchGroupRestore: 'Restore group',
      watchGroupSyncReading: 'Add group to Chrome Reading List',
      watchTabSyncReading: 'Add to Chrome Reading List',
      watchGroupDelete: 'Delete group',
      toastWatchGroupSyncedReading: 'Added {count} tabs to Chrome Reading List',
      readingListReadSection: 'Read',
      readingListMarkRead: 'Mark as read',
      readingListMarkUnread: 'Mark as unread',
      readingListRemove: 'Remove from reading list',
      toastReadingListAdded: 'Added to reading list',
      toastReadingListRemoved: 'Removed from reading list',
      deskScratchpadLabel: 'Quick note',
      deskScratchpadPlaceholder: 'Jot down a thought, snippet, or temporary link...',
      deskScratchpadSaved: 'Saved',
      toastClosedTabsCleared: 'Recently closed cleared',
      copyButton: 'Copy',
      closeButton: 'Close',
      undoButton: 'Undo',
      toastUrlCopied: 'Link copied',
      toastNoteCopied: 'Note copied',
      localFileLabel: 'Local file',
      suggestSectionBookmarks: 'Bookmarks',
      suggestSectionRecentlyClosed: 'Recently closed',
      showRecentVisitsLabel: 'Show recent visits',
      showBookmarksLabel: 'Show bookmarks',
      shortcutsHelpTitle: 'Keyboard shortcuts',
      shortcutsHelpTooltip: 'Keyboard shortcuts (?)',
      shortcutKeySearch: 'Focus search',
      shortcutKeyNextPrevTab: 'Next / previous tab',
      shortcutKeyNextPrevGroup: 'Next / previous group ([ ] or ← →)',
      shortcutKeyOpenTab: 'Open focused tab',
      shortcutKeySelectTab: 'Toggle selection',
      shortcutKeyCopyUrl: 'Copy focused link',
      shortcutKeyCloseTab: 'Close focused tab',
      shortcutKeySleepTab: 'Sleep focused tab',
      shortcutKeyLeftDrawer: 'Recently closed drawer',
      shortcutKeyRightDrawer: 'Watchlist & notes drawer',
      shortcutKeyFocusMode: 'Minimal mode',
      shortcutKeyDismiss: 'Close panel or clear focus',
      shortcutKeyHelp: 'Show this guide',
      copyTabUrlTooltip: 'Copy URL',
      pinIndicatorLabel: 'Pinned',
      audibleIndicatorLabel: 'Playing audio',
      activeTabIndicatorLabel: 'Current tab',
    },
    'zh-CN': {
      emptyTitle: '标签页清零了。',
      emptySubtitle: '你现在很轻松。',
      greetingMorning: '早上好',
      greetingAfternoon: '下午好',
      greetingEvening: '晚上好',
      timeJustNow: '刚刚',
      timeMinAgo: '{count} 分钟前',
      timeHourAgo: '1 小时前',
      timeHoursAgo: '{count} 小时前',
      timeYesterday: '昨天',
      timeDaysAgo: '{count} 天前',
      tabsWordSingular: '个标签页',
      tabsWordPlural: '个标签页',
      groupsWordSingular: '组',
      groupsWordPlural: '组',
      openTabsSectionTitle: '当前窗口标签页',
      popupTabsViewLabel: '全部标签页',
      openTabsScopeAll: '全部标签页',
      openTabsSwitchToAllTooltip: '显示全部窗口的标签页',
      openTabsSwitchToWindowTooltip: '只看当前窗口的标签页',
      previewStatusActive: '当前标签',
      previewStatusBackground: '后台标签',
      previewStatusLoading: '加载中',
      previewStatusDiscarded: '已卸载',
      previewStatusSuspended: '已挂起',
      previewPinned: '已固定',
      previewMuted: '已静音',
      previewAudible: '正在播放声音',
      previewIncognito: '无痕窗口',
      previewUrlLabel: '网址',
      previewWindowLabel: '窗口',
      previewWindowValue: '窗口 {n}',
      previewChromeGroupLabel: '原生标签组',
      previewDuplicatesLabel: '相同网址',
      previewSameUrlValue: '{count} 个',
      previewStatusLabel: '状态',
      previewLastAccessLabel: '上次访问',
      previewUntitled: '无标题页面',
      previewBookmarkLabel: '书签',
      previewHistoryLabel: '访问记录',
      previewHistoryValue: '{count} 次 · 最近 {time}',
      previewSameSiteLabel: '同站点',
      previewSameSiteValue: '还开着 {count} 个标签',
      previewSessionLabel: '已保存会话',
      previewSessionValue: '{count} 个会话',
      previewReadingListLabel: '阅读列表',
      previewReadingListValue: '已加入',
      previewOpenerLabel: '来源页面',
      previewBadgeBookmarked: '已收藏',
      previewBadgeReadingList: '阅读列表',
      recentVisitsTitle: '最近访问',
      bookmarksTitle: '收藏夹',
      bookmarksEmpty: '这个文件夹里没有书签',
      bookmarksSearchPlaceholder: '搜索收藏夹',
      bookmarksNoResults: '没有匹配的书签',
      pinBookmark: '钉选为快捷链接',
      toastBookmarkPinned: '已钉选为快捷链接',
      toastBookmarkAlreadyPinned: '已经是快捷链接',
      toastBookmarkPinFailed: '无法添加快捷链接',
      bookmarksUntitledFolder: '未命名文件夹',
      clearBookmarkSearch: '清除搜索',
      sectionSummary: '{tabs} 个标签页，分布在 {groups} 个分组中',
      workspacePageHome: '首页',
      workspacePageSavedTabs: '已保存的标签页',
      saveSessionButton: '保存会话',
      closeAllTabsButton: '关闭全部标签页',
      emptyTabsCount: '0 个域名分组',
      promptNewGroupName: '新分组名称',
      promptRenameGroupName: '重命名分组',
      promptTodoTitle: '待办标题',
      promptTodoDetails: '待办详情（可选）',
      editTodo: '编辑待办',
      deleteTodo: '删除待办',
      todoEditorCreateTitle: '新建待办',
      todoEditorEditTitle: '编辑待办',
      todoTitleLabel: '标题',
      todoDescriptionLabel: '详情',
      todoEditorTitlePlaceholder: '接下来要处理什么？',
      todoEditorDescriptionPlaceholder: '写下补充信息、背景或下一步。',
      todoTitleRequired: '请先填写待办标题。',
      toastTodoUpdated: '待办已更新',
      toastTodoDeleted: '待办已删除',
      toastThemeUpdated: '主题已更新',
      toastThemeModeUpdated: '外观模式：{mode}',
      toastBackgroundCleared: '背景已清除',
      toastClosedExtraTabHarborTabs: '已关闭多余的 Tab Harbor 标签页',
      closeExtrasLabel: '关闭多余 {count} 个 Tab Harbor',
      toastMovedTo: '已移动到 {name}',
      toastCreatedGroup: '已创建 {name}',
      toastRenamedGroup: '已重命名为 {name}',
      toastCouldNotCreateGroup: '无法创建分组',
      toastMovedBackToOriginalGroup: '已移回原始分组',
      toastPinnedOrder: '已固定当前顺序',
      toastPinOrderOff: '已取消固定顺序',
      toastTabClosed: '标签页已关闭',
      toastRestoredToOpenTabs: '已恢复到打开标签页',
      toastClosedDuplicatesKeptOne: '已关闭重复标签页，并为每个链接保留一个',
      toastNoDuplicatesClosed: '没有关闭任何重复标签页',
      toastAllTabsClosed: '已关闭全部标签页，重新开始吧。',
      toastTabsClosedWithRemaining: '已关闭 {closedCount} 个标签页；仍有 {remainingCount} 个标签页保持打开',
      toastTabsCloseFailed: '无法关闭标签页',
      toastQuickTabRemoved: '快捷链接已移除',
      toastShortcutIconPasted: '已粘贴快捷图标',
      toastSvgIconPasted: '已粘贴 SVG 图标',
      toastClipboardNoImage: '剪贴板中没有图片或 SVG',
      toastClipboardUsePasteShortcut: '若无法直接读取剪贴板，请在编辑器中使用 Cmd/Ctrl+V',
      toastClipboardTemporaryRef: '当前剪贴板图片是临时文件引用，请改用 Cmd/Ctrl+V。',
      toastShortcutIconUpdated: '快捷图标已更新',
      toastCouldNotUseShortcutImage: '无法使用该快捷图片',
      toastCouldNotPasteShortcutImage: '无法粘贴快捷图片',
      toastQuickTabUpdated: '快捷链接已更新',
      toastQuickTabAdded: '快捷链接已添加',
      toastCouldNotSaveShortcut: '无法保存快捷链接',
      errorImageCompressionUnavailable: '图片压缩不可用',
      errorPleaseEnterValidUrl: '请输入有效 URL',
      addByUrlTitle: '通过 URL 添加',
      shortcutEditTitle: '编辑快捷链接',
      shortcutAddTitle: '添加快捷链接',
      shortcutPreviewFallbackLabel: '快捷链接',
      shortcutPreviewCustomImageIcon: '自定义图片图标',
      shortcutPreviewSvgIcon: 'SVG 图标',
      shortcutPreviewEmojiIcon: 'Emoji 图标',
      shortcutPreviewWebsiteIcon: '网站图标',
      shortcutPreviewHasCustomIcon: '自定义图标会替换站点 favicon。',
      shortcutPreviewNoCustomIcon: '上传或粘贴图片，或输入一个 emoji。',
      closedTabsFromGroup: '已关闭来自 {groupLabel} 的 {count} 个标签页',
      closedDuplicatesCount: '关闭 {count} 个重复标签页',
      duplicatesCount: '{count} 个重复标签页',
      tabsOpenBadge: '已打开 {count} 个标签页',
      tabsLabel: '标签页',
      moreCount: '+ 另外 {count} 个',
      jumpToLabel: '跳转到 {label}',
      homepagesLabel: '主页',
      moveToGroup: '移动到分组',
      renameGroup: '重命名分组',
      saveButton: '保存',
      cancelButton: '取消',
      noGroupsYet: '还没有分组',
      newGroupButton: '+ 新建分组',
      backToOriginalGroup: '移回原始分组',
      saveGroupSession: '保存分组会话',
      copyGroupLinks: '复制整组链接',
      copyGroupLinksHint: '点击复制 Markdown · 按住 Shift 复制纯链接',
      copyGroupLinksEmpty: '没有可复制的链接',
      toastGroupLinksCopiedMarkdown: '已复制 {count} 个链接（Markdown）',
      toastGroupLinksCopiedUrls: '已复制 {count} 个链接地址',
      toastCopyFailed: '复制失败',
      zenMode: '极简模式',
      zenModeOn: '已进入极简模式 · 按 F 退出',
      zenModeOff: '已退出极简模式',
      saveTabSession: '保存标签页会话',
      closeThisTab: '关闭此标签页',
      discardTab: '休眠标签页',
      toastTabDiscarded: '标签页已休眠',
      toastTabDiscardFailed: '休眠失败',
      toastTabsDiscarded: '已休眠 {count} 个标签页',
      dragReorderTab: '拖拽重排标签页',
      dragReorderTabSelect: '拖动重排；回车或空格选择',
      batchBarLabel: '所选标签页',
      batchSelectedCount: '已选 {count} 行',
      batchCloseTabs: '关闭所选',
      batchSleepTabs: '休眠所选',
      batchMergeChromeGroup: '合并为 Chrome 标签组',
      batchSaveSession: '保存会话',
      batchAppendNotes: '加入随手记',
      toastLinksAddedToNotes: '已加入 {count} 个链接到随手记',
      toastNoteSaveFailed: '无法更新随手记',
      batchClearSelection: '取消选择',
      batchCloseDuplicates: '关闭选中重复标签',
      batchMergeGroupTitle: '所选标签页 ({count})',
      toastBatchClosed: '已关闭 {count} 个标签页',
      toastBatchSleepNone: '所选标签页均为活动页',
      toastBatchClosedDuplicates: '已关闭 {count} 个重复标签页',
      toastBatchNoDuplicates: '所选标签页中没有重复',
      toastBatchMergedChromeGroup: '已将 {count} 个标签页合并为 Chrome 标签组',
      toastBatchMergedChromeGroupWithSkipped: '已将 {count} 个标签页合并为 Chrome 标签组（跳过 {skipped} 个）',
      toastBatchMergedGroupRenameFailed: '已合并 {count} 个标签页，但无法命名该组',
      toastBatchMergeNoEligible: '没有可合并的标签页',
      toastBatchMergeCleanupFailed: '已合并标签页，但无法更新已保存的分组',
      toastChromeGroupsUnavailable: '无法读取 Chrome 标签组',
      toastTabAlreadyClosed: '标签页已关闭',
      closeGroup: '关闭分组',
      pinnedOrder: '已固定顺序',
      pinOrder: '固定顺序',
      deskSettings: '桌面设置',
      deskSettingsPanel: '桌面设置面板',
      settingsTabAppearance: '外观',
      advancedSettings: '微调',
      settingsTabFeatures: '功能',
      appearanceMode: '外观模式',
      themeModeSystem: '系统',
      themeModeLight: '浅色',
      themeModeDark: '深色',
      themeModeFollowingLight: '当前跟随：浅色',
      themeModeFollowingDark: '当前跟随：深色',
      deskPalette: '桌面配色',
      deskBackdrop: '桌面背景',
      uploadImage: '上传图片',
      clearText: '清除',
      surfaceDepth: '透明度',
      colorSourceLabel: '主题色彩',
      colorSourcePreset: '预设',
      colorSourceWallpaper: '壁纸',
      wallpaperSeedHueLabel: '壁纸色相',
      wallpaperSeedHint: '上传图片或视频以提取颜色',
      materialLabel: '玻璃',
      materialDefault: '默认',
      materialFrosted: '磨砂',
      materialClear: '透明',
      materialIntensityLabel: '玻璃强度',
      materialFrostedIntensityLabel: '磨砂强度',
      materialClearIntensityLabel: '透明强度',
      wallpaperOverlayLabel: '壁纸遮罩',
      backgroundTypeLabel: '背景',
      backgroundTypeNone: '无',
      backgroundTypeImage: '图片',
      backgroundTypeVideo: '视频',
      uploadVideo: '上传视频',
      videoPlaybackPause: '暂停',
      videoPlaybackPlay: '播放',
      videoLimitsHint: '最大 {mb} MB · {sec} 秒',
      imageLimitsHint: '最大 {kb} KB',
      toastVideoWallpaperImported: '视频壁纸已更新',
      toastVideoWallpaperSaveFailed: '无法保存视频壁纸，请释放存储空间后重试。',
      toastBackgroundUpdated: '背景已更新',
      toastVideoWallpaperCleared: '视频壁纸已清除',
      toastVideoWallpaperUnavailable: '视频壁纸不可用',
      toastVideoWallpaperInvalidType: '请选择视频文件',
      toastVideoWallpaperTooLarge: '视频文件过大',
      toastVideoWallpaperTooLong: '视频时长超过 {sec} 秒',
      toastVideoWallpaperUnreadable: '无法读取该视频',
      toastVideoWallpaperMissing: '此设备上没有该视频——显示其海报',
      uiScaleLabel: '界面字号',
      shortcutScaleLabel: '快捷链接图标大小',
      hitokotoLabel: '一言',
      editQuickTab: '编辑快捷链接',
      removeQuickTab: '删除快捷链接',
      addQuickTab: '添加快捷链接',
      addLink: '添加链接',
      languageLabel: '语言',
      languageAuto: '自动',
      languageEnglish: 'English',
      languageChinese: '中文',
      chromeTabGroupsLabel: 'Chrome 标签组',
      toastChromeTabGroupsOn: '已开启 Chrome 标签组同步',
      toastChromeTabGroupsOff: '已关闭 Chrome 标签组同步',
      shortcutsLabel: '快捷方式',
      popupShortcutsEmpty: '还没有快捷方式。',
      popupTabsEmpty: '没有可显示的网页标签页。',
      ungroupedLabel: '未分组',
      closeTabButton: '关闭',
      popupRefreshLabel: '刷新弹窗内容',
      sessionWordSingular: '个会话',
      sessionWordPlural: '个会话',
      restoreSessionButton: '恢复',
      savedSessionSettings: '会话设置',
      savedSessionSettingsPanel: '会话设置面板',
      savedSessionRestoreModeLabel: '默认打开方式',
      savedSessionRestoreModeCurrentWindow: '此窗口',
      savedSessionRestoreModeNewWindow: '新窗口',
      savedSessionNavDisplayModeLabel: '顶部导航显示',
      savedSessionNavDisplayModeIcon: '图标',
      savedSessionNavDisplayModeName: '分组名称',
      sleepControlLabel: '手动休眠控制',
      closeDuplicateNewTabsLabel: '自动关闭重复 Tab Harbor',
      autoFocusSearchLabel: '新标签页自动聚焦搜索框',
      chromeGroupPlaceholder: '加载中…',
      groupCardTabsLabel: '合并为 Chrome 标签组',
      mergeAllGroupTitle: '打开的标签页 ({count})',
      toastGroupCreated: '已创建 Chrome 标签组',
      toastGroupCreateFailed: '创建 Chrome 标签组失败',
      quickShortcutOpenModeLabel: '在当前标签页打开快捷链接',
      quickShortcutColsLabel: '快捷链接每行',
      quickShortcutEmptyHint: '没有快捷链接时，右栏会显示最近访问。',
      quickShortcutColsAuto: '自动',
      quickShortcutCols4: '4 列',
      quickShortcutCols5: '5 列',
      searchEngineLabel: '搜索引擎',
      searchEngineDefault: '浏览器默认',
      searchEngineGoogle: 'Google',
      searchEngineBing: 'Bing',
      searchEngineBaidu: 'Baidu',
      searchEngineSogou: 'Sogou',
      searchEngineDuckDuckGo: 'DuckDuckGo',
      searchEngineBrave: 'Brave',
      searchEngineYandex: 'Yandex',
      searchEngineCustom: '自定义',
      customSearchUrlLabel: '自定义搜索 URL',
      customSearchUrlHint: '用 {query} 或 %s 作为占位符',
      searchPlaceholderDefault: '用默认搜索引擎搜索...',
      searchPlaceholderEngine: '用 {engine} 搜索...',
      searchPlaceholderCustom: '用自定义搜索引擎搜索...',
      suggestSectionTabs: '打开的标签页',
      suggestionOpenElsewhere: '已在其他窗口',
      suggestSectionShortcuts: '快捷链接',
      suggestSectionSessions: '已保存会话',
      suggestSectionHistory: '浏览历史',
      suggestHintArrows: '↑↓ 选择，Enter 打开',
      toastInvalidCustomSearchUrl: '自定义搜索 URL 无效，已改用浏览器默认',
      settingsExportImport: '配置备份',
      settingsExport: '导出',
      settingsImport: '导入',
      toastConfigExported: '配置已导出',
      toastConfigExportFailed: '导出配置失败',
      toastConfigImported: '已导入 {keys} 项设置',
      toastConfigImportFailed: '导入配置失败',
      sleepAllTabsButton: '休眠组内全部标签页',
      sleepAllOpenTabsButton: '休眠全部标签页',
      deleteSessionButton: '删除会话',
      sessionPickerTitle: '选择要保存的内容',
      sessionPickerClose: '关闭标签页选择器',
      sessionPickerModeLabel: '保存方式',
      sessionPickerNewSession: '新建分组',
      sessionPickerNewSessionNamePlaceholder: '分组标题（可选）',
      sessionPickerExistingSession: '加入已有分组',
      sessionPickerReplaceSession: '替换分组',
      sessionPickerReplaceExisting: '替换分组',
      sessionPickerTargetSessionLabel: '目标会话',
      sessionPickerNoSavedSessions: '还没有已保存会话',
      sessionPickerAddToExisting: '加入分组',
      sessionPickerSaveAndClose: '保存并关闭',
      sessionPickerSelectedCount: '已选择 {count} 个',
      sessionPickerEmpty: '当前没有可保存的网页标签页（浏览器内部页面和扩展页不会被纳入）。',
      sessionPickerAlsoSyncReading: '同时写入 Chrome 阅读列表',
      toastSessionSaved: '已保存 {count} 个标签页；已关闭 {closedCount} 个原标签页',
      toastSessionTabsAdded: '已加入 {count} 个标签页到已保存会话；已关闭 {closedCount} 个原标签页；跳过 {skipped} 个重复项',
      toastNoSessionTabsSelected: '请至少选择一个标签页',
      toastSessionRestored: '已恢复 {count} 个标签页',
      toastSessionRestoredWithGroupWarning: '已恢复 {count} 个标签页；{failed} 个 Chrome 分组需要检查',
      toastSessionRestoredWithGroupCreateWarning: '已恢复 {count} 个标签页；{failed} 个 Chrome 分组未能重新创建',
      toastSessionRestoredWithGroupMetadataWarning: '已恢复 {count} 个标签页；{failed} 个 Chrome 分组已保留标签，但名称或颜色需要检查',
      toastSessionRestoredWithGroupOrderWarning: '已恢复 {count} 个标签页；{failed} 个 Chrome 分组的标签顺序需要检查',
      toastSavedSessionTabRestored: '标签页已恢复',
      toastSessionDeleted: '会话已删除',
      toastSessionActionFailed: '无法更新已保存标签页',
      recentlyClosedTitle: '最近关闭',
      recentlyClosedEmpty: '暂无最近关闭的标签页。',
      deskTabReadingList: '待看列表',
      deskTabNotesTodos: '随手记 & 待办',
      readingListTitle: '待看列表',
      readingListEmpty: '待看列表还是空的，可以保存打开的标签页分组，或点右上角 + 添加链接。',
      watchGroupsSection: '已保存的待看分组',
      watchWorkspacesSection: '工作区',
      watchWorkspaceBadge: '工作区',
      workspaceSaveLabel: '将当前窗口保存为工作区',
      workspaceDefaultName: '工作区',
      workspaceEmpty: '没有可保存的标签页',
      toastWorkspaceSaved: '已保存工作区 · {count} 个标签页',
      chromeReadingSection: 'Chrome 阅读列表',
      watchGroupSaveCurrentBtn: '保存当前窗口标签到待看',
      watchGroupRestore: '恢复整组',
      watchGroupSyncReading: '整组加入 Chrome 阅读列表',
      watchTabSyncReading: '加入 Chrome 阅读列表',
      watchGroupDelete: '删除分组',
      toastWatchGroupSyncedReading: '已将 {count} 个标签加入 Chrome 阅读列表',
      readingListReadSection: '已读',
      readingListMarkRead: '标为已读',
      readingListMarkUnread: '标为未读',
      readingListRemove: '从阅读列表移除',
      toastReadingListAdded: '已加入阅读列表',
      toastReadingListRemoved: '已从阅读列表移除',
      deskScratchpadLabel: '随手记',
      deskScratchpadPlaceholder: '随手记下一段想法、摘要或临时链接...',
      deskScratchpadSaved: '已自动保存',
      toastClosedTabsCleared: '已清空最近关闭记录',
      copyButton: '复制',
      closeButton: '关闭',
      undoButton: '撤销',
      toastUrlCopied: '已复制链接',
      toastNoteCopied: '已复制随手记',
      localFileLabel: '本地文件',
      suggestSectionBookmarks: '收藏夹',
      suggestSectionRecentlyClosed: '最近关闭',
      showRecentVisitsLabel: '显示最近访问',
      showBookmarksLabel: '显示收藏夹',
      shortcutsHelpTitle: '键盘快捷键',
      shortcutsHelpTooltip: '键盘快捷键 (?)',
      shortcutKeySearch: '聚焦搜索框',
      shortcutKeyNextPrevTab: '上 / 下一个标签页',
      shortcutKeyNextPrevGroup: '上 / 下一个分组（[ ] 或 ← →）',
      shortcutKeyOpenTab: '打开当前焦点标签',
      shortcutKeySelectTab: '选中 / 取消选中',
      shortcutKeyCopyUrl: '复制当前焦点链接',
      shortcutKeyCloseTab: '关闭当前焦点标签',
      shortcutKeySleepTab: '休眠当前焦点标签',
      shortcutKeyLeftDrawer: '打开最近关闭',
      shortcutKeyRightDrawer: '打开待看与待办',
      shortcutKeyFocusMode: '极简模式',
      shortcutKeyDismiss: '关闭浮层或清除焦点',
      shortcutKeyHelp: '显示快捷键指南',
      copyTabUrlTooltip: '复制链接',
      pinIndicatorLabel: '已固定',
      audibleIndicatorLabel: '正在播放声音',
      activeTabIndicatorLabel: '当前标签页',
    },
  };

  const i18nTextMapZh = {
    'Workspace pages': '工作区页面',
    'Home': '首页',
    'Saved tabs': '已保存的标签页',
    'Save current window': '保存当前窗口',
    'Choose tabs': '选择标签页',
    'Keep a window or a handpicked set of tabs, then bring it back when the desk is ready.': '保存整个窗口或手动挑选的标签页，等工作台准备好时再恢复。',
    'Choose what to save': '选择要保存的内容',
    'Close tab picker': '关闭标签页选择器',
    'Save and close': '保存并关闭',
    'Saved sessions': '已保存的会话',
    'No saved sessions yet. Save a window when you want the memory back without losing the trail.': '还没有已保存会话。需要释放内存但不想丢失线索时，可以保存当前窗口。',
    'Right now': '此刻',
    'Search the web': '搜索网络',
    'Search with your default engine...': '用默认搜索引擎搜索...',
    'Open todos': '打开待办',
    'Todos': '待办',
    'Close right drawer': '关闭右侧抽屉',
    'Archive': '归档',
    'Clear archive': '清空归档',
    'Search todos': '搜索待办',
    'New todo': '新建待办',
    'Search todos...': '搜索待办...',
    'No tasks yet. Capture the next step when something needs a follow-up.': '还没有任务。需要后续跟进时，把下一步记在这里。',
    'Open tabs': '打开的标签页',
    'Add open tabs': '现有标签',
    'Add by URL': '输入网址',
    'Filter tabs...': '筛选标签页...',
    'Filter open tabs': '筛选打开的标签页',
    'Add selected': '添加选中项',
    'Back': '返回',
    'Edit shortcut': '编辑快捷链接',
    'Close shortcut editor': '关闭快捷链接编辑器',
    'Label': '标签',
    'Optional shortcut label': '可选的快捷链接标签',
    'Shortcut icon preview and paste target': '快捷图标预览与粘贴区域',
    'Shortcut icon source': '快捷图标来源',
    'Website': '网站',
    'Emoji': 'Emoji',
    'Image': '图片',
    'SVG code': 'SVG 代码',
    'Upload image': '上传图片',
    'Paste an image with Cmd/Ctrl+V while the editor is focused.': '编辑器聚焦时可用 Cmd/Ctrl+V 粘贴图片。',
    'Cancel': '取消',
    'Save': '保存',
    'Back to top': '返回顶部',
    'Desk settings': '桌面设置',
    'Desk settings panel': '桌面设置面板',
    'Desk palette': '桌面配色',
    'Desk backdrop': '桌面背景',
    'Clear': '清除',
    'Surface depth': '透明度',
    'Text size': '字体大小',
    'Shortcut size': '快捷链接大小',
    'Pinned order': '已固定顺序',
    'Pin order': '固定顺序',
    'Move to group': '移动到分组',
    'No groups yet': '还没有分组',
    '+ New group': '+ 新建分组',
    'Back to original group': '移回原始分组',
    'Close this tab': '关闭此标签页',
    'Close group': '关闭分组',
    'Close extras': '关闭多余标签',
    'You have': '你当前有',
    'Tab Harbor tabs open. Keep just this one?': '个 Tab Harbor 标签页已打开。仅保留当前这个？',
    'Drag to reorder tab': '拖拽重排标签页',
    'Drag to reorder todo': '拖拽重排待办',
    'Edit todo': '编辑待办',
    'Delete todo': '删除待办',
    'Delete archived todo': '删除已归档待办',
    'Archive': '归档',
    'Add link': '添加链接',
    'Add quick tab': '添加快捷链接',
    'Edit quick tab': '编辑快捷链接',
    'Remove quick tab': '删除快捷链接',
    'Sync Chrome tab groups': '同步Chrome标签组',
    'Homepages': '主页',
    'Recently closed': '最近关闭',
    'Close left drawer': '关闭左侧浮窗',
    'Search recently closed': '搜索最近关闭',
    'Filter recently closed tabs...': '筛选最近关闭的标签页...',
    'Clear history': '清空记录',
    'Reading list': '阅读列表',
    'Notes & Todos': '随手记 & 待办',
    'Add to reading list': '加入阅读列表',
    'Paste URL to save for reading...': '输入网址加入阅读列表...',
    'Reading list URL': '阅读列表网址',
    'Quick note': '随手记',
    'Bookmarks': '收藏夹',
    'Recent': '最近访问',
    'Copy': '复制',
    'Keyboard shortcuts': '键盘快捷键',
    'Keyboard shortcuts (?)': '键盘快捷键 (?)',
  };

  const localizeTextCache = new Map();

  function i18nFormat(template, vars = {}) {
    return String(template || '').replace(/\{(\w+)\}/g, (_, key) => {
      return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : `{${key}}`;
    });
  }

  function i18nT(key, vars = {}) {
    const bundle = i18nMessages[i18nLocale] || i18nMessages.en;
    const fallback = i18nMessages.en || {};
    const template = Object.prototype.hasOwnProperty.call(bundle, key)
      ? bundle[key]
      : fallback[key];
    if (template == null) return key;
    return i18nFormat(template, vars);
  }

  function i18nLocalizeText(input) {
    const text = String(input == null ? '' : input);
    if (i18nLocale !== 'zh-CN') return text;

    if (!text.trim()) return text;
    if (localizeTextCache.has(text)) return localizeTextCache.get(text);

    const leading = text.match(/^\s*/)?.[0] || '';
    const trailing = text.match(/\s*$/)?.[0] || '';
    const core = text.trim();

    let result = text;
    if (Object.prototype.hasOwnProperty.call(i18nTextMapZh, core)) {
      result = `${leading}${i18nTextMapZh[core]}${trailing}`;
    } else {
      const translated = core
        .replace(/^\+(\d+) more$/i, (_, count) => i18nT('moreCount', { count }))
        .replace(/^(\d+) tabs? open$/i, (_, count) => i18nT('tabsOpenBadge', { count }))
        .replace(/^(\d+) duplicate(?:s)?$/i, (_, count) => i18nT('duplicatesCount', { count }))
        .replace(/^Close (\d+) duplicate(?:s)?$/i, (_, count) => i18nT('closedDuplicatesCount', { count }))
        .replace(/^Created (.+)$/i, (_, rest) => `创建于 ${rest}`);

      if (translated !== core) {
        result = `${leading}${translated}${trailing}`;
      }
    }

    if (localizeTextCache.size > 600) localizeTextCache.clear();
    localizeTextCache.set(text, result);
    return result;
  }

  function i18nApplyToElement(el) {
    if (!(el instanceof HTMLElement)) return;

    if (el.dataset.i18n) {
      const translated = i18nT(el.dataset.i18n);
      if (el.textContent !== translated) {
        el.textContent = translated;
      }
    }
    if (el.dataset.i18nPlaceholder) {
      const translated = i18nT(el.dataset.i18nPlaceholder);
      if (el.getAttribute('placeholder') !== translated) {
        el.setAttribute('placeholder', translated);
      }
    }
    if (el.dataset.i18nAriaLabel) {
      const translated = i18nT(el.dataset.i18nAriaLabel);
      if (el.getAttribute('aria-label') !== translated) {
        el.setAttribute('aria-label', translated);
      }
    }
    if (el.dataset.i18nTitle) {
      const translated = i18nT(el.dataset.i18nTitle);
      if (el.getAttribute('title') !== translated) {
        el.setAttribute('title', translated);
      }
    }
    if (el.dataset.i18nTooltip) {
      const translated = i18nT(el.dataset.i18nTooltip);
      if (el.getAttribute('data-tooltip') !== translated) {
        el.setAttribute('data-tooltip', translated);
      }
    }

    const attrNames = ['aria-label', 'title', 'placeholder', 'data-tooltip'];
    attrNames.forEach(attr => {
      const current = el.getAttribute(attr);
      if (!current) return;
      const localized = i18nLocalizeText(current);
      if (localized !== current) {
        el.setAttribute(attr, localized);
      }
    });
  }

  function i18nLocalizeTextNodes(rootNode) {
    if (i18nLocale !== 'zh-CN') return;
    const root = rootNode || document.body;
    if (!root) return;

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let current = walker.nextNode();
    while (current) {
      nodes.push(current);
      current = walker.nextNode();
    }

    nodes.forEach(textNode => {
      const nextValue = i18nLocalizeText(textNode.nodeValue || '');
      if (nextValue !== textNode.nodeValue) {
        textNode.nodeValue = nextValue;
      }
    });
  }

  const I18N_ATTR_SELECTOR = '[data-i18n],[data-i18n-placeholder],[data-i18n-aria-label],[data-i18n-title],[data-i18n-tooltip], [aria-label], [title], [placeholder], [data-tooltip]';
  const I18N_OBSERVED_ATTRS = ['aria-label', 'title', 'placeholder', 'data-tooltip'];

  function i18nLocalizeSubtree(rootNode) {
    if (!rootNode) return;
    if (rootNode.nodeType === Node.TEXT_NODE) {
      if (i18nLocale === 'zh-CN') {
        const nextValue = i18nLocalizeText(rootNode.nodeValue || '');
        if (nextValue !== rootNode.nodeValue) {
          rootNode.nodeValue = nextValue;
        }
      }
      return;
    }

    if (!(rootNode instanceof HTMLElement)) return;

    i18nApplyToElement(rootNode);
    const candidates = rootNode.querySelectorAll(I18N_ATTR_SELECTOR);
    candidates.forEach(i18nApplyToElement);
    i18nLocalizeTextNodes(rootNode);
  }

  function i18nApplyDomTranslations(rootNode = document) {
    const root = rootNode && rootNode.querySelectorAll ? rootNode : document;
    if (root instanceof HTMLElement) {
      i18nApplyToElement(root);
    }
    const candidates = root.querySelectorAll
      ? root.querySelectorAll(I18N_ATTR_SELECTOR)
      : [];

    candidates.forEach(i18nApplyToElement);
    if (root instanceof HTMLElement || root === document || root === document.body) {
      i18nLocalizeTextNodes(root === document ? document.body : root);
    }

    if (document?.documentElement) {
      document.documentElement.lang = i18nLocale === 'zh-CN' ? 'zh-CN' : 'en';
    }
  }

  async function loadLanguagePreference() {
    if (!globalScope.chrome?.storage?.local?.get) {
      i18nLanguagePreference = 'auto';
      i18nLocale = resolveLocaleByPreference(i18nLanguagePreference);
      return i18nLanguagePreference;
    }

    try {
      const stored = await globalScope.chrome.storage.local.get(LANGUAGE_PREFERENCE_KEY);
      i18nLanguagePreference = normalizeLanguagePreference(stored[LANGUAGE_PREFERENCE_KEY]);
      i18nLocale = resolveLocaleByPreference(i18nLanguagePreference);
      return i18nLanguagePreference;
    } catch {
      i18nLanguagePreference = 'auto';
      i18nLocale = resolveLocaleByPreference(i18nLanguagePreference);
      return i18nLanguagePreference;
    }
  }

  async function setLanguagePreference(preference, { persist = true, reload = false } = {}) {
    i18nLanguagePreference = normalizeLanguagePreference(preference);
    i18nLocale = resolveLocaleByPreference(i18nLanguagePreference);

    if (persist && globalScope.chrome?.storage?.local?.set) {
      await globalScope.chrome.storage.local.set({
        [LANGUAGE_PREFERENCE_KEY]: i18nLanguagePreference,
      });
    }

    if (reload) {
      globalScope.location?.reload?.();
      return i18nLanguagePreference;
    }

    i18nApplyDomTranslations(document);
    return i18nLanguagePreference;
  }

  function getLanguagePreference() {
    return i18nLanguagePreference;
  }

  function shouldSkipI18nMutationNode(node) {
    if (!node) return true;
    if (node instanceof SVGElement) return true;
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el) return false;
    if (el.dataset?.confettiParticle === 'true') return true;
    if (el.id === 'tabPreviewCard' || el.id === 'groupNavFloatingTooltip') return true;
    if (el.closest?.('#tabPreviewCard, #groupNavFloatingTooltip, .is-dragging, .is-drag-ghost, .quick-shortcut-slot')) {
      return true;
    }
    return false;
  }

  function i18nObserve() {
    if (!document?.body || i18nLocale !== 'zh-CN') return;

    const pendingNodes = new Set();
    const pendingAttrTargets = new Set();
    let scheduled = false;

    const flush = () => {
      scheduled = false;
      const nodes = Array.from(pendingNodes);
      const attrTargets = Array.from(pendingAttrTargets);
      pendingNodes.clear();
      pendingAttrTargets.clear();

      attrTargets.forEach(el => {
        if (el && el.isConnected && !shouldSkipI18nMutationNode(el)) {
          i18nApplyToElement(el);
        }
      });

      nodes.forEach(node => {
        if (node && node.isConnected && !shouldSkipI18nMutationNode(node)) {
          i18nLocalizeSubtree(node);
        }
      });
    };

    const scheduleFlush = mutations => {
      for (const mutation of mutations) {
        if (mutation.type === 'childList') {
          mutation.addedNodes.forEach(node => {
            if (shouldSkipI18nMutationNode(node)) return;
            if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) {
              pendingNodes.add(node);
            }
          });
        } else if (mutation.type === 'attributes') {
          if (mutation.target instanceof HTMLElement && !shouldSkipI18nMutationNode(mutation.target)) {
            pendingAttrTargets.add(mutation.target);
          }
        } else if (mutation.type === 'characterData') {
          if (mutation.target?.nodeType === Node.TEXT_NODE && !shouldSkipI18nMutationNode(mutation.target)) {
            pendingNodes.add(mutation.target);
          }
        }
      }

      if (!pendingNodes.size && !pendingAttrTargets.size) return;
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(flush);
    };

    const observer = new MutationObserver(scheduleFlush);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: I18N_OBSERVED_ATTRS,
    });
  }

  const waitForDomReady = () => {
    if (document.readyState !== 'loading') return Promise.resolve();
    return new Promise(resolve => {
      document.addEventListener('DOMContentLoaded', resolve, { once: true });
    });
  };

  const i18nReady = (async () => {
    await loadLanguagePreference();
    await waitForDomReady();
    i18nApplyDomTranslations(document);
    i18nObserve();
  })();

  globalScope.TabHarborI18n = {
    get locale() {
      return i18nLocale;
    },
    get isZh() {
      return i18nLocale === 'zh-CN';
    },
    t: i18nT,
    localizeText: i18nLocalizeText,
    applyDomTranslations: i18nApplyDomTranslations,
    getLanguagePreference,
    setLanguagePreference,
    ready: i18nReady,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
