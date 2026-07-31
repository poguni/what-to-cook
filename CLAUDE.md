# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

뭐 먹지? (WhatToCook) is a minimal Node.js/Express app: the user uploads a fridge photo (or
types ingredients directly), the backend sends them to an LLM via OpenRouter, and recipe
suggestions with calorie/difficulty tags are shown in a 3-column styled page.

Formerly named "Chef & My Fridge" — renamed because that name collides with an existing TV
show. If you find leftover references to the old name outside code comments/git history, they
should be updated.

## Commands

- `npm install` — install dependencies
- `npm start` (or `node server.js`) — run the server on `http://localhost:3000` (override with `PORT`)

There is no build step, linter, or test suite configured.

## Architecture

- `server.js` — single Express server. Loads `OPENROUTER_API_KEY` (required),
  `OPENROUTER_TEXT_MODEL` (defaults to `google/gemma-4-26b-a4b-it:free`), and
  `OPENROUTER_IMAGE_MODEL` (defaults to `google/gemma-4-26b-a4b-it:free` as well — the
  vision-specific `google/gemma-4-31b-it:free` free tier was rate-limiting too often, so both
  endpoints were pointed at the same model) via `dotenv`. Serves `public/` as static files.
  `callOpenRouter()` wraps OpenRouter's `chat/completions` call with a retry (2 attempts, 3s
  delay) on HTTP 429, since the free-tier models share a rate limit pool that gets hit fairly
  often.
  - `POST /api/recipe` — takes `{ ingredients: string[] }`, builds a Korean prompt (asks for
    2-3 recipes with estimated calories and difficulty), calls the text model, returns
    `{ recipe: string, model: string }`.
  - `POST /api/recognize-ingredients` — takes `{ image: dataUrl }` (base64 data URL, hence the
    `10mb` JSON body limit), calls the image model asking for a comma-separated ingredient
    list (or the literal `NONE`), returns `{ ingredients: string[] }`.
  - OpenRouter/network errors are logged server-side with detail but only a generic message is
    sent to the client — never leak the API key or raw upstream error bodies in responses.
  - `POST/GET /api/profiles` — create/list nickname-based profiles (no auth, no password).
  - `POST/GET /api/profiles/:userId/recipes`, `DELETE /api/profiles/:userId/recipes/:recipeId`
    — save/list/delete recipes for a profile. Recipe title is auto-derived from the body text
    if not supplied.
- `lib/store.js` — flat-file JSON persistence for profiles/recipes (no database). Reads/writes
  `data/users.json` and `data/recipes/<userId>.json` wholesale on every call — fine at this
  app's scale, not safe under heavy concurrent writes (see Step 3 PRD).
- `public/index.html` + `public/style.css` + `public/app.js` — static frontend, no build
  tooling. 3-column layout (`.app-shell` CSS grid): left sidebar (profile create/switch,
  saved-recipe count, HTML export button), center workspace (photo dropzone/upload +
  ingredients textarea + generate button), right results panel (current recipe cards + saved
  recipe cards). Display font is `Do Hyeon` (Google Fonts, weight 400 only — do not request
  bold/700, it doesn't exist and forces ugly synthetic-bold glyph fallback for Hangul), body
  font is `Pretendard Variable` (jsDelivr CDN).
  - `app.js` parses the free-text `/api/recipe` response into individual recipe cards by
    splitting on `### N. 제목`-style headings (`parseRecipeResponse`/`extractRecipeMeta`);
    falls back to one card if the model didn't use that format. Calorie/difficulty lines are
    matched by keyword (`칼로리`/`난이도`) anywhere in the line, not anchored to line start,
    since the model's label text before the keyword varies (e.g. "예상 칼로리:", "만들기
    난이도:").
  - All model/user-sourced text is escaped via `escapeHtml()` before being inserted through
    `innerHTML` — a minimal markdown-lite renderer (`renderMarkdownLite`) then re-adds a small,
    controlled set of tags (`<strong>`, `<ul>/<ol>/<li>`, `<p>`). Never widen that regex-based
    renderer to allow raw HTML through.
  - The sidebar's "결과 HTML로 저장" button (`buildExportHtml`) bundles the uploaded photo
    (already a base64 data URL, so it's self-contained), the ingredient list, and the parsed
    recipe cards into one standalone downloadable HTML file — entirely client-side, no server
    round-trip. Downloaded filename is `WhatToCook_YYYY-MM-DD.html`.

## Secrets

- `.env` holds `OPENROUTER_API_KEY` and is gitignored — never commit it, print its value, or
  echo it into logs.
- `data/` (user profiles and saved recipes) is also gitignored — it's local user data, not
  project source.
- If OpenRouter calls fail with HTTP 402, it's an account credit issue
  (https://openrouter.ai/settings/credits), not a code bug. HTTP 429 on the free models is
  expected occasionally (shared upstream rate limit) and is already retried once in
  `callOpenRouter()`.

## Testing notes

- When testing endpoints from Git Bash on Windows, prefer a Node `fetch` one-liner over
  `curl -d` with inline Korean text — `curl`'s argument passing through Git Bash can mangle
  UTF-8 and silently send garbled JSON.
- For visual/UI changes, Playwright (`npx playwright install chromium`) is available in this
  environment for headless screenshot testing — useful since there's no other browser access
  here.
