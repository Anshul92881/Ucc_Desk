// Normalizes UCC dates from tbl_ucc_number.ucc_date (VARCHAR) to
// "DD-MM-YYYY HH:mm:ss". No timezone conversion is performed: validated
// wall-clock components are preserved as supplied by the source record.
//
// Supported inputs:
//   MM/DD/YY [HH:mm[:ss[.SSS]]] [AM|PM]
//   DD-MM-YYYY [HH:mm[:ss[.SSS]]] [AM|PM]
//   DD/MM/YYYY [HH:mm[:ss[.SSS]]] [AM|PM]
//   DD.MM.YYYY [HH:mm[:ss[.SSS]]] [AM|PM]
//   YYYY-MM-DD[THH:mm[:ss[.SSS]]][AM|PM][Z|±HH:mm]
//   YYYY-MM-DD HH:mm[:ss[.SSS]] [AM|PM]
// Slash dates with a two-digit year are explicitly month-first (MM/DD/YY).
// Day-first slash/dot/hyphen formats require four-digit years. Two-digit
// years are expanded to 2000-2099; other unsupported or ambiguous formats
// are rejected instead of guessed.

function pad2(value) {
  return String(value).padStart(2, "0");
}

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function invalid(reason) {
  return { valid: false, reason };
}

function parseMeridiemHour(hour, meridiem) {
  if (!meridiem) return hour;
  if (hour < 1 || hour > 12) return null;

  const upper = meridiem.toUpperCase();

  if (upper === "AM") return hour === 12 ? 0 : hour;
  return hour === 12 ? 12 : hour + 12;
}

const ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,6})?(?:\s*(AM|PM))?(?:Z|[+-]\d{2}:?\d{2})?)?$/i;

const DAY_FIRST_PATTERN =
  /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,6})?(?:\s*(AM|PM))?)?$/i;

const MONTH_FIRST_SHORT_YEAR_PATTERN =
  /^(\d{1,2})\/(\d{1,2})\/(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,6})?(?:\s*(AM|PM))?)?$/i;

function normalizeUccDate(value) {
  if (typeof value !== "string") {
    return invalid("missing_or_non_string");
  }

  const raw = value.trim();

  if (!raw) {
    return invalid("empty");
  }

  let day;
  let month;
  let year;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let meridiem = null;
  let match = raw.match(ISO_PATTERN);

  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
    hour = match[4] === undefined ? 0 : Number(match[4]);
    minute = match[5] === undefined ? 0 : Number(match[5]);
    second = match[6] === undefined ? 0 : Number(match[6]);
    meridiem = match[7] ?? null;
  } else {
    match = raw.match(MONTH_FIRST_SHORT_YEAR_PATTERN);

    if (match) {
      month = Number(match[1]);
      day = Number(match[2]);
      year = 2000 + Number(match[3]);
      hour = match[4] === undefined ? 0 : Number(match[4]);
      minute = match[5] === undefined ? 0 : Number(match[5]);
      second = match[6] === undefined ? 0 : Number(match[6]);
      meridiem = match[7] ?? null;
    } else {
      match = raw.match(DAY_FIRST_PATTERN);

      if (!match) {
        return invalid("unsupported_format");
      }

      day = Number(match[1]);
      month = Number(match[3]);
      year = Number(match[4]);
      hour = match[5] === undefined ? 0 : Number(match[5]);
      minute = match[6] === undefined ? 0 : Number(match[6]);
      second = match[7] === undefined ? 0 : Number(match[7]);
      meridiem = match[8] ?? null;
    }
  }

  if (year < 1) {
    return invalid("invalid_year");
  }

  if (month < 1 || month > 12) {
    return invalid("invalid_month");
  }

  if (day < 1 || day > daysInMonth(year, month)) {
    return invalid("invalid_day");
  }

  const parsedHour = parseMeridiemHour(hour, meridiem);

  if (parsedHour === null) {
    return invalid("invalid_time");
  }

  if (parsedHour > 23 || minute > 59 || second > 59) {
    return invalid("invalid_time");
  }

  return {
    valid: true,
    normalized: `${pad2(day)}-${pad2(month)}-${String(year).padStart(4, "0")} ${pad2(parsedHour)}:${pad2(minute)}:${pad2(second)}`,
  };
}

module.exports = { normalizeUccDate };
