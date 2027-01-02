const assert = require("node:assert");
const test = require("node:test");
const {
  callWebhook,
  parseWebhookResponseText,
  validateWebhookPayload,
} = require("../services/webhookClient");

class MockResponse {
  constructor(status, body) {
    this.status = status;
    this.ok = status >= 200 && status < 300;
    this._body = body;
  }

  async text() {
    return this._body;
  }
}

function jsonBody(payload) {
  return JSON.stringify(payload);
}

function record(overrides = {}) {
  return {
    userId: 1,
    username: "alice",
    emailid: "a@x.com",
    servernumber: "S1",
    number: "9999999999",
    ...overrides,
  };
}

test("webhookClient: success with multiple records returns them", async () => {
  const payload = {
    status: true,
    data: [record(), record({ userId: "2", username: "bob" })],
  };
  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl: () => Promise.resolve(new MockResponse(200, jsonBody(payload))),
    timeoutMs: 5000,
    maxRetries: 0,
  });

  assert.ok(result.ok);
  assert.strictEqual(result.records.length, 2);
  assert.strictEqual(result.records[0].userId, "1");
  assert.strictEqual(result.records[1].number, "9999999999");
});

test("webhookClient: true with an empty records array is a valid no-match", async () => {
  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl: () =>
      Promise.resolve(
        new MockResponse(200, jsonBody({ status: true, data: [] })),
      ),
    timeoutMs: 5000,
    maxRetries: 0,
  });

  assert.ok(result.ok);
  assert.deepStrictEqual(result.records, []);
});

test("webhookClient: false is a valid no-match response for every endpoint", async () => {
  let calls = 0;
  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl: () => {
      calls += 1;
      return Promise.resolve(new MockResponse(200, jsonBody({ status: false })));
    },
    timeoutMs: 5000,
    maxRetries: 2,
  });

  assert.ok(result.ok);
  assert.deepStrictEqual(result.records, []);
  assert.strictEqual(calls, 1);
});

test("webhookClient: false with an empty data array is also a no-match", () => {
  const parsed = parseWebhookResponseText(
    jsonBody({ status: false, data: [] }),
  );

  assert.deepStrictEqual(parsed, { ok: true, records: [] });
});

test("webhookClient: false with malformed or non-empty data remains a technical failure", () => {
  for (const data of ["invalid", [record()]]) {
    const parsed = parseWebhookResponseText(
      jsonBody({ status: false, data }),
    );

    assert.deepStrictEqual(parsed, {
      ok: false,
      errorType: "unexpected_structure",
    });
  }
});

test("webhookClient: non-success HTTP status is a technical failure", async () => {
  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl: () => Promise.resolve(new MockResponse(500, "error")),
    timeoutMs: 5000,
    maxRetries: 1,
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "http_status");
  assert.strictEqual(result.httpStatus, 500);
});

test("webhookClient: invalid JSON is a technical failure", async () => {
  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl: () => Promise.resolve(new MockResponse(200, "not json")),
    timeoutMs: 5000,
    maxRetries: 0,
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "invalid_json");
});

test("webhookClient: missing status is malformed", async () => {
  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl: () =>
      Promise.resolve(new MockResponse(200, jsonBody({ data: [] }))),
    timeoutMs: 5000,
    maxRetries: 0,
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "unexpected_structure");
});

test("webhookClient: malformed true records are rejected", () => {
  const result = validateWebhookPayload({
    status: true,
    data: [record({ username: "" })],
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "unexpected_structure");
});

test("webhookClient: network error is a technical failure", async () => {
  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl: () => Promise.reject(new TypeError("fetch failed")),
    timeoutMs: 5000,
    maxRetries: 0,
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "network_error");
});

test("webhookClient: timeout on hanging request counts timeout", async () => {
  let calls = 0;
  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl: () => {
      calls += 1;
      return new Promise(() => {});
    },
    timeoutMs: 20,
    maxRetries: 1,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "timeout");
  assert.strictEqual(result.timeoutCount, 2);
  assert.strictEqual(calls, 2);
});

test("webhookClient: HTTP, JSON and schema failures remain retryable", async () => {
  const responses = [
    new MockResponse(500, "error"),
    new MockResponse(200, "not json"),
    new MockResponse(200, jsonBody({ status: true, data: [{}] })),
  ];
  let calls = 0;
  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl: () => Promise.resolve(responses[calls++]),
    timeoutMs: 5000,
    maxRetries: 2,
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "unexpected_structure");
  assert.strictEqual(calls, 3);
});
