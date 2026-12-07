/**
 * What shipped, and when.
 *
 * Kept as data rather than prose so the About screen can lead with the current
 * release and still let somebody read back through the ones before it. Each
 * entry is what a person would want to know about that version — not a commit
 * log, which they can already read on GitHub, and not marketing.
 *
 * ── The rule for writing one ──
 *
 * A line says what changed for the reader, in their words. "Quick Search
 * remembers the pods a search ran over" is an entry; "refactored the search
 * store" is not. If a line cannot be written that way, the change probably
 * belongs in the commit and nowhere else.
 *
 * ── And the rule for adding one ──
 *
 * Every version here has to be a version that exists: same number, same date,
 * same content as `CHANGELOG.md` and as the tag it went out under. This file
 * once carried a 2.9.0 and a 2.5.0 that were never released, which is worse
 * than having no history screen at all — a reader who checks one entry against
 * the repository and finds it invented has no reason to believe the rest.
 */

export type ReleaseKind = 'feature' | 'fix' | 'change';

export interface ReleaseLine {
  kind: ReleaseKind;
  /** The area it belongs to — REST, dk8s, dkgh, AI, Mock Server… */
  area: string;
  text: string;
}

export interface Release {
  version: string;
  /** ISO date, so it sorts and formats without a parser. */
  date: string;
  /** One sentence: what this release is about. */
  headline: string;
  lines: ReleaseLine[];
}

/**
 * Newest first, and the first entry is the one the About screen leads with.
 *
 * The version here is the source of truth for "what is new" only. The version
 * the app reports is the extension manifest's, read at build time, so the two
 * cannot drift into disagreeing about what is running.
 */
