
/*
===========================================================
 SPACEBYTE - FOOD LOOKUP SERVICE
 File: backend/src/services/foodLookupService.js

 PURPOSE:
 1. Search USDA FoodData Central.
 2. Search FatSecret.
 3. Include generic and branded/processed foods.
 4. Normalize nutrition information when serving weights
    allow a valid per-100-gram calculation.
 5. Rank and combine matches from both providers.
 6. Prioritize matching brands, products, and varieties.
 7. Return the best three matches for astronaut review.
 8. Keep provider errors separate so one failed API does
    not prevent results from the other provider.

 BRAND AND PRODUCT MATCHING:
 - Supports different brands without hardcoding each one.
 - Rewards results whose brand matches the search phrase.
 - Penalizes results with a conflicting brand.
 - Prioritizes requested flavors and product varieties.
 - Penalizes conflicting varieties such as Zero or Diet
   when the search specifically requests Original.
 - Keeps generic foods available as alternatives.

 IMPORTANT:
 - API credentials belong in backend/.env.
 - Missing nutrition values remain null, not zero.
 - Do not assume a branded serving equals 100 grams.
 - Brand matching depends on the frontend including the
   brand name in the search phrase.
===========================================================
*/

const path = require("path");

// Load environment variables from backend/.env.
require("dotenv").config({
  path: path.resolve(__dirname, "../../.env")
});

const USDA_SEARCH_URL =
  "https://api.nal.usda.gov/fdc/v1/foods/search";

const FATSECRET_TOKEN_URL =
  "https://oauth.fatsecret.com/connect/token";

const FATSECRET_API_URL =
  "https://platform.fatsecret.com/rest/server.api";

// Cache the FatSecret access token in memory.
let fatSecretToken = null;
let fatSecretTokenExpiresAt = 0;

// -----------------------------------------------------------
// Convert a value to a rounded number.
// Missing or invalid values remain null.
// -----------------------------------------------------------
function toNumber(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number)
    ? Math.round(number * 10) / 10
    : null;
}

// -----------------------------------------------------------
// Normalize names for searching and matching.
// This makes brand comparisons less sensitive to punctuation,
// capitalization, and extra spaces.
//
// Examples:
// "Coca-Cola" becomes "coca cola"
// "Ocean Spray" becomes "ocean spray"
// -----------------------------------------------------------
function normalizeName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// -----------------------------------------------------------
// PRODUCT VARIANTS
//
// These are common product varieties found in drinks and
// packaged foods.
//
// They are not brand names. They help distinguish products
// such as Original, Zero Sugar, Diet, Cherry, and Vanilla.
// -----------------------------------------------------------
const PRODUCT_VARIANTS = [
  "zero sugar",
  "sugar free",
  "no sugar",
  "reduced sugar",
  "fruit punch",
  "blue raspberry",
  "unsweetened",
  "sweetened",
  "strawberry",
  "grapefruit",
  "pineapple",
  "cranberry",
  "original",
  "classic",
  "regular",
  "organic",
  "vanilla",
  "cherry",
  "orange",
  "grape",
  "lemon",
  "lime",
  "tropical",
  "peach",
  "mango",
  "apple",
  "diet",
  "zero",
  "light"
];

// -----------------------------------------------------------
// Check whether a phrase exists as complete words.
// This prevents partial-word matches.
// -----------------------------------------------------------
function containsPhrase(text, phrase) {
  const normalizedText = normalizeName(text);
  const normalizedPhrase = normalizeName(phrase);

  if (!normalizedText || !normalizedPhrase) {
    return false;
  }

  return (
    ` ${normalizedText} `.includes(
      ` ${normalizedPhrase} `
    )
  );
}

