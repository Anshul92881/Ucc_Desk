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

test("normalizeUccDate: production MM/DD/YY samples are month-first", () => {
  const samples = [
    ["12/25/26", "25-12-2026 00:00:00"],
    ["12/23/26", "23-12-2026 00:00:00"],
    ["12/24/26", "24-12-2026 00:00:00"],
    ["12/22/26", "22-12-2026 00:00:00"],
    ["12/13/26", "13-12-2026 00:00:00"],
    ["12/17/26", "17-12-2026 00:00:00"],
    ["12/18/26", "18-12-2026 00:00:00"],
  ];

  for (const [input, expected] of samples) {
    const result = normalizeUccDate(input);
    assert.ok(result.valid, input);
    assert.strictEqual(result.normalized, expected, input);
  }

  const withTime = normalizeUccDate("12/25/26 14:30:45");
  assert.ok(withTime.valid);
  assert.strictEqual(withTime.normalized, "25-12-2026 14:30:45");
});

test("normalizeUccDate: ambiguous slash dates preserve the year-width rule", () => {
  const shortYear = normalizeUccDate("12/11/26");
  assert.ok(shortYear.valid);
  assert.strictEqual(shortYear.normalized, "11-12-2026 00:00:00");

  const fourDigitYear = normalizeUccDate("12/11/2026");
  assert.ok(fourDigitYear.valid);
  assert.strictEqual(fourDigitYear.normalized, "12-11-2026 00:00:00");

  const otherAmbiguous = normalizeUccDate("01/02/26");
  assert.ok(otherAmbiguous.valid);
  assert.strictEqual(otherAmbiguous.normalized, "02-01-2026 00:00:00");
});

test("normalizeUccDate: MM/DD/YY rejects invalid calendar dates and times", () => {
  const cases = [
    ["13/01/26", "invalid_month"],
    ["00/10/26", "invalid_month"],
    ["02/30/26", "invalid_day"],
    ["04/31/26", "invalid_day"],
    ["10/00/26", "invalid_day"],
    ["12/25/26 25:00", "invalid_time"],
  ];

  for (const [input, reason] of cases) {
    const result = normalizeUccDate(input);
    assert.ok(!result.valid, input);
    assert.strictEqual(result.reason, reason, input);
  }
});

test("normalizeUccDate: MM/DD/YY validates leap years strictly", () => {
  const leap = normalizeUccDate("02/29/24");
  assert.ok(leap.valid);
  assert.strictEqual(leap.normalized, "29-02-2024 00:00:00");

  const nonLeap = normalizeUccDate("02/29/23");
  assert.ok(!nonLeap.valid);
  assert.strictEqual(nonLeap.reason, "invalid_day");

  const centuryLeap = normalizeUccDate("02/29/00");
  assert.ok(centuryLeap.valid);
  assert.strictEqual(centuryLeap.normalized, "29-02-2000 00:00:00");

  const centuryNonLeap = normalizeUccDate("02/29/01");
  assert.ok(!centuryNonLeap.valid);
  assert.strictEqual(centuryNonLeap.reason, "invalid_day");
});



