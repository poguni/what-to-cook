require('dotenv').config();

const express = require('express');
const store = require('./lib/store');

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || null;
const TEXT_MODEL = process.env.OPENROUTER_TEXT_MODEL || 'google/gemma-4-26b-a4b-it:free';
const IMAGE_MODEL = process.env.OPENROUTER_IMAGE_MODEL || 'google/gemma-4-26b-a4b-it:free';
const PORT = process.env.PORT || 3000;

if (!OPENROUTER_API_KEY) {
  console.warn(
    'OPENROUTER_API_KEY is not set — the server has no key of its own. ' +
    'Requests must include a per-user key via the X-OpenRouter-Key header (the app\'s sidebar does this automatically when a visitor enters their own key).'
  );
}

store.ensureDataDir();

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static('public'));

// `apiKey` is used only for this single upstream call and is never logged,
// written to disk, or otherwise persisted — it may be the server's own
// OPENROUTER_API_KEY, or a per-request key a visitor entered in the browser.
async function callOpenRouter(apiKey, model, messages, { retries = 2, delayMs = 3000 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model, messages }),
    });

    if (response.ok) {
      return response.json();
    }

    const errorText = await response.text();

    if (response.status === 429 && attempt < retries) {
      console.warn(`OpenRouter rate-limited (attempt ${attempt + 1}/${retries}), retrying in ${delayMs}ms...`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      continue;
    }

    console.error('OpenRouter API error:', response.status, errorText);
    const err = new Error('OpenRouter request failed');
    err.status = response.status;
    throw err;
  }
}

function resolveApiKey(req) {
  const userKey = req.get('X-OpenRouter-Key');
  return (userKey && userKey.trim()) || OPENROUTER_API_KEY;
}

app.post('/api/recipe', async (req, res) => {
  const { ingredients } = req.body;

  if (!Array.isArray(ingredients) || ingredients.length === 0) {
    return res.status(400).json({ error: 'ingredients must be a non-empty array of strings.' });
  }

  const apiKey = resolveApiKey(req);
  if (!apiKey) {
    return res.status(401).json({ error: 'OpenRouter API 키가 필요합니다. 왼쪽 패널에서 키를 입력해주세요.' });
  }

  const prompt = `다음 냉장고 재료로 만들 수 있는 요리 레시피를 2~3개 추천해줘. 각 레시피마다 요리 이름, 필요한 재료, 조리 순서, 예상 칼로리(1인분 기준, kcal), 만들기 난이도(쉬움/보통/어려움 중 하나)를 알려줘.\n\n재료: ${ingredients.join(', ')}`;

  try {
    const data = await callOpenRouter(apiKey, TEXT_MODEL, [{ role: 'user', content: prompt }]);
    const recipe = data.choices?.[0]?.message?.content ?? '레시피를 생성하지 못했습니다.';
    res.json({ recipe, model: TEXT_MODEL });
  } catch (err) {
    console.error('Recipe request failed:', err.message);
    const status = err.status === 401 ? 401 : 502;
    const message = status === 401
      ? 'OpenRouter API 키가 유효하지 않습니다. 키를 확인해주세요.'
      : 'Failed to get a response from the recipe service.';
    res.status(status).json({ error: message });
  }
});

app.post('/api/recognize-ingredients', async (req, res) => {
  const { image } = req.body;

  if (typeof image !== 'string' || !image.startsWith('data:image/')) {
    return res.status(400).json({ error: 'image must be a data URL string.' });
  }

  const apiKey = resolveApiKey(req);
  if (!apiKey) {
    return res.status(401).json({ error: 'OpenRouter API 키가 필요합니다. 왼쪽 패널에서 키를 입력해주세요.' });
  }

  const prompt = '이 사진은 냉장고 또는 식재료 사진이야. 사진에 보이는 식재료 이름만 쉼표(,)로 구분해서 나열해줘. 설명이나 다른 문장은 붙이지 마. 식재료가 전혀 보이지 않으면 다른 말 없이 정확히 NONE 이라고만 답해줘.';

  try {
    const data = await callOpenRouter(apiKey, IMAGE_MODEL, [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: image } },
        ],
      },
    ]);

    const raw = (data.choices?.[0]?.message?.content ?? '').trim();
    const ingredients = raw.toUpperCase() === 'NONE'
      ? []
      : raw.split(',').map((s) => s.trim()).filter(Boolean);

    res.json({ ingredients });
  } catch (err) {
    console.error('Ingredient recognition failed:', err.message);
    const status = err.status === 401 ? 401 : 502;
    const message = status === 401
      ? 'OpenRouter API 키가 유효하지 않습니다. 키를 확인해주세요.'
      : 'Failed to recognize ingredients from the image.';
    res.status(status).json({ error: message });
  }
});

app.post('/api/profiles', (req, res) => {
  const { nickname } = req.body;

  if (typeof nickname !== 'string' || !nickname.trim()) {
    return res.status(400).json({ error: 'nickname is required.' });
  }

  const user = store.createUser(nickname.trim());
  res.json(user);
});

app.get('/api/profiles', (req, res) => {
  res.json(store.listUsers());
});

app.post('/api/profiles/:userId/recipes', (req, res) => {
  const { userId } = req.params;
  const { title, ingredients, body, sourceModel } = req.body;

  if (!store.findUserById(userId)) {
    return res.status(404).json({ error: 'profile not found.' });
  }
  if (!Array.isArray(ingredients) || ingredients.length === 0 || typeof body !== 'string' || !body.trim()) {
    return res.status(400).json({ error: 'ingredients and body are required.' });
  }

  const recipe = store.addRecipe(userId, { title, ingredients, body, sourceModel });
  res.json(recipe);
});

app.get('/api/profiles/:userId/recipes', (req, res) => {
  const { userId } = req.params;

  if (!store.findUserById(userId)) {
    return res.status(404).json({ error: 'profile not found.' });
  }

  res.json(store.listRecipes(userId));
});

app.delete('/api/profiles/:userId/recipes/:recipeId', (req, res) => {
  const { userId, recipeId } = req.params;

  if (!store.findUserById(userId)) {
    return res.status(404).json({ error: 'profile not found.' });
  }

  const removed = store.removeRecipe(userId, recipeId);
  if (!removed) {
    return res.status(404).json({ error: 'recipe not found.' });
  }

  res.json({ success: true });
});

app.listen(PORT, () => {
  console.log(`뭐 먹지? (WhatToCook) server listening on http://localhost:${PORT}`);
});
