// ---------- Elements ----------
const dropzone = document.getElementById('dropzone');
const photoInput = document.getElementById('photo');
const photoCameraInput = document.getElementById('photoCamera');
const cameraCaptureBtn = document.getElementById('cameraCaptureBtn');
const photoPreview = document.getElementById('photoPreview');
const photoStatusEl = document.getElementById('photoStatus');

const ingredientsEl = document.getElementById('ingredients');
const submitBtn = document.getElementById('submit');
const statusEl = document.getElementById('status');

const introEl = document.getElementById('intro');
const recipeResultsEl = document.getElementById('recipeResults');

const exportHtmlBtn = document.getElementById('exportHtml');
const exportStatusEl = document.getElementById('exportStatus');
const userApiKeyEl = document.getElementById('userApiKey');

const themeToggleBtn = document.getElementById('themeToggle');
const photoRetryBtn = document.getElementById('photoRetryBtn');
const retrySubmitBtn = document.getElementById('retrySubmitBtn');

const favoritesCountEl = document.getElementById('favoritesCount');
const favoritesListEl = document.getElementById('favoritesList');
const favoriteModalEl = document.getElementById('favoriteModal');
const favoriteModalTitleEl = document.getElementById('favoriteModalTitle');
const favoriteModalTagsEl = document.getElementById('favoriteModalTags');
const favoriteModalBodyEl = document.getElementById('favoriteModalBody');
const favoriteModalCloseEl = document.getElementById('favoriteModalClose');

let lastIngredients = [];
let lastIntro = '';
let currentRecipes = [];
let lastPhotoFile = null;

// ---------- Theme (dark/light) ----------
// Purely cosmetic preference — fine to keep in localStorage (unlike the
// OpenRouter API key, which must stay sessionStorage-only).
const THEME_KEY = 'chefTheme';

function getInitialTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeToggleBtn.textContent = theme === 'dark' ? '☀️' : '🌙';
  themeToggleBtn.setAttribute('aria-label', theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환');
}

let currentTheme = getInitialTheme();
applyTheme(currentTheme);

themeToggleBtn.addEventListener('click', () => {
  currentTheme = currentTheme === 'dark' ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, currentTheme);
  applyTheme(currentTheme);
});

// ---------- OpenRouter (called directly from the browser — no backend) ----------
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const TEXT_MODEL = 'google/gemma-4-26b-a4b-it:free';
const IMAGE_MODEL = 'google/gemma-4-26b-a4b-it:free';

const RECIPE_PROMPT = (ingredients) =>
  `다음 냉장고 재료로 만들 수 있는 요리 레시피를 2~3개 추천해줘. 재료 뒤에 수량이 적혀 있으면 그 수량을 고려해서 현실적인 분량으로 추천해줘. 각 레시피마다 요리 이름, 필요한 재료, 조리 순서, 예상 칼로리(1인분 기준, kcal), 만들기 난이도(쉬움/보통/어려움 중 하나)를 알려줘.\n\n재료: ${ingredients.join(', ')}`;

const IMAGE_PROMPT =
  '이 사진은 냉장고 또는 식재료 사진이야. 사진에 보이는 식재료 이름과 대략적인 수량(예: 계란 3개, 우유 200ml, 대파 1대)을 함께 쉼표(,)로 구분해서 나열해줘. 수량을 정확히 알 수 없으면 이름만 적어도 돼. 설명이나 다른 문장은 붙이지 마. 식재료가 전혀 보이지 않으면 다른 말 없이 정확히 NONE 이라고만 답해줘.';

// ---------- User-supplied OpenRouter API key ----------
// Kept in sessionStorage only (never localStorage, never sent to any server —
// there is no server) — cleared automatically when the browser tab is closed.
const API_KEY_SESSION_KEY = 'chefUserOpenRouterKey';

function getUserApiKey() {
  return sessionStorage.getItem(API_KEY_SESSION_KEY) || '';
}

userApiKeyEl.value = getUserApiKey();

userApiKeyEl.addEventListener('input', () => {
  const value = userApiKeyEl.value.trim();
  if (value) {
    sessionStorage.setItem(API_KEY_SESSION_KEY, value);
  } else {
    sessionStorage.removeItem(API_KEY_SESSION_KEY);
  }
});

