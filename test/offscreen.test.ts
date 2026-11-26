import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { OFFSCREEN } from "../src/verify.ts";

const srOnly = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)";

test("phone overflow check: real overflow is named, a table in its own scroll box is fine", async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const run = async (html: string) => {
    await page.setContent(`<body style="margin:0">${html}</body>`);
    return page.evaluate(OFFSCREEN);
  };
  try {
    assert.deepEqual(await run(`<p>fits</p>`), []);
    const wide = await run(`<div class="hero" style="width:600px;height:10px"></div>`);
    assert.match(wide[0]!, /page scrolls sideways/);
    assert.ok(wide.some((x) => x.startsWith("div.hero")), wide.join(" | "));
    const spill = await run(`<div style="width:300px"><p class="idea">${"x".repeat(120)}</p></div>`);
    assert.ok(spill.some((x) => x.startsWith("p.idea") && x.includes("spills")), spill.join(" | "));
    assert.deepEqual(await run(`<div style="width:300px"><p style="overflow-wrap:anywhere">${"x".repeat(120)}</p></div>`), []);
    assert.deepEqual(await run(`<div style="position:relative;overflow-x:auto"><table style="width:800px"><tr><th style="text-align:right">x<span style="${srOnly}">label</span></th></tr></table></div>`), []);
  } finally {
    await browser.close();
  }
});