// -----------------------------------------------------------
// Extract product variants from a search phrase.
//
// Longer phrases are checked first.
//
// Example:
// "Coca-Cola Zero Sugar"
//
// Returns:
// ["zero sugar"]
//
// This avoids counting "zero" separately when the search
// already contains the complete phrase "zero sugar".
// -----------------------------------------------------------
function getRequestedVariants(searchName) {
  const query = normalizeName(searchName);

  const matchingVariants = PRODUCT_VARIANTS
    .filter((variant) => containsPhrase(query, variant))
    .sort((a, b) => b.length - a.length);

  const selectedVariants = [];

  for (const variant of matchingVariants) {
    const overlapsExistingVariant = selectedVariants.some(
      (selected) => {
        return (
          containsPhrase(selected, variant) ||
          containsPhrase(variant, selected)
        );
      }
    );

    if (!overlapsExistingVariant) {
      selectedVariants.push(variant);
    }
  }

  return selectedVariants;
}

// -----------------------------------------------------------
// DETECT THE REQUESTED BRAND FROM THE SEARCH PHRASE
//
// This does not contain individual brand names.
//
// It identifies the words before the first recognized
// product variety.
//
// Examples:
//
// "Coca-Cola Zero Sugar"
// Requested brand phrase: "coca cola"
//
// "Coca-Cola Original"
// Requested brand phrase: "coca cola"
//
// "Ocean Spray cranberry juice cocktail"
// Requested brand phrase: "ocean spray"
//
// "Tropicana orange juice"
// Requested brand phrase: "tropicana"
//
// "Orange juice"
// Requested brand phrase: ""
//
// This allows generic searches to work normally.
// -----------------------------------------------------------
function getRequestedBrandPhrase(searchName) {
  const queryWords = normalizeName(searchName)
    .split(" ")
    .filter(Boolean);

  const requestedVariants = getRequestedVariants(searchName);

  if (queryWords.length === 0 || requestedVariants.length === 0) {
    return "";
  }

  // Find the first requested product variety.
  let firstVariantIndex = -1;

  for (const variant of requestedVariants) {
    const variantWords = variant.split(" ");

    for (
      let index = 0;
      index <= queryWords.length - variantWords.length;
      index += 1
    ) {
      const possiblePhrase = queryWords
        .slice(index, index + variantWords.length)
        .join(" ");

      if (possiblePhrase === variant) {
        if (
          firstVariantIndex === -1 ||
          index < firstVariantIndex
        ) {
          firstVariantIndex = index;
        }
      }
    }
  }

  // No usable brand prefix was found.
  if (firstVariantIndex <= 0) {
    return "";
  }

  const possibleBrandWords = queryWords.slice(
    0,
    firstVariantIndex
  );

  // Ignore common filler words.
  const ignoredWords = [
    "the",
    "a",
    "an",
    "and",
    "of",
    "by"
  ];

  const brandWords = possibleBrandWords.filter(
    (word) => !ignoredWords.includes(word)
  );

  return brandWords.join(" ");
}

