/*
===========================================================
 SPACEBYTE - CREW HEALTH
 File: frontend/src/components/CrewHealth.jsx

 PURPOSE:
 Collects the health information SpaceByte uses to tailor
 meals to each crew member:
 1. Sex
 2. Height
 3. Weight
 4. Allergies and food preferences (moved from Nutrition)
 5. Pre-existing medical conditions

 DATA:
 - Sex, height, weight, and medical conditions are saved
   through GET/PUT /users/health-profile.
 - Allergies and preferences reuse the existing
   /users/dietary-restrictions endpoints, rendered by the
   DietaryRestrictions component in embedded mode.
===========================================================
*/

import { useCallback, useEffect, useState } from "react";

import {
  HeartPulse,
  Ruler,
  Scale,
  User,
  Activity,
  Stethoscope,
  Target,
  Plus,
  X,
  Save,
  Loader2,
} from "lucide-react";

import { useTranslation } from "react-i18next";

import { apiRequest } from "../api";

import DietaryRestrictions from "./dietaryRestrictions";

import "../spacebyte-ui.css";


// ===========================================================
// FORM OPTIONS
// ===========================================================

const SEX_OPTIONS = ["Female", "Male", "Intersex", "Prefer not to say"];

// Activity factors from the NASA "Astronaut Energy Needs"
// worksheet (Documents/ISS Standard Menu.pdf).
const ACTIVITY_OPTIONS = ["sedentary", "moderate", "very_active"];

// Quick-add suggestions for the medical conditions list.
// Crew members can also type any condition.
const COMMON_CONDITIONS = [
  "Asthma",
  "Type 1 diabetes",
  "Type 2 diabetes",
  "Hypertension",
  "Celiac disease",
  "Kidney disease",
  "Osteoporosis",
  "Anemia",
];

const EMPTY_PROFILE = {
  sex: "",
  age: "",
  activityLevel: "moderate",
  height: "",
  heightUnit: "cm",
  weight: "",
  weightUnit: "kg",
  medicalConditions: [],
  medicalNotes: "",
};


// ===========================================================
// HELPERS
// ===========================================================

// Calculate body mass index from the entered height and weight.
// Returns null until both values are present.
function calculateBmi(profile) {
  const height = Number(profile.height);
  const weight = Number(profile.weight);

  if (!height || !weight) return null;

  const meters = profile.heightUnit === "in" ? height * 0.0254 : height / 100;
  const kilograms = profile.weightUnit === "lb" ? weight * 0.453592 : weight;

  const bmi = kilograms / (meters * meters);

  return Number.isFinite(bmi) ? Math.round(bmi * 10) / 10 : null;
}

// Standard adult BMI categories.
function bmiLabel(bmi, t) {
  if (bmi === null) return t("crewHealth.bmiLabels.none");
  if (bmi < 18.5) return t("crewHealth.bmiLabels.under");
  if (bmi < 25) return t("crewHealth.bmiLabels.healthy");
  if (bmi < 30) return t("crewHealth.bmiLabels.over");
  return t("crewHealth.bmiLabels.obese");
}

// Convert the saved profile into form values.
// Numbers become strings so the inputs stay controlled.
function toFormValues(saved = {}) {
  return {
    ...EMPTY_PROFILE,
    ...saved,
    age: saved.age ?? "",
    height: saved.height ?? "",
    weight: saved.weight ?? "",
    medicalConditions: Array.isArray(saved.medicalConditions)
      ? saved.medicalConditions
      : [],
  };
}


// ===========================================================
// MAIN COMPONENT
// ===========================================================

