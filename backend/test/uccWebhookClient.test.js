const assert = require("node:assert");
const test = require("node:test");
const { callWebhook, validateWebhookPayload } = require("../services/webhookClient");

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

test("webhookClient: success with multiple records returns them", async () => {
  const payload = {
    status: true,
    data: [
      { userId: 1, username: "alice", emailid: "a@x.com", servernumber: "S1", number: "9999999999" },
      { userId: "2", username: "bob", emailid: "b@x.com", servernumber: "S2", number: "8888888888" },
    ],
  };

  const fetchImpl = () =>
    Promise.resolve(new MockResponse(200, jsonBody(payload)));

  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl,
    timeoutMs: 5000,
    maxRetries: 0,
  });

  assert.ok(result.ok);
  assert.strictEqual(result.records.length, 2);
  assert.strictEqual(result.records[0].userId, "1");
  assert.strictEqual(result.records[0].servernumber, "S1");
  assert.strictEqual(result.records[1].number, "8888888888");
});

test("webhookClient: success with zero records returns empty array", async () => {
  const fetchImpl = () =>
    Promise.resolve(
      new MockResponse(200, jsonBody({ status: true, data: [] })),
    );

  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl,
    timeoutMs: 5000,
    maxRetries: 0,
  });

  assert.ok(result.ok);
  assert.deepStrictEqual(result.records, []);
});

test("webhookClient: non-success HTTP status is failure, not ok", async () => {
  const fetchImpl = () => Promise.resolve(new MockResponse(500, "error"));

  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl,
    timeoutMs: 5000,
    maxRetries: 1,
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "http_status");
  assert.strictEqual(result.httpStatus, 500);
});

test("webhookClient: invalid JSON is failure", async () => {
  const fetchImpl = () => Promise.resolve(new MockResponse(200, "not json"));

  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl,
    timeoutMs: 5000,
    maxRetries: 0,
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "invalid_json");
});

test("webhookClient: API failure status:false is failure", async () => {
  const fetchImpl = () =>
    Promise.resolve(new MockResponse(200, jsonBody({ status: false, data: [] })));

  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl,
    timeoutMs: 5000,
    maxRetries: 0,
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "api_failure");
});

test("webhookClient: missing status field is unexpected_structure", async () => {
  const fetchImpl = () =>
    Promise.resolve(new MockResponse(200, jsonBody({ data: [] })));

  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl,
    timeoutMs: 5000,
    maxRetries: 0,
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "unexpected_structure");
});

test("webhookClient: network error is failure", async () => {
  const fetchImpl = () => Promise.reject(new TypeError("fetch failed"));

  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl,
    timeoutMs: 5000,
    maxRetries: 0,
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "network_error");
});

test("webhookClient: timeout on hanging request counts timeout", async () => {
  let calls = 0;
  const fetchImpl = () => {
    calls += 1;
    return new Promise(() => {}); // never resolves
  };

  const result = await callWebhook({
    url: "https://example.com/webhook",
    number: "9999999999",
    uccDate: "01-01-2026 00:00:00",
    fetchImpl,
    timeoutMs: 20,
    maxRetries: 1,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  });

  assert.ok(!result.ok);
  assert.strictEqual(result.errorType, "timeout");
  assert.strictEqual(result.timeoutCount, 2);
  assert.strictEqual(calls, 2);
});

test("webhookClient: payload with missing required field is unexpected_structure", () => {
  const ok = validateWebhookPayload({
    status: true,
    data: [{ userId: "1", username: "", emailid: "a@x.com", servernumber: "S1" }],
  });
  assert.ok(!ok.ok);
  assert.strictEqual(ok.errorType, "unexpected_structure");
});



