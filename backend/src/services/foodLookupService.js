

// ===========================================================
// SPACEBYTE - FOOD LOOKUP SERVICE
// File: backend/src/services/foodLookupService.js
//
// Searches USDA FoodData Central and ranks results so that
// ordinary raw foods are preferred over processed products.
//
// All nutrition values returned are per 100 grams.
// ===========================================================

const path = require("path");

// Load environment variables from backend/.env.
require("dotenv").config({
  path: path.resolve(__dirname, "../../.env"),
});

const SEARCH_URL =
  "https://api.nal.usda.gov/fdc/v1/foods/search";

// Convert a value to a rounded number.
// Missing values remain null.
function toNumber(value) {
  if (value === null || value === undefined) {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number)
    ? Math.round(number * 10) / 10
    : null;
}

// Find a nutrient by its USDA name and unit.
function findNutrient(food, nutrientName, unit) {
  const nutrient = (food.foodNutrients || []).find(
    (item) =>
      item.nutrientName === nutrientName &&
      item.unitName === unit
  );

  return nutrient ? toNumber(nutrient.value) : null;
}

// Normalize food names for matching.
function normalizeName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Check whether a name contains the actual food word.
// For example, "apples" matches "apple".
function containsFoodWord(name, foodName) {
  const normalized = normalizeName(name);
  const food = normalizeName(foodName);

  if (!food) return false;

  const words = normalized.split(" ");

  return words.some(
    (word) =>
      word === food ||
      (food.endsWith("y") &&
        word === food.slice(0, -1) + "ies") ||
      (food.endsWith("e") &&
        word === food + "s") ||
      word === food + "s"
  );
}

// Remove unrelated foods and processed products.
function isUnwantedMatch(name, searchName) {
  const normalized = normalizeName(name);
  const food = normalizeName(searchName);

  const excludedTerms = [
    "strudel",
    "croissant",
    "juice",
    "babyfood",
    "fruit butter",
    "dried",
    "dehydrated",
    "pie",
    "cake",
    "candy",
    "sauce",
    "preserves",
    "jam",
    "jelly",
    "cooked",
    "boiled",
    "microwave",
  ];

  if (
    excludedTerms.some((term) =>
      normalized.includes(term)
    )
  ) {
    return true;
  }

  // Prevent different fruits containing the search word
  // from being treated as the requested food.
  if (
    food === "apple" &&
    (
      normalized.includes("rose apple") ||
      normalized.includes("mammy apple") ||
      normalized.includes("sugar apple")
    )
  ) {
    return true;
  }

  if (
    food === "apple" &&
    normalized.includes("apricot")
  ) {
    return true;
  }

  return false;
}

// Rank USDA results by how closely they match the food.
function scoreFood(food, searchName) {
  const name = normalizeName(food.description);
  const search = normalizeName(searchName);

  if (!containsFoodWord(name, search)) {
    return -1000;
  }

  if (isUnwantedMatch(name, search)) {
    return -1000;
  }

  let score = 0;

  // Prefer raw foods.
  if (name.includes("raw")) {
    score += 30;
  }

  // Prefer foods with skin when the search asks for it.
  if (search.includes("with skin") && name.includes("with skin")) {
    score += 20;
  }

  // Prefer ordinary whole foods.
  if (name.includes("whole")) {
    score += 5;
  }

  // Penalize skinless foods when skin is requested.
  if (search.includes("with skin") && name.includes("without skin")) {
    score -= 20;
  }

  // Prefer entries with complete nutrition information.
  const calories = findNutrient(food, "Energy", "KCAL");
  const protein = findNutrient(food, "Protein", "G");
  const carbs = findNutrient(
    food,
    "Carbohydrate, by difference",
    "G"
  );
  const fat = findNutrient(food, "Total lipid (fat)", "G");

  if (calories !== null) score += 15;
  if (protein !== null) score += 3;
  if (carbs !== null) score += 3;
  if (fat !== null) score += 3;

  return score;
}

// Search USDA for a food.
async function lookupFood(name, limit = 5) {
  if (!name || !String(name).trim()) {
    return [];
  }

  const apiKey = process.env.USDA_API_KEY;

  if (!apiKey) {
    throw new Error(
      "USDA_API_KEY is missing from backend/.env"
    );
  }

  const searchName = String(name).trim();

  const params = new URLSearchParams({
    api_key: apiKey,
    query: searchName,
    pageSize: "25",
    dataType: "Foundation,SR Legacy",
  });

  const response = await fetch(
    `${SEARCH_URL}?${params}`
  );

  if (!response.ok) {
    throw new Error(
      `USDA returned status ${response.status}`
    );
  }

  const data = await response.json();

  const results = (data.foods || [])
    .map((food) => ({
      food,
      score: scoreFood(food, searchName),
    }))
    .filter((item) => item.score > -1000)
    .sort((a, b) => b.score - a.score)
    .map(({ food }) => ({
      name: food.description,
      brand: food.brandOwner || "",
      per100g: {
        calories: findNutrient(food, "Energy", "KCAL"),
        protein: findNutrient(food, "Protein", "G"),
        carbs: findNutrient(
          food,
          "Carbohydrate, by difference",
          "G"
        ),
        fat: findNutrient(
          food,
          "Total lipid (fat)",
          "G"
        ),
      },
    }))
    // Do not return entries without calorie information.
    .filter((food) => food.per100g.calories !== null);

  const resultLimit = Math.max(
    1,
    Math.min(Number(limit) || 5, 25)
  );

  return results.slice(0, resultLimit);
}

