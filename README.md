<div align="center">

<img src="https://github.com/diligencefrozen/DCinside-Gallery-Blocker/blob/main/docs/images/introducing-dcb.png?raw=true" alt="DCinside Gallery Blocker" width="820">

# DCinside Gallery Blocker

[Developer quick start and contributions](CONTRIBUTING.md)

**Less noise. More focus.**

A browser extension for Chrome and Firefox that helps you control what you see on DCinside.

Block unwanted galleries, posts, comments, users, keywords, images, and other distractions — without sending your personal block lists to a developer-run server.

[한국어](README.ko.md)


<p align="center">
  <a href="https://chromewebstore.google.com/detail/fnfmdbldnhadkadklplhcjcojjiaopgg">
    <img src="https://img.shields.io/badge/Chrome_Web_Store-Install-4285F4?logo=googlechrome&logoColor=white&style=for-the-badge">
  </a>
  <a href="https://addons.mozilla.org/ko/firefox/addon/dcinside-gallery-blocker/">
    <img src="https://img.shields.io/badge/Firefox_Add--ons-Install-FF7139?logo=firefoxbrowser&logoColor=white&style=for-the-badge">
  </a>
</p>

<table align="center">
  <thead>
    <tr>
      <th align="center">Browser</th>
      <th align="center">Version</th>
      <th align="center">Users</th>
      <th align="center">Rating</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center"><strong>Chrome</strong></td>
      <td align="center">
        <a href="https://chromewebstore.google.com/detail/fnfmdbldnhadkadklplhcjcojjiaopgg">
          <img src="https://img.shields.io/chrome-web-store/v/fnfmdbldnhadkadklplhcjcojjiaopgg?style=flat-square">
        </a>
      </td>
      <td align="center">
        <a href="https://chromewebstore.google.com/detail/fnfmdbldnhadkadklplhcjcojjiaopgg">
          <img src="https://img.shields.io/chrome-web-store/users/fnfmdbldnhadkadklplhcjcojjiaopgg?style=flat-square">
        </a>
      </td>
      <td align="center">
        <a href="https://chromewebstore.google.com/detail/fnfmdbldnhadkadklplhcjcojjiaopgg">
          <img src="https://img.shields.io/chrome-web-store/stars/fnfmdbldnhadkadklplhcjcojjiaopgg?style=flat-square">
        </a>
      </td>
    </tr>
    <tr>
      <td align="center"><strong>Firefox</strong></td>
      <td align="center">
        <a href="https://addons.mozilla.org/ko/firefox/addon/dcinside-gallery-blocker/">
          <img src="https://img.shields.io/amo/v/dcinside-gallery-blocker?style=flat-square">
        </a>
      </td>
      <td align="center">
        <a href="https://addons.mozilla.org/ko/firefox/addon/dcinside-gallery-blocker/">
          <img src="https://img.shields.io/amo/users/dcinside-gallery-blocker?style=flat-square">
        </a>
      </td>
      <td align="center">
        <a href="https://addons.mozilla.org/ko/firefox/addon/dcinside-gallery-blocker/">
          <img src="https://img.shields.io/amo/rating/dcinside-gallery-blocker?style=flat-square">
        </a>
      </td>
    </tr>
  </tbody>
</table>


</div>