// -----------------------------------------------------------
// BRAND AND PRODUCT-AWARE FOOD RELEVANCE SCORE
//
// PRIORITY:
// 1. Requested brand match.
// 2. Requested product name.
// 3. Requested product variety.
// 4. Penalizing conflicting brands.
// 5. Penalizing conflicting varieties.
// 6. Nutrition completeness.
//
// This does not contain individual brand rules.
// -----------------------------------------------------------
function scoreFood(food, searchName) {
  const resultName = normalizeName(food.name);
  const resultBrand = normalizeName(food.brand);
  const query = normalizeName(searchName);

  if (!resultName || !query) {
    return 0;
  }

  const queryWords = query.split(" ").filter(Boolean);
  const resultWords = resultName.split(" ");

  let score = 0;

  // ---------------------------------------------------------
  // 1. EXACT PRODUCT-NAME MATCH
  // ---------------------------------------------------------

  if (resultName === query) {
    score += 150;
  }

  // ---------------------------------------------------------
  // 2. REQUESTED BRAND MATCHING
  // ---------------------------------------------------------
  // Detect a requested brand from the search phrase.
  //
  // Example:
  // Search: "Coca-Cola Zero Sugar"
  // Requested brand: "Coca-Cola"
  //
  // Result brand: "Coca-Cola"
  // This should receive a strong reward.
  //
  // Result brand: "TGI Friday's"
  // This should receive a strong penalty.
  // ---------------------------------------------------------

  const requestedBrand =
    getRequestedBrandPhrase(searchName);

  const ignoredBrandWords = [
    "inc",
    "llc",
    "ltd",
    "limited",
    "company",
    "corporation",
    "corp",
    "co",
    "the"
  ];

  const brandWords = resultBrand
    .split(" ")
    .filter((word) => {
      return (
        word.length > 1 &&
        !ignoredBrandWords.includes(word)
      );
    });

  let matchingBrandWords = [];

  // ---------------------------------------------------------
  // 2A. Compare the requested brand with the provider brand.
  // ---------------------------------------------------------

  if (requestedBrand) {
    if (resultBrand === requestedBrand) {
      // Exact brand match.
      score += 250;
    } else if (
      containsPhrase(resultBrand, requestedBrand) ||
      containsPhrase(requestedBrand, resultBrand)
    ) {
      // Partial brand match.
      score += 150;
    } else if (resultBrand) {
      // A different provider brand is a major mismatch.
      score -= 250;
    } else {
      // The provider did not identify a brand.
      // Keep the result available, but do not reward it.
      score -= 30;
    }
  }

  // ---------------------------------------------------------
  // 2B. Existing brand-word matching.
  // ---------------------------------------------------------
  // This also supports searches where a brand is included
  // but a product variant is not available for detection.
  // ---------------------------------------------------------

  if (brandWords.length > 0) {
    matchingBrandWords = brandWords.filter((word) => {
      return queryWords.includes(word);
    });

    if (matchingBrandWords.length > 0) {
      const brandMatchRatio =
        matchingBrandWords.length / brandWords.length;

      score += 80 * brandMatchRatio;

      if (brandMatchRatio === 1) {
        score += 30;
      }
    }
  }

  // ---------------------------------------------------------
  // 3. PRODUCT NAME MATCHING
  // ---------------------------------------------------------
  // Remove brand words from the query when the provider
  // identifies those same words as its brand.
  //
  // Example:
  // Query: "Coca-Cola Original"
  // Brand: "Coca-Cola"
  // Product words: "original"
  // ---------------------------------------------------------

  const productQueryWords = queryWords.filter((word) => {
    return !matchingBrandWords.includes(word);
  });

  let matchedProductWords = 0;

  for (const word of productQueryWords) {
    if (resultWords.includes(word)) {
      score += 25;
      matchedProductWords += 1;
    } else if (resultName.includes(word)) {
      score += 10;
      matchedProductWords += 1;
    }
  }

  if (
    productQueryWords.length > 0 &&
    matchedProductWords === productQueryWords.length
  ) {
    score += 50;
  }

  // ---------------------------------------------------------
  // 4. PRODUCT VARIANT MATCHING
  // ---------------------------------------------------------
  // Reward requested varieties and penalize conflicting ones.
  //
  // Examples:
  // Search: Coca-Cola Original
  // Result: Coca-Cola Original Taste
  //
  // Search: Coca-Cola Zero Sugar
  // Result: Coca-Cola Zero Sugar
  // ---------------------------------------------------------

  const requestedVariants =
    getRequestedVariants(searchName);

  const resultVariants =
    getRequestedVariants(resultName);

  for (const variant of requestedVariants) {
    if (containsPhrase(resultName, variant)) {
      score += 100;
    } else {
      score -= 60;
    }
  }

  for (const variant of resultVariants) {
    if (!requestedVariants.includes(variant)) {
      score -= 75;
    }
  }

  // ---------------------------------------------------------
  // 5. NUTRITION COMPLETENESS
  // ---------------------------------------------------------
  // Nutrition completeness is useful, but it must not
  // outweigh an incorrect brand or product variety.
  //
  // Missing nutrition values remain null.
  // ---------------------------------------------------------

  const nutrition = food.per100g || {};
  const servingNutrition = food.servingNutrition || {};

  const nutritionToScore =
    Object.values(nutrition).some(
      (value) => value !== null && value !== undefined
    )
      ? nutrition
      : servingNutrition;

  if (
    nutritionToScore.calories !== null &&
    nutritionToScore.calories !== undefined
  ) {
    score += 5;
  }

  if (
    nutritionToScore.protein !== null &&
    nutritionToScore.protein !== undefined
  ) {
    score += 2;
  }

  if (
    nutritionToScore.carbs !== null &&
    nutritionToScore.carbs !== undefined
  ) {
    score += 2;
  }

  if (
    nutritionToScore.fat !== null &&
    nutritionToScore.fat !== undefined
  ) {
    score += 2;
  }

  // ---------------------------------------------------------
  // 6. FOOD TYPE
  // ---------------------------------------------------------

  if (food.foodType === "Generic") {
    score += 1;
  }

  if (
    food.foodType === "Brand" ||
    food.foodType === "Branded"
  ) {
    score += 2;
  }

  return score;
}

