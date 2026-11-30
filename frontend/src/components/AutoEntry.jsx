/*
===========================================================
 SPACEBYTE - AUTOMATIC ENTRY
 File: frontend/src/components/AutoEntry.jsx

 PURPOSE:
 Sits at the top of the manual "Add New Inventory Item"
 form on the Inventory page. Instead of typing every field,
 the crew member can:

 1. Scan or type a BARCODE  -> exact USDA product, with
    nutrition per serving.
 2. SEARCH BY NAME          -> pick one of the top USDA
    matches, with nutrition per 100 g.

 The chosen product is passed to onFill(), which fills in
 the manual form. Nothing is saved until the user reviews
 the form and clicks "Add to Inventory".

 Barcodes can be typed, read by a USB barcode scanner
 (it types the digits and presses Enter), or read from a
 photo using the ZXing library.
===========================================================
*/

import { useRef, useState } from "react";

import { BrowserMultiFormatReader } from "@zxing/browser";

import {
  Barcode,
  Search,
  ImagePlus,
  Loader2,
  Sparkles,
  Check,
} from "lucide-react";

import { useTranslation } from "react-i18next";

import { lookupBarcode, searchFoods } from "../services/foodLookup";

import UsdaStatus from "./UsdaStatus";


// USDA names are often all capitals.
function toTitleCase(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
}

// Choose an inventory category from the USDA product category.
//
// USDA branded categories ("Candy", "Canned Soup", "Chips,
// Pretzels & Snacks", ...) are mapped onto the NASA food
// types, checked in this order. The product name is checked
// too, because some categories are vague.
//
// Shelf-stable food eaten as packaged (candy such as M&M's,
// chips, bars, crackers) is Natural Form, the same as
// "Candy Coated Chocolates" on the ISS menu.
const TYPE_RULES = [
  ["Beverage", /beverage|drink|juice|water|soda|coffee|\btea\b|smoothie|lemonade|shake|cocoa/i],
  ["Intermediate Moisture", /dried fruit|jerky|trail mix|fruit snack|raisin|dried (apricot|peach|pear|mango)/i],
  ["Rehydratable", /instant|freeze[- ]dried|dehydrated|soup mix|ramen|cup noodle|oatmeal|hot cereal|powder/i],
  ["Thermostabilized", /canned|can of|pouch|retort|soup|stew|chili|entree|meal|tuna|pudding|fruit cup/i],
  ["Fresh Food", /fresh|produce|pre-packaged fruit|pre-packaged vegetable|apple|banana|orange|carrot|cheese|yogurt|egg/i],
  ["Natural Form", /candy|chocolate|confection|snack|chip|pretzel|cookie|cracker|biscuit|bar\b|nut|seed|popcorn|cereal|granola|bread|tortilla/i],
];

function typeFromCategory(category, name = "") {
  const find = (text) =>
    text ? TYPE_RULES.find(([, pattern]) => pattern.test(text)) : null;

  // The USDA category is more reliable than the name.
  const match = find(category) || find(name);

  // Packaged, shelf-stable products default to Natural Form.
  return match ? match[0] : "Natural Form";
}

// Short source tags shown on search results and saved
// with the item ("AUTO-FILLED · ISS STANDARD").
const SOURCE_TAGS = {
  iss: "ISS Standard",
  saved: "Saved",
  usda: "USDA",
  fatsecret: "FatSecret",
};

const DATABASE_SOURCES = ["usda", "fatsecret"];

// Database nutrition is per 100 g when available,
// otherwise per serving (e.g. drinks measured in ml).
function databaseNutrition(match) {
  const per100g = match.per100g || {};

  if (Object.values(per100g).some((value) => value !== null && value !== undefined)) {
    return { values: per100g, per100g: true };
  }

  return { values: match.servingNutrition || {}, per100g: false };
}

// Turn a nutrition object into form strings.
function nutritionFields(nutrition = {}) {
  const text = (value) => (value === null || value === undefined ? "" : String(value));

  return {
    calories: text(nutrition.calories),
    protein: text(nutrition.protein),
    carbs: text(nutrition.carbs),
    fat: text(nutrition.fat),
  };
}


