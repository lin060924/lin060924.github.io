import test from "node:test";
import assert from "node:assert/strict";
import { loadScripts, clone } from "./helpers.mjs";

function createMinimalSvgDoc() {
  function makeEl(tagName) {
    return {
      tagName: tagName.toUpperCase(),
      children: [],
      attributes: {},
      className: "",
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
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
      },
      get firstChild() {
        return this.children[0] || null;
      },
      setAttribute(k, v) {
        this.attributes[k] = String(v);
      },
      addEventListener() {},
      classList: {
        add() {},
        remove() {},
      },
    };
  }
  return {
    createElement(tag) {
      return makeEl(tag);
    },
    createElementNS(_ns, tag) {
      return makeEl(tag);
    },
  };
}

test("test_insights_latte_late_night_merchants_engel_and_savings", () => {
  const sandbox = loadScripts(["bill-checkup/insights.js"]);
  const { insights } = sandbox.BILL_CHECKUP;

  const records = [
    { type: "支出", amount: 18.5, category: "餐饮", source: "微信", merchant: "瑞幸咖啡", hour: 9 },
    { type: "支出", amount: 12.0, category: "餐饮", source: "微信", merchant: "瑞幸咖啡", hour: 15 },
    { type: "支出", amount: 30.0, category: "交通", source: "支付宝", merchant: "地铁出行", hour: 8 },
    { type: "支出", amount: 30.01, category: "餐饮", source: "微信", merchant: "美团外卖", hour: 23 },
    { type: "支出", amount: 19.0, category: "娱乐", source: "支付宝", merchant: "视频会员", hour: 1 },
    { type: "支出", amount: 120.0, category: "购物", source: "支付宝", merchant: "盒马鲜生", hour: 19 },
    { type: "支出", amount: 60.0, category: "医疗", source: "银行", merchant: "大药房", hour: null },
    { type: "支出", amount: 45.0, category: "学习", source: "微信", merchant: "书店", hour: 14 },
    { type: "收入", amount: 1000.0, category: "工资", source: "银行", merchant: "某公司", hour: null },
  ];

  const summary = { netExpense: 334.51, netIncome: 1000, netBalance: 665.49 };
  const res = clone(insights.computeInsights(records, summary));

  // 拿铁因子: 18.5 + 12.0 + 30.0 + 19.0 = 79.5 (4笔，不含 30.01 与收入)
  assert.equal(res.latte.count, 4);
  assert.equal(res.latte.total, 79.5);
  assert.equal(res.latte.topMerchant, "瑞幸咖啡");

  // 深夜消费: hour 23 (30.01) + hour 1 (19.0) = 49.01 (2笔)
  assert.equal(res.lateNight.hasTimeData, true);
  assert.equal(res.lateNight.count, 2);
  assert.equal(res.lateNight.total, 49.01);

  // Top 5 商户
  assert.equal(res.topMerchants.length, 5);
  assert.equal(res.topMerchants[0].name, "盒马鲜生");
  assert.equal(res.topMerchants[0].total, 120);

  // 恩格尔系数 = (18.5 + 12.0 + 30.01) / 334.51
  assert.equal(res.engel.foodTotal, 60.51);
  assert.ok(Math.abs(res.engel.ratio - 60.51 / 334.51) < 0.001);
  // 净结余率 = 665.49 / 1000
  assert.ok(Math.abs(res.savings.rate - 0.66549) < 0.001);
});

test("test_insights_bank_only_no_time_and_zero_income_zero_expense_edges", () => {
  const sandbox = loadScripts(["bill-checkup/insights.js"]);
  const { insights } = sandbox.BILL_CHECKUP;

  const bankOnly = [
    { type: "支出", amount: 200, category: "购物", source: "银行", merchant: "超市", hour: null },
  ];
  const r1 = clone(insights.computeInsights(bankOnly, { netExpense: 200, netIncome: 0, netBalance: -200 }));
  assert.equal(r1.lateNight.hasTimeData, false);
  assert.equal(r1.lateNight.count, 0);
  assert.equal(r1.savings.rate, null);

  const incomeOnly = [
    { type: "收入", amount: 5000, category: "工资", source: "银行", merchant: "公司", hour: null },
  ];
  const r2 = clone(insights.computeInsights(incomeOnly, { netExpense: 0, netIncome: 5000, netBalance: 5000 }));
  assert.equal(r2.engel.ratio, null);
  const flowRes = clone(insights.buildChannelCategoryFlows(incomeOnly));
  assert.equal(flowRes.flows.length, 0);
});

