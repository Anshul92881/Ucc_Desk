const express = require("express");

const authenticateToken = require("../middleware/authMiddleware");
const requireSuperAdmin = require("../middleware/requireSuperAdmin");
const {
  triggerUccWebhookProcessing,
} = require("../controller/uccProcessingController");

const router = express.Router();

// Manually start the daily UCC webhook processing job (super admin only).
router.post(
  "/run",
  authenticateToken,
  requireSuperAdmin,
  triggerUccWebhookProcessing,
);

module.exports = router;