**Preview Lite** is enabled by default. Set the hover delay in the popup or options from 0 to 500 seconds in 0.1-second steps. The default is 0.6 seconds. Delays from 0 through 5 seconds apply only the chosen hover time, with no extra gap between articles. Choosing 0 requests each article immediately. Server limits still apply. Hover over an article title to see the title, full article, photos, playable videos, vote counts and comments in a scrollable, square-cornered rectangular card (up to 680px wide, responsive to viewport width). Hover over the reply count for the same duration to see the title and comments only; move to the same article title to restore the full view from the shared complete snapshot. Use **이번만 보기** to reveal a keyword-filtered post or individual comment in the current card. The white card displays inline comments immediately and automatically appends additional comment pages to one list, with no extra button presses or pacing countdown. Comment requests start immediately after the article response and subsequent pages load sequentially without a fixed delay. For delays above 5 seconds, the card shows the remaining wait between requests. Auto-refresh pauses as soon as the Lite card opens (including its countdown), cancels an in-flight list refresh, and resumes its configured interval after closing. Moving away before the delay cancels the read; moving into the card keeps it open. A gradient countdown, loading shimmer and animated content reveal distinguish the wait, fetch and ready phases (reduced-motion settings are respected). Images load lazily; GIF-like MP4/WebM and DCCon animations keep their existing muted looping behavior, while ordinary videos show their player and load metadata in view without autoplay. DC video sources are resolved directly when possible, with an original-post link on failure rather than native player chrome. Photos and image-like GIF videos are numbered using the full-preview rules. Existing image/DCCon blocks, user and keyword rules, member IP, UID, memo and activity integration are shared with the Lite surface. Manual right-click preview uses the same target distinction: title for the full article and comments, reply count for the title and comments only, with a restrained 180 ms backdrop fade, 240 ms slide-in, and subtle loading-to-content fade. While fetching, the full preview uses a CSS-only gradient orbit, sweeping top progress track and shimmering skeleton, without imposing any additional wait. Both previews remove the hidden native video-settings hint from article HTML. Uncached Lite reads use a single article GET. Delays above 5 seconds keep at least five seconds between new article requests across tabs. HTTP 403/429/503 pauses automatic reads for two minutes at any setting. [Design and validation](docs/release-7.3.57.2026.md).

**디시 기록 가져오기** reads PC blocks and memos in the chosen browser profile and window mode. Review source counts, choose galleries and record types, then confirm the merge. A zero count distinguishes missing storage, empty lists and unreadable formats. Ambiguous identities stay on hold with a reason.

**갤러리별 차단** lets you manage member IDs, exact nicknames, two-part IP prefixes and keywords. Regular and minor boards share DC's bare gallery ID. Mini and person boards have separate scopes. Lists, articles, comments and previews use the destination gallery's rules together with global rules. OFF entries stay disabled and existing filter switches still apply. The latest import can be undone without removing manually edited gallery rules. Settings backups include these rules as a separate restore group.

A bottom-right top button handles long pages and scrollable lists and stays above refresh/floating controls. See the [original development report](docs/automatic-records-and-scroll-top.md).

Activity filtering now checks an unknown author before opening a post from a gallery list. Low-activity posts stay hidden in the list, while lookup failures offer an explicit choice to open or cancel. Previews number multiple photos and keep portrait-video controls visible. Model-based hiding shows a clear on-device AI badge, with separate basic-rule labeling and reduced-motion support. Article comment shortcuts display the current post's native total and update with AJAX changes. See the [reading UI and validation report](docs/reading-activity-and-preview-update.md).

Follow-up changes add top/comment navigation inside the preview, repair nested photo-number badges, reduce duplicate work before the first article frame, and place activity-check failures in a separate card. Native records import now explicitly selects normal/private source windows and verifies their mode. Imported private records persist in the extension's shared storage after applying. See the [follow-up validation report](docs/preview-navigation-and-private-import.md).

While enabled, the extension automatically keeps **DC's own external-link warning OFF on PC gallery pages**. This removes DC's notice before leaving its site. Browser Safe Browsing, certificate warnings and the extension's separate link protection remain unchanged. See [development evidence and limitations](docs/dc-native-records-development.md).

---

## Holidays and blocking recap

The popup counts down for seven days before New Year, Seollal, March First Movement Day, Children’s Day, National Liberation Day of Korea, Chuseok, Hangul Day, Halloween and Christmas. On each occasion, a full-window greeting plays once in whichever you open first, the popup or Options. Close it with **닫기** or Esc, or jump to the featured setting without changing its value. Preview any greeting in **기념일 · 차단 결산 → 알리미 · 모션 · 지역 설정 → 전체 화면 미리보기**. The banner still offers effect replay and the annual recap. On Christmas Day, you can pause and resume the popup snowfall.

