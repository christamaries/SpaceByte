/*
===========================================================
 SPACEBYTE - HEALTH SERVICE
 File: backend/src/services/healthService.js

 PURPOSE:
 Connects the Crew Health page to food management.

 1. PERSONAL TARGETS
    Daily calories, protein, carbs, and fat calculated from
    each crew member's sex, age, height, and weight.

 2. ALLERGY CHECKS
    One conflict check used by the inventory list, dashboard,
    meal planner, recommendations, and partner catalogs.

 3. MEDICAL-CONDITION RULES
    Pre-existing conditions adjust targets and add checks,
    for example celiac disease -> avoid gluten.

 4. CREW TOTALS
    Everyone's targets added together, so supply forecasts
    use the crew's real needs.

 DATA SOURCES (Firestore):
 - users/{uid}.healthProfile          (Crew Health form)
 - users/{uid}/dietaryRestrictions    (allergies & preferences)

 IMPORTANT:
 These are planning estimates for the prototype, not medical
 advice. Flight surgeons set real crew nutrition plans.
===========================================================
*/

const { db } = require("../config/firebase");


// ===========================================================
// CONFIGURATION
// ===========================================================

// Used when a crew member has not entered height and weight.
// Matches the previous fixed targets in the app.
const DEFAULT_TARGETS = {
  calories: 2800,
  protein: 120,
  carbs: 350,
  fat: 90,
  fiber: 39,
};

// Fiber: 14 g per 1,000 kcal (US Dietary Guidelines).
const FIBER_G_PER_1000_KCAL = 14;

// Number of crew seats. Matches CREW.size in the frontend
// spacebyteConfig.js. Seats without a profile use DEFAULT_TARGETS.
const CREW_SIZE = 4;

// Used when age is not entered. Typical astronaut age.
const DEFAULT_AGE = 40;

// Daily energy = BMR x activity factor.
//
// Factors and labels come from the NASA worksheet in
// Documents/ISS Standard Menu.pdf ("Astronaut Energy Needs"):
//   1.2  no exercise
//   1.55 moderate exercise (3-5 days a week)
//   1.9  very active (hard exercise 5-7 days a week)
const ACTIVITY_LEVELS = {
  sedentary: { factor: 1.2, label: "No exercise" },
  moderate: { factor: 1.55, label: "Moderate exercise" },
  very_active: { factor: 1.9, label: "Very active" },
};

const DEFAULT_ACTIVITY = "moderate";

// Sodium per serving (mg) flagged for hypertension.
// 460 mg is 20% of the 2,300 mg daily value, which the FDA
// describes as "high".
const HIGH_SODIUM_MG = 460;

// Protein per kg of body weight.
const PROTEIN_G_PER_KG = 1.2;

// Share of calories from fat.
const FAT_SHARE = 0.3;


// ===========================================================
// MEDICAL-CONDITION RULES
// ===========================================================

// Each rule is matched against the crew member's condition
// names (case-insensitive, partial match).
//
// avoid:        allergens to treat like an allergy
// carbShareMax: maximum share of calories from carbs
// proteinPerKg: protein target override (g per kg)
// note:         explanation shown on the Crew Health page
const CONDITION_RULES = [
  {
    match: /celiac|coeliac/i,
    avoid: ["Gluten"],
    note: "Celiac: gluten flagged",
  },
  {
    match: /diabetes/i,
    carbShareMax: 0.45,
    note: "Diabetes: carbs capped at 45% of calories",
  },
  {
    match: /kidney|renal/i,
    proteinPerKg: 0.8,
    note: "Kidney disease: protein capped at 0.8 g/kg",
  },
  {
    match: /hypertension|high blood pressure/i,
    sodiumLimit: HIGH_SODIUM_MG,
    note: `Hypertension: sodium over ${HIGH_SODIUM_MG} mg flagged`,
  },
  {
    match: /lactose/i,
    avoid: ["Dairy"],
    note: "Lactose intolerance: dairy flagged",
  },
  {
    match: /osteoporosis/i,
    note: "Osteoporosis: favor calcium and vitamin D",
  },
  {
    match: /anemia|anaemia/i,
    note: "Anemia: favor iron-rich foods",
  },
];


// ===========================================================
// UNIT HELPERS
// ===========================================================