// Calls OpenRouter directly with the visitor's own key. Retries once on a
// 429 (the free-tier models share a rate-limit pool that gets hit often).
async function callOpenRouter(model, messages, { retries = 2, delayMs = 3000 } = {}) {
  const apiKey = getUserApiKey();
  if (!apiKey) {
    const err = new Error('NO_API_KEY');
    err.code = 'NO_API_KEY';
    throw err;
  }

  for (let attempt = 0; ; attempt++) {
    const response = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model, messages }),
    });

    if (response.ok) return response.json();

    if (response.status === 429 && attempt < retries) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      continue;
    }

    const err = new Error('OPENROUTER_ERROR');
    err.status = response.status;
    throw err;
  }
}

function friendlyErrorMessage(err) {
  if (err.code === 'NO_API_KEY') return '왼쪽 패널에 OpenRouter API 키를 먼저 입력해주세요.';
  if (err.status === 401) return 'API 키가 유효하지 않습니다. 키를 확인해주세요.';
  if (err.status === 429) return '요청이 많아 잠시 제한됐어요. 잠시 후 다시 시도해주세요.';
  return '요청에 실패했습니다. 잠시 후 다시 시도해주세요.';
}

// ---------- Utilities ----------
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

function diffClass(diffText) {
  if (!diffText) return 'medium';
  if (diffText.includes('어려움')) return 'hard';
  if (diffText.includes('보통')) return 'medium';
  return 'easy';
}

// Minimal, safe markdown-ish renderer: escapes first, then adds back a small
// set of tags we control (no way for model/user text to inject real markup).
function renderMarkdownLite(raw) {
  const html = escapeHtml(raw);
  const lines = html.split('\n');
  const out = [];
  let listType = null;

  const closeList = () => {
    if (listType) { out.push(`</${listType}>`); listType = null; }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim().replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

    if (/^-{3,}$/.test(line) || line === '') { closeList(); continue; }

    const bulletMatch = line.match(/^[-*]\s+(.*)$/);
    if (bulletMatch) {
      if (listType !== 'ul') { closeList(); out.push('<ul>'); listType = 'ul'; }
      out.push(`<li>${bulletMatch[1]}</li>`);
      continue;
    }

    const numberMatch = line.match(/^\d+[.)]\s+(.*)$/);
    if (numberMatch) {
      if (listType !== 'ol') { closeList(); out.push('<ol>'); listType = 'ol'; }
      out.push(`<li>${numberMatch[1]}</li>`);
      continue;
    }

    closeList();

    const headingMatch = line.match(/^#{1,4}\s*(.*)$/);
    if (headingMatch) {
      out.push(`<p class="recipe-subhead">${headingMatch[1]}</p>`);
      continue;
    }

    out.push(`<p>${line}</p>`);
  }
  closeList();
  return out.join('');
}