Other holidays get a small same-day notice. The offline calendar covers national holidays in 42 countries and selected cultural events for 2026–2036, using the device’s local date. The New Year greeting updates automatically. Beyond the bundled calendar, fixed dates recur annually and Seollal and Chuseok use the browser’s Korean lunar calendar where supported.

Open **기념일 · 차단 결산** in Options for regional preferences, animation previews and a recap for any recorded year, the past year or the last seven days. Daily counts, monthly totals and annual peaks stay in local extension storage without an expiry date. Uninstalling the extension or clearing the profile can erase these counts. Existing dated records carry over. Undated totals cannot reconstruct missing years. Both system reduced motion and the settings motion switch take precedence.

## 7.3.60.2026

Open **새 기능 둘러보기** at the top right of the popup to explore new features. Toggle split preview, comment search, list search or local drafts here. Select a feature name to open its settings. On the options page, **모두 보기** opens the same directory.

Under **글꼴 · 다크모드**, turn off **설정 화면 모션** to disable transitions. The system reduced-motion preference takes priority. Other new switches start off. Expand the existing cards for list changes and search paging, split preview, comment filters, conditional rules, gallery display preferences, bookmarks and writing tools. Find favorites and device-local records under **설정 백업 · 복원**.

**주딱 파딱을 위한 도구** helps gallery owners and deputies review selections in minor, mini and person galleries when native moderation controls are present. Review targets, reason and duration before completing any action on DCInside. Gallery profiles and experimental switches live under **화면 표시 · 읽은 글**. Under **설정 백업 · 복원**, view activity and blocking statistics or opt in to polling one public gallery list per minute, even with no gallery tab open.

The split list and local search exclude pinned notices. Filter titles in the sidebar or close a tab using its own × button. Advanced search filters and saved criteria are under **상세 필터**. The writing toolbar above the editor shows the enabled draft, template, character count and image controls.

Continuous reading, prefetching, search paging, draft formatting and media controls are optional. Alt-click media for pause, DCCon details and local similarity matching. Automatic comparison requires readable pixels. A separate confirmation is required to reread an eligible cross-origin DCInside image.

Use **주딱 파딱을 위한 사유 양식** to pair a reason with a duration, for example `광고@6시간|도배@1시간`. Drag from a checkbox to select a range. Other additions include per-thread folding, a jump to the next unread reply, separate one-line and warning actions, badge order and colors, and opt-in detailed local snapshots. The image picker can keep the JPEG or PNG format while removing metadata, or rename a file without changing its bytes.

[Item-by-item review in Korean](docs/audit-7.3.60.2026.md) · [Feature guide in Korean](docs/release-7.3.60.2026.md) · [Test coverage and limitations](docs/development-7.3.60.2026.md) · [Privacy](PRIVACY.md)

## Project Snapshot

| | |
| --- | --- |
| Chrome Web Store version | **7.3.46.2026** |
| Firefox Add-ons version | **7.3.46.2026** |
| Chrome Web Store users | **1,000** |
| Chrome Web Store rating | **4.8 / 5 (28 ratings)** |
| Firefox Add-ons ratings | **No ratings yet** |
| Supported browsers | **Chrome 121+ · Firefox 140+ · Firefox for Android 142+ · Manifest V3** |
| Stack | **JavaScript · HTML · CSS** |
| Distribution | **Chrome Web Store · Firefox Add-ons** |

> Store information was checked on October 9, 2026 (KST). Chrome currently shows 1,000 users and 28 ratings; Firefox currently has no ratings and does not show a user count on its listing. Store versions are listed separately because they may diverge.

---

## Why I Built It

Current reading-related work includes enabling previews by default, adjusting comment wrapping, video playback, and text-con hiding, and adding reversible font settings.

DCinside is a fast-moving community. Even if you avoid a particular gallery, its posts, users, or links can still show up in search results, sidebars, recently visited lists, and the site's popular posts page.

I originally built this extension for a simple reason: I wanted to decide for myself what I saw while browsing.

