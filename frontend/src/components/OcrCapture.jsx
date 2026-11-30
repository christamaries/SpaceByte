
/*
===========================================================
 SPACEBYTE - OCR FOOD CAPTURE
 File: frontend/src/components/OcrCapture.jsx

 PURPOSE:
 1. Upload or take a food photograph.
 2. Read nutrition-label text using Tesseract.js.
 3. Identify possible foods using CLIP.
 4. Use OCR text to improve packaged-food identification.
 5. Search the SpaceByte nutrition lookup service.
 6. Retrieve nutrition matches from USDA and FatSecret.
 7. Display up to three nutrition matches.
 8. Let the astronaut select and edit the correct match.
 9. Support nutrition per 100 g and per serving.
10. Save selected foods to the existing inventory.

 IMPORTANT:
 - No paid OCR API or API token is used.
 - Tesseract.js reads label text.
 - CLIP identifies possible foods from photographs.
 - OCR can identify product names and brand clues.
 - USDA and FatSecret searches run through the backend.
 - Food identification can make mistakes.
 - Nutrition matches must be reviewed.
 - Nutrition values must retain their measurement basis.
===========================================================
*/

// =========================================================
//                         IMPORTS
// =========================================================

import { useEffect, useRef, useState } from "react";

import { createWorker } from "tesseract.js";

import { pipeline } from "@huggingface/transformers";

import {
  AlertTriangle,
  Camera,
  ClipboardCheck,
  ImagePlus,
  Info,
  Loader2,
  PackagePlus,
  ScanText,
  Trash2,
} from "lucide-react";

// Existing SpaceByte API helper.
import { apiRequest } from "../api";

// Shared inventory categories, so OCR saves the same
// types as the Inventory page.
import { ITEM_TYPES } from "../spacebyteConfig";

// SpaceByte nutrition lookup helper.
import { lookupFood } from "../services/foodLookup";

// Shows whether USDA nutrition lookups are working.
import UsdaStatus from "./UsdaStatus";

// Shared SpaceByte styles.
import "../spacebyte-ui.css";

// =========================================================
//                    FOOD CATEGORIES
// =========================================================

// CLIP compares the uploaded photograph against these
// possible food descriptions.

const FOOD_CATEGORIES = [
  // Fruits
  "avocado",
  "apple",
  "banana",
  "orange",
  "lemon",
  "lime",
  "grapes",
  "strawberry",
  "cranberry",
  "blueberry",
  "raspberry",
  "blackberry",
  "watermelon",
  "cantaloupe",
  "honeydew",
  "pineapple",
  "mango",
  "papaya",
  "peach",
  "pear",
  "plum",
  "kiwi",
  "cherries",
  "coconut",
  "pomegranate",

  // Vegetables
  "broccoli",
  "cauliflower",
  "lettuce",
  "spinach",
  "kale",
  "cabbage",
  "green beans",
  "peas",
  "asparagus",
  "celery",
  "cucumber",
  "zucchini",
  "eggplant",
  "bell pepper",
  "jalapeno pepper",
  "tomato",
  "carrot",
  "potato",
  "sweet potato",
  "onion",
  "garlic",
  "mushroom",
  "corn",
  "beet",
  "radish",
  "pumpkin",
  "butternut squash",
  "brussels sprouts",

  // Beans and legumes
  "black beans",
  "kidney beans",
  "pinto beans",
  "chickpeas",
  "lentils",
  "edamame",
  "soybeans",

  // Grains and carbohydrates
  "white rice",
  "brown rice",
  "quinoa",
  "oatmeal",
  "pasta",
  "spaghetti",
  "macaroni",
  "bread",
  "bagel",
  "tortilla",
  "cereal",
  "crackers",

  // Meat and poultry
  "chicken breast",
  "grilled chicken",
  "chicken thighs",
  "chicken wings",
  "fried chicken",
  "turkey",
  "ground beef",
  "steak",
  "pork chop",
  "bacon",
  "ham",
  "sausage",

  // Seafood
  "salmon",
  "tuna",
  "shrimp",
  "crab",
  "lobster",
  "tilapia",
  "cod",
  "fish fillet",

  // Dairy and eggs
  "whole eggs",
  "boiled eggs",
  "egg whites",
  "cheese",
  "heavy cream",
  "creamer",
  "milk",
  "yogurt",
  "butter",
  "cottage cheese",

  // Drinks
  "apple juice",
  "orange juice",
  "cranberry juice",
  "cranberry juice cocktail",
  "cranberry juice drink",
  "grape juice",
  "pineapple juice",
  "mango juice",
  "fruit punch",
  "orange juice with pulp",
  "orange juice without pulp",
  "lemonade",
  "pink lemonade",
  "grapefruit juice",
  "tomato juice",
  "vegetable juice",
  "pomegranate juice",
  "watermelon juice",
  "coke",
  "diet coke",
  "coca cola",
  "sprite",
  "sprite zero",
  "root beer",
  "diet root beer",
  "dr pepper",
  "diet dr pepper",
  "pepsi",
  "diet pepsi",
  "mountain dew",
  "ginger ale",
  "cream soda",
  "lemon-lime soda",
  "iced tea",
  "sweet tea",
  "unsweetened tea",
  "lemon water",
  "sports drink",
  "energy drink",
  "sparkling water",
  "bottled water",

  // Prepared foods
  "pizza",
  "hamburger",
  "sandwich",
  "salad",
  "soup",
  "french fries",
  "mashed potatoes",
  "rice and beans",

  // Nuts and seeds
  "almonds",
  "peanuts",
  "walnuts",
  "cashews",
  "chia seeds",
  "sunflower seeds",

  // Other foods and beverages
  "food in a can",
  "frozen food",
  "food package",
  "bottle of water",
  "juice",
  "unknown or unidentifiable object",
];

// =========================================================
//                    PAGE OPTIONS
// =========================================================

