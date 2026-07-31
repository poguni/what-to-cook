const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const RECIPES_DIR = path.join(DATA_DIR, 'recipes');

function ensureDataDir() {
  fs.mkdirSync(RECIPES_DIR, { recursive: true });
  if (!fs.existsSync(USERS_FILE)) {
    fs.writeFileSync(USERS_FILE, '[]');
  }
}

function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

function listUsers() {
  return readJson(USERS_FILE, []);
}

function findUserByNickname(nickname) {
  return listUsers().find((u) => u.nickname === nickname);
}

function findUserById(userId) {
  return listUsers().find((u) => u.id === userId);
}

function createUser(nickname) {
  const existing = findUserByNickname(nickname);
  if (existing) return existing;

  const users = listUsers();
  const user = {
    id: `u_${crypto.randomBytes(4).toString('hex')}`,
    nickname,
    createdAt: new Date().toISOString(),
  };
  users.push(user);
  writeJson(USERS_FILE, users);
  return user;
}

function recipesFilePath(userId) {
  return path.join(RECIPES_DIR, `${userId}.json`);
}

function listRecipes(userId) {
  return readJson(recipesFilePath(userId), []);
}

function guessTitle(body) {
  if (!body) return null;
  const match = body.match(/#+\s*\d*\.?\s*([^\n]+)/) || body.match(/^([^\n]{1,40})/);
  return match ? match[1].trim() : null;
}

function addRecipe(userId, { title, ingredients, body, sourceModel }) {
  const recipes = listRecipes(userId);
  const recipe = {
    id: `r_${crypto.randomBytes(4).toString('hex')}`,
    userId,
    title: title || guessTitle(body) || '레시피',
    ingredients,
    body,
    sourceModel,
    createdAt: new Date().toISOString(),
  };
  recipes.push(recipe);
  writeJson(recipesFilePath(userId), recipes);
  return recipe;
}

function removeRecipe(userId, recipeId) {
  const recipes = listRecipes(userId);
  const next = recipes.filter((r) => r.id !== recipeId);
  const removed = next.length !== recipes.length;
  if (removed) writeJson(recipesFilePath(userId), next);
  return removed;
}

module.exports = {
  ensureDataDir,
  listUsers,
  findUserByNickname,
  findUserById,
  createUser,
  listRecipes,
  addRecipe,
  removeRecipe,
};
