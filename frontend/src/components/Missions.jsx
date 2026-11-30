/*
===========================================================
 SPACEBYTE - MISSIONS
 File: frontend/src/components/Missions.jsx

 PURPOSE:
 1. Live GMT mission clock and mission day.
 2. Mission progress: day X of Y, days remaining.
 3. MISSION PLAN: name, start and end dates (GMT).
    Saved with its own button.
 4. EVENT SCHEDULE: crew handovers, resupply vehicles,
    refueling, EVAs, undocking, and other milestones.
    Each event is saved as soon as it is added or removed,
    so events can be added before, during, or after the
    mission without touching the plan.
 5. Food check: do current supplies last until the next
    resupply vehicle?

 DATA:
 Shared mission state from useMission.jsx
 (GET /missions/current, PUT /plan, POST/DELETE /events).
 GET /dashboard for food-supply days.
===========================================================
*/

import { useEffect, useMemo, useState } from "react";

import {
  Rocket,
  CalendarClock,
  CalendarPlus,
  Plus,
  Trash2,
  Save,
  Loader2,
  AlertTriangle,
  Package,
} from "lucide-react";

import { apiRequest } from "../api";

import { nextEventOf, useMission } from "../useMission";

import {
  DAY_MS,
  formatCountdown,
  formatGmt,
  daysUntilStart,
  gmtDateToTime,
  missionDay,
} from "../missionTime";

import MissionClock from "./MissionClock";

import "../spacebyte-ui.css";


// Colors for each event type (match the app palette).
const EVENT_COLORS = {
  "Crew handover": "#b7a0ff",
  "Resupply vehicle": "#20d0a7",
  Refueling: "#ffd166",
  EVA: "#83cfff",
  Undocking: "#fa69aa",
  Other: "#8b91bd",
};

const EMPTY_EVENT = {
  type: "Resupply vehicle",
  title: "",
  date: "",
  time: "12:00",
  notes: "",
};


// Save result shown under a button.
function StatusLine({ status }) {
  if (!status) return null;

  return (
    <p
      role={status.kind === "error" ? "alert" : "status"}
      className={`sb-inventory-message sb-mission-status ${
        status.kind === "error" ? "sb-inventory-error" : "sb-inventory-success"
      }`}
    >
      {status.text}
    </p>
  );
}


// =========================================================
// MISSION SWITCHER
// =========================================================

