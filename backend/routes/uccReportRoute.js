const express = require("express");

const authenticateToken = require("../middleware/authMiddleware");

const {
  getUccReport,
  getUserComplaints,
  resolveComplaints,
} = require("../controller/uccReportController");

const router = express.Router();

// Get user-wise report
router.get("/", authenticateToken, getUccReport);

// Get selected user's complaints
router.get("/complaints", authenticateToken, getUserComplaints);

// Resolve selected complaints
router.patch("/resolve", authenticateToken, resolveComplaints);

module.exports = router;