// The two scanning methods shown as selectable cards.
const SCAN_MODES = [
  {
    key: "label",
    title: "Scan Nutrition Label",
    description: "Read the nutrition facts panel on packaged food.",
    Icon: ScanText,
  },
  {
    key: "photo",
    title: "Identify Food Photo",
    description: "Recognize fresh or prepared food from a picture.",
    Icon: Camera,
  },
];

// Editable nutrition inputs in the review step.
const NUTRITION_FIELDS = [
  ["calories", "Calories (kcal)"],
  ["protein", "Protein (g)"],
  ["carbs", "Carbohydrates (g)"],
  ["fat", "Fat (g)"],
];


// =========================================================
//                    HELPER FUNCTIONS
// =========================================================

// Convert a value into a safe nonnegative number.

function safeNumber(value) {
  const number = Number(value);

  if (!Number.isFinite(number) || number < 0) {
    return 0;
  }

  return number;
}

// Check whether a nutrition object contains usable values.

function hasNutritionValues(nutrition) {
  if (!nutrition) {
    return false;
  }

  return [
    nutrition.calories,
    nutrition.protein,
    nutrition.carbs,
    nutrition.fat,
  ].some((value) => {
    return (
      value !== null &&
      value !== undefined &&
      value !== "" &&
      Number.isFinite(Number(value))
    );
  });
}

// Determine which nutrition values should be used.
//
// Prefer per-100g nutrition when available.
// Otherwise, use the product's per-serving nutrition.
//
// Never convert milliliters into grams automatically.

function getNutritionForMatch(match) {
  const per100g = match?.per100g || {};

  const servingNutrition =
    match?.servingNutrition || {};

  if (hasNutritionValues(per100g)) {
    return {
      values: per100g,
      basis: "Per 100 g",
    };
  }

  if (hasNutritionValues(servingNutrition)) {
    const servingDescription =
      match?.serving?.description ||
      (
        match?.serving?.size
          ? `${match.serving.size} ${match.serving.unit || ""}`
          : "one serving"
      );

    return {
      values: servingNutrition,
      basis: `Per serving (${servingDescription})`,
    };
  }

  return {
    values: {},
    basis: "Nutrition unavailable",
  };
}

// =========================================================
//          NEW: IDENTIFY DRINKS USING OCR TEXT
// =========================================================

// This helper looks for product names and drink clues
// printed on bottles, cartons, and product packaging.
//
// It helps prevent CLIP from confusing similar-looking
// drinks, such as cranberry juice and pomegranate juice.
//
// Example:
// OCR reads "Ocean Spray Cranberry".
//
// The helper returns "Ocean Spray cranberry juice"
// instead of relying only on the visual prediction.
//
// IMPORTANT:
// OCR must actually read the product words correctly.
// If the photograph is blurry or the label is hidden,
// the function returns an empty string and CLIP is used.

function findDrinkFromLabelText(text) {
  const normalizedText = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalizedText) {
    return "";
  }

  // Brand-specific product clues.
  if (
    normalizedText.includes("ocean spray") &&
    (
      normalizedText.includes("cranberry") ||
      normalizedText.includes("cran")
    )
  ) {
    return "Ocean Spray cranberry juice";
  }

  // Cranberry juice and cranberry juice cocktail.
  if (
    normalizedText.includes("cranberry") ||
    normalizedText.includes("cran berry")
  ) {
    if (normalizedText.includes("cocktail")) {
      return "cranberry juice cocktail";
    }

    return "cranberry juice";
  }

  // Pomegranate juice.
  if (normalizedText.includes("pomegranate")) {
    return "pomegranate juice";
  }

  // Other common juice labels.
  if (normalizedText.includes("apple juice")) {
    return "apple juice";
  }

  if (normalizedText.includes("orange juice")) {
    return "orange juice";
  }

  if (normalizedText.includes("grape juice")) {
    return "grape juice";
  }

  if (normalizedText.includes("pineapple juice")) {
    return "pineapple juice";
  }

  if (normalizedText.includes("mango juice")) {
    return "mango juice";
  }

  if (normalizedText.includes("fruit punch")) {
    return "fruit punch";
  }

  if (normalizedText.includes("grapefruit juice")) {
    return "grapefruit juice";
  }

  if (normalizedText.includes("tomato juice")) {
    return "tomato juice";
  }

  if (normalizedText.includes("lemonade")) {
    return "lemonade";
  }

  // No specific drink was recognized.
  return "";
}

// Create an item in the format expected by SpaceByte.

function createFoodResult(name, values = {}) {
  return {
    name: name || "Unknown food",

    quantity: "1",

    weight: values.weight ?? "",

    shelfLife: "",

    // Filled from the label when an expiry date is printed.
    expirationDate: values.expirationDate ?? "",

    type: values.type || "Other",

    // How this result was captured: "label" or "photo".
    captureMethod: values.captureMethod ?? "",

    barcode: values.barcode ?? "",

    // Nutrition information.
    calories: values.calories ?? "",
    protein: values.protein ?? "",
    carbs: values.carbs ?? "",
    fat: values.fat ?? "",

    // Identify the basis of the nutrition values.
    nutritionBasis:
      values.nutritionBasis || "Not specified",

    // Database product information.
    provider: values.provider || "",
    brand: values.brand || "",
    serving: values.serving || null,

    // Select the item by default.
    checked: true,

    // CLIP confidence score.
    confidence: values.confidence ?? null,

    // Nutrition database alternatives.
    nutritionMatches: values.nutritionMatches ?? [],

    // -1 means no database match has been selected.
    selectedNutritionIndex: -1,

    // Foods with database matches require confirmation.
    requiresNutritionConfirmation:
      values.requiresNutritionConfirmation ?? false,
  };
}

// =========================================================
//              PARSE NUTRITION LABEL TEXT
// =========================================================

// Extract common nutrition values from OCR text.
//
// These values come from the photographed label.
// They are suggestions and should be reviewed.
//
// Nutrition facts on a package are generally listed
// per serving, not automatically per 100 grams.

