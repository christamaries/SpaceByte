const express = require("express");
const {
  lookupFood,
  lookupBarcode,
  checkUsdaConnection,
} = require("../services/foodLookupService");
const {
  searchIssMenu,
  searchSavedFoods,
  findSavedBarcode,
} = require("../services/localFoodService");
const verifyToken = require("../middleware/authMiddleware");

const router = express.Router();

// Every lookup requires a signed-in user so the USDA
// API key quota cannot be used by anyone on the internet.
router.use(verifyToken);

// GET /food-lookup/status
//
// Reports whether the USDA API key is set and working.
// Always responds 200 with { connected, message, ... }.

router.get("/status", async (req, res) => {
  res.status(200).json(await checkUsdaConnection());
});

// GET /food-lookup/iss-menu
//
// The full ISS Standard Menu (NASA table, 184 items).
// Used as the NASA catalog on the Multi-Agency page.

router.get("/iss-menu", (req, res) => {
  res.status(200).json(require("../data/issStandardMenu.json"));
});

// GET /food-lookup/search?name=shrimp%20cocktail
//
// Automatic Entry's name search. Looks in three places and
// returns each separately, so one failing source (for
// example USDA being unreachable) does not hide the others:
//
// {
//   iss:   [...]  ISS Standard Menu (NASA table)
//   saved: [...]  foods already entered in SpaceByte
//   usda:  [...]  USDA FoodData Central (per 100 g)
//   usdaError: "..." when USDA could not be searched
// }

router.get("/search", async (req, res) => {
  const name = String(req.query.name || "").trim();

  if (!name) {
    return res.status(400).json({ error: "Please provide a food name." });
  }

  const [iss, saved, usda] = await Promise.allSettled([
    Promise.resolve(searchIssMenu(name, 5)),
    searchSavedFoods(name, 5),
    lookupFood(name, 5),
  ]);

  if (saved.status === "rejected") {
    console.error("Saved food search error:", saved.reason);
  }

  res.status(200).json({
    iss: iss.status === "fulfilled" ? iss.value : [],
    saved: saved.status === "fulfilled" ? saved.value : [],
    usda: usda.status === "fulfilled" ? usda.value : [],
    usdaError: usda.status === "rejected" ? usda.reason.message : null,
  });
});

// GET /food-lookup/barcode/012345678905
//
// Returns { product } for an exact barcode match,
// or 404 when USDA has no product with that barcode.

router.get("/barcode/:code", async (req, res) => {
  try {
    // 1. Foods already saved in SpaceByte with this barcode
    //    (covers ISS and other non-USDA items).
    const saved = await findSavedBarcode(req.params.code);

    if (saved) {
      return res.status(200).json({ product: saved });
    }

    // 2. USDA branded foods.
    const product = await lookupBarcode(req.params.code);

    if (!product) {
      return res.status(404).json({
        error: "No product found for this barcode."
      });
    }

    res.status(200).json({ product: { ...product, source: "usda" } });

  } catch (error) {
    console.error("Barcode lookup error:", error);

    const isInputError = /8 to 14 digits/.test(error.message);

    res.status(isInputError ? 400 : 500).json({
      error: isInputError ? error.message : "Unable to look up barcode.",
      details: error.message
    });
  }
});

// GET /food-lookup?name=banana&limit=5

router.get("/", async (req, res) => {
  try {
    const name = req.query.name;
    const limit = Number(req.query.limit) || 5;

    if (!name || !String(name).trim()) {
      return res.status(400).json({
        error: "Please provide a food name."
      });
    }

    const data = await lookupFood(name, limit);

    res.status(200).json(data);

  } catch (error) {
    console.error("Food lookup error:", error);

    res.status(500).json({
      error: "Unable to look up food.",
      details: error.message
    });
  }
});

module.exports = router;