// -----------------------------------------------------------
// Find a USDA nutrient using its ID first.
//
// Nutrient IDs:
// 1008 = Energy (kcal)
// 1003 = Protein
// 1005 = Carbohydrate
// 1004 = Total lipid (fat)
// -----------------------------------------------------------
function findUsdaNutrient(food, nutrientId, nutrientName) {
  const nutrients = food.foodNutrients || [];

  const nutrient = nutrients.find((item) => {
    return (
      Number(item.nutrientId) === nutrientId ||
      item.nutrientName === nutrientName
    );
  });

  return nutrient ? toNumber(nutrient.value) : null;
}

// -----------------------------------------------------------
// Convert USDA nutrient values into a per-100-gram basis
// only when the source serving information supports it.
// -----------------------------------------------------------
function normalizeUsdaFood(food) {
  const isBranded = food.dataType === "Branded";

  const rawNutrition = {
    calories: findUsdaNutrient(food, 1008, "Energy"),
    protein: findUsdaNutrient(food, 1003, "Protein"),
    carbs: findUsdaNutrient(
      food,
      1005,
      "Carbohydrate, by difference"
    ),
    fat: findUsdaNutrient(
      food,
      1004,
      "Total lipid (fat)"
    )
  };

  const emptyNutrition = {
    calories: null,
    protein: null,
    carbs: null,
    fat: null
  };

  // USDA values are already per 100 g (or 100 ml).
  let per100g = rawNutrition;
  let servingNutrition = emptyNutrition;
  let nutritionBasis = "100 g";

  if (isBranded) {
    const servingSize = toNumber(food.servingSize);

    const servingUnit = String(
      food.servingSizeUnit || ""
    ).toLowerCase();

    const isLiquid = ["ml", "mlt"].includes(servingUnit);
    const isMetric = isLiquid || ["g", "grm"].includes(servingUnit);

    if (servingSize > 0 && isMetric) {
      servingNutrition = Object.fromEntries(
        Object.entries(rawNutrition).map(([key, value]) => [
          key,
          value === null ? null : toNumber((value * servingSize) / 100)
        ])
      );
    }

    if (isLiquid) {
      // 100 ml is not automatically equivalent to 100 g.
      per100g = emptyNutrition;
      nutritionBasis = "100 ml";
    }
  }

  return {
    name: food.description || "Unnamed USDA food",
    brand: food.brandOwner || food.brandName || "",
    provider: "USDA",
    foodType: food.dataType || "USDA food",
    serving: {
      size: toNumber(food.servingSize),
      unit: food.servingSizeUnit || "",
      description: food.householdServingFullText || ""
    },
    nutritionBasis,
    per100g,
    servingNutrition
  };
}

