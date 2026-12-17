import test from "node:test";
import assert from "node:assert/strict";
import { loadScripts, clone } from "./helpers.mjs";

function makeBatches(parser) {
  const wechatRows = [
    ["交易时间", "交易类型", "交易对方", "商品", "收/支", "金额(元)", "支付方式", "当前状态", "交易单号", "备注"],
    ["2026-12-12 09:20:00", "商户消费", "瑞幸咖啡", "生椰拿铁", "支出", "¥29.90", "招商银行", "支付成功", "wx1", "/"],
    ["2026-12-10 10:00:00", "商户消费", "优衣库", "外套", "支出", "¥299.00", "零钱", "已全额退款", "wx2", "/"],
    ["2026-12-11 11:00:00", "退款", "优衣库", "外套退款", "收入", "¥299.00", "零钱", "已存入零钱", "wx3", "/"],
    ["2026-12-09 14:00:00", "商户消费", "京东自营", "收纳盒", "支出", "¥168.00", "零钱", "已退款(￥40.00)", "wx4", "/"],
    ["2026-12-10 15:00:00", "退款", "京东自营", "收纳盒退款", "收入", "¥40.00", "零钱", "已存入零钱", "wx5", "/"],
    ["2026-12-08 16:00:00", "零钱提现", "零钱", "/", "/", "¥1000.00", "零钱", "已到账", "wx6", "/"],
    ["2026-12-12 09:20:00", "商户消费", "瑞幸咖啡", "生椰拿铁", "支出", "¥29.90", "招商银行", "支付成功", "wx1", "/"], // 同平台重复
  ];

  const alipayRows = [
    ["交易时间", "交易分类", "交易对方", "商品说明", "收/支", "金额", "交易状态", "交易订单号", "备注"],
    ["2026-12-05 18:30:00", "餐饮美食", "某商户退款", "上月订单退款", "收入", "55.00", "退款成功", "ali1", ""],
    ["2026-12-06 12:00:00", "交通出行", "滴滴出行", "快车", "支出", "24.50", "交易成功", "ali2", ""],
  ];

  const bankRows = [
    ["交易日期", "支出金额", "收入金额", "对方户名", "摘要", "流水号"],
    ["2026-12-12", "29.90", "", "财付通", "快捷支付", "bk1"],
    ["2026-12-05", "2500.00", "", "招商银行信用卡", "信用卡还款", "bk2"],
    ["2026-12-01", "", "8500.00", "某公司", "代发工资", "bk3"],
  ];

  return {
    wechat: parser.parseRowsToBatch(wechatRows, "wx.csv", "f-wx"),
    alipay: parser.parseRowsToBatch(alipayRows, "ali.csv", "f-ali"),
    bank: parser.parseRowsToBatch(bankRows, "bk.csv", "f-bk"),
  };
}

function assertAccountingIdentity(s) {
  assert.ok(
    Math.abs(s.rawExpense - s.netExpense - s.expenseSaved) < 0.005,
    `raw(${s.rawExpense}) - net(${s.netExpense}) !== saved(${s.expenseSaved})`
  );
  const partsSum =
    s.neutralExpenseSaved +
    s.refundExpenseSaved +
    s.crossPlatformExpenseSaved +
    s.samePlatformExpenseSaved;
  assert.ok(
    Math.abs(partsSum - s.expenseSaved) < 0.005,
    `parts(${partsSum}) !== saved(${s.expenseSaved})`
  );
}

test("test_accounting_identity_exact_to_the_penny_and_order_independence", () => {
  const sandbox = loadScripts([
    "bill-checkup/xlsx-reader.js",
    "bill-checkup/parser.js",
    "bill-checkup/reconciler.js",
  ]);
  const { parser, reconciler } = sandbox.BILL_CHECKUP;
  const b1 = makeBatches(parser);
  const b2 = makeBatches(parser);

  const resA = clone(reconciler.reconcileBatches([b1.wechat, b1.alipay, b1.bank]));
  const resB = clone(reconciler.reconcileBatches([b2.bank, b2.alipay, b2.wechat]));

  assert.equal(resA.summary.netExpense, resB.summary.netExpense);
  assert.equal(resA.summary.netIncome, resB.summary.netIncome);
  assert.equal(resA.conflicts.length, 1);
  assert.equal(resB.conflicts.length, 1);
  assert.equal(resA.conflicts[0].id, resB.conflicts[0].id);

  // 真实净支出 = 29.90 (瑞幸) + 128.00 (京东净额) + 24.50 (滴滴) = 182.40
  assert.equal(resA.summary.netExpense, 182.4);
  // 真实净收入 = 8500.00 (工资) + 55.00 (跨月退款保留) = 8555.00
  assert.equal(resA.summary.netIncome, 8555);
  // 微信零钱提现 ¥1000 计入 neutralNonExpenseAmount 而非 rawExpense
  assert.equal(resA.summary.neutralNonExpenseAmount, 1000);
  assert.equal(resA.summary.neutralExpenseSaved, 2500);
  assert.equal(resA.summary.refundExpenseSaved, 339); // 299 + 40
  assert.equal(resA.summary.crossPlatformExpenseSaved, 29.9);
  assert.equal(resA.summary.samePlatformExpenseSaved, 29.9);
  assertAccountingIdentity(resA.summary);
  assertAccountingIdentity(resB.summary);
});

