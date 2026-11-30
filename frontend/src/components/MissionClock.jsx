/*
===========================================================
 SPACEBYTE - GMT MISSION CLOCK
 File: frontend/src/components/MissionClock.jsx

 The ISS runs on GMT (UTC). Crew timelines write the time
 as day-of-year / hours:minutes:seconds, for example:

   GMT 333/14:05:22

 PROPS:
 startDate  Mission start "YYYY-MM-DD" (from the Missions
            page). Falls back to CREW.missionStart.
 nextEvent  Optional { title, date } shown as a countdown.
 large      Bigger version for the Missions page.
===========================================================
*/

import { useEffect, useState } from "react";

import { daysUntilStart, formatCountdown, formatGmt, missionDay } from "../missionTime";

export default function MissionClock({ startDate, endDate, nextEvent, large = false }) {
  const [now, setNow] = useState(() => new Date());

  // Tick once a second.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const gmt = formatGmt(now);
  const day = missionDay(now, startDate || undefined);

  // Total mission length in days, when an end date is set.
  const totalDays = endDate ? missionDay(new Date(`${endDate}T00:00:00Z`), startDate) : null;
  const untilNext = nextEvent ? Date.parse(nextEvent.date) - now.getTime() : null;

  return (
    <div
      className={`sb-mission-clock${large ? " large" : ""}`}
      role="timer"
      aria-label={`GMT ${gmt}`}
    >
      <div>
        <small>GMT</small>
        <strong>{gmt}</strong>
      </div>

      {/* Before the start date, count down to launch. */}
      {daysUntilStart(now, startDate || undefined) > 0 ? (
        <div>
          <small>MISSION STARTS IN</small>
          <strong>{daysUntilStart(now, startDate || undefined)} days</strong>
        </div>
      ) : day !== null && (
        <div>
          <small>MISSION DAY</small>
          <strong>
            {day}
            {totalDays ? <em> / {totalDays}</em> : null}
          </strong>
        </div>
      )}

      {nextEvent && untilNext > 0 && (
        <div>
          <small>{nextEvent.title.toUpperCase()} IN</small>
          <strong>{formatCountdown(untilNext)}</strong>
        </div>
      )}
    </div>
  );
}
