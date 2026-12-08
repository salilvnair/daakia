# Daakia — Changelog

All notable changes to the Daakia API Client extension are documented here.

---

## [3.4.14] — 2026-12-07

Lock any collection, environment, history entry, scratchpad, mock server or AI
chat with a password of its own.

### Added

- **Lock…** in the right-click menu of collections and folders, environments,
  history entries and days, scratchpads and their folders, mock servers and AI
  chats. A folder or a day is one lock. The item stays open on this machine
  and opens on your other machines with your vault passphrase; wherever Git
  Sync writes it, it is encrypted, and anybody else enters the password once.
  Locked items show a lock beside their name; Change password… and Remove lock
  sit under it.
- **Locked lists:** what arrives locked shows in its panel with Unlock…. Once
  opened it stays open on that machine and on later syncs. A machine that
  cannot open an item writes it back unchanged, so it is never taken off the
  remote.

### Fixed

- A scratchpad made from the tab bar, the command palette or the new-tab key
  before Scratchpads had been opened was always "scratchpad1" in no folder. It
  now waits for the list and takes the next number in the default folder.
- Developer Tools in Settings has the same 24px margins as every other page.

---

## [3.4.13] — 2026-12-07

Every Settings page lines up with Appearance.

### Changed

- Settings pages keep a 24px margin on both sides, with cards running the full
  width between. Port forwarding's cards no longer touch the edges, and AI
  Features, the dk8s, DKGH and log pages, Code Scan, LLM Provider, Keymap, Git
  Sync, Vault, Bin, Theme, Terminal, Fields, About and Power Features match
  Appearance. Pages with tabs line their tab row up with the content.

---

## [3.4.12] — 2026-12-07

Git Sync carries the rest of what Daakia keeps, shows what a sync will send
before it goes, and can share a dk8s kit and scratchpad folders with a team.

### Added

- **Seven more things to sync:** scratchpads, settings and keymap, open tabs
  and tab groups, the dk8s kit (on by default), DkGH boards, audit choices and
  AI chats (off by default). Each card says what goes and what stays: the
  proxy and its password, responses, project folders and local ports never
  leave the machine, and credentials in open tabs are taken out.
- **Before it leaves:** Check lists what the next sync will add, change and
  remove, by group. A scratchpad, AI chat or connectivity test that looks like
  it holds a token is held back, shown by its line and a masked preview, until
  you choose Keep it out or Send it anyway.
- **Lock your private folder** with the vault passphrase. A locked vault stops
  the sync rather than writing anything in the clear.
- **When to sync:** the Sync button with a sync on start and on close (the
  default), only when you press Sync, auto sync a minute after auto-save
  settles, or every 15 minutes when something changed. The old interval
  setting becomes "after auto-save".
- **Go back to an earlier sync:** pick a sync and the groups to restore.
  Today's copy goes to the Bin first, so a restore can be undone.
- **A new machine:** lists what your remote holds, with sizes and when each
  group was last synced; tick what to bring in.
- **Team sharing beyond workspaces:** each team remote can get your dk8s kit
  (loggers and determinants, field readers, forward sets) and scratchpad
  folders you pick. A scratchpad that looks like it holds a token never goes
  to a team. "From your teams" lets you use a teammate's kit beside your own,
  or add a copy of their folder and update it when they change it.
- **What each remote gets:** a table of what your own remote and each team
  remote receive.

### Changed

- A group switched off stops being sent from this machine; what is already on
  your remote stays for your other machines.
- There is always an active environment when you have one: the one you had,
  else the last you used, else the first.
- Environments' import and export are grouped into two submenus, as in
  Collections. Global's menu keeps Edit and Export as JSON.
- History's Expand all and Collapse all sit beside its menu.
- Focus mode's Exit matches presentation mode's.
- Git Sync, Vault, Bin, Keymap and Power Features use the same page padding
  as Appearance, and Git Sync's cards run full width.

---

## [3.4.11] — 2026-12-07

Focus mode, to put every other tab out of the way, and presentation mode, to
show a request to a room.

### Added

- **Focus on a tab or a tab group.** Right-click a tab, or Alt+F (Alt+Shift+F
  for its group): the strip shows only that tab or group, with a bar saying
  how many are hidden and the way out. The sidebar, collections, history and
  the env selector stay. A tab you open, duplicate or switch to joins the
  focus; closing the last focused tab ends it. While focused, the bulk closes
  (Close Others, to the right, to the left, All) are left out, since they
  would close tabs you cannot see.
- **Presentation mode** (Alt+Shift+P, or from the tab menu): no rail, tab
  strip, sidebar or DevTools, and the request and response at 135%. A pill in
  the corner, faint until you point at it, sizes the text from 115% to 175%;
  Alt+= and Alt+- do the same.
- **Leaving either mode:** Escape, Exit on screen, or right-click anywhere.
  Escape closes an open menu or dialog first.
- **Settings → Keymap → View:** the six shortcuts, rebindable, the
  presentation text size, and "Focus also hides the sidebar" (off).

### Fixed

- Escape that closed a right-click menu also reached whatever was listening
  behind it.
- The Connectivity tab's protocol colours follow the theme.

---

## [3.4.10] — 2026-12-06

Every pod opens on its log.

### Changed

- **A pod always opens on Logs.** It used to open on whichever tab that pod
  was last left on, remembered across reloads, so a pod once left on Terminal
  opened in a shell days later. Back still returns to the tab you came from.

---

## [3.4.9] — 2026-12-06

A response viewer in the Connectivity tab you can make as tall as you need.

### Changed

- **The Connectivity response viewer can be resized.** Drag the dashed grip
  on its bottom edge to make the Body, Source or Preview anywhere from 120 to
  1,600 pixels tall. Source and Preview share the height, so switching
  between them keeps it.

---

## [3.4.8] — 2026-12-06

Connectivity tests that run in pods without Python, or from your machine when
the pod has nothing to run them with; a Connectivity tab you can read at a
glance, with responses in the code viewer; and Back walks your tabs again.

### Added

- **Connectivity runs without Python.** The test uses the first runner the
  container has: Python, then a JDK's `java` (single-file programs, no
  compile step), Perl, bash's `/dev/tcp`, then `nc`, with curl or wget,
  openssl and getent or nslookup as helpers. The result says which ran —
  "via perl + openssl + curl" — and anything the pod lacks is named before
  the test starts ("no openssl, so it can't shake hands over TLS").
- **Run from: This pod | My machine.** A pod with no runner at all can be
  tested through a port-forward from your machine, to a Service or to the pod
  itself; the switch appears by itself when the pod has nothing usable.
  Targets outside the cluster are refused, with the reason.
- **Responses in the code viewer.** An HTTP result shows a status pill, the
  size, Copy and Open in a REST tab; Body and Headers open in the read-only
  editor in the language of the Content-Type, and HTML has Source and a
  sandboxed Preview.

### Changed

- **Back walks the tabs you visited in a pod again** — Doctor, then Logs,
  then Overview — before it leaves the pod, and names the tab it goes to
  ("Back to Doctor"). All pods (Alt+Home) is still one press home.
- **The Connectivity tab is redesigned**: protocol cards grouped into Web,
  Databases and Messaging, a URL bar in the method's colour, status dots on
  every target, a verdict card in green, amber or red, and a timeline of the
  steps with their times.
- **The Quick Search download menu** has an icon, a colour and a line of
  description for every choice.

### Notes

- Through Perl, bash or `nc`, PostgreSQL and MySQL are tested without TLS,
  and the result says so; bash and `nc` wait a fixed three seconds for a
  reply. busybox wget sends only GET and POST.

---

## [3.4.7] — 2026-12-05

A Connectivity tab on every pod that can tell a database is there without
logging in, a Back that leaves the pod in one press, downloads straight from
Quick Search hits, and one Format control for every body.

### Added

- **Connectivity tab on the pod page**, next to Doctor. Targets are found for
  you: addresses in the pod's environment (named by the variable, never its
  value), every Service in the namespace, and the tests you ran before.
  Check all runs them once. Besides HTTP(S), TCP and DNS it talks to
  **PostgreSQL, MySQL/MariaDB, SQL Server, MongoDB, Redis, Kafka and
  RabbitMQ** far enough to hear the server answer — version, login method,
  primary or standalone — and never logs in. Each step (DNS, TCP, TLS,
  handshake) shows its time, and the one that failed says why. The test runs
  from inside the pod, so it goes the way the app goes. The Python tab's
  Connectivity test now opens this tab.
- **Quick Search: tick hits and download around them.** A checkbox on every
  hit and every pod; right-click a hit for 200, 500, 1,000 or 2,000 lines
  around it, a custom number of lines or minutes, or the whole log. Download…
  does the same for everything ticked, one file per pod, overlapping windows
  merged. Export writes the pods with a ticked hit.
- **All pods and "where you have been"** on the pod page: All pods (Alt+Home,
  in the Keymap under Dk8s) goes home from anywhere, and the arrow beside Back
  lists every place you came through, newest first.
- **Format | Single line | Wrap** on every body — REST, GraphQL query and
  variables, gRPC message and response, SOAP envelope and response, and the
  Send & Connect payload of WebSocket, SSE, Socket.IO and MQTT. Format and
  Single line work for JSON (templates kept), XML and GraphQL; text that will
  not parse is left alone, and says so. Wrap is one setting for every body.

### Changed

- **Back leaves the pod in one press.** Tabs inside a pod are no longer steps:
  Back used to walk Logs, Doctor, Python, Ports before it left. Coming back to
  a pod still lands on the tab you left it on.
- **Dk8s command log rows keep their size.** A command with JSON arguments
  stretched one chip across the table and squeezed Command to "kubectl…".
  Columns now have fixed widths, What and Command truncate, a click shows the
  whole command, and arguments keep their own case.

### Fixed

- **A Quick Search hit opened the Ports tab** (or whichever tab the pod was
  last on). It opens the pod's log at the hit.
- **Quick Search printed context lines twice** when two hits were close.
  Context is merged as `grep -C` merges it, each line once.
- **Recently closed listed tabs that were open**, Settings twice for example.
  A closed tab that is open again leaves the list, and nothing is listed twice.
- gRPC and WebSocket formatting choked on `{{templates}}` in a JSON body.

---

## [3.4.6] — 2026-12-05

Share a workspace with more than one team: Git Sync takes your own remote and
any number of team remotes, you tick which ones each workspace goes to, and
one sync syncs them all. And a tab list you can search, with what you closed.

### Added

- **Team remotes in Git Sync.** Beside your own remote, add a team's repo by
  its URL and branch — as many as you belong to. Each shows as a card under
  "Remotes and teams": who is on it, what you share there and what they share
  with you, when it last synced, and the error if it did not. Connect, Edit
  and Leave on each; leaving deletes the local copy and takes your shared
  workspaces off it.
- **Choose where a workspace is shared.** Share on a workspace opens a dialog
  with a box per remote and how many people are on it. Tick one team, several,
  your own remote, or none; it says what changes on the next sync and how many
  people will see it read-only. The button then reads "Shared with Platform
  team", or "Shared with 2 teams".
- **Sync all.** Sync now syncs your own remote and every team remote in turn,
  and says how many of them synced; a remote that fails does
  not stop the others. A team remote gets your profile and the workspaces
  shared to it — never your private ones.
