/*
===========================================================
 SPACEBYTE - MISSION ROUTES
 File: backend/src/routes/missionRoutes.js

 PURPOSE:
 Store the crew's missions, shared by everyone. Each mission
 has two parts that are saved separately:

 1. MISSION PLAN   name, start date, end date (UTC)
 2. EVENT SCHEDULE crew handovers, resupply vehicles,
                   refueling, EVAs, undocking, other.
                   Events can be added before, during, or
                   after the mission.

 FIRESTORE:
 missions/{missionId}  { name, startDate, endDate, events[] }

 ENDPOINTS (login required):
 GET    /missions                         list all missions
 POST   /missions                         create a mission
 GET    /missions/:id                     one mission
 PUT    /missions/:id/plan                update name and dates
 DELETE /missions/:id                     delete a mission
 POST   /missions/:id/events              add one event
 DELETE /missions/:id/events/:eventId     remove one event
===========================================================
*/

const express = require("express");
const { db, admin } = require("../config/firebase");
const verifyToken = require("../middleware/authMiddleware");

const router = express.Router();

router.use(verifyToken);

const MISSIONS = db.collection("missions");

// Event types offered on the Missions page.
const EVENT_TYPES = [
  "Crew handover",
  "Resupply vehicle",
  "Refueling",
  "EVA",
  "Undocking",
  "Other",
];

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;


// ===========================================================
// HELPERS
// ===========================================================

// "YYYY-MM-DD" (plan dates) or a full ISO date-time (events).
// Returns the normalized string, or null when invalid.
function readDate(value, { dateOnly = false } = {}) {
  if (!value) return null;

  const text = String(value).trim();

  if (dateOnly) {
    return DATE_ONLY.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`))
      ? text
      : null;
  }

  const time = Date.parse(text);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

// Validate { name, startDate, endDate }.
// Returns { plan } or { error }.
function readPlan(body = {}) {
  const name = String(body.name || "").trim().slice(0, 80);
  const startDate = readDate(body.startDate, { dateOnly: true });
  const endDate = body.endDate ? readDate(body.endDate, { dateOnly: true }) : null;

  if (!name) return { error: "Please enter a mission name." };
  if (!startDate) return { error: "Please enter a valid mission start date." };
  if (body.endDate && !endDate) return { error: "Please enter a valid mission end date." };
  if (endDate && endDate < startDate) return { error: "The end date must be after the start date." };

  return { plan: { name, startDate, endDate } };
}

// Firestore document -> mission object for the frontend.
function toMission(doc) {
  const { updatedAt, createdAt, updatedBy, ...data } = doc.data();

  return {
    id: doc.id,
    name: data.name || "Untitled mission",
    startDate: data.startDate || null,
    endDate: data.endDate || null,
    events: Array.isArray(data.events) ? data.events : [],
  };
}

async function getMissionDoc(id) {
  const doc = await MISSIONS.doc(String(id)).get();
  return doc.exists ? doc : null;
}

// Save changes and return the updated mission.
async function updateMission(id, changes, uid) {
  if (changes.events) {
    // Keep the schedule in date order.
    changes.events = [...changes.events].sort((a, b) => a.date.localeCompare(b.date));
  }

  const ref = MISSIONS.doc(String(id));

  await ref.update({
    ...changes,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedBy: uid,
  });

  return toMission(await ref.get());
}

// Wrap an async route so errors return a clear 500.
function handle(label, fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      console.error(`${label} error:`, error);
      res.status(500).json({ message: `Unable to ${label.toLowerCase()}.` });
    }
  };
}


// ===========================================================
// MISSIONS
// ===========================================================

// GET /missions -> { missions: [...summaries], eventTypes }
router.get("/", handle("Load missions", async (req, res) => {
  const snapshot = await MISSIONS.get();

  const missions = snapshot.docs
    .map(toMission)
    .map(({ events, ...mission }) => ({ ...mission, eventCount: events.length }))
    .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));

  res.status(200).json({ missions, eventTypes: EVENT_TYPES });
}));

// POST /missions  body: { name, startDate, endDate }
router.post("/", handle("Create mission", async (req, res) => {
  const { plan, error } = readPlan(req.body);

  if (error) return res.status(400).json({ message: error });

  const ref = await MISSIONS.add({
    ...plan,
    events: [],
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedBy: req.user.uid,
  });

  res.status(201).json({ mission: toMission(await ref.get()), eventTypes: EVENT_TYPES });
}));

// GET /missions/:id
router.get("/:id", handle("Load mission", async (req, res) => {
  const doc = await getMissionDoc(req.params.id);

  if (!doc) return res.status(404).json({ message: "Mission not found." });

  res.status(200).json({ mission: toMission(doc), eventTypes: EVENT_TYPES });
}));

// PUT /missions/:id/plan  body: { name, startDate, endDate }
router.put("/:id/plan", handle("Save mission plan", async (req, res) => {
  if (!(await getMissionDoc(req.params.id))) {
    return res.status(404).json({ message: "Mission not found." });
  }

  const { plan, error } = readPlan(req.body);

  if (error) return res.status(400).json({ message: error });

  res.status(200).json({
    mission: await updateMission(req.params.id, plan, req.user.uid),
    eventTypes: EVENT_TYPES,
  });
}));

// DELETE /missions/:id
router.delete("/:id", handle("Delete mission", async (req, res) => {
  if (!(await getMissionDoc(req.params.id))) {
    return res.status(404).json({ message: "Mission not found." });
  }

  await MISSIONS.doc(String(req.params.id)).delete();

  res.status(200).json({ deleted: req.params.id });
}));


// ===========================================================
// EVENT SCHEDULE
// ===========================================================

// POST /missions/:id/events  body: { type, title, date, notes }
router.post("/:id/events", handle("Add mission event", async (req, res) => {
  const doc = await getMissionDoc(req.params.id);

  if (!doc) return res.status(404).json({ message: "Mission not found." });

  const body = req.body || {};
  const date = readDate(body.date);
  const type = EVENT_TYPES.includes(body.type) ? body.type : "Other";

  if (!date) return res.status(400).json({ message: "Please enter a valid event date." });

  const { events } = toMission(doc);

  if (events.length >= 200) {
    return res.status(400).json({ message: "The schedule is full (200 events)." });
  }

  const event = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    title: String(body.title || type).trim().slice(0, 100) || type,
    date,
    notes: String(body.notes || "").trim().slice(0, 500),
  };

  res.status(200).json({
    mission: await updateMission(req.params.id, { events: [...events, event] }, req.user.uid),
    eventTypes: EVENT_TYPES,
  });
}));

// DELETE /missions/:id/events/:eventId
router.delete("/:id/events/:eventId", handle("Remove mission event", async (req, res) => {
  const doc = await getMissionDoc(req.params.id);

  if (!doc) return res.status(404).json({ message: "Mission not found." });

  const { events } = toMission(doc);
  const remaining = events.filter((event) => event.id !== req.params.eventId);

  if (remaining.length === events.length) {
    return res.status(404).json({ message: "Event not found." });
  }

  res.status(200).json({
    mission: await updateMission(req.params.id, { events: remaining }, req.user.uid),
    eventTypes: EVENT_TYPES,
  });
}));

module.exports = router;
