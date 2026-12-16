import test from "node:test";
import assert from "node:assert/strict";
import { loadScripts, clone } from "./helpers.mjs";

function createMinimalDoc() {
  function makeEl(tagName) {
    const el = {
      tagName: tagName.toUpperCase(),
      children: [],
      attributes: {},
      className: "",
      style: {},
      dataset: {},
      _text: "",
      get textContent() {
        return this._text;
      },
      set textContent(v) {
        this._text = String(v == null ? "" : v);
      },
      set innerHTML(_) {
        throw new Error("innerHTML is forbidden");
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      setAttribute(k, v) {
        this.attributes[k] = String(v);
      },
      addEventListener() {}
    };
    return el;
  }
  return {
    createElement(tag) {
      return makeEl(tag);
    }
  };
}

function collectText(node) {
  let acc = node.textContent || "";
  for (const child of node.children || []) {
    acc += "\n" + collectText(child);
  }
  return acc;
}

test("test_render_all_block_types", () => {
  const sandbox = loadScripts(["app.js"]);
  const app = sandbox.PORTFOLIO_APP;
  assert.ok(app && typeof app.renderBlock === "function");

  const doc = createMinimalDoc();
  const xss = "<img src=x onerror=alert(1)>";
  let mounted = false;
  const mockWidgets = {
    "demo-widget": {
      mount(container) {
        mounted = true;
        const p = doc.createElement("p");
        p.textContent = "widget-ok";
        container.appendChild(p);
      }
    }
  };

  const blocks = [
    { type: "paragraph", heading: "小节标题", text: "正文内容 " + xss },
    { type: "bullets", heading: "要点", items: ["第一条", "第二条 " + xss] },
    { type: "table", heading: "对比表", columns: ["列A", "列B"], rows: [["值1", xss]] },
    { type: "image", src: "assets/cli-ledger-flow.svg", alt: "流程图", caption: "图注 " + xss },
    { type: "timeline", heading: "演进", items: [{ stage: "v1", detail: "上线 " + xss }] },
    { type: "terminal", heading: "终端", code: "$ python ledger.py\n" + xss },
    { type: "links", heading: "链接", items: [{ label: "仓库", url: "https://github.com/lin060924", note: xss }] },
    { type: "widget", widget: "demo-widget" }
  ];

  for (const b of blocks) {
    const el = app.renderBlock(b, doc, mockWidgets);
    assert.ok(el, `Expected element for block type ${b.type}`);
    const txt = collectText(el);
    if (b.type === "widget") {
      assert.ok(mounted);
      assert.ok(txt.includes("widget-ok"));
    } else {
      assert.ok(txt.includes(xss), `Expected literal escaped text in ${b.type}`);
    }
  }
});

test("test_filter_projects", () => {
  const sandbox = loadScripts(["app.js"]);
  const app = sandbox.PORTFOLIO_APP;
  const projects = [
    { id: "a", category: "产品落地" },
    { id: "b", category: "产品拆解" },
    { id: "c", category: "产品落地" }
  ];

  assert.equal(clone(app.filterProjects(projects, "全部")).length, 3);
  assert.equal(clone(app.filterProjects(projects, "产品落地")).length, 2);
  assert.equal(clone(app.filterProjects(projects, "产品拆解")).length, 1);
  assert.equal(clone(app.filterProjects(projects, "不存在")).length, 0);
});

test("test_visible_sections", () => {
  const sandbox = loadScripts(["data/portfolio.js", "app.js"]);
  const app = sandbox.PORTFOLIO_APP;
  const data = clone(sandbox.PORTFOLIO_DATA);

  const def = clone(app.visibleSections(data));
  assert.equal(def.timeline, false);
  assert.equal(def.contactDetails, false);
  assert.equal(def.fields.length, 0);

  const enabled = clone(
    app.visibleSections({
      timeline: { enabled: true, items: [{ period: "2026", title: "阶段" }] },
      contact: {
        openToWork: true,
        realName: "占位姓名",
        email: "demo@example.com",
        wechat: ""
      }
    })
  );
  assert.equal(enabled.timeline, true);
  assert.equal(enabled.contactDetails, true);
  assert.equal(enabled.fields.length, 2);
  assert.ok(enabled.fields.includes("realName"));
  assert.ok(enabled.fields.includes("email"));
});
