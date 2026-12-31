# Security

Libreta is one plain HTML/CSS/JS app shipped three ways — in a browser, in a Tauri
desktop window, and in a Tauri Android shell. It is **local-first**: every feature
works with no account and no connection, and the user's notes live on their device.

**Sync is optional.** A user may sign in to keep a copy in their own Supabase
account so their other devices can catch up. Signed out, the app makes no network
calls of its own beyond the daily update check.

That gives three areas to defend: content arriving from outside must not run code;
the desktop/Android shells must not expose more of the machine than they need; and
for users who do sign in, the account boundary must hold.

---

## Cross-site scripting (XSS) — the main risk for an editor

Hostile content can arrive by paste or drag, an imported backup, sync, a shared
workspace folder, or a title fetched from the web. Two independent layers in
[`js/core/security.js`](js/core/security.js) deal with it:

- **Records are cleaned where they enter the workspace.** `cleanDoc` / `cleanTbl` /
  `cleanSetting` run on everything `DB.load` and `DB.replaceAll` take in, and on sync
  records, imported backups, folder settings and pasted blocks. Ids become plain
  tokens (they are used in handlers, storage paths and file names), colours must be
  colours, addresses must use a safe scheme, and rich text goes through
  `sanitizeHtml`, which rebuilds every element from an allow-list. A page is never
  dropped by cleaning: sync would read that as a deletion.
- **Values are escaped for the place they are shown.** `escHtml` for text and
  attributes, **`escJs` for a string inside an inline handler** (`onclick="f('…')"`),
  `cssColor` for colours, `srcFor` for stored media, `safeUrl` for links. `escHtml` is
  not enough inside a handler, because the browser decodes entities before running it.

Stored files are only ever given an address through `inertBlob`: SVGs lose their
scripts and HTML/XML attachments become plain downloads, so opening one can't run code
in the app's origin.

`npm run test:security` plays these attacks (and the ones below) against a local copy
of the app, with harmless payloads in every field on every screen. Run it after
touching anything that builds markup or handles sign-in and sync.

Inside the desktop shell a successful XSS would also reach whatever the shell
exposes to the page, which is why that surface is kept tiny (next section).

## What the page is allowed to do on the machine

Tauri's capability system ([`src-tauri/capabilities/default.json`](src-tauri/capabilities/default.json))
grants the main window the following beyond the core window API:

| Permission | Why |
|---|---|
| `dialog:allow-save` | Native Save dialog for Export, Publish and attachment downloads |
| `dialog:allow-open` | Native folder picker for "Keep my notes in a folder" |
| `fs:allow-read-file`, `read-text-file`, `read-dir`, `exists` | Read the workspace folder |
| `fs:allow-write-file`, `write-text-file`, `mkdir`, `rename`, `remove` | Write pages, media and settings into it (write-then-rename), and delete files for pages the user deleted |
| `opener:default` | Open `http(s):` / `mailto:` / `tel:` links in the system browser |
| `deep-link:default` | Receive the `libreta://auth-callback` URL a provider redirects to after sign-in. Sign-in itself happens in the real browser — the webview never hosts a provider's login form |

**None of the `fs` permissions carry a path scope of their own.** A path becomes
accessible only when the user picks it in a native dialog: a Save dialog grants
that one file; the folder picker grants that folder recursively. The
`persisted-scope` plugin remembers those grants across launches so the workspace
folder opens again without asking. The page can never read or write anywhere the
user did not explicitly choose. No shell, no process spawning. Everything above is
used from two files, `js/core/platform.js` and `js/core/workspace.js`.

Within the workspace folder, file names are derived from record ids that must
match `^[A-Za-z0-9_-]+$` — an imported backup cannot smuggle `../` into a path.

## The app window stays the app

- **Navigation guard** (`src-tauri/src/lib.rs`): the webview may only navigate to the
  app's own origin (`tauri://localhost` / `https://tauri.localhost`) and the YouTube
  embed hosts allowed by `frame-src`. Any other navigation is refused, so a link in a
  page, a dropped URL or a redirect can never replace the workspace with a web page.
- **Click interception** (`js/core/platform.js`): every external anchor is routed to
  the system browser before it can navigate; unhandled file/URL drops are swallowed.

## Content-Security-Policy

The website's policy is a `<meta>` tag in `index.html`, `landing.html` and
`download.html`. Scripts load only from the site itself: no inline `<script>`, no
remote script, no `eval`, no `javascript:` links; `connect-src` lists the few services
used; `object-src` and `base-uri` are `'none'`. The packaged apps use the policy in
[`src-tauri/tauri.conf.json`](src-tauri/tauri.conf.json) instead, and
`scripts/build-dist.js` removes the meta tag for them.

