/*
===========================================================
 SPACEBYTE - LOCAL FOOD SEARCH
 File: backend/src/services/localFoodService.js

 PURPOSE:
 Automatic Entry used to search only USDA, so ISS menu
 items (Shrimp Cocktail, Beef Tips w/ Mushrooms, ...) and
 foods entered by hand could not be found. This service
 searches two local sources first:

 1. ISS STANDARD MENU
    184 items transcribed from NASA's "ISS Standard Menu
    Nutritional Data" table (Documents/ISS Standard Menu.pdf),
    stored in backend/src/data/issStandardMenu.json.
    Values are per package (serving) as NASA lists them.

 2. PREVIOUSLY ENTERED FOODS
    Every distinct food already saved to inventory. Once a
    crew member enters a food by hand, the next person can
    find it instead of typing it again.
===========================================================
*/

const issMenu = require("../data/issStandardMenu.json");

const { getInventory } = require("./inventoryService");


// Lowercase and remove punctuation so "Beef Tips w/ Mushrooms"
// matches "beef tips mushrooms".
function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\bw\//g, "with ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Score how well a food name matches the search text.
// Higher is better; 0 means no match.
function matchScore(name, query) {
  const n = normalize(name);
  const q = normalize(query);

  if (!q || !n) return 0;
  if (n === q) return 100;
  if (n.startsWith(q)) return 80;
  if (n.includes(q)) return 60;

  // Every search word appears somewhere in the name.
  const words = q.split(" ").filter((word) => word.length > 1);
  const hits = words.filter((word) =>
    n.split(" ").some((part) => part.startsWith(word))
  ).length;

  if (words.length && hits === words.length) return 40;
  if (hits > 0) return 10 * hits;

  return 0;
}

function rank(list, query, limit) {
  return list
    .map((item) => ({ item, score: matchScore(item.name, query) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
    .slice(0, limit)
    .map(({ item }) => item);
}


// ===========================================================
// ISS STANDARD MENU
// ===========================================================

function searchIssMenu(query, limit = 5) {
  return rank(issMenu.items, query, limit).map((item) => ({
    source: "ISS Standard Menu",
    name: item.name,
    type: item.type,
    weight: item.servingGrams,
    weightUnit: "g",
    perServing: {
      calories: item.calories,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
    },
    sodium: item.sodiumMg,
    allergens: item.allergens,
    allergensInferred: true,
  }));
}


// ===========================================================
// PREVIOUSLY ENTERED FOODS
// ===========================================================

// Parse stored weights such as "250 g" into { value, unit }.
function splitWeight(weight) {
  const match = String(weight || "").match(/^([\d.]+)\s*([a-z]+)?/i);

  return match
    ? { weight: Number(match[1]), weightUnit: (match[2] || "g").toLowerCase() }
    : { weight: null, weightUnit: "g" };
}

async function searchSavedFoods(query, limit = 5) {
  const inventory = await getInventory();

  // Keep one record per food name (the most complete one).
  const byName = new Map();

  for (const food of inventory) {
    const key = normalize(food.name);
    if (!key) continue;

    const existing = byName.get(key);
    const filled = (item) =>
      ["calories", "protein", "carbs", "fat"].filter((k) => Number(item[k]) > 0).length;

    if (!existing || filled(food) > filled(existing)) {
      byName.set(key, food);
    }
  }

  return rank([...byName.values()], query, limit).map((food) => ({
    source: "Previously entered",
    name: food.name,
    type: food.type || "Other",
    ...splitWeight(food.weight),
    shelfLife: food.shelfLife ?? null,
    perServing: {
      calories: Number(food.calories) || 0,
      protein: Number(food.protein) || 0,
      carbs: Number(food.carbs) || 0,
      fat: Number(food.fat) || 0,
    },
    sodium: food.sodium ?? null,
    allergens: Array.isArray(food.allergens) ? food.allergens : [],
    allergensInferred: false,
  }));
}


// ===========================================================
// SAVED BARCODES
// ===========================================================

// Find a food already saved in SpaceByte with this barcode.
// Leading zeros are ignored, so UPC and EAN versions match.
async function findSavedBarcode(code) {
  const wanted = String(code || "").replace(/\D/g, "").replace(/^0+/, "");

  if (!wanted) return null;

  const inventory = await getInventory();

  const food = inventory.find(
    (item) => String(item.barcode || "").replace(/^0+/, "") === wanted
  );

  if (!food) return null;

  return {
    source: "saved",
    barcode: food.barcode,
    name: food.name,
    type: food.type || "Other",
    ...splitWeight(food.weight),
    shelfLife: food.shelfLife ?? null,
    perServing: {
      calories: Number(food.calories) || 0,
      protein: Number(food.protein) || 0,
      carbs: Number(food.carbs) || 0,
      fat: Number(food.fat) || 0,
    },
    sodium: food.sodium ?? null,
    allergens: Array.isArray(food.allergens) ? food.allergens : [],
  };
}

module.exports = {
  searchIssMenu,
  searchSavedFoods,
  findSavedBarcode,
};