function toKilograms(weight, unit) {
  const value = Number(weight);
  if (!Number.isFinite(value) || value <= 0) return null;
  return unit === "lb" ? value * 0.453592 : value;
}

function toCentimeters(height, unit) {
  const value = Number(height);
  if (!Number.isFinite(value) || value <= 0) return null;
  return unit === "in" ? value * 2.54 : value;
}

function roundTo(value, step) {
  return Math.round(value / step) * step;
}


// ===========================================================
// CONDITION RULES FOR ONE PROFILE
// ===========================================================

// Returns the rules that apply to a list of condition names.
function getConditionRules(conditions = []) {
  const applied = [];

  for (const condition of conditions) {
    for (const rule of CONDITION_RULES) {
      if (rule.match.test(String(condition))) {
        applied.push({ ...rule, condition, match: undefined });
      }
    }
  }

  return {
    applied,

    // Allergens implied by conditions, e.g. celiac -> Gluten.
    avoid: [...new Set(applied.flatMap((rule) => rule.avoid || []))],

    carbShareMax: applied.reduce(
      (lowest, rule) =>
        rule.carbShareMax ? Math.min(lowest, rule.carbShareMax) : lowest,
      1
    ),

    proteinPerKg: applied.reduce(
      (lowest, rule) =>
        rule.proteinPerKg ? Math.min(lowest, rule.proteinPerKg) : lowest,
      Infinity
    ),

    // Sodium limit per serving (mg), or null.
    sodiumLimit: applied.reduce(
      (lowest, rule) =>
        rule.sodiumLimit ? Math.min(lowest ?? Infinity, rule.sodiumLimit) : lowest,
      null
    ),

    notes: applied.map((rule) => rule.note),
  };
}


// ===========================================================
// 1. PERSONAL NUTRITION TARGETS
// ===========================================================

// Basal metabolic rate (kcal/day) using the Harris-Benedict
// equations from the NASA "Astronaut Energy Needs" worksheet
// (Documents/ISS Standard Menu.pdf, page 4):
//
//   Male:   66.47 + 13.75 x kg + 5.003 x cm - 6.775 x age
//   Female: 655.1 + 9.563 x kg + 1.850 x cm - 4.676 x age
//
// Other / not given: the average of both equations.
function harrisBenedictBmr(sex, kg, cm, age) {
  const male = 66.47 + 13.75 * kg + 5.003 * cm - 6.775 * age;
  const female = 655.1 + 9.563 * kg + 1.85 * cm - 4.676 * age;

  if (sex === "Male") return male;
  if (sex === "Female") return female;
  return (male + female) / 2;
}

