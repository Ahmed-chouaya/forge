import { test } from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";

const helper = new URL("../src/web-push.mjs", import.meta.url).pathname;
function run(value: unknown) {
  return spawnSync(process.execPath, [helper], { env: { ...process.env, FORGE_TEST_RUNTIME: "1" }, encoding: "utf8", input: JSON.stringify(value) });
}

test("phone subscriptions require a supported HTTPS provider and working encryption without delivery", () => {
  const pair = createECDH("prime256v1");
  const keys = JSON.parse(run({ action: "generate" }).stdout);
  assert.equal(keys.publicKey.length, 87);
  const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/test", keys: { p256dh: pair.generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") } };
  const validate = (endpoint: string) => run({ action: "validate", keys, subscription: { ...subscription, endpoint } });
  for (const host of ["fcm.googleapis.com", "web.push.apple.com", "updates.push.services.mozilla.com"]) {
    assert.deepEqual(JSON.parse(validate("https://" + host + "/test").stdout), { ok: true });
  }
  for (const url of ["http://127.0.0.1/test", "https://fcm.googleapis.com:8000/test", "https://x@web.push.apple.com/test", "https://fcm.googleapis.com.evil.test/x", "https://fcm.googleapis.com/x#test"]) {
    const res = validate(url);
    assert.equal(res.status, 1);
    assert.equal(res.stderr + res.stdout, "");
  }
  assert.equal(run({ action: "send", keys, subscription }).status, 1);
  subscription.keys.auth = "x";
  assert.equal(validate(subscription.endpoint).status, 1);
});
