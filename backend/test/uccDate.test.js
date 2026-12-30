const assert = require("node:assert");
const test = require("node:test");
const { normalizeUccDate } = require("../utils/uccDate");

test("normalizeUccDate: DD-MM-YYYY defaults to 00:00:00", () => {
  const r = normalizeUccDate("31-12-2025");
  assert.ok(r.valid);
  assert.strictEqual(r.normalized, "31-12-2025 00:00:00");
});

test("normalizeUccDate: DD-MM-YYYY with time", () => {
  const r = normalizeUccDate("01-01-2026 14:30:45");
  assert.ok(r.valid);
  assert.strictEqual(r.normalized, "01-01-2026 14:30:45");
});

test("normalizeUccDate: DD/MM/YYYY slash format", () => {
  const r = normalizeUccDate("15/06/2024");
  assert.ok(r.valid);
  assert.strictEqual(r.normalized, "15-06-2024 00:00:00");
});

test("normalizeUccDate: DD.MM.YYYY dot format", () => {
  const r = normalizeUccDate("15.06.2024 09:05");
  assert.ok(r.valid);
  assert.strictEqual(r.normalized, "15-06-2024 09:05:00");
});

test("normalizeUccDate: YYYY-MM-DD ISO", () => {
  const r = normalizeUccDate("2024-06-15");
  assert.ok(r.valid);
  assert.strictEqual(r.normalized, "15-06-2024 00:00:00");
});

test("normalizeUccDate: ISO date-time with Z (no tz shift)", () => {
  const r = normalizeUccDate("2024-06-15T09:05:00Z");
  assert.ok(r.valid);
  assert.strictEqual(r.normalized, "15-06-2024 09:05:00");
});

test("normalizeUccDate: leap day valid", () => {
  const r = normalizeUccDate("29-02-2024");
  assert.ok(r.valid);
  assert.strictEqual(r.normalized, "29-02-2024 00:00:00");
});

test("normalizeUccDate: leap day invalid in non-leap year", () => {
  const r = normalizeUccDate("29-02-2023");
  assert.ok(!r.valid);
  assert.strictEqual(r.reason, "invalid_day");
});

test("normalizeUccDate: month 13 invalid", () => {
  const r = normalizeUccDate("31-13-2024");
  assert.ok(!r.valid);
  assert.strictEqual(r.reason, "invalid_month");
});

test("normalizeUccDate: empty string invalid", () => {
  const r = normalizeUccDate("");
  assert.ok(!r.valid);
  assert.strictEqual(r.reason, "empty");
});

test("normalizeUccDate: non-string invalid", () => {
  const r = normalizeUccDate(null);
  assert.ok(!r.valid);
  assert.strictEqual(r.reason, "missing_or_non_string");
});

test("normalizeUccDate: unsupported format invalid", () => {
  const r = normalizeUccDate("2024/06/15");
  assert.ok(!r.valid);
  assert.strictEqual(r.reason, "unsupported_format");
});

test("normalizeUccDate: AM/PM meridiem", () => {
  const r = normalizeUccDate("15-06-2024 02:30 PM");
  assert.ok(r.valid);
  assert.strictEqual(r.normalized, "15-06-2024 14:30:00");

  const r2 = normalizeUccDate("15-06-2024 12:00 AM");
  assert.ok(r2.valid);
  assert.strictEqual(r2.normalized, "15-06-2024 00:00:00");
});

test("normalizeUccDate: no timezone conversion on offset", () => {
  const r = normalizeUccDate("2024-06-15T09:05:00+05:30");
  assert.ok(r.valid);
  assert.strictEqual(r.normalized, "15-06-2024 09:05:00");
});



