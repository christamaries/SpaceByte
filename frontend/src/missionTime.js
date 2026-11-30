/*
===========================================================
 SPACEBYTE - MISSION TIME HELPERS
 File: frontend/src/missionTime.js

 Shared by the GMT mission clock, the Missions page, the
 Dashboard, and the Meal Planner's mission week.

 All mission dates are GMT (UTC), as on the ISS.
===========================================================
*/

import { CREW } from "./spacebyteConfig";

export const DAY_MS = 24 * 60 * 60 * 1000;

// "2026-08-10" -> milliseconds at 00:00 GMT, or NaN.
export function gmtDateToTime(dateText) {
  if (!dateText) return NaN;

  return Date.parse(
    /^\d{4}-\d{2}-\d{2}$/.test(dateText) ? `${dateText}T00:00:00Z` : dateText
  );
}

// Raw mission day: 1 on the start day, 0 the day before,
// negative before that. Returns null if the date is invalid.
export function missionDayOffset(date = new Date(), startDate = CREW.missionStart) {
  const start = gmtDateToTime(startDate);

  if (!Number.isFinite(start)) return null;

  return Math.floor((date.getTime() - start) / DAY_MS) + 1;
}

// Mission day number (day 1 = the start day). Uses the saved
// mission start, or CREW.missionStart when none is given.
// Returns null if the start date is invalid. Before the
// mission starts this is 1; use daysUntilStart to tell.
export function missionDay(date = new Date(), startDate = CREW.missionStart) {
  const day = missionDayOffset(date, startDate);
  return day === null ? null : Math.max(1, day);
}

// Whole days until the mission starts (0 once it has started).
export function daysUntilStart(date = new Date(), startDate = CREW.missionStart) {
  const start = gmtDateToTime(startDate);

  if (!Number.isFinite(start)) return 0;

  return Math.max(0, Math.ceil((start - date.getTime()) / DAY_MS));
}

// Day of the year in GMT (1 to 366), as written on ISS timelines.
export function gmtDayOfYear(date = new Date()) {
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1);
  return Math.floor((date.getTime() - startOfYear) / DAY_MS) + 1;
}

function pad(value, length = 2) {
  return String(value).padStart(length, "0");
}

// "333/14:05:22" — GMT day-of-year / time.
export function formatGmt(date = new Date(), { seconds = true } = {}) {
  return (
    `${pad(gmtDayOfYear(date), 3)}/` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}` +
    (seconds ? `:${pad(date.getUTCSeconds())}` : "")
  );
}

// Countdown text such as "3d 04:12" or "04:12:30".
export function formatCountdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  return days > 0
    ? `${days}d ${pad(hours)}:${pad(minutes)}`
    : `${pad(hours)}:${pad(minutes)}:${pad(secs)}`;
}
