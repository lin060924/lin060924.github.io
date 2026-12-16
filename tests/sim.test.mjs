import test from "node:test";
import assert from "node:assert/strict";
import { loadScripts, clone } from "./helpers.mjs";

function loadSimEngine() {
  const sandbox = loadScripts(["widgets/cli-ledger-sim.js"]);
  const widget = sandbox.PORTFOLIO_WIDGETS["cli-ledger-sim"];
  assert.ok(widget && typeof widget.createEngine === "function");
  return widget.createEngine();
}

test("test_add_record_with_validation", () => {
  const engine = loadSimEngine();
  const initialCount = engine.getState().records.length;

  engine.submit("1");
  assert.equal(engine.getState().mode, "ADD_TYPE");

  engine.submit("1");
  assert.equal(engine.getState().mode, "ADD_AMOUNT");

  // 非法输入：字母与负数应拦截并停留在 ADD_AMOUNT
  engine.submit("abc");
  assert.equal(engine.getState().mode, "ADD_AMOUNT");
  assert.ok(engine.getState().lines.some((l) => l.includes("有效的数字")));

  engine.submit("-10");
  assert.equal(engine.getState().mode, "ADD_AMOUNT");
  assert.ok(engine.getState().lines.some((l) => l.includes("大于 0")));

  engine.submit("28.5");
  assert.equal(engine.getState().mode, "ADD_CATEGORY");

  // 空分类应拦截并停留在 ADD_CATEGORY
  engine.submit("");
  assert.equal(engine.getState().mode, "ADD_CATEGORY");
  assert.ok(engine.getState().lines.some((l) => l.includes("不能为空")));

  engine.submit("餐饮");
  assert.equal(engine.getState().mode, "ADD_NOTE");

  engine.submit("晚饭");
  const state = clone(engine.getState());
  assert.equal(state.mode, "MENU");
  assert.equal(state.records.length, initialCount + 1);
  const last = state.records[state.records.length - 1];
  assert.equal(last.type, "支出");
  assert.equal(last.amount, 28.5);
  assert.equal(last.category, "餐饮");
  assert.equal(last.note, "晚饭");
});

test("test_view_records", () => {
  const engine = loadSimEngine();
  engine.submit("2");
  const state = clone(engine.getState());
  assert.equal(state.mode, "MENU");
  const text = state.lines.join("\n");
  assert.ok(text.includes("财付通 - 快捷支付"));
  assert.ok(text.includes("总收入"));
  assert.ok(text.includes("总支出"));
  assert.ok(text.includes("结余"));
});

test("test_import_conflict_skip", () => {
  const engine = loadSimEngine();
  const before = clone(engine.getState().records);

  engine.submit("4");
  assert.equal(engine.getState().mode, "IMPORT_CONFLICT");
  assert.ok(engine.getState().lines.join("\n").includes("跨平台疑似重复"));

  engine.submit("1");
  const after = clone(engine.getState());
  assert.equal(after.mode, "MENU");
  // 非冲突的 1 笔（滴滴出行）正常入账，冲突的 1 笔跳过
  assert.equal(after.records.length, before.length + 1);
  assert.ok(after.records.some((r) => r.note.includes("滴滴出行")));
  const bankRec = after.records.find((r) => r.note.includes("财付通"));
  assert.equal(bankRec.source, "银行");
});

test("test_import_conflict_replace", () => {
  const engine = loadSimEngine();
  const beforeCount = engine.getState().records.length;

  engine.submit("4");
  assert.equal(engine.getState().mode, "IMPORT_CONFLICT");

  engine.submit("2");
  const after = clone(engine.getState());
  assert.equal(after.mode, "MENU");
  // 非冲突的 1 笔入账 + 原银行记录被原地替换 => 总数 + 1
  assert.equal(after.records.length, beforeCount + 1);

  const replaced = after.records.find((r) => r.note.includes("瑞幸咖啡"));
  assert.ok(replaced, "Expected bank record to be replaced by WeChat details");
  assert.equal(replaced.source, "微信");
  assert.equal(replaced.category, "餐饮");
  assert.equal(replaced.amount, 35.5);
  assert.equal(after.records.some((r) => r.note.includes("财付通")), false);
});

test("test_import_conflict_import_all", () => {
  const engine = loadSimEngine();
  const beforeCount = engine.getState().records.length;

  engine.submit("4");
  engine.submit("3");
  const after = clone(engine.getState());
  assert.equal(after.mode, "MENU");
  // 非冲突 1 笔 + 冲突 1 笔全部导入 => 总数 + 2
  assert.equal(after.records.length, beforeCount + 2);
  assert.ok(after.records.some((r) => r.source === "银行" && r.note.includes("财付通")));
  assert.ok(after.records.some((r) => r.source === "微信" && r.note.includes("瑞幸咖啡")));
});

test("test_monthly_and_annual", () => {
  const engine = loadSimEngine();

  engine.submit("3");
  let state = clone(engine.getState());
  assert.equal(state.mode, "MENU");
  const monthlyText = state.lines.join("\n");
  assert.ok(monthlyText.includes("%"));
  assert.ok(monthlyText.includes("本月净结余"));

  engine.submit("5");
  state = clone(engine.getState());
  assert.equal(state.mode, "MENU");
  const annualText = state.lines.join("\n");
  assert.ok(annualText.includes("█"));
  assert.ok(annualText.includes("最高支出月份"));
});

test("test_invalid_menu_and_reset", () => {
  const engine = loadSimEngine();
  const initialCount = engine.getState().records.length;

  engine.submit("9");
  assert.equal(engine.getState().mode, "MENU");
  assert.ok(engine.getState().lines.some((l) => l.includes("无效选项")));

  // 中途进入添加流程后输入 R 重置
  engine.submit("1");
  assert.equal(engine.getState().mode, "ADD_TYPE");
  engine.submit("R");
  assert.equal(engine.getState().mode, "MENU");
  assert.equal(engine.getState().records.length, initialCount);

  // 新增一笔后再调用 reset()
  engine.submit("1");
  engine.submit("2");
  engine.submit("100");
  engine.submit("兼职");
  engine.submit("测试");
  assert.equal(engine.getState().records.length, initialCount + 1);
  engine.reset();
  assert.equal(engine.getState().mode, "MENU");
  assert.equal(engine.getState().records.length, initialCount);
});

test("test_xss_text_kept_literal", () => {
  const engine = loadSimEngine();
  const payload = "<script>alert(1)</script>";
  engine.submit("1");
  engine.submit("1");
  engine.submit("15");
  engine.submit("餐饮");
  engine.submit(payload);

  const state = clone(engine.getState());
  const added = state.records[state.records.length - 1];
  assert.equal(added.note, payload);
  assert.ok(state.lines.some((l) => l.includes(payload)));
});