// Pulls title / calorie / difficulty lines out of a recipe chunk and returns
// the remaining body text with those lines removed (best-effort; falls back
// gracefully when the model didn't follow the requested format).
function extractRecipeMeta(text) {
  const lines = text.trim().split('\n');
  let title = null;
  let calorie = null;
  let difficulty = null;
  let lookingForTitle = true;
  const bodyLines = [];

  // Matches a whole line containing the calorie/difficulty keyword followed by
  // a colon, regardless of what label text or markdown markers precede it
  // (e.g. "*   **예상 칼로리:** 약 450 kcal", "*   만들기 난이도: 쉬움").
  const calLineRe = /칼로리\**\s*[:：]\s*(.+)$/;
  const diffLineRe = /난이도\**\s*[:：]\s*(.+)$/;

  for (const line of lines) {
    const trimmed = line.trim();

    if (lookingForTitle) {
      lookingForTitle = false;
      const titleMatch = trimmed.match(/^#{1,4}\s*\d*[.).]?\s*(.+)$/);
      if (titleMatch) {
        title = titleMatch[1].replace(/\*/g, '').trim();
        continue;
      }
    }

    const calMatch = trimmed.match(calLineRe);
    if (calMatch) {
      calorie = calMatch[1].replace(/\*/g, '').trim();
      continue;
    }

    const diffMatch = trimmed.match(diffLineRe);
    if (diffMatch) {
      difficulty = diffMatch[1].replace(/\*/g, '').trim();
      continue;
    }

    bodyLines.push(line);
  }

  return { title, calorie, difficulty, body: bodyLines.join('\n').trim() };
}

// Splits the full free-text recipe response into individual recipe cards on
// "### N. 제목"-style headings. If the model didn't use that format,
// everything falls back into a single card.
function parseRecipeResponse(raw) {
  const chunks = raw.split(/\n(?=#{1,4}\s*\d+[.).]?\s)/).map((s) => s.trim()).filter(Boolean);

  let intro = '';
  let recipeChunks = chunks;
  if (chunks.length > 1 && !/^#{1,4}\s*\d+[.).]?\s/.test(chunks[0])) {
    intro = chunks[0].replace(/\n?-{3,}\s*$/, '').trim();
    recipeChunks = chunks.slice(1);
  }

  return {
    intro,
    recipes: recipeChunks.map((chunk) => {
      const meta = extractRecipeMeta(chunk);
      return { title: meta.title || '레시피', calorie: meta.calorie, difficulty: meta.difficulty, body: meta.body };
    }),
  };
}

function tagRowHtml(calorie, difficulty) {
  if (!calorie && !difficulty) return '';
  const calTag = calorie ? `<span class="market-tag cal">🔥 ${escapeHtml(calorie)}</span>` : '';
  const diffTag = difficulty
    ? `<span class="market-tag diff-${diffClass(difficulty)}">👩‍🍳 ${escapeHtml(difficulty)}</span>`
    : '';
  return `<div class="tag-row">${calTag}${diffTag}</div>`;
}

// ---------- Favorites (client-only, saved to localStorage) ----------
const FAVORITES_KEY = 'chefFavoriteRecipes';

function loadFavorites() {
  try {
    return JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveFavorites() {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
}

let favorites = loadFavorites();

function findFavoriteIndex(recipe) {
  return favorites.findIndex((f) => f.title === recipe.title && f.body === recipe.body);
}

function isFavorited(recipe) {
  return findFavoriteIndex(recipe) >= 0;
}

function toggleFavorite(recipe) {
  const idx = findFavoriteIndex(recipe);
  if (idx >= 0) {
    favorites.splice(idx, 1);
  } else {
    favorites.unshift({ ...recipe, savedAt: Date.now() });
  }
  saveFavorites();
  renderFavoritesList();
}

function renderFavoritesList() {
  favoritesCountEl.textContent = `(${favorites.length})`;

  if (favorites.length === 0) {
    favoritesListEl.innerHTML = '<li class="favorites-empty">아직 찜한 레시피가 없어요.</li>';
    return;
  }

  favoritesListEl.innerHTML = favorites.map((f, i) => `
    <li class="favorite-item">
      <button class="favorite-view" type="button" data-index="${i}">${escapeHtml(f.title)}</button>
      <button class="favorite-remove" type="button" data-index="${i}" aria-label="찜 목록에서 삭제">✕</button>
    </li>
  `).join('');
}

function openFavoriteModal(recipe) {
  favoriteModalTitleEl.textContent = recipe.title;
  favoriteModalTagsEl.innerHTML = tagRowHtml(recipe.calorie, recipe.difficulty);
  favoriteModalBodyEl.innerHTML = renderMarkdownLite(recipe.body);
  favoriteModalEl.hidden = false;
}

function closeFavoriteModal() {
  favoriteModalEl.hidden = true;
}

favoritesListEl.addEventListener('click', (e) => {
  const viewBtn = e.target.closest('.favorite-view');
  if (viewBtn) {
    openFavoriteModal(favorites[Number(viewBtn.dataset.index)]);
    return;
  }
  const removeBtn = e.target.closest('.favorite-remove');
  if (removeBtn) {
    favorites.splice(Number(removeBtn.dataset.index), 1);
    saveFavorites();
    renderFavoritesList();
  }
});

favoriteModalCloseEl.addEventListener('click', closeFavoriteModal);
favoriteModalEl.addEventListener('click', (e) => {
  if (e.target === favoriteModalEl) closeFavoriteModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !favoriteModalEl.hidden) closeFavoriteModal();
});

renderFavoritesList();

// ---------- Current recipe results ----------
function renderRecipeResults(raw) {
  const { intro, recipes } = parseRecipeResponse(raw);
  lastIntro = intro;
  currentRecipes = recipes;

  introEl.textContent = intro;

  recipeResultsEl.innerHTML = recipes.map((r, i) => `
    <article class="recipe-card">
      <div class="recipe-card-head">
        <h3>${escapeHtml(r.title)}</h3>
        <button class="favorite-btn" type="button" data-index="${i}" aria-label="찜하기">${isFavorited(r) ? '❤️' : '🤍'}</button>
      </div>
      ${tagRowHtml(r.calorie, r.difficulty)}
      <div class="recipe-body">${renderMarkdownLite(r.body)}</div>
    </article>
  `).join('');

  exportHtmlBtn.disabled = recipes.length === 0;
  exportStatusEl.textContent = recipes.length === 0 ? '레시피를 먼저 받아보세요.' : '';
}

recipeResultsEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.favorite-btn');
  if (!btn) return;
  const recipe = currentRecipes[Number(btn.dataset.index)];
  if (!recipe) return;
  toggleFavorite(recipe);
  btn.textContent = isFavorited(recipe) ? '❤️' : '🤍';
});

// ---------- Export current result as a standalone HTML file ----------
function buildExportHtml() {
  const recipes = currentRecipes;
  const photoSrc = photoPreview.hidden ? null : photoPreview.src;
  const ingredientsText = lastIngredients.join(', ');
  const dateStr = new Date().toLocaleString('ko-KR');

  const recipeCardsHtml = recipes.map((r) => `
    <article class="recipe-card">
      <h2>${escapeHtml(r.title)}</h2>
      ${tagRowHtml(r.calorie, r.difficulty)}
      <div class="recipe-body">${renderMarkdownLite(r.body)}</div>
    </article>
  `).join('');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>오늘의 레시피 · ${escapeHtml(dateStr)}</title>
<style>
  body {
    font-family: 'Malgun Gothic', -apple-system, sans-serif;
    background: #fbf6ec;
    color: #2b2420;
    max-width: 720px;
    margin: 40px auto;
    padding: 0 20px 60px;
    line-height: 1.6;
  }
  .meta-line { color: #7a6f60; font-size: 0.85rem; margin-bottom: 4px; }
  h1 { color: #c2402a; font-size: 1.6rem; margin: 4px 0 18px; }
  .photo { max-width: 100%; border-radius: 12px; margin: 6px 0 20px; box-shadow: 0 6px 18px rgba(43,36,32,0.15); }
  .ingredients-box {
    background: #f1e9d8;
    border-radius: 10px;
    padding: 12px 16px;
    margin-bottom: 22px;
  }
  .intro-text { color: #7a6f60; margin-bottom: 18px; }
  .recipe-card {
    background: #fff;
    border-radius: 14px;
    padding: 20px;
    margin-bottom: 18px;
    box-shadow: 0 6px 18px rgba(43,36,32,0.10);
  }
  .recipe-card h2 { margin: 0 0 10px; font-size: 1.2rem; }
  .tag-row { margin-bottom: 10px; }
  .market-tag {
    display: inline-flex;
    align-items: center;
    font-size: 0.82rem;
    font-weight: bold;
    padding: 4px 10px;
    border: 1.5px dashed currentColor;
    border-radius: 4px;
    margin-right: 8px;
  }
  .market-tag.cal { color: #8a5a12; background: rgba(232,169,58,0.22); }
  .market-tag.diff-easy { color: #2f4f32; background: rgba(76,122,80,0.18); }
  .market-tag.diff-medium { color: #8a5a12; background: rgba(232,169,58,0.22); }
  .market-tag.diff-hard { color: #9c3320; background: rgba(225,85,59,0.16); }
  .recipe-body ul, .recipe-body ol { padding-left: 20px; }
  .recipe-body strong { color: #c2402a; }
</style>
</head>
<body>
  <p class="meta-line">뭐 먹지? (WhatToCook) · ${escapeHtml(dateStr)}</p>
  <h1>🍳 오늘의 레시피</h1>
  ${photoSrc ? `<img class="photo" src="${photoSrc}" alt="냉장고 사진">` : ''}
  <div class="ingredients-box"><strong>인식/입력된 재료:</strong> ${escapeHtml(ingredientsText)}</div>
  ${lastIntro ? `<p class="intro-text">${escapeHtml(lastIntro)}</p>` : ''}
  ${recipeCardsHtml}
</body>
</html>`;
}

exportHtmlBtn.addEventListener('click', () => {
  if (currentRecipes.length === 0) {
    exportStatusEl.textContent = '레시피를 먼저 받아보세요.';
    return;
  }

  const html = buildExportHtml();
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const now = new Date();
  const dateSlug = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  const a = document.createElement('a');
  a.href = url;
  a.download = `WhatToCook_${dateSlug}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  exportStatusEl.textContent = '파일로 저장했어요.';
});

// ---------- Photo upload ----------
function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Downscales/re-encodes the photo client-side before it's sent to OpenRouter
// or embedded in the HTML export — fridge photos from phone cameras are
// often several MB, and the model only needs enough resolution to read labels.
function compressImage(dataUrl, { maxDim = 1280, quality = 0.82 } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round(height * (maxDim / width));
          width = maxDim;
        } else {
          width = Math.round(width * (maxDim / height));
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

async function handlePhotoFile(file) {
  if (!file.type.startsWith('image/')) {
    photoStatusEl.textContent = '이미지 파일만 업로드할 수 있어요.';
    return;
  }

  if (!getUserApiKey()) {
    photoStatusEl.textContent = '왼쪽 패널에 OpenRouter API 키를 먼저 입력해주세요.';
    return;
  }

  lastPhotoFile = file;
  photoRetryBtn.hidden = true;
  photoStatusEl.textContent = '사진을 준비하는 중...';

  try {
    const rawDataUrl = await readFileAsDataUrl(file);
    const dataUrl = await compressImage(rawDataUrl);
    photoPreview.src = dataUrl;
    photoPreview.hidden = false;

    photoStatusEl.textContent = '사진에서 재료를 인식하는 중...';

    const data = await callOpenRouter(IMAGE_MODEL, [
      {
        role: 'user',
        content: [
          { type: 'text', text: IMAGE_PROMPT },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ]);

    const raw = (data.choices?.[0]?.message?.content ?? '').trim();
    const ingredients = raw.toUpperCase() === 'NONE'
      ? []
      : raw.split(',').map((s) => s.trim()).filter(Boolean);

    if (ingredients.length === 0) {
      photoStatusEl.textContent = '사진에서 식재료를 인식하지 못했습니다. 다른 사진으로 시도해보거나 재료를 직접 입력해주세요.';
      return;
    }

    ingredientsEl.value = ingredients.join(', ');
    photoStatusEl.textContent = `${ingredients.length}개 재료를 인식했어요. 필요하면 수정 후 추천받으세요.`;
  } catch (err) {
    photoStatusEl.textContent = friendlyErrorMessage(err);
    photoRetryBtn.hidden = false;
  }
}

photoRetryBtn.addEventListener('click', () => {
  if (lastPhotoFile) handlePhotoFile(lastPhotoFile);
});

dropzone.addEventListener('click', () => photoInput.click());
dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); photoInput.click(); }
});
photoInput.addEventListener('change', () => {
  const file = photoInput.files[0];
  if (file) handlePhotoFile(file);
  photoInput.value = '';
});

// Separate camera-capture entry point (only meaningfully different from the
// dropzone on mobile — `capture` hints the OS to skip the gallery/file
// chooser and open the camera app directly).
cameraCaptureBtn.addEventListener('click', () => photoCameraInput.click());
photoCameraInput.addEventListener('change', () => {
  const file = photoCameraInput.files[0];
  if (file) handlePhotoFile(file);
  photoCameraInput.value = '';
});

['dragenter', 'dragover'].forEach((evt) => {
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.add('drag-over');
  });
});
['dragleave', 'drop'].forEach((evt) => {
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
  });
});
dropzone.addEventListener('drop', (e) => {
  const file = e.dataTransfer.files[0];
  if (file) handlePhotoFile(file);
});

// ---------- Recipe generation ----------
submitBtn.addEventListener('click', async () => {
  const ingredients = ingredientsEl.value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (ingredients.length === 0) {
    statusEl.textContent = '재료를 하나 이상 입력해주세요.';
    return;
  }

  if (!getUserApiKey()) {
    statusEl.textContent = '왼쪽 패널에 OpenRouter API 키를 먼저 입력해주세요.';
    return;
  }

  submitBtn.disabled = true;
  retrySubmitBtn.hidden = true;
  statusEl.textContent = '레시피를 생각하는 중...';
  introEl.textContent = '';
  recipeResultsEl.innerHTML = '<p class="empty-hint">레시피를 만들고 있어요...</p>';
  currentRecipes = [];
  exportHtmlBtn.disabled = true;
  exportStatusEl.textContent = '레시피를 먼저 받아보세요.';

  try {
    const data = await callOpenRouter(TEXT_MODEL, [{ role: 'user', content: RECIPE_PROMPT(ingredients) }]);
    const recipe = data.choices?.[0]?.message?.content ?? '레시피를 생성하지 못했습니다.';

    statusEl.textContent = '';
    lastIngredients = ingredients;
    renderRecipeResults(recipe);
  } catch (err) {
    statusEl.textContent = friendlyErrorMessage(err);
    recipeResultsEl.innerHTML = '<p class="empty-hint">레시피를 받아오지 못했어요.</p>';
    retrySubmitBtn.hidden = false;
  } finally {
    submitBtn.disabled = false;
  }
});

retrySubmitBtn.addEventListener('click', () => {
  retrySubmitBtn.hidden = true;
  submitBtn.click();
});
