import { useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import "../accessibility.css";

const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "fr", name: "Français" },
  { code: "es", name: "Español" },
  { code: "ja", name: "日本語" },
  { code: "ru", name: "Русский" }
];

export default function AccessibilityWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const { t, i18n } = useTranslation();
  const toggleRef = useRef(null);

  async function changeLanguage(language) {
    await i18n.changeLanguage(language);
    setIsOpen(false);
    toggleRef.current?.focus();
  }

  return (
    <div
      className="sb-accessibility-widget"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setIsOpen(false);
          toggleRef.current?.focus();
        }
      }}
    >
      {isOpen && (
        <section
          className="sb-language-panel"
          id="sb-language-panel"
          aria-label={t("selectLanguage")}
        >
          <h3>{t("selectLanguage")}</h3>

          {LANGUAGES.map((language) => (
            <button
              key={language.code}
              type="button"
              lang={language.code}
              className={`sb-language-option ${
                i18n.resolvedLanguage === language.code
                  ? "selected"
                  : ""
              }`}
              aria-pressed={
                i18n.resolvedLanguage === language.code
              }
              onClick={() => changeLanguage(language.code)}
            >
              {language.name}

              {i18n.resolvedLanguage === language.code && (
                <span aria-hidden="true">✓</span>
              )}
            </button>
          ))}
        </section>
      )}

      <button
        ref={toggleRef}
        type="button"
        className="sb-accessibility-toggle"
        onClick={() => setIsOpen(!isOpen)}
        aria-label={t("selectLanguage")}
        aria-expanded={isOpen}
        aria-controls={isOpen ? "sb-language-panel" : undefined}
        title={t("selectLanguage")}
      >
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20" />
          <ellipse cx="12" cy="12" rx="4" ry="10" />
        </svg>
      </button>
    </div>
  );
}