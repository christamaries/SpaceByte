/*
===========================================================
 SPACEBYTE - MULTI-AGENCY CATALOGS
 File: frontend/src/components/MultiAgency.jsx

 PURPOSE:
 1. Browse food catalogs from partner space agencies.
 2. Search and filter by agency and food category.
 3. Flag items that conflict with the crew member's saved
    allergies and preferences (from Crew Health).
 4. Build a transfer request and add those items to the
    SpaceByte inventory through POST /inventory.

 DATA:
 Catalog items come from src/data/agencyCatalogs.js
 (sample data for the prototype).
===========================================================
*/

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  Globe2,
  Search,
  Plus,
  Minus,
  Trash2,
  AlertTriangle,
  PackagePlus,
  Loader2,
  Leaf,
  Check,
} from "lucide-react";

import { useTranslation } from "react-i18next";

import { apiRequest } from "../api";

import { getIssMenu } from "../services/foodLookup";

import { ITEM_TYPES, FoodIcon } from "../spacebyteConfig";

import { AGENCIES, CATALOG_ITEMS } from "../data/agencyCatalogs";

import AgencyGlobe from "./AgencyGlobe";

import AgencyLogo, { getAgencyLogo } from "./AgencyLogo";

import "../spacebyte-ui.css";


// ===========================================================
// ALLERGY MATCHING
// ===========================================================

// Map common restriction words onto the allergen names used
// in the catalogs, so "milk" or "lactose" matches "Dairy".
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
  soya: "soy",
};

function normalize(word) {
  const lower = String(word || "").trim().toLowerCase();

  // Also try the singular form ("almonds" -> "almond").
  return (
    ALLERGEN_SYNONYMS[lower] ||
    ALLERGEN_SYNONYMS[lower.replace(/s$/, "")] ||
    lower
  );
}

// Return a list of reasons this item conflicts with the
// crew member's saved restrictions. Empty means no conflict.
// Each reason is { key, params } for t().
function findConflicts(item, restrictions) {
  const reasons = new Map();
  const add = (key, params = {}) =>
    reasons.set(`${key}|${JSON.stringify(params)}`, { key, params });

  for (const restriction of restrictions) {
    const name = normalize(restriction.name);

    // Only flag when the item is known not to be suitable.
    if (restriction.type === "Vegan" && item.isVegan === false) {
      add("agenciesPage.notVegan");
      continue;
    }

    if (restriction.type === "Vegetarian" && item.isVegetarian === false) {
      add("agenciesPage.notVegetarian");
      continue;
    }

    if (!name) continue;

    const matchesAllergen = item.allergens.some((allergen) => {
      const a = allergen.toLowerCase();
      return a.includes(name) || name.includes(a);
    });

    const matchesName = item.name.toLowerCase().includes(name);

    if (matchesAllergen || matchesName) {
      // e.g. "Contains Gluten (Celiac disease)"
      add(
        restriction.fromCondition ? "agenciesPage.containsFrom" : "agenciesPage.contains",
        { name: restriction.name, condition: restriction.fromCondition }
      );
    }
  }

  // The Map removes duplicates, e.g. two "Not vegan" restrictions.
  return [...reasons.values()];
}


// ===========================================================
// HELPERS
// ===========================================================

const AGENCY_BY_ID = Object.fromEntries(
  AGENCIES.map((agency) => [agency.id, agency])
);

// Convert an ISS Standard Menu item (NASA table) into the
// catalog item format used on this page.
function fromIssMenu(item, index) {
  return {
    id: `nasa-iss-${index}`,
    agency: "NASA",
    name: item.name,
    type: item.type,
    weight: item.servingGrams ? `${item.servingGrams} g` : "",
    calories: item.calories,
    protein: item.protein,
    carbs: item.carbs,
    fat: item.fat,
    sodium: item.sodiumMg,
    shelfLife: null,
    allergens: item.allergens || [],
    isVegetarian: null,
    isVegan: null,
  };
}

