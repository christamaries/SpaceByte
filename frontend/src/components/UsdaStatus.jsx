/*
===========================================================
 SPACEBYTE - FOOD DATABASE CONNECTION STATUS
 File: frontend/src/components/UsdaStatus.jsx

 PURPOSE:
 Shows whether the backend can reach a food database with
 the keys in backend/.env. Used on the Inventory page
 (Automatic Entry) and the OCR Capture page.

 provider  "usda" (default) or "fatsecret"

 GREEN  "USDA connected"     - lookups will work.
 RED    "USDA not connected" - read the message for the
                               reason and the fix.

 FatSecret also reports when this network's IP address is
 not on the account's allowed list.
===========================================================
*/

import { useCallback, useEffect, useState } from "react";

import { RefreshCw } from "lucide-react";

import { useTranslation } from "react-i18next";

import { checkProviderStatus } from "../services/foodLookup";

const PROVIDER_NAMES = {
  usda: "USDA",
  fatsecret: "FatSecret",
};


export default function UsdaStatus({ provider = "usda", onChange }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState(null);
  const [checking, setChecking] = useState(true);

  const name = PROVIDER_NAMES[provider];

  const check = useCallback(async () => {
    setChecking(true);

    const result = await checkProviderStatus(provider);

    setStatus(result);
    setChecking(false);

    if (onChange) onChange(result);
  }, [provider, onChange]);

  // Check once when the page opens.
  useEffect(() => {
    check();
  }, [check]);

  const state = checking ? "checking" : status?.connected ? "ok" : "error";

  const label =
    state === "checking"
      ? t("usdaStatus.checking", { name })
      : state === "ok"
        ? t("usdaStatus.connected", { name })
        : t("usdaStatus.notConnected", { name });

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
        aria-label={t("usdaStatus.recheckLabel", { name })}
        title={t("usdaStatus.recheck")}
      >
        <RefreshCw size={14} className={checking ? "animate-spin" : ""} />
      </button>
    </div>
  );
}
