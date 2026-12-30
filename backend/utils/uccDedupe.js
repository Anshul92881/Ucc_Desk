const crypto = require("crypto");

// Durable dedupe keys stored in tbl_ucc_report.dedupe_key (unique).
// Keys include the source row identity so identical response records for two
// different source rows remain separate, and include all stored response
// fields so multiple distinct response records are preserved.
function hashKey(parts) {
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function buildResolvedDedupeKey(source, normalizedDate, record) {
  return hashKey([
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

function buildNotResolvedDedupeKey(source) {
  return hashKey(["not_resolved", source.ucc_file_id, source.id]);
}

module.exports = { buildResolvedDedupeKey, buildNotResolvedDedupeKey };
