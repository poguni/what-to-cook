// ---------- Elements ----------
const nicknameEl = document.getElementById('nickname');
const startProfileBtn = document.getElementById('startProfile');
const profileSelectEl = document.getElementById('profileSelect');
const profileStatusEl = document.getElementById('profileStatus');
const savedCountEl = document.getElementById('savedCount');

const dropzone = document.getElementById('dropzone');
const photoInput = document.getElementById('photo');
const photoPreview = document.getElementById('photoPreview');
const photoStatusEl = document.getElementById('photoStatus');

const ingredientsEl = document.getElementById('ingredients');
const submitBtn = document.getElementById('submit');
const statusEl = document.getElementById('status');

const introEl = document.getElementById('intro');
const recipeResultsEl = document.getElementById('recipeResults');
const saveStatusEl = document.getElementById('saveStatus');
const savedListEl = document.getElementById('savedList');
const savedHeadingEl = document.getElementById('savedHeading');

const exportHtmlBtn = document.getElementById('exportHtml');
const exportStatusEl = document.getElementById('exportStatus');
const userApiKeyEl = document.getElementById('userApiKey');

let currentUser = null; // { id, nickname }
let lastIngredients = [];
let lastModel = null;
let lastIntro = '';

// ---------- User-supplied OpenRouter API key ----------
// Kept in sessionStorage only (never localStorage, never sent anywhere for
// storage) — cleared automatically when the browser tab is closed. Sent as a
// per-request header so the server can use it for a single upstream call
// without ever writing it to disk or logs.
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

function apiHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const key = getUserApiKey();
  if (key) headers['X-OpenRouter-Key'] = key;
  return headers;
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

// Splits the full free-text /api/recipe response into individual recipe
// cards on "### N. 제목"-style headings. If the model didn't use that
// format, everything falls back into a single card.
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

function cardToSavedText(r) {
  let text = `### ${r.title}\n`;
  if (r.calorie) text += `예상 칼로리: ${r.calorie}\n`;
  if (r.difficulty) text += `만들기 난이도: ${r.difficulty}\n`;
  text += `\n${r.body}`;
  return text;
}

// ---------- Profile ----------
function setCurrentUser(user) {
  currentUser = user;
  if (user) {
    localStorage.setItem('chefUserId', user.id);
    localStorage.setItem('chefNickname', user.nickname);
    profileStatusEl.textContent = `${user.nickname}님, 안녕하세요!`;
  } else {
    localStorage.removeItem('chefUserId');
    localStorage.removeItem('chefNickname');
    profileStatusEl.textContent = '아직 프로필이 없어요. 닉네임을 정하고 시작해보세요.';
  }
  loadSavedRecipes();
}

async function loadProfiles() {
  const res = await fetch('/api/profiles');
  const users = await res.json();
  profileSelectEl.innerHTML = '<option value="">-- 선택 --</option>' +
    users.map((u) => `<option value="${u.id}">${escapeHtml(u.nickname)}</option>`).join('');
  if (currentUser) profileSelectEl.value = currentUser.id;
}

startProfileBtn.addEventListener('click', async () => {
  const nickname = nicknameEl.value.trim();
  if (!nickname) {
    profileStatusEl.textContent = '닉네임을 입력해주세요.';
    return;
  }

  const res = await fetch('/api/profiles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nickname }),
  });
  const user = await res.json();

  if (!res.ok) {
    profileStatusEl.textContent = user.error || '프로필 생성에 실패했습니다.';
    return;
  }

  setCurrentUser(user);
  await loadProfiles();
});

profileSelectEl.addEventListener('change', () => {
  const userId = profileSelectEl.value;
  if (!userId) {
    setCurrentUser(null);
    return;
  }
  const nickname = profileSelectEl.options[profileSelectEl.selectedIndex].textContent;
  setCurrentUser({ id: userId, nickname });
});

// ---------- Saved recipes ----------
async function loadSavedRecipes() {
  if (!currentUser) {
    savedHeadingEl.textContent = '저장한 레시피';
    savedListEl.innerHTML = '<p class="empty-hint">프로필을 선택하면 저장된 레시피가 보여요.</p>';
    savedCountEl.textContent = '0';
    return;
  }

  const res = await fetch(`/api/profiles/${currentUser.id}/recipes`);
  const recipes = await res.json();

  savedCountEl.textContent = String(recipes.length);
  savedHeadingEl.textContent = `저장한 레시피 (${recipes.length})`;

  if (recipes.length === 0) {
    savedListEl.innerHTML = '<p class="empty-hint">아직 저장된 레시피가 없어요.</p>';
    return;
  }

  savedListEl.innerHTML = recipes.map((r) => {
    const meta = extractRecipeMeta(r.body);
    return `
      <article class="recipe-card" data-id="${r.id}">
        <h3>${escapeHtml(r.title)}</h3>
        ${tagRowHtml(meta.calorie, meta.difficulty)}
        <div class="saved-meta">재료: ${escapeHtml(r.ingredients.join(', '))} · ${new Date(r.createdAt).toLocaleDateString()}</div>
        <div class="recipe-body">${renderMarkdownLite(meta.body)}</div>
        <div class="recipe-card-actions">
          <button class="delete-recipe" data-id="${r.id}">삭제하기</button>
        </div>
      </article>
    `;
  }).join('');
}

savedListEl.addEventListener('click', async (e) => {
  if (!e.target.classList.contains('delete-recipe')) return;
  const recipeId = e.target.dataset.id;
  await fetch(`/api/profiles/${currentUser.id}/recipes/${recipeId}`, { method: 'DELETE' });
  loadSavedRecipes();
});