// Choose which mission to view, create a new one, or delete
// the selected one.
function MissionSwitcher({ startOpen = false }) {
  const { missions, mission, selectMission, createMission, deleteMission } = useMission();

  const [creating, setCreating] = useState(startOpen);
  const [form, setForm] = useState({ name: "", startDate: "", endDate: "" });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);

  async function run(action, okText) {
    setBusy(true);
    setStatus(null);

    try {
      await action();
      if (okText) setStatus({ kind: "ok", text: okText });
    } catch (err) {
      console.error("Mission switcher error:", err);
      setStatus({ kind: "error", text: err.message || "Something went wrong." });
    } finally {
      setBusy(false);
    }
  }

  function handleCreate(event) {
    event.preventDefault();

    run(async () => {
      await createMission({
        name: form.name.trim(),
        startDate: form.startDate,
        endDate: form.endDate || null,
      });
      setForm({ name: "", startDate: "", endDate: "" });
      setCreating(false);
    }, "Mission created.");
  }

  // Delete confirmation dialog (same style as removing an
  // inventory item or dietary restriction).
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Close the dialog with Escape.
  useEffect(() => {
    if (!confirmingDelete) return undefined;

    function handleKeyDown(event) {
      if (event.key === "Escape") setConfirmingDelete(false);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmingDelete]);

  function handleDelete() {
    setConfirmingDelete(false);
    run(() => deleteMission(mission.id), "Mission deleted.");
  }

  return (
    <section className="sb-inventory-card sb-mission-switcher">
      <div className="sb-mission-switcher-row">
        {missions.length > 0 && (
          <label className="sb-inventory-field">
            <span>Viewing mission</span>
            <select
              value={mission.id || ""}
              onChange={(event) => run(() => selectMission(event.target.value))}
              disabled={busy}
            >
              {missions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.startDate}
                  {item.endDate ? ` to ${item.endDate}` : ""})
                </option>
              ))}
            </select>
          </label>
        )}

        <button
          type="button"
          className="sb-inventory-refresh sb-button-with-icon"
          onClick={() => setCreating((open) => !open)}
          disabled={busy}
        >
          <Plus size={16} /> New mission
        </button>

        {mission.id && (
          <button
            type="button"
            className="sb-inventory-refresh sb-button-with-icon sb-mission-delete"
            onClick={() => setConfirmingDelete(true)}
            disabled={busy}
          >
            <Trash2 size={16} /> Delete
          </button>
        )}
      </div>

      {creating && (
        <form className="sb-inventory-divider" onSubmit={handleCreate}>
          <div className="sb-inventory-form sb-inventory-form-three">
            <label className="sb-inventory-field">
              <span>Mission name *</span>
              <input
                type="text"
                value={form.name}
                maxLength={80}
                required
                placeholder="e.g. Expedition 75"
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </label>

            <label className="sb-inventory-field">
              <span>Start date (GMT) *</span>
              <input
                type="date"
                value={form.startDate}
                required
                onChange={(event) => setForm({ ...form, startDate: event.target.value })}
              />
            </label>

            <label className="sb-inventory-field">
              <span>End date (GMT)</span>
              <input
                type="date"
                value={form.endDate}
                min={form.startDate || undefined}
                onChange={(event) => setForm({ ...form, endDate: event.target.value })}
              />
            </label>
          </div>

          <div className="sb-inventory-form-actions sb-mission-add">
            <button type="submit" className="sb-inventory-submit sb-button-with-icon" disabled={busy}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
              Create mission
            </button>
          </div>
        </form>
      )}

      <StatusLine status={status} />

      {/* Confirmation dialog. Clicking the dimmed background
          or pressing Escape cancels. */}
      {confirmingDelete && (
        <div className="sb-modal-backdrop" onClick={() => setConfirmingDelete(false)}>
          <div
            className="sb-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-mission-title"
            onClick={(event) => event.stopPropagation()}
          >
            <span className="sb-modal-icon" aria-hidden="true">
              <Trash2 size={22} />
            </span>

            <h2 id="delete-mission-title">Delete mission?</h2>

            <p>
              <strong>{mission.name}</strong> and its event schedule will be
              permanently deleted for the whole crew. This can't be undone.
            </p>

            <div className="sb-modal-actions">
              <button
                type="button"
                className="sb-inventory-refresh"
                onClick={() => setConfirmingDelete(false)}
                autoFocus
              >
                Cancel
              </button>

              <button type="button" className="sb-modal-danger" onClick={handleDelete}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}


// Remount the page when another mission is selected, so
// unsaved edits from one mission never carry over.
export default function Missions(props) {
  const { mission } = useMission();

  return <MissionsPage key={mission.id || "none"} {...props} />;
}


function MissionsPage({ user }) {
  const {
    mission,
    eventTypes,
    loading,
    error: loadError,
    savePlan,
    addEvent,
    removeEvent,
  } = useMission();

  // Unsaved edits to the mission plan (null = no edits).
  const [planDraft, setPlanDraft] = useState(null);
  const [savingPlan, setSavingPlan] = useState(false);

  // New-event form.
  const [eventForm, setEventForm] = useState(EMPTY_EVENT);
  const [savingEvent, setSavingEvent] = useState(false);
  const [removingId, setRemovingId] = useState(null);

  // Result of the last save, shown under the button that
  // caused it: { kind: "ok" | "error", text }.
  const [planStatus, setPlanStatus] = useState(null);
  const [eventStatus, setEventStatus] = useState(null);

  // Food-supply days from the dashboard.
  const [foodDays, setFoodDays] = useState(null);

  // Re-render every second for the countdowns.
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadFoodDays() {
      try {
        const token = await user.getIdToken();
        const result = await apiRequest("/dashboard", token);

        if (!cancelled && Number.isFinite(Number(result?.stats?.foodDays))) {
          setFoodDays(Number(result.stats.foodDays));
        }
      } catch (err) {
        console.error("Load food days error:", err);
      }
    }

    if (user) loadFoodDays();

    return () => {
      cancelled = true;
    };
  }, [user]);


  // =========================================================
  // MISSION PROGRESS
  // =========================================================

  // The plan shown in the form: saved values plus any edits.
  const plan = planDraft || {
    name: mission.name,
    startDate: mission.startDate,
    endDate: mission.endDate,
  };

  // Progress uses the plan as shown in the form, so editing
  // a date updates the mission day immediately (preview).
  // It is stored for everyone once "Save plan" is clicked.
  const start = gmtDateToTime(plan.startDate);
  const end = gmtDateToTime(plan.endDate);

  const today = missionDay(new Date(now), plan.startDate);
  const startsIn = daysUntilStart(new Date(now), plan.startDate);
  const totalDays =
    Number.isFinite(start) && Number.isFinite(end)
      ? Math.round((end - start) / DAY_MS) + 1
      : null;

  // Before launch: full length remaining and 0% complete.
  const daysLeft = totalDays ? Math.max(0, startsIn > 0 ? totalDays : totalDays - today) : null;
  const percent = totalDays
    ? startsIn > 0
      ? 0
      : Math.min(100, Math.round((today / totalDays) * 100))
    : null;

  const events = useMemo(
    () => [...(mission.events || [])].sort((a, b) => a.date.localeCompare(b.date)),
    [mission.events]
  );

  const nextEvent = nextEventOf(mission, now);

  // Does the food on hand last until the next resupply?
  const nextResupply = events.find(
    (event) => event.type === "Resupply vehicle" && Date.parse(event.date) > now
  );
  const daysToResupply = nextResupply
    ? Math.ceil((Date.parse(nextResupply.date) - now) / DAY_MS)
    : null;

  const shortfall =
    foodDays !== null && daysToResupply !== null && foodDays < daysToResupply
      ? daysToResupply - foodDays
      : 0;


  // =========================================================
  // MISSION PLAN
  // =========================================================

  function editPlan(changes) {
    setPlanStatus(null);
    setPlanDraft({ ...plan, ...changes });
  }

  async function handleSavePlan() {
    setSavingPlan(true);
    setPlanStatus(null);

    try {
      await savePlan(plan);
      setPlanDraft(null);
      setPlanStatus({ kind: "ok", text: "Saved for the whole crew." });
    } catch (err) {
      console.error("Save mission plan error:", err);
      setPlanStatus({ kind: "error", text: err.message || "Unable to save the mission plan." });
    } finally {
      setSavingPlan(false);
    }
  }


  // =========================================================
  // EVENT SCHEDULE (saved immediately)
  // =========================================================

  async function handleAddEvent(event) {
    event.preventDefault();
    setEventStatus(null);

    if (!eventForm.date) {
      setEventStatus({ kind: "error", text: "Choose a date for the event." });
      return;
    }

    setSavingEvent(true);

    try {
      await addEvent({
        type: eventForm.type,
        title: eventForm.title.trim() || eventForm.type,
        date: new Date(`${eventForm.date}T${eventForm.time || "00:00"}:00Z`).toISOString(),
        notes: eventForm.notes.trim(),
      });

      setEventForm({ ...EMPTY_EVENT, type: eventForm.type });
      setEventStatus({ kind: "ok", text: "Added to the timeline." });
    } catch (err) {
      console.error("Add mission event error:", err);
      setEventStatus({ kind: "error", text: err.message || "Unable to add the event." });
    } finally {
      setSavingEvent(false);
    }
  }

  async function handleRemoveEvent(id) {
    setEventStatus(null);
    setRemovingId(id);

    try {
      await removeEvent(id);
    } catch (err) {
      console.error("Remove mission event error:", err);
      setEventStatus({ kind: "error", text: err.message || "Unable to remove the event." });
    } finally {
      setRemovingId(null);
    }
  }


  // =========================================================
  // PAGE UI
  // =========================================================

  if (loading) {
    return (
      <div className="sb-inventory-page">
        <p className="sb-inventory-hint sb-button-with-icon">
          <Loader2 size={16} className="animate-spin" /> Loading mission...
        </p>
      </div>
    );
  }

  // No missions yet: only offer to create one.
  if (!mission.id) {
    return (
      <div className="sb-inventory-page">
        <header className="sb-inventory-header">
          <div>
            <p className="sb-inventory-eyebrow">MISSION</p>
            <h1>Missions</h1>
            <p className="sb-inventory-subtitle">Create a mission to start the clock.</p>
          </div>

          <MissionClock />
        </header>

        {loadError && (
          <p role="alert" className="sb-inventory-message sb-inventory-error">
            Could not load missions: {loadError}
          </p>
        )}

        <MissionSwitcher startOpen />
      </div>
    );
  }

  return (
    <div className="sb-inventory-page">

      {/* ================= HEADER + CLOCK ================= */}

      <header className="sb-inventory-header">
        <div>
          <p className="sb-inventory-eyebrow">MISSION</p>
          <h1>{plan.name}</h1>
          <p className="sb-inventory-subtitle">
            {plan.startDate}
            {plan.endDate ? ` to ${plan.endDate}` : ""} (GMT)
            {planDraft && <span className="sb-unsaved-tag">Unsaved</span>}
          </p>
        </div>

        <MissionClock
          startDate={plan.startDate}
          endDate={plan.endDate}
          nextEvent={nextEvent}
          large
        />
      </header>

      {loadError && (
        <p role="alert" className="sb-inventory-message sb-inventory-error">
          Could not load missions: {loadError}
        </p>
      )}

      {/* ================= MISSION SWITCHER ================= */}

      <MissionSwitcher />


      {/* ================= PROGRESS ================= */}

      <div className="sb-stats sb-stats-four">
        <div className="sb-stat">
          <span className="sb-stat-icon mint" aria-hidden="true">
            <Rocket />
          </span>
          <div>
            <small>{startsIn > 0 ? "MISSION STARTS IN" : "MISSION DAY"}</small>
            <strong>
              {startsIn > 0 ? (
                <>
                  {startsIn} <em>days</em>
                </>
              ) : (
                <>
                  {today ?? "—"} {totalDays ? <em>of {totalDays}</em> : null}
                </>
              )}
            </strong>
          </div>
        </div>

        <div className="sb-stat">
          <span className="sb-stat-icon blue" aria-hidden="true">
            <CalendarClock />
          </span>
          <div>
            <small>DAYS REMAINING</small>
            <strong>{daysLeft ?? "—"}</strong>
          </div>
        </div>

        <div className="sb-stat">
          <span className="sb-stat-icon yellow" aria-hidden="true">
            <Package />
          </span>
          <div>
            <small>FOOD ON HAND</small>
            <strong>
              {foodDays ?? "—"} <em>days</em>
            </strong>
          </div>
        </div>

        <div className="sb-stat">
          <span className="sb-stat-icon pink" aria-hidden="true">
            <CalendarClock />
          </span>
          <div>
            <small>NEXT RESUPPLY</small>
            <strong>
              {daysToResupply ?? "—"} {daysToResupply !== null && <em>days</em>}
            </strong>
          </div>
        </div>
      </div>

      {percent !== null && (
        <div className="sb-mission-progress" aria-label={`${percent}% of mission complete`}>
          <i style={{ width: `${percent}%` }} />
          {events.map((event) => {
            const at = Date.parse(event.date);
            const position = ((at - start) / (end - start + DAY_MS)) * 100;

            if (!Number.isFinite(position) || position < 0 || position > 100) return null;

            return (
              <span
                key={event.id}
                className="sb-mission-marker"
                style={{ left: `${position}%`, "--event": EVENT_COLORS[event.type] }}
                title={`${event.title} · GMT ${formatGmt(new Date(at), { seconds: false })}`}
              />
            );
          })}
        </div>
      )}

      {shortfall > 0 && (
        <p className="sb-inline-warning sb-mission-warning">
          <AlertTriangle size={14} aria-hidden="true" /> Food on hand runs out{" "}
          {shortfall} day{shortfall === 1 ? "" : "s"} before {nextResupply.title}.
        </p>
      )}


      <div className="sb-mission-layout">

        {/* ================= MISSION PLAN ================= */}

        <section className="sb-inventory-card">
          <div className="sb-inventory-section-heading">
            <div>
              <h2>Mission Plan</h2>
              <p>Name and duration (GMT).</p>
            </div>

            <Rocket color="#b7a0ff" size={22} aria-hidden="true" />
          </div>

          <div className="sb-inventory-form">
            <label className="sb-inventory-field sb-mission-wide">
              <span>Mission name</span>
              <input
                type="text"
                value={plan.name}
                maxLength={80}
                onChange={(event) => editPlan({ name: event.target.value })}
              />
            </label>

            <label className="sb-inventory-field">
              <span>Start date</span>
              <input
                type="date"
                value={plan.startDate || ""}
                onChange={(event) => editPlan({ startDate: event.target.value })}
              />
            </label>

            <label className="sb-inventory-field">
              <span>End date</span>
              <input
                type="date"
                value={plan.endDate || ""}
                min={plan.startDate || undefined}
                onChange={(event) => editPlan({ endDate: event.target.value || null })}
              />
            </label>
          </div>

          <div className="sb-inventory-divider sb-mission-save">
            <button
              type="button"
              className="sb-inventory-submit sb-button-with-icon"
              onClick={handleSavePlan}
              disabled={savingPlan || !planDraft}
            >
              {savingPlan ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              {savingPlan ? "Saving..." : "Save plan"}
            </button>

            {planDraft && (
              <button
                type="button"
                className="sb-link"
                onClick={() => setPlanDraft(null)}
                disabled={savingPlan}
              >
                Discard changes
              </button>
            )}
          </div>

          {planDraft && !planStatus && (
            <p className="sb-inventory-hint">Previewing. Click Save plan to keep it.</p>
          )}

          <StatusLine status={planStatus} />
        </section>


        {/* ================= ADD EVENT ================= */}

        <section className="sb-inventory-card">
          <div className="sb-inventory-section-heading">
            <div>
              <h2>Event Schedule</h2>
              <p>Add events any time. Times are GMT.</p>
            </div>

            <CalendarPlus color="#b7a0ff" size={22} aria-hidden="true" />
          </div>

          <form onSubmit={handleAddEvent}>
            <div className="sb-inventory-form">
              <label className="sb-inventory-field">
                <span>Type</span>
                <select
                  value={eventForm.type}
                  onChange={(event) => setEventForm({ ...eventForm, type: event.target.value })}
                >
                  {(eventTypes.length ? eventTypes : Object.keys(EVENT_COLORS)).map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </label>

              <label className="sb-inventory-field">
                <span>Title</span>
                <input
                  type="text"
                  value={eventForm.title}
                  maxLength={100}
                  placeholder="e.g. Cargo Dragon CRS-35"
                  onChange={(event) => setEventForm({ ...eventForm, title: event.target.value })}
                />
              </label>

              <label className="sb-inventory-field">
                <span>Date</span>
                <input
                  type="date"
                  value={eventForm.date}
                  onChange={(event) => setEventForm({ ...eventForm, date: event.target.value })}
                />
              </label>

              <label className="sb-inventory-field">
                <span>Time (GMT)</span>
                <input
                  type="time"
                  value={eventForm.time}
                  onChange={(event) => setEventForm({ ...eventForm, time: event.target.value })}
                />
              </label>

              <label className="sb-inventory-field sb-mission-wide">
                <span>Notes</span>
                <input
                  type="text"
                  value={eventForm.notes}
                  maxLength={500}
                  placeholder="Optional"
                  onChange={(event) => setEventForm({ ...eventForm, notes: event.target.value })}
                />
              </label>
            </div>

            <div className="sb-inventory-form-actions sb-mission-add">
              <button
                type="submit"
                className="sb-inventory-submit sb-button-with-icon"
                disabled={savingEvent}
              >
                {savingEvent ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                {savingEvent ? "Adding..." : "Add event"}
              </button>
            </div>

            <StatusLine status={eventStatus} />
          </form>
        </section>
      </div>


      {/* ================= TIMELINE ================= */}

      <section className="sb-inventory-card">
        <div className="sb-inventory-section-heading">
          <div>
            <h2>Timeline</h2>
          </div>
        </div>

        {events.length === 0 ? (
          <p className="sb-inventory-hint">No events scheduled.</p>
        ) : (
          <ol className="sb-mission-timeline">
            {events.map((event) => {
              const at = Date.parse(event.date);
              const past = at <= now;

              return (
                <li
                  key={event.id}
                  className={past ? "past" : ""}
                  style={{ "--event": EVENT_COLORS[event.type] || EVENT_COLORS.Other }}
                >
                  <span className="sb-mission-dot" aria-hidden="true" />

                  <div className="sb-mission-event">
                    <div>
                      <strong>{event.title}</strong>
                      <small>
                        {event.type} · GMT {formatGmt(new Date(at), { seconds: false })}
                        {" "}· Day {missionDay(new Date(at), plan.startDate)}
                      </small>
                      {event.notes && <p>{event.notes}</p>}
                    </div>

                    <span className="sb-mission-countdown">
                      {past ? "Done" : `T−${formatCountdown(at - now)}`}
                    </span>

                    <button
                      type="button"
                      className="sb-inventory-remove"
                      onClick={() => handleRemoveEvent(event.id)}
                      disabled={removingId === event.id}
                      aria-label={`Remove ${event.title}`}
                    >
                      {removingId === event.id ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <Trash2 size={15} />
                      )}
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
