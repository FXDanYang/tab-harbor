# Tab Harbor

[English](README.md) | [简体中文](README.zh-CN.md)

> **Personal fork notice** — This is a non-official fork of
> [V-IOLE-T/tab-harbor](https://github.com/V-IOLE-T/tab-harbor), maintained by
> [@FXDanYang](https://github.com/FXDanYang). The upstream project, design and
> original code are by Han Zheng ([@V-IOLE-T](https://github.com/V-IOLE-T)) and
> contributors, released under the MIT License. The upstream README is kept
> below unchanged; see [CHANGELOG.md](CHANGELOG.md) for what this fork adds.
> Please report fork-specific issues here rather than upstream.

**A calmer Chrome new tab dashboard for open tabs, quick links, saved sessions, and lightweight todos.**

Tab Harbor turns Chrome's new tab page into a place where you can keep working. You immediately see what is already open, what should be saved for later, and what still needs your attention.

<p align="center">
  <img src="assets/readme/feature-tabs.png" alt="Tab Harbor overview" width="760">
</p>

## ✨ Core Highlights

- **Tabs are automatically organized by domain.** Tab Harbor groups open pages by domain, and moves homepage-style tabs into a dedicated `Homepages` group, so you can quickly see what you are actually working on.
- **You can still organize things around your own workflow.** When domain-based grouping is not enough, you can create manual groups, keep common quick links around, and jump back to the right section from the top icon rail.
- **Saved tabs now behave more like sessions.** You can choose what to save, add tabs to an existing saved session, restore them later, and keep the overview tidy with collapsed session groups when you do not need every tab in front of you.
- **Todos stay close, but out of the way.** The drawer lets you create, edit, delete, search, and archive todos without leaving the page.
- **It keeps getting calmer without getting heavier.** You can switch themes, toggle **Minimal mode** (`F`), tune settings under **Fine-tuning**, copy group links as Markdown, pin bookmarks to quick links, sleep inactive tabs, and clean duplicate tabs with one click, while everything still stays in `chrome.storage.local` with no backend or account.

## 🖼️ Feature Tour

<table>
  <tr>
    <td width="33.33%" valign="top">
      <strong>Unified tab management</strong><br><br>
      <img src="assets/readme/feature-tabs.png" alt="Tabs" width="100%">
    </td>
    <td width="33.33%" valign="top">
      <strong>Saved sessions</strong><br><br>
      <img src="assets/readme/feature-saved-drawer.png" alt="Saved sessions drawer" width="100%">
    </td>
    <td width="33.33%" valign="top">
      <strong>Todos and quick jumping</strong><br><br>
      <img src="assets/readme/feature-todos.png" alt="Todos" width="100%">
    </td>
  </tr>
</table>

### Unified tab management

Tab Harbor organizes tabs more like a workspace: **domain-based groups, manual groups, quick access links, one-click Markdown link export, and fast jumping from the top icon rail**. If you want to clean up the browser a bit more, you can **also remove duplicate tabs with one click** or enter **Minimal mode** (`F`) to keep only the greeting and search bar.

### Saved sessions

Pages you do not need right now can be **saved as sessions, added to an existing session, restored later, or kept collapsed for a quieter overview**.

### Todos and quick jumping

Tab Harbor also works as a tiny action layer: jot down todos, keep short descriptions, archive completed items, and jump back into the right group from the same page.

### Theme switching

When you want the page to feel more like your own workspace, you can **switch themes, tune transparency, adjust text and shortcut size, and use a custom background image**. In **Desk settings → Features** you can choose the **search engine** for the search bar (browser default, Google, Bing, Baidu, Sogou, DuckDuckGo, Brave, Yandex, or a custom URL), and whether clicking a quick link **on the new-tab page** opens it in a **new tab** or in the **current tab**; in **Desk settings → Appearance** you can fix quick links to **4 or 5 columns per row** (portrait stays automatic) so every link keeps its place.

Appearance also offers **local wallpaper colors**, adjustable seed hue, **Default/Frosted/Clear materials**, and **muted looping video backgrounds**. Videos stay in local IndexedDB; configuration backups carry only metadata and a poster, so restoring one asks you to re-upload the video. Reduced motion uses the poster. See the [wallpaper guide, limits and verification commands](docs/wallpaper-themes.md).

### Search with a head start

The search field focuses itself whenever the Tab Harbor tab comes to the front, so "new tab → type → Enter" needs no click. Once you start typing, inline suggestions appear drawn from **open tabs, quick links, bookmarks, saved sessions, and your recent history** — with a **cross-window radar** badge when a match is already open in another window. Pick an open tab to switch to it (Ctrl/Cmd-click opens a duplicate in a new tab), or pick any other suggestion to open it in a new tab. Keyboard arrows, Enter, and Escape work as expected. The panel stays quiet until you type, so the desk never shouts at you.

<table>
  <tr>
    <td><img src="assets/readme/theme-warm-neutral.png" alt="warm neutral" width="100%"></td>
    <td><img src="assets/readme/theme-soft-green.png" alt="soft green" width="100%"></td>
  </tr>
  <tr>
    <td><img src="assets/readme/theme-soft-clay.png" alt="soft clay" width="100%"></td>
    <td><img src="assets/readme/theme-custom-background.png" alt="custom background" width="100%"></td>
  </tr>
</table>

### Manual sleep control

When you want to slow a tab down without losing it, you can **sleep individual tabs or put an entire group to sleep from the workspace itself**.

### Minimal mode, side drawers & v3.0.0 additions

<table>
  <tr>
    <td width="33.33%" valign="top">
      <strong>Minimal mode (<code>F</code>)</strong><br><br>
      <img src="assets/readme/feature-minimal-mode.png" alt="Minimal mode" width="100%">
    </td>
    <td width="33.33%" valign="top">
      <strong>Left drawer · Recently closed</strong><br><br>
      <img src="assets/readme/feature-left-drawer.png" alt="Recently closed drawer" width="100%">
    </td>
    <td width="33.33%" valign="top">
      <strong>Desk settings · Fine-tuning</strong><br><br>
      <img src="assets/readme/feature-desk-settings.png" alt="Desk settings fine-tuning" width="100%">
    </td>
  </tr>
</table>

- **Minimal mode (`F`)**: Hides the tab workspace, drawers, and top navigation pills to leave only the greeting, quote, and search bar.
- **Left & right side drawers**: Quickly restore recently closed tabs/windows from the left drawer, or manage saved workspaces, reading list, and todos/notes from the right drawer.
- **Group Markdown export & notes handoff**: Copy any group's links as Markdown (or Shift-click for plain URLs), or send selected tabs straight into notes.
- **Bookmark pinning & cross-window radar**: Pin any bookmark into quick links, and see an "Other window" badge when a search result is already open elsewhere.

## 🌊 Why It Feels Different

Most new tab pages try to be a search box, a wallpaper, or a speed dial. Tab Harbor is closer to a lightweight browser control room. It keeps the messy reality of browsing visible, but turns it into something calmer and more actionable.

That also means it is intentionally lightweight. There is no backend, no sync account, and no extra app to open. It lives exactly where the browsing chaos already happens.

## ⚡ Quick Use

### Install from the Chrome Web Store

1. Open Tab Harbor in the Chrome Web Store:

   [Open Tab Harbor in the Chrome Web Store](https://chromewebstore.google.com/detail/tab-harbor/bkjihmeifgjifhkleokclpobdfnhiodf?authuser=0&hl=zh-CN)

2. Install it from the store.
3. Open a new tab in Chrome.

Due to package review, the actual version may appear a little later.

### Install with a coding agent

1. Give your coding agent this repo:

   ```text
   https://github.com/V-IOLE-T/tab-harbor
   ```

2. Ask it to install the extension.
3. Open a new tab in Chrome.

### Install manually

1. Clone this repo:

   ```bash
   git clone https://github.com/V-IOLE-T/tab-harbor.git
   ```

2. Open `chrome://extensions`
3. Turn on **Developer mode**
4. Click **Load unpacked**
5. Select the [`extension/`](extension/) folder in Chrome, or the repo root in Edge
6. Open a new tab

## 🔒 Fully Local

Tab Harbor runs entirely inside the extension. Open tabs come directly from Chrome, and saved sessions, todos, quick links, theme preferences, and layout state stay on your machine through `chrome.storage.local`.

If you publish this repo for other people, they get the code and assets, not your personal browsing data.

## 🛠️ Under the Hood

This is a Manifest V3 Chrome extension with a plain frontend stack and no build step required to use it. You can clone it, load it, and start using it without npm, without a dev server, and without standing up anything else.

## 🙏 Acknowledgements

- Tab Harbor is built on top of Zara's open-source project [tab-out](https://github.com/zarazhangrui/tab-out), which is the upstream repository and the starting point for this project.
- Thanks as well to the [Linux.do community](https://linux.do) for the ideas, feedback, and the kind of maker energy that helps projects like this keep evolving.

## 📄 License

MIT License