test("test_sankey_layout_and_svg_dom_without_innerhtml", () => {
  const sandbox = loadScripts(["bill-checkup/insights.js", "bill-checkup/sankey.js"]);
  const { insights, sankey } = sandbox.BILL_CHECKUP;

  const records = [
    "餐饮", "交通", "购物", "生活缴费", "娱乐", "医疗", "学习", "居住", "宠物"
  ].map((cat, idx) => ({
    type: "支出",
    amount: (idx + 1) * 50,
    category: cat,
    source: idx % 2 === 0 ? "微信" : "支付宝",
    merchant: "商户" + idx,
    hour: 12,
  }));

  const flowData = clone(insights.buildChannelCategoryFlows(records, 7));
  const targetNames = new Set(flowData.flows.map((f) => f.target));
  assert.ok(targetNames.size <= 8);
  assert.ok(targetNames.has("其他分类"));

  const layout = clone(sankey.computeSankeyLayout(flowData.flows, 760, 360));
  assert.ok(layout.leftNodes.length === 2);
  assert.ok(layout.links.length > 0);
  for (const link of layout.links) {
    assert.ok(typeof link.path === "string" && !link.path.includes("NaN"));
  }

  const doc = createMinimalSvgDoc();
  const container = doc.createElement("div");
  const statusEl = doc.createElement("div");
  sankey.renderSankeySvg(container, flowData.flows, doc, statusEl);
  assert.ok(container.children.some((c) => c.tagName === "SVG"));

  const emptyContainer = doc.createElement("div");
  sankey.renderSankeySvg(emptyContainer, [], doc, statusEl);
  assert.ok(emptyContainer.children.length === 1);
  assert.ok(emptyContainer.children[0].textContent.includes("暂无支出"));
});

test("test_sankey_small_nodes_never_overlap_labels", () => {
  const sandbox = loadScripts(["bill-checkup/sankey.js"]);
  const { sankey } = sandbox.BILL_CHECKUP;

  const skewedFlows = [
    { source: "银行", target: "生活缴费", value: 1850 },
    { source: "支付宝", target: "购物", value: 126.8 },
    { source: "微信", target: "餐饮", value: 78.4 },
    { source: "支付宝", target: "医疗", value: 58.5 },
    { source: "微信", target: "学习", value: 48.0 },
    { source: "支付宝", target: "交通", value: 40.6 },
    { source: "支付宝", target: "娱乐", value: 25.0 },
  ];

  const layout = clone(sankey.computeSankeyLayout(skewedFlows, 760, 340));
  assert.equal(layout.rightNodes.length, 7);
  for (let i = 0; i < layout.rightNodes.length - 1; i += 1) {
    const curMid = layout.rightNodes[i].y + layout.rightNodes[i].h / 2;
    const nextMid = layout.rightNodes[i + 1].y + layout.rightNodes[i + 1].h / 2;
    assert.ok(
      nextMid - curMid >= 34,
      `Right-side Sankey labels overlap between ${layout.rightNodes[i].name} and ${layout.rightNodes[i + 1].name}: pitch=${nextMid - curMid}`
    );
  }
  const last = layout.rightNodes[layout.rightNodes.length - 1];
  assert.ok(last.y + last.h <= layout.height - 14);
});

test("test_sample_data_runs_through_real_parser_and_reconciler", () => {
  const sandbox = loadScripts([
    "bill-checkup/xlsx-reader.js",
    "bill-checkup/parser.js",
    "bill-checkup/reconciler.js",
    "bill-checkup/insights.js",
    "bill-checkup/sample-data.js",
  ]);
  const { parser, reconciler, insights, sampleData } = sandbox.BILL_CHECKUP;
  const files = clone(sampleData.getSampleFiles());
  assert.equal(files.length, 3);

  const batches = files.map((f) =>
    parser.parseRowsToBatch(parser.parseCsvText(f.csvText), f.fileName, f.fileId)
  );
  const result = clone(reconciler.reconcileBatches(batches));
  const insightRes = clone(insights.computeInsights(result.activeRecords, result.summary));

  assert.ok(result.conflicts.length >= 2, `Expected >=2 conflicts, got ${result.conflicts.length}`);
  assert.ok(result.refundEvents.length >= 2, `Expected >=2 refund events, got ${result.refundEvents.length}`);
  assert.ok(result.neutralItems.length >= 2, `Expected >=2 neutral items, got ${result.neutralItems.length}`);
  assert.ok(result.neutralItems.some((n) => n.source === "银行" && n.impactsExpense));
  assert.ok(result.neutralItems.some((n) => n.source === "微信" && !n.impactsExpense));
  assert.ok(insightRes.latte.count >= 4, `Expected >=4 latte spends, got ${insightRes.latte.count}`);
  assert.equal(insightRes.lateNight.hasTimeData, true);
  assert.ok(insightRes.lateNight.count >= 2, `Expected >=2 late-night spends, got ${insightRes.lateNight.count}`);
  assert.ok(result.summary.netIncome > 0);

  const s = result.summary;
  assert.ok(Math.abs(s.rawExpense - s.netExpense - s.expenseSaved) < 0.005);
  const sumParts =
    s.neutralExpenseSaved +
    s.refundExpenseSaved +
    s.crossPlatformExpenseSaved +
    s.samePlatformExpenseSaved;
  assert.ok(Math.abs(sumParts - s.expenseSaved) < 0.005);
});
