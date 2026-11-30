/*
===========================================================
 SPACEBYTE - AGENCY GLOBE
 File: frontend/src/components/AgencyGlobe.jsx

 PURPOSE:
 Interactive globe for the Multi-Agency page. Partner
 agencies orbit Earth (the same artwork as the landing
 page). The selected agency swings to the front.

 HOW TO USE IT:
 - Click an agency to open its catalog.
 - Scroll the mouse wheel over the globe, drag/swipe
   sideways, use the arrow buttons, or press the Left and
   Right arrow keys to move to the next agency.
 - Click Earth to show every agency's catalog.
===========================================================
*/

import { useEffect, useRef, useState } from "react";

import { ChevronLeft, ChevronRight } from "lucide-react";

import { useTranslation } from "react-i18next";

import earth from "../assets/earth.png";

import AgencyLogo, { getAgencyLogo } from "./AgencyLogo";


// Orbit size as a percentage of the globe area.
const ORBIT_RX = 44;
const ORBIT_RY = 17;

// Minimum time between wheel steps, so one flick of the
// wheel moves one agency rather than several.
const WHEEL_DELAY_MS = 380;

// Horizontal drag distance (px) that counts as a swipe.
const SWIPE_DISTANCE = 40;


// Shortest signed difference between two angles (degrees).
function angleDelta(from, to) {
  return ((((to - from) % 360) + 540) % 360) - 180;
}


