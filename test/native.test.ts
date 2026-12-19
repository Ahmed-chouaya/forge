import { strict as assert } from "node:assert";
import { test } from "node:test";
import { resolve } from "node:path";
import { seatbelt } from "../src/native-fence.ts";

const path = resolve("project with spaces");
const fence = {
  overlay: [], read: [path], write: [], mask: [], lock: [], unlock: [],
  agent: true, opencode: null, host_ports: [8030], inbound_port: 8031,
};

test("macOS policy quotes paths, denies network by default and scopes explicit ports to loopback", () => {
  const file = path + '")(allow default)(';
  const policy = seatbelt({ ...fence, mask: [file] }, 8090);
  assert(policy.includes("(deny file-read* file-write* (subpath " + JSON.stringify(file) + "))"));
  assert(policy.includes("(deny network*)"));
  for (const port of [8090, 8030]) assert(policy.includes('(remote tcp "localhost:' + port + '")'));
  assert(policy.includes('(local tcp "localhost:8031")'));
  for (const invalid of ["relative", path + "\n"]) assert.throws(() => seatbelt({ ...fence, write: [invalid] }, 8090), /invalid sandbox path/);
  for (const port of [4545, 4547, -1, 0, 65536, 3.5]) assert.throws(() => seatbelt({ ...fence, host_ports: [port] }, 8090), /invalid local port/);
});