// Calculate daily targets from a health profile.
//
// Calories = Harris-Benedict BMR x activity factor
// (1.2, 1.55, or 1.9), as in the NASA worksheet.
//
// Returns:
// { calories, protein, carbs, fat, bmr, activity,
//   personalized, missing, assumptions, notes,
//   perMealCarbLimit, sodiumLimit }
function calculateTargets(profile = {}) {
  const kg = toKilograms(profile.weight, profile.weightUnit);
  const cm = toCentimeters(profile.height, profile.heightUnit);

  const rules = getConditionRules(profile.medicalConditions);

  const missing = [];
  if (!kg) missing.push("weight");
  if (!cm) missing.push("height");

  // Without height and weight, fall back to the defaults.
  if (missing.length > 0) {
    return {
      ...DEFAULT_TARGETS,
      personalized: false,
      missing,
      assumptions: [],
      notes: rules.notes,
      perMealCarbLimit: null,
      sodiumLimit: rules.sodiumLimit,
      bmr: null,
      activity: null,
    };
  }

  const assumptions = [];

  const age = Number(profile.age);
  const usedAge = Number.isFinite(age) && age > 0 ? age : DEFAULT_AGE;
  if (usedAge !== age) assumptions.push(`age assumed to be ${DEFAULT_AGE}`);

  if (profile.sex !== "Male" && profile.sex !== "Female") {
    assumptions.push("sex not set, so the average of the male and female equations is used");
  }

  const activityKey = ACTIVITY_LEVELS[profile.activityLevel]
    ? profile.activityLevel
    : DEFAULT_ACTIVITY;
  const activity = { key: activityKey, ...ACTIVITY_LEVELS[activityKey] };

  if (!ACTIVITY_LEVELS[profile.activityLevel]) {
    assumptions.push(`activity level assumed to be ${activity.label.toLowerCase()} (x${activity.factor})`);
  }

  const bmr = harrisBenedictBmr(profile.sex, kg, cm, usedAge);
  const calories = roundTo(bmr * activity.factor, 10);

  // Protein: per kg of body weight, lowered by kidney rules.
  const proteinPerKg = Math.min(PROTEIN_G_PER_KG, rules.proteinPerKg);
  const protein = Math.round(kg * proteinPerKg);

  // Carbs: what remains after protein and fat, capped by
  // diabetes rules. Any calories removed from carbs move to fat.
  const proteinKcal = protein * 4;
  let fatKcal = calories * FAT_SHARE;
  let carbKcal = calories - proteinKcal - fatKcal;

  const carbCap = calories * rules.carbShareMax;
  if (carbKcal > carbCap) {
    fatKcal += carbKcal - carbCap;
    carbKcal = carbCap;
  }

  const carbs = Math.round(carbKcal / 4);

  return {
    calories,
    protein,
    carbs,
    fat: Math.round(fatKcal / 9),
    fiber: Math.round((calories / 1000) * FIBER_G_PER_1000_KCAL),
    bmr: Math.round(bmr),
    activity,
    sodiumLimit: rules.sodiumLimit,
    personalized: true,
    missing: [],
    assumptions,
    notes: rules.notes,

    // Diabetes: spread carbs across 3 meals.
    perMealCarbLimit: rules.carbShareMax < 1 ? Math.round(carbs / 3) : null,
  };
}


// ===========================================================
// 2. ALLERGY AND CONDITION CONFLICTS
// ===========================================================

// Map common words onto the allergen names stored on foods,
// so "milk" or "lactose" matches "Dairy".
const ALLERGEN_SYNONYMS = {
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  wheat: "gluten",
  celiac: "gluten",
  egg: "eggs",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  crustacean: "shellfish",
  nut: "tree nuts",
  almond: "tree nuts",
  walnut: "tree nuts",
  peanut: "peanuts",
  soya: "soy",
};

// Words in a food NAME that reveal an allergen when the
// food has no allergen list (e.g. manually entered items).
const NAME_HINTS = {
  // "peanut butter" and "almond milk" are not dairy.
  dairy: /(?<!(peanut|almond|nut|soy|oat|coconut) )(milk|butter)|cheese|cream|yogurt|yoghurt/i,
  // Buckwheat is gluten-free despite its name.
  gluten: /bread|(?<!buck)wheat|flour|pasta|macaroni|spaghetti|noodle|pizza|tortilla|cracker|cookie|cake|ramen|bagel|cereal|rye|barley/i,
  // "eggplant" is not egg.
  eggs: /\beggs?\b/i,
  shellfish: /shrimp|crab|lobster|prawn/i,
  fish: /fish|salmon|tuna|mackerel|cod|tilapia/i,
  "tree nuts": /almond|walnut|cashew|pecan|hazelnut|pistachio/i,
  peanuts: /peanut/i,
  soy: /\bsoy|tofu|edamame|miso/i,
};

function normalizeAllergen(word) {
  const lower = String(word || "").trim().toLowerCase();

  return (
    ALLERGEN_SYNONYMS[lower] ||
    ALLERGEN_SYNONYMS[lower.replace(/s$/, "")] ||
    lower
  );
}