export const RELEASES: Release[] = [
  {
    version: '3.4.14',
    date: '2026-12-07',
    headline: 'Lock any collection, environment, history entry, scratchpad, mock server or AI chat with a password of its own.',
    lines: [
      { kind: 'feature', area: 'Locks', text: 'Lock… in the right-click menu of collections, folders, environments, history, scratchpads, mock servers and AI chats: open here and on your machines, encrypted wherever Git Sync writes it, and opened by anyone else with the password.' },
      { kind: 'feature', area: 'Locks', text: 'What arrives locked shows in its panel with Unlock…, and stays open after one password.' },
      { kind: 'fix', area: 'Scratchpads', text: 'A scratchpad made before Scratchpads was first opened is no longer always scratchpad1 in no folder.' },
      { kind: 'fix', area: 'Settings', text: 'Developer Tools has the same 24px margins as every other page.' },
    ],
  },
  {
    version: '3.4.13',
    date: '2026-12-07',
    headline: 'Every Settings page lines up with Appearance.',
    lines: [
      { kind: 'change', area: 'Settings', text: "Every page keeps a 24px margin on both sides with full-width cards between, and tabbed pages line their tabs up with the content." },
    ],
  },
  {
    version: '3.4.12',
    date: '2026-12-07',
    headline: 'Git Sync carries the rest of what Daakia keeps, shows what a sync will send before it goes, and shares a dk8s kit and scratchpad folders with a team.',
    lines: [
      { kind: 'feature', area: 'Git Sync', text: 'Seven more groups: scratchpads, settings and keymap, open tabs, the dk8s kit, DkGH boards, audit choices and AI chats. Each says what goes and what stays on this machine.' },
      { kind: 'feature', area: 'Git Sync', text: 'Check shows what the next sync will send, and holds back anything that looks like a token until you decide.' },
      { kind: 'feature', area: 'Git Sync', text: 'Lock your private folder with the vault passphrase; choose when to sync, with the Sync button plus start and close as the default.' },
      { kind: 'feature', area: 'Git Sync', text: 'Go back to an earlier sync, undoable from the Bin, and set up a new machine by ticking what to bring in.' },
      { kind: 'feature', area: 'Git Sync', text: "Share your dk8s kit and scratchpad folders with a team remote; use a teammate's kit beside yours, or add a copy of their folder." },
      { kind: 'change', area: 'Environments', text: 'There is always an active environment, and import and export are grouped like Collections.' },
      { kind: 'change', area: 'History', text: 'Expand all and Collapse all sit beside the menu.' },
    ],
  },
  {
    version: '3.4.11',
    date: '2026-12-07',
    headline: 'Focus mode, to put every other tab out of the way, and presentation mode, to show a request to a room.',
    lines: [
      { kind: 'feature', area: 'Tabs', text: 'Focus on a tab (Alt+F) or its group (Alt+Shift+F), from the tab menu too: only those tabs show, the sidebar and env selector stay, and tabs you open or switch to join.' },
      { kind: 'feature', area: 'View', text: 'Presentation mode (Alt+Shift+P): no chrome, the request and response larger, and a pill to size them from 115% to 175%.' },
      { kind: 'feature', area: 'View', text: 'Escape, Exit or right-click anywhere leaves either mode. The keys, the presentation size and whether focus hides the sidebar are in Settings → Keymap → View.' },
      { kind: 'fix', area: 'dk8s', text: 'The Connectivity tab\'s protocol colours follow the theme.' },
    ],
  },
  {
    version: '3.4.10',
    date: '2026-12-06',
    headline: 'Every pod opens on its log.',
    lines: [
      { kind: 'change', area: 'dk8s', text: 'A pod always opens on Logs, not on the tab it was last left on; Back still returns to the tab you came from.' },
    ],
  },
  {
    version: '3.4.9',
    date: '2026-12-06',
    headline: 'A response viewer in the Connectivity tab you can make as tall as you need.',
    lines: [
      { kind: 'change', area: 'dk8s', text: 'Drag the dashed grip under a Connectivity response to make it anywhere from 120 to 1,600 pixels tall; Source and Preview keep the same height.' },
    ],
  },
  {
    version: '3.4.8',
    date: '2026-12-06',
    headline: 'Connectivity tests that run in pods without Python, or from your machine when the pod has nothing to run them with; a Connectivity tab you can read at a glance; and Back walks your tabs again.',
    lines: [
      { kind: 'feature', area: 'dk8s', text: 'Connectivity runs without Python: java from a JDK, Perl, bash or nc, with curl, wget and openssl as helpers. The result says which ran, and what the pod lacks is named before the test starts.' },
      { kind: 'feature', area: 'dk8s', text: 'Run from: This pod | My machine. A pod with no runner is tested through a port-forward to a Service or the pod itself; targets outside the cluster are refused.' },
      { kind: 'feature', area: 'dk8s', text: 'HTTP results show a status pill, size, Copy and Open in a REST tab, with Body and Headers in the code viewer and HTML as Source or a sandboxed Preview.' },
      { kind: 'change', area: 'dk8s', text: 'Back walks the tabs you visited in a pod again before it leaves, and names the tab it goes to. All pods (Alt+Home) is still one press home.' },
      { kind: 'change', area: 'dk8s', text: 'Connectivity redesigned: protocol cards grouped into Web, Databases and Messaging, a verdict card in green, amber or red, and a timeline of the steps.' },
      { kind: 'change', area: 'dk8s', text: 'The Quick Search download menu has an icon, a colour and a description for every choice.' },
    ],
  },
  {
    version: '3.4.7',
    date: '2026-12-05',
    headline: 'A Connectivity tab on every pod that can tell a database is there without logging in, a Back that leaves the pod in one press, downloads straight from Quick Search hits, and one Format control for every body.',
    lines: [
      { kind: 'feature', area: 'dk8s', text: 'Connectivity tab next to Doctor: targets from the pod\'s environment (named, never shown) and the namespace\'s Services; PostgreSQL, MySQL, SQL Server, MongoDB, Redis, Kafka and RabbitMQ answer without a login, each step timed, from inside the pod.' },
      { kind: 'change', area: 'dk8s', text: 'Back leaves the pod in one press; tabs inside it are not steps. All pods (Alt+Home) goes home, and the arrow beside Back lists where you have been.' },
      { kind: 'feature', area: 'dk8s', text: 'Quick Search: tick hits, right-click one for 200 to 2,000 lines around it, a custom range or the whole log; Download does the same for every tick, one file per pod.' },
      { kind: 'fix', area: 'dk8s', text: 'A Quick Search hit opens the pod\'s log at the hit, not the Ports tab; context lines of close hits are merged instead of printed twice; the command log keeps its columns.' },
      { kind: 'feature', area: 'Request', text: 'Format | Single line | Wrap on every body in every protocol, for JSON (templates kept), XML and GraphQL. Text that will not parse is left alone, and says so.' },
      { kind: 'fix', area: 'Tabs', text: 'Recently closed no longer lists a tab that is open again, or the same one twice.' },
    ],
  },
  {
    version: '3.4.6',
    date: '2026-12-05',
    headline: 'Share a workspace with more than one team: Git Sync takes your own remote and any number of team remotes, you pick which ones each workspace goes to, and one sync syncs them all. And a tab list you can search.',
    lines: [
      { kind: 'feature', area: 'Git Sync', text: 'Team remotes beside your own: add a team\'s repo by URL and branch, as many as you belong to. Each card shows who is on it, what is shared both ways, when it last synced and why it failed if it did.' },
      { kind: 'feature', area: 'Workspaces', text: 'Share asks where: a box per remote with how many people are on it, and what changes on the next sync. Your own remote, one team, several, or none.' },
      { kind: 'feature', area: 'Git Sync', text: 'Sync now syncs every remote in turn; one that fails does not stop the others. A team remote gets your profile and the workspaces shared to it, never your private ones.' },
      { kind: 'feature', area: 'Tabs', text: 'The tab list has a search box, each tab\'s host and when it was last in front, tabs listed under their group, and the tabs you recently closed, one click to reopen.' },
    ],
  },
  {
    version: '3.4.5',
    date: '2026-11-21',
    headline: 'Headers bulk edit that finishes your lines like a URL bar, Add all that adds all, a connectivity test that can POST or just open a port, and a pod file search that walks with the pod\'s own python.',
    lines: [
      { kind: 'feature', area: 'Headers', text: 'Bulk edit suggests as you type, like the URL bar: whole Key: value lines under the caret, your own headers first, then values for the header before the colon. Arrows, Enter or Tab, Escape; Ctrl+Space asks again.' },
      { kind: 'feature', area: 'Headers', text: 'Ctrl+Enter or a click outside the table turns bulk edit back into rows, without sending the request. Rebindable in the Keymap as "Bulk edit: done, back to rows".' },
      { kind: 'fix', area: 'AI', text: 'Add all on suggested headers adds all of them — it added only the last — in REST, GraphQL, SOAP and gRPC. The suggestions are a panel of rows with the reason for each, and it closes once everything is added.' },
      { kind: 'feature', area: 'dk8s', text: 'Connectivity test sends any method with headers and a body, and shows the start of the response; a box skips the certificate check for an internal https service.' },
      { kind: 'feature', area: 'dk8s', text: 'Connectivity test can open a TCP connection to host:port — a database, a broker, a cache — optionally with a TLS handshake, or just resolve a name with the pod\'s own DNS.' },
      { kind: 'change', area: 'dk8s', text: 'Pod file search walks with the pod\'s python when it has one: one process, no ls per hit, about six times faster with many hits, and network volumes left out unless the search starts inside one — the results say which. A hit can be shown in its folder.' },
    ],
  },
  {
    version: '3.4.4',
    date: '2026-11-18',
    headline: 'Tab groups, a tab bar that copes with a hundred tabs, Ctrl+N that makes another of whatever is in front, filters in both imports, and a shortcut for nearly everything.',
    lines: [
      { kind: 'feature', area: 'Tabs', text: 'Tab groups, as in Chrome and Edge: a coloured chip in front of its tabs that folds the group to a count. Double-click or right-click it for its name, its colour (eight, or any from the colour picker), New tab in group, Ungroup and Close group. Add tabs from their right-click menu, or right-click the empty strip for New tab group; drag tabs in and out, or a whole group by its chip.' },
      { kind: 'feature', area: 'Tabs', text: 'Group tabs by protocol, host or collection in one click; a tab opened later joins its matching group by itself. Groups are saved with each workspace\'s tabs.' },
      { kind: 'feature', area: 'Tabs', text: 'A list of every tab (Alt+L, or the count beside the arrows): recently used, then each group, then recently closed. Type to search names and URLs.' },
      { kind: 'feature', area: 'Tabs', text: 'Reopen closed tab (Alt+Shift+T, or from the list) brings back any of the last 20, unsaved changes included. A hover card on a request tab shows its URL, last status and time, environment and collection.' },
      { kind: 'change', area: 'Tabs', text: 'The tab strip scrolls instead of squeezing: tabs stop at 120px, full-height arrows (hold to keep going), the wheel scrolls sideways, and the tab in front always scrolls into view. + stays after the last tab. Pinned tabs show only their icon; middle-click closes, double-click the empty strip opens.' },
      { kind: 'change', area: 'Tabs', text: 'Ctrl+N opens another of whatever is in front: REST on REST, GraphQL on GraphQL, SSE on SSE, and a scratchpad of the same type on a scratchpad.' },
      { kind: 'feature', area: 'Import', text: 'Scan code and Import from Swagger URL have a search box, a chip per method with counts, and Check all / Uncheck all for what the filter shows.' },
      { kind: 'feature', area: 'Keymap', text: 'Shortcuts for the rest of the app, all rebindable: New scratchpad (Alt+N, with its type chosen beside it), New collection, Duplicate tab, Next and Previous tab, Workspace, Settings, Environments, History, Scan code, Daakia AI, Mock servers and more.' },
      { kind: 'feature', area: 'UI', text: 'A stack of two or more notifications shows how many, and Clear all. The command palette can group tabs, ungroup them, reopen a closed tab and search all tabs.' },
    ],
  },
  {
    version: '3.4.3',
    date: '2026-11-16',
    headline: 'New collections named where they will appear, folders that drag anywhere without a question, select and delete in every tree, and the green tick on every copy button.',
    lines: [
      { kind: 'change', area: 'Collections', text: 'New collection, folder and request are named in a row in the tree, where they will appear, instead of a popup. Enter or clicking away creates it; Escape leaves nothing behind. The row stays until the item exists, and a create that goes unanswered comes back with the name still in it.' },
      { kind: 'change', area: 'Collections', text: 'Dragging a folder asks nothing: it drops into another folder directly, never into itself or one of its own subfolders, and a strip shown while it moves takes it out to the top level.' },
      { kind: 'feature', area: 'Collections', text: 'Select and delete, in the More menu of every protocol: checkboxes in the tree\'s colour, a ticked folder carries everything inside it, and what goes goes to the Bin.' },
      { kind: 'feature', area: 'Scratchpads', text: 'Select and delete and Delete all scratchpads, in the More menu. A folder takes its contents with it; the default folder stays, empty. Scratchpads have no Bin, and the confirmation says so.' },
      { kind: 'feature', area: 'Scratchpads', text: 'Folders drag into other folders and out to the top level, as collections do.' },
      { kind: 'change', area: 'Workspace', text: 'New collection on the workspace page picks a protocol from a row of chips instead of a dialog, and each protocol row has its own add button.' },
      { kind: 'change', area: 'UI', text: 'Folder icons take the tree\'s colour — each protocol\'s own, violet in the scratchpads — and Delete items in menus are red, icon and all.' },
      { kind: 'change', area: 'UI', text: 'Every copy button turns into the green tick when it copies: the scratchpad\'s, GraphQL subscription events, the terminal\'s copy screen, cookie Export, the Git Sync ID, the WebSocket connect payload and the response headers\' Copy all.' },
      { kind: 'fix', area: 'Workspace', text: 'The Overview\'s New collection and New environment quick actions open what they say; they switched tabs and did nothing else.' },
    ],
  },
  {
    version: '3.4.2',
    date: '2026-11-15',
    headline: 'Scan code and the Swagger URL import as one wizard that ends in the same place, the folder open in VS Code found for you, Ask AI on GPT-5 and the o-series, and sharing a workspace one click away.',
    lines: [
      { kind: 'change', area: 'Import', text: 'Scan code for requests and Import from Swagger URL are now the same wizard: steps along the top, the same buttons, the same folder tree and the same last step.' },
      { kind: 'feature', area: 'Import', text: 'The last step of both is Save to: pick the workspace, then a new collection or a collection or folder you already have. A Swagger import into an existing collection arrives as a folder carrying the auth and variables, which its requests inherit.' },
      { kind: 'feature', area: 'Scan', text: "A scan's results can be arranged before they are written: drag requests between folders, nest and rename folders, group by source file, path or flat, and name requests by method name or method and path. How Daakia knows stays beside the request you click." },
      { kind: 'feature', area: 'Scan', text: 'Scan code for requests fills in the folder open in VS Code, and offers every open folder, and the workspace\'s own folder, as one click.' },
      { kind: 'fix', area: 'Scan', text: 'Scanning into an existing folder no longer moves that folder to the top of the collection tree.' },
      { kind: 'fix', area: 'AI', text: "Ask AI and the other AI buttons work with OpenAI's GPT-5 and o-series models, which refuse max_tokens and a temperature: Daakia sends max_completion_tokens, and leaves temperature and top_p out for those models. An Azure deployment with a name of its own is retried once without what the server refused, and remembered." },
      { kind: 'fix', area: 'UI', text: "A header row's name suggestions are no longer cut off by the dialog they are in — the Swagger import's header table sliced them in half at its footer." },
      { kind: 'feature', area: 'Workspace', text: 'Share with team is in the workspace Quick actions, and stays filled in while the workspace is shared; click again to stop sharing. The settings menu is wider, so each line reads on one line.' },
    ],
  },
  {
    version: '3.4.1',
    date: '2026-11-15',
    headline: 'Import from a Swagger URL, scratchpads for JSON, XML, YAML, SQL and text, Ask AI for scripts, fonts and sizes you choose, Bruno collections that import whole, and shortcuts and Ctrl+V that work in VS Code.',
    lines: [
      // ── Import from a Swagger URL ──
      { kind: 'feature', area: 'Import', text: 'Import → Swagger / OpenAPI URL: paste a spec URL, or the Swagger UI, springdoc or ReDoc page in front of it, and Daakia finds the spec. https anywhere, plain http on this machine, and a header for a private spec.' },
      { kind: 'feature', area: 'Import', text: "Arrange it before anything is created: group by tag, path or flat, name requests by summary, operationId or method and path, untick what you don't want, and drag requests and folders where they belong." },
      { kind: 'feature', area: 'Import', text: "The collection runs against any copy of the service: an environment per server, {{baseUrl}} in every URL, each auth scheme reading a secret variable, and shared path parameters as collection variables. JSON bodies come from the spec's examples." },
      { kind: 'fix', area: 'Collections', text: "Variables, headers and auth set on a collection reach the requests in its folders and subfolders, the nearest folder winning. Before, an OpenAPI import's {{baseUrl}} and API key on the collection never reached the requests in its tag folders." },
      { kind: 'change', area: 'UI', text: 'Import and Export open three rows tall. Import: Swagger / OpenAPI URL, From a file, With AI. Export, here and on a collection: Collection, OpenAPI 3.1, API docs.' },
      { kind: 'change', area: 'UI', text: "Toasts look like Daakia's menus, with the colour in the icon and a timer line. Hovering pauses them, older ones stack behind the newest, the same message counts up instead of repeating, and errors stay until dismissed." },


      // ── Scratchpads ──
      { kind: 'feature', area: 'Scratchpads', text: 'Scratchpads: JSON, XML, YAML, SQL and text in the same editor as everywhere else, saved as you type. The icon under MCP opens the last one, or makes scratchpad1.json.' },
      { kind: 'feature', area: 'Scratchpads', text: 'The Scratchpads panel keeps them in folders, like Collections. New ones go to the default folder; drag one onto another folder, or use Move to. Deleting a folder moves its scratchpads to the default folder instead of deleting them; deleting the default folder deletes what is in it and keeps the folder, after asking.' },
      { kind: 'feature', area: 'Scratchpads', text: 'Search in the panel looks through names and contents. Format tidies JSON and XML, and a scratchpad can change type without losing its text.' },
      { kind: 'feature', area: 'Scratchpads', text: 'Each folder groups its scratchpads by when they were last edited, the way History does: Today, Yesterday, this month\'s days, earlier months and years, each heading opening and closing on its own.' },
      { kind: 'feature', area: 'Scratchpads', text: 'Deleting a scratchpad keeps you in Scratchpads: another open one comes to the front, or the tab becomes an empty home with New and Undo. With none left, the Scratchpads button opens that home instead of making a new scratchpad1.' },
      { kind: 'feature', area: 'Scratchpads', text: 'Scratchpad tabs rename on a double-click and take the usual Close Others, Close to the Right, Close to the Left and Close All.' },
      { kind: 'change', area: 'UI', text: 'The + after the tabs opens a menu: a new request in the protocol you are in, first, then a new JSON, XML, YAML, SQL or text scratchpad. Ctrl+N still opens a request straight away.' },
      { kind: 'change', area: 'Scratchpads', text: 'Scratchpads have their own icon: a spiral-bound pad.' },

      // ── Scripts ──
      { kind: 'feature', area: 'AI', text: 'Ask AI in the Scripts tab: describe a script — an Azure AD token, HMAC signing, saving an id for the next request, response tests — or paste a Postman or Bruno one, and it is written with Daakia\'s script API. Each part is marked pre-request or post-response and injects into that script. Variables are sent by name only, never their values.' },
      { kind: 'fix', area: 'Scripts', text: 'Anything → Daakia (Settings → AI tools) wrote dk.global for Postman and Bruno globals, which scripts do not have. It writes dk.globals now, and pm.collectionVariables becomes dk.collectionVariables.' },
      { kind: 'change', area: 'AI', text: 'Ask AI stops a pre-request script with throw, which keeps the request from going out, never with return, which does not.' },
      { kind: 'fix', area: 'Scripts', text: 'The script editor no longer marks a top-level await or return as an error — scripts run inside an async function — nor require() of crypto, buffer, url, querystring, path or util. require("fs") is still marked: scripts cannot load it.' },
      { kind: 'feature', area: 'Scripts', text: "Scripts can use URL, URLSearchParams, TextEncoder, TextDecoder and structuredClone. A token request's form body is new URLSearchParams({...}).toString()." },
      { kind: 'feature', area: 'Scratchpads', text: 'In the command palette, type json, xml, yml, sql or txt for New JSON scratchpad and the rest, and for every scratchpad that matches.' },

      // ── Appearance ──
      { kind: 'feature', area: 'Settings', text: 'Settings → Appearance, under Theme: the font, size, line height and ligatures of every code editor — request and response bodies, scripts, scratchpads, GraphQL, the AI tools — with a preview.' },
      { kind: 'feature', area: 'Settings', text: 'Appearance also sets the interface font and the monospace font used for URLs and paths, and a size for each part of the window on its own: the protocol rail, tabs, side panel, its icons, the main area, menus and dialogs.' },

      // ── Editor ──
      { kind: 'fix', area: 'Editor', text: "The editor's find box: the close button sits level with the arrows and stays on the Find row with Replace open, and its tooltip no longer flickers or gets cut off at the edge." },

      // ── History ──
      { kind: 'fix', area: 'History', text: "Name it on History's save suggestion, and Why? on a failure, showed Naming… or Asking… and then nothing. They read the model's answer now, and say what went wrong when there is none." },

      // ── REST and the palette ──
      { kind: 'change', area: 'REST', text: 'A new request starts with a JSON body and opens on the Body tab instead of Params.' },
      { kind: 'change', area: 'UI', text: 'The command palette is Ctrl+Win+K, Ctrl+Cmd+K on macOS.' },

      // ── Import ──
      { kind: 'feature', area: 'Import', text: 'Collections the Bruno VS Code extension saves as YAML import in full: folders in order, headers, params, bodies, auth, scripts and environments. .bru collections import as before, and a folder can mix the two.' },
      { kind: 'fix', area: 'Import', text: 'A Bruno JSON export imports as Bruno instead of failing as "Not a valid Postman Collection v2.1 file". A request it exported empty is read from its file when that is still on disk.' },
      { kind: 'feature', area: 'Import', text: 'Picking any Bruno file in the Import dialog — a .bru or .yml request, bruno.json, opencollection.yml — brings in the whole collection it belongs to.' },
      { kind: 'feature', area: 'Import', text: 'Every import writes what it did to DevTools → Console — the format, the counts, what did not come across — and to the audit log. A file Daakia does not recognise says what was tried.' },
      { kind: 'fix', area: 'Import', text: 'Older .bru collections: form-urlencoded bodies send in the right mode, and folder.bru is no longer imported as a request.' },

      // ── REST ──
      { kind: 'fix', area: 'REST', text: 'Ctrl+V pastes into the URL bar and header values inside VS Code. The 3.4.0 fix held in the browser build only.' },
      { kind: 'fix', area: 'UI', text: 'In VS Code every Daakia shortcut ran twice: Ctrl+N opened two tabs, Ctrl+W closed two, Ctrl+Shift+I opened the import dialog twice. Each runs once now.' },
      { kind: 'change', area: 'UI', text: 'The browser\'s own right-click menu no longer opens anywhere in Daakia, inside VS Code included: a right-click shows Daakia\'s menu or nothing.' },
      { kind: 'fix', area: 'UI', text: 'Red menu items such as Delete folder show the hand cursor, and one that is turned off no longer looks clickable.' },

      // ── Workspaces ──
      { kind: 'change', area: 'Workspace', text: 'In a read-only workspace the Import menu shows a short Read only tag instead of a paragraph, and its submenus are locked too.' },
      { kind: 'fix', area: 'Workspace', text: 'The Import shared flyout stays open while the pointer moves across to it.' },
    ],
  },
  {
    version: '3.4.0',
    date: '2026-10-31',
    headline: 'Finding things in a pod, and the reported rough edges: a file search that finds what find / finds, split panes that keep streaming, and downloads that work and ask where they go.',
    lines: [
      // ── Files in a pod ──
      { kind: 'feature', area: 'dk8s', text: 'Explorer → Files has a filter: the folder narrows as you type and the match is marked, like the Logs tab — text or /regex/. With nothing matching it offers Search the whole pod.' },
      { kind: 'change', area: 'dk8s', text: 'File search streams hits as find prints them, and Stop keeps what was found — no 30-second give-up. A name is matched the way find -name matches it, /proc and /sys are skipped, and any depth is the default.' },
      { kind: 'feature', area: 'dk8s', text: 'Explorer → Search: Whole pod or This folder, Files, Folders or Both, match case, and your recent searches. A folder hit opens the folder.' },
      { kind: 'change', area: 'dk8s', text: 'Explorer downloads ask where to save — a Save dialog for a file, a folder picker for a folder — instead of landing in a temp folder.' },

      // ── Logs ──
      { kind: 'fix', area: 'dk8s', text: 'Split panes keep streaming when you press Escape, go Back, open another pod or toggle Following. They used to stop, and still say they were live.' },
      { kind: 'fix', area: 'dk8s', text: 'Download works from the search results page for every choice, from a split pane, and from a downloaded-log tab (a copy of the whole file) — and every download says where it went.' },
      { kind: 'fix', area: 'dk8s', text: 'A read\'s first lines can no longer land after newer ones while the log\'s format is worked out.' },
      { kind: 'feature', area: 'dk8s', text: 'The pod table sorts by any column, ascending or descending, and remembers it.' },

      // ── REST ──
      { kind: 'fix', area: 'REST', text: 'Ctrl+V pastes in the URL bar and header values inside VS Code again.' },
      { kind: 'feature', area: 'REST', text: 'Hover or click the URL bar to see the resolved URL; Timeline and Network log show the URL that was actually sent.' },
      { kind: 'fix', area: 'REST', text: 'Pre-flight no longer flags {{baseUrl}}/users, {{id}}, a URL in the query, or a Content-Type Daakia sends for you.' },
      { kind: 'fix', area: 'REST', text: 'Show code includes JSON bodies, with their Content-Type.' },
      { kind: 'feature', area: 'History', text: 'The suggestion above History can be hidden until Daakia reopens, for today or for 7 days. Secret warnings still show.' },

      // ── Everywhere ──
      { kind: 'change', area: 'UI', text: 'The refresh icon turns clockwise, and the AI chat\'s pod picker reads as checkboxes, not emoji.' },
    ],
  },
  {
    version: '3.3.0',
    date: '2026-10-05',
    headline: 'dk8s learns to read a log: what a line names, which logger wrote it, what ran around it, and how to reach the pod — with a Daakia AI that can ask the cluster itself.',
    lines: [
      // ── Reading a log ──
      { kind: 'feature', area: 'dk8s', text: 'Open logs downloads a pod\'s whole log — live and its rotated archive files, in time order — into a tab that pages from disk. Every Logs-tab feature works on it, and the file is deleted when the tab closes.' },
      { kind: 'feature', area: 'dk8s', text: 'A line with a JSON, XML, key-value or YAML payload reads as its sentence, with the payload a click away as a tree, pretty or raw. Folded stack traces put your own frames first.' },
      { kind: 'feature', area: 'dk8s', text: 'Ctrl+F finds in the log without filtering anything away; lines can be selected by number and copied with their time and level; every row offers Copy line and a link to itself.' },
      { kind: 'feature', area: 'dk8s', text: 'Following pauses: the screen holds still while the stream keeps running, and Resume lets in what arrived. It lets go only when you scroll up.' },
      { kind: 'feature', area: 'dk8s', text: 'Errors… on a pod\'s right-click menu shows the last 10, 30 or 60 minutes of ERROR — several pods open as a split.' },

      // ── Search ──
      { kind: 'feature', area: 'dk8s', text: 'A search hit knows its thread, logger and MDC. Click one and the rail lists what it names: Follow a value across every searched pod, add it as a column, or chart a timing.' },
      { kind: 'feature', area: 'dk8s', text: 'Window reads every line from every searched pod in the minutes around a hit and counts what ran, using your determinants — on your machine, no AI.' },
      { kind: 'feature', area: 'dk8s', text: 'Live or archive: the results page tags each row with where it came from, and the left rail filters by source with a count for each. Follow and Window opened from an archived line read the archive too.' },
      { kind: 'feature', area: 'dk8s', text: 'The results page narrows like a log — several pods at once, a logger that toggles, counts that follow the filters, Reset filters — and Download offers On screen first.' },

      // ── Loggers ──
      { kind: 'feature', area: 'Loggers', text: 'The Loggers tab is a catalogue of every logger with its level, events and patterns. Add loggers from a project, the pod or Actuator; add patterns by pasting the logger call or scanning the repository.' },
      { kind: 'feature', area: 'Loggers', text: 'Marked patterns tint their lines in the Logs tab and split the log by the values in them. Determinants turn a pattern into an answer to "what ran", with a builder in Settings → DK8S → Determinants.' },
      { kind: 'feature', area: 'Loggers', text: 'Loggers, determinants and custom fields travel with a shared workspace. While a forward reaches Actuator, a logger\'s level can be changed on the running app and is put back on its own.' },

      // ── Ask the log ──
      { kind: 'feature', area: 'Ask the log', text: 'A question over the log, answered with the lines behind it — each a click from the Logs tab. The scope comes from the question ("since 09:30", "since the last restart"), and at most 2,000 lines go to the AI unless you allow more.' },

      // ── Port forwarding ──
      { kind: 'feature', area: 'Port forwarding', text: 'A pod\'s port on this machine, bound to 127.0.0.1: forwards that reconnect, follow a rollout, reach a Service, and are saved in sets with the workspace.' },
      { kind: 'feature', area: 'Port forwarding', text: 'Use the forward from Daakia: a new request on it, an environment variable that follows the port, its OpenAPI imported, Actuator, a debugger, or copied as a .env line or JDBC URL.' },
      { kind: 'feature', area: 'Port forwarding', text: 'Production asks first, and the Load Tester, Bulk URL Tester and collection runner refuse a production forward unless you allow it for that run.' },

      // ── Python ──
      { kind: 'feature', area: 'Python', text: 'A Python tab in the pod: a synced script library, Run with the container\'s own python3, and Debug through pdb with breakpoints, variables and a call stack. The container checks the script and offers completion from what is really installed.' },
      { kind: 'feature', area: 'Python', text: 'A Scripts screen runs one script on several pods and compares the outputs; a connectivity test reports DNS, TCP and HTTP from inside the container.' },

      // ── Daakia AI ──
      { kind: 'feature', area: 'Daakia AI', text: 'The AI tab, rebuilt: saved conversations in a History-style rail, a model per tab, a / prompt palette, Stop and Retry, and conversations in tabs of their own.' },
      { kind: 'feature', area: 'Daakia AI', text: 'It can ask the cluster — search the watched pods\' logs and archives and run read-only kubectl — and shows every step it took. A command that would change the cluster is only ever proposed.' },

      // ── Everywhere ──
      { kind: 'change', area: 'dk8s', text: 'Back walks the way you came; the pod grid has All | Pod | CronJob; Settings → DK8S → Logs is a branch of its own pages.' },
      { kind: 'change', area: 'UI', text: 'Every copy shows a green tick that draws itself. dui 1.0.15 → 1.0.17.' },
      { kind: 'fix', area: 'dk8s', text: 'Archive search no longer reads a timestamp as a file name; Escape goes to the menu it was pressed in, not the pod behind it; light theme has every dk8s colour.' },
      { kind: 'change', area: 'Wiki', text: 'New dk8s pages: Port Forwarding, Loggers & Fields, and Reading a Log.' },
    ],
  },
  {
    version: '3.2.0',
    date: '2026-09-22',
    headline: 'Working with other people: a Git Sync that cannot conflict, workspaces you can share, a proxy that holds inside VS Code, and a database two Daakias can open at once.',
    lines: [
      // ── Sharing ──
      { kind: 'feature', area: 'Git Sync', text: 'Every install has a sync id and a name, and writes only its own folder. Two people syncing at the same moment never touch the same file, so there is nothing for git to conflict on.' },
      { kind: 'feature', area: 'Git Sync', text: 'Private by default. Only you import your own folder, and because anyone who can clone the repository can read it, history leaves with credentials redacted — Authorization and cookie headers, auth-tab values, secret variables, api keys in a query.' },
      { kind: 'feature', area: 'Workspaces', text: 'Share a workspace with your team: its collections and environments are published, history never is, and teammates see it in their switcher under your name.' },
      { kind: 'feature', area: 'Workspaces', text: 'A teammate\'s workspace opens read-only and follows their changes on every sync. You can send its requests and fill in the secrets that arrive blank; the controls that would change it are disabled rather than hidden, so you can see what it is you cannot do.' },
      { kind: 'feature', area: 'Workspaces', text: 'Import shared makes an editable workspace of your own instead — a dialog lists the collections and environments to take, with a name that says who it came from.' },

      // ── The database ──
      { kind: 'fix', area: 'Storage', text: 'Two Daakias can have the database open at once. Every write lands through a temporary file and a rename, so a kill mid-save can no longer leave a half-written database, and a second window that saved meanwhile is noticed rather than overwritten.' },
      { kind: 'fix', area: 'History', text: 'The Bin restores a request to the workspace it was deleted from, not to whichever one happens to be open.' },
      { kind: 'fix', area: 'History', text: 'Delete dialogs say what they will actually delete, and the counts beside them follow the data rather than the last time the panel was opened.' },
      { kind: 'fix', area: 'AI', text: 'The Workspace page\'s History sub-tab is workspace-scoped like the rest of it: another workspace\'s AI conversations no longer show up in this one\'s group.' },

      // ── The network ──
      { kind: 'fix', area: 'Proxy', text: 'Daakia\'s proxy is honoured inside VS Code for every protocol that uses it. VS Code replaces an extension\'s HTTP agent with its own, which silently dropped the proxy — requests now tunnel through it explicitly, and a 407 says it needs credentials instead of failing as a timeout.' },
      { kind: 'change', area: 'UI', text: 'dui 1.0.15: the colour picker\'s swatch fills its square.' },
    ],
  },
  {
    version: '3.1.1',
    date: '2026-09-17',
    headline: 'dk8s stops guessing: it says what it ran, finds what a pod still holds, and notices when it has been talking to nobody.',
    lines: [
      // ── Search ──
      { kind: 'feature', area: 'dk8s', text: 'Search what a pod still holds, not just its tail. Search Everywhere greps inside the container, over the log directory the pod actually mounts, so a line rotated out of kubectl logs is still found.' },
      { kind: 'feature', area: 'dk8s', text: 'A configured log path is a path inside the pod, checked against a pod you name — not a host path guessed from a mount table.' },
      { kind: 'feature', area: 'dk8s', text: 'A search result is a page, not a dialog — the same log view, with the same filter, level chips, field rail, stack folding, wrap and Analyze.' },
      { kind: 'feature', area: 'dk8s', text: 'Download a result by time and by how much of it you want. The window opens on the span the hits cover, and ±100 through ±10,000 surrounding lines is a choice.' },
      { kind: 'feature', area: 'dk8s', text: 'Find a logger and keep what is around it, with a window that can be bounded at both ends.' },

      // ── Logs ──
      { kind: 'feature', area: 'dk8s', text: 'Follow several pods at once, side by side. Two to four panes, each a complete log view with its own filter, tail and Following — side by side, stacked or a grid, with a draggable divider on every boundary.' },
      { kind: 'feature', area: 'dk8s', text: 'A link to a pod and to one line of its log. Right-click a line, Copy link, send it: the recipient lands on that pod with that line highlighted. It carries the timestamp and the text, never a line number, because kubectl logs is a moving window over a file that rotates.' },
      { kind: 'feature', area: 'dk8s', text: 'How many lines, and how far the context reaches, are settings — Settings → DK8S → Logs — rather than numbers baked into the view.' },

      // ── Pods ──
      { kind: 'feature', area: 'dk8s', text: 'Filter the pod list by cluster, namespace and app as well as by type. Each facet counts against what the others already allow, and chips say what is in force.' },
      { kind: 'feature', area: 'dk8s', text: 'Every row says what kind of thing it is — DEPLOYMENT, CRONJOB, NODE — in both the cards and the table.' },
      { kind: 'feature', area: 'dk8s', text: 'A CronJob run is badged as one and hidden by default; finished runs stopped counting as pods needing attention.' },
      { kind: 'feature', area: 'dk8s', text: 'Starring stars the app rather than the pod, so a star survives a rollout. A long press starts a selection and Escape ends one.' },

      // ── Commands ──
      { kind: 'feature', area: 'dk8s', text: 'The command audit says how long each call took, grouped by verb with a median, a worst case and a total — which is how top pods was found to be 324 of 494 calls in one session.' },
      { kind: 'feature', area: 'dk8s', text: 'Command Config decides which kinds of call the Commands tab lists.' },

      // ── Speed ──
      { kind: 'change', area: 'dk8s', text: 'A log opens with one kubectl call instead of three, and the pod grid paints from the cheap list first — the table a terminal is fast at — filling in from the full one when it lands.' },
      { kind: 'change', area: 'dk8s', text: 'A watch no longer fetches every pod list twice. --watch replays the entire current state before it starts watching; --watch-only does not. Measured on four pods: 23,372 bytes replayed against 0.' },
      { kind: 'change', area: 'dk8s', text: 'CPU and memory are asked for rather than polled. live keeps them current when you want that, stops when the panel is not in front, and backs off while the numbers stand still.' },

      // ── Reliability ──
      { kind: 'fix', area: 'dk8s', text: 'A watch that had gone deaf is found and restarted. A kubectl get --watch can be alive and receiving nothing — a slept laptop, a dropped VPN — and nothing on screen said so.' },
      { kind: 'fix', area: 'dk8s', text: 'A watch that was talking to a page that had gone. A webview reload does not restart the host, so a watch kept posting into the channel of the page that started it: one replayed snapshot, then silence.' },
      { kind: 'fix', area: 'dk8s', text: 'Refresh ends. It said "refreshing" until a snapshot arrived and cleared nowhere else, so a failed list left the word on screen forever.' },
      { kind: 'fix', area: 'dk8s', text: "A cluster's namespaces sit together instead of interleaving with another cluster's by name." },
      { kind: 'fix', area: 'dk8s', text: 'Closing a split down to one pod opens that pod properly, with its Overview, Terminal, Doctor and Explorer, rather than leaving it in a pane.' },
      { kind: 'fix', area: 'dk8s', text: 'An export says where it went before the notice goes away, a metrics poll is no longer reported as a command you ran, and the context ladder stops where the lines do.' },

      // ── Everywhere ──
      { kind: 'fix', area: 'Editing', text: 'Ctrl+V pastes again, in every field in the app — a URL bar, a JSON body, a script, a header value. Copy and Cut always worked because they push text out, which needs no permission; a webview denies the clipboard-read that paste needs, so the keystroke did nothing at all. It now takes the same route right-click → Paste already took, through the extension host.' },

      // ── dkgh ──
      { kind: 'fix', area: 'dkgh', text: "A bar chart's count stays inside its card. The stacked track was sized as a share of the whole row rather than of the space left in it, so the longest row pushed its number past the border." },
    ],
  },
  {
    version: '3.1.0',
    date: '2026-09-15',
    headline: 'Point daakia at a repository and it reads the routes out of the source.',
    lines: [
      { kind: 'feature', area: 'Code Scan', text: 'Build a collection from your code. Give it a folder and every route declared in it comes back as a request — Spring Boot, Express, Hapi.js, Next.js, FastAPI and Flask, out of the box.' },
      { kind: 'feature', area: 'Code Scan', text: 'It says how it knows. Every field is marked: read from the source and where, resolved through a custom annotation or a mounted router, taken from an example, or generated to satisfy a validation constraint.' },
      { kind: 'feature', area: 'Code Scan', text: 'Your own annotations are followed — a @TestClientApiController that is @RestController underneath resolves through four levels, and @AliasFor renames are honoured.' },
      { kind: 'feature', area: 'Code Scan', text: 'The base URL is the one the service runs on: its port and its context path, from the profile you picked. Profiles are chosen, not merged, because they disagree on purpose.' },
      { kind: 'feature', area: 'Code Scan', text: 'An environment arrives with the collection, holding {{baseUrl}} — without it the collection points at nothing.' },
      { kind: 'feature', area: 'Code Scan', text: 'One folder per source file, matching the groups the review screen showed you. Internal and actuator endpoints are listed but never arrive ticked.' },
      { kind: 'feature', area: 'Code Scan', text: 'Re-scanning a collection you have worked in shows you added, updated, conflict, orphaned and unchanged before anything is written. Matched on method and path, so renaming a request does not orphan it.' },
      { kind: 'feature', area: 'Code Scan', text: 'Your edits are never overwritten silently, and nothing is ever deleted — a removed route and a moved file look identical from here, so an orphan is marked and left.' },
      { kind: 'feature', area: 'Settings', text: 'Code Scan, under Advanced: the file cap, folders to skip, which parsers to run, and what the review screen arrives with ticked — leading with what a scan does, which is open files and nothing else.' },
      { kind: 'feature', area: 'dk8s', text: 'An Access tab in the explorer, with one list of what you can and cannot do in a namespace instead of the same question answered three ways in three places.' },
      { kind: 'fix', area: 'dk8s', text: 'Every command dk8s runs is written down, including the ones that were refused — a silent refusal made a permissions problem look like a bug.' },
      { kind: 'fix', area: 'dk8s', text: 'A command card appears when the command starts, not when it finishes, so a long wait shows what it is waiting on.' },
      { kind: 'fix', area: 'dk8s', text: 'A cluster nobody is on stopped answering for one you are: contextless commands were exempt from the cluster filter.' },
      { kind: 'change', area: 'dk8s', text: 'The 25-second verdict is yours to set. A slow cluster was being called broken on a timeout nobody chose.' },
      { kind: 'fix', area: 'REST', text: 'The toolbar shows the environment that is actually active. It fell back to whichever one sorted first, so a tab could say Default while the right panel said something else.' },
    ],
  },
  {
    version: '3.0.3',
    date: '2026-09-13',
    headline: 'A day spent on everything that was telling you the wrong thing while it worked.',
    lines: [
      { kind: 'fix', area: 'AI', text: 'A refused connection says which port refused it, instead of reporting that the model did not answer a question that was never sent.' },
      { kind: 'feature', area: 'dk8s', text: 'Quick Search remembers what it ran and the pods it ran over — one click restores both, and re-picks the pods that are still there.' },
      { kind: 'change', area: 'dk8s', text: 'That history lives in the search box itself, as suggestions, with Clear all on its heading — and Logs and Files keep their own, so one does not bury the other.' },
      { kind: 'fix', area: 'dk8s', text: 'The namespace picker no longer says a cluster is empty while it is still being read.' },
      { kind: 'fix', area: 'dk8s', text: 'Pressing Watch keeps you on the pods. A cluster list that arrived late was dragging you back to the namespace picker fifteen seconds in.' },
      { kind: 'fix', area: 'dk8s', text: 'The AI panel scrolls. Its cards were being squashed to fit, so nothing ever overflowed and there was nothing to scroll.' },
      { kind: 'feature', area: 'dk8s', text: 'Every question and answer folds on its own, the question carries who asked it, and the answer says what answered.' },
      { kind: 'fix', area: 'dk8s', text: 'A follow-up stopped erasing the evidence it was asking about, and “what was sent” shows what was sent.' },
      { kind: 'change', area: 'dk8s', text: 'Every wait that owns a panel — kubectl, namespaces, pods, retries — is the same size and says what it is waiting for.' },
      { kind: 'fix', area: 'dkgh', text: 'A comment’s #14 is a link, opens inside dkgh, and survives the composer — it used to be escaped on the way to GitHub and quietly stop linking.' },
      { kind: 'change', area: 'dkgh', text: 'One Generate button that generates, says it is working, and stops offering to do again what it has just done.' },
      { kind: 'feature', area: 'dkgh', text: 'What the AI proposed is reviewed field by field — every field of the template, whose value each one is, and an editor on each rather than take it or leave it.' },
      { kind: 'feature', area: 'dkgh', text: 'A screenshot goes in the field you paste it into. Ctrl+V into Evidence, and it is written under Evidence.' },
      { kind: 'fix', area: 'dkgh', text: 'Every field you filled is actually filed. The composer ran on the proposed template while the body was built from one nothing ever set, so template answers were shown, counted — and then dropped.' },
      { kind: 'feature', area: 'Settings', text: 'An About screen: which version you are on, what is new in it, and what came before. There is an ⓘ under the gear that opens it.' },
      { kind: 'feature', area: 'Settings', text: 'dk8s and dkgh can be taken off the toolbar, each from its own General page.' },
      { kind: 'change', area: 'Settings', text: 'The AI audit keeps the whole exchange — the full request, the full response, the headers and the metadata — rather than a truncated echo of it.' },
      { kind: 'change', area: 'Everywhere', text: 'One chip, in fifty switchable styles, with its padding and its centring fixed — and light mode stopped drawing a box around every tab strip.' },
    ],
  },
  {
    version: '3.0.2',
    date: '2026-09-13',
    headline: 'Five things that were quietly wrong, and a listing that can be measured.',
    lines: [
      { kind: 'fix', area: 'Editor', text: 'The editor tab has its icon back. It pointed into media/, which 3.0.0 began excluding from the package so the README’s GIFs would stop shipping inside the extension.' },
      { kind: 'fix', area: 'dk8s', text: 'No more offering clusters you deleted. A context removed from your kubeconfig was remembered forever and queried on every refresh.' },
      { kind: 'fix', area: 'dk8s', text: 'Nothing spins forever. A cluster that had already refused looked identical to one still being asked; both now say which, and silence gets its own answer after twenty-five seconds.' },
      { kind: 'fix', area: 'Workspace', text: 'Closing a tab is remembered. The snapshot was written two seconds after a change, and closing the panel inside that window took the pending save with it.' },
      { kind: 'fix', area: 'Build', text: 'Builds are reproducible. The design system resolved through a path on one machine rather than from the registry — nothing shipped differently, it simply could not be rebuilt anywhere else.' },
      { kind: 'change', area: 'Marketplace', text: 'Searchable as a REST client: the listing carries the words people actually search for, and a rank probe asks the Marketplace where it really appears for them — measured rather than guessed at.' },
    ],
  },
  {
    version: '3.0.1',
    date: '2026-09-12',
    headline: 'The listing, rewritten so the extension can be found.',
    lines: [
      { kind: 'change', area: 'Marketplace', text: 'Named and described as what it is — a REST and HTTP client for VS Code — with the protocols, the Kubernetes dashboard and the GitHub board said in the words people search for.' },
      { kind: 'change', area: 'Docs', text: 'The README rebuilt around what each surface actually does, rather than a feature list.' },
    ],
  },
  {
    version: '3.0.0',
    date: '2026-09-12',
    headline: 'dk8s and dkgh — two surfaces that are not an API client at all.',
    lines: [
      { kind: 'feature', area: 'dk8s', text: 'Kubernetes in the editor: pods watched live, logs with structure, a real terminal in the container, a file explorer, and search across every watched pod.' },
      { kind: 'feature', area: 'Doctor', text: 'Open a heap dump, a thread dump or a flight recording and get a verdict — dominators, leak suspects, deadlocks, CPU hot spots — with the AI able to ask for another view.' },
      { kind: 'feature', area: 'dkgh', text: 'One repository’s issues as a board in four shapes, with saved views, a team view, insights and export — filed through the official gh CLI, so the credential stays in the OS keychain.' },
      { kind: 'feature', area: 'Workspaces', text: 'Collections, environments and history belong to a project rather than to the app.' },
      { kind: 'feature', area: 'AI', text: 'An audit trail behind every call, and redaction that catches dotted property names before anything leaves the machine.' },
      { kind: 'change', area: 'Compatibility', text: 'The major bump is the shape of the app, not the file formats — collections, environments and mock configs from 2.x load unchanged.' },
    ],
  },
  {
    version: '2.0.2',
    date: '2026-07-31',
    headline: 'Git sync grows into a real sync engine, with encrypted secrets and a bin.',
    lines: [
      { kind: 'feature', area: 'Git Sync', text: 'A fixed local clone, encrypted secrets, and more of the workspace carried across machines.' },
      { kind: 'feature', area: 'Bin', text: 'A recovery bin, so a deleted collection is a decision you can take back.' },
      { kind: 'feature', area: 'GraphQL', text: 'An interactive schema explorer beside the query.' },
    ],
  },
  {
    version: '2.0.1',
    date: '2026-07-30',
    headline: 'Bug fixes from real-world use of 2.0.0. No new features.',
    lines: [
      { kind: 'fix', area: 'REST', text: 'The request and response split resizes on REST, GraphQL and MCP the way it already did everywhere else.' },
    ],
  },
  {
    version: '2.0.0',
    date: '2026-07-30',
    headline: 'A full redesign, stateful mocking, an in-app wiki, and git-native sync.',
    lines: [
      { kind: 'change', area: 'Everywhere', text: 'The whole UI moved onto @salilvnair/dui, one shared component library, so a control means the same thing on every screen.' },
      { kind: 'feature', area: 'Mock Server', text: 'Mocks from a collection or an OpenAPI document, with state machines for flows that have to remember.' },
      { kind: 'feature', area: 'Git Sync', text: 'Collections and environments synced through a git repository you own.' },
      { kind: 'feature', area: 'Wiki', text: 'The documentation, in the app, beside the thing it documents.' },
    ],
  },
  {
    version: '1.0.3',
    date: '2026-06-08',
    headline: 'MCP against several servers at once, and WebSocket that reconnects.',
    lines: [
      { kind: 'feature', area: 'MCP', text: 'Several servers per tab, with auth, Claude Desktop config import, and a catalogue of twenty to add in one click.' },
      { kind: 'feature', area: 'WebSocket', text: 'Auto-reconnect with backoff, and saved message templates.' },
    ],
  },
  {
    version: '1.0.2',
    date: '2026-05-31',
    headline: 'Every protocol in one client.',
    lines: [
      { kind: 'feature', area: 'GraphQL', text: 'Schema introspection, an explorer, variables and subscriptions.' },
      { kind: 'feature', area: 'Real time', text: 'WebSocket, SSE and Socket.IO, each with its own transcript.' },
      { kind: 'feature', area: 'SOAP', text: 'Envelope editor, WSDL import, WS-Security and XSD validation.' },
      { kind: 'feature', area: 'AI', text: 'Explain a response, ask a follow-up, write assertions in a sentence, generate types.' },
    ],
  },
  {
    version: '1.0.0',
    date: '2026-05-22',
    headline: 'Daakia, a REST client that lives in the editor.',
    lines: [
      { kind: 'feature', area: 'REST', text: 'Requests, headers, params and bodies; a response viewer with a JSON tree, headers, cookies and a timeline.' },
      { kind: 'feature', area: 'Workflow', text: 'Tabs with an unsaved marker, history in SQLite, and the keyboard shortcuts you already use.' },
    ],
  },
];

/** The release the About screen leads with. */
export const CURRENT_RELEASE = RELEASES[0];

/** `2026-09-13` → `13 September 2026`, without pulling in a date library. */
export function formatReleaseDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const month = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                 'August', 'September', 'October', 'November', 'December'][m - 1];
  return `${d} ${month} ${y}`;
}