// -----------------------------------------------------------
// Search USDA FoodData Central.
//
// Includes:
// Foundation = minimally processed foods
// SR Legacy = established reference foods
// Branded = packaged and commercial products
// FNDDS = foods and beverages as consumed
// -----------------------------------------------------------
async function searchUSDA(searchName) {
  const apiKey = process.env.USDA_API_KEY;

  if (!apiKey) {
    throw new Error("USDA_API_KEY is missing from backend/.env");
  }

  const params = new URLSearchParams({
    api_key: apiKey,
    query: searchName,
    pageSize: "30",
    dataType: "Foundation,SR Legacy,Branded,FNDDS"
  });

  const response = await fetch(
    `${USDA_SEARCH_URL}?${params}`
  );

  if (!response.ok) {
    throw new Error(`USDA returned status ${response.status}`);
  }

  const data = await response.json();

  return (data.foods || []).map(normalizeUsdaFood);
}

// -----------------------------------------------------------
// Get a FatSecret OAuth 2.0 access token.
//
// Credentials are read from backend/.env.
// -----------------------------------------------------------
async function getFatSecretToken() {
  const clientId = process.env.FATSECRET_CLIENT_ID;
  const clientSecret = process.env.FATSECRET_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error(
      "FATSECRET_CLIENT_ID or FATSECRET_CLIENT_SECRET is missing from backend/.env"
    );
  }

  if (
    fatSecretToken &&
    Date.now() < fatSecretTokenExpiresAt - 60000
  ) {
    return fatSecretToken;
  }

  const credentials = Buffer.from(
    `${clientId}:${clientSecret}`
  ).toString("base64");

  const response = await fetch(FATSECRET_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope: "basic"
    })
  });

  if (!response.ok) {
    throw new Error(
      `FatSecret token request failed with status ${response.status}`
    );
  }

  const data = await response.json();

  if (!data.access_token) {
    throw new Error("FatSecret did not return an access token.");
  }

  fatSecretToken = data.access_token;

  fatSecretTokenExpiresAt =
    Date.now() + (Number(data.expires_in) || 3600) * 1000;

  return fatSecretToken;
}

// -----------------------------------------------------------
// Make an authenticated FatSecret API request.
// -----------------------------------------------------------
async function fatSecretRequest(parameters) {
  const token = await getFatSecretToken();

  const response = await fetch(FATSECRET_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      ...parameters,
      format: "json"
    })
  });

  if (!response.ok) {
    throw new Error(
      `FatSecret returned status ${response.status}`
    );
  }

  const data = await response.json();

  if (data.error) {
    throw new Error(
      data.error.message || "FatSecret API request failed."
    );
  }

  return data;
}

// -----------------------------------------------------------
// Convert FatSecret serving nutrition to per 100 grams.
//
// FatSecret may return gram-based or milliliter-based
// servings. Volume-based nutrition is labeled separately.
// -----------------------------------------------------------
function normalizeFatSecretFood(food) {
  const servingsData = food.servings?.serving;

  const servings = Array.isArray(servingsData)
    ? servingsData
    : servingsData
      ? [servingsData]
      : [];

  const hundredGramServing = servings.find((serving) => {
    return (
      String(serving.metric_serving_unit || "").toLowerCase() === "g" &&
      Math.abs(Number(serving.metric_serving_amount) - 100) < 0.1
    );
  });

  const selectedServing =
    hundredGramServing || servings[0] || null;

  const rawNutrition = selectedServing
    ? {
        calories: toNumber(selectedServing.calories),
        protein: toNumber(selectedServing.protein),
        carbs: toNumber(selectedServing.carbohydrate),
        fat: toNumber(selectedServing.fat)
      }
    : {
        calories: null,
        protein: null,
        carbs: null,
        fat: null
      };

  const metricAmount = selectedServing
    ? toNumber(selectedServing.metric_serving_amount)
    : null;

  const metricUnit = selectedServing
    ? String(
        selectedServing.metric_serving_unit || ""
      ).toLowerCase()
    : "";

  let per100g = {
    calories: null,
    protein: null,
    carbs: null,
    fat: null
  };

  let nutritionBasis = "serving";

  if (
    selectedServing &&
    metricAmount > 0 &&
    metricUnit === "g"
  ) {
    const multiplier = 100 / metricAmount;

    per100g = {
      calories:
        rawNutrition.calories === null
          ? null
          : toNumber(rawNutrition.calories * multiplier),

      protein:
        rawNutrition.protein === null
          ? null
          : toNumber(rawNutrition.protein * multiplier),

      carbs:
        rawNutrition.carbs === null
          ? null
          : toNumber(rawNutrition.carbs * multiplier),

      fat:
        rawNutrition.fat === null
          ? null
          : toNumber(rawNutrition.fat * multiplier)
    };

    nutritionBasis = "100 g";
  } else if (
    selectedServing &&
    metricAmount > 0 &&
    metricUnit === "ml"
  ) {
    nutritionBasis = "100 ml";
  }

  return {
    name: food.food_name || "Unnamed FatSecret food",
    brand: food.brand_name || "",
    provider: "FatSecret",
    foodType: food.food_type || "",
    serving: selectedServing
      ? {
          size: metricAmount,
          unit: metricUnit,
          description:
            selectedServing.serving_description || ""
        }
      : null,
    nutritionBasis,
    per100g,
    servingNutrition: rawNutrition
  };
}