// Today's date plus a number of days, as YYYY-MM-DD in local time.
function dateAfterDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + Number(days || 0));

  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${date.getFullYear()}-${month}-${day}`;
}

function formatShelfLife(days, t) {
  if (!days) return t("agenciesPage.perPackage");

  if (days >= 365) {
    const years = Math.round((days / 365) * 10) / 10;
    return t("agenciesPage.shelfLifeYears", { years });
  }

  return t("agenciesPage.shelfLifeDays", { count: days });
}

const MAX_QUANTITY = 50;


// ===========================================================
// MAIN COMPONENT
// ===========================================================

export default function MultiAgency({ user }) {
  const { t } = useTranslation();

  // Filters.
  const [agencyFilter, setAgencyFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  // Saved allergies and preferences for conflict warnings.
  const [restrictions, setRestrictions] = useState([]);
  const [restrictionsError, setRestrictionsError] = useState("");

  // Transfer request: { [catalogItemId]: quantity }
  const [request, setRequest] = useState({});

  // NASA catalog = the ISS Standard Menu, loaded from the backend.
  const [nasaItems, setNasaItems] = useState([]);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");


  // =========================================================
  // LOAD SAVED ALLERGIES AND PREFERENCES
  // =========================================================

  const getToken = useCallback(async () => {
    if (!user || typeof user.getIdToken !== "function") {
      throw new Error(t("agenciesPage.signIn"));
    }

    return user.getIdToken();
  }, [user, t]);

  useEffect(() => {
    let cancelled = false;

    async function loadRestrictions() {
      try {
        const token = await getToken();
        // Saved allergies/preferences plus allergens implied by
        // medical conditions (e.g. celiac disease -> Gluten).
        const response = await apiRequest("/users/health-summary", token);

        if (!cancelled) {
          setRestrictions(
            Array.isArray(response.restrictions) ? response.restrictions : []
          );
        }
      } catch (err) {
        console.error("Load restrictions for catalog error:", err);

        // Browsing still works without them.
        if (!cancelled) {
          setRestrictionsError(t("agenciesPage.checksUnavailable"));
        }
      }
    }

    loadRestrictions();

    return () => {
      cancelled = true;
    };
  }, [getToken, t]);


  // =========================================================
  // LOAD THE NASA CATALOG (ISS STANDARD MENU)
  // =========================================================

  useEffect(() => {
    let cancelled = false;

    getIssMenu()
      .then((items) => {
        if (!cancelled) setNasaItems(items.map(fromIssMenu));
      })
      .catch((err) => {
        console.error("Load ISS menu error:", err);
        if (!cancelled) setError(t("agenciesPage.nasaError"));
      });

    return () => {
      cancelled = true;
    };
  }, [t]);

  // Every catalog item: NASA from the ISS menu, the other
  // agencies from src/data/agencyCatalogs.js.
  const allItems = useMemo(() => [...nasaItems, ...CATALOG_ITEMS], [nasaItems]);

  const itemById = useMemo(
    () => Object.fromEntries(allItems.map((item) => [item.id, item])),
    [allItems]
  );


  // =========================================================
  // FILTERED CATALOG
  // =========================================================

  // Attach conflict reasons once per restriction change.
  const catalog = useMemo(
    () =>
      allItems.map((item) => ({
        ...item,
        conflicts: findConflicts(item, restrictions),
      })),
    [allItems, restrictions]
  );

  const visibleItems = useMemo(() => {
    const query = search.trim().toLowerCase();

    return catalog.filter((item) => {
      if (agencyFilter !== "ALL" && item.agency !== agencyFilter) return false;
      if (typeFilter !== "ALL" && item.type !== typeFilter) return false;

      if (query) {
        const haystack = [
          item.name,
          item.type,
          AGENCY_BY_ID[item.agency]?.name,
          ...item.allergens,
        ]
          .join(" ")
          .toLowerCase();

        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  }, [catalog, agencyFilter, typeFilter, search]);

  // Number of items each agency offers, for the agency cards.
  const countByAgency = useMemo(() => {
    const counts = {};

    for (const item of allItems) {
      counts[item.agency] = (counts[item.agency] || 0) + 1;
    }

    return counts;
  }, [allItems]);


  // =========================================================
  // GLOBE PANEL
  // =========================================================

  const selectedAgency = AGENCY_BY_ID[agencyFilter] || null;

  // Every item from the selected agency (or all agencies),
  // shown in the scrollable strip beside the globe.
  const panelItems = useMemo(
    () =>
      agencyFilter === "ALL"
        ? catalog
        : catalog.filter((item) => item.agency === agencyFilter),
    [catalog, agencyFilter]
  );

  // Items offered, and how many conflict with this user's
  // Crew Health allergies or conditions.
  const panelStats = useMemo(
    () => ({
      count: panelItems.length,
      conflicts: panelItems.filter((item) => item.conflicts.length > 0).length,
    }),
    [panelItems]
  );


  // =========================================================
  // TRANSFER REQUEST
  // =========================================================

  const requestLines = Object.entries(request)
    .map(([id, quantity]) => ({ item: itemById[id], quantity }))
    .filter((line) => line.item);

  const requestPackages = requestLines.reduce(
    (total, line) => total + line.quantity,
    0
  );

  const requestCalories = requestLines.reduce(
    (total, line) => total + line.item.calories * line.quantity,
    0
  );

  function setQuantity(id, quantity) {
    setMessage("");

    setRequest((previous) => {
      const next = { ...previous };
      const value = Math.min(MAX_QUANTITY, Math.floor(Number(quantity) || 0));

      if (value <= 0) {
        delete next[id];
      } else {
        next[id] = value;
      }

      return next;
    });
  }

  function addToRequest(id) {
    setQuantity(id, (request[id] || 0) + 1);
  }


  // =========================================================
  // ADD REQUESTED ITEMS TO INVENTORY
  // =========================================================

  async function addRequestToInventory() {
    setMessage("");
    setError("");

    if (requestLines.length === 0) return;

    setSaving(true);

    // Track which lines saved so a partial failure keeps
    // only the unsaved items in the request.
    const savedIds = [];
    let mergedCount = 0;

    try {
      const token = await getToken();

      for (const { item, quantity } of requestLines) {
        const agency = AGENCY_BY_ID[item.agency];

        const response = await apiRequest("/inventory", token, {
          method: "POST",
          body: JSON.stringify({
            name: item.name,
            quantity,
            weight: item.weight,
            shelfLife: item.shelfLife,
            // ISS menu items have no shelf life listed.
            expirationDate: item.shelfLife ? dateAfterDays(item.shelfLife) : null,
            type: ITEM_TYPES.includes(item.type) ? item.type : "Other",
            calories: item.calories,
            protein: item.protein,
            carbs: item.carbs,
            fat: item.fat,
            lowStockThreshold: 10,
            allergens: item.allergens,
            isVegetarian: item.isVegetarian,
            isVegan: item.isVegan,
            sodium: item.sodium ?? null,
            source: item.agency === "NASA" ? "ISS Standard" : `${agency?.name || item.agency} catalog`,
          }),
        });

        if (!response || !response.item) {
          throw new Error(t("agenciesPage.notConfirmed", { name: item.name }));
        }

        savedIds.push(item.id);
        if (response.merged) mergedCount += 1;
      }

      setRequest({});
      setMessage(
        t("agenciesPage.savedMessage", { count: savedIds.length }) +
          (mergedCount > 0 ? ` ${t("agenciesPage.mergedMessage", { count: mergedCount })}` : "")
      );

    } catch (err) {
      console.error("Agency transfer error:", err);

      setError(
        `${err.message || t("agenciesPage.addError")}` +
          (savedIds.length > 0
            ? ` ${t("agenciesPage.partialError", { count: savedIds.length })}`
            : "")
      );

      setRequest((previous) => {
        const next = { ...previous };
        savedIds.forEach((id) => delete next[id]);
        return next;
      });

    } finally {
      setSaving(false);
    }
  }


  // =========================================================
  // PAGE UI
  // =========================================================

  return (
    <div className="sb-inventory-page">

      {/* ================= PAGE HEADER ================= */}

      <header className="sb-inventory-header">
        <div>
          <p className="sb-inventory-eyebrow">{t("agenciesPage.eyebrow")}</p>
          <h1>{t("agenciesPage.title")}</h1>

          <p className="sb-inventory-subtitle">
            {t("agenciesPage.description")}
          </p>
        </div>
      </header>


      {/* ================= AGENCY GLOBE ================= */}

      <section className="sb-inventory-card sb-globe-card">
        <AgencyGlobe
          agencies={AGENCIES}
          selectedId={agencyFilter}
          onSelect={setAgencyFilter}
          counts={countByAgency}
        />

        {/* Selected agency summary and a scrollable strip of
            its catalog. */}
        <div className="sb-globe-panel" aria-live="polite">
          {/* Logo and abbreviation, then full name and country,
              then item and conflict counts. */}
          <div className="sb-globe-panel-head">
            <span
              className={`sb-agency-mark${getAgencyLogo(selectedAgency) ? " has-logo" : ""}`}
              style={{ "--agency": selectedAgency?.color || "#c7b6ff" }}
            >
              {selectedAgency ? (
                <AgencyLogo agency={selectedAgency} />
              ) : (
                <Globe2 size={16} aria-hidden="true" />
              )}
            </span>

            <div>
              <h2>{selectedAgency ? selectedAgency.name : t("agenciesPage.allAgencies")}</h2>
              <p className="sb-globe-fullname">
                {selectedAgency
                  ? t(`agenciesPage.fullNames.${selectedAgency.id}`, { defaultValue: selectedAgency.fullName })
                  : t("agenciesPage.partnerCount", { count: AGENCIES.length })}
              </p>
              {selectedAgency && (
                <p>{t(`agenciesPage.regions.${selectedAgency.id}`, { defaultValue: selectedAgency.region })}</p>
              )}
            </div>
          </div>

          <dl className="sb-globe-stats sb-globe-stats-two">
            <div>
              <dt>{t("agenciesPage.items")}</dt>
              <dd>{panelStats.count}</dd>
            </div>
            <div>
              <dt>{t("agenciesPage.conflicts")}</dt>
              <dd className={panelStats.conflicts ? "warn" : ""}>
                {panelStats.conflicts}
              </dd>
            </div>
          </dl>

          <div className="sb-globe-strip" aria-label={t("agenciesPage.preview")}>
            {panelItems.map((item) => (
              <article
                key={item.id}
                className={`sb-globe-strip-item${item.conflicts.length ? " conflict" : ""}`}
              >
                <FoodIcon name={item.name} size={18} tinted />
                <strong>{item.name}</strong>
                <small>
                  {item.calories} kcal · {t(`inventoryPage.types.${item.type}`, { defaultValue: item.type })}
                </small>
                <button
                  type="button"
                  className="sb-chip"
                  onClick={() => addToRequest(item.id)}
                  disabled={saving || (request[item.id] || 0) >= MAX_QUANTITY}
                  aria-label={t("agenciesPage.addNamed", { name: item.name })}
                >
                  {request[item.id] ? <Check size={12} /> : <Plus size={12} />}
                  {request[item.id]
                    ? t("agenciesPage.inRequest", { count: request[item.id] })
                    : t("agenciesPage.add")}
                </button>
              </article>
            ))}
          </div>
        </div>
      </section>


      {/* ================= MESSAGES ================= */}

      {message && (
        <p role="status" className="sb-inventory-message sb-inventory-success">
          {message}
        </p>
      )}

      {error && (
        <p role="alert" className="sb-inventory-message sb-inventory-error">
          {error}
        </p>
      )}


      <div className="sb-agency-layout">

        {/* ================= CATALOG ================= */}

        <section className="sb-inventory-card sb-agency-catalog">

          <div className="sb-inventory-form sb-inventory-filters">
            <label className="sb-inventory-field sb-inventory-search">
              <span className="sr-only">{t("agenciesPage.searchLabel")}</span>
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("agenciesPage.searchPlaceholder")}
              />
            </label>

            <label className="sb-inventory-field">
              <span className="sr-only">{t("agenciesPage.category")}</span>
              <select
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value)}
              >
                <option value="ALL">{t("agenciesPage.allCategories")}</option>
                {ITEM_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`inventoryPage.types.${type}`, { defaultValue: type })}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Only shown if allergy checks could not be loaded. */}
          {restrictionsError && (
            <p className="sb-inventory-hint sb-agency-note">{restrictionsError}</p>
          )}

          {visibleItems.length === 0 ? (
            <div className="sb-inventory-empty">
              <Globe2 size={32} aria-hidden="true" />
              <h3>{t("agenciesPage.noMatches")}</h3>
              <p>{t("agenciesPage.noMatchesHelp")}</p>
            </div>
          ) : (
            <div className="sb-catalog-grid">
              {visibleItems.map((item) => {
                const agency = AGENCY_BY_ID[item.agency];
                const inRequest = request[item.id] || 0;
                const hasConflict = item.conflicts.length > 0;

                return (
                  <article
                    key={item.id}
                    className={`sb-catalog-item${hasConflict ? " conflict" : ""}`}
                  >
                    <div className="sb-catalog-top">
                      <span
                        className="sb-agency-badge"
                        style={{ "--agency": agency?.color }}
                      >
                        {agency?.name}
                      </span>
                      <span className="sb-inventory-item-type">
                        {t(`inventoryPage.types.${item.type}`, { defaultValue: item.type })}
                      </span>
                    </div>

                    <h3 className="sb-catalog-name">
                      <FoodIcon name={item.name} size={18} tinted />
                      {item.name}
                    </h3>

                    <dl className="sb-catalog-macros">
                      <div><dt>kcal</dt><dd>{item.calories}</dd></div>
                      <div><dt>{t("agenciesPage.protein")}</dt><dd>{item.protein} g</dd></div>
                      <div><dt>{t("agenciesPage.carbs")}</dt><dd>{item.carbs} g</dd></div>
                      <div><dt>{t("agenciesPage.fat")}</dt><dd>{item.fat} g</dd></div>
                    </dl>

                    <p className="sb-inventory-hint">
                      {item.weight} · {formatShelfLife(item.shelfLife, t)}
                    </p>

                    <div className="sb-inventory-badges">
                      {item.isVegan ? (
                        <span className="sb-inventory-status sb-status-ok">
                          <Leaf size={10} aria-hidden="true" /> {t("agenciesPage.vegan")}
                        </span>
                      ) : item.isVegetarian ? (
                        <span className="sb-inventory-status sb-status-ok">
                          <Leaf size={10} aria-hidden="true" /> {t("agenciesPage.vegetarian")}
                        </span>
                      ) : null}

                      {item.allergens.map((allergen) => (
                        <span key={allergen} className="sb-inventory-status sb-status-none">
                          {allergen}
                        </span>
                      ))}
                    </div>

                    {hasConflict && (
                      <p className="sb-catalog-warning" role="note">
                        <AlertTriangle size={14} aria-hidden="true" />
                        {item.conflicts.map((reason) => t(reason.key, reason.params)).join(" · ")}
                      </p>
                    )}

                    <button
                      type="button"
                      className={`sb-button-with-icon ${
                        inRequest ? "sb-inventory-refresh" : "sb-inventory-submit"
                      } sb-catalog-add`}
                      onClick={() => addToRequest(item.id)}
                      disabled={saving || inRequest >= MAX_QUANTITY}
                    >
                      {inRequest ? (
                        <>
                          <Check size={15} /> {t("agenciesPage.inRequest", { count: inRequest })} · {t("agenciesPage.addOne")}
                        </>
                      ) : (
                        <>
                          <Plus size={15} /> {t("agenciesPage.addToRequest")}
                        </>
                      )}
                    </button>
                  </article>
                );
              })}
            </div>
          )}

          <p className="sb-inventory-hint sb-inventory-footer-note">
            {t("agenciesPage.sampleNote")}
          </p>
        </section>


        {/* ================= TRANSFER REQUEST ================= */}

        <aside className="sb-inventory-card sb-agency-request" aria-label={t("agenciesPage.requestTitle")}>
          <div className="sb-inventory-section-heading">
            <div>
              <h2>{t("agenciesPage.requestTitle")}</h2>
              <p>
                {t("agenciesPage.packages", { count: requestPackages })} ·{" "}
                {requestCalories.toLocaleString()} kcal
              </p>
            </div>

            <PackagePlus color="#b7a0ff" size={22} aria-hidden="true" />
          </div>

          {requestLines.length === 0 ? (
            <p className="sb-inventory-hint">
              {t("agenciesPage.requestEmpty")}
            </p>
          ) : (
            <ul className="sb-request-list">
              {requestLines.map(({ item, quantity }) => (
                <li key={item.id}>
                  <div className="sb-request-name">
                    <strong>{item.name}</strong>
                    <small>{AGENCY_BY_ID[item.agency]?.name}</small>
                  </div>

                  <div className="sb-qty-control">
                    <button
                      type="button"
                      onClick={() => setQuantity(item.id, quantity - 1)}
                      aria-label={t("agenciesPage.decrease", { name: item.name })}
                      disabled={saving}
                    >
                      <Minus size={12} />
                    </button>
                    <input
                      type="number"
                      min="1"
                      max={MAX_QUANTITY}
                      value={quantity}
                      onChange={(event) => setQuantity(item.id, event.target.value)}
                      aria-label={t("agenciesPage.quantity", { name: item.name })}
                      disabled={saving}
                    />
                    <button
                      type="button"
                      onClick={() => setQuantity(item.id, quantity + 1)}
                      aria-label={t("agenciesPage.increase", { name: item.name })}
                      disabled={saving || quantity >= MAX_QUANTITY}
                    >
                      <Plus size={12} />
                    </button>
                  </div>

                  <button
                    type="button"
                    className="sb-inventory-remove"
                    onClick={() => setQuantity(item.id, 0)}
                    aria-label={t("agenciesPage.removeNamed", { name: item.name })}
                    disabled={saving}
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            className="sb-inventory-submit sb-button-with-icon sb-request-submit"
            onClick={addRequestToInventory}
            disabled={saving || requestLines.length === 0}
          >
            {saving ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                {t("agenciesPage.adding")}
              </>
            ) : (
              <>
                <PackagePlus size={16} />
                {t("agenciesPage.addToInventory")}
              </>
            )}
          </button>
        </aside>

      </div>
    </div>
  );
}