// ---------- Current recipe results ----------
function renderRecipeResults(raw) {
  const { intro, recipes } = parseRecipeResponse(raw);
  lastIntro = intro;

  introEl.textContent = intro;

  recipeResultsEl.innerHTML = recipes.map((r, idx) => `
    <article class="recipe-card" data-idx="${idx}">
      <h3>${escapeHtml(r.title)}</h3>
      ${tagRowHtml(r.calorie, r.difficulty)}
      <div class="recipe-body">${renderMarkdownLite(r.body)}</div>
      <div class="recipe-card-actions">
        <button class="btn btn-ghost save-recipe" data-idx="${idx}">이 레시피 저장하기</button>
      </div>
    </article>
  `).join('');

  recipeResultsEl.dataset.recipes = JSON.stringify(recipes);

  exportHtmlBtn.disabled = recipes.length === 0;
  exportStatusEl.textContent = recipes.length === 0 ? '레시피를 먼저 받아보세요.' : '';
}

// ---------- Export current result as a standalone HTML file ----------
function buildExportHtml() {
  const recipes = JSON.parse(recipeResultsEl.dataset.recipes || '[]');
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
  const recipes = JSON.parse(recipeResultsEl.dataset.recipes || '[]');
  if (recipes.length === 0) {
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

recipeResultsEl.addEventListener('click', async (e) => {
  if (!e.target.classList.contains('save-recipe')) return;

  if (!currentUser) {
    saveStatusEl.textContent = '먼저 프로필을 만들거나 선택해주세요.';
    return;
  }

  const recipes = JSON.parse(recipeResultsEl.dataset.recipes || '[]');
  const recipe = recipes[Number(e.target.dataset.idx)];
  if (!recipe) return;

  e.target.disabled = true;
  saveStatusEl.textContent = '저장하는 중...';

  const res = await fetch(`/api/profiles/${currentUser.id}/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: recipe.title,
      ingredients: lastIngredients,
      body: cardToSavedText(recipe),
      sourceModel: lastModel,
    }),
  });
  const data = await res.json();

  e.target.disabled = false;
  if (!res.ok) {
    saveStatusEl.textContent = data.error || '저장에 실패했습니다.';
    return;
  }

  saveStatusEl.textContent = `"${recipe.title}" 저장했어요.`;
  loadSavedRecipes();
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

async function handlePhotoFile(file) {
  if (!file.type.startsWith('image/')) {
    photoStatusEl.textContent = '이미지 파일만 업로드할 수 있어요.';
    return;
  }

  photoStatusEl.textContent = '사진에서 재료를 인식하는 중...';

  try {
    const dataUrl = await readFileAsDataUrl(file);
    photoPreview.src = dataUrl;
    photoPreview.hidden = false;

    const res = await fetch('/api/recognize-ingredients', {
      method: 'POST',
      headers: apiHeaders(),
      body: JSON.stringify({ image: dataUrl }),
    });
    const data = await res.json();

    if (!res.ok) {
      photoStatusEl.textContent = data.error || '재료 인식에 실패했습니다.';
      return;
    }

    if (data.ingredients.length === 0) {
      photoStatusEl.textContent = '사진에서 식재료를 인식하지 못했습니다. 다른 사진으로 시도해보거나 재료를 직접 입력해주세요.';
      return;
    }

    ingredientsEl.value = data.ingredients.join(', ');
    photoStatusEl.textContent = `${data.ingredients.length}개 재료를 인식했어요. 필요하면 수정 후 추천받으세요.`;
  } catch (err) {
    photoStatusEl.textContent = '서버에 연결할 수 없습니다.';
  }
}

dropzone.addEventListener('click', () => photoInput.click());
dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); photoInput.click(); }
});
photoInput.addEventListener('change', () => {
  const file = photoInput.files[0];
  if (file) handlePhotoFile(file);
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

  submitBtn.disabled = true;
  statusEl.textContent = '레시피를 생각하는 중...';
  introEl.textContent = '';
  recipeResultsEl.innerHTML = '<p class="empty-hint">레시피를 만들고 있어요...</p>';
  recipeResultsEl.dataset.recipes = '[]';
  saveStatusEl.textContent = '';
  exportHtmlBtn.disabled = true;
  exportStatusEl.textContent = '레시피를 먼저 받아보세요.';

  try {
    const res = await fetch('/api/recipe', {
      method: 'POST',
      headers: apiHeaders(),
      body: JSON.stringify({ ingredients }),
    });
    const data = await res.json();

    if (!res.ok) {
      statusEl.textContent = data.error || '오류가 발생했습니다.';
      recipeResultsEl.innerHTML = '<p class="empty-hint">레시피를 받아오지 못했어요.</p>';
      return;
    }

    statusEl.textContent = '';
    lastIngredients = ingredients;
    lastModel = data.model;
    renderRecipeResults(data.recipe);
  } catch (err) {
    statusEl.textContent = '서버에 연결할 수 없습니다.';
    recipeResultsEl.innerHTML = '<p class="empty-hint">레시피를 받아오지 못했어요.</p>';
  } finally {
    submitBtn.disabled = false;
  }
});

// ---------- Init ----------
(async () => {
  await loadProfiles();
  const savedId = localStorage.getItem('chefUserId');
  const savedNickname = localStorage.getItem('chefNickname');
  if (savedId && savedNickname) {
    setCurrentUser({ id: savedId, nickname: savedNickname });
    profileSelectEl.value = savedId;
  }
})();