export default function CrewHealth({ user }) {
  const { t } = useTranslation();

  // Health profile form values.
  const [profile, setProfile] = useState(EMPTY_PROFILE);

  // Text typed into the "add condition" field.
  const [conditionInput, setConditionInput] = useState("");

  // Allergies and preferences reported by the embedded section.
  const [restrictions, setRestrictions] = useState([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Targets and rules the backend calculates from this
  // profile (GET /users/health-summary).
  const [summary, setSummary] = useState(null);


  // =========================================================
  // GET FIREBASE AUTHENTICATION TOKEN
  // =========================================================

  const getToken = useCallback(async () => {
    if (!user || typeof user.getIdToken !== "function") {
      throw new Error(t("crewHealth.signIn"));
    }

    return user.getIdToken();
  }, [user, t]);


  // =========================================================
  // LOAD CALCULATED TARGETS
  // =========================================================

  // Called on load, after saving, and when allergies change,
  // because all of these change what the backend returns.
  const loadSummary = useCallback(async () => {
    try {
      const token = await getToken();
      setSummary(await apiRequest("/users/health-summary", token));
    } catch (err) {
      console.error("Load health summary error:", err);
    }
  }, [getToken]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  // Allergies changed in the embedded section: keep the
  // count and refresh the summary.
  const handleRestrictionsChange = useCallback(
    (list) => {
      setRestrictions(list);
      loadSummary();
    },
    [loadSummary]
  );


  // =========================================================
  // LOAD THE SAVED HEALTH PROFILE
  // =========================================================

  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
      setLoading(true);
      setError("");

      try {
        const token = await getToken();
        const response = await apiRequest("/users/health-profile", token);

        if (!cancelled) {
          setProfile(toFormValues(response.healthProfile));
        }
      } catch (err) {
        console.error("Load health profile error:", err);

        if (!cancelled) {
          setError(err.message || t("crewHealth.loadError"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadProfile();

    // Ignore a late response if the page closes first.
    return () => {
      cancelled = true;
    };
  }, [getToken, t]);


  // =========================================================
  // FORM CHANGES
  // =========================================================

  function handleChange(event) {
    const { name, value } = event.target;

    setProfile((previous) => ({ ...previous, [name]: value }));
  }

  // Add a condition, ignoring blanks and duplicates.
  function addCondition(name) {
    const condition = String(name || "").trim();

    if (!condition) return;

    setProfile((previous) => {
      const exists = previous.medicalConditions.some(
        (item) => item.toLowerCase() === condition.toLowerCase()
      );

      return exists
        ? previous
        : {
            ...previous,
            medicalConditions: [...previous.medicalConditions, condition],
          };
    });

    setConditionInput("");
  }

  function removeCondition(name) {
    setProfile((previous) => ({
      ...previous,
      medicalConditions: previous.medicalConditions.filter(
        (item) => item !== name
      ),
    }));
  }

  // Pressing Enter in the condition field adds it instead of
  // submitting the whole form.
  function handleConditionKeyDown(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      addCondition(conditionInput);
    }
  }


  // =========================================================
  // SAVE THE HEALTH PROFILE
  // =========================================================

  async function handleSave(event) {
    event.preventDefault();

    setMessage("");
    setError("");
    setSaving(true);

    try {
      const token = await getToken();

      const response = await apiRequest("/users/health-profile", token, {
        method: "PUT",
        body: JSON.stringify({
          sex: profile.sex,
          age: profile.age === "" ? null : Number(profile.age),
          activityLevel: profile.activityLevel,
          height: profile.height === "" ? null : Number(profile.height),
          heightUnit: profile.heightUnit,
          weight: profile.weight === "" ? null : Number(profile.weight),
          weightUnit: profile.weightUnit,
          medicalConditions: profile.medicalConditions,
          medicalNotes: profile.medicalNotes.trim(),
        }),
      });

      setProfile(toFormValues(response.healthProfile));
      setMessage(t("crewHealth.saved"));

      // Recalculate targets from the saved profile.
      await loadSummary();

    } catch (err) {
      console.error("Save health profile error:", err);
      setError(err.message || t("crewHealth.saveError"));

    } finally {
      setSaving(false);
    }
  }


  // =========================================================
  // SUMMARY VALUES
  // =========================================================

  const bmi = calculateBmi(profile);

  const heightText = profile.height
    ? `${profile.height} ${profile.heightUnit}`
    : "—";

  const weightText = profile.weight
    ? `${profile.weight} ${profile.weightUnit}`
    : "—";

  // Suggestions not already on the list.
  const remainingSuggestions = COMMON_CONDITIONS.filter(
    (condition) =>
      !profile.medicalConditions.some(
        (item) => item.toLowerCase() === condition.toLowerCase()
      )
  );


  // =========================================================
  // PAGE UI
  // =========================================================

  return (
    <div className="sb-inventory-page">

      {/* ================= PAGE HEADER ================= */}

      <header className="sb-inventory-header">
        <div>
          <p className="sb-inventory-eyebrow">{t("crewHealth.eyebrow")}</p>
          <h1>{t("crewHealth.title")}</h1>

          <p className="sb-inventory-subtitle">
            {t("crewHealth.description")}
          </p>
        </div>

        <div className="sb-inventory-count">
          <span>{t("crewHealth.bmi")}</span>
          <strong>{bmi ?? "—"}</strong>
        </div>
      </header>


      {/* ================= SUMMARY STATS ================= */}

      <div className="sb-stats sb-stats-four">
        <div className="sb-stat">
          <span className="sb-stat-icon mint" aria-hidden="true">
            <User />
          </span>
          <div>
            <small>{t("crewHealth.statSex")}</small>
            <strong className="sb-health-stat-text">
              {profile.sex ? t(`crewHealth.sexOptions.${profile.sex}`) : "—"}
            </strong>
          </div>
        </div>

        <div className="sb-stat">
          <span className="sb-stat-icon blue" aria-hidden="true">
            <Ruler />
          </span>
          <div>
            <small>{t("crewHealth.statHeight")}</small>
            <strong className="sb-health-stat-text">{heightText}</strong>
          </div>
        </div>

        <div className="sb-stat">
          <span className="sb-stat-icon yellow" aria-hidden="true">
            <Scale />
          </span>
          <div>
            <small>{t("crewHealth.statWeight")}</small>
            <strong className="sb-health-stat-text">{weightText}</strong>
          </div>
        </div>

        <div className="sb-stat">
          <span className="sb-stat-icon pink" aria-hidden="true">
            <Activity />
          </span>
          <div>
            <small>{t("crewHealth.statAllergies")}</small>
            <strong>
              {restrictions.length + profile.medicalConditions.length}{" "}
              <em>{t("crewHealth.onFile")}</em>
            </strong>
          </div>
        </div>
      </div>


      {/* ================= CALCULATED TARGETS ================= */}

      {/* Used by the Dashboard, Nutrition, and Meal Planner pages. */}
      {summary && (
        <section className="sb-inventory-card sb-health-targets">
          <div className="sb-inventory-section-heading">
            <div>
              <h2>{t("crewHealth.dailyTargets")}</h2>
              <p>
                {summary.targets.personalized
                  ? t("crewHealth.bmrLine", {
                      bmr: summary.targets.bmr.toLocaleString(),
                      factor: summary.targets.activity.factor,
                    })
                  : t("crewHealth.defaultTargets")}
              </p>
            </div>

            <Target color="#b7a0ff" size={24} aria-hidden="true" />
          </div>

          <dl className="sb-globe-stats sb-health-target-grid">
            <div>
              <dt>{t("crewHealth.calories")}</dt>
              <dd>{summary.targets.calories.toLocaleString()}</dd>
            </div>
            <div>
              <dt>{t("crewHealth.protein")}</dt>
              <dd>{summary.targets.protein} g</dd>
            </div>
            <div>
              <dt>{t("crewHealth.carbs")}</dt>
              <dd>{summary.targets.carbs} g</dd>
            </div>
            <div>
              <dt>{t("crewHealth.fat")}</dt>
              <dd>{summary.targets.fat} g</dd>
            </div>
          </dl>

          {summary.notes.length > 0 && (
            <ul className="sb-health-rules">
              {summary.notes.map((note) => (
                <li key={note}>
                  <Stethoscope size={14} aria-hidden="true" />
                  {note}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}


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


      {loading ? (
        <section className="sb-inventory-card">
          <div className="sb-inventory-empty sb-button-with-icon sb-centered">
            <Loader2 size={20} className="animate-spin" />
            <span>{t("crewHealth.loading")}</span>
          </div>
        </section>
      ) : (
        <form onSubmit={handleSave}>

          {/* ================= BODY MEASUREMENTS ================= */}

          <section className="sb-inventory-card">
            <div className="sb-inventory-section-heading">
              <div>
                <h2>{t("crewHealth.bodyMeasurements")}</h2>
                <p>{t("crewHealth.bodyMeasurementsHelp")}</p>
              </div>

              <HeartPulse color="#b7a0ff" size={24} aria-hidden="true" />
            </div>

            <div className="sb-inventory-form sb-inventory-form-four">

              <label className="sb-inventory-field">
                <span>{t("crewHealth.sex")}</span>
                <select name="sex" value={profile.sex} onChange={handleChange}>
                  <option value="">{t("crewHealth.select")}</option>
                  {SEX_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {t(`crewHealth.sexOptions.${option}`)}
                    </option>
                  ))}
                </select>
              </label>

              {/* Optional: improves the calorie estimate.
                  40 is assumed when blank. */}
              <label className="sb-inventory-field">
                <span>{t("crewHealth.ageOptional")}</span>
                <input
                  type="number"
                  name="age"
                  min="1"
                  max="120"
                  step="1"
                  value={profile.age}
                  onChange={handleChange}
                  placeholder={t("crewHealth.example", { value: 40 })}
                />
              </label>

              <div className="sb-inventory-field">
                <span>{t("crewHealth.height")}</span>
                <div className="sb-inventory-pair">
                  <input
                    type="number"
                    name="height"
                    aria-label={t("crewHealth.height")}
                    min="0"
                    step="0.1"
                    value={profile.height}
                    onChange={handleChange}
                    placeholder={t("crewHealth.example", { value: profile.heightUnit === "cm" ? 170 : 67 })}
                  />
                  <select
                    name="heightUnit"
                    aria-label={t("crewHealth.heightUnit")}
                    value={profile.heightUnit}
                    onChange={handleChange}
                  >
                    <option value="cm">cm</option>
                    <option value="in">in</option>
                  </select>
                </div>
              </div>

              <div className="sb-inventory-field">
                <span>{t("crewHealth.weight")}</span>
                <div className="sb-inventory-pair">
                  <input
                    type="number"
                    name="weight"
                    aria-label={t("crewHealth.weight")}
                    min="0"
                    step="0.1"
                    value={profile.weight}
                    onChange={handleChange}
                    placeholder={t("crewHealth.example", { value: profile.weightUnit === "kg" ? 70 : 155 })}
                  />
                  <select
                    name="weightUnit"
                    aria-label={t("crewHealth.weightUnit")}
                    value={profile.weightUnit}
                    onChange={handleChange}
                  >
                    <option value="kg">kg</option>
                    <option value="lb">lb</option>
                  </select>
                </div>
              </div>

            </div>

            {/* Activity level multiplies BMR into daily calories,
                using the NASA worksheet factors. */}
            <label className="sb-inventory-field sb-health-activity">
              <span>{t("crewHealth.activityLevel")}</span>
              <select
                name="activityLevel"
                value={profile.activityLevel}
                onChange={handleChange}
              >
                {ACTIVITY_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {t(`crewHealth.activity.${option}`)}
                  </option>
                ))}
              </select>
            </label>

            <p className="sb-inventory-hint sb-inventory-footer-note">
              {t("crewHealth.bmiNote", { bmi: bmi ?? "—", label: bmiLabel(bmi, t) })}
            </p>
          </section>


          {/* ================= MEDICAL CONDITIONS ================= */}

          <section className="sb-inventory-card">
            <div className="sb-inventory-section-heading">
              <div>
                <h2>{t("crewHealth.conditionsTitle")}</h2>
                <p>{t("crewHealth.conditionsHelp")}</p>
              </div>

              <Stethoscope color="#b7a0ff" size={24} aria-hidden="true" />
            </div>

            <div className="sb-health-add-row">
              <label className="sb-inventory-field">
                <span>{t("crewHealth.addCondition")}</span>
                <input
                  type="text"
                  value={conditionInput}
                  onChange={(event) => setConditionInput(event.target.value)}
                  onKeyDown={handleConditionKeyDown}
                  placeholder={t("crewHealth.conditionPlaceholder")}
                  maxLength={100}
                />
              </label>

              <button
                type="button"
                className="sb-inventory-refresh sb-button-with-icon"
                onClick={() => addCondition(conditionInput)}
                disabled={!conditionInput.trim()}
              >
                <Plus size={16} />
                {t("crewHealth.add")}
              </button>
            </div>

            {remainingSuggestions.length > 0 && (
              <div className="sb-health-suggestions">
                <span className="sb-inventory-hint">{t("crewHealth.common")}</span>
                {remainingSuggestions.map((condition) => (
                  <button
                    key={condition}
                    type="button"
                    className="sb-chip"
                    onClick={() => addCondition(condition)}
                  >
                    <Plus size={12} aria-hidden="true" />
                    {t(`crewHealth.conditions.${condition}`, { defaultValue: condition })}
                  </button>
                ))}
              </div>
            )}

            {profile.medicalConditions.length === 0 ? (
              <p className="sb-inventory-hint sb-health-empty">
                {t("crewHealth.noConditions")}
              </p>
            ) : (
              <ul className="sb-health-conditions" aria-label={t("crewHealth.medicalConditions")}>
                {profile.medicalConditions.map((condition) => (
                  <li key={condition} className="sb-chip sb-chip-selected">
                    {t(`crewHealth.conditions.${condition}`, { defaultValue: condition })}
                    <button
                      type="button"
                      onClick={() => removeCondition(condition)}
                      aria-label={t("crewHealth.remove", { name: condition })}
                    >
                      <X size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <label className="sb-inventory-field sb-health-notes">
              <span>{t("crewHealth.medicalNotes")}</span>
              <textarea
                name="medicalNotes"
                value={profile.medicalNotes}
                onChange={handleChange}
                placeholder={t("crewHealth.notesPlaceholder")}
                rows={3}
                maxLength={2000}
              />
            </label>

            <div className="sb-inventory-form-actions">
              <button
                type="submit"
                disabled={saving}
                className="sb-inventory-submit sb-button-with-icon"
              >
                {saving ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    {t("crewHealth.saving")}
                  </>
                ) : (
                  <>
                    <Save size={16} />
                    {t("crewHealth.save")}
                  </>
                )}
              </button>
            </div>
          </section>

        </form>
      )}


      {/* ================= ALLERGIES & PREFERENCES ================= */}

      {/* Moved here from the Nutrition section. These save
          immediately, separately from the form above. */}
      <h2 className="sb-health-section-title">{t("crewHealth.allergiesTitle")}</h2>

      <DietaryRestrictions
        user={user}
        embedded
        onChange={handleRestrictionsChange}
        derived={(summary?.restrictions || []).filter((item) => item.fromCondition)}
      />

    </div>
  );
}
