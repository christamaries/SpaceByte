import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./locales/en.json";
import fr from "./locales/fr.json";
import es from "./locales/es.json";
import ja from "./locales/ja.json";
import ru from "./locales/ru.json";

// Configure SpaceByte's supported languages.
i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    fr: { translation: fr },
    es: { translation: es },
    ja: { translation: ja },
    ru: { translation: ru }
  },

  lng: localStorage.getItem("spacebyte-language") || "en",

  fallbackLng: "en",

  supportedLngs: ["en", "fr", "es", "ja", "ru"],

  interpolation: {
    escapeValue: false
  }
});

// Update the document language for screen readers.
document.documentElement.lang = i18n.resolvedLanguage || "en";

// Save the selected language.
i18n.on("languageChanged", (language) => {
  localStorage.setItem("spacebyte-language", language);
  document.documentElement.lang = language;
});

export default i18n;