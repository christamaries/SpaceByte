
/*
===========================================================
 SPACEBYTE - FOOD LOOKUP ROUTES
 File: backend/src/routes/foodLookupRoutes.js

 PURPOSE:
 1. Receive food lookup requests from the frontend.
 2. Validate the requested food name.
 3. Call the USDA and FatSecret lookup service.
 4. Return the top three matches and provider errors.
===========================================================
*/

const express = require("express");

const {
  lookupFood
} = require("../services/foodLookupService");

const router = express.Router();

// GET /food-lookup?name=banana&limit=3
router.get("/", async (req, res) => {
  try {
    const name = req.query.name;

    // SpaceByte requests the top three matches by default.
    const limit = Math.min(
      Math.max(Number(req.query.limit) || 3, 1),
      10
    );

    // Validate the requested food name.
    if (!name || !String(name).trim()) {
      return res.status(400).json({
        error: "Please provide a food name."
      });
    }

    // Search USDA and FatSecret.
    const data = await lookupFood(name, limit);

    // Return the results and provider status.
    return res.status(200).json(data);

  } catch (error) {
    console.error("Food lookup route error:", error);

    return res.status(500).json({
      error: "Unable to look up food.",
      details: error.message
    });
  }
});

module.exports = router;