- **Teammates grouped by team** in the workspace menu once you share with
  more than one, and a chip on each of your workspaces naming where it goes.
- **Search the tab list.** The tab list menu opens with a search box that
  matches names, URLs and methods, and shows each tab with its protocol, its
  host and when it was last in front. Tabs in a group are listed under the group.
- **Recently closed** in the tab list: click one to reopen it. Both sections
  fold, and the list can be walked with the arrow keys.
- **Group tabs by protocol** and **Manage workspaces** at the top of the tab
  list.

### Changed

- A workspace shared before this release keeps going to your own remote, as
  it did.

---

## [3.4.5] — 2026-11-21

Headers bulk edit that finishes your lines like a URL bar, Add all that adds
all, a connectivity test that can POST or just open a port, and a pod file
search that walks with the pod's own python.

### Added

- **Suggestions in headers bulk edit**, like the URL bar: type a header and
  whole `Key: value` lines appear under the caret, your own headers from open
  tabs and saved requests first, then the common ones. After the colon it
  offers values for that header. Arrows to move, Enter or Tab to take one,
  Escape to close, Ctrl+Space to ask again. In REST, GraphQL and SOAP headers
  and a collection's headers.
- **Leave bulk edit with Ctrl+Enter or a click outside the table**; the text
  goes back into rows. Ctrl+Enter in the box does not send the request. The
  combo is "Bulk edit: done, back to rows" in Settings → Keymap.
- **Connectivity test: any method, headers and a body.** POST, PUT, PATCH,
  DELETE, HEAD and OPTIONS as well as GET; headers with the same suggestions;
  a JSON body without a Content-Type is sent as application/json. The answer
  shows the first 4 KB of the response. A box skips the certificate check for
  an internal https service.
- **Connectivity test: TCP connection** to host:port, for a database, a broker
  or a cache — anything that does not speak HTTP. A URL such as
  `redis://cache:6379` works too. Optionally shakes hands over TLS and shows
  the version, cipher and certificate.
- **Connectivity test: DNS lookup** — every address the pod's own resolver
  gives for a name.
- **Show in its folder** on a pod file search hit: the Explorer opens the
  folder it lives in with the file selected.

### Changed

- **Pod file search walks with the pod's own python** when it has one, and
  with `find` when it does not. One process tests names as it walks instead of
  starting `ls` for every hit — about six times faster on a search with
  thousands of hits — and network and FUSE volumes (Azure Files, blobfuse)
  are left out unless the search starts inside one. The results say which
  volumes were left out, and how many entries were walked in how long. Quick
  Search's Files box searches the same way.
- **Suggested headers** from AI are a panel of rows — the header, its value
  and why — with Add all and a close button. It closes itself once everything
  is added.

### Fixed

- **Add all on suggested headers added only one.** Each header was written
  over the rows as they were before the click, so only the last survived. All
  are now added in one go, in REST, GraphQL, SOAP and gRPC, and a header
  already present gets the suggested value instead of a duplicate row.
- The suggestions strip left its close mark behind, alone, after everything
  in it had been added.

---

## [3.4.4] — 2026-11-18

Tab groups, a tab bar that copes with a hundred tabs, Ctrl+N that makes
another of whatever is in front, filters in both imports, and a shortcut for
nearly everything.

### Added

- **Tab groups**, as Chrome and Edge have them. A group is a coloured chip in
  front of its tabs, which carry its colour along their bottom edge. Click
  the chip to fold the group to the chip and a count. Double-click,
  right-click or F2 opens a panel for its name, its colour (eight, or any
  from the colour picker) and New tab in group, Collapse, Ungroup and Close
  group. Add a tab to a new or existing group from its right-click menu, or
  right-click the empty strip or + for New tab group. Drag tabs in and out,
  or drag a whole group by its chip.
- **Group tabs by protocol, host or collection** in one click, from a tab's
  menu, the strip's menu or the command palette. A tab opened later joins its
  matching group by itself. Groups are saved with each workspace's tabs.
- **A list of every tab** (Alt+L, or the count beside the arrows): recently
  used first, then each group, then recently closed. Type to search names and
  URLs.
- **Reopen closed tab** (Alt+Shift+T, or from the list). The last 20 closed
  tabs are kept, unsaved changes included.
- **Hover card** on a request tab: its full URL, last status and time,
  environment and collection.
- **Filters in Scan code and Import from Swagger URL**: a search box, a chip
  per method with counts, and Check all / Uncheck all for what the filter
  shows.
- **Shortcuts for the rest of the app**, every one rebindable in Settings →
  Keymap: New scratchpad (Alt+N, with the type to make chosen beside it, JSON
  unless changed), New collection, Duplicate tab, Next and Previous tab,
  Close other tabs, Workspace, Settings, Environments, History, Scratchpads,
  Scan code, Daakia AI, Mock servers, the wiki, and folding the group in
  front.
- **Clear all** on a stack of two or more notifications, with how many there
  are.
- Command palette: Group tabs by protocol, host or collection, Ungroup all,
  Reopen closed tab and Search all tabs.

### Changed

- **Ctrl+N opens another of whatever is in front**: a REST tab on REST, a
  GraphQL tab on GraphQL, SSE on SSE, and on a scratchpad a new scratchpad of
  the same type. It used to make a request in the last protocol used whatever
  was in front.
- **The tab strip scrolls instead of squeezing.** Tabs stop at 120px wide;
  full-height arrows sit at the ends while it overflows, and holding one keeps
  scrolling. The wheel scrolls sideways, the edge with more fades, and the tab
  in front always scrolls into view. + stays right after the last tab and
  holds at the edge once the strip is full.
- Pinned tabs show only their icon. Middle-click closes a tab, and
  double-clicking the empty strip opens one.

---

## [3.4.3] — 2026-11-16

New collections named where they will appear, folders that drag anywhere
without a question, select and delete in every tree, and the green tick on
every copy button.

### Added

- **Select and delete**, in the More menu of every protocol's collections and
  of the scratchpads. Rows get a checkbox in the tree's colour; a ticked folder
  carries everything inside it. Collections go to the Bin; scratchpads, which
  have no Bin, say so before they go.
- **Delete all scratchpads**, in the scratchpads' More menu. The default folder
  stays, empty, for new scratchpads to go to.
- **Scratchpad folders drag** into other folders and out to the top level.

### Changed

- **New collection, folder and request are named in the tree**, in a row
  where they will appear, instead of a popup. Enter or clicking away creates
  it; Escape leaves nothing behind. The row stays until the item exists, and a
  create that goes unanswered comes back with the name still in it.
- **Dragging a folder asks nothing.** It drops into another folder directly,
  never into itself or one of its own subfolders, and a strip shown while it
  moves takes it out to the top level.
- **The workspace page's New collection** picks a protocol from a row of chips
  instead of a dialog, and each protocol row has its own add button.
- **Folder icons take the tree's colour**: each protocol's own in its
  collections, violet in the scratchpads.
- **Delete items in menus are red, icon and all.**
- **Every copy button turns into the green tick** when it copies — the
  scratchpad's, GraphQL subscription events, the terminal's copy screen, cookie
  Export, the Git Sync ID, the WebSocket connect payload and the response
  headers' Copy all, which had a toast or nothing.

### Fixed

- The Overview's New collection and New environment quick actions open what
  they say. They switched tabs and did nothing else.

---

## [3.4.2] — 2026-11-15

Scan code and the Swagger URL import as one wizard that ends in the same
place, the folder open in VS Code found for you, Ask AI on GPT-5 and the
o-series, and sharing a workspace one click away.

### Added

- **Save to, at the end of both imports.** Pick the workspace, then a new
  collection or a collection or folder you already have. A Swagger import into
  an existing collection arrives as a folder carrying the auth and variables,
  which its requests inherit.
- **Arrange a scan before it is written.** Drag requests between folders, nest
  and rename folders, group by source file, path or flat, and name requests by
  method name or method and path. How Daakia knows stays beside the request
  you click.
