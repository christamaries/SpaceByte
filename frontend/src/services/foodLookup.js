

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

// The backend requires a signed-in user for food lookups.
import { auth } from "../firebase";

// Build the Authorization header from the current
// Firebase user's ID token.
async function authHeaders() {
  const user = auth.currentUser;

  if (!user) {
    throw new Error("Please sign in to look up nutrition information.");
  }

  return { Authorization: `Bearer ${await user.getIdToken()}` };
}

// ===========================================================
// CHECK THE USDA AND FATSECRET CONNECTIONS
// ===========================================================

// Returns { connected, message, latencyMs, checkedAt }.
// connected is false (with a message) when the backend is
// down, the keys are missing or wrong, the database is
// unreachable, or (FatSecret) this network is not allowed.
const STATUS_PATHS = {
  usda: "/food-lookup/status",
  fatsecret: "/food-lookup/status/fatsecret",
};

export function checkUsdaStatus() {
  return checkProviderStatus("usda");
}

export async function checkProviderStatus(provider) {
  try {
    const response = await fetch(`${API_BASE_URL}${STATUS_PATHS[provider]}`, {
      headers: await authHeaders(),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return {
        connected: false,
        message: data.error || data.message || `Backend returned status ${response.status}.`,
      };
    }

    return data;

  } catch (err) {
    // fetch() itself fails when the backend is not running.
    return {
      connected: false,
      message:
        err.message === "Failed to fetch"
          ? "Cannot reach the SpaceByte backend. Is it running (npm run dev in backend)?"
          : err.message,
    };
  }
}

// ===========================================================
// ISS STANDARD MENU
// ===========================================================

// Returns the NASA ISS Standard Menu items:
// [{ name, type, servingGrams, calories, protein, carbs,
//    fat, sodiumMg, allergens }]
export async function getIssMenu() {
  const response = await fetch(`${API_BASE_URL}/food-lookup/iss-menu`, {
    headers: await authHeaders(),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Could not load the ISS menu (status ${response.status}).`);
  }

  return Array.isArray(data.items) ? data.items : [];
}

// ===========================================================
// SEARCH ALL FOOD SOURCES BY NAME
// ===========================================================

// Returns { iss, saved, usda, usdaError }:
// - iss:   ISS Standard Menu items (per serving)
// - saved: foods already entered in SpaceByte (per serving)
// - usda:  USDA FoodData Central matches (per 100 g)
export async function searchFoods(name) {
  const params = new URLSearchParams({ name: String(name || "").trim() });

  const response = await fetch(
    `${API_BASE_URL}/food-lookup/search?${params.toString()}`,
    { headers: await authHeaders() }
  );

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Food search failed with status ${response.status}`);
  }

  return {
    iss: data.iss || [],
    saved: data.saved || [],
    usda: data.usda || [],
    usdaError: data.usdaError || null,
  };
}

// ===========================================================
// LOOK UP A BARCODE
// ===========================================================

// Returns the matching product, or null when USDA has no
// product with this barcode.
export async function lookupBarcode(code) {
  const digits = String(code || "").replace(/\D/g, "");

  const response = await fetch(
    `${API_BASE_URL}/food-lookup/barcode/${encodeURIComponent(digits)}`,
    { headers: await authHeaders() }
  );

  if (response.status === 404) {
    return null;
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      data.error || `Barcode lookup failed with status ${response.status}`
    );
  }

  return data.product || null;
}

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
    `${API_BASE_URL}/food-lookup?${params.toString()}`,
    { headers: await authHeaders() }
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
