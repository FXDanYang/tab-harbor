# Changelog

This is a personal, non-official fork of
[Tab Harbor](https://github.com/V-IOLE-T/tab-harbor) by Han Zheng (MIT).
Version numbers below are fork versions, not upstream releases.

## 3.0.2 — 2026-12-10

### Fixed

- Keyboard navigation wraps at the ends again; long top/bottom hops use a
  capped fast scroll instead of a slow page-length glide.
- Escape leaves the search field, and returning to the window keeps the
  keyboard position instead of re-focusing search.
- Expanding "+N more" with the keyboard no longer draws a native focus ring on
  the drag handle.
- Adding or removing a quick link re-measures the bookmarks panel immediately;
  the rail no longer needs a refresh to grow or shrink.

### Changed

- Quick-link tiles are smaller (36px shell / 18px icon) and request 64px
  favicon sources, which removes the pixelated edges.
- Arrow keys switch collections; left/right centers the target group's first
  row, up/down centers the focused row.
- Holding a navigation key is capped at one move per 80ms; `F` ignores key
  repeat.
- `[`/`]` and `←`/`→` share the same collection switching path.

## 3.0.1 — 2026-12-10

### Fixed

- Arrow-key navigation no longer bounces between the top icon strip and the
  tab list on long pages. The matching circle is revealed by scrolling the
  strip horizontally; the page itself only follows the focused row.

### Changed

- Brand icon is a transparent rounded square; README screenshots refreshed.

## 3.0.0 — 2026-12-10

### Added

- Focus mode: a quiet header toggle and the `f` shortcut hide the workspace
  around the greeting, search field and quick links.
- Cross-window duplicate radar: search suggestions already open in another
  window show an "other window" badge and jump there instead of duplicating.
- Copy a group's links as a Markdown list, or as plain URLs with Shift-click.
- Send selected tabs to the scratchpad as Markdown links.
- Pin any bookmark as a quick link from the bookmarks panel.
- Workspaces: save the current window as a named workspace in the watchlist
  drawer; restoring it reuses the saved-session and Chrome-group restore path.
- Quiet fade for tabs untouched for more than a day.
- "Fine-tuning" disclosure in desk settings for low-frequency sliders.

### Changed

- Split the runtime into ordered classic-script modules
  (`bookmarks.js`, `tab-preview.js`, `recent-visits.js`, `tab-cards.js`,
  `search-suggestions-ui.js`, `session-picker.js`, `hitokoto.js`,
  `shortcuts-help.js`, `link-tools.js`). `dashboard-runtime.js` is roughly
  34% smaller than at the start of the refactor while keeping the documented
  script-load contract.
- Unified the top-nav icon entrance with the scope-switch animation, and update
  nav buttons in place so live tab patches no longer cancel a running wave.
- Bookmark rows are keyboard-activatable containers so they can host an inline
  pin action without nesting buttons.
- Local fonts, reduced-motion handling and settings copy were tightened.

### Fixed

- The nav entrance wave was interrupted by the first live tab refresh, which
  made a reload look different from a scope switch.
- Bookmark rows lost Enter/Space activation after the row markup changed.
- Removed dead CSS for the retired saved-tabs page and abandoned section.

## 2.0.0 — 2026-12-09

- Calmer entrance motion across the dashboard; unified duration and easing.
- Instant open-tabs scope switching (current window ↔ every window).
- Local bundled fonts; no external font requests.
- Accessibility and settings-reachability fixes across the new rail.
- First backup/tag baseline before the 3.0 refactor.

## Upstream

This fork starts from upstream commit `581194c` (Tab Harbor 1.1.2 era).
Upstream remains the source of the original design and most of the codebase;
see the README for attribution and the LICENSE file for the MIT terms.