// OCR often reads 1 as "i", "l" or "|" and 0 as "O"
// before a unit, e.g. "Total Fat ig" for "Total Fat 1g".
const AMOUNT = "([0-9OoIil|]+(?:\\.[0-9Oo]+)?)(?![a-fh-jln-z])";

function toAmount(match) {
  if (!match) return "";

  const value = match[1].replace(/[Oo]/g, "0").replace(/[Iil|]/g, "1");

  return /^\d+(\.\d+)?$/.test(value) ? value : "";
}

function parseNutritionText(text) {
  const normalizedText = String(text || "")
    .replace(/,/g, "")
    .replace(/\r/g, "\n");

  const find = (label) =>
    toAmount(normalizedText.match(new RegExp(`${label}\\s*[:\\-]?\\s*${AMOUNT}`, "i")));

  // Skip "Calories from Fat", "Saturated Fat", and "Trans Fat".
  const otherFat = "(?<!(?:from|saturated|trans|unsaturated)\\s*)";

  return {
    calories: find("calories(?!\\s*from)"),
    protein: find("protein"),
    carbs: find("(?:total\\s+)?carbohydrates?"),
    fat: find("total\\s+fat") || find(`${otherFat}\\bfat`),
  };
}

// =========================================================
//                 FIND FOOD NAME FROM LABEL
// =========================================================

// ocrLines: Tesseract lines with confidence scores. Logos
// and stylized text are often read as junk with low
// confidence, so only confident lines are used.
function findPossibleFoodName(text, ocrLines = []) {
  let lines = ocrLines.length
    ? ocrLines
        .filter((line) => line.confidence >= 70)
        .map((line) => line.text.trim())
    : String(text || "").split("\n").map((line) => line.trim());

  lines = lines.filter(Boolean);

  // The product name is printed above the nutrition panel.
  const panelStart = lines.findIndex((line) => /nutrition\s*facts/i.test(line));
  if (panelStart >= 0) lines = lines.slice(0, panelStart);

  const ignoredWords =
    /nutrition facts|serving size|servings per|calories|protein|total fat|total carbohydrate|ingredients|amount per serving|% daily value/i;

  const possibleName = lines.find((line) => {
    const letters = (line.match(/[a-z]/gi) || []).length;

    return (
      line.length >= 3 &&
      line.length <= 65 &&
      letters >= 3 &&
      letters / line.replace(/\s/g, "").length >= 0.7 &&
      !ignoredWords.test(line) &&
      !/^\d+([.,]\d+)?\s*(g|mg|kg|oz|calories)?$/i.test(line)
    );
  });

  return possibleName || "Scanned food item";
}

// =========================================================
//          AUTOMATED ENTRY: LABEL DETAILS
// =========================================================

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

// Build YYYY-MM-DD, or "" when the date is impossible.
function toIsoDate(year, month, day) {
  let y = Number(year);
  const m = Number(month);
  const d = Number(day);

  // Two-digit years such as "27" mean 2027.
  if (y < 100) y += 2000;

  const date = new Date(y, m - 1, d);

  if (
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d
  ) {
    return "";
  }

  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// Find an expiration date printed near words such as
// EXP, BEST BY, USE BY, or BB.
//
// Supported formats:
//   2027-03-14   03/14/2027   03-14-27
//   14 MAR 2027  MAR 14 2027  MAR 2027 (first of the month)
//
// Returns YYYY-MM-DD, or "" when none is found.
function parseExpirationDate(text) {
  const source = String(text || "").toUpperCase();

  const keyword =
    /(?:EXP(?:IRY|IRES|IRATION)?(?:\s*DATE)?|BEST\s*(?:BEFORE|BY|IF\s*USED\s*BY)|USE\s*BY|BB)\s*[:.-]?\s*/;

  const match = source.match(
    new RegExp(keyword.source + "([0-9A-Z ,./-]{5,20})")
  );

  if (!match) return "";

  const value = match[1].trim();
  let parts;

  // 2027-03-14
  if ((parts = value.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/))) {
    return toIsoDate(parts[1], parts[2], parts[3]);
  }

  // 03/14/2027 or 03-14-27 (US month-first order)
  if ((parts = value.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/))) {
    return toIsoDate(parts[3], parts[1], parts[2]);
  }

  // 14 MAR 2027
  if ((parts = value.match(/^(\d{1,2})\s*([A-Z]{3})[A-Z]*\s*(\d{2,4})/))) {
    const month = MONTHS[parts[2].toLowerCase()];
    return month ? toIsoDate(parts[3], month, parts[1]) : "";
  }

  // MAR 14 2027
  if ((parts = value.match(/^([A-Z]{3})[A-Z]*\s*(\d{1,2})[\s,]+(\d{4})/))) {
    const month = MONTHS[parts[1].toLowerCase()];
    return month ? toIsoDate(parts[3], month, parts[2]) : "";
  }

  // MAR 2027
  if ((parts = value.match(/^([A-Z]{3})[A-Z]*\s*(\d{4})/))) {
    const month = MONTHS[parts[1].toLowerCase()];
    return month ? toIsoDate(parts[2], month, 1) : "";
  }

  return "";
}

// Read the serving weight, e.g. "Serving size 1 cup (240g)".
// Returns text such as "240 g", or "".
function parseServingWeight(text) {
  const source = String(text || "");

  // The amount may be on the next line in two-column labels.
  const match = source.match(
    /serving\s*size[\s\S]{0,40}?(\d+(?:\.\d+)?)\s*(g|mg|ml|oz)\b/i
  );

  if (match) return `${match[1]} ${match[2].toLowerCase()}`;

  // OCR often reads "(29g)" as "(299)".
  const misread = source.match(/serving\s*size[^\n]*\((\d+)9\)/i);

  return misread ? `${misread[1]} g` : "";
}

// =========================================================
//          AUTOMATED ENTRY: BARCODE HELPERS
// =========================================================

// USDA product names are often all capitals.
function toTitleCase(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
}

// Today + days as YYYY-MM-DD (matches the backend's
// automatic expiration date).
function dateAfterDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + Math.round(Number(days)));

  return toIsoDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

