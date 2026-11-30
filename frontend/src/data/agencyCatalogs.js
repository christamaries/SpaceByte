/*
===========================================================
 SPACEBYTE - PARTNER AGENCY FOOD CATALOGS
 File: frontend/src/data/agencyCatalogs.js

 PURPOSE:
 Food catalogs that partner space agencies make available
 for trade on a shared station. The Multi-Agency page lets
 crew browse them and add items to the SpaceByte inventory.

 IMPORTANT:
 NASA uses the real ISS Standard Menu (see below).
 ESA, JAXA, Roscosmos, and CSA are SAMPLE DATA written for
 the SpaceByte prototype.
 Item names, nutrition values, and shelf lives are
 approximations, not official agency menus. The data can
 later move into a Firestore "agencyCatalogs" collection
 without changing the page, as long as each item keeps
 the same fields.

 ITEM FIELDS (match POST /inventory):
 - name, type (one of ITEM_TYPES), weight
 - calories, protein, carbs, fat (per serving)
 - shelfLife (days)
 - allergens (array), isVegetarian, isVegan
===========================================================
*/

// Agencies that publish a catalog.
// color is used for the agency badge on each item.
// region is the country (or, for ESA, the continent).
// A logo image can be added in src/assets/agencies/ (see AgencyLogo.jsx).
export const AGENCIES = [
  {
    id: "NASA",
    fullName: "National Aeronautics and Space Administration",
    name: "NASA",
    region: "United States",
    color: "#83cfff",
    description: "US Operating Segment pantry.",
  },
  {
    id: "ESA",
    fullName: "European Space Agency",
    name: "ESA",
    region: "Europe",
    color: "#20d0a7",
    description: "European bonus-food program.",
  },
  {
    id: "JAXA",
    fullName: "Japan Aerospace Exploration Agency",
    name: "JAXA",
    region: "Japan",
    color: "#fa69aa",
    description: "Japanese space food selection.",
  },
  {
    id: "ROSCOSMOS",
    fullName: "State Space Corporation Roscosmos",
    name: "Roscosmos",
    region: "Russia",
    color: "#ffd166",
    description: "Russian Segment standard menu.",
  },
  {
    id: "CSA",
    fullName: "Canadian Space Agency",
    name: "CSA",
    region: "Canada",
    color: "#b7a0ff",
    description: "Canadian contributed foods.",
  },
];