A basic gallery blacklist worked at first, but it did not solve the whole problem. Blocking one page did not stop unwanted links, comments, users, images, or newly loaded content from appearing elsewhere.

What started as a small personal blocker gradually grew into a cross-browser extension for filtering and customizing DCinside.

> **Give users more control over what they see.**

---

## What You Can Do

The names below follow the current extension UI. Korean labels are included in backticks so the README can be matched directly to the product. The core filtering and settings code is shared between the Chrome and Firefox builds, while browser-specific execution paths can affect timing or behavior; see [How It Works](#how-it-works).

### Gallery blocking

Add a gallery by ID or URL with **Gallery Blocking (`갤러리 차단`)**, then choose a **Blocking Mode (`차단 방식`)**:

- **Smart (`스마트`)** — shows a warning first and still lets you enter when you intentionally want to.
- **Beginner (`초보`)** — shows a warning, then returns you to the previous page after the configured delay.
- **Hard (`하드`)** — uses the extension's browser-level network-blocking path to stop the gallery before it loads. The exact timing can differ by browser.

You can also add the gallery you are currently viewing with **Block Current Gallery (`현재 갤러리 차단`)**.

### Post and comment controls

You can turn the following filters on or off separately:

- **Keyword Block Mode (`키워드 차단 모드`)**
- **Keyword Hide Mode (`키워드 숨기기 모드`)** — hidden items can be reopened with **Continue Viewing (`계속 보기`)**
- **User Blocking (`사용자 차단`)** — supports UID, IP, and nickname-based entries
- **Hide Regular Comments (`일반 댓글 숨기기`)**
- **Hide Image Comments (`이미지 댓글 숨기기`)**
- **Hide DCCons (`디시콘 숨기기`)** — hides all DCCons, including image, GIF, video, and text-based DCCons.
- **Hide text-cons (`텍스트콘 숨기기`)** — hides only text-based DCCons while leaving other DCCons visible. Off by default.
- **Hide Non-member Posts and Comments (`비회원 게시물과 댓글 숨기기`)**
- **Hide GameMeca Posts/Comments (`게임메카 글/댓글 숨기기`)**
- **Hide Dory Ads (`댓글돌이 광고 숨기기`)**
- **Hide Operator Ads and Surveys (`운영자 광고, 설문 글 숨기기`)**

### Best filter and replies to blocked comments

The **Best filter (실베 필터)** hides Best posts from the galleries in your **Best block list (실베 차단 목록)**. Open the list from the popup to add a gallery address or ID. On a Best article, choose **실베 필터에 등록** beside the original-post link. On the Best list, click the small ✓ at the right of a title cell to register without opening the article. Hover or focus it with Tab to see **실베 필터에 등록**. If the source is unknown, clicking looks it up and adds the gallery only after it is identified. The filter starts off and preserves the list when paused. In User Blocking, **대댓글 처리** shows replies by default. Choose **대댓글 숨기기** to hide replies linked to a blocked parent.

### DCinside's popular posts page

DCinside has a dedicated page that collects popular and trending posts from across the site. Users can browse those posts, read the discussions, and join the comments.

**Block Popular Posts Page (`실시간베스트 차단`)** can be turned on or off separately from your own gallery block list.

### Image and DCCon controls

- **Image Blocking (`이미지 차단`)** — collapses post images and lets the user reveal them with **View Image (`이미지 보기`)**
- **Individual Image Block List (`개별 이미지 차단 목록`)**
- **Block members with little activity (`활동이 적은 회원 차단`)** — combine post count, comment count and the optional posts-to-comments ratio with AND (all selected conditions) or OR (any selected condition). Turn off the two count rules to use the ratio alone.
  - The ratio rule is off by default. A 1:1 target with ±20% tolerance matches 80–120 posts for 100 comments. Zero tolerance requires an exact match. Only this rule requires both counts to be positive and their sum to reach the configured minimum (20 by default).
  - Cached results apply immediately. New lookups prioritize the open article and preview. Enable **확인 중 잠시 숨기기** to hide unverified content for up to three seconds. Errors and request limits release the temporary hold.
- **Choose DCCons to Hide (`숨길 디시콘 선택하기`)** — supports **Block This DCCon Only (`이 디시콘만 차단`)** and **Block This Entire DCCon Group (`이 디시콘 그룹 전체 차단`)**

### Other browsing tools

- **User Notes (`이용자 메모`)**
- **Auto Refresh (`자동 새로고침`)** — defaults to 60 seconds and can be adjusted from 10 seconds to 10 minutes
- **Compact Mode (`컴팩트 모드`)**
- **Show Member ID Next to Nickname (`닉네임 옆 회원 ID 표시`)**
- **Font Settings (`글꼴 설정`)**
- **Hide Main Page Sections (`메인 페이지 영역 숨김`)**
- **Hide Gallery Page Sections (`갤러리 페이지 영역 숨김`)**
- **Hide Search Page Sections (`검색 페이지 영역 숨김`)**
- **Settings Backup/Restore (`설정 백업/복원`)**

---

## Built with Real User Feedback

I built the first version for myself. Once other people started using it, the project became less about adding features and more about maintaining software people actually relied on.

Store reviews and user feedback have directly shaped bug fixes, performance improvements, storage changes, UI changes, and new features.

The development loop became:

**Report → Reproduce → Diagnose → Fix → Release**

### Selected feedback that became releases

To keep the portfolio documentation traceable to the product, this table uses the current UI feature names and includes the exact Korean labels.

| User report or request | Product feature changed | Release |
| --- | --- | --- |
| Wanted settings and block lists saved to a file | Added **Settings Backup/Restore (`설정 백업/복원`)** | Added after the Dec. 2025 request |
| Auto-refresh interrupted long posts | Updated **Auto Refresh (`자동 새로고침`)** so it does not unexpectedly refresh while reading a post | `7.3.4.2026` |
| Blocked comments still left the author name and a blocked-comment notice visible | Updated **User Blocking (`사용자 차단`)** so blocked comments and their notice can be fully hidden | `7.3.5.2026` |
| Post rows felt too widely spaced | Added **Compact Mode (`컴팩트 모드`)** | `7.3.9.2026` |
| Right-click blocking required too many steps | Added the **Instant Right-click Block/Unblock (`우클릭 즉시 차단/해제`)** flow under **User Blocking Mode (`사용자 차단 방식`)** | `7.3.11.2026` |
| The right-click blocking prompt appeared across the whole comment area | Restricted **Instant Right-click Block/Unblock (`우클릭 즉시 차단/해제`)** to the intended author area | `7.3.12.2026` |
| Keyword blocking was too strict when users only wanted content hidden temporarily | Added **Keyword Hide Mode (`키워드 숨기기 모드`)**, with **Continue Viewing (`계속 보기`)** for reopening hidden content | `7.3.14.2026` |
| DCinside's popular posts page was blocked by default with no separate control | Added a separate **Block Popular Posts Page (`실시간베스트 차단`)** setting | `7.3.21.2026` |
| Right-click blocking returned “Could not find author information” across multiple galleries | Strengthened author lookup for **User Blocking (`사용자 차단`)**, then redesigned UID/IP block-list storage after broader testing | `7.3.22.2026` → `7.3.25.2026` |
| Users could change IPs or accounts while keeping the same nickname | Extended **User Blocking (`사용자 차단`)** with nickname matching and hiding of replies attached to blocked comments | `7.3.29.2026` |
| Memo controls made post lists too tall and author/IP information felt too spread out | Refined **User Notes (`이용자 메모`)** and tightened the author-information layout | `7.3.29.2026` |
| Image blocking sometimes appeared to do nothing | Changed **Image Blocking (`이미지 차단`)** to collapse blocked images and strengthened **Block Members with Little Activity (`활동이 적은 회원 차단`)** | `7.3.32.2026` |
| Users wanted to block one DCCon or an entire DCCon pack | Added **Choose DCCons to Hide (`숨길 디시콘 선택하기`)** with **Block This DCCon Only (`이 디시콘만 차단`)** and **Block This Entire DCCon Group (`이 디시콘 그룹 전체 차단`)** | `7.3.35.2026` |
| Unblocking a user required going back into settings | Added in-place unblocking through **Instant Right-click Block/Unblock (`우클릭 즉시 차단/해제`)** and **Blocked · Unblock (`차단됨 · 해제`)** | `7.3.36.2026` |
| Comment pages sometimes jittered and controls stopped responding | Reduced repeated full-page processing during comment updates, cutting duplicate work around **User Blocking (`사용자 차단`)**, **Image Blocking (`이미지 차단`)**, and related filters | `7.3.37.2026` |

### One bug report led to a storage redesign

One user reported that right-click blocking no longer worked in any of the galleries they tested. The extension kept returning “Could not find author information,” even after testing in regular and Incognito windows with an up-to-date browser and extension.

The first fix focused on finding author information more reliably.

Further testing showed that author lookup was only part of the problem. As block lists grew, the previous storage design could also run into browser sync-storage limits.

I kept small, frequently changed preferences in browser sync storage, moved larger UID/IP block data into local extension storage, and split the block list across **256 buckets**.

```text
Before

One growing block list
        ↓
Larger writes and storage limits become more noticeable


After

User block store
├── bucket 000
├── bucket 001
├── bucket 002
├── ...
└── bucket 255
```

Adding or removing a user now updates only the relevant bucket instead of rewriting one large list.

Moving the large block list to local storage gave it much more room to grow, while the bucketed design meant each change only had to rewrite a small part of the data.

A bug that first looked like a UI issue ended up prompting a redesign of the block-list storage layer.

### One performance report changed how page updates were handled

Another user reported occasional screen jitter, along with moments when comment input and blocking controls stopped responding.

The issue was inside the extension rather than a simple conflict with another add-on. Several filters could respond to the same comment update and repeatedly process too much of the page, increasing CPU and memory usage.

I changed the update path so filters process newly added or changed elements instead of repeatedly scanning the whole page.

The same release also addressed repeatedly recreated image-block controls and cases where comment input could be affected.

That bug changed how I think about maintenance:

> Once people depend on software, performance, compatibility, recovery, and everyday usability become part of the engineering problem.

---

## How It Works

The Chrome and Firefox builds share one Manifest V3 codebase. Each build is split across several execution contexts, each with a different job.

```mermaid
flowchart TD
    UI["Popup & Settings"]
    Storage["Extension Storage"]
    Background["Background Context"]
    Content["Content Scripts"]
    Rules["Browser Network Rules"]
    Site["DCinside"]

    UI --> Storage
    Storage --> Background
    Storage --> Content
    Background --> Rules
    Background <--> Content
    Rules --> Site
    Content --> Site
```

In this project:

- **Popup and settings pages** handle user preferences.
- **Content scripts** watch DCinside pages and hide or modify unwanted content.
- **The background context** handles browser-level jobs such as network rules, messaging, and right-click actions.
- **Extension storage** keeps settings and personal block data. The shared code uses the `chrome.*` compatibility namespace, which is also available in Firefox for these APIs.
- **Declarative Net Request** handles strict network-level gallery blocking through the browser's supported extension API.

The extension UI and filtering logic are built with plain JavaScript, HTML, and CSS. Most features need no external service.

### Browser-specific execution paths

Both builds share the popup and settings UI, DCinside content filters, extension storage, and background messaging. The integration path differs by browser:

| Chrome | Firefox |
| --- | --- |
| Chrome 121+ uses a Manifest V3 service worker and registers the complete eager content-script profile with `chrome.scripting.registerContentScripts`. | Firefox 140+ starts with the static `firefox-bootstrap.js` entrypoint, then the background context injects the Firefox profile with `scripting.executeScript`/`insertCSS`; `feature-loader.js` loads enabled optional features lazily in batches. |
| The registered profile keeps the Chromium timing used by the Chrome build. | The static bridge is designed to recover the content entrypoint after an `about:debugging` temporary-extension reload. |

These paths intentionally share the same feature code while keeping browser-specific startup and API behavior. Feature timing and some browser-specific behavior can therefore differ between the two store builds.

---

## Engineering Challenges

### Handling pages that change after they load

DCinside pages can add or modify comments, rows, images, and other elements after the initial page load.

Rescanning the entire page after every update wastes CPU time and can cause noticeable lag.

The extension combines:

- `MutationObserver`
- targeted DOM checks
- `requestAnimationFrame`
- short debounce windows
- scripts that can start at `document_start`

This lets the extension react to new content while keeping full-page rescans to a minimum.

### Blocking the same content in different places

Blocking the gallery URL alone is not enough.

The same gallery can still show up through direct links, search results, recently visited lists, sidebars, DCinside's popular posts page, and links added after the page loads.

The extension therefore handles blocking at several levels:

```text
Network request
      ↓
Page navigation
      ↓
Links and page content
      ↓
Content added later
```

Handling these layers separately also lets users choose how strict they want blocking to be.

### Making large user block lists reliable

The original storage design was fine for small block lists, but larger UID/IP lists could hit browser sync-storage limits and require increasingly large rewrites.

The current approach separates small preferences from larger block data:

- smaller settings can stay in the browser's sync area (`chrome.storage.sync` in the shared API namespace)
- larger user block data can use the browser's local extension area (`chrome.storage.local`)
- UID/IP/nickname values are normalized before storage
- block keys are hashed with FNV-1a
- records are distributed across 256 buckets
- only the affected bucket is updated when a user is added or removed

The result is a block list with much more practical headroom, without rewriting one growing array every time a user is added or removed.

### Recognizing blocked images more reliably

Image blocking uses SHA-256 fingerprints so the extension can recognize the same file even when the URL changes.

That keeps image blocking from depending on a particular image URL.

### Cross-Context Messaging

The popup, options page, content scripts, and background context all run in separate extension contexts.

Because they do not share one JavaScript runtime, they communicate through the extension messaging APIs.

```text
Popup / Options
       ↕
Extension Messaging API
       ↕
Background Context
       ↕
Extension Messaging API
       ↕
Content Scripts
```

Post previews and account lookups are routed through the background context instead of letting each content script make its own request.

The request broker restricts traffic to approved DCinside hosts, supported protocols, allowed HTTP methods, and a limited set of headers.

---

## Refactoring the Codebase

The project grew one feature at a time. That was manageable early on, but the original flat file structure became harder to work with as the codebase grew.

The current refactor groups code by responsibility:

```text
src/
├── background/
├── content/
│   ├── gallery/
│   ├── user/
│   ├── keyword/
│   ├── image/
│   ├── dccon/
│   ├── cleaner/
│   ├── appearance/
│   └── tools/
├── shared/
└── ui/
    ├── popup/
    ├── options/
    └── shared/
```

This is more than a folder cleanup.

The goal is to make features easier to change in isolation and make bugs easier to trace to the part of the extension that owns them.

---

## Privacy

DCinside Gallery Blocker does not require a separate account or a developer-operated user database.

The project does not include analytics SDKs or tracking pixels.

Most settings and personal block data stay inside the browser's extension storage. Small preferences may use browser sync (Chrome Sync or Firefox Sync), while larger data such as user blocks, notes, image records, and caches can stay in local extension storage.

Some features request information directly from approved DCinside services when needed. The developer does not run a separate backend for collecting user block lists or browsing history.

---

## Tech Stack

| Area | Technology |
| --- | --- |
| Language | JavaScript |
| Interface | HTML, CSS |
| Platforms | Chrome and Firefox extensions |
| Extension model | Manifest V3 |
| Minimum versions | Chrome 121 · Firefox 140 · Firefox for Android 142 |
| Local data | Browser Extension Storage API |
| Network blocking | Declarative Net Request |
| Background tasks | Chrome service worker · Firefox event page |
| Dynamic page handling | MutationObserver |
| Browser integration | Context Menus, Active Tab |
| Distribution | Chrome Web Store · Firefox Add-ons |

---

## Firefox for Android

On mobile DCInside boards, long-press a list entry or an author in a post or comment. Choose the current gallery or all galleries, then select an available member ID, nickname or IP prefix. Open the extension to manage blocks, keywords and activity rules. Activity checks require a visible member ID and use the same request limits as desktop. Local blocks and statistics stay in the current browser profile.

## Install

### Chrome Web Store

**[Install DCinside Gallery Blocker from the Chrome Web Store](https://chromewebstore.google.com/detail/fnfmdbldnhadkadklplhcjcojjiaopgg)**

1. Click **Add to Chrome**.
2. Open the extension from the Chrome toolbar.
3. Add the galleries or content you want to block.
4. Choose the blocking mode that fits how you browse.

### Firefox Add-ons

**[Install DCinside Gallery Blocker from Firefox Add-ons](https://addons.mozilla.org/ko/firefox/addon/dcinside-gallery-blocker/)**

1. Open the listing in Firefox and click **Add to Firefox**.
2. Review the requested permissions and click **Add**.
3. Open the extension from the Firefox toolbar.
4. Add the galleries or content you want to block, then choose a blocking mode.

The store release, startup path, and some behavior can differ between Chrome and Firefox; use the store listing for the browser you are installing.

**Smart (`스마트`)** is a good starting point if you want fewer distractions without completely locking yourself out of a gallery.

---

## Run It Locally

Clone the repository:

```bash
git clone https://github.com/diligencefrozen/DCinside-Gallery-Blocker.git
```

Then:

### Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked**.
4. Select the project folder containing `manifest.json`.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **This Firefox**, then **Load Temporary Add-on…**.
3. Select the repository's `manifest.json`.

The Firefox installation is temporary and normally lasts until Firefox restarts. The repository's static Firefox bootstrap is designed to restore the content entrypoint when a temporary add-on is reloaded.

No dependency installation or build step is required to load the checked-out extension in either browser.

To create a fresh release folder, run:

```bash
npm run package:extension
```

The distributable folder is created at `dist/DCinside-Gallery-Blocker/`.

---

## What This Project Taught Me

At first, I mostly asked whether a feature worked.

Once real users started relying on it, I had to ask different questions:

- Does a change to one feature break another?
- Do page updates trigger unnecessary repeated work that increases CPU or memory usage and causes lag or temporary UI freezes?
- Can a growing user block list exceed the limits of the current storage design?
- Do existing settings and block lists survive an update?
- Can I reproduce a user-reported bug under the same conditions and identify its cause?
- Is the visible bug only a symptom of a deeper architectural problem?
- Can the codebase keep growing without becoming harder to understand and change?

The biggest shift was moving from:

> **“Does this feature work?”**

to:

> **“Can people rely on it, and can I keep improving it safely?”**

---

<div align="center">

**Clean up DCinside. Keep what matters.**

[Chrome Web Store](https://chromewebstore.google.com/detail/fnfmdbldnhadkadklplhcjcojjiaopgg) · [Firefox Add-ons](https://addons.mozilla.org/ko/firefox/addon/dcinside-gallery-blocker/) · [한국어](README.ko.md)

</div>


## Quick Menu

The floating Quick Menu opens a horizontal icon toolbar by default, with tooltips on hover. It provides navigation, previous scroll position, search, writing, pagination and shortcuts to existing display preferences. Customize its position, layout, size, opacity, edge spacing, scope, actions and optional keyboard shortcuts in display settings. The settings page separates the active toolbar (reorder/remove) from the available navigation and extension features (add/remove). Added extension shortcuts toggle the existing global settings and preserve configured rule lists; new shortcuts are opt-in. Previous/next list-page navigation also works from article detail pages using native pagination links. The preview offers applicable content controls with independent local navigation. The last-read marker reuses existing device-local read history. The top and comments controls remain separate from the menu and return to their original presentation when it is disabled.
