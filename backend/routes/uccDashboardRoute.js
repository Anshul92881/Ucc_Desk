const express = require("express");

const authenticateToken = require("../middleware/authMiddleware");

const { getDashboardSummary } = require("../controller/uccDashboardController");

const router = express.Router();

router.get("/", authenticateToken, getDashboardSummary);

module.exports = router;
