function logEvent(logger, level, message, fields) {
  const target =
    logger && typeof logger[level] === "function"
      ? logger[level].bind(logger)
      : typeof console[level] === "function"
        ? console[level].bind(console)
        : console.log.bind(console);

  if (fields === undefined) {
    target(message);
    return;
  }

  target(`${message} ${JSON.stringify(fields)}`);
}

module.exports = { logEvent };