// -----------------------------------------------------------
// Search FatSecret.
//
// First search for food names, then retrieve detailed
// nutrition and serving information for each result.
// -----------------------------------------------------------
async function searchFatSecret(searchName) {
  const searchData = await fatSecretRequest({
    method: "foods.search",
    search_expression: searchName,
    max_results: "50",
    page_number: "0"
  });

  const foodData = searchData.foods?.food;

  const foods = Array.isArray(foodData)
    ? foodData
    : foodData
      ? [foodData]
      : [];

  // Retrieve detailed nutrition for each search match.
  const detailedFoods = await Promise.all(
    foods.slice(0, 10).map(async (food) => {
      try {
        const detailData = await fatSecretRequest({
          method: "food.get",
          food_id: String(food.food_id)
        });

        const detailedFood = detailData.food;

        if (!detailedFood) {
          return null;
        }

        return normalizeFatSecretFood(detailedFood);
      } catch (error) {
        // Keep the search result even if its detail request fails.
        // Do not invent nutrition values.
        return {
          name: food.food_name || "Unnamed FatSecret food",
          brand: food.brand_name || "",
          provider: "FatSecret",
          foodType: food.food_type || "",
          serving: null,
          nutritionBasis: "unavailable",
          per100g: {
            calories: null,
            protein: null,
            carbs: null,
            fat: null
          },
          servingNutrition: {
            calories: null,
            protein: null,
            carbs: null,
            fat: null
          }
        };
      }
    })
  );

  return detailedFoods.filter(Boolean);
}

