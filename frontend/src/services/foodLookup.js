

/*
===========================================================
 SPACEBYTE - FOOD LOOKUP SERVICE
 File: frontend/src/services/foodLookup.js

 PURPOSE:
 1. Request food information from the SpaceByte backend.
 2. Receive nutrition matches from USDA and FatSecret.
 3. Support both array and object response formats.
 4. Return the top nutrition matches to OcrCapture.jsx.
 5. Preserve nutrition values, brand names, and serving data.
 6. Preserve provider information and nutrition basis.

 IMPORTANT:
 API credentials stay in backend/.env.
 The frontend never communicates directly with USDA
 or FatSecret.
===========================================================
*/

// ===========================================================
// BACKEND CONFIGURATION
// ===========================================================

// Uses VITE_API_URL from frontend/.env when available.
const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:5001";

// ===========================================================
// SEARCH FOR FOOD
// ===========================================================

export async function lookupFood(name, limit = 3) {

  // ---------------------------------------------------------
  // Validate the food name.
  // ---------------------------------------------------------

  if (!name || !String(name).trim()) {
    return [];
  }

  // ---------------------------------------------------------
  // Prepare the search parameters.
  // ---------------------------------------------------------

  const safeLimit = Math.min(
    10,
    Math.max(1, Number(limit) || 3)
  );

  const params = new URLSearchParams({
    name: String(name).trim(),
    limit: String(safeLimit),
  });

  // ---------------------------------------------------------
  // Request nutrition information from the backend.
  // ---------------------------------------------------------

  const response = await fetch(
    `${API_BASE_URL}/food-lookup?${params.toString()}`
  );

  // ---------------------------------------------------------
  // Handle backend errors.
  // ---------------------------------------------------------

  if (!response.ok) {

    const errorData = await response.json().catch(() => ({}));

    throw new Error(
      errorData.error ||
      `Food lookup failed with status ${response.status}`
    );
  }

  // ---------------------------------------------------------
  // Read the response from the backend.
  // ---------------------------------------------------------

  const data = await response.json();

  let results = [];

  if (Array.isArray(data)) {

    // Support older backend array responses.
    results = data;

  } else if (data && Array.isArray(data.results)) {

    // Support the updated USDA + FatSecret response.
    results = data.results;

    // Report provider errors without discarding
    // successful results from another provider.
    if (
      data.providerErrors &&
      Object.keys(data.providerErrors).length > 0
    ) {

      console.warn(
        "Some nutrition providers failed:",
        data.providerErrors
      );

    }

  } else {

    // Unexpected response format.
    console.error(
      "Unexpected food lookup response:",
      data
    );

    return [];
  }

  // ---------------------------------------------------------
  // Keep valid nutrition matches.
  // ---------------------------------------------------------

  const validResults = results.filter((food) => {

    return (
      food &&
      typeof food.name === "string" &&
      food.name.trim().length > 0
    );

  });

  // ---------------------------------------------------------
  // Preserve all returned nutrition and serving information.
  // ---------------------------------------------------------

  const normalizedResults = validResults.map((food) => ({

    ...food,

    // Preserve provider when supplied by the backend.
    provider: food.provider || "Unknown",

    // Preserve brand information.
    brand: food.brand || "",

    // Preserve serving information.
    serving: food.serving || null,

    // Preserve nutrition basis.
    nutritionBasis: food.nutritionBasis || "Unknown",

    // Preserve per-100g nutrition.
    per100g: food.per100g || {
      calories: null,
      protein: null,
      carbs: null,
      fat: null,
    },

    // Preserve per-serving nutrition.
    servingNutrition: food.servingNutrition || {
      calories: null,
      protein: null,
      carbs: null,
      fat: null,
    },

  }));

  // ---------------------------------------------------------
  // Return the requested number of matches.
  // ---------------------------------------------------------

  return normalizedResults.slice(0, safeLimit);
}
