const pool = require("../db");

// 1. Add webhook
async function addWebhook(req, res) {
  try {
    const webhookUrl = String(req.body?.webhook_url ?? "").trim();

    if (!webhookUrl || webhookUrl.length > 2048) {
      return res.status(400).json({
        message: "Valid webhook URL is required",
      });
    }

    // Validate URL
    try {
      const url = new URL(webhookUrl);

      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password
      ) {
        return res.status(400).json({
          message: "Invalid webhook URL",
        });
      }
    } catch {
      return res.status(400).json({
        message: "Invalid webhook URL",
      });
    }

    // Check duplicate webhook
    const [existing] = await pool.execute(
      "SELECT id FROM tbl_ucc_webhook WHERE webhook_url = ?",
      [webhookUrl],
    );

    if (existing.length > 0) {
      return res.status(409).json({
        message: "Webhook URL already exists",
      });
    }

    // Save webhook
    const [result] = await pool.execute(
      "INSERT INTO tbl_ucc_webhook (webhook_url) VALUES (?)",
      [webhookUrl],
    );

    return res.status(201).json({
      message: "Webhook added successfully",
      id: result.insertId,
    });
  } catch (error) {
    console.error("Add webhook error:", error.message);

    return res.status(500).json({
      message: "Unable to add webhook",
    });
  }
}

// 2. Get all webhooks
async function getWebhooks(req, res) {
  try {
    const [rows] = await pool.execute(`
      SELECT id, webhook_url, created_at
      FROM tbl_ucc_webhook
      ORDER BY id DESC
    `);

    return res.json(rows);
  } catch (error) {
    console.error("Get webhooks error:", error.message);

    return res.status(500).json({
      message: "Unable to load webhooks",
    });
  }
}

// 3. Delete webhook
async function deleteWebhook(req, res) {
  try {
    const { id } = req.params;

    const [result] = await pool.execute(
      "DELETE FROM tbl_ucc_webhook WHERE id = ?",
      [id],
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        message: "Webhook not found",
      });
    }

    return res.json({
      message: "Webhook deleted successfully",
    });
  } catch (error) {
    console.error("Delete webhook error:", error.message);

    return res.status(500).json({
      message: "Unable to delete webhook",
    });
  }
}

// Export controllers
module.exports = {
  addWebhook,
  getWebhooks,
  deleteWebhook,
};
