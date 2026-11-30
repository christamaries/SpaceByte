// Shared food translation dictionary.
// English food names are used as lookup keys.

const FOOD_TRANSLATIONS = {
  "apple": {
    es: "Manzana",
    fr: "Pomme",
    ja: "りんご",
    ru: "Яблоко",
  },
  "banana": {
    es: "Plátano",
    fr: "Banane",
    ja: "バナナ",
    ru: "Банан",
  },
  "rice": {
    es: "Arroz",
    fr: "Riz",
    ja: "米",
    ru: "Рис",
  },
  "chicken": {
    es: "Pollo",
    fr: "Poulet",
    ja: "鶏肉",
    ru: "Курица",
  },
  "chicken breast": {
    es: "Pechuga de pollo",
    fr: "Blanc de poulet",
    ja: "鶏むね肉",
    ru: "Куриная грудка",
  },
  "pasta": {
    es: "Pasta",
    fr: "Pâtes",
    ja: "パスタ",
    ru: "Макароны",
  },
  "water": {
    es: "Agua",
    fr: "Eau",
    ja: "水",
    ru: "Вода",
  },
  "orange juice": {
    es: "Jugo de naranja",
    fr: "Jus d'orange",
    ja: "オレンジジュース",
    ru: "Апельсиновый сок",
  },
  "milk": {
    es: "Leche",
    fr: "Lait",
    ja: "牛乳",
    ru: "Молоко",
  },
  "bread": {
    es: "Pan",
    fr: "Pain",
    ja: "パン",
    ru: "Хлеб",
  },
  "scrambled eggs": {
    es: "Huevos revueltos",
    fr: "Œufs brouillés",
    ja: "スクランブルエッグ",
    ru: "Яичница-болтунья",
  },
  "oatmeal": {
    es: "Avena",
    fr: "Flocons d'avoine",
    ja: "オートミール",
    ru: "Овсяная каша",
  },
  "freeze dried strawberries": {
    es: "Fresas liofilizadas",
    fr: "Fraises lyophilisées",
    ja: "フリーズドライいちご",
    ru: "Сублимированная клубника",
  },
  "beef stew": {
    es: "Estofado de carne",
    fr: "Ragoût de bœuf",
    ja: "ビーフシチュー",
    ru: "Рагу из говядины",
  },
  "tuna": {
    es: "Atún",
    fr: "Thon",
    ja: "マグロ",
    ru: "Тунец",
  },
  "protein bar": {
    es: "Barrita de proteína",
    fr: "Barre protéinée",
    ja: "プロテインバー",
    ru: "Протеиновый батончик",
  },
  "mixed vegetables": {
    es: "Verduras mixtas",
    fr: "Mélange de légumes",
    ja: "ミックス野菜",
    ru: "Овощная смесь",
  },
  "coffee": {
    es: "Café",
    fr: "Café",
    ja: "コーヒー",
    ru: "Кофе",
  },
  "lemonade": {
  es: "Limonada",
  fr: "Limonade",
  ja: "レモネード",
  ru: "Лимонад",
},
"lemon": {
  es: "Limón",
  fr: "Citron",
  ja: "レモン",
  ru: "Лимон",
},
"candy coated chocolates": {
  es: "Chocolates confitados",
  fr: "Chocolats enrobés de sucre",
  ja: "糖衣チョコレート",
  ru: "Шоколад в сахарной глазури",
},
"granola bar": {
  es: "Barrita de granola",
  fr: "Barre de céréales",
  ja: "グラノーラバー",
  ru: "Батончик гранола",
},
"vegetable quiche": {
  es: "Quiche de verduras",
  fr: "Quiche aux légumes",
  ja: "野菜のキッシュ",
  ru: "Овощной киш",
},
"bananas": {
  es: "Plátanos",
  fr: "Bananes",
  ja: "バナナ",
  ru: "Бананы",
},
};

// Translate a food name into the selected language.
export function translateFoodName(name, language) {
  if (!name) return "";

  // Support language codes such as en-US and es-ES.
  const lang = (language || "en")
    .toLowerCase()
    .split("-")[0];

  // Preserve the original name in English.
  if (lang === "en") return name;

  // Normalize the name for dictionary lookup.
  const key = String(name)
  .trim()
  .toLowerCase()
  .replace(/[-–—]/g, " ")
  .replace(/\s+/g, " ");

  // If a translation is unavailable, show the original name.
  return FOOD_TRANSLATIONS[key]?.[lang] ?? name;
}