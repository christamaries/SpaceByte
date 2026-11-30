
/*
===========================================================
 SPACEBYTE - COMBINED INVENTORY PAGE
 File: frontend/src/components/Inventory.jsx

 FEATURES:
 1. Add food items to Firestore through the backend.
 2. Use existing Firebase authentication.
 3. Load saved inventory items.
 4. Capture weight and weight units.
 5. Capture shelf life in days.
 6. Capture expiration dates and item types.
 7. Capture nutrition information per serving.
 8. Search, filter, and sort inventory.
 9. Calculate inventory totals and expiration alerts.
10. Display backend inventory statuses.
===========================================================
*/

// Import React hooks:
// useState manages component data.
// useEffect runs code when the component loads or dependencies change.
// useCallback preserves a function between renders.
// useMemo avoids recalculating values unnecessarily.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { translateFoodName } from "../utils/foodTranslations";
// Import icons used throughout the inventory page.
import {
  PackagePlus,
  Package,
  RefreshCw,
  Search,
  AlertTriangle,
  Scale,
  CalendarDays,
  Trash2,
  Minus,
  Plus,
} from "lucide-react";

// Import the existing API helper used to communicate
// with the SpaceByte backend.
import { apiRequest } from "../api";

// Reloads inventory when the user returns to the tab.
import { useRefreshOnReturn } from "../useRefreshOnReturn";

// Shared list of inventory item types.
import { ITEM_TYPES } from "../spacebyteConfig";

// USDA barcode and name lookup that fills in the form.
import AutoEntry from "./AutoEntry";

// Import the shared SpaceByte interface styles.
import "../spacebyte-ui.css";

// ==========================================
//              INITIAL FORM
// ==========================================

// These are the default values displayed when the
// inventory form first loads or is reset.
//
// Keeping these values in one object makes it easier
// to clear the form after successfully adding an item.
const EMPTY_FORM = {
  name: "",
  quantity: "1",
  weight: "",
  weightUnit: "g",
  shelfLife: "",
  expirationDate: "",

  // Must match one of ITEM_TYPES so the dropdown
  // shows the value that will actually be saved.
  type: "Natural Form",

  // Nutrition information is entered per serving.
  calories: "",
  protein: "",
  carbs: "",
  fat: "",
  fiber: "",

  // Inventory is marked LOW when its quantity
  // reaches or falls below this threshold.
  lowStockThreshold: "10",

  // How the item was entered. Automatic Entry changes this
  // to "USDA barcode lookup" or "USDA name search".
  source: "Manual entry",

  // Allergens in the item, checked against each crew
  // member's Crew Health allergies and conditions.
  allergens: [],

  // Sodium per serving (mg). Filled from the ISS menu;
  // used by the hypertension rule.
  sodium: "",

  // Package barcode. Saved with the item so the barcode
  // lookup finds it next time, even if it is not in USDA.
  barcode: "",
};

// Common allergens offered as checkboxes on the form.
const COMMON_ALLERGENS = [
  "Dairy",
  "Eggs",
  "Gluten",
  "Peanuts",
  "Tree nuts",
  "Soy",
  "Fish",
  "Shellfish",
  "Sesame",
];

// Today + days as YYYY-MM-DD. Matches the date the backend
// sets automatically when only a shelf life is entered.
function dateAfterDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + Math.round(Number(days)));

  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${date.getFullYear()}-${month}-${day}`;
}

// Defines the nutrition fields displayed in the form.
// The name connects each field to the corresponding
// property in the form state.
// The label and unit are used for display.
const NUTRITION_FIELDS = [
  { name: "calories", label: "Calories", unit: "kcal" },
  { name: "protein", label: "Protein", unit: "g" },
  { name: "carbs", label: "Carbohydrates", unit: "g" },
  { name: "fat", label: "Fat", unit: "g" },
  { name: "fiber", label: "Fiber", unit: "g" },
  { name: "sodium", label: "Sodium", unit: "mg" },
];

// ==========================================
//                DATE HELPERS
// ==========================================

// Calculate the number of days remaining before
// an inventory item's expiration date.
//
// Returns:
// - null when no expiration date is provided.
// - A positive number when the item has not expired.
// - Zero when the item expires today.
// - A negative number when the item has expired.
function getDaysRemaining(expirationDate) {
  if (!expirationDate) return null;

  // Set today's time to midnight so the calculation
  // compares calendar dates rather than hours and minutes.
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Add midnight to the expiration date to avoid
  // unexpected time differences during comparison.
  const expiration = new Date(`${expirationDate}T00:00:00`);

  // Return null if the expiration date is invalid.
  if (Number.isNaN(expiration.getTime())) {
    return null;
  }

  // Convert the difference between the two dates
  // from milliseconds into days.
  return Math.ceil(
    (expiration.getTime() - today.getTime()) /
      (1000 * 60 * 60 * 24)
  );
}

// Determine the expiration label and colors
// displayed beside each inventory item.
//
// Items are categorized as:
// - No expiration date
// - Expired
// - Expiring Soon (within 30 days)
// - Fresh
function getExpirationStatus(expirationDate) {
  const days = getDaysRemaining(expirationDate);

  if (days === null) {
    return { label: "No expiration date", className: "sb-status-none" };
  }

  if (days < 0) {
    return { label: "Expired", className: "sb-status-expired" };
  }

  if (days <= 30) {
    return { label: "Expiring Soon", className: "sb-status-expiring" };
  }

  return { label: "Fresh", className: "sb-status-ok" };
}

// Convert a saved date into a readable date
// for display in the inventory list.
//
// If no date exists, display a dash.
// If the date cannot be parsed, return the original value.
function formatDate(value) {
  if (!value) return "—";

  const date = new Date(`${value}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString();
}

// ==========================================
//             WEIGHT CALCULATIONS
// ==========================================

// Convert supported weight units into kilograms.
//
// Supported units:
// - Grams (g)
// - Kilograms (kg)
// - Pounds (lb or lbs)
// - Ounces (oz)
//
// The function accepts a weight value stored as text,
// such as "250 g" or "2 kg".
//
// Unknown formats are excluded from the total rather
// than producing an inaccurate calculation.
function weightToKg(weight) {
  if (!weight) return null;

  // Extract the numeric amount and optional unit.
  const match = String(weight)
    .trim()
    .match(/^([\d.]+)\s*(g|kg|lb|lbs|oz)?$/i);

  // Return null if the weight format is not supported.
  if (!match) return null;

  const amount = Number(match[1]);

  // Use kilograms when no unit is included.
  const unit = (match[2] || "kg").toLowerCase();

  if (!Number.isFinite(amount)) return null;

  // Convert each supported unit into kilograms.
  const conversions = {
    g: amount / 1000,
    kg: amount,
    lb: amount * 0.45359237,
    lbs: amount * 0.45359237,
    oz: amount * 0.0283495231,
  };

  // Return the converted weight.
  // Return null if the unit is not recognized.
  return conversions[unit] ?? null;
}

// ==========================================
//             STATUS STYLING
// ==========================================

// Label and color for an item's stock level.
//
// The backend sets status to "LOW" when the quantity is at
// or below the item's low-stock threshold. Expiration is
// shown separately by getExpirationStatus().
//
// The colors come from the shared sb-status-* classes
// in spacebyte-ui.css.
function getStockStatus(item) {
  if (String(item.status || "").toUpperCase() === "LOW") {
    return { label: "Low Stock", className: "sb-status-low" };
  }

  return { label: "In Stock", className: "sb-status-ok" };
}

// ==========================================
//              MAIN COMPONENT
// ==========================================

// Main inventory page.
//
// The user prop provides the currently authenticated
// Firebase user. Its ID token is used to authorize
// requests to the backend.
// ==========================================
//          QUANTITY CONTROL
// ==========================================

// Lets the user change an item's quantity in place:
// − and + adjust it by one, or a number can be typed
// and saved with Enter or by clicking away.
//
// onChange is called with the new quantity.
function QuantityControl({ item, disabled, onChange }) {
  const quantity = Number(item.quantity) || 0;

  // The text currently typed in the box.
  // null means the box is showing the saved quantity.
  const [draft, setDraft] = useState(null);

  // Save the typed value if it is a valid, different number.
  function commit() {
    if (draft === null) return;

    const next = Number(draft);
    setDraft(null);

    if (Number.isInteger(next) && next >= 0 && next !== quantity) {
      onChange(next);
    }
  }

  return (
    <div className="sb-qty-control">
      <button
        type="button"
        aria-label={`Decrease ${item.name || "item"} quantity`}
        disabled={disabled || quantity <= 0}
        onClick={() => onChange(quantity - 1)}
      >
        <Minus size={13} />
      </button>

      <input
        type="number"
        min="0"
        step="1"
        aria-label={`${item.name || "Item"} quantity`}
        disabled={disabled}
        value={draft ?? quantity}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            setDraft(null);
            event.currentTarget.blur();
          }
        }}
      />

      <button
        type="button"
        aria-label={`Increase ${item.name || "item"} quantity`}
        disabled={disabled}
        onClick={() => onChange(quantity + 1)}
      >
        <Plus size={13} />
      </button>
    </div>
  );
}

