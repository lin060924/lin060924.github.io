import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { ROOT_DIR, loadScripts, clone } from "./helpers.mjs";

const ALLOWED_BLOCK_TYPES = new Set([
  "paragraph",
  "bullets",
  "table",
  "image",
  "timeline",
  "terminal",
  "links",
  "widget",
]);

test("test_portfolio_schema", () => {
  const sandbox = loadScripts(["data/portfolio.js"]);
  const data = clone(sandbox.PORTFOLIO_DATA);

  assert.equal(data.hero.handle, "lin060924");
  assert.ok(Array.isArray(data.hero.roles) && data.hero.roles.length >= 2);
  for (const role of data.hero.roles) {
    assert.ok(role.label && role.tagline);
  }

  assert.ok(Array.isArray(data.projects) && data.projects.length >= 3);
  const billCheckup = data.projects.find((p) => p.id === "bill-checkup");
  const prdTeardown = data.projects.find((p) => p.id === "ledger-prd-teardown");
  const cliLedger = data.projects.find((p) => p.id === "cli-ledger");
  assert.ok(billCheckup, "Portfolio must include bill-checkup project");
  assert.ok(prdTeardown, "Portfolio must include ledger-prd-teardown PRD case study");
  assert.ok(cliLedger, "Portfolio must include cli-ledger project");
  assert.equal(billCheckup.category, "产品落地");
  assert.equal(billCheckup.liveUrl, "./bill-checkup/");
  assert.ok(billCheckup.liveLabel && billCheckup.tabs.length >= 3);
  assert.equal(prdTeardown.category, "产品拆解");
  assert.ok(prdTeardown.tabs.length >= 3);
  assert.equal(cliLedger.category, "产品落地");

  let hasWidget = false;
  let hasFlowImage = false;
  let hasPrdWireframe = false;
  for (const project of data.projects) {
    for (const tab of project.tabs) {
      for (const block of tab.blocks) {
        assert.ok(ALLOWED_BLOCK_TYPES.has(block.type), `Unsupported block type: ${block.type}`);
        if (block.type === "widget" && block.widget === "cli-ledger-sim") {
          hasWidget = true;
        }
        if (block.type === "image" && block.src === "assets/cli-ledger-flow.svg") {
          hasFlowImage = true;
        }
        if (block.type === "image" && block.src === "assets/prd-import-wireframe.svg") {
          hasPrdWireframe = true;
        }
        if (block.type === "image") {
          assert.ok(
            fs.existsSync(path.join(ROOT_DIR, block.src)),
            `Referenced image must exist on disk: ${block.src}`
          );
        }
      }
    }
  }

  assert.ok(hasWidget, "cli-ledger must include cli-ledger-sim widget");
  assert.ok(hasFlowImage, "cli-ledger must include assets/cli-ledger-flow.svg image");
  assert.ok(hasPrdWireframe, "ledger-prd-teardown must include assets/prd-import-wireframe.svg image");

  assert.equal(data.contact.openToWork, false);
  assert.equal(data.contact.email, "");
  assert.equal(data.contact.wechat, "");
  assert.equal(data.contact.realName, "");
  assert.equal(data.timeline.enabled, false);
});