// -----------------------------------------------------------
// Main lookup function.
//
// Both providers are searched independently.
// A failure from one provider does not cancel the other.
//
// The search phrase comes from the frontend.
// For brand matching to work, it should include both:
//
// Brand + Food Name
//
// Examples:
// Ocean Spray cranberry juice
// Tropicana orange juice
// Minute Maid apple juice
// Gatorade fruit punch
// -----------------------------------------------------------
async function lookupFood(name, limit = 3) {
  if (!name || !String(name).trim()) {
    return {
      results: [],
      providerErrors: {}
    };
  }

  const searchName = String(name).trim();

  const resultLimit = Math.max(
    1,
    Math.min(Number(limit) || 3, 10)
  );

  const providerErrors = {};

  // Run USDA and FatSecret searches at the same time.
  const [usdaResult, fatSecretResult] = await Promise.allSettled([
    searchUSDA(searchName),
    searchFatSecret(searchName)
  ]);

  let usdaFoods = [];
  let fatSecretFoods = [];

  if (usdaResult.status === "fulfilled") {
    usdaFoods = usdaResult.value;
  } else {
    providerErrors.USDA =
      usdaResult.reason?.message || "USDA lookup failed.";

    console.error("USDA lookup failed:", usdaResult.reason);
  }

  if (fatSecretResult.status === "fulfilled") {
    fatSecretFoods = fatSecretResult.value;
  } else {
    providerErrors.FatSecret =
      fatSecretResult.reason?.message || "FatSecret lookup failed.";

    console.error("FatSecret lookup failed:", fatSecretResult.reason);
  }

  // Combine the two provider result lists.
  const combinedFoods = [
    ...usdaFoods,
    ...fatSecretFoods
  ];

  // Rank results by:
  // 1. Requested brand.
  // 2. Product-name relevance.
  // 3. Requested product variety.
  // 4. Nutrition completeness.
  const rankedFoods = combinedFoods
    .map((food) => ({
      ...food,
      score: scoreFood(food, searchName)
    }))
    .sort((a, b) => b.score - a.score);

  // ---------------------------------------------------------
  // REMOVE DUPLICATE ENTRIES
  // ---------------------------------------------------------
  // Keep records with different brands separate.
  // This allows the astronaut to compare different products.
  // ---------------------------------------------------------

  const seen = new Set();

  const uniqueFoods = rankedFoods.filter((food) => {
    const key = [
      normalizeName(food.name),
      normalizeName(food.brand)
    ].join("|");

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });

  // Return only the best matches.
  const results = uniqueFoods
    .slice(0, resultLimit)
    .map(({ score, ...food }) => food);

  return {
    results,
    providerErrors
  };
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

  const response = await fetch(`${USDA_SEARCH_URL}?${params}`);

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
    calories: findUsdaNutrient(food, 1008, "Energy"),
    protein: findUsdaNutrient(food, 1003, "Protein"),
    carbs: findUsdaNutrient(food, 1005, "Carbohydrate, by difference"),
    fat: findUsdaNutrient(food, 1004, "Total lipid (fat)"),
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
    const response = await fetch(`${USDA_SEARCH_URL}?${params}`, {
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

// ===========================================================
// FATSECRET CONNECTION CHECK
// ===========================================================

// Tests the keys and this network with a one-result search.
// FatSecret only accepts requests from IP addresses added
// to the account, so a blocked network is reported
// separately from wrong keys.
async function checkFatSecretConnection() {
  const checkedAt = new Date().toISOString();

  if (!process.env.FATSECRET_CLIENT_ID || !process.env.FATSECRET_CLIENT_SECRET) {
    return {
      connected: false,
      keyConfigured: false,
      message:
        "FATSECRET_CLIENT_ID and FATSECRET_CLIENT_SECRET are missing from backend/.env. Searches use USDA only.",
      latencyMs: null,
      checkedAt,
    };
  }

  const started = Date.now();

  try {
    await fatSecretRequest({
      method: "foods.search",
      search_expression: "apple",
      max_results: "1",
    });

    return {
      connected: true,
      keyConfigured: true,
      message: "Connected to FatSecret.",
      latencyMs: Date.now() - started,
      checkedAt,
    };

  } catch (error) {
    const text = String(error.message || "");
    const ip = text.match(/invalid ip address[^']*'([^']+)'/i);

    const message = ip
      ? `This network (${ip[1]}) is not on the FatSecret allowed list. Add it under API keys > IP restrictions. Searches use USDA meanwhile.`
      : /token request failed/i.test(text)
        ? "FatSecret rejected the keys. Check FATSECRET_CLIENT_ID and FATSECRET_CLIENT_SECRET in backend/.env."
        : error.cause?.code
          ? `Could not reach FatSecret (${error.cause.code}). Check the internet connection.`
          : `FatSecret error: ${text}`;

    return { connected: false, keyConfigured: true, message, latencyMs: null, checkedAt };
  }
}


module.exports = {
  lookupFood,
  lookupBarcode,
  checkUsdaConnection,
  checkFatSecretConnection,
};
