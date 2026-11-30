/*
===========================================================
 SPACEBYTE - SHARED MISSION STATE
 File: frontend/src/useMission.jsx

 Loads the crew's missions and shares the SELECTED mission
 with every page through React context, so a change on the
 Missions page shows up on the Dashboard clock and in the
 Meal Planner immediately.

 SELECTION:
 The selected mission is remembered in this browser. When
 nothing is remembered, the mission running today is picked,
 otherwise the most recent one.

 USAGE:
   <MissionProvider user={user}> ...app... </MissionProvider>
   const { missions, mission, selectMission, ... } = useMission();
===========================================================
*/

import { createContext, useCallback, useContext, useEffect, useState } from "react";

import { apiRequest } from "./api";
import { CREW } from "./spacebyteConfig";

const STORAGE_KEY = "spacebyte-selected-mission";

// Shown when no mission exists yet.
const FALLBACK = {
  id: null,
  name: "No mission yet",
  startDate: String(CREW.missionStart).slice(0, 10),
  endDate: null,
  events: [],
};

const MissionContext = createContext(null);

function readStoredId() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function storeId(id) {
  try {
    if (id) localStorage.setItem(STORAGE_KEY, id);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be unavailable (private mode); selection
    // then lasts only for this visit.
  }
}

// Pick the mission to show when nothing valid is remembered.
function defaultMissionId(missions) {
  const today = new Date().toISOString().slice(0, 10);

  const running = missions.find(
    (mission) =>
      mission.startDate <= today && (!mission.endDate || mission.endDate >= today)
  );

  // missions arrive newest start date first.
  return (running || missions[0] || {}).id || null;
}

export function MissionProvider({ user, children }) {
  const [missions, setMissions] = useState([]);
  const [mission, setMission] = useState(FALLBACK);
  const [eventTypes, setEventTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const call = useCallback(
    async (path, options) => {
      const token = await user.getIdToken();
      const result = await apiRequest(`/missions${path}`, token, options);

      if (result?.eventTypes) setEventTypes(result.eventTypes);

      return result;
    },
    [user]
  );

  // Show one mission and remember the choice.
  const openMission = useCallback(
    async (id) => {
      if (!id) {
        setMission(FALLBACK);
        storeId(null);
        return;
      }

      const result = await call(`/${encodeURIComponent(id)}`);
      setMission(result.mission);
      storeId(id);
    },
    [call]
  );

  // Reload the list; keep the current selection if it exists.
  const refreshList = useCallback(
    async (preferredId) => {
      const result = await call("");
      const list = result.missions || [];

      setMissions(list);

      const wanted = preferredId ?? readStoredId();
      const id = list.some((item) => item.id === wanted) ? wanted : defaultMissionId(list);

      await openMission(id);
    },
    [call, openMission]
  );

  useEffect(() => {
    if (!user) return;

    refreshList()
      .then(() => setError(""))
      .catch((err) => {
        console.error("Load missions error:", err);
        setError(err.message || "Unable to load missions.");
      })
      .finally(() => setLoading(false));
  }, [user, refreshList]);

  // Keep the list summary in step with the open mission.
  const applyMission = useCallback((updated) => {
    setMission(updated);
    setMissions((list) =>
      list.map((item) =>
        item.id === updated.id
          ? {
              id: updated.id,
              name: updated.name,
              startDate: updated.startDate,
              endDate: updated.endDate,
              eventCount: updated.events.length,
            }
          : item
      )
    );
    return updated;
  }, []);

  const selectMission = useCallback((id) => openMission(id), [openMission]);

  const createMission = useCallback(
    async (plan) => {
      const result = await call("", { method: "POST", body: JSON.stringify(plan) });
      await refreshList(result.mission.id);
      return result.mission;
    },
    [call, refreshList]
  );

  const deleteMission = useCallback(
    async (id) => {
      await call(`/${encodeURIComponent(id)}`, { method: "DELETE" });
      storeId(null);
      await refreshList(null);
    },
    [call, refreshList]
  );

  const savePlan = useCallback(
    async (plan) => {
      const result = await call(`/${encodeURIComponent(mission.id)}/plan`, {
        method: "PUT",
        body: JSON.stringify(plan),
      });
      return applyMission(result.mission);
    },
    [call, mission.id, applyMission]
  );

  const addEvent = useCallback(
    async (event) => {
      const result = await call(`/${encodeURIComponent(mission.id)}/events`, {
        method: "POST",
        body: JSON.stringify(event),
      });
      return applyMission(result.mission);
    },
    [call, mission.id, applyMission]
  );

  const removeEvent = useCallback(
    async (eventId) => {
      const result = await call(
        `/${encodeURIComponent(mission.id)}/events/${encodeURIComponent(eventId)}`,
        { method: "DELETE" }
      );
      return applyMission(result.mission);
    },
    [call, mission.id, applyMission]
  );

  return (
    <MissionContext.Provider
      value={{
        missions,
        mission,
        eventTypes,
        loading,
        error,
        selectMission,
        createMission,
        deleteMission,
        savePlan,
        addEvent,
        removeEvent,
      }}
    >
      {children}
    </MissionContext.Provider>
  );
}

// Read the shared mission state. Outside a provider, returns
// the fallback so components still render.
export function useMission() {
  return (
    useContext(MissionContext) || {
      missions: [],
      mission: FALLBACK,
      eventTypes: [],
      loading: false,
      error: "",
      selectMission: async () => {},
      createMission: async () => FALLBACK,
      deleteMission: async () => {},
      savePlan: async () => FALLBACK,
      addEvent: async () => FALLBACK,
      removeEvent: async () => FALLBACK,
    }
  );
}

// Next event after now, or undefined.
export function nextEventOf(mission, now = Date.now()) {
  return [...(mission.events || [])]
    .filter((event) => Date.parse(event.date) > now)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
}
