# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

뭐 먹지? (WhatToCook): upload a fridge photo (or type ingredients directly), get recipe
suggestions with calorie/difficulty tags. It is now a **pure static site with no backend** —
the browser calls OpenRouter directly using a visitor-supplied API key, so it deploys as-is to
GitHub Pages (see `README.md` for the deploy steps).

Formerly named "Chef & My Fridge" — renamed because that name collides with an existing TV
show. It also used to be a Node/Express app with server-side profiles and saved-recipe
storage; that version was archived (see below) when the app pivoted to static-only hosting.

## Repo layout

- **Repo root (`index.html`, `style.css`, `app.js`) — this is the deployed site.** No build
  step, no dependencies. GitHub Pages is configured to serve the root of the branch directly
  (not a `/docs` subfolder — GitHub Pages falls back to rendering `README.md` as the homepage
  when it can't find an `index.html` at the folder it's told to serve, which is exactly the bug
  that caused this layout change). Any change meant to reach production goes at the root next
  to these three files.
- `docs/` — project documentation, not a deployed folder (the site lives at the repo root, see
  above). Contains the PRD documents written during earlier development steps
  (`Chef_PRD_Step3.md`, profiles/saved-recipe storage, describes a feature that was since
  removed — see the note at the top of that file) plus `Development_Report.md`/`.html`, a
  running history of how this project evolved. Update the report when making non-trivial
  changes so it stays a useful reference — keep the Markdown as the source of truth and hand-
  sync the HTML version's content (it doesn't build automatically from the Markdown).
- `legacy-node-server/` — the earlier Node/Express version (`server.js`, `lib/store.js`,
  `package.json`, `.env`/`.env.example`) that proxied OpenRouter calls server-side and
  persisted profiles/recipes to local JSON files. Kept for reference only; not part of the
  current deployment. Do not update it in lockstep with the root app unless the user explicitly
  asks to work on the self-hosted server path again.

There is no build step, linter, or test suite. To preview the site locally, serve the repo root
with any static file server, e.g. `npx serve .`.

## Architecture (root — the live app)

- `app.js` calls OpenRouter's `chat/completions` endpoint **directly from the browser**
  (`OPENROUTER_URL`, `TEXT_MODEL`/`IMAGE_MODEL` constants — both default to
  `google/gemma-4-26b-a4b-it:free`). `callOpenRouter(model, messages)` handles the fetch, a
  retry (2 attempts, 3s delay) on HTTP 429, and throws on failure so callers can show a
  friendly message via `friendlyErrorMessage()`.
- **API key**: the visitor's own OpenRouter key, read/written via `getUserApiKey()` /
  `sessionStorage` (key: `chefUserOpenRouterKey`). Never written to localStorage or sent
  anywhere except directly to OpenRouter in the `Authorization` header — there is no server to
  proxy through or log it. It's cleared when the browser tab closes; it persists across a
  same-tab reload (that's how sessionStorage works — don't "fix" this into disappearing on
  reload unless explicitly asked, since that would require dropping sessionStorage entirely
  for an in-memory JS variable and forcing re-entry of the key every reload).
- Recipe generation prompt asks for 2-3 recipes with estimated calories and difficulty in one
  free-text response. `parseRecipeResponse`/`extractRecipeMeta` split that text into individual
  recipe cards on `### N. 제목`-style headings and pull calorie/difficulty out of whatever line
  contains those keywords (matched anywhere in the line, not anchored to line start, since the
  model's label text before the keyword varies — e.g. "예상 칼로리:", "만들기 난이도:"). Falls
  back to one undivided card if the model didn't use that heading format.
- Image recognition prompt asks for a comma-separated ingredient list, or the literal `NONE`
  if no food is visible — `handlePhotoFile` treats `NONE`/empty as "nothing recognized" and
  shows a clear message rather than treating it as an ingredient.
- All model-sourced text is escaped via `escapeHtml()` before being inserted through
  `innerHTML` — a minimal markdown-lite renderer (`renderMarkdownLite`) then re-adds a small,
  controlled set of tags (`<strong>`, `<ul>/<ol>/<li>`, `<p>`). Never widen that regex-based
  renderer to allow raw HTML through.
- The sidebar's "오늘의 레시피 HTML로 저장" button (`buildExportHtml`) bundles the uploaded photo
  (already a base64 data URL, so it's self-contained), the ingredient list, and the parsed
  recipe cards into one standalone downloadable HTML file — entirely client-side. Downloaded
  filename is `WhatToCook_YYYY-MM-DD.html`.
- Layout is a 3-column CSS grid (`.app-shell`): left sidebar (API key input, HTML export
  button, usage steps), center workspace (photo dropzone/upload + ingredients textarea +
  generate button), right results panel (recipe cards). Collapses to a single column under
  980px. Display font is `Do Hyeon` (Google Fonts, weight 400 only — do not request bold/700,
  it doesn't exist and forces ugly synthetic-bold glyph fallback for Hangul), body font is
  `Pretendard Variable` (jsDelivr CDN).
- There used to be a profile/nickname section and a per-recipe "저장하기" button that saved to
  a server-side store — both were removed when the app dropped its backend. Don't reintroduce
  them without also reintroducing a server (see `legacy-node-server/`).

## Deployment

GitHub Pages, "Deploy from a branch", folder `/ (root)`. No secrets, no environment variables,
no build — see `README.md` for exact steps. Paths referenced in `index.html` (stylesheet,
script) must stay relative (no leading `/`) so the site still works if it's ever moved back
under a subfolder or served at a project-pages subpath.

## Testing notes

- When testing endpoints from Git Bash on Windows, prefer a Node `fetch` one-liner over
  `curl -d` with inline Korean text — `curl`'s argument passing through Git Bash can mangle
  UTF-8 and silently send garbled JSON.
- For visual/UI changes, Playwright (`npx playwright install chromium`) is available in this
  environment for headless screenshot testing — useful since there's no other browser access
  here.
- OpenRouter's `chat/completions` endpoint does not block direct browser-origin requests
  (verified via a live cross-origin `fetch` from a test page) — that's what makes the
  static/no-backend architecture possible at all. If OpenRouter ever changes that, the direct
  client-side calls in `app.js` would break and need a proxy again.