test("test_conflict_decisions_and_neutral_restore_recalculate_live", () => {
  const sandbox = loadScripts([
    "bill-checkup/xlsx-reader.js",
    "bill-checkup/parser.js",
    "bill-checkup/reconciler.js",
  ]);
  const { parser, reconciler } = sandbox.BILL_CHECKUP;
  const b = makeBatches(parser);

  const base = clone(reconciler.reconcileBatches([b.wechat, b.alipay, b.bank]));
  const conflictId = base.conflicts[0].id;
  assert.equal(base.summary.pendingConflictCount, 1);
  assert.equal(base.conflicts[0].choice, "keep_tp");
  assert.equal(base.conflicts[0].confirmed, false);

  // 1. 保留银行记录
  const keepBank = clone(
    reconciler.reconcileBatches([b.wechat, b.alipay, b.bank], {
      conflictDecisions: { [conflictId]: { choice: "keep_bank", confirmed: true } },
    })
  );
  assert.equal(keepBank.summary.pendingConflictCount, 0);
  assert.equal(keepBank.summary.netExpense, 182.4);
  assert.ok(keepBank.activeRecords.some((r) => r.source === "银行" && r.amount === 29.9));
  assert.ok(!keepBank.activeRecords.some((r) => r.source === "微信" && r.amount === 29.9));
  assertAccountingIdentity(keepBank.summary);

  // 2. 两笔都保留
  const keepBoth = clone(
    reconciler.reconcileBatches([b.wechat, b.alipay, b.bank], {
      conflictDecisions: { [conflictId]: { choice: "keep_both", confirmed: true } },
    })
  );
  assert.equal(keepBoth.summary.crossPlatformExpenseSaved, 0);
  assert.equal(keepBoth.summary.netExpense, 212.3);
  assertAccountingIdentity(keepBoth.summary);

  // 3. 恢复银行信用卡还款中性项
  const creditCardItem = base.neutralItems.find((n) => n.amount === 2500);
  assert.ok(creditCardItem && creditCardItem.restorable);
  const restored = clone(
    reconciler.reconcileBatches([b.wechat, b.alipay, b.bank], {
      restoredNeutralIds: [creditCardItem.id],
    })
  );
  assert.equal(restored.summary.neutralExpenseSaved, 0);
  assert.equal(restored.summary.netExpense, 2682.4);
  assertAccountingIdentity(restored.summary);
});

test("test_category_overrides_and_merchant_rules_priority", () => {
  const sandbox = loadScripts([
    "bill-checkup/xlsx-reader.js",
    "bill-checkup/parser.js",
    "bill-checkup/reconciler.js",
  ]);
  const { parser, reconciler } = sandbox.BILL_CHECKUP;
  const rows = [
    ["交易时间", "交易类型", "交易对方", "商品", "收/支", "金额(元)", "支付方式", "当前状态", "交易单号", "备注"],
    ["2026-12-01 09:00:00", "商户消费", "星辰自习室", "日卡", "支出", "¥35.00", "零钱", "支付成功", "w1", "/"],
    ["2026-12-03 09:00:00", "商户消费", "星辰自习室", "周卡", "支出", "¥99.00", "零钱", "支付成功", "w2", "/"],
  ];
  const batch = parser.parseRowsToBatch(rows, "wx.csv", "f1");
  const base = clone(reconciler.reconcileBatches([batch]));
  assert.equal(base.activeRecords[0].category, "其他支出");

  const withRule = clone(
    reconciler.reconcileBatches([batch], {
      merchantRules: [{ id: "r1", keyword: "星辰自习室", category: "学习", type: "支出" }],
    })
  );
  assert.equal(withRule.activeRecords[0].category, "学习");
  assert.equal(withRule.activeRecords[1].category, "学习");

  // 单条覆盖优先于商户规则
  const targetUid = withRule.activeRecords[0].uid;
  const withOverride = clone(
    reconciler.reconcileBatches([batch], {
      merchantRules: [{ id: "r1", keyword: "星辰自习室", category: "学习", type: "支出" }],
      recordCategoryOverrides: { [targetUid]: "娱乐" },
    })
  );
  const overridden = withOverride.activeRecords.find((r) => r.uid === targetUid);
  const other = withOverride.activeRecords.find((r) => r.uid !== targetUid);
  assert.equal(overridden.category, "娱乐");
  assert.equal(other.category, "学习");
});

test("test_export_clean_csv_utf8_bom_and_formula_injection_guard", () => {
  const sandbox = loadScripts([
    "bill-checkup/xlsx-reader.js",
    "bill-checkup/parser.js",
    "bill-checkup/reconciler.js",
  ]);
  const { reconciler } = sandbox.BILL_CHECKUP;
  const csv = reconciler.exportCleanCsv([
    {
      date: "2026-12-12",
      time: "09:15",
      type: "支出",
      amount: 12.5,
      category: "餐饮",
      source: "微信",
      note: "=CMD|' /C calc'!A0",
      tag: "",
    },
    {
      date: "2026-12-12",
      time: "",
      type: "支出",
      amount: 5,
      category: "其他支出",
      source: "银行",
      note: "+100,-test,@evil",
      tag: "-flag",
    },
  ]);

  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.ok(csv.includes("日期,时间,收/支,金额(元),分类,渠道,商户与备注,对账标记"));
  assert.ok(csv.includes("'=CMD|' /C calc'!A0"));
  assert.ok(csv.includes("\"'+100,-test,@evil\""));
  assert.ok(csv.includes("'-flag"));
});