export default function AutoEntry({ onFill, disabled = false }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState("name");
  const [barcode, setBarcode] = useState("");
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState([]);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");

  const readerRef = useRef(null);
  const fileInputRef = useRef(null);

  const locked = disabled || busy;


  // =========================================================
  // FILL THE MANUAL FORM
  // =========================================================

  // The form shows an "AUTO-FILLED · SOURCE" badge, so no
  // extra message is needed here.
  function fill(fields) {
    onFill(fields);
    setError("");
  }


  // =========================================================
  // BARCODE
  // =========================================================

  async function findBarcode(code) {
    const digits = String(code || "").replace(/\D/g, "");

    setError("");

    if (digits.length < 8) {
      setError(t("autoEntry.barcodeTooShort"));
      return;
    }

    setBusy(true);
    setProgress(t("autoEntry.lookingUp", { code: digits }));

    try {
      const product = await lookupBarcode(digits);

      if (!product) {
        // Not found anywhere: keep the barcode on the form, so
        // it is saved with the item and found next time.
        fill({ barcode: digits, source: "Manual entry" });
        setError(t("autoEntry.barcodeNotFound", { code: digits }));
        setBarcode("");
        return;
      }

      if (product.source === "saved") {
        // Entered before in SpaceByte (any food, including ISS items).
        fill({
          name: product.name,
          type: product.type,
          ...(product.weight ? { weight: String(product.weight), weightUnit: product.weightUnit || "g" } : {}),
          ...(product.shelfLife ? { shelfLife: String(product.shelfLife) } : {}),
          ...nutritionFields(product.perServing),
          sodium: product.sodium === null || product.sodium === undefined ? "" : String(product.sodium),
          allergens: product.allergens || [],
          barcode: digits,
          source: "Saved barcode",
        });
      } else {
        fill({
          name: toTitleCase(product.name),
          ...(product.servingSize
            ? { weight: String(product.servingSize), weightUnit: "g" }
            : {}),
          // Always set a type, so a previous fill never leaks through.
          type: typeFromCategory(product.category, product.name),
          ...nutritionFields(product.perServing || product.per100g),
          barcode: digits,
          source: "USDA barcode",
        });
      }

      setBarcode("");

    } catch (err) {
      console.error("Barcode lookup error:", err);
      setError(err.message || t("autoEntry.barcodeError"));

    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  // Read a barcode from a photo, then look it up.
  async function handleBarcodePhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    setError("");
    setBusy(true);
    setProgress(t("autoEntry.readingPhoto"));

    const url = URL.createObjectURL(file);

    let code = "";

    try {
      if (!readerRef.current) {
        readerRef.current = new BrowserMultiFormatReader();
      }

      const result = await readerRef.current.decodeFromImageUrl(url);
      code = result.getText();

    } catch {
      setError(t("autoEntry.noBarcodeInPhoto"));

    } finally {
      URL.revokeObjectURL(url);
      setBusy(false);
      setProgress("");
    }

    if (code) {
      setBarcode(code);
      await findBarcode(code);
    }
  }


  // =========================================================
  // SEARCH BY NAME
  // =========================================================

  async function searchByName() {
    const name = query.trim();

    setError("");
    setMatches([]);

    if (!name) {
      setError(t("autoEntry.nameRequired"));
      return;
    }

    setBusy(true);
    setProgress(t("autoEntry.searching", { name }));

    try {
      // ISS Standard Menu and previously entered foods are
      // searched first; USDA is the fallback.
      const { iss, saved, usda, usdaError } = await searchFoods(name);

      // One list, each result tagged with its source.
      const results = [
        ...iss.map((item) => ({ ...item, sourceKey: "iss" })),
        ...saved.map((item) => ({ ...item, sourceKey: "saved" })),
        // USDA and FatSecret results arrive together.
        ...usda.map((item) => ({
          ...item,
          sourceKey: item.provider === "FatSecret" ? "fatsecret" : "usda",
        })),
      ];

      if (results.length === 0) {
        setError(t("autoEntry.noMatches", { name }));
      } else if (usdaError) {
        setError(t("autoEntry.usdaUnavailable"));
      }

      setMatches(results);

    } catch (err) {
      console.error("Food search error:", err);
      setError(err.message || t("autoEntry.searchError"));

    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  // Fill the form from a chosen result.
  function chooseMatch(match) {
    if (DATABASE_SOURCES.includes(match.sourceKey)) {
      const nutrition = databaseNutrition(match);
      const serving = match.serving || {};

      // Per 100 g values use a 100 g weight; per-serving
      // values use the serving size when it is known.
      fill({
        name: toTitleCase(match.name),
        ...(nutrition.per100g
          ? { weight: "100", weightUnit: "g" }
          : serving.size
            ? { weight: String(serving.size), weightUnit: serving.unit || "g" }
            : {}),
        type: typeFromCategory("", match.name),
        ...nutritionFields(nutrition.values),
        source: SOURCE_TAGS[match.sourceKey],
      });
    } else {
      // ISS menu and saved foods are per serving, with a
      // food type, weight, allergens, and sodium.
      fill({
        name: match.name,
        ...(match.type ? { type: match.type } : {}),
        ...(match.weight ? { weight: String(match.weight), weightUnit: match.weightUnit || "g" } : {}),
        ...(match.shelfLife ? { shelfLife: String(match.shelfLife) } : {}),
        ...nutritionFields(match.perServing),
        sodium: match.sodium === null || match.sodium === undefined ? "" : String(match.sodium),
        allergens: match.allergens || [],
        source: SOURCE_TAGS[match.sourceKey],
      });
    }

    setMatches([]);
  }

  // Enter in an input runs the lookup instead of submitting
  // the surrounding inventory form.
  function onEnter(action) {
    return (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (!locked) action();
      }
    };
  }


  // =========================================================
  // RENDER
  // =========================================================

  return (
    <div className="sb-auto-entry">
      <div className="sb-auto-entry-head">
        <div>
          <h3 className="sb-inventory-subheading sb-button-with-icon">
            <Sparkles size={16} aria-hidden="true" />
            {t("autoEntry.title")}
          </h3>
          <p className="sb-inventory-hint">
            {t("autoEntry.description")}
          </p>
        </div>

        <div className="sb-status-stack">
          <UsdaStatus />
          <UsdaStatus provider="fatsecret" />
        </div>
      </div>

      <div className="sb-pills sb-auto-entry-tabs" role="tablist" aria-label={t("autoEntry.method")}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "barcode"}
          className={`sb-pill sb-button-with-icon${mode === "barcode" ? " active" : ""}`}
          onClick={() => {
            setMode("barcode");
            setError("");
          }}
        >
          <Barcode size={15} /> {t("autoEntry.barcode")}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === "name"}
          className={`sb-pill sb-button-with-icon${mode === "name" ? " active" : ""}`}
          onClick={() => {
            setMode("name");
            setError("");
          }}
        >
          <Search size={15} /> {t("autoEntry.foodSearch")}
        </button>
      </div>

      {mode === "barcode" ? (
        <div className="sb-auto-entry-row">
          <label className="sb-inventory-field">
            <span>{t("autoEntry.barcodeNumber")}</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={barcode}
              onChange={(event) => setBarcode(event.target.value)}
              onKeyDown={onEnter(() => findBarcode(barcode))}
              placeholder={t("autoEntry.barcodePlaceholder")}
              maxLength={20}
              disabled={locked}
            />
          </label>

          <button
            type="button"
            className="sb-inventory-submit sb-button-with-icon"
            onClick={() => findBarcode(barcode)}
            disabled={locked || !barcode.trim()}
          >
            <Barcode size={16} /> {t("autoEntry.lookUp")}
          </button>

          <button
            type="button"
            className="sb-inventory-refresh sb-button-with-icon"
            onClick={() => fileInputRef.current?.click()}
            disabled={locked}
          >
            <ImagePlus size={16} /> {t("autoEntry.photo")}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={handleBarcodePhoto}
            tabIndex={-1}
          />
        </div>
      ) : (
        <>
          <div className="sb-auto-entry-row">
            <label className="sb-inventory-field">
              <span>{t("autoEntry.foodName")}</span>
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onEnter(searchByName)}
                placeholder={t("autoEntry.foodPlaceholder")}
                maxLength={80}
                disabled={locked}
              />
            </label>

            <button
              type="button"
              className="sb-inventory-submit sb-button-with-icon"
              onClick={searchByName}
              disabled={locked || !query.trim()}
            >
              <Search size={16} /> {t("autoEntry.search")}
            </button>
          </div>

          {matches.length > 0 && (
            <ul className="sb-auto-entry-matches">
              {matches.map((match, index) => {
                const isDatabase = DATABASE_SOURCES.includes(match.sourceKey);
                const database = isDatabase ? databaseNutrition(match) : null;
                const nutrition = isDatabase ? database.values : match.perServing;

                return (
                  <li key={`${match.sourceKey}-${match.name}-${index}`}>
                    <div>
                      <strong>
                        {isDatabase ? toTitleCase(match.name) : match.name}
                        <span className={`sb-source-tag ${match.sourceKey}`}>
                          {t(`autoEntry.sources.${match.sourceKey}`)}
                        </span>
                      </strong>
                      <small>
                        {match.brand ? `${match.brand} · ` : ""}
                        {nutrition?.calories ?? "—"} kcal · P {nutrition?.protein ?? "—"} g ·
                        C {nutrition?.carbs ?? "—"} g · F {nutrition?.fat ?? "—"} g
                        {isDatabase
                          ? ` (${t(database.per100g ? "autoEntry.per100g" : "autoEntry.perServing")})`
                          : ""}
                      </small>
                    </div>

                    <button
                      type="button"
                      className="sb-chip"
                      onClick={() => chooseMatch(match)}
                    >
                      <Check size={12} /> {t("autoEntry.use")}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {progress && (
        <p className="sb-inventory-hint sb-button-with-icon sb-auto-entry-msg" role="status">
          <Loader2 size={14} className="animate-spin" /> {progress}
        </p>
      )}

      {error && (
        <p className="sb-inventory-message sb-inventory-error sb-auto-entry-msg" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
