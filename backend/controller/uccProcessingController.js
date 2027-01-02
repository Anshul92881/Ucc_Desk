async function triggerUccWebhookProcessing(req, res) {
  try {
    const runner = req.app?.locals?.webhookRunner;

    if (!runner) {
      return res.status(503).json({
        message: "UCC webhook processing is not available",
      });
    }

    const triggeredBy =
      req.user?.username != null
        ? String(req.user.username)
        : String(req.user?.id ?? "unknown");

    const result = await runner.startJob({
      triggerType: "manual",
      triggeredBy,
    });

    if (!result.started) {
      return res.status(409).json({
        message: "UCC webhook processing is already running",
      });
    }

    return res.status(202).json({
      message: "UCC webhook processing started",
      job_id: result.jobId,
      status: result.status,
    });
  } catch (error) {
    console.error("Trigger UCC webhook processing error:", error.message);

    return res.status(500).json({
      message: "Unable to start UCC webhook processing",
    });
  }
}

module.exports = { triggerUccWebhookProcessing };