- **The folder open in VS Code**, filled in when Scan code for requests opens,
  and every open folder (and the workspace's own) offered as one click.
- **Share with team in the workspace Quick actions**, filled in while the
  workspace is shared; click again to stop sharing.

### Changed

- **Scan code for requests and Import from Swagger URL are one wizard**: steps
  along the top, the same buttons, the same folder tree and the same last step.
- The workspace settings menu is wider, so each line reads on one line.

### Fixed

- **Ask AI on GPT-5 and the o-series.** OpenAI's reasoning models refuse
  `max_tokens` and a temperature. Daakia sends `max_completion_tokens`, and
  leaves `temperature` and `top_p` out for those models. An Azure deployment
  with a name of its own is retried once without what the server refused, and
  remembered.
- Scanning into an existing folder no longer moves that folder to the top of
  the collection tree.
- A header row's name suggestions are no longer cut off by the dialog they are
  in — the Swagger import's header table sliced them in half at its footer.

---

## [3.4.1] — 2026-11-15

Import from a Swagger URL, scratchpads for JSON, XML, YAML, SQL and text, Ask
AI for scripts, fonts and sizes you choose, Bruno collections that import
whole, and shortcuts and Ctrl+V that work in VS Code.

### Added

- **Import from a Swagger / OpenAPI URL** (Import → Swagger / OpenAPI URL).
  Paste a spec URL, or the Swagger UI, springdoc or ReDoc page in front of it,
  and Daakia finds the spec behind the page. https anywhere, plain http on this
  machine, and a header for a private spec. Nothing is created until the last
  of four steps:
  - **Organize** — group by tag, path or flat; name requests by summary,
    operationId or method and path; untick what you don't want; drag requests
    and folders where they belong, and rename or add folders.
  - **Variables** — an environment per server, `{{baseUrl}}` in every URL,
    each auth scheme reading a secret variable (`{{apiKey}}`,
    `{{accessToken}}`…), and shared path parameters as collection variables.
    The scheme most requests use goes on the collection.
  - **Review**, then create. JSON bodies are built from the spec's examples.
- **Scripts can use `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder` and
  `structuredClone`** without `require()`. A token request's form body is
  `new URLSearchParams({...}).toString()`. `fetch` and timers stay out:
  `dk.sendRequest` is the way out of a script.

- **Scratchpads.** JSON, XML, YAML, SQL and text in the same Monaco editor as
  the rest of Daakia, saved as you type — there is no Save button. The icon
  under MCP opens the last one, or makes `scratchpad1.json`. They are kept in
  `daakia.db` across every workspace, like themes.
- **The Scratchpads panel** keeps them in folders, like Collections. New
  scratchpads go to the default folder unless made from a folder's own menu;
  drag one onto another folder, or use Move to. Deleting a folder moves its
  scratchpads to the default folder instead of deleting them; deleting the
  default folder deletes what is in it and keeps the folder, after asking. A
  deleted scratchpad can be undone for a few seconds. Search looks through
  names and contents. Inside each folder they are grouped by when they were
  last edited, the way History is: Today, Yesterday, this month's days,
  earlier months and years.
- **Deleting a scratchpad keeps you in Scratchpads.** Another open scratchpad
  comes to the front; with none, the tab becomes an empty home with New and
  Undo. With none left at all, the Scratchpads button opens that home instead
  of making a new `scratchpad1`.
- **Ask AI in the Scripts tab.** Describe a script — an Azure AD token,
  HMAC signing, saving an id for the next request, response tests — or paste a
  Postman or Bruno one, and it is written with Daakia's script API. Each part
  is marked pre-request or post-response and injects into that script.
  Variables are sent by name only, never their values. The prompt is
  "Script Ask AI" in the Prompt Library.
- **Scratchpad tabs** rename on a double-click and take the usual Close
  Others / Right / Left / All; Format tidies JSON and XML, and a scratchpad can
  change type without losing its text.
- **Scratchpads in the command palette:** type `json`, `xml`, `yml`, `sql` or
  `txt` for New JSON scratchpad and the rest, and for every scratchpad that
  matches.
- **Settings → Appearance**, under Theme.
  - **Editor:** font, size, line height and ligatures for every code editor —
    request and response bodies, scripts, scratchpads, GraphQL, the AI tools —
    with a live preview. Size can also stay each editor's own.
  - **Interface fonts:** the font for menus, labels and panels, and the
    monospace font for URLs, paths and headers outside an editor.
  - **Sizes:** each part of the window scales on its own, 70–160%: the
    protocol rail, the tab bar, the side panel, its icons, the main area,
    menus and dialogs. Text, icons and spacing scale together.
- **Bruno YAML collections.** What the Bruno VS Code extension saves —
  `opencollection.yml`, `folder.yml` and a `.yml` per request — imports in
  full: folders in `seq` order, headers, query params, bodies, bearer / basic /
  API-key auth, scripts and `environments/*.yml`. Secrets come across without
  their values. `.bru` collections import as before, from the same
  Import → Bruno, and a folder can mix the two.
- **Picking any Bruno file in the Import dialog** — a `.bru` or `.yml`
  request, `bruno.json` or `opencollection.yml` — brings in the whole
  collection it belongs to. `.bru` files can be picked there now.
- **An import report.** Every import from a file or URL writes its format,
  counts and notes to DevTools → Console and logs `collection.import` to the
  audit trail. A file Daakia does not recognise says which formats were tried
  and what its top-level keys were.

### Changed

- **Import and Export open three rows tall.** Import: Swagger / OpenAPI URL,
  From a file, With AI. Export, in the panel header and on a collection:
  Collection, OpenAPI 3.1, API docs.
- **Toasts look like Daakia's menus,** with the colour in the icon and a timer
  line along the bottom. Hovering pauses them, older ones stack behind the
  newest and fan out on hover, the same message counts up ("×3") instead of
  repeating, and errors stay until dismissed.
- **Scratchpads have their own icon:** a spiral-bound pad.
- **Ask AI stops a pre-request script with `throw`,** which keeps the request
  from going out, never with `return`, which does not.
- **A new REST request starts with a JSON body** and opens on the Body tab
  instead of Params.
- **The command palette is Ctrl+Win+K** (Ctrl+Cmd+K on macOS).
- **The + after the tabs opens a menu:** a new request in the protocol you
  are in, first, then a new scratchpad of any type. Ctrl+N still opens a
  request straight away.
- **No browser right-click menu** anywhere in Daakia, inside VS Code included:
  a right-click shows Daakia's own menu or nothing.
- **Read-only workspaces:** the Import menu shows a short "Read only" tag in
  place of the paragraph under each item, and a locked item's submenu is
  locked too.

### Fixed

- **A collection's variables, headers and auth reach its subfolders.** They
  were read only from the folder a request sits in, so an OpenAPI import —
  `{{baseUrl}}` and the API key on the collection, requests in tag folders —
  sent `{{baseUrl}}` unresolved and no key. Now each folder sees the whole
  chain, the nearest winning; scripts still run only where they are set.
- **The script editor marked working code as errors:** a top-level `await` or
  `return` (scripts run inside an async function), and `require()` of
  `crypto`, `buffer`, `url`, `querystring`, `path` and `util`. `require('fs')`
  is still marked, since scripts cannot load it.
- **History's Name it and Why? did nothing.** The button showed Naming… or
  Asking… and the card stayed as it was: neither read the model's answer the
  way it arrives, and a failed request was dropped without a word. Both show
  the answer now, and a failure says why (no model configured, for one).
- **The editor's find box:** the close button sat 3px above the arrows and,
  with Replace open, dropped between the two rows; its tooltip flickered while
  the pointer moved over it and was cut off at the editor's right edge.
- **A Bruno JSON export was refused** as "Not a valid Postman Collection v2.1
  file". It imports as Bruno now, and a request the export left empty
  (`partial`) is read from its file when that is still on disk.
- **Ctrl+V did nothing in the URL bar and header values inside VS Code** —
  right-click Paste worked. The 3.4.0 fix held only in the browser build.
- **Every shortcut ran twice in VS Code.** Ctrl+N opened two tabs, Ctrl+W
  closed two, Ctrl+Shift+I opened the import dialog twice: the webview handled
  the key, and the extension's keybinding for it sent the same action back.
- **Anything → Daakia wrote `dk.global`**, which scripts do not have, for
  Postman and Bruno globals. It writes `dk.globals` now, and
  `pm.collectionVariables` becomes `dk.collectionVariables`.
- **Red menu items** such as Delete folder showed an arrow, not the hand
  cursor, and one that was turned off still looked clickable.
- **`.bru` collections:** form-urlencoded bodies were sent in a mode the
  executor did not know, and `folder.bru` was imported as a request.
- **The Import shared flyout closed** while the pointer crossed to it.

---

## [3.4.0] — 2026-10-31

Finding things in a pod, and the reported rough edges: a file search that finds
what `find /` finds, split panes that keep streaming, downloads that work and
ask where they go, and a REST backlog of small wrongs.

### Added

- **Explorer → Files: "Filter this folder."** The listing narrows as you type
  and the match is marked, like the Logs tab's filter — plain text or `/regex/`,
  symlink targets included, "N of M entries". With nothing matching it offers
  Search the whole pod.
- **Explorer → Search: Whole pod | This folder, Files | Folders | Both, match
  case**, and the recent searches Quick Search keeps. A folder hit opens the
  folder.
- **Pod table sorts by column** — ascending, descending, then back to the usual
  order. Remembered.
- **History's suggestion card can be hidden for a while:** Hide until Daakia
  reopens, Hide for today, Hide for 7 days, beside Do not suggest this. Secret
  warnings still show.
- **Hover or click the URL bar to see the resolved URL** for a moment.

### Changed

- **File search streams.** Hits show as `find` prints them, and Stop keeps what
  was found; there is no 30-second give-up. A plain name is matched inside
  `find`, as `find -name` does, instead of statting every file in the pod;
  `/proc`, `/sys` and `/dev` are skipped; any depth by default. A bare word now
  matches file names, not the whole path — use a regex such as `^/config/` for
  that.
- **Explorer downloads ask where to save** — a Save dialog for a file, a folder
  picker for a folder. They went to a temp folder without asking.
- **Timeline and Network log show the URL that was sent**, variables resolved.
- **Show code adds Content-Type** when the request sets none, as the send does.
- The URL bar's history list stays shut after Send until the URL is edited.
- The refresh icon turns clockwise, the way it spins.

### Fixed

- **Split panes stopped streaming** when you pressed Escape, went Back, opened
  another pod or toggled Following — and still said they were live.
- **Download on the search results page failed** for every choice but On
  screen (`--tail=undefined`). Split panes and downloaded-log tabs had a
  Download button wired to nothing; a downloaded-log tab now saves a copy of
  the whole file. Every download says where it went, or why it did not.
- **A read's first 200 lines could land after newer ones**, and after "ended",
  while the log's format was being worked out.
- **Ctrl+V did nothing in the URL bar and header values** inside VS Code.
- **Pre-flight warned about URLs that were fine:** `{{baseUrl}}/users` as
  missing a protocol, `{{id}}` as a stray brace, a URL in the query as a double
  slash, and a missing Content-Type that Daakia sends anyway.
- **Show code left out JSON bodies.**
- **The AI chat's pod picker** looked like a column of checkbox emoji.
- **`.env` was packaged** into the extension.

---

## [3.3.0] — 2026-10-05

dk8s learns to read a log: what a line names, which logger wrote it, what ran
around it, and how to reach the pod — with a Daakia AI that can ask the cluster
itself.

Most of this release is about the step after finding a line. A search hit now
knows its thread, logger and MDC, and every one of those is something to
follow across pods, chart, or count. A pod's port can be on this machine in a
click, a Python script can run inside the container, and the AI tab can search
the logs and run read-only kubectl on its own.

### Added — Reading a log

- **Open logs** downloads a pod's whole log — the live log and, where an
  archive path covers the pod, its rotated files, stitched in time order — into
  a tab that pages from disk. Every Logs-tab feature works on it; filters run
  over the whole file, and the pane says "Searching" until the first matches
  arrive. The file is deleted when the tab closes. Size cap in Settings → DK8S →
  Logs → Downloads, 1 GB by default.
- **Payloads read as their sentence.** A line carrying JSON, XML, key-value or
  YAML shows its message with a chip for the payload; each opens as a tree, pretty
  or raw, with Expand all, Copy and Open in a tab. A config dump printed across
  continuation lines is joined back into one event. Secrets are masked.
- **Stack traces put your frames first.** With your packages stated, a folded
  trace says "24 frames · 3 of yours" and lists yours first when opened.
- **Ctrl+F** finds in the log without filtering anything away — n of N, case,
  regex, matches marked in the gutter.
- **Select lines** by their numbers (Shift+click to extend) and copy them with
  their time and level. Every row offers Copy line and a link to itself.
- **Following pauses.** Pause holds the screen still while the stream keeps
  running; Resume lets in what arrived ("Resume · 311 new"). Following lets go
  only when you scroll up, and turning it off reads the last N lines without
  blanking the screen.
- **Errors…** on a pod's right-click menu: the last 10, 30 or 60 minutes, or a
  range, filtered to ERROR. Several pods open as a split.
- **The ribbon is honest.** Each block shows the share its levels have, counted
  by events, so a mostly-INFO log no longer draws solid red. Its hover card stays
  inside its own pane.

### Added — Search

- **Hits know their thread, logger and MDC**, read with each pod's own log
  format. Click a hit and the rail lists what it names, each with how many lines
  and pods carry it: Follow, Add as column, Copy; a timing gets Chart it and
  Only when ≥ N.
- **Follow** turns a value into a condition and reads every searched pod again
  around the line you came from. Conditions stack, switch off and drop; "+
  condition" offers the fields the lines carry and their values with counts.
- **Window** reads every line from every searched pod in the minutes around a
  hit and counts what ran, using your determinants. No AI — counting, on your
  machine.
- **Live or archive.** The results page says where the hits came from, each row
  is tagged `live` or `archive` (the file on hover), and the left rail filters by
  source with a count for each. Follow and Window opened from an archived line
  read the archive too.
- **The results page narrows like a log**: several pods at once, a logger that
  toggles, rail counts that follow the filters, and Reset filters. A regex or
  case-sensitive search carries into the filter. Download offers "On screen"
  first.
- **Searches run side by side** — a Follow or a Window no longer throws away the
  result it came from.

### Added — Loggers, patterns and determinants

- **The Loggers tab is a catalogue**: every logger with its level, source,
  events in the last two hours, patterns and when it was last seen — including
  the ones that never fired here.
- **Add loggers** from a project folder (logback, log4j2, application-<profile>
  logging.level, classes with a logger), from the pod (logback.xml and
  Actuator), or pasted.
- **Add patterns** by pasting the logger call, scanning the repository,
  learning from the log or writing one by hand — tested against the last two
  hours before it is added.
- **Marked patterns** tint their lines in the Logs tab, with a map down the
  right edge, Only marked, and a facet per hole: split the log by orderId without
  a log format.
- **Determinants** — a named pattern with a summary, a scope and an off switch —
  answer "what ran" in the Summary panel and in Window. Settings → DK8S →
  Determinants has the list and a builder.
- **Settings → DK8S → Fields** shows how a line becomes fields, sets the order
  Follow correlates by, and adds a field the readers did not find.
- Loggers, determinants and custom fields **travel with a shared workspace**.
  A teammate's are listed as theirs: answered like yours, switched off for you
  alone, or copied.
- **Change a logger's level** on the running app while a forward reaches its
  Actuator — put back on its own after a set time, and confirmed first on
  production.

### Added — Ask the log

- **A question over the log, answered with its lines.** The answer cites the
  lines it used, in order, each a click from the Logs tab. The scope comes from
  the question — "last 100 lines", "since 09:30", "since the last restart" — and
  what the buffer does not hold is fetched first.
- At most 2,000 lines go to the AI unless you allow more; a bigger scope keeps
  the lines that name what you asked about, and a bar says what was sent.
- A question you keep asking can be saved as a check.

### Added — Port forwarding

- **A pod's port on this machine.** The pod's Ports tab lists its declared ports
  and the Services that route to it; Forward starts `kubectl port-forward`, bound
  to 127.0.0.1.
- **Forwards that stay up**: reconnect with backoff on the same local port,
  follow the workload across rollouts, forward a Service, every replica on its
  own port, saved sets shared with the workspace.
- **Use the forward from Daakia**: a new REST, GraphQL, WebSocket or gRPC request
  on it, bind it to an environment variable that follows the port, import its
  OpenAPI, call Actuator, attach a debugger, or copy it as a .env line, a JDBC URL
  or a psql/redis-cli command.
- **Production asks first** — a confirmation, a PROD tag and a one-hour stop —
  and the Load Tester, the Bulk URL Tester and the collection runner refuse a
  production forward unless you allow it for that run.
- A port-forward Daakia AI suggests opens the forward dialog for you to review;
  the chat never starts one.

### Added — Python in a pod

- **A Python tab** beside Terminal and Doctor: a script library synced with Git
  Sync, Run with the container's own python3, and Debug through pdb with
  breakpoints, stepping, variables, watches and a call stack.
- **The container checks the script** — syntax errors, imports it cannot
  satisfy, attributes a module lacks — and offers completion and hover docs from
  what is really installed. AI ghost text as you type, and Ask AI for a change.
- **A Scripts screen** runs one script on several pods and compares the
  outputs.
- **A connectivity test** from inside the container: DNS, TCP and HTTP reported
  separately, so a failure says where.

### Added — Daakia AI

- **The AI tab, rebuilt**: conversations saved and reopened from a History-style
  rail, a model per tab, a "/" prompt palette, Stop and Retry, and each
  conversation in its own tab if you like.
- **It can ask the cluster**: search the watched pods' logs and archives, run
  read-only kubectl pinned to the watched context, and answer from Daakia's own
  manual. Anything that would change the cluster comes back as a proposal and
  never runs.
- **Pick which pods a question searches**, and every step an answer took — a
  command, a search, a look in the manual — shows as a row with its reason.
- **Run a suggested kubectl** from the answer, through the same read-only guard.

### Added — Wiki

- dk8s pages for Port Forwarding (with every state a forward can be in and its
  safety guards), Loggers & Fields, and Reading a Log.

### Changed

- **Settings → DK8S → Logs is a branch**: General, Downloads, Log Formats,
  Archive, Fields and Determinants.
- **The Logs toolbar** is one row when it fits; the filter takes the free width
  and holds its match count.
- **Back walks the way you came** — a pod's tab, another pod, the search results,
  a conversation — instead of always returning to the pod grid.
- **The pod grid** has All | Pod | CronJob, Pod by default and remembered. A
  refresh draws each card as its own skeleton.
- **Every copy** shows a green tick that draws itself, in place of "Copied!".
- **Log rows are numbered by their line in the read**, so a read of the last 200
  ends at 200 even with a folded stack trace.
- **Every Prompt Library entry** has a system prompt, a user prompt and where it
  is used.
- **dui 1.0.15 → 1.0.17**: nested side-nav menus, and dropdowns that stay inside
  a popover.

### Fixed

- **Archive search read every timestamp as a file name.** A context line with a
  colon in it showed unrelated lines as hits and counted thousands of files.
- **Escape closed the pod behind a menu.** It now goes to the menu, dialog or
  field it was pressed in.
- **Filter By in split panes** asked whichever pane mounted last.
- **Removing a field chip** on the results page and in split panes did nothing.
- **A long Daakia AI conversation froze the page**; one listener per app now.
- **Light theme**: every dk8s colour has a light value, and text on warning and
  error fills is readable.
- **Big reads** land whole instead of redrawing batch by batch, and typing a
  filter over a big buffer no longer freezes.
- **Ctrl+V pasted twice** in the pod search; copy buttons claimed success when the
  write failed.

---

## [3.2.0] — 2026-09-22

Working with other people: a Git Sync that cannot conflict, workspaces you can
share, a proxy that holds inside VS Code, and a database two Daakias can open at
once.

Forty-six changes. Most of them are about what happens when there is more than
one of something — two people syncing to one repository, two windows on one
database, a teammate's workspace next to yours, a proxy between you and
everything — and about History finally answering the questions people have of
it.

### Added — Sharing

- **Git Sync gives each person a folder.** Every install has a sync id and a
  name — git's global `user.name`, or the OS user — and writes only
  `users/<id>/`. Two people syncing at the same moment never edit the same file,
  so there is nothing for git to conflict on. The old layout failed the first
  time two people sent requests between syncs, and then failed identically on
  every retry.
- **Private by default.** Only you import your own folder (on your other
  machines, linked by pasting the same sync id). Because anyone who can clone
  the repository can read it, history leaves with credentials redacted —
  Authorization and cookie headers, auth-tab values, secret variables,
  `?api_key=` — and environments with secret values redacted.
- **Share a workspace with your team.** ⚙ → Share with team publishes its
  collections and environments; history never goes. Teammates see it in their
  switcher under your name.
- **Open a teammate's workspace read-only.** It follows their changes on every
  sync. You can send its requests — they fill your history — and fill in the
  secrets that arrive blank; you cannot change its collections or overview.
  When they stop sharing, it leaves your switcher.
- **Import shared** makes an editable workspace of your own instead: a dialog
  lists the collections and environments, all ticked, with a name defaulting to
  "<name> (by <who>)".
- **One editable flag per area** — overview, collections, environments,
  history — decides what a workspace lets you change. Edit controls are
  disabled with the reason, never hidden, and the host refuses the edit anyway.
- **A switch to hide teammates' workspaces** from the menu, in Settings → Git
  Sync, alongside who you are, your sync id, and who else is in the repository.

### Added — History

- **Filter history by anything in the request.** A panel laid out like the
  request editor, with live facets (method, status, protocol, auth type, in a
  collection, when) and conditions for everything else — headers, JSON paths,
  body text, scripts, response bodies (always searched). Conditions group into
  ALL OF / ANY OF boxes as deep as needed, `1 and (2 or 3)`, with one AND/OR
  switch on every gap. The filter round-trips as a query string.
- **Save what you keep sending.** Five sends, in no collection: a card offers to
  save it, with a name read off the path.
- **Secret sweep.** A secret found in a query string, a response body or an
  ordinary header. String comparison, no model; the card names the variable,
  never the value.
- **First failing run.** For an endpoint that is still failing, the last good
  run and the first bad one, diffed.

### Added — Requests and variables

- **`{{` suggests everything, in every field** — your variables first, then
  `{{$dynamic}}` values, then template helpers with signatures — and every value
  field draws them as coloured tokens, Monaco bodies included.
- **Dynamic values and helpers work on requests you send**, not only in mocks:
  `{{$randomUUID}}` in a header is a UUID on the wire, and
  `{{jsonPath request.body '$.orderId'}}` reads the outgoing request.
- **A wiki page and a Scripts snippet category** for dynamic values, generated
  from the lists the app uses.

### Added — Themes

- **Custom app palettes**, the way the terminal already had them: thirteen seed
  colours, the rest derived.
- **One builder** for app and terminal palettes, with a preview and a contrast
  check; start from the current theme, from a file, or copy a card.
- **Drag to reorder palettes.**
- **Palettes live in the database**, so Git Sync carries them.

### Changed

- **Git Sync's settings live in Daakia's database** instead of VS Code's
  workspace settings. They were tied to whichever folder was open — with none
  open, saving failed — and the browser build could not read them. Existing
  values are carried over on first run; the nine `daakia.gitSync.*` entries are
  gone from `settings.json`.
- **A sync no longer rebases.** It fetches, resets Daakia's own clone to the
  remote, writes your folder and pushes, retrying if someone pushed first.
- **History keeps 2,000 entries by default.** Anyone who had saved any setting
  was still on the old 500; that stored default is raised once.
- **Deleting history goes to the Bin in the browser build too**, as it always
  did in VS Code.
- **Scripts: one pipeline for REST, GraphQL, SOAP and gRPC**, breakpoints
  included.
- **dk8s asks the cluster once.** Opening a pod fired 51 kubectl calls. Lookups
  several features need are now made once and shared, nothing runs inside the
  container just to read a log (the ten `kubectl exec` probes wait for the
  screen that needs them), and the pod list is fetched with a template about
  fifty times smaller than `-o json`. The cluster settings moved to the Cluster
  page.
- **dui 1.0.14 → 1.0.15:** URL suggestions that work mid-edit, and a colour
  picker whose swatch fills its square.

### Fixed

- **A proxy set in Daakia was ignored inside VS Code.** VS Code's
  `http.proxySupport: override` replaced Daakia's tunnel with its own
  connection, which went direct; firewalls answered "proxy required" while
  `curl -x` worked. Daakia now opens the tunnel itself for REST, GraphQL, SOAP
  and SSE. A proxied request also honours SSL verification off, and a 407 says
  whether the proxy wants credentials or refused them.
- **The database could be overwritten with a stale or half-written copy.**
  Saves wrote in place (the file was caught at 0 bytes mid-save), and the
  extension and the browser build each wrote their own in-memory copy over the
  other's. Saves are atomic now; a process that sees another write reloads; a
  change it must set aside is kept as `daakia.db.conflict-<time>`. The dev
  server saves before it restarts.
- **Restoring from the Bin put things in whichever workspace was open.** It now
  restores to the workspace they came from.
- **Workspace tab counts went stale** after deleting, sending or saving; they
  follow the data now. Delete dialogs say what they delete, which workspace, and
  that it goes to the Bin — they claimed "permanently" and "all history".
- **Switching workspace left other protocols' history and collections on
  screen.** Only REST's were reloaded; AI's 110 entries showed in every
  workspace.
- **Git Sync's first sync failed** on a machine with no global git identity, and
  against an empty remote; environments and themes did not refresh after a
  sync; the browser build had no Git Sync at all.
- **A variable a pre-request script sets reaches the same request** — the first
  run sent `{{token}}` unresolved.
- **SOAP and gRPC scripts never ran.** Both offered a Scripts tab and saved it;
  neither handler called it.
- **Prettify did nothing** for a JSON body in raw mode, and now formats around
  `{{templates}}`. A template in a JSON body is no longer flagged as an error.
- **Clicking a `{{` suggestion did nothing** — only Enter worked.
- **The History filter closed itself** when you used its own dropdowns.
- **The Token field** grew to three times the width of the select beside it.

---

## [3.1.1] — 2026-09-17

dk8s stops guessing: it says what it ran, finds what a pod still holds, and
notices when it has been talking to nobody.

Forty-seven changes, almost all of them dk8s. The shape of the release is
three questions the tool could not previously answer — *where is that line*,
*which pods are these*, and *is what I am looking at still true*.

### Added — Search

- **Search what a pod still holds, not just its tail.** `Search Everywhere`
  runs `grep -rn` inside the container, over the log directory the pod
  actually mounts, so a line written this morning and rotated out of
  `kubectl logs` is still found. A 30,000-line archive with the match at line
  four comes back with it.
- **Search a volume where it lives.** Configured log paths are paths *inside
  the pod*, checked against a pod you name — not host paths guessed from a
  mount table.
- **A result is a page, not a dialog.** It is the log view: the same filter
  box, level chips, field rail, stack folding, wrap, line numbers and Analyze,
  reading a result instead of a stream.
- **Download a result by time and by how much of it you want.** The window
  opens on the span the hits actually cover, and ±100 through ±10,000 lines of
  surrounding log is a choice — with the dialog saying when that means reading
  the cluster again rather than writing what is on screen.
- **Keep what is around a logger.** Find a logger and the lines it sits
  between come with it, and a window can be bounded at both ends.

### Added — Logs

- **Follow several pods at once, side by side.** Two to four panes, each a
  complete log view with its own filter, tail and Following. Side by side,
  stacked, or a grid — changeable while they are open, with a draggable
  divider on every boundary and both axes in a grid.
- **A link to a pod, and to one line of its log.** Right-click a line, Copy
  link, send it: the recipient lands on that pod with that line highlighted.
  It carries the pod's address, the moment the line was written and enough of
  its text to recognise it — never a line number, because `kubectl logs` is a
  moving window over a file that rotates.
- **How many lines, and how far the context reaches, are settings** —
  Settings → DK8S → Logs — rather than numbers baked into the view.

### Added — Pods

- **Filter by cluster, namespace and app**, as well as by type. Each facet
  counts against what the others already allow, so a number says what picking
  it would actually leave. Chips say what is in force, and each removes only
  itself.
- **Every row says what kind of thing it is** — DEPLOYMENT, CRONJOB, NODE —
  in both the cards and the table.
- **A CronJob run is badged as one, and hidden by default.** Finished runs
  stopped counting as pods that need attention.
- **Starring stars the app, not the pod**, so a star survives a rollout.
- **A long press starts a selection, and Escape ends one.**

### Added — Commands

- **Command Config** decides which kinds of call the Commands tab lists.
- **The audit says how long each call took**, grouped by verb with a median, a
  worst case and a total — which is how `top pods` was found to be 324 of 494
  calls in one session.

### Changed — Speed

- **A log opens with one kubectl call instead of three.**
- **The pod grid paints from the cheap list first** — the table a terminal is
  fast at — and fills in from the full one when it lands.
- **A watch no longer fetches every pod list twice.** `--watch` replays the
  entire current state before it starts watching; `--watch-only` does not.
  Measured on four pods: 23,372 bytes replayed against 0.
- **CPU and memory are asked for, not polled.** `live` keeps them current when
  you want that, stops when the panel is not in front, and backs off while the
  numbers stand still.

### Fixed — dk8s

- **A watch that had gone deaf is found and restarted.** A `kubectl get
  --watch` can be alive and receiving nothing — a slept laptop, a dropped VPN
  — and nothing on screen said so. The cluster is now asked, cheaply, and what
  it says is compared against what the watch has delivered.
- **A watch that was talking to a page that had gone.** A webview reload does
  not restart the host, so a watch kept posting into the channel of the page
  that started it: one replayed snapshot, then silence, while Refresh ran a
  perfectly good `kubectl get pods` whose answer went nowhere.
- **Refresh ends.** It said "refreshing" until a snapshot arrived and cleared
  nowhere else, so a failed list left the word on screen forever.
- **A cluster's namespaces sit together** instead of interleaving with another
  cluster's by name.
- **Closing a split down to one pod opens that pod properly**, with its
  Overview, Terminal, Doctor and Explorer, rather than leaving it in a pane.
- **An export says where it went** before the notice goes away.
- **A metrics poll is no longer reported as a command you ran.**
- **The context ladder stops where the lines do.**
- **A menu icon has a colour unless the row is disabled** — grey is what an
  unusable row looks like, so a usable one must not wear it.

### Fixed — Everywhere

- **Ctrl+V pastes again.** Copy and Cut always worked; paste did nothing, in
  every field in the app — a URL bar, a JSON body, a script, a header value.
  Right-click → Paste worked the whole time, which is what made it confusing
  to report.

  A VS Code webview routinely denies the `clipboard-read` permission, so the
  browser never turns Ctrl+V into a paste event: nothing fires, silently, and
  it is indistinguishable from an empty clipboard. Copy and Cut push text out,
  which needs no permission, which is why only one direction was broken.

  The keystroke now takes the same route the right-click menu already took —
  it asks the extension host, which has no such restriction — and inserts at
  the caret. Native fields, contenteditable fields and Monaco all handled.

### Fixed — dkgh

- **A bar chart's count stays inside its card.** The stacked track was sized
  as a share of the whole row rather than of the space left in it, so the
  longest row in each card pushed its number past the border.

### Changed — Dependencies

- `@salilvnair/dui` 1.0.13 — a select menu that stays inside a short window,
  and a list short enough to fit that no longer grows a scrollbar.

---

## [3.1.0] — 2026-09-15

Point daakia at a repository and it reads the routes out of the source.

The rest of the release is dk8s telling you what it actually did — which
commands it ran, why a cluster was refused, how long it is willing to wait —
and one environment selector that finally agrees with itself.

### Added — Code Scan

- **Build a collection from your code.** Collections panel → ⋮ → "Scan code
  for requests…", give it a folder, and every route declared in it comes back
  as a request. Spring Boot, Express, Hapi.js, Next.js, FastAPI and Flask, out
  of the box. Nothing is written until you have read the list.
- **It says how it knows.** Every field of every request is marked: read from
  the source and where, resolved through something (a custom annotation, a
  mounted router, an `include_router` prefix), taken from an example, or
  generated to satisfy a constraint. A generated body says which validation
  annotation produced each value. There is no field it will not account for.
- **Your own annotations are followed.** `@TestClientApiController` that is
  `@RestController` underneath resolves through four levels, `@AliasFor`
  renames are honoured, and the path comes out the same as Spring's.
- **The base URL is the one the service runs on** — its port and its
  `server.servlet.context-path`, from the profile you picked. Profiles are
  chosen, not merged, because they disagree on purpose.
- **An environment arrives with the collection**, holding `{{baseUrl}}`.
  Without it the collection points at nothing, which is the state the first
  version of this shipped in.
- **One folder per source file**, matching the groups the review screen showed
  you. They used to be written flat.
- **Endpoints nobody came for are listed but unticked** — `/internal`,
  `/actuator`, `/admin`. They are real, so they are never hidden.
- **Two handlers on one path are told apart** by whatever distinguishes them —
  a `consumes`, a `produces`, a `params=` condition — instead of one silently
  replacing the other.
- **What it could not resolve, it says so about**, with the file, the line and
  the expression, rather than inventing a path.

### Added — Code Scan, the second time

- **Re-scanning a collection you have worked in.** Every request gets one of
  five outcomes — added, updated, conflict, orphaned, unchanged — and you see
  all of them before anything is written. Matched on method and path, so
  renaming a request does not orphan it.
- **Your edits are never overwritten silently.** A request the code changed
  *and* you had edited is a conflict, shown with what differs; yours is kept
  unless you take theirs. A request only the code changed is updated quietly,
  because there is nothing to lose.
- **Nothing is ever deleted.** A route that was removed and a file that was
  moved look identical from here, so an orphan is marked and left.
- **An update stays the same request** — same id, same folder — so anything
  you had open, starred or referenced still points at it.

### Added — Settings

- **Code Scan**, under Advanced: the file cap, folder names to skip on top of
  the ones always skipped, which parsers to run, and what the review screen
  arrives with ticked. It leads with what a scan does — opens files, runs
  nothing, installs nothing, sends nothing anywhere — because that is what you
  want to know before pointing it at a repository you have just cloned.

### Added — dk8s

- **An Access tab in the explorer**, with one list of what you can and cannot
  do in a namespace instead of the same question answered three different ways
  in three places. It says which check produced each answer.

### Fixed — dk8s

- **Every command dk8s runs is written down**, including the ones that were
  refused — a refusal used to be silent, which made a permissions problem look
  like a bug.
- **A command card appears when the command starts**, not when it finishes, so
  a long wait shows what it is waiting on rather than nothing at all.
- **A cluster nobody is on stopped answering for one you are.** Contextless
  commands were exempt from the cluster filter, so `config view` could surface
  under a cluster it had nothing to do with.
- **The 25-second verdict is yours to set.** A slow cluster was being called
  broken on a timeout nobody chose; the wait is one field with its unit inside
  it, in Settings → DK8S → Cluster.
- **How far back the Commands tab reads** is configurable, and the audit keeps
  everything either way.

### Fixed — environments

- **The toolbar shows the environment that is actually active.** It fell back
  to whichever one sorted first, so a tab could say `Default` while the right
  panel said something else — and the two controls now agree with each other.

### Changed

- `@salilvnair/dui` 1.0.11 — a stepper can hold its own maximum, and a loading
  state can be told how wide its message should be.

---

## [3.0.3] — 2026-09-13

A day spent on everything that was telling you the wrong thing while it
worked. Nothing here is a new surface; all of it is a screen that was lying,
a control that did not do what it said, or an answer that never reached the
issue it was written for.

### Fixed — the AI calls
- **A refused connection says which port refused it.** "The model did not
  answer" was drawn whenever a socket was refused before a request had been
  written to it — so the one screen that could not be checked was also the one
  making the most confident wrong statement.
- **A follow-up stopped erasing the evidence it was asking about.** The echoed
  evidence came back empty and was written over the real one, because `??`
  does not catch `''`. "Show what was sent · 1 line" was that same empty
  string, on screen.
- **The audit keeps the whole exchange** — the full request, the full
  response, the headers and the metadata — instead of a truncated echo, for
  AI calls and every other call it records.

### Fixed — dk8s
- **Quick Search remembers what it ran and the pods it ran over.** The history
  moved into the search box as suggestions, one click restores the query and
  re-picks the pods that still exist, and Logs and Files keep separate lists —
  a file search no longer buries the log search you want back. Clear all sits
  on the heading.
- **The namespace picker no longer says a cluster is empty while it is still
  being read.**
- **Pressing Watch keeps you on the pods.** A cluster list that arrived late
  reset the stage and dragged you back to the namespace picker about fifteen
  seconds in.
- **The AI panel scrolls.** Its cards were being squashed to fit — a flex item
  with `overflow: hidden` has a minimum size of zero — so nothing ever
  overflowed and there was nothing for a scrollbar to do.
- **Every question and answer folds on its own**, the question carries who
  asked it and the answer says what answered.
- **Every wait that owns a panel** — kubectl, namespaces, pods, retries — is
  the same size and says what it is waiting for.
- The follow-up box is a box, not a capsule.

### Fixed — dkgh
- **A comment's `#14` is a link**, opens inside dkgh, and survives the
  composer: it used to be escaped on the way to GitHub and quietly stop
  linking.
- **One Generate button** that generates, says it is working while it works,
  and stops offering to do again what it has just done — until the title or
  the description changes.
- **Every field you filled is actually filed.** The composer ran its whole
  screen on the *proposed* template — the sidebar's fields, the AI step, what
  "required" meant — while the body was assembled from `templateFile`, which
  nothing in the composer ever set. Template answers were shown, counted,
  filled in by the AI, and then dropped: the issue went to GitHub as the
  description and nothing else.

### Added — dkgh
- **The proposal is reviewed field by field.** Every field the template
  declares gets a row — what the model proposed, what it refused to guess at
  and why, and what it never mentioned — each saying whose value it holds and
  each editable in place. Take all takes every proposal still going spare and
  never overwrites something you wrote.
- **A screenshot goes in the field you paste it into.** Ctrl+V, drop or choose
  into Evidence, Steps to Reproduce or any other written field, and it is
  written under that heading rather than in a pile at the bottom.

### Added — Settings
- **About** — which version you are on, what is new in it, and what came
  before, with an ⓘ under the gear in the rail that opens it.
- **dk8s and dkgh can be taken off the toolbar**, each from its own General
  page, for anyone who only wants the API client.

### Changed
- **One chip, in fifty switchable styles**, with its padding and its text
  centring fixed; `recessed` is the default and has a light and a dark
  variant.
- Light mode stopped drawing a box around every tab strip.

---

## [3.0.2] — 2026-09-13

Five things that were quietly wrong.

**The editor tab has its icon back.** It pointed at a file in `media/`, which
3.0.0 started excluding from the package so the README's GIFs would stop
shipping inside the extension. The path stayed valid in the repository and
dangled once installed.

**dk8s no longer offers clusters you deleted.** A context picked once and later
removed from your kubeconfig was remembered forever and queried on every
refresh, producing an error about a cluster you may not remember adding. Saved
namespaces are checked too, but only against a cluster that actually answered —
one that is unreachable has said nothing, and forgetting a watch because a VPN
was down would throw away something you set up on purpose.

**Nothing in dk8s spins forever.** "Loading namespaces" and "Loading pods" were
drawn whenever a list was empty, so a cluster that had already refused looked
identical to one still being asked. Both now say which it is, and offer
somewhere to go. Silence gets its own answer after twenty-five seconds, because
a reply that never arrives is a state too.

**Closing a tab is remembered.** The workspace snapshot was written two seconds
after a change, and closing the panel inside that window took the pending save
with it — so tabs you had closed came back. Which tabs exist is now saved the
moment it changes.

**Builds are reproducible.** The design system was resolved through a path on
one machine rather than from the registry. Nothing shipped differently; it
simply could not be rebuilt anywhere else.

---

## [3.0.1] — 2026-09-12

The listing, rewritten so the extension can be found.

### Changed
- **Named and described as what it is** — a REST and HTTP client for VS Code —
  with the protocols, the Kubernetes dashboard and the GitHub board said in the
  words people search the Marketplace for.
- **The README rebuilt** around what each surface actually does, rather than a
  feature list.

No code changed in this release.

---

## [3.0.0] — 2026-09-12

Two surfaces that are not an API client at all.

**dk8s** puts Kubernetes in the editor — pods, structured logs, a real
terminal in the container, a file explorer, search across every watched pod —
and **Doctor**, which reads a heap dump, a thread dump or a flight recording
and tells you what is wrong with the process that produced it.

**dkgh** puts one repository's issues there too — a board in four shapes,
saved views, a team view, charts, and a write path that files, edits, labels
and closes through the official `gh` CLI, so your GitHub credential stays in
the OS keychain and never reaches Daakia.

Around them: **Workspaces**, so collections, environments and history belong
to a project rather than to the app; an in-app **wiki and tour**; the
**Power Features** shelf wired to real requests; an audit trail behind every
AI call; and per-request execution settings, the operating system's proxy,
and four features that had been written months ago and were never reachable
from the UI.

The major bump is for the shape of the app, not a break in the file formats —
collections, environments and mock configs from 2.x load unchanged.

![Dk8s and DkGH](https://raw.githubusercontent.com/salilvnair/daakia/main/media/daakia-dk8s-dkgh-3.0.gif)

### Added — dk8s: Kubernetes, without leaving the editor
- **Pods, watched live** — contexts, namespaces and pod grids with status,
  restarts and age; starred deployments stay at the top and the tab opens on
  them
- **Logs with structure** — a configurable format turns raw lines into
  fields, and a panel down the left of the log says how the events divide
  across them: threads, loggers, and any MDC key the application logged
  (`tenant`, `orderId`). Click a value to include it, again to exclude it,
  again to clear; the magnifier beside it asks the pod's whole log rather
  than the buffer
- **A real terminal in the pod** — a PTY over the Kubernetes exec API
  carrying your own kubeconfig, so no port is opened and no credential
  leaves your machine. Themes are configurable (import, export, generate
  with AI, six at a time), and every theme carries a dark and a light
  variant with a preview toggle
- **An Explorer beside it** — the container's filesystem, with folder sizes,
  downloads that can be stopped and retried, and "open a shell here" from
  any path or search hit
- **Search across pods** — text or regex over files and logs in every
  watched pod, with force-stop that actually kills the child processes
  rather than setting a flag
- **Doctor** — open a `.hprof`, a thread dump or a `.jfr` and get a verdict:
  dominators and retained sizes, leak suspects, deadlocks and contention,
  CPU hot spots with self and total kept apart, blocking and allocation
  profiles. The AI can ask for another view and drill, rather than being
  handed one summary
- **dk8s as MCP tools**, deliberately read-only
- Redaction runs over everything that reaches a model, and now catches
  dotted property names — `spring.datasource.password=…` used to get through

### Added — dkgh: the issue tracker, in the editor
- **One repository's board, in four shapes** — cards, a table, columns by
  status, and a roadmap over time. The same filter renders as all four, so
  changing the question does not mean rebuilding the view
- **Saved views** — "All open", "Stale & unowned", "My plate", "This sprint",
  "Closed this week", and your own. Each carries its count, and a shared link
  says what it drops rather than silently narrowing
- **A team view** — who is carrying what, unassigned first on purpose,
  because that is the row a lead needs
- **One issue in full, over the board** — a sheet rather than a navigation,
  with comments, a close reason, labels, relations, and the rail edits the
  way github.com does them
- **Insights** — open issues over time, where they are by module split by
  environment, how long they sit, and who is carrying what; plus your own
  charts, pinned, and a comparison against the period before
- **Repository** — where the chips come from: issue templates imported, a
  field map that moves between repositories, and label sets taken from
  somewhere else
- **Export** — a real `.xlsx`, a PDF that reads as a status mail, a
  repository's whole history, and a scheduled export that runs every Friday
- **Filing** — a composer with the metadata beside it, generate-with-AI, and
  screenshot upload; creation runs as a sequence with duplicate detection and
  retry
- **Through the official `gh` CLI**, never a token in the extension: scopes,
  hosts and accounts are read from it, every command is disclosed before it
  runs, and a confirm screen is built so it cannot describe an action other
  than the one about to happen

### Added — Workspaces
- **Collections, environments and history belong to a workspace**, across
  every protocol, so two projects stop sharing one drawer
- Open, import and export a workspace; the rail says which one you are in
- What you collapsed stays collapsed, and the badges count everything rather
  than the first page

### Added — A wiki, and a tour
- **Documentation inside the extension**, including a Daakia Tour that walks
  the whole app, with a way to keep its screens fresh rather than letting
  them rot
- Help links from settings and the sidebar reach the page they name

### Added — Power features, and AI you can audit
- **The Load Tester sends real requests**, the **Bulk URL Tester** reports
  what the server actually said, and the **Request Interceptor** has a proxy
  behind it — three tools that had a UI and no engine
- **Every AI feature has a switch, and the switch stops the call** — not the
  rendering of the result, the call itself
- **Every AI call has a name, a screen and one door**, and leaves an audit
  entry — including the ones that fail
- **Schema Diff and anomaly detection**, and **Compare with clipboard** from
  the right-click menu of anything holding data
- **Translate: anything → Daakia**, with the source tool detected rather than
  asked for
- **Monitors run**, and a rule can be edited after it is written

### Added — Requests, settings and proxy
- **Per-request and per-collection execution settings** — timeout,
  redirects, SSL verification, encoding and proxy, each inheriting from the
  level above and showing where its value came from. Testing one endpoint
  with a self-signed cert no longer means flipping a global switch and
  remembering to flip it back
- **The operating system's proxy is honoured**, including PAC and WPAD
- **An audit trail for every protocol** — REST, GraphQL, SOAP, gRPC and the
  realtime protocols as sessions, recording the whole request rather than
  method and URL
- **Keymap settings** — keyboard shortcuts, listed and rebindable
- **Connect-time payloads** for WebSocket, SSE and Socket.IO
- **Copy JSON path and Copy XPath**, at every level of a response
- **Expand and collapse a collection**, whole or by subtree

### Added — The collection runner iterates
- **An iteration count and a data file** in Run collection: one pass per CSV
  or JSON row, each column bound as a variable over the environment, so a
  request saying `{{email}}` gets that row's value. The runner previously took
  a collection and an environment and ran each request exactly once
- The file is parsed by **the same module the CLI uses**, so a file that
  iterates fifty rows in a pipeline iterates the same fifty rows in the app.
  Rows are capped at 500 — a run is one request per row per request
- Progress counts across the whole run rather than restarting each pass, and
  the summary says how many iterations there were

### Added — The CI runner grows up
- **`--junit <file>`** writes the one report format CI actually renders: a
  case per request, the folder path as its classname so viewers group by it,
  and a suite per iteration
- **`--folder <name>`** runs one folder, matched on whole path segments;
  **`--env-var k=v`** overrides a variable at the call site, which is where a
  CI secret belongs
- **`--concurrency n`** sends n requests at a time, in batches — a smoke
  suite of forty independent requests no longer takes forty round trips. A
  batch settles before the next starts, so the report keeps the collection's
  order and `--bail` still means something
- **`--data rows.csv`** runs the collection once per row with the row's
  columns bound as variables — the fifty-accounts case, which could not be
  expressed before. JSON rows work too; **`--iterations n`** and
  **`--delay ms`** cover the rest

### Added — Four features that existed and could not be reached
- **Assert** — click a field in a JSON response, get a `dk.expect(...)`; the
  assertions land in the request's post-response script
- **Visualize** — an array of objects as a table, images and PDFs inline.
  Both tabs appear only when the response has something for them to show
- **Response chaining** — `data.token` into `{{token}}` without writing a
  script, applied automatically when a response arrives. It writes the
  environment's *current* value and leaves the initial one empty, so a token
  pulled off a response never lands in an export
- **Starred requests** float to the top of their folder. A per-person view
  preference: never exported, never synced

### Added — One search across every collection
- **Ctrl+Shift+F**, or "Search all collections" in the command palette:
  names, URLs, headers, params, bodies and docs, across every protocol at
  once. `/pattern/` is a regular expression, plain text is a substring
- Each hit says **where** it matched — "in the body" and "in the URL" send
  you to different places — with the matched text beside it, grouped by
  collection. Folders match on their own name, because an empty folder called
  `staging` is part of the answer to "where does staging still appear"
- The sidebar panels each filter their own protocol's tree by name and URL,
  which could never answer "which request sends this header"

### Added — Requests can carry documentation
- **A Docs tab** on every request: markdown describing why it exists, what it
  needs and what it returns, in Edit and Preview. There was nowhere to write
  this down before, which is most of what makes an exported collection useful
  to somebody else
- It **travels with the collection** — into the Markdown docs export above
  the mechanics, and into the OpenAPI export as the operation's
  `description`. Both previously had nothing to work from but URLs and
  payloads
- Chaining rules persist with the request too, so they survive a closed tab

### Added — Contract testing from an imported spec
- An imported OpenAPI document **keeps its `components.schemas`** with the
  collection, so `dk.expect(body).toMatchSchema('#/components/schemas/User')`
  resolves against the spec instead of a copy pasted into the script.
  `#/definitions/User` and a bare `User` name the same schema
- A name that matches nothing **fails as a broken test**, saying which schema
  is missing rather than reporting it as a body that does not match
- **`integer` is understood.** The validator compared JSON Schema's types
  against `typeof`, so every spec that types an id as `integer` failed on a
  perfectly valid body

### Added — Saved response examples
- **Save example** on any response keeps it under the request, named after
  its status and renameable — the 200 that works, the 401 when the token has
  expired, the 422 with the validation body somebody will ask about. A
  request used to store exactly one response: the last one
- They **travel with the request** into the Markdown docs export, which is
  the half of the documentation a URL and a payload cannot give you
- Kept deliberately small, because they ride in the record the sidebar reads
  whole: bodies over 64 KB are trimmed and say so, the last 20 survive, and
  only headers describing the body or the outcome are kept —
  `Set-Cookie` is dropped, since a saved example is a file that gets
  committed

### Changed — The OpenAPI export describes a real API
- **`servers`** — the base URL is declared once instead of baked into every
  path, including the `{{baseUrl}}` convention every exported Postman
  collection uses. That convention used to parse as part of the host, so a
  request whose whole URL was the variable collapsed to `/` and collided with
  every other one
- **`components.securitySchemes`** — the bearer, basic or API-key config each
  request carries becomes a named scheme the operations reference, instead of
  vanishing. Two different API-key headers stay two schemes
- **`{id}` survives** as a path parameter rather than arriving
  percent-encoded as `%7Bid%7D`, which no tool reads
- The exporter emits **3.1.0**, the version the AI doc generator has always
  claimed — one app was producing two spec versions depending which button
  you pressed
- **Request bodies carry an inferred schema** instead of
  `{ type: 'object' }` — true of every JSON payload ever written, and useful
  for nothing. Types, `integer` apart from `number`, and `date-time`, `date`,
  `uuid` and `email` formats where a value is unambiguous
- **Responses come from saved examples**: a status per example, a schema
  inferred from its body, and the body itself as the example. Without any,
  the old 200/400/500 placeholders stand — they say nothing, but in a shape
  tools can read

### Fixed
- **Imported Postman tests said the opposite of what they meant.**
  `.to.not.equal(500)` converted to `toBe` with a `/* NOT */` comment inside
  the argument list — an assertion that passed exactly when it should fail.
  Negation is real now, and a second bug behind it meant every negative
  assertion was being commented out instead. `pm.response.to.have.status()`
  — the first line of most exported collections — converted to a method that
  does not exist and threw on the first run; it resolves through
  `dk.expect(dk.response)` now. The translator has 37 tests, several of which
  execute the converted script rather than grepping it
- **Mock routes** answered on the variable rather than the path, and allowed
  two routes for one method and path
- **Proxy settings never reached the extension host**
- **Two AI buttons** posted prompt keys that were registered nowhere
- **Collection Properties** showed the wrong name and led with the request
- The assertion builder generated `dk.expect(data.[0].name)` for any
  response whose root is an array, and quoted string values by hand
- The wiki's "Export as JSON isn't wired up" note was three releases stale
- **A passing CLI run exited 127.** Any run with more than one request died
  on Windows with a libuv assertion, because `process.exit()` fired while
  fetch's connection pool still held sockets it was closing — in CI,
  indistinguishable from a broken runner
- **The wiki's "Open Wiki" links did nothing** — a button with an empty
  handler. They open the page they name now
- **A global shortcut ate characters you typed.** Three views registered a
  single-key shortcut on `window` — dk8s's `/`, the issue board's
  `j k o a l c m g f /`, the wiki tour's — and two of them guarded only
  `INPUT` and `TEXTAREA`. Every URL bar in the app is a `contenteditable`
  div and every tab stays mounted once visited, so after opening dk8s once,
  typing a URL anywhere silently lost every slash:
  `https://api.example.com/v1/users` became
  `https:api.example.comv1users`. `window` is the last stop in the bubble
  path, so nothing downstream could put the character back and there was no
  way to see why the URL was wrong
- **The collections panel appeared beside tabs that own the whole screen.**
  The rule was a list of "is the active tab this kind" comparisons, and the
  two kinds added most recently — dkgh and Workspaces — were never added to
  it, so both shipped with a REST collections tree taking a third of the
  width beside an issue board and a pod list. It asks what a tab *is* now,
  so the next standalone kind is right without anybody remembering
- **The editor closed brackets and tags even when told not to.**
  `autoClosingBrackets` was hard-coded in two places, one of them applied
  after mount, so nothing outside could turn it off; anything typing a
  character at a time landed its own closing brace on the one already
  inserted. A SOAP envelope came out with every tag doubled
- **dkgh's button reset** was written to out-specify a library rule and broke
  the whole tab twice, because `:not()` takes the specificity of its
  argument. It lives in a cascade layer now, where it does not have to win on
  specificity at all
- **The repository search returned repositories that were not yours**
- **A dkgh handler that threw left the screen waiting** forever instead of
  saying so
- **A dk8s target with no container list** raised a TypeError rather than
  rendering an empty one
- **A dk8s volume export could not finish** — it reports bytes and can be
  cancelled now

### Removed
- A second, superseded gRPC client and a "Coming soon" protocol placeholder,
  both unreferenced; the realtime protocol selector's unreachable "soon"
  badge
- The orphaned CSV request-templating panel — the runner and the CLI both
  iterate over a data file now, which is what it was written for

---

## [2.0.2] — 2026-07-31

Git-native sync grows up into a real sync engine with encrypted secrets and a
recovery bin, GraphQL gets an interactive schema explorer, and a round of
export/UI bug fixes.

### Added — Git Sync: fixed clone, encrypted secrets, more scope
- **Fixed local clone** — the sync working copy now always lives at
  `~/.salilvnair/daakia-vsce/daakia-vsce-git` (via `git clone`/`remote set-url`
  against `daakia.gitSync.remoteUrl`), independent of whatever workspace
  happens to be open, replacing the old workspace-relative `gitSync.folder`
  setting
- **Serialized sync cycles** — a sync in progress now blocks any new sync
  attempt outright instead of running two git processes against the same
  folder concurrently; the auto-sync timer silently skips an overlapping tick
- **Auto Sync interval** — `daakia.gitSync.autoSyncSeconds` (0/1/5/10/30) runs
  a full export → commit → pull → push → import cycle on a timer
- **Environments and AI Config as new sync categories**
  (`daakia.gitSync.syncEnvironments`, `daakia.gitSync.syncAiConfig`) — the
  prompt library, AI feature flags, and provider config (never API keys, which
  stay in your OS keychain) can now round-trip through git alongside
  collections, history, and mock servers
- **Colorful, state-aware Git Sync status card** — checking / syncing /
  no-git / not-cloned / pending / clean, each with branch, remote,
  ahead/behind, and working-tree detail chips; hidden entirely until a remote
  URL is configured

### Added — Vault: encrypted secret environment values
- **Settings → Vault** — set a passphrase (masked field, eye-icon reveal) to
  encrypt every environment variable flagged as secret with AES-256-GCM. The
  passphrase itself is stored in your OS keychain (via VS Code's
  `SecretStorage`) for silent auto-unlock on next launch; only a
  non-reversible verifier hash is kept in the local database, so the
  passphrase is never persisted anywhere in plaintext
- Secret values are now decrypted/encrypted correctly across **every**
  protocol's request and script execution — GraphQL, gRPC, SOAP, WebSocket,
  SSE, MQTT, Socket.IO, MCP, and the Collection Runner all resolve
  `{{secretVar}}` through the vault the same way REST already did
- **Every environment export path redacts secrets** — JSON, Postman, Bruno,
  Insomnia, HTTPie, and Gist exports all replace a secret variable's value
  with a redaction marker, keeping only its key

### Added — Bin (soft delete + 30-day recovery)
- Deleting a **History** entry, **Collection** (or a single request inside
  one), **Mock Server** config, or **Environment** now archives it instead of
  destroying it immediately. **Settings → Bin** lists everything by category
  with a relative "deleted Xd ago, Yd left" timestamp, one-click restore
  (collections reattach to their original parent folder if it still exists),
  and permanent delete. Entries past 30 days are purged automatically on
  extension activation. Scope intentionally matches Git Sync — audit logs,
  cookies, and AI conversation history are not covered

### Added — GraphQL Schema Explorer
- The read-only Schema tab is now an interactive **GraphiQL Explorer-style
  checkbox tree**, ported from the real `graphiql-explorer` implementation
  rather than approximated: check a field to add it to the query, check an
  object field to auto-select its own leaf sub-fields, uncheck to remove —
  every ancestor field needed to keep the query structurally valid is
  created automatically
- **Arguments render as their own checkbox rows** beneath a selected field —
  required arguments are checked by default and marked `*`. Scalars get a
  minimal underline-style input matching GraphiQL's own (no box, no
  placeholder, auto-sized to content, literal quote characters around
  strings); enums and booleans get a dropdown; INPUT_OBJECT arguments expand
  into their own nested, recursively-checkable field group
- **`$` variablize** — hovering a checked argument reveals a small `$`
  button that extracts its literal into a proper GraphQL variable
  (`query MyQuery($id: ID = "") { token(id: $id) }`), de-duplicating names
  and round-tripping cleanly when the query is re-parsed; click again to put
  the literal back
- Schema / Query / Mutation / Subscription tabs, with the original raw-SDL
  viewer (now auto-formatted rather than shown as whatever single-line shape
  the server returned it in) folded in as the "Schema" tab

### Changed
- Response times under 300ms in the History panel now use the AI accent
  color instead of green, and the search bar shows a total-record count
  badge matching the Settings search bar
- `@salilvnair/dui` and `@salilvnair/state-machine` version bumps

### Fixed
- **Collections "Export as JSON"** was a non-functional stub showing a "not
  implemented" toast; now wired to the working export handler
- **Collections "Export to Bruno"** used the same unlabeled folder-picker
  dialog as Import, making the two indistinguishable — export and import now
  have distinct titles/labels
- **AI popup focus rings** across every AI tool (34 input fields in 25
  files) defaulted to the generic blue accent instead of the AI accent color
  when no explicit color was set
- **SOAP WS-Security layout** — the Password Type dropdown and Nonce/Created
  checkboxes were crammed into one visually mismatched row; now an aligned
  two-column grid matching the Username/Password row above it

---

## [2.0.1] — 2026-07-30

Bug-fix release — no new features, all fixes from real-world post-2.0.0 testing.

### Fixed
- **Request/response panel auto-resize** — clicking a request-config tab, sub-tab, or
  input no longer fails to snap the split panel on REST, GraphQL, and MCP (was working
  correctly on gRPC/SOAP/WebSocket/SSE/Socket.IO/MQTT already); REST/GraphQL were
  filtering the focus handler to only `input`/`textarea` elements and silently ignoring
  button clicks, MCP was using `onClick` instead of `onFocus` (broken by inner
  `stopPropagation()` calls)
- **URL suggestion dropdowns** — REST and SOAP were the only protocols showing history/
  mock-server suggestions on an empty, freshly-focused URL field; gRPC, WebSocket, SSE,
  Socket.IO, and MQTT (all via `@salilvnair/dui`'s `HighlightedInputView`) and GraphQL
  (a local duplicate component) had the same empty-focus suppression bug, fixed at the
  shared component level. MCP and AI never had suggestions wired up at all — added
  history + mock-server suggestion support to both, matching every other protocol
- **AI popups cut off at the bottom of the viewport** — Response Explainer, Follow-up
  Requests, and Error Diagnosis (one shared `AiAssistPopover` component used across all
  7 protocols) now clamp to stay fully on-screen in both directions, track window
  resize/scroll instead of positioning once on mount, and fall back to a centered popup
  with a dim backdrop when there's no room to anchor near the trigger button
- **Mock Server state machine canvas rendering blank white node cards, "Blocks 0"** —
  `@salilvnair/state-machine`'s `package.json` had a `sideEffects: ["**/*.css"]` array
  that caused its own library build to tree-shake out the block-registration module
  entirely; published a fixed `1.0.1` and daakia now depends on it via the real npm
  registry
- **`.vsix` package bloat** — `.vscodeignore` was missing `.claude/`, `.history/`,
  `graphify-out/`, `skills/`, `cli/`, stale `out/` (an old e2e test-compile artifact),
  `tsconfig.test.json`, `CLAUDE.md`, and the (16 MB) demo GIF in `media/` — none of
  which belong in the shipped extension; package dropped from thousands of stray files
  down to 117 real files, 12 MB
- **Marketplace README** — the demo GIF and header icon were invisible on the
  Marketplace listing page (raw HTML `<img width=...>` tags rendered at 0×0 there,
  despite working fine on GitHub); switched to plain Markdown image syntax. Also moved
  the "Install from VSIX (Manual)" / build-from-source instructions out of "Getting
  Started" (confusing next to the Marketplace's own Install button) into a separate
  "Contributing / Local Development" section

### Changed
- `@salilvnair/dui` and `@salilvnair/state-machine` are now installed from the public
  npm registry in every remaining place that still had a local `file:` link, matching
  how any other consumer would install them

---

## [2.0.0] — 2026-07-30

A full UI redesign plus three major new systems: stateful mocking, an in-app
documentation wiki, and git-native collection sync — on top of a large
expansion of the AI feature set.

### Changed — Full UI redesign on `@salilvnair/dui`
- The entire webview UI now runs on **`@salilvnair/dui`**, a shared component
  library (65+ components — buttons, modals, inputs, tabs, editors, side nav)
  with a single CSS-variable theme system, replacing the previous mix of
  bespoke components and raw HTML elements
- Every modal in the app (AI tool popups, save-as, environment editor,
  context menus, save/confirm dialogs) migrated to DUI's `ModalView`, with a
  consistent no-backdrop-close policy
- Standardized button sizes across every protocol panel; removed the last
  hardcoded hex colors in favor of `var(--color-*)` tokens
- Replaced `@monaco-editor/react` direct usage with DUI's `EditorView`
  wrapper — Monaco is now an optional dependency the same way it is for DUI
  itself
- Live theme customizer and a full dark/light CSS-variable overhaul

### Added — Stateful Mock Server
- Mock server routes (REST, GraphQL, gRPC, SOAP) can now be connected to a
  real **State Machine** workflow — built on the new
  [`@salilvnair/state-machine`](https://github.com/salilvnair/state-machine)
  visual canvas — so a mock's response can change based on prior calls,
  driven by real transition events instead of a manual "required state" field
- WireMock-grade mock features: request matching, fault injection, rate
  limiting, response sequences, webhooks, and record/playback
- Mock server export: a real WireMock project (mappings + `__files`, zipped),
  or a generated standalone server (Node.js HTTP + Dockerfile, Apollo/
  graphql-http server, `@grpc/grpc-js` server, Node.js SOAP server, or
  `ws`/SSE/Socket.IO/Aedes-MQTT servers)

### Added — In-App Wiki
- **Settings → Wiki**: a tabbed, scrollable documentation system built from
  real screenshots of the running app (Quick Start, REST, GraphQL, Realtime,
  gRPC, SOAP, Mock Server, Collections & Env, AI Assistant, Settings),
  interleaved with written explanations and code samples — replaces the old
  prose-only Daakia Wiki panel

### Added — Collection Sync (git-native)
- `daakia.exportCollectionsToWorkspace` / `daakia.importCollectionsFromWorkspace`
  commands write collections out as diffable `<protocol>.daakia.json` files
  for commit/review/CI, with an optional auto-export-on-mutation mode and a
  file-watcher that re-imports after external changes (e.g. `git pull`) — no
  git or GitHub credentials are ever touched by the extension

### Added — AI
- **`@daakia` Copilot Chat participant** — 5 slash commands (`/request`,
  `/mock`, `/test`, `/curl`, `/explain`) plus free-text intent classification
  routing to 11 total specialized agents (adds SOAP, GraphQL, XSD→request,
  documentation, and security review agents beyond the slash commands)
- A large catalog of AI power tools in the AI panel toolbar: OpenAPI spec
  generation, Postman→Daakia script translation, webhook payload analysis,
  request-history clustering into collections, cross-protocol test
  orchestration, chaos-engineering test plans, API contract negotiation
  between two OpenAPI specs, and live-traffic mirroring/analysis — each
  individually toggleable in Settings → AI Features
- AI conversation persistence, prompt library with agent system prompts and
  reset-to-default, full AI audit trail (Settings → AI Audit), cache-first AI
  results, multimodal AI support
- Global **Command Palette** (`Cmd/Ctrl+K`) expanded to cover navigation,
  settings, per-protocol tab jumps, and the entire AI feature catalog

### Changed — Dependencies
- `@salilvnair/dui` and `@salilvnair/state-machine` are now installed from
  the public npm registry (`^1.0.2` / `^1.0.0`) instead of local `file:`
  workspace links, matching how any other consumer would install them

### Improved
- Binary response handling and file upload display
- Autocomplete suggestions with a dedicated URL-suggestions store
- History item grouping logic; unique ID generation for default tabs
- Request timeout now defaults to `0` (no timeout) across all protocol
  handlers instead of a fixed value

---

## [1.0.3] — 2026-06-08

### Added
- **MCP Multi-Server Support** — Connect to multiple MCP servers per tab simultaneously; per-server status dots, connect/disconnect, merged capabilities
- **MCP Auth Tab** — Bearer token and API-key auth for HTTP transport; env-var table for STDIO transport
- **MCP Config Tab** — Import Claude Desktop `mcpServers` JSON format directly into Daakia
- **MCP Catalog** — 20 curated MCP servers (Anthropic official + community); search and one-click add
- **WebSocket Auto-Reconnect** — Configurable exponential backoff on disconnect
- **WebSocket Message Templates** — Save and reload frequently used WS messages
- **WebSocket Binary Hex Dump** — View binary WebSocket frames as hex + ASCII dump (offset | hex | ascii)
- **MQTT Client** — Full MQTT connect, subscribe topics, publish messages, QoS 0/1/2 support
- **WSDL → Collection Import** — Parse WSDL from URL or file → auto-create SOAP collection with all operations and skeleton envelopes
- **OpenAPI 3.0 Export** — Generate OpenAPI 3.0 spec JSON from any collection (right-click → Export as OpenAPI 3.0)
- **API Documentation Export** — Export Markdown API docs from any collection with headers/params tables and body code blocks
- **Response Search (Ctrl+F)** — Ctrl+F inside response panel triggers Monaco's built-in find widget
- **Developer Tools: Memory Footprint** — Full heap/RSS/external/array-buffers/OS memory breakdown with progress bars in Settings → Developer Tools
- **Developer Tools: Audit Log** — Browse, filter, and delete `ce_audit` entries; full prompt/response/error expand
- **Developer Tools: DB Explorer** — Browse all SQLite tables, view rows, expand JSON cells, delete rows
- **Developer Tools: Debug Snapshot** — Export complete diagnostic JSON with DB stats, memory, versions, recent errors
- **Theme Toggle** — Dark/Light theme toggle in Settings → Theme (persists across sessions)
- **Large Response Truncation** — Responses > 512 KB are truncated for display with a warning banner; full file always saved

### Improved
- AI Audit panel covers AI Footprint requirements (full LLM call audit trail with model, prompts, payloads, timing)
- Performance: response bodies capped at 512 KB before postMessage to prevent webview freeze on huge responses
- MCP connection errors shown inline in URL bar with Retry button

---

## [1.0.2] — 2026-05-31

### Added
- **AI Features** — Explain response, follow-up questions, natural language assertions, TypeScript type generation, semantic validator, response transformer, smart retry advisor, response pattern learning
- **GraphQL** — Full GraphQL client with schema introspection, Explorer, variable editor, subscription support
- **WebSocket** — Full WS client with sub-protocols, message log, binary detection
- **SSE Client** — Server-Sent Events stream viewer
- **Socket.IO Client** — Socket.IO handshake, emit/listen, namespace support
- **SOAP** — SOAP envelope editor, WSDL import, WS-Security, XSD validation, mock SOAP server
- **gRPC** — Proto file loading, server reflection, all 4 streaming modes, TLS configuration
- **Mock Server** — HTTP, GraphQL, WebSocket, SOAP, gRPC mock servers with configurable routes
- **Collections** — Folders, requests, runner with environment variable support
- **Environments** — Multiple environments with variable substitution in URLs/headers/body
- **Import** — Postman v2.1, OpenAPI/Swagger, cURL, HAR, HTTPie, Insomnia, Bruno
- **Export** — Daakia JSON, Postman, Insomnia, Bruno, HTTPie formats + environment exports
- **DevTools Panel** — Bottom panel with Console, Network, Performance tabs
- **AI Conversation** — Persistent AI chat with history, context injection

---

## [1.0.0] — 2026-05-22

### Initial Release
- REST API client (GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS)
- Request builder: URL, headers, query params, body (JSON/form/raw/binary)
- Response viewer: JSON tree, raw, headers, cookies, timeline
- Tab management with unsaved-changes indicator
- History (SQLite-backed)
- Keyboard shortcuts (Ctrl+Enter, Ctrl+S, Ctrl+N, Ctrl+W, Ctrl+L)
- VS Code webview extension architecture