> **Known limitation:** inline *handlers* are allowed (`script-src-attr
> 'unsafe-inline'`; `script-src 'unsafe-inline'` in the packaged apps) because the UI
> uses `onclick=` throughout. The policy therefore limits what an injected handler can
> load, but does not stop one from running — escaping does. `img-src https:` also
> leaves a way to send data out, because pages may show images from any site. Moving
> handlers to `addEventListener` is the highest-value follow-up.

**Framing.** GitHub Pages can't send `X-Frame-Options`, and a `<meta>` policy can't
forbid framing, so `js/core/auth-callback.js` — the first script on the page — stops the
app from loading inside another site.

## Accounts and sync (only for users who opt in)

Auth and storage are Supabase. The client code holds only the project URL and the
**anon key**, which is public by design — it can do nothing a Row-Level-Security
policy doesn't allow. The `service_role` key must never appear in this repository.

These are the controls that actually matter, and they live in the Supabase
dashboard, not in shipped code — an attacker can call the API directly:

1. **Row-Level Security on Storage** — a signed-in user may read/write only the
   folder named after their own `auth.uid()`. This is what makes the public anon key
   safe. Verify with two accounts that neither can read the other's files.
2. **Auth rate limits** — cap sign-in / sign-up / OTP / recovery per hour.
3. **Bot protection (CAPTCHA)** — so credential stuffing can't hit auth headlessly.
4. **Redirect URL allow-list** — only the real site origins plus the app's own
   `libreta://auth-callback`, so OAuth / magic-link / recovery tokens cannot be
   redirected to an attacker's page.
5. **Leaked-password protection** — the HaveIBeenPwned check on sign-up.

6. **Private Realtime channels** — the "something changed" pulse uses a channel named
   after the user's id. Its messages carry no content and are rate-limited by the
   client, but only a Realtime policy stops a stranger who knows the id from joining.

What the client does itself (`js/cloud/sync.js`):

- **Google sign-in uses PKCE.** The return address carries a one-time code that only the
  window that started the sign-in can use, so a forged link or another app claiming
  `libreta://` gets nothing.
- **Emailed links are checked before use.** They carry a whole session, so someone could
  send a link holding *their* session and collect the victim's notes. Unless this
  browser asked for a link for that address, the app names the account and asks first.
- **Notes stay with their account.** A device remembers which account it synced with; if a
  different one signs in, it asks before anything is uploaded.
- **Sync data is not trusted.** Manifest keys must be well-formed, a record must be the one
  it claims to be, and only the seven synced settings can be written.

`js/cloud/sync.js` also locks the sign-in form for an escalating
cooldown after repeated failures. That only slows guessing through our own UI; items
2 and 3 above are the authoritative controls.

**Signing out ends the session on this device only, and leaves the notes on it.** Setting
a new password through a reset link signs out every other session. Deleting the account's copy is a
separate, double-confirmed action (Danger Zone), which wipes both sides.

## What is *not* in scope

- **A server we run** — there is no application server and no database we query from
  code; Supabase is reached directly from the client through RLS-scoped APIs.
- **Third-party runtime dependencies** — fonts, KaTeX and supabase-js are vendored
  and bundled; nothing is loaded from a CDN.
- **SQL injection** — there is no SQL and no query surface.

## Network activity

Libreta works with no connection at all. Everything it can send is listed here.

| Request | When | Carries |
|---|---|---|
| `api.github.com` — latest release | At most once a day in the installed app, and only while Settings → About has automatic checks on. Also on demand | Nothing. An unauthenticated GET; GitHub sees an IP and user-agent as it would for any page |
| `*.supabase.co` — auth + storage | **Only when the user has signed in.** On boot, on every change (debounced), and on a slow poll | The user's own notes and media, and their session token. Nothing else, and nothing at all while signed out |
| YouTube oEmbed / embeds / thumbnails | Only for pages with a YouTube block | The video ID |
| Images linked from the web | When a page that links to one is shown, including pages from an imported backup | An ordinary image request: that site sees an IP address |
| Link previews (corsproxy.io, codetabs.com, allorigins.win; Google for icons) | **Off by default.** Only after the user turns on Settings → Link previews, and never for addresses that look private (tokens, passwords, local hosts, unguessable paths) | The link's full address; its domain to Google |
| Image-from-URL | Only when the user adds an image by URL | A direct image request; the relay services above only if link previews are on |

Signed out, the update check is the only request Libreta starts by itself, apart from
loading web images and YouTube thumbnails a page contains; it never
downloads or installs anything and can be switched off in Settings → About. Signing
in is what turns on the Supabase traffic, and signing out turns it off again.

## Reporting

Please report vulnerabilities privately: on the GitHub repository, open **Security →
Report a vulnerability**. Don't open a public issue for something that could be used
against people before a fix is out.