// =========================================================
//                   MAIN COMPONENT
// =========================================================

export default function OcrCapture({ user }) {

  // =======================================================
  //                         STATE
  // =======================================================

  // Uploaded photograph.
  const [selectedFile, setSelectedFile] = useState(null);

  // Temporary photograph preview URL.
  const [photoUrl, setPhotoUrl] = useState("");

  // Scanning mode: label or photo.
  const [mode, setMode] = useState("label");

  // Detected food results.
  const [results, setResults] = useState([]);

  // Text extracted from nutrition labels.
  const [rawText, setRawText] = useState("");

  // Loading and saving states.
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  // Progress and messages.
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  // =======================================================
  //                          REFS
  // =======================================================

  // Reuse the OCR worker between scans.
  const workerRef = useRef(null);

  // Reuse the CLIP model between scans.
  const detectorRef = useRef(null);

  // =======================================================
  //                   CLEAN UP IMAGE URL
  // =======================================================

  useEffect(() => {
    return () => {
      if (photoUrl) {
        URL.revokeObjectURL(photoUrl);
      }
    };
  }, [photoUrl]);

  // =======================================================
  //                  CLEAN UP OCR WORKER
  // =======================================================

  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  // =======================================================
  //                     SELECT IMAGE
  // =======================================================

  function handlePhoto(event) {
    const file = event.target.files?.[0];

    if (!file) return;

    // Verify that the selected file is an image.
    if (!file.type.startsWith("image/")) {
      setError("Please select a valid image file.");
      event.target.value = "";
      return;
    }

    // Create a temporary preview URL.
    const newPhotoUrl = URL.createObjectURL(file);

    setSelectedFile(file);
    setPhotoUrl(newPhotoUrl);

    // Clear previous messages. Detected foods are kept so
    // several photos can be scanned and saved together.
    setRawText("");
    setError("");
    setStatus("");
    setProgress("");

    // Allow the same photograph to be selected again.
    event.target.value = "";
  }

  // =======================================================
  //                  UPDATE DETECTED FOOD
  // =======================================================

  // Update one food result without replacing other results.

  function updateResult(index, changes) {
    setResults((currentResults) =>
      currentResults.map((item, currentIndex) =>
        currentIndex === index
          ? { ...item, ...changes }
          : item
      )
    );
  }

  // =======================================================
  //              SELECT NUTRITION DATABASE MATCH
  // =======================================================

  // Select the correct USDA or FatSecret product.
  //
  // Use per-100g nutrition when available.
  // Otherwise, use per-serving nutrition.
  //
  // The values are never silently converted between
  // grams and milliliters.

  function selectNutritionMatch(index, matchIndex) {
    const item = results[index];

    const match = item?.nutritionMatches?.[matchIndex];

    if (!match) {
      return;
    }

    const selectedNutrition = getNutritionForMatch(match);

    const nutrition = selectedNutrition.values;

    // Preserve the product serving information.
    const serving = match.serving || null;

    // Keep the serving measurement visible in the
    // inventory weight field, as in the original code.
    const servingWeight =
      serving?.size && serving?.unit
        ? `${serving.size} ${serving.unit}`
        : item.weight;

    // Fill the editable nutrition fields.
    updateResult(index, {
      name: match.name || item.name,

      provider: match.provider || "Unknown",

      brand: match.brand || "",

      serving,

      weight: servingWeight,

      calories: nutrition.calories ?? "",

      protein: nutrition.protein ?? "",

      carbs: nutrition.carbs ?? "",

      fat: nutrition.fat ?? "",

      nutritionBasis: selectedNutrition.basis,

      selectedNutritionIndex: matchIndex,
    });
  }

  // =======================================================
  //                    GET OCR WORKER
  // =======================================================

  async function getOcrWorker() {
    if (workerRef.current) {
      return workerRef.current;
    }

    setProgress("Loading the OCR text-recognition engine...");

    const worker = await createWorker("eng", 1, {
      logger: (message) => {
        if (message.status === "recognizing text") {
          const percent = Math.round(
            (message.progress || 0) * 100
          );

          setProgress(`Reading label: ${percent}%`);
        }
      },
    });

    workerRef.current = worker;

    return worker;
  }

  // =======================================================
  //                SCAN NUTRITION LABEL
  // =======================================================

  async function scanNutritionLabel() {
    setError("");
    setStatus("");
    setRawText("");

    if (!selectedFile) {
      setError(
        "Please upload a food-label photograph first."
      );
      return;
    }

    setBusy(true);

    try {
      // Load or reuse Tesseract.
      const worker = await getOcrWorker();

      setProgress("Reading the nutrition label...");

      // Recognize the text in the photograph.
      const recognition = await worker.recognize(selectedFile, {}, { blocks: true });

      const extractedText = recognition.data.text || "";

      const ocrLines = (recognition.data.blocks || []).flatMap((block) =>
        block.paragraphs.flatMap((paragraph) => paragraph.lines)
      );

      setRawText(extractedText);

      // Extract nutrition values from the label.
      const nutrition = parseNutritionText(extractedText);

      // Suggest a food name from the label.
      const foodName = findPossibleFoodName(extractedText, ocrLines);

      // AUTOMATED: also read the expiration date and
      // serving weight printed on the label.
      const expirationDate = parseExpirationDate(extractedText);
      const weight = parseServingWeight(extractedText);

      // ---------------------------------------------------
      //             LOOK UP NUTRITION MATCHES
      // ---------------------------------------------------

      let nutritionMatches = [];

      // Do not search for the generic fallback name.
      if (
        foodName &&
        foodName !== "Scanned food item"
      ) {
        try {
          setProgress(
            `Searching USDA and FatSecret for ${foodName}...`
          );

          // Request the top three nutrition matches.
          nutritionMatches = await lookupFood(
            foodName,
            3
          );

        } catch (lookupError) {
          console.warn(
            "Nutrition label lookup failed:",
            lookupError
          );

          setError(
            "The label was read, but the nutrition databases could not be reached. You can review and enter the scanned values manually."
          );
        }
      }

      // ---------------------------------------------------
      //              CREATE FOOD RESULT
      // ---------------------------------------------------

      // If matches are found, require the astronaut
      // to select the correct database product.
      //
      // Otherwise, retain the OCR nutrition values
      // for manual review.

      const foodItem = createFoodResult(
        foodName,
        {
          calories: nutrition.calories,
          protein: nutrition.protein,
          carbs: nutrition.carbs,
          fat: nutrition.fat,

          nutritionBasis: "Per serving (scanned label)",

          expirationDate,
          weight,
          captureMethod: "label",

          nutritionMatches,

          requiresNutritionConfirmation:
            nutritionMatches.length > 0,
        }
      );

      // Add to the review queue.
      setResults((current) => [...current, foodItem]);

      if (nutritionMatches.length > 0) {
        setStatus(
          `Label scanned. SpaceByte found ${nutritionMatches.length} nutrition match(es). Select the correct product before saving.`
        );
      } else {
        setStatus(
          "Label scanned. No database matches were found. Review the extracted name and nutrition values or enter them manually."
        );
      }

    } catch (err) {
      console.error("OCR scanning error:", err);

      setError(
        err.message ||
        "Unable to read this label. Try a clearer photograph."
      );

    } finally {
      setProgress("");
      setBusy(false);
    }
  }

  // =========================================================
  //                 LOAD FOOD PHOTO MODEL
  // =========================================================

  // CLIP performs zero-shot image classification.
  // It compares the photograph with FOOD_CATEGORIES.

  async function getFoodDetector() {
    if (detectorRef.current) {
      return detectorRef.current;
    }

    setProgress("Loading food recognition model...");

    const classifier = await pipeline(
      "zero-shot-image-classification",
      "Xenova/clip-vit-base-patch32"
    );

    detectorRef.current = classifier;

    return classifier;
  }

  // =========================================================
  //              IDENTIFY FOOD IN PHOTO
  // =========================================================

  async function identifyFoods() {
    setError("");
    setStatus("");
    setRawText("");

    if (!selectedFile || !photoUrl) {
      setError(
        "Please upload a food photograph first."
      );
      return;
    }

    setBusy(true);

    try {

      // ---------------------------------------------------
      //       NEW: READ THE PRODUCT LABEL USING OCR
      // ---------------------------------------------------

      // Before relying on CLIP, try to read words printed
      // on the bottle, carton, or food packaging.
      //
      // This is especially useful for packaged drinks.
      //
      // For example, OCR may read:
      // "Ocean Spray Cranberry".
      //
      // SpaceByte can then prioritize cranberry juice
      // instead of relying only on the red liquid's
      // appearance.

      let extractedText = "";

      let ocrDrinkName = "";

      try {
        setProgress(
          "Reading words on the food or drink packaging..."
        );

        // Load or reuse the Tesseract OCR worker.
        const worker = await getOcrWorker();

        // Read visible text from the uploaded photograph.
        const recognition = await worker.recognize(
          selectedFile
        );

        extractedText = recognition.data.text || "";

        // Display the text so the user can review it.
        setRawText(extractedText);

        // Look for a recognizable drink name or brand.
        ocrDrinkName = findDrinkFromLabelText(
          extractedText
        );

        if (ocrDrinkName) {
          console.log(
            "OCR identified a possible drink:",
            ocrDrinkName
          );
        }

      } catch (ocrError) {
        // OCR failure should not stop photo recognition.
        console.warn(
          "OCR could not read the photograph:",
          ocrError
        );
      }

      // ---------------------------------------------------
      //             RUN CLIP FOOD RECOGNITION
      // ---------------------------------------------------

      // CLIP remains available as the visual recognition
      // system and fallback when OCR cannot identify
      // the product name.

      const classifier = await getFoodDetector();

      setProgress("Analyzing your food photograph...");

      // Compare the photograph against the food categories.
      const predictions = await classifier(
        photoUrl,
        FOOD_CATEGORIES
      );

      if (!predictions || predictions.length === 0) {
        setStatus(
          "Unable to identify this food. Try another photograph."
        );
        return;
      }

      // Sort predictions from highest to lowest score.
      const rankedPredictions = [...predictions].sort(
        (a, b) => b.score - a.score
      );

      // Select the strongest visual prediction.
      const bestPrediction = rankedPredictions[0];

      const bestLabel = String(
        bestPrediction.label || ""
      ).toLowerCase();

      // Reject unknown and low-confidence predictions.
      if (
        !ocrDrinkName &&
        (
          bestLabel.includes("unknown") ||
          bestLabel.includes("unidentifiable") ||
          bestPrediction.score < 0.10
        )
      ) {
        setStatus(
          "SpaceByte could not confidently identify this food. Please try a clearer photograph."
        );
        return;
      }

      // ---------------------------------------------------
      //       NEW: PRIORITIZE OCR PRODUCT IDENTIFICATION
      // ---------------------------------------------------

      // If OCR recognizes a drink name, use that name
      // instead of CLIP's visual prediction.
      //
      // If OCR cannot identify the product, use CLIP.
      //
      // This helps prevent a cranberry drink from being
      // identified as pomegranate juice just because
      // both drinks have a similar red appearance.

      const identifiedFood = ocrDrinkName || bestLabel;

      const identificationSource = ocrDrinkName
        ? "product label OCR"
        : "CLIP photo recognition";

      console.log(
        "SpaceByte food identification:",
        identifiedFood,
        "Source:",
        identificationSource
      );

      // ---------------------------------------------------
      //             LOOK UP NUTRITION MATCHES
      // ---------------------------------------------------

      setProgress(
        `Finding nutrition information for ${identifiedFood}...`
      );

      let nutritionMatches = [];

      try {
        // Request the top three nutrition matches.
        nutritionMatches = await lookupFood(
          identifiedFood,
          3
        );

      } catch (lookupError) {
        console.warn(
          "Nutrition lookup failed:",
          lookupError
        );

        setError(
          "The food was identified, but nutrition information could not be retrieved. You can enter nutrition manually."
        );
      }

      // ---------------------------------------------------
      //              CREATE FOOD RESULT
      // ---------------------------------------------------

      // Do not automatically select a nutrition match.
      // The astronaut must confirm the correct product.

      const foodItem = createFoodResult(
        identifiedFood,
        {
          confidence: ocrDrinkName
            ? null
            : bestPrediction.score,

          nutritionMatches,

          requiresNutritionConfirmation:
            nutritionMatches.length > 0,

          captureMethod: "photo",
        }
      );

      // Add to the review queue.
      setResults((current) => [...current, foodItem]);

      if (nutritionMatches.length > 0) {
        setStatus(
          `SpaceByte identified ${identifiedFood} using ${identificationSource}. Review the nutrition matches and select the correct product.`
        );
      } else {
        setStatus(
          `SpaceByte identified ${identifiedFood}, but no nutrition matches were found. You can enter nutrition manually.`
        );
      }

    } catch (err) {
      console.error(
        "Food recognition error:",
        err
      );

      setError(
        err.message ||
        "Unable to analyze this photograph."
      );

    } finally {
      setProgress("");
      setBusy(false);
    }
  }

  // =======================================================
  //              SAVE SELECTED INVENTORY ITEMS
  // =======================================================

  async function addSelectedToInventory() {
    setError("");
    setStatus("");

    // Require a signed-in Firebase user.
    if (!user) {
      setError(
        "Please sign in before adding inventory."
      );
      return;
    }

    // Verify that selected items have names.
    const hasInvalidName = results.some(
      (item) =>
        item.checked &&
        (!item.name || !item.name.trim())
    );

    if (hasInvalidName) {
      setError(
        "Every selected food must have a name."
      );
      return;
    }

    // Only save checked items.
    const selectedItems = results.filter(
      (item) => item.checked
    );

    if (selectedItems.length === 0) {
      setError(
        "Please select at least one food item."
      );
      return;
    }

    // -----------------------------------------------------
    //           REQUIRE NUTRITION CONFIRMATION
    // -----------------------------------------------------

    // If nutrition matches exist, the astronaut must
    // select one before the food can be saved.

    const unconfirmedFood = selectedItems.find(
      (item) =>
        item.requiresNutritionConfirmation &&
        item.nutritionMatches?.length > 0 &&
        item.selectedNutritionIndex === -1
    );

    if (unconfirmedFood) {
      setError(
        `Please select a nutrition match for ${unconfirmedFood.name} before saving.`
      );
      return;
    }

    // If no database matches exist, manual entry is allowed.
    setSaving(true);

    let savedCount = 0;
    let mergedCount = 0;

    // Results confirmed by the server, removed from the queue afterwards.
    const savedItems = new Set();

    try {
      // Retrieve the authenticated Firebase ID token.
      const token = await user.getIdToken();

      // Save each selected item.
      for (const item of selectedItems) {

        // Create the payload expected by POST /inventory.
        const payload = {
          name: item.name.trim(),

          quantity: safeNumber(item.quantity) || 1,

          weight: item.weight || "",

          shelfLife:
            item.shelfLife === "" ||
            item.shelfLife === null
              ? null
              : safeNumber(item.shelfLife),

          expirationDate: item.expirationDate || null,

          type: ITEM_TYPES.includes(item.type)
            ? item.type
            : "Other",

          // Send nutrition values as numbers.
          calories: safeNumber(item.calories),
          protein: safeNumber(item.protein),
          carbs: safeNumber(item.carbs),
          fat: safeNumber(item.fat),

          lowStockThreshold: 10,

          // Record how the item entered inventory.
          source:
            item.captureMethod === "photo"
              ? "Photo identification"
              : "OCR label scan",
        };

        // Send the authenticated inventory request.
        const response = await apiRequest(
          "/inventory",
          token,
          {
            method: "POST",
            body: JSON.stringify(payload),
          }
        );

        // Verify that the backend confirmed the save.
        if (!response || !response.item) {
          throw new Error(
            `The server did not confirm saving ${item.name}.`
          );
        }

        savedCount += 1;
        savedItems.add(item);

        // The backend adds to an existing item when the same
        // food with the same expiration date is in stock.
        if (response.merged) mergedCount += 1;
      }

      // Report successful saves.
      setStatus(
        `${savedCount} food item(s) saved to your inventory` +
          (mergedCount > 0
            ? ` (${mergedCount} added to matching items already in stock).`
            : ".")
      );

    } catch (err) {
      console.error(
        "OCR inventory save error:",
        err
      );

      setError(
        err.message ||
        "Unable to save the selected foods."
      );

      if (savedCount > 0) {
        setStatus(
          `${savedCount} item(s) were saved before the error occurred.`
        );
      }

    } finally {
      // Remove only the results that were actually saved, so
      // retrying after an error cannot save an item twice.
      setResults((currentResults) =>
        currentResults.filter((item) => !savedItems.has(item))
      );

      setSaving(false);
    }
  }

  // =======================================================
  //                    CLEAR THE IMAGE
  // =======================================================

  // Remove the photo but keep the review queue, so another
  // item can be scanned before saving.
  function clearImage() {
    setSelectedFile(null);
    setPhotoUrl("");
    setRawText("");

    setError("");
    setProgress("");
  }

  // Empty the review queue.
  function clearQueue() {
    setResults([]);
    setStatus("");
  }

  // =======================================================
  //                         PAGE UI
  // =======================================================

  // Switch scanning modes. The review queue is kept, so a
  // label scan and a photo scan can be saved together.
  function chooseMode(nextMode) {
    setMode(nextMode);
    setRawText("");
    setError("");
    setStatus("");
  }

  const selectedCount = results.filter((item) => item.checked).length;

  // What the main button does in each mode.
  const runScan = mode === "label" ? scanNutritionLabel : identifyFoods;

  const canRun = !busy && !saving && Boolean(selectedFile);

  const CAPTURE_LABELS = {
    label: "LABEL SCAN",
    photo: "PHOTO ID",
  };

  return (
    <div className="sb-inventory-page">

      {/* ================= PAGE HEADER ================= */}

      <header className="sb-inventory-header">
        <div>
          <p className="sb-inventory-eyebrow">INVENTORY</p>
          <h1>OCR Food Capture</h1>

          <p className="sb-inventory-subtitle">
            Scan food labels or identify foods from photographs to add
            them to your mission inventory.
          </p>
        </div>

        <div className="sb-inventory-count">
          <span>Detected</span>
          <strong>{results.length}</strong>
        </div>
      </header>


      {/* ================= CAPTURE CARD ================= */}

      <section className="sb-inventory-card">
        <div className="sb-inventory-section-heading">
          <div>
            <h2>1. Choose a scanning method</h2>
            <p>
              Text and photo recognition run in your browser. Photo
              identification also needs USDA for nutrition matches.
            </p>
          </div>

          <div className="sb-status-stack">
            <UsdaStatus />
            <UsdaStatus provider="fatsecret" />
          </div>
        </div>

        <div className="sb-ocr-modes" role="group" aria-label="Scanning method">
          {SCAN_MODES.map(({ key, title, description, Icon }) => (
            <button
              key={key}
              type="button"
              className={`sb-ocr-mode${mode === key ? " active" : ""}`}
              onClick={() => chooseMode(key)}
              disabled={busy || saving}
              aria-pressed={mode === key}
            >
              <span className="sb-ocr-mode-icon" aria-hidden="true">
                <Icon size={20} />
              </span>
              <span>
                <strong>{title}</strong>
                <small>{description}</small>
              </span>
            </button>
          ))}
        </div>

        <div className="sb-inventory-divider">
          <h2 className="sb-inventory-subheading">2. Upload a photograph</h2>

          {!photoUrl ? (
            <label className={`sb-ocr-dropzone${busy || saving ? " disabled" : ""}`}>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhoto}
                disabled={busy || saving}
                className="sr-only"
              />
              <ImagePlus size={30} aria-hidden="true" />
              <strong>Choose a photo or take one</strong>
              <small>
                {mode === "label"
                  ? "Flat, well-lit labels give the best results."
                  : "Center one food item in the frame."}
              </small>
            </label>
          ) : (
            <div className="sb-ocr-preview">
              <img src={photoUrl} alt="Selected food or nutrition label" />

              <div className="sb-ocr-preview-actions">
                <p className="sb-inventory-hint">{selectedFile?.name}</p>

                <button
                  type="button"
                  className="sb-inventory-refresh sb-button-with-icon"
                  onClick={clearImage}
                  disabled={busy || saving}
                >
                  <Trash2 size={15} />
                  Remove photo
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="sb-ocr-run">
          <button
            type="button"
            className="sb-inventory-submit sb-button-with-icon"
            onClick={runScan}
            disabled={!canRun}
          >
            {busy ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Processing...
              </>
            ) : mode === "label" ? (
              <>
                <ScanText size={16} />
                Scan Nutrition Label
              </>
            ) : (
              <>
                <Camera size={16} />
                Identify Food
              </>
            )}
          </button>

          {progress && (
            <p role="status" className="sb-inventory-hint">
              {progress}
            </p>
          )}
        </div>
      </section>


      {/* ================= MESSAGES ================= */}

      {error && (
        <p role="alert" className="sb-inventory-message sb-inventory-error">
          {error}
        </p>
      )}

      {status && (
        <p role="status" className="sb-inventory-message sb-inventory-success">
          {status}
        </p>
      )}


      {/* ================= REVIEW RESULTS ================= */}

      {results.length > 0 && (
        <section className="sb-inventory-card">
          <div className="sb-inventory-section-heading">
            <div>
              <h2>3. Review queue ({results.length})</h2>
              <p>
                Scan more items or save them together. Matching items
                already in stock are topped up instead of duplicated.
              </p>
            </div>

            <button
              type="button"
              className="sb-inventory-refresh sb-button-with-icon"
              onClick={clearQueue}
              disabled={saving || busy}
            >
              <ClipboardCheck size={15} aria-hidden="true" />
              Clear queue
            </button>
          </div>

          {results.map((item, index) => {
            const needsMatch =
              item.requiresNutritionConfirmation &&
              item.nutritionMatches?.length > 0 &&
              item.selectedNutritionIndex === -1;

            return (
              <article
                key={index}
                className={`sb-ocr-result${item.checked ? "" : " unchecked"}`}
              >
                <div className="sb-ocr-result-head">
                  <label className="sb-agency-toggle">
                    <input
                      type="checkbox"
                      checked={Boolean(item.checked)}
                      onChange={(event) =>
                        updateResult(index, { checked: event.target.checked })
                      }
                    />
                    Add this food to inventory
                  </label>

                  <div className="sb-inventory-badges">
                    {item.captureMethod && (
                      <span className="sb-inventory-status sb-status-none">
                        {CAPTURE_LABELS[item.captureMethod]}
                      </span>
                    )}

                    {item.confidence !== null && (
                      <span className="sb-inventory-status sb-status-expiring">
                        {Math.round(item.confidence * 100)}% CONFIDENCE
                      </span>
                    )}

                    {item.barcode && (
                      <span className="sb-inventory-status sb-status-ok">
                        {item.brand ? `${toTitleCase(item.brand)} · ` : ""}
                        {item.barcode}
                      </span>
                    )}
                  </div>
                </div>

                {/* ----- Item details ----- */}

                <div className="sb-inventory-form sb-inventory-form-three">
                  <label className="sb-inventory-field">
                    <span>Food name *</span>
                    <input
                      type="text"
                      value={item.name}
                      onChange={(event) =>
                        updateResult(index, { name: event.target.value })
                      }
                    />
                  </label>

                  <label className="sb-inventory-field">
                    <span>Quantity</span>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={item.quantity}
                      onChange={(event) =>
                        updateResult(index, { quantity: event.target.value })
                      }
                    />
                  </label>

                  <label className="sb-inventory-field">
                    <span>Food category</span>
                    <select
                      value={item.type}
                      onChange={(event) =>
                        updateResult(index, { type: event.target.value })
                      }
                    >
                      {ITEM_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="sb-inventory-field">
                    <span>Weight</span>
                    <input
                      type="text"
                      value={item.weight}
                      placeholder="e.g. 250 g"
                      onChange={(event) =>
                        updateResult(index, { weight: event.target.value })
                      }
                    />
                  </label>

                  <label className="sb-inventory-field">
                    <span>Shelf life (days)</span>
                    <input
                      type="number"
                      min="0"
                      value={item.shelfLife}
                      onChange={(event) =>
                        updateResult(index, { shelfLife: event.target.value })
                      }
                    />
                  </label>

                  <label className="sb-inventory-field">
                    <span>Expiration date</span>
                    <input
                      type="date"
                      value={item.expirationDate}
                      onChange={(event) =>
                        updateResult(index, { expirationDate: event.target.value })
                      }
                    />
                    {!item.expirationDate && safeNumber(item.shelfLife) > 0 && (
                      <small className="sb-inventory-hint">
                        Auto-set to {dateAfterDays(item.shelfLife)} from shelf life
                      </small>
                    )}
                  </label>
                </div>

                {/* ----- Nutrition database matches ----- */}

                {item.nutritionMatches?.length > 0 && (
                  <div className="sb-inventory-divider">
                    <h3 className="sb-inventory-subheading">
                      Choose the correct nutrition match
                    </h3>

                    <div className="sb-ocr-matches" role="radiogroup">
                      {item.nutritionMatches.slice(0, 3).map((match, matchIndex) => {
                        const selected = item.selectedNutritionIndex === matchIndex;
                        const basis = getNutritionForMatch(match);

                        return (
                          <label
                            key={`${match.name}-${matchIndex}`}
                            className={`sb-ocr-match${selected ? " active" : ""}`}
                          >
                            <input
                              type="radio"
                              name={`nutrition-match-${index}`}
                              checked={selected}
                              onChange={() =>
                                selectNutritionMatch(index, matchIndex)
                              }
                              className="sr-only"
                            />

                            <strong>{match.name}</strong>
                            <small>
                              {[match.brand, match.provider].filter(Boolean).join(" · ")}
                            </small>

                            <dl className="sb-catalog-macros">
                              <div><dt>kcal</dt><dd>{basis.values.calories ?? "—"}</dd></div>
                              <div><dt>Protein</dt><dd>{basis.values.protein ?? "—"} g</dd></div>
                              <div><dt>Carbs</dt><dd>{basis.values.carbs ?? "—"} g</dd></div>
                              <div><dt>Fat</dt><dd>{basis.values.fat ?? "—"} g</dd></div>
                            </dl>

                            {/* Per 100 g when available, otherwise per serving. */}
                            <span className="sb-inventory-hint">{basis.basis}</span>
                          </label>
                        );
                      })}
                    </div>

                    {needsMatch && (
                      <p className="sb-catalog-warning" role="alert">
                        <AlertTriangle size={14} aria-hidden="true" />
                        Select the correct nutrition match before saving this food.
                      </p>
                    )}
                  </div>
                )}

                {/* ----- Editable nutrition ----- */}

                <div className="sb-inventory-divider">
                  <h3 className="sb-inventory-subheading">Nutrition information</h3>
                  <p className="sb-inventory-hint sb-inventory-subtitle-tight">
                    Editable. Values are {String(item.nutritionBasis || "not specified").toLowerCase()};
                    per-serving and per-100 g values are not interchangeable.
                  </p>

                  <div className="sb-inventory-form sb-inventory-form-four">
                    {NUTRITION_FIELDS.map(([field, label]) => (
                      <label key={field} className="sb-inventory-field">
                        <span>{label}</span>
                        <input
                          type="number"
                          min="0"
                          value={item[field]}
                          onChange={(event) =>
                            updateResult(index, { [field]: event.target.value })
                          }
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </article>
            );
          })}

          <div className="sb-inventory-form-actions">
            <button
              type="button"
              className="sb-inventory-submit sb-button-with-icon"
              onClick={addSelectedToInventory}
              disabled={saving || busy || selectedCount === 0}
            >
              {saving ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  Adding to Inventory...
                </>
              ) : (
                <>
                  <PackagePlus size={16} />
                  Add {selectedCount} Selected to Inventory
                </>
              )}
            </button>
          </div>
        </section>
      )}


      {/* ================= RAW OCR TEXT ================= */}

      {rawText && (
        <details className="sb-inventory-card sb-ocr-raw">
          <summary>View extracted label text</summary>
          <pre>{rawText}</pre>
        </details>
      )}


      {/* ================= TIPS ================= */}

      <section className="sb-inventory-card">
        <div className="sb-inventory-section-heading">
          <div>
            <h2>How SpaceByte scanning works</h2>
            <p>
              Results are suggestions, so verify before saving. The first
              label or photo scan downloads its model and takes longer.
            </p>
          </div>

          <Info color="#b7a0ff" size={22} aria-hidden="true" />
        </div>

        <ul className="sb-ocr-tips">
          <li>
            <ScanText size={18} aria-hidden="true" />
            <span>
              <strong>Label scan</strong> reads text with Tesseract and pulls
              out calories, protein, carbs, and fat.
            </span>
          </li>
          <li>
            <Camera size={18} aria-hidden="true" />
            <span>
              <strong>Photo identification</strong> uses the CLIP model and
              reads product names printed on packaging, then looks up the
              top three nutrition matches.
            </span>
          </li>
          <li>
            <Info size={18} aria-hidden="true" />
            <span>
              <strong>Packaged food with a barcode?</strong> Use Automatic
              Entry on the Inventory page for an exact USDA product match.
            </span>
          </li>
        </ul>
      </section>

    </div>
  );
}