export default function Inventory({ user }) {
  const { t, i18n } = useTranslation();

  // Stores inventory records retrieved from the backend.
  const [items, setItems] = useState([]);

  // Stores the values entered into the add-item form.
  const [form, setForm] = useState(EMPTY_FORM);

  // Tracks whether inventory is loading or an item is saving.
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // ID of the item currently being removed, if any.
  const [removingId, setRemovingId] = useState(null);

  // Item waiting for the user to confirm removal.
  // While set, the confirmation dialog is shown.
  const [pendingRemove, setPendingRemove] = useState(null);

  // Close the confirmation dialog when Escape is pressed.
  useEffect(() => {
    if (!pendingRemove) return;

    function handleKeyDown(event) {
      if (event.key === "Escape") setPendingRemove(null);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pendingRemove]);

  // Stores error and success messages for the user.
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Stores the current search, filter, and sorting choices.
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState("All");
  const [filterStatus, setFilterStatus] = useState("All");
  const [sortOrder, setSortOrder] = useState("soonest");

  // ==========================================
  //          LOAD INVENTORY FROM BACKEND
  // ==========================================

  // Retrieve inventory records from the backend.
  //
  // useCallback prevents this function from being
  // recreated unnecessarily during component renders.
  //
  // quiet: when true, refresh in the background without replacing
  // the table with the loading message (used after adding or removing).
  const loadInventory = useCallback(async ({ quiet = false } = {}) => {

    // Do not request inventory if nobody is signed in.
    if (!user) {
      setItems([]);
      setLoading(false);
      setError("Please sign in to view your inventory.");
      return;
    }

    // Show the loading state (unless refreshing quietly) and clear previous errors.
    if (!quiet) setLoading(true);
    setError("");

    try {
      // Retrieve the current Firebase authentication token.
      const token = await user.getIdToken();

      // Send an authenticated GET request to the
      // backend inventory endpoint.
      const result = await apiRequest("/inventory", token);

      // Make sure the backend returned an array
      // of inventory records before updating the page.
      if (!Array.isArray(result)) {
        throw new Error(
          "The backend returned an unexpected inventory response."
        );
      }

      // Save the returned inventory records in React state.
      setItems(result);
    } catch (err) {
      // Log the technical error for debugging.
      console.error("Inventory loading error:", err);

      // Display an understandable error message.
      setError(
        err.message || "Unable to load inventory items."
      );
    } finally {
      // Stop displaying the loading state whether
      // the request succeeds or fails.
      setLoading(false);
    }
  }, [user]);

  // Load inventory when the component first appears.
  // Run again if the loadInventory function changes.
  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  // Quietly reload when the user comes back to this tab,
  // so changes made by teammates appear automatically.
  useRefreshOnReturn(() => loadInventory({ quiet: true }));

  // ==========================================
  //              UPDATE FORM
  // ==========================================

  // Handle changes to the form inputs.
  //
  // Each input has a name attribute that matches
  // a property in the form state.
  function handleChange(event) {
    const { name, value } = event.target;

    // Update only the field that the user changed.
    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  }

  // ==========================================
  //            VALIDATE FORM DATA
  // ==========================================

  // Check the form values before sending them
  // to the backend.
  //
  // Returns an error message if a value is invalid.
  // Returns an empty string when validation succeeds.
  function validateForm() {

    // Item names cannot be empty.
    if (!form.name.trim()) {
      return "Please enter an item name.";
    }

    // Quantity must be a valid number that is zero or greater.
    if (
      form.quantity.trim() === "" ||
      !Number.isFinite(Number(form.quantity)) ||
      Number(form.quantity) < 0
    ) {
      return "Please enter a valid quantity of zero or greater.";
    }

    // If weight is provided, it must be a valid
    // positive number.
    if (
      form.weight.trim() !== "" &&
      (!Number.isFinite(Number(form.weight)) ||
        Number(form.weight) <= 0)
    ) {
      return "Please enter a valid item weight.";
    }

    // Shelf life must be a valid number of days
    // that is zero or greater.
    if (
      form.shelfLife.trim() !== "" &&
      (!Number.isFinite(Number(form.shelfLife)) ||
        Number(form.shelfLife) < 0)
    ) {
      return "Shelf life must be zero or greater.";
    }

    // The low-stock threshold must be zero or greater.
    if (
      form.lowStockThreshold.trim() !== "" &&
      (!Number.isFinite(Number(form.lowStockThreshold)) ||
        Number(form.lowStockThreshold) < 0)
    ) {
      return "Low-stock threshold must be zero or greater.";
    }

    // Validate each nutrition field.
    // Optional nutrition values are allowed to be blank.
    // If entered, they must be valid nonnegative numbers.
    for (const field of NUTRITION_FIELDS) {
      const value = form[field.name];

      if (
        value.trim() !== "" &&
        (!Number.isFinite(Number(value)) ||
          Number(value) < 0)
      ) {
        return `Please enter a valid ${field.label.toLowerCase()} value.`;
      }
    }

    // No validation errors were found.
    return "";
  }

  // ==========================================
  //            ADD INVENTORY ITEM
  // ==========================================

  // Handle submission of the Add Inventory Item form.
  async function handleSubmit(event) {

    // Prevent the browser from refreshing the page.
    event.preventDefault();

    // Clear previous messages before processing.
    setError("");
    setNotice("");

    // Require the user to be authenticated.
    if (!user) {
      setError("Please sign in before adding inventory.");
      return;
    }

    // Validate the form before sending any information.
    const validationError = validateForm();

    if (validationError) {
      setError(validationError);
      return;
    }

    // Display the saving state on the submit button.
    setSaving(true);

    try {
      // Retrieve the Firebase ID token.
      const token = await user.getIdToken();

      // The backend expects weight as a text value
      // and shelfLife as a number of days.
      //
      // Combine the entered weight and selected unit
      // into one value, such as "250 g".
      const weightValue = form.weight.trim()
        ? `${form.weight.trim()} ${form.weightUnit}`
        : "";

      // Prepare the inventory information for the backend.
      //
      // Convert numeric form values from strings into numbers.
      // Use null for an optional shelf-life or expiration date.
      // Use zero for blank nutrition values.
      const payload = {
        name: form.name.trim(),

        quantity: Number(form.quantity),

        weight: weightValue,

        shelfLife:
          form.shelfLife.trim() === ""
            ? null
            : Number(form.shelfLife),

        expirationDate: form.expirationDate || null,

        type: form.type,

        calories:
          form.calories.trim() === ""
            ? 0
            : Number(form.calories),

        protein:
          form.protein.trim() === ""
            ? 0
            : Number(form.protein),

        carbs:
          form.carbs.trim() === ""
            ? 0
            : Number(form.carbs),

        fat:
          form.fat.trim() === ""
            ? 0
            : Number(form.fat),
        fiber:
          form.fiber.trim() === ""
            ? 0
            : Number(form.fiber),

        lowStockThreshold:
          form.lowStockThreshold.trim() === ""
            ? 10
            : Number(form.lowStockThreshold),

        source: form.source,

        allergens: form.allergens,

        sodium: form.sodium.trim() === "" ? null : Number(form.sodium),

        barcode: form.barcode.replace(/\D/g, ""),
      };

      // Send an authenticated POST request to create
      // the inventory item in the backend.
      const response = await apiRequest("/inventory", token, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      // Confirm that the backend returned the expected
      // response containing the newly created item.
      if (!response || !response.item) {
        throw new Error(
          "The item may have been saved, but the server returned an unexpected response."
        );
      }

      // Reset the form to its original default values.
      setForm({ ...EMPTY_FORM });

      // Display a success message. merged means the backend
      // added the quantity to a matching item already in stock.
      setNotice(
        response.merged
          ? t("inventoryPage.mergedNotice", {
              name: payload.name,
              quantity: payload.quantity,
              total: response.item.quantity,
            })
          : t("inventoryPage.addedNotice", { name: payload.name })
      );

      // Reload inventory so the newly saved item
      // appears in the inventory list and summary cards.
      await loadInventory({ quiet: true });
    } catch (err) {
      // Log the technical error for debugging.
      console.error("Inventory save error:", err);

      // Display the error to the user.
      setError(
        err.message || "Unable to save this inventory item."
      );
    } finally {
      // Stop displaying the saving state.
      setSaving(false);
    }
  }

  // ==========================================
  //          REMOVE INVENTORY ITEM
  // ==========================================

  // Permanently delete one item.
  // Called from the confirmation dialog's Remove button.
  async function handleRemove(item) {
    const itemName = item.name || "this item";

    setPendingRemove(null);
    setError("");
    setNotice("");
    setRemovingId(item.id);

    try {
      const token = await user.getIdToken();

      await apiRequest(`/inventory/${item.id}`, token, {
        method: "DELETE",
      });

      setNotice(`${itemName} was removed from inventory.`);

      // Reload so the list and summary cards update.
      await loadInventory({ quiet: true });
    } catch (err) {
      console.error("Inventory remove error:", err);
      setError(err.message || "Unable to remove this inventory item.");
    } finally {
      setRemovingId(null);
    }
  }

  // ==========================================
  //          ADJUST AN ITEM'S QUANTITY
  // ==========================================

  // Save a new quantity for an existing item.
  //
  // The table updates immediately; if the save fails,
  // the previous quantity is restored.
  async function handleQuantityChange(item, quantity) {
    const previous = item.quantity;

    setError("");
    setNotice("");

    // Show the new quantity right away.
    setItems((current) =>
      current.map((entry) =>
        entry.id === item.id ? { ...entry, quantity } : entry
      )
    );

    try {
      const token = await user.getIdToken();

      await apiRequest(`/inventory/${item.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ quantity }),
      });

      // Refresh quietly so stock statuses and totals update.
      await loadInventory({ quiet: true });
    } catch (err) {
      console.error("Inventory quantity error:", err);
      setError(err.message || "Unable to update the quantity.");

      // Put the old quantity back.
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id ? { ...entry, quantity: previous } : entry
        )
      );
    }
  }

  // ==========================================
  //          SEARCH, FILTER, AND SORT
  // ==========================================

  // Create a displayed inventory list based on
  // the current search, filter, and sorting selections.
  //
  // useMemo recalculates this list only when one of
  // its dependencies changes.
  const filteredItems = useMemo(() => {
    return [...items]

      // Search by item name without considering uppercase
      // or lowercase letters.
      .filter((item) => {
  const query = searchTerm.trim().toLowerCase();

  const originalName = String(item.name || "")
    .toLowerCase();

  const translatedName = translateFoodName(
    item.name,
    i18n.language
  ).toLowerCase();

  return (
    originalName.includes(query) ||
    translatedName.includes(query)
  );
})

      // Show all item types or only the selected type.
      .filter((item) =>
        filterType === "All" ||
        item.type === filterType
      )

      // Show all statuses or only the selected status.
      // "In Stock" and "Low Stock" compare the stock badge;
      // every other option compares the expiration badge.
      .filter((item) => {
        if (filterStatus === "All") return true;

        if (filterStatus === "In Stock" || filterStatus === "Low Stock") {
          return getStockStatus(item).label === filterStatus;
        }

        return getExpirationStatus(item.expirationDate).label === filterStatus;
      })

      // Sort the filtered inventory records.
      .sort((a, b) => {

        // Display the nearest expiration dates first.
        // Items without dates are placed at the end.
        if (sortOrder === "soonest") {
          const dateA = a.expirationDate
            ? new Date(a.expirationDate).getTime()
            : Infinity;

          const dateB = b.expirationDate
            ? new Date(b.expirationDate).getTime()
            : Infinity;

          return dateA - dateB;
        }

        // Display the latest expiration dates first.
        // Items without dates are placed at the end.
        if (sortOrder === "latest") {
          const dateA = a.expirationDate
            ? new Date(a.expirationDate).getTime()
            : -Infinity;

          const dateB = b.expirationDate
            ? new Date(b.expirationDate).getTime()
            : -Infinity;

          return dateB - dateA;
        }

        // Sort item names alphabetically.
        if (sortOrder === "name") {
          return String(a.name || "").localeCompare(
            String(b.name || "")
          );
        }

        // Keep the existing order if no sort option matches.
        return 0;
      });
  }, [
    items,
    searchTerm,
    filterType,
    filterStatus,
    sortOrder,
    i18n.language,
  ]);

  // ==========================================
  //             INVENTORY TOTALS
  // ==========================================

  // Calculate the total number of packages
  // across all inventory records.
  const totalPackages = items.reduce(
    (total, item) =>
      total + (Number(item.quantity) || 0),
    0
  );

  // Calculate the combined weight of all inventory.
  //
  // Each item's weight is converted to kilograms.
  // The converted weight is multiplied by the number
  // of packages for that inventory record.
  const totalWeightKg = items.reduce(
    (total, item) => {
      const weight = weightToKg(item.weight);

      // Ignore weights that cannot be converted.
      if (weight === null) return total;

      return total + weight * (Number(item.quantity) || 0);
    },
    0
  );

  // Count inventory records with expiration dates
  // between today and the next 30 days.
  const expiringSoonCount = items.filter((item) => {
    const days = getDaysRemaining(item.expirationDate);

    return days !== null && days >= 0 && days <= 30;
  }).length;

  // Count inventory records that have already expired.
  const expiredCount = items.filter(
    (item) =>
      getDaysRemaining(item.expirationDate) !== null &&
      getDaysRemaining(item.expirationDate) < 0
  ).length;

  // Count inventory records marked LOW by the backend.
  const lowStockCount = items.filter(
    (item) =>
      String(item.status || "").toUpperCase() === "LOW"
  ).length;

  // ==========================================
  //                  PAGE UI
  // ==========================================

  // Render the complete SpaceByte inventory page.
  return (
    <section className="sb-nutrition-page sb-inventory-page">

      {/* PAGE HEADER */}

      {/* Displays the page title and refresh button. */}
      <header className="sb-nutrition-header">
        <div>
          <h1>{t("inventoryPage.title")}</h1>

          <p>{t("inventoryPage.description")}</p>
        </div>

      </header>

      {/* ERROR AND SUCCESS MESSAGES */}

      {error && (
        <p role="alert" className="sb-inventory-message sb-inventory-error">
          {error}
        </p>
      )}

      {notice && (
        <p role="status" className="sb-inventory-message sb-inventory-success">
          {notice}
        </p>
      )}

      {/* INVENTORY SUMMARY CARDS */}

      {/* These cards summarize the complete inventory.
          They use the totals calculated above. */}
      <div className="sb-stats sb-stats-four">

        {/* Total number of packages across all records. */}
        <div className="sb-stat">
          <span className="sb-stat-icon mint" aria-hidden="true">
            <Package />
          </span>
          <div>
            <small>{t("inventoryPage.totalPackages")}</small>
            <strong>
              {totalPackages}
              <em>
                {t("inventoryPage.records", { count: items.length })}
              </em>
            </strong>
          </div>
        </div>

        {/* Combined inventory weight in kilograms. */}
        <div className="sb-stat">
          <span className="sb-stat-icon blue" aria-hidden="true">
            <Scale />
          </span>
          <div>
            <small>{t("inventoryPage.totalWeight")}</small>
            <strong>
              {totalWeightKg.toFixed(2)} <em>kg</em>
            </strong>
          </div>
        </div>

        {/* Number of records expiring within 30 days. */}
        <div className="sb-stat">
          <span className="sb-stat-icon yellow" aria-hidden="true">
            <AlertTriangle />
          </span>
          <div>
            <small>{t("inventoryPage.expiringSoon")}</small>
            <strong>
              {expiringSoonCount} <em>{t("inventoryPage.within30Days")}</em>
            </strong>
          </div>
        </div>

        {/* Number of expired records and low-stock records. */}
        <div className="sb-stat">
          <span className="sb-stat-icon pink" aria-hidden="true">
            <CalendarDays />
          </span>
          <div>
            <small>{t("inventoryPage.expired")}</small>
            <strong>
              {expiredCount} 
              <em>
                {t("inventoryPage.lowStock", { count: lowStockCount })}
              </em>
            </strong>
          </div>
        </div>

      </div>

      {/* ADD INVENTORY FORM */}

      {/* This section allows the user to enter a new
          food or supply item and save it to the backend. */}
      <section className="sb-inventory-card">

        <div className="sb-inventory-section-heading">
          <div>
            <h2>{t("inventoryPage.addNewItem")}</h2>
            <p>{t("inventoryPage.addDescription")}</p>
          </div>
          <PackagePlus color="#b7a0ff" size={24} aria-hidden="true" />
        </div>

        {/* AUTOMATIC ENTRY: fills the form from USDA.
            Kept outside the <form> so its Enter key and
            buttons never submit the inventory form. */}
        <AutoEntry
          disabled={saving}
          // Start from a blank form so nothing from an earlier
          // lookup (type, allergens, sodium) carries over. Keep
          // what the user set for quantity and alerts.
          onFill={(fields) =>
            setForm((previous) => ({
              ...EMPTY_FORM,
              quantity: previous.quantity,
              lowStockThreshold: previous.lowStockThreshold,
              expirationDate: previous.expirationDate,

              // A scanned barcode stays when a Food search result
              // is chosen next, linking that barcode to the food.
              barcode: previous.barcode,
              ...fields,
            }))
          }
        />

        {/* Submitting this form calls handleSubmit. */}
        <form onSubmit={handleSubmit} className="sb-inventory-divider">

          {/* BASIC FOOD INFORMATION */}

          <h3 className="sb-inventory-subheading">
            {t("inventoryPage.foodInformation")}
            {form.source !== "Manual entry" && (
              <span className="sb-inventory-status sb-status-ok sb-autofill-badge">
                {t("inventoryPage.autoFilled")} · {form.source.toUpperCase()}
              </span>
            )}
          </h3>

          <div className="sb-inventory-form sb-inventory-form-three">

            {/* Food or supply name. */}
            <label className="sb-inventory-field">
              <span>{t("inventoryPage.itemName")} *</span>
              <input
                placeholder={t("inventoryPage.itemNamePlaceholder")}
                type="text"
                maxLength={120}
                required
                value={form.name}
                onChange={handleChange}
              />
            </label>

            {/* Number of packages or units available. */}
            <label className="sb-inventory-field">
              <span> {t("inventoryPage.quantity")} * </span>
              <input
                name="quantity"
                type="number"
                min="0"
                step="1"
                required
                value={form.quantity}
                onChange={handleChange}
                placeholder="Number of packages"
              />
            </label>

            {/* Select the category for the item. */}
            <label className="sb-inventory-field">
              <span>{t("inventoryPage.itemType")} * </span>
              <select
                name="type"
                value={form.type}
                onChange={handleChange}
              >
                {ITEM_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`inventoryPage.types.${type}`)}
                  </option>
                ))}
              </select>
            </label>

            {/* Enter the weight for one package or item.
                The dropdown determines the weight unit. */}
            <div className="sb-inventory-field">
              <span>{t("inventoryPage.weightPerItem")}</span>
              <div className="sb-inventory-pair">
                <input
                  name="weight"
                  type="number"
                  min="0.01"
                  step="any"
                  value={form.weight}
                  onChange={handleChange}
                  placeholder="250"
                  aria-label="Weight per item"
                />
                <select
                  name="weightUnit"
                  value={form.weightUnit}
                  onChange={handleChange}
                  aria-label="Weight unit"
                >
                  <option value="g">{t("inventoryPage.grams")}</option>
                  <option value="kg">{t("inventoryPage.kilograms")}</option>
                  <option value="lb">{t("inventoryPage.pounds")}</option>
                  <option value="oz">{t("inventoryPage.ounces")}</option>
                </select>
              </div>
            </div>

            {/* Enter the expected shelf life in days. */}
            <label className="sb-inventory-field">
              <span>{t("inventoryPage.shelfLife")} ({t("inventoryPage.days")})</span>
              <input
                name="shelfLife"
                type="number"
                min="0"
                step="1"
                value={form.shelfLife}
                onChange={handleChange}
                placeholder="180"
              />
            </label>

            {/* Enter the item's expiration date. */}
            <label className="sb-inventory-field">
              <span>{t("inventoryPage.expirationDate")}</span>
              <input
                name="expirationDate"
                type="date"
                value={form.expirationDate}
                onChange={handleChange}
              />
              {!form.expirationDate && Number(form.shelfLife) > 0 && (
                <small className="sb-inventory-hint sb-autofill-hint">
                  {t("inventoryPage.expiryAuto", { date: dateAfterDays(form.shelfLife) })}
                </small>
              )}
            </label>

            {/* Optional barcode, filled by a barcode scan. */}
            <label className="sb-inventory-field">
              <span>{t("inventoryPage.barcode")}</span>
              <input
                name="barcode"
                type="text"
                inputMode="numeric"
                maxLength={14}
                value={form.barcode}
                onChange={handleChange}
                placeholder={t("inventoryPage.optional")}
              />
            </label>

            {/* Set the quantity at which the backend
                should identify the item as low stock. */}
            <label className="sb-inventory-field">
              <span>{t("inventoryPage.lowStockThreshold")}</span>
              <input
                name="lowStockThreshold"
                type="number"
                min="0"
                step="1"
                value={form.lowStockThreshold}
                onChange={handleChange}
              />
              <small className="sb-inventory-hint">
                {t("inventoryPage.lowStockHelp")}
              </small>
            </label>

          </div>

          {/* NUTRITION INFORMATION */}

          {/* Nutrition values are entered per serving.
              These values are sent to the backend with
              the inventory item. */}
          <div className="sb-inventory-divider">
            <h3 className="sb-inventory-subheading">
              {t("inventoryPage.nutritionInformation")}
            </h3>

            <p className="sb-inventory-subtitle sb-inventory-subtitle-tight">
              {t("inventoryPage.nutritionHelp")}
            </p>

            <div className="sb-inventory-form sb-inventory-form-three">

              {/* Generate the nutrition inputs from
                  the NUTRITION_FIELDS configuration. */}
              {NUTRITION_FIELDS.map((field) => (
                <label key={field.name} className="sb-inventory-field">
                  <span>
                    {t(`inventoryPage.${field.name}`)} ({field.unit})
                  </span>
                  <input
                    name={field.name}
                    type="number"
                    min="0"
                    step="any"
                    value={form[field.name]}
                    onChange={handleChange}
                    placeholder={t("inventoryPage.enterValue")}
                  />
                </label>
              ))}

            </div>
          </div>

          {/* ALLERGENS */}

          {/* Checked against each crew member's allergies and
              medical conditions on the Crew Health page. */}
          <div className="sb-inventory-divider">
            <h3 className="sb-inventory-subheading">{t("inventoryPage.allergens")}</h3>

            <p className="sb-inventory-subtitle sb-inventory-subtitle-tight">
              {t("inventoryPage.allergensHelp")}
            </p>

            <div className="sb-health-suggestions" role="group" aria-label={t("inventoryPage.allergens")}>
              {COMMON_ALLERGENS.map((allergen) => {
                const selected = form.allergens.includes(allergen);

                return (
                  <button
                    key={allergen}
                    type="button"
                    className={`sb-chip${selected ? " sb-chip-on" : ""}`}
                    aria-pressed={selected}
                    onClick={() =>
                      setForm((previous) => ({
                        ...previous,
                        allergens: selected
                          ? previous.allergens.filter((item) => item !== allergen)
                          : [...previous.allergens, allergen],
                      }))
                    }
                  >
                    {selected ? "✓ " : ""}
                    {allergen}
                  </button>
                );
              })}
            </div>
          </div>

          {/* SUBMIT */}

          {/* The button is disabled while the request
              is being processed to prevent duplicate submissions. */}
          <div className="sb-inventory-divider">
            <button
              type="submit"
              disabled={saving}
              className="sb-inventory-submit sb-button-with-icon"
            >
              <PackagePlus size={16} />
              {saving
                ? t("inventoryPage.saving")
                : t("inventoryPage.addToInventory")}
            </button>
          </div>

        </form>
      </section>

      {/* INVENTORY LIST */}

      {/* Displays the saved inventory records and
          provides tools for searching, filtering,
          and sorting the list. */}
      <section className="sb-inventory-card">

        <div className="sb-inventory-section-heading">
          <div>
            <h2>{t("inventoryPage.overview")}</h2>
            <p>{t("inventoryPage.overviewDescription")}</p>
          </div>
        </div>

        {/* SEARCH, FILTERS, AND SORT */}

        <div className="sb-inventory-form sb-inventory-filters sb-inventory-filters-four">

          {/* Search inventory records by item name. */}
          <label className="sb-inventory-field">
            <span>{t("inventoryPage.search")}</span>
            <div className="sb-inventory-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={searchTerm}
                onChange={(event) =>
                  setSearchTerm(event.target.value)
                }
                placeholder={t("inventoryPage.searchPlaceholder")}
              />
            </div>
          </label>

          {/* Filter by food or supply category. */}
          <label className="sb-inventory-field">
            <span>{t("inventoryPage.type")}</span>
            <select
              value={filterType}
              onChange={(event) =>
                setFilterType(event.target.value)
              }
            >
              <option value="All">
                {t("inventoryPage.allTypes")}
              </option>

              {ITEM_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`inventoryPage.types.${type}`)}
                </option>
              ))}
            </select>
          </label>

          {/* Filter by the same labels shown in the
              Status column's badges. */}
          <label className="sb-inventory-field">
            <span>{t("inventoryPage.status")}</span>
            <select
              value={filterStatus}
              onChange={(event) =>
                setFilterStatus(event.target.value)
              }
            >
              <option value="All">
                {t("inventoryPage.allStatuses")}
              </option>

              {[
                "In Stock",
                "Low Stock",
                "Fresh",
                "Expiring Soon",
                "Expired",
                "No expiration date"
              ].map((status) => (
                <option key={status} value={status}>
                  {t(`inventoryPage.statuses.${status}`)}
                </option>
              ))}
            </select>
          </label>

          {/* Sort records by expiration date or item name. */}
          <label className="sb-inventory-field">
            <span>{t("inventoryPage.sort")}</span>
            <select
              value={sortOrder}
              onChange={(event) =>
                setSortOrder(event.target.value)
              }
            >
              <option value="soonest">
                {t("inventoryPage.sortSoonest")}
              </option>

              <option value="latest">
                {t("inventoryPage.sortLatest")}
              </option>

              <option value="name">
                {t("inventoryPage.sortName")}
              </option>
            </select>
          </label>

        </div>

        {/* INVENTORY LOADING AND EMPTY STATES */}

        {loading ? (
          <div className="sb-inventory-empty sb-button-with-icon sb-centered">
            <RefreshCw size={20} className="animate-spin" />
            <span>Loading inventory...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="sb-inventory-empty">
            <span aria-hidden="true">📦</span>
            <h3>
              {items.length === 0
                ? "No inventory items yet."
                : "No matching inventory items."}
            </h3>
            <p>
              {items.length === 0
                ? "Add your first item using the form above."
                : "Try changing your search or filters."}
            </p>
          </div>
        ) : (

          /* INVENTORY RECORDS */

          <div className="sb-inventory-table-wrap">
            <table className="sb-inventory-table">
              <thead>
                <tr>
                  <th>{t("inventoryPage.item")}</th>
                  <th>{t("inventoryPage.quantity")}</th>
                  <th>{t("inventoryPage.weight")}</th>
                  <th>{t("inventoryPage.shelfLife")}</th>
                  <th>{t("inventoryPage.expires")}</th>
                  <th>{t("inventoryPage.perServing")}</th>
                  <th>{t("inventoryPage.status")}</th>
                  <th aria-label="Remove" />
                </tr>
              </thead>

              <tbody>
                {filteredItems.map((item) => {

                  // Calculate the expiration label and styling
                  // for the current inventory item.
                  const expirationStatus =
                    getExpirationStatus(item.expirationDate);

                  const stockStatus = getStockStatus(item);

                  return (
                    <tr key={item.id}>

                      {/* Item name and category. */}
                      <td className="sb-inventory-item-name">
                        {translateFoodName(
                          item.name || "Unnamed Item",
                          i18n.language
                        )}
                        <small className="sb-inventory-item-type">
                          {t(`inventoryPage.types.${item.type || "Other"}`, {
                            defaultValue: item.type || "Other"
                          })}
                        </small>

                        {/* Conflicts with this user's allergies,
                            preferences, or conditions (Crew Health). */}
                        {item.healthConflicts?.length > 0 && (
                          <small
                            className="sb-health-flag"
                            title={t("inventoryPage.healthFlagTitle")}
                          >
                            ⚠ {item.healthConflicts.join(" · ")}
                          </small>
                        )}
                      </td>

                      {/* Adjustable quantity. */}
                      <td>
                        <QuantityControl
                          item={item}
                          disabled={removingId === item.id}
                          onChange={(quantity) =>
                            handleQuantityChange(item, quantity)
                          }
                        />
                      </td>

                      <td>{item.weight || "—"}</td>

                      <td>
                        {item.shelfLife != null
                          ? `${item.shelfLife} ${t("inventoryPage.days", {
                              count: Number(item.shelfLife)
                            })}`
                          : "—"}
                      </td>

                      <td>{formatDate(item.expirationDate)}</td>

                      {/* Nutrition values for one serving. */}
                      <td>
                        {item.calories ?? 0} kcal
                        <small className="sb-inventory-item-type">
                          P {item.protein ?? 0}g · C {item.carbs ?? 0}g · F {item.fat ?? 0}g · {t("inventoryPage.fiber")} {item.fiber ?? "—"}g
                        </small>
                      </td>

                      {/* Stock level and expiration status.
                          These labels match the Status filter options. */}
                      <td>
                        <div className="sb-inventory-badges">
                          <span className={`sb-inventory-status ${stockStatus.className}`}>
                            {t(`inventoryPage.statuses.${stockStatus.label}`)}
                          </span>
                          <span className={`sb-inventory-status ${expirationStatus.className}`}>
                            {t(`inventoryPage.statuses.${expirationStatus.label}`)}
                          </span>
                        </div>
                      </td>

                      {/* Permanently remove this item. */}
                      <td className="sb-inventory-actions">
                        <button
                          type="button"
                          onClick={() => setPendingRemove(item)}
                          disabled={removingId === item.id}
                          aria-label={`Remove ${item.name || "item"}`}
                          title="Remove from inventory"
                          className="sb-inventory-trash"
                        >
                          {removingId === item.id ? (
                            <RefreshCw size={15} className="animate-spin" />
                          ) : (
                            <Trash2 size={15} />
                          )}
                        </button>
                      </td>

                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Show how many records are currently visible
            compared with the total number of saved records. */}
        <p className="sb-inventory-hint sb-inventory-footer-note">
          {t("inventoryPage.showingRecords", {
            shown: filteredItems.length,
            total: items.length
          })}
        </p>

      </section>

      {/* REMOVE CONFIRMATION DIALOG */}

      {/* Shown after a Remove button is clicked.
          Clicking the dimmed background or pressing
          Escape cancels without removing anything. */}
      {pendingRemove && (
        <div
          className="sb-modal-backdrop"
          onClick={() => setPendingRemove(null)}
        >
          <div
            className="sb-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="remove-dialog-title"
            onClick={(event) => event.stopPropagation()}
          >
            <span className="sb-modal-icon" aria-hidden="true">
              <Trash2 size={22} />
            </span>

            <h2 id="remove-dialog-title">Remove item?</h2>

            <p>
              <strong>{pendingRemove.name || "This item"}</strong> will be
              permanently removed from the crew inventory.
              This can't be undone.
            </p>

            <div className="sb-modal-actions">
              <button
                type="button"
                className="sb-inventory-refresh"
                onClick={() => setPendingRemove(null)}
                autoFocus
              >
                Cancel
              </button>

              <button
                type="button"
                className="sb-modal-danger"
                onClick={() => handleRemove(pendingRemove)}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

    </section>
  );
}