export default function AgencyGlobe({
  agencies,
  selectedId,
  onSelect,
  counts = {},
}) {
  const { t } = useTranslation();
  const step = 360 / agencies.length;

  const selectedIndex = agencies.findIndex((agency) => agency.id === selectedId);

  // The agency currently at the front of the orbit.
  // "All agencies" leaves the last one in front.
  const [frontIndex, setFrontIndex] = useState(Math.max(selectedIndex, 0));

  if (selectedIndex !== -1 && selectedIndex !== frontIndex) {
    setFrontIndex(selectedIndex);
  }

  // Rotation that brings the front agency to the front.
  const targetRotation = -frontIndex * step;

  // Rotation currently drawn on screen, animated toward the target.
  const [rotation, setRotation] = useState(targetRotation);
  const rotationRef = useRef(targetRotation);

  const globeRef = useRef(null);
  const lastWheelRef = useRef(0);
  const dragStartRef = useRef(null);


  // =========================================================
  // ANIMATE THE ORBIT
  // =========================================================

  useEffect(() => {
    const reduceMotion =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const start = rotationRef.current;
    const distance = angleDelta(start, targetRotation);

    if (reduceMotion || Math.abs(distance) < 0.5) {
      rotationRef.current = start + distance;
      setRotation(rotationRef.current);
      return undefined;
    }

    const duration = 650;
    const startTime = performance.now();
    let frame;

    function tick(now) {
      const t = Math.min(1, (now - startTime) / duration);

      // Ease-out cubic.
      const eased = 1 - Math.pow(1 - t, 3);

      rotationRef.current = start + distance * eased;
      setRotation(rotationRef.current);

      if (t < 1) frame = requestAnimationFrame(tick);
    }

    frame = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(frame);
  }, [targetRotation]);


  // =========================================================
  // NAVIGATION
  // =========================================================

  // Move by +1 / -1 agencies. From "All", start at the front one.
  function move(direction) {
    const from = selectedIndex === -1 ? frontIndex - direction : selectedIndex;
    const next = (from + direction + agencies.length) % agencies.length;

    onSelect(agencies[next].id);
  }

  // Keep the latest move() for the wheel listener below.
  const moveRef = useRef(move);

  useEffect(() => {
    moveRef.current = move;
  });

  // The wheel listener must be non-passive so the page does
  // not scroll while the globe is being rotated.
  useEffect(() => {
    const element = globeRef.current;
    if (!element) return undefined;

    function handleWheel(event) {
      const amount =
        Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;

      if (Math.abs(amount) < 4) return;

      event.preventDefault();

      const now = Date.now();
      if (now - lastWheelRef.current < WHEEL_DELAY_MS) return;

      lastWheelRef.current = now;
      moveRef.current(amount > 0 ? 1 : -1);
    }

    element.addEventListener("wheel", handleWheel, { passive: false });

    return () => element.removeEventListener("wheel", handleWheel);
  }, []);

  function handleKeyDown(event) {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Escape") {
      onSelect("ALL");
    }
  }

  // Swipe / drag sideways to rotate.
  function handlePointerDown(event) {
    dragStartRef.current = event.clientX;
  }

  function handlePointerUp(event) {
    if (dragStartRef.current === null) return;

    const distance = event.clientX - dragStartRef.current;
    dragStartRef.current = null;

    if (Math.abs(distance) >= SWIPE_DISTANCE) {
      move(distance < 0 ? 1 : -1);
    }
  }


  // =========================================================
  // RENDER
  // =========================================================

  return (
    <div className="sb-globe-wrap">
      <div
        ref={globeRef}
        className="sb-globe"
        tabIndex={0}
        role="group"
        aria-roledescription="carousel"
        aria-label={t("agenciesPage.globeLabel")}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          dragStartRef.current = null;
        }}
      >
        {/* Back half of the orbit ring (behind Earth). */}
        <svg className="sb-globe-ring back" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={`M ${50 - ORBIT_RX} 50 A ${ORBIT_RX} ${ORBIT_RY} 0 0 1 ${50 + ORBIT_RX} 50`} />
        </svg>

        <button
          type="button"
          className={`sb-globe-earth${selectedId === "ALL" ? " active" : ""}`}
          onClick={() => onSelect("ALL")}
          aria-pressed={selectedId === "ALL"}
          title={t("agenciesPage.showAll")}
        >
          <img src={earth} alt="" draggable="false" />
          <span className="sr-only">{t("agenciesPage.showAll")}</span>
        </button>

        {/* Front half of the orbit ring (in front of Earth). */}
        <svg className="sb-globe-ring front" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={`M ${50 - ORBIT_RX} 50 A ${ORBIT_RX} ${ORBIT_RY} 0 0 0 ${50 + ORBIT_RX} 50`} />
        </svg>

        {agencies.map((agency, index) => {
          // 90 degrees is the front-center of the orbit.
          const theta = ((index * step + rotation + 90) * Math.PI) / 180;

          // depth: 1 at the front, -1 at the back.
          const depth = Math.sin(theta);
          const nearness = (depth + 1) / 2;

          const x = 50 + ORBIT_RX * Math.cos(theta);
          const y = 50 + ORBIT_RY * depth;

          const isSelected = agency.id === selectedId;

          return (
            <button
              key={agency.id}
              type="button"
              className={`sb-globe-node${isSelected ? " active" : ""}`}
              style={{
                "--agency": agency.color,
                left: `${x}%`,
                top: `${y}%`,
                zIndex: depth > 0 ? 4 + Math.round(nearness * 10) : 1,
                opacity: 0.45 + 0.55 * nearness,
                transform: `translate(-50%, -50%) scale(${0.72 + 0.38 * nearness})`,
              }}
              onClick={() => onSelect(agency.id)}
              aria-pressed={isSelected}
              aria-label={`${agency.name}, ${t(`agenciesPage.regions.${agency.id}`, { defaultValue: agency.region })}, ${t("agenciesPage.itemCount", { count: counts[agency.id] || 0 })}`}
              tabIndex={-1}
            >
              <span className={`sb-globe-node-dot${getAgencyLogo(agency) ? " has-logo" : ""}`}><AgencyLogo agency={agency} /></span>
              <span className="sb-globe-node-label">{agency.name}</span>
            </button>
          );
        })}
      </div>

      <div className="sb-globe-controls">
        <button
          type="button"
          className="sb-inventory-refresh sb-globe-arrow"
          onClick={() => move(-1)}
          aria-label={t("agenciesPage.previous")}
        >
          <ChevronLeft size={18} />
        </button>

        <span className="sb-inventory-hint">
          {t("agenciesPage.globeHint")}
        </span>

        <button
          type="button"
          className="sb-inventory-refresh sb-globe-arrow"
          onClick={() => move(1)}
          aria-label={t("agenciesPage.next")}
        >
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
}
