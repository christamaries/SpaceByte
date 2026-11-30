

/*
===========================================================
 SPACEBYTE - RECOMMENDATION SERVICE
 File: backend/src/services/recommendationService.js

 PURPOSE:
 1. Retrieve the user's profile and food preferences.
 2. Read food inventory from Firestore.
 3. Exclude foods that are out of stock.
 4. Filter foods that conflict with the user's allergies.
 5. Apply basic dietary restrictions.
 6. Return the remaining recommended foods.

 USED BY:
 recommendationController.js

 FIRESTORE COLLECTIONS:
 - users
 - inventory

 IMPORTANT:
 This version reads the entire inventory collection.
 If inventory is private to each user, filter records by
 the authenticated user's UID before returning recommendations.
===========================================================
*/


// Import the Firestore database connection.
const { db } = require("../config/firebase");

// Crew Health allergy/condition checks and inventory status.
const { getHealthContext, withConflicts } = require("./healthService");
const { getFoodStatus } = require("./inventoryService");


// ==========================================
//        GET FOOD RECOMMENDATIONS
// ==========================================

/**
 * Generate food recommendations based on the user's
 * profile, dietary preferences, allergies, and inventory.
 *
 * @param {string} userId - Authenticated user's Firebase UID.
 *
 * Returns:
 * An array of food items that pass the availability and
 * supported dietary preference checks.
 */
async function getRecommendations(userId) {

  // Crew Health data: saved allergies and preferences, plus
  // allergens implied by medical conditions (for example
  // celiac disease -> Gluten), and personal targets.
  const health = await getHealthContext(userId);

  const inventorySnapshot =
    await db
      .collection("inventory")
      .get();

  const foods =
    inventorySnapshot.docs.map(
      doc => ({
        id: doc.id,
        ...doc.data()
      })
    );

  // Per-meal carbohydrate limit (set for diabetes).
  const carbLimit = health.targets.perMealCarbLimit;

  return withConflicts(foods, health.effectiveRestrictions)

    // Keep foods that are in stock, not expired, and safe.
    .filter(food =>
      Number(food.quantity) > 0 &&
      getFoodStatus(food) !== "EXPIRED" &&
      food.healthConflicts.length === 0
    )

    // Keep foods within the per-meal carb limit, if any.
    .filter(food =>
      !carbLimit || (Number(food.carbs) || 0) <= carbLimit
    )

    // Prefer foods that expire soon (to reduce waste),
    // then foods with the most stock.
    .sort((a, b) => {
      const aSoon = getFoodStatus(a) === "EXPIRING" ? 0 : 1;
      const bSoon = getFoodStatus(b) === "EXPIRING" ? 0 : 1;

      return aSoon - bSoon || Number(b.quantity) - Number(a.quantity);
    });
}


// ==========================================
//              EXPORT SERVICE
// ==========================================

// Allow other backend files to import this function.
module.exports = {
  getRecommendations
};
