/*
===========================================================
 SPACEBYTE - USDA CONNECTION STATUS
 File: frontend/src/components/UsdaStatus.jsx

 PURPOSE:
 Shows whether the backend can reach USDA FoodData Central
 with the API key in backend/.env. Used on the Inventory
 page (Automatic Entry) and the OCR Capture page.

 GREEN  "USDA connected"     - lookups will work.
 RED    "USDA not connected" - hover or read the message
                               for the reason and the fix.
===========================================================
*/

import { useCallback, useEffect, useState } from "react";

import { RefreshCw } from "lucide-react";

import { useTranslation } from "react-i18next";

import { checkUsdaStatus } from "../services/foodLookup";


export default function UsdaStatus({ onChange }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState(null);
  const [checking, setChecking] = useState(true);

  const check = useCallback(async () => {
    setChecking(true);

    const result = await checkUsdaStatus();

    setStatus(result);
    setChecking(false);

    if (onChange) onChange(result);
  }, [onChange]);

  // Check once when the page opens.
  useEffect(() => {
    check();
  }, [check]);

  const state = checking ? "checking" : status?.connected ? "ok" : "error";

  const label =
    state === "checking"
      ? t("usdaStatus.checking")
      : state === "ok"
        ? t("usdaStatus.connected")
        : t("usdaStatus.notConnected");

  return (
    <div className={`sb-usda-status ${state}`} role="status">
      <span className="sb-usda-dot" aria-hidden="true" />

      <div className="sb-usda-text">
        <strong>{label}</strong>
        {!checking && status && (
          <small>
            {status.connected && status.latencyMs
              ? `${status.message} (${status.latencyMs} ms)`
              : status.message}
          </small>
        )}
      </div>

      <button
        type="button"
        className="sb-usda-recheck"
        onClick={check}
        disabled={checking}
        aria-label={t("usdaStatus.recheckLabel")}
        title={t("usdaStatus.recheck")}
      >
        <RefreshCw size={14} className={checking ? "animate-spin" : ""} />
      </button>
    </div>
  );
}