// ===========================================================
// BARCODE LOOKUP (AUTOMATED ENTRY)
// ===========================================================

// Remove leading zeros so UPC-A (12 digits), EAN-13, and
// GTIN-14 versions of the same barcode compare as equal.
function normalizeBarcode(code) {
  return String(code || "").replace(/\D/g, "").replace(/^0+/, "");
}

// Grams or milliliters in one serving, when USDA gives the
// serving in a metric unit. Otherwise null.
function servingInGrams(food) {
  const size = Number(food.servingSize);
  const unit = String(food.servingSizeUnit || "").toLowerCase();

  if (!Number.isFinite(size) || size <= 0) return null;

  return ["g", "grm", "ml", "mlt"].includes(unit) ? size : null;
}

// Look up a packaged food by its barcode (UPC/EAN/GTIN).
//
// USDA branded foods store the barcode in gtinUpc and
// nutrient values per 100 g. Per-serving values are
// calculated from the serving size when it is metric.
//
// Returns one product, or null when no product matches.
async function lookupBarcode(code) {
  const digits = String(code || "").replace(/\D/g, "");

  if (digits.length < 8 || digits.length > 14) {
    throw new Error("Barcodes must have 8 to 14 digits.");
  }

  const apiKey = process.env.USDA_API_KEY;

  if (!apiKey) {
    throw new Error("USDA_API_KEY is missing from backend/.env");
  }

  const params = new URLSearchParams({
    api_key: apiKey,
    query: digits,
    dataType: "Branded",
    pageSize: "10",
  });

  const response = await fetch(`${SEARCH_URL}?${params}`);

  if (!response.ok) {
    throw new Error(`USDA returned status ${response.status}`);
  }

  const data = await response.json();
  const wanted = normalizeBarcode(digits);

  // Only accept an exact barcode match. A text search can
  // return unrelated products that mention the digits.
  const food = (data.foods || []).find(
    (item) => normalizeBarcode(item.gtinUpc) === wanted
  );

  if (!food) return null;

  const per100g = {
    calories: findNutrient(food, "Energy", "KCAL"),
    protein: findNutrient(food, "Protein", "G"),
    carbs: findNutrient(food, "Carbohydrate, by difference", "G"),
    fat: findNutrient(food, "Total lipid (fat)", "G"),
  };

  const grams = servingInGrams(food);

  const perServing = grams
    ? Object.fromEntries(
        Object.entries(per100g).map(([key, value]) => [
          key,
          value === null ? null : toNumber((value * grams) / 100),
        ])
      )
    : null;

  return {
    barcode: food.gtinUpc,
    name: food.description,
    brand: food.brandName || food.brandOwner || "",
    category: food.brandedFoodCategory || "",
    servingSize: grams,
    servingUnit: food.servingSizeUnit || "",
    householdServing: food.householdServingFullText || "",
    per100g,
    perServing,
  };
}

// ===========================================================
// USDA CONNECTION CHECK
// ===========================================================

// Make one tiny USDA request to confirm the API key works.
//
// Returns:
// { connected, keyConfigured, message, latencyMs, checkedAt }
//
// Never throws, so the frontend always gets a clear answer.
async function checkUsdaConnection() {
  const checkedAt = new Date().toISOString();
  const apiKey = process.env.USDA_API_KEY;

  if (!apiKey) {
    return {
      connected: false,
      keyConfigured: false,
      message: "USDA_API_KEY is missing from backend/.env. Add it and restart the backend.",
      latencyMs: null,
      checkedAt,
    };
  }

  const params = new URLSearchParams({
    api_key: apiKey,
    query: "apple",
    pageSize: "1",
    dataType: "Foundation",
  });

  const started = Date.now();

  try {
    const response = await fetch(`${SEARCH_URL}?${params}`, {
      signal: AbortSignal.timeout(8000),
    });

    const latencyMs = Date.now() - started;

    if (response.ok) {
      return {
        connected: true,
        keyConfigured: true,
        message: "Connected to USDA FoodData Central.",
        latencyMs,
        checkedAt,
      };
    }

    // 403 means USDA rejected the key itself.
    const message =
      response.status === 403
        ? "USDA rejected the API key. Check USDA_API_KEY in backend/.env and restart the backend."
        : response.status === 429
          ? "USDA rate limit reached. Wait an hour and try again."
          : `USDA returned status ${response.status}.`;

    return { connected: false, keyConfigured: true, message, latencyMs, checkedAt };

  } catch (error) {
    return {
      connected: false,
      keyConfigured: true,
      message: `Could not reach USDA (${error.cause?.code || error.name}). Check the internet connection.`,
      latencyMs: null,
      checkedAt,
    };
  }
}

module.exports = {
  lookupFood,
  lookupBarcode,
  checkUsdaConnection,
};
