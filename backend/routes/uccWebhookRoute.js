const express = require("express");

const authenticateToken = require("../middleware/authMiddleware");

const {
  addWebhook,
  getWebhooks,
  deleteWebhook,
} = require("../controller/uccWebhookController");

const router = express.Router();

// Add webhook
router.post("/", authenticateToken, addWebhook);

// Get all webhooks
router.get("/", authenticateToken, getWebhooks);

// Delete webhook
router.delete("/:id", authenticateToken, deleteWebhook);

module.exports = router;