// Return the reasons a food conflicts with a crew member's
// restrictions. An empty list means the food is safe.
//
// restrictions: [{ name, type, fromCondition? }]
function findConflicts(food = {}, restrictions = []) {
  const reasons = [];

  const allergens = (Array.isArray(food.allergens) ? food.allergens : [])
    .map((item) => String(item).toLowerCase());

  const foodName = String(food.name || "").toLowerCase();

  for (const restriction of restrictions) {
    const label = restriction.fromCondition
      ? `${restriction.name} (${restriction.fromCondition})`
      : restriction.name;

    // Sodium limit (hypertension): only when sodium is known.
    if (restriction.type === "Sodium limit") {
      const sodium = Number(food.sodium);

      if (food.sodium !== null && food.sodium !== undefined && sodium > restriction.limitMg) {
        reasons.push(`High sodium: ${Math.round(sodium)} mg (${restriction.fromCondition})`);
      }
      continue;
    }

    // Diet types: only flag when the food says it isn't suitable.
    if (restriction.type === "Vegan" && food.isVegan === false) {
      reasons.push("Not vegan");
      continue;
    }

    if (restriction.type === "Vegetarian" && food.isVegetarian === false) {
      reasons.push("Not vegetarian");
      continue;
    }

    const name = normalizeAllergen(restriction.name);
    if (!name || name === "vegan" || name === "vegetarian") continue;

    const inAllergenList = allergens.some(
      (allergen) => allergen.includes(name) || name.includes(allergen)
    );

    const inName =
      foodName.includes(name) ||
      (NAME_HINTS[name] ? NAME_HINTS[name].test(foodName) : false);

    if (inAllergenList || inName) {
      reasons.push(`Contains ${label}`);
    }
  }

  return [...new Set(reasons)];
}


// ===========================================================
// LOAD ONE CREW MEMBER'S HEALTH DATA
// ===========================================================

// Returns everything the app needs about one crew member:
// { profile, restrictions, effectiveRestrictions, targets, rules }
//
// effectiveRestrictions = saved allergies/preferences plus
// allergens implied by medical conditions.
async function getHealthContext(uid) {
  const userRef = db.collection("users").doc(uid);

  const [userDoc, restrictionSnapshot] = await Promise.all([
    userRef.get(),
    userRef.collection("dietaryRestrictions").get(),
  ]);

  const profile = (userDoc.exists && userDoc.data().healthProfile) || {};

  const restrictions = restrictionSnapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  }));

  const rules = getConditionRules(profile.medicalConditions);

  // Add condition-based allergens not already saved.
  const savedNames = restrictions.map((item) => normalizeAllergen(item.name));

  const derived = rules.applied
    .flatMap((rule) =>
      (rule.avoid || []).map((allergen) => ({
        name: allergen,
        type: "Medical Dietary Restriction",
        fromCondition: rule.condition,
      }))
    )
    .filter((item) => !savedNames.includes(normalizeAllergen(item.name)));

  // Hypertension adds a sodium check rather than an allergen.
  if (rules.sodiumLimit) {
    const rule = rules.applied.find((item) => item.sodiumLimit);

    derived.push({
      name: `Sodium over ${rules.sodiumLimit} mg per serving`,
      type: "Sodium limit",
      limitMg: rules.sodiumLimit,
      fromCondition: rule.condition,
    });
  }

  return {
    profile,
    restrictions,
    effectiveRestrictions: [...restrictions, ...derived],
    targets: calculateTargets(profile),
    rules,
  };
}

// Add healthConflicts (array of reasons) to each food item.
function withConflicts(foods, restrictions) {
  return foods.map((food) => ({
    ...food,
    healthConflicts: findConflicts(food, restrictions),
  }));
}


// ===========================================================
// 4. CREW TOTALS
// ===========================================================

// Add up every crew member's daily targets.
//
// Crew members with a complete profile use personal targets.
// Remaining seats (up to CREW_SIZE) use DEFAULT_TARGETS.
async function getCrewTargets() {
  const snapshot = await db.collection("users").get();

  const personal = snapshot.docs
    .map((doc) => calculateTargets(doc.data().healthProfile || {}))
    .filter((targets) => targets.personalized);

  const crewSize = Math.max(CREW_SIZE, personal.length);
  const defaultSeats = crewSize - personal.length;

  const sum = (key) =>
    personal.reduce((total, targets) => total + targets[key], 0) +
    DEFAULT_TARGETS[key] * defaultSeats;

  return {
    crewSize,
    profiledMembers: personal.length,
    defaultSeats,
    calories: sum("calories"),
    protein: sum("protein"),
    carbs: sum("carbs"),
    fat: sum("fat"),
    fiber: sum("fiber"),
  };
}


module.exports = {
  DEFAULT_TARGETS,
  CREW_SIZE,
  calculateTargets,
  getConditionRules,
  findConflicts,
  getHealthContext,
  withConflicts,
  getCrewTargets,
};