// Catalog items, grouped by agency id.
export const CATALOG_ITEMS = [
  // NASA: not listed here. The NASA catalog is the real ISS
  // Standard Menu (backend/src/data/issStandardMenu.json),
  // loaded by MultiAgency.jsx from GET /food-lookup/iss-menu.

  // ---------------------------------------------------------
  // ESA
  // ---------------------------------------------------------
  { id: "esa-ratatouille", agency: "ESA", name: "Provençal Vegetable Stew", type: "Thermostabilized", weight: "200 g", calories: 160, protein: 4, carbs: 18, fat: 8, shelfLife: 730, allergens: [], isVegetarian: true, isVegan: true },
  { id: "esa-duck", agency: "ESA", name: "Duck Confit with Lentils", type: "Thermostabilized", weight: "200 g", calories: 410, protein: 28, carbs: 22, fat: 23, shelfLife: 730, allergens: [], isVegetarian: false, isVegan: false },
  { id: "esa-quinoa", agency: "ESA", name: "Quinoa and Chickpea Salad", type: "Thermostabilized", weight: "180 g", calories: 260, protein: 9, carbs: 38, fat: 8, shelfLife: 548, allergens: [], isVegetarian: true, isVegan: true },
  { id: "esa-risotto", agency: "ESA", name: "Mushroom Risotto", type: "Thermostabilized", weight: "200 g", calories: 310, protein: 8, carbs: 46, fat: 10, shelfLife: 548, allergens: ["Dairy"], isVegetarian: true, isVegan: false },
  { id: "esa-almond", agency: "ESA", name: "Almond Cake", type: "Intermediate Moisture", weight: "60 g", calories: 260, protein: 6, carbs: 28, fat: 14, shelfLife: 365, allergens: ["Tree nuts", "Eggs", "Gluten", "Dairy"], isVegetarian: true, isVegan: false },

  // ---------------------------------------------------------
  // JAXA
  // ---------------------------------------------------------
  { id: "jaxa-curry", agency: "JAXA", name: "Japanese Curry with Rice", type: "Thermostabilized", weight: "220 g", calories: 380, protein: 11, carbs: 62, fat: 9, shelfLife: 548, allergens: ["Gluten", "Soy"], isVegetarian: false, isVegan: false },
  { id: "jaxa-ramen", agency: "JAXA", name: "Soy Sauce Ramen", type: "Rehydratable", weight: "70 g", calories: 300, protein: 8, carbs: 45, fat: 10, shelfLife: 365, allergens: ["Gluten", "Soy"], isVegetarian: false, isVegan: false },
  { id: "jaxa-mackerel", agency: "JAXA", name: "Mackerel in Miso", type: "Thermostabilized", weight: "100 g", calories: 220, protein: 18, carbs: 8, fat: 13, shelfLife: 730, allergens: ["Fish", "Soy"], isVegetarian: false, isVegan: false },
  { id: "jaxa-greentea", agency: "JAXA", name: "Green Tea", type: "Beverage", weight: "5 g", calories: 0, protein: 0, carbs: 0, fat: 0, shelfLife: 1095, allergens: [], isVegetarian: true, isVegan: true },
  { id: "jaxa-yokan", agency: "JAXA", name: "Sweet Red Bean Jelly", type: "Intermediate Moisture", weight: "50 g", calories: 150, protein: 2, carbs: 36, fat: 0, shelfLife: 548, allergens: [], isVegetarian: true, isVegan: true },

  // ---------------------------------------------------------
  // ROSCOSMOS
  // ---------------------------------------------------------
  { id: "ros-borscht", agency: "ROSCOSMOS", name: "Beet and Cabbage Soup", type: "Rehydratable", weight: "35 g", calories: 140, protein: 5, carbs: 20, fat: 4, shelfLife: 730, allergens: [], isVegetarian: true, isVegan: true },
  { id: "ros-buckwheat", agency: "ROSCOSMOS", name: "Buckwheat with Beef", type: "Thermostabilized", weight: "250 g", calories: 420, protein: 24, carbs: 40, fat: 18, shelfLife: 1095, allergens: [], isVegetarian: false, isVegan: false },
  { id: "ros-cottage", agency: "ROSCOSMOS", name: "Cottage Cheese with Nuts", type: "Rehydratable", weight: "60 g", calories: 280, protein: 18, carbs: 14, fat: 17, shelfLife: 548, allergens: ["Dairy", "Tree nuts"], isVegetarian: true, isVegan: false },
  { id: "ros-currant", agency: "ROSCOSMOS", name: "Black Currant Juice", type: "Beverage", weight: "30 g", calories: 110, protein: 0, carbs: 27, fat: 0, shelfLife: 730, allergens: [], isVegetarian: true, isVegan: true },
  { id: "ros-rye", agency: "ROSCOSMOS", name: "Rye Bread Bites", type: "Natural Form", weight: "30 g", calories: 80, protein: 3, carbs: 15, fat: 1, shelfLife: 365, allergens: ["Gluten"], isVegetarian: true, isVegan: true },

  // ---------------------------------------------------------
  // CSA
  // ---------------------------------------------------------
  { id: "csa-salmon", agency: "CSA", name: "Maple Smoked Salmon", type: "Intermediate Moisture", weight: "50 g", calories: 150, protein: 17, carbs: 7, fat: 6, shelfLife: 548, allergens: ["Fish"], isVegetarian: false, isVegan: false },
  { id: "csa-cookies", agency: "CSA", name: "Maple Cookies", type: "Natural Form", weight: "40 g", calories: 190, protein: 2, carbs: 28, fat: 8, shelfLife: 365, allergens: ["Gluten", "Dairy", "Eggs"], isVegetarian: true, isVegan: false },
  { id: "csa-blueberry", agency: "CSA", name: "Wild Blueberry Bar", type: "Intermediate Moisture", weight: "45 g", calories: 170, protein: 4, carbs: 26, fat: 6, shelfLife: 365, allergens: ["Tree nuts"], isVegetarian: true, isVegan: true },
  { id: "csa-chickpea", agency: "CSA", name: "Chickpea and Spinach Curry", type: "Thermostabilized", weight: "200 g", calories: 290, protein: 11, carbs: 36, fat: 11, shelfLife: 730, allergens: [], isVegetarian: true, isVegan: true },
];
