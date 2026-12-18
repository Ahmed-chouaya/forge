import { generateVAPIDKeys, generateRequestDetails, sendNotification } from "web-push";
import { readFileSync } from "node:fs";

const providers = new Set(["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"]);
function options(keys) {
  return { TTL: 300, timeout: 8000, contentEncoding: "aes128gcm", vapidDetails: { subject: "mailto:forge@localhost.localdomain", publicKey: keys.publicKey, privateKey: keys.privateKey } };
}

export function valid(subscription) {
  try {
    const { endpoint, keys } = subscription;
    const url = new URL(endpoint);
    return typeof endpoint === "string" && endpoint.length <= 2048 && endpoint === url.href && url.protocol === "https:" &&
      !url.username && !url.password && !url.port && !url.hash && providers.has(url.hostname) && url.pathname.length > 1 &&
      /^[A-Za-z0-9_-]{87}$/.test(keys.p256dh) && /^[A-Za-z0-9_-]{22}$/.test(keys.auth);
  } catch {
    return false;
  }
}

async function main({ action, keys, subscription, payload }) {
  if (action === "generate") return generateVAPIDKeys();
  if (!valid(subscription)) throw new Error("Invalid subscription");
  if (action === "validate") {
    generateRequestDetails(subscription, "test", options(keys));
    return { ok: true };
  }
  if (action !== "send" || process.env.FORGE_TEST_RUNTIME === "1") throw new Error("Delivery unavailable");
  try {
    const result = await sendNotification(subscription, JSON.stringify(payload), options(keys));
    return { status: result.statusCode };
  } catch (e) {
    return { status: e.statusCode || 0 };
  }
}

if (import.meta.main) {
  try {
    process.stdout.write(JSON.stringify(await main(JSON.parse(readFileSync(0, "utf8")))));
  } catch {
    process.exitCode = 1;
  }
}
