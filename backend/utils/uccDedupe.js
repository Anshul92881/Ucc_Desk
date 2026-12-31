const crypto = require("crypto");

// Durable dedupe keys stored in tbl_ucc_report.dedupe_key (unique).
// Keys include the source row identity so identical response records for two
// different source rows remain separate, and include all stored response
// fields so multiple distinct response records are preserved.
function hashKey(parts) {
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function buildReportDedupeKey(source, normalizedDate, record) {
  return hashKey([
    // Retain the legacy namespace so existing dedupe_key values still match.
    // This is an opaque key, not a report status.
    "resolved",
    source.ucc_file_id,
    source.id,
    source.mobile_number ?? null,
    normalizedDate,
    record.userId,
    record.username,
    record.emailid,
    record.servernumber,
    record.number ?? null,
  ]);
}

// Backwards-compatible exports for existing callers. The processor does not
// use the legacy no-match placeholder key.
const buildResolvedDedupeKey = buildReportDedupeKey;

function buildNotResolvedDedupeKey(source) {
  return hashKey(["not_resolved", source.ucc_file_id, source.id]);
}

module.exports = {
  buildReportDedupeKey,
  buildResolvedDedupeKey,
  buildNotResolvedDedupeKey,
};
