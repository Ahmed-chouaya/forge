import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalHash, href, parseRoute } from "../web/src/route.ts";

test("old repo tabs open the new ones and the address is rewritten", () => {
  assert.deepEqual(parseRoute("#/r/0/overview"), { page: "repo", repo: 0, tab: "runs", item: undefined });
  assert.equal(canonicalHash("#/r/0/overview"), "#/r/0/runs");
  assert.deepEqual(parseRoute("#/r/0/agents/job1"), { page: "repo", repo: 0, tab: "runs", item: "job1" });
  assert.equal(canonicalHash("#/r/0/agents/job1"), "#/r/0/runs/job1");
  assert.deepEqual(parseRoute("#/r/0/features"), { page: "repo", repo: 0, tab: "quality", item: "features" });
  assert.equal(canonicalHash("#/r/0/features/home"), "#/r/0/quality/features");
  assert.deepEqual(parseRoute("#/r/0/rules"), { page: "repo", repo: 0, tab: "quality", item: undefined });
});

test("new routes stay as they are", () => {
  assert.deepEqual(parseRoute("#/r/0"), { page: "repo", repo: 0, tab: "team", item: undefined });
  assert.deepEqual(parseRoute("#/r/2/team/done"), { page: "repo", repo: 2, tab: "team", item: "done" });
  assert.deepEqual(parseRoute("#/r/1/release"), { page: "repo", repo: 1, tab: "release", item: undefined });
  assert.equal(canonicalHash("#/r/1/release"), null);
  assert.equal(canonicalHash("#/r/2/team/done"), null);
  assert.equal(canonicalHash("#/r/0"), null);
  assert.deepEqual(parseRoute("#/c/x"), { page: "chat", id: "x" });
  assert.deepEqual(parseRoute("#/nowhere"), { page: "hq" });
  assert.deepEqual(parseRoute(""), { page: "hq" });
  assert.deepEqual(parseRoute("#/"), { page: "hq" });
  assert.deepEqual(parseRoute("#/chat"), { page: "home" });
  assert.deepEqual(parseRoute("#/d/docs"), { page: "dept", id: "docs" });
  assert.deepEqual(parseRoute("#/d/quality"), { page: "dept", id: "quality" });
  assert.equal(href.dept("docs"), "#/d/docs");
  assert.equal(href.newChat, "#/chat");
  assert.deepEqual(parseRoute("#/c/%E0"), { page: "chat", id: "%E0" });
});
