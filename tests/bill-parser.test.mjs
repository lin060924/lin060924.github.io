import test from "node:test";
import assert from "node:assert/strict";
import { loadScripts, clone } from "./helpers.mjs";

// 真实 GBK 字节编码：
// "交易时间,收/支,金额,交易对方,商品\n2026-12-12 09:15:00,支出,29.90,\"瑞幸咖啡,拿铁\",\"生椰\"\"大杯\"\"\"\t\n"
function buildGbkSampleBytes() {
  // GBK bytes for Chinese phrases:
  // 交易时间: BD BB D2 D7 CA B1 BC E4
  // 收/支: CA D5 2F D6 A7
  // 金额: BD F0 B6 EE
  // 交易对方: BD BB D2 D7 B6 D4 B7 BD
  // 商品: C9 CC C6 B7
  // 支出: D6 A7 B3 F6
  // 瑞幸咖啡: C8 F0 D0 D2 BF A7 B7 C8
  // 拿铁: C4 C3 CC FA
  // 生椰: C9 FA D2 AC
  // 大杯: B4 F3 B1 AD
  const hexParts = [
    "BDBBD2D7CAB1BCE4", // 交易时间
    "2C",
    "CAD52FD6A7",       // 收/支
    "2C",
    "BDF0B6EE",         // 金额
    "2C",
    "BDBBD2D7B6D4B7BD", // 交易对方
    "2C",
    "C9CCC6B7",         // 商品
    "0A",
    Buffer.from("2026-12-12 09:15:00,", "ascii").toString("hex"),
    "D6A7B3F6",         // 支出
    Buffer.from(",29.90,\"", "ascii").toString("hex"),
    "C8F0D0D2BFA7B7C8", // 瑞幸咖啡
    "2C",
    "C4C3CCFA",         // 拿铁
    Buffer.from("\",\"", "ascii").toString("hex"),
    "C9FAD2AC",         // 生椰
    Buffer.from("\"\"", "ascii").toString("hex"),
    "B4F3B1AD",         // 大杯
    Buffer.from("\"\"\"\t\n", "ascii").toString("hex"),
  ];
  return new Uint8Array(Buffer.from(hexParts.join(""), "hex"));
}

test("test_decode_utf8_and_gbk_csv_with_quotes_and_tabs", () => {
  const sandbox = loadScripts(["bill-checkup/xlsx-reader.js", "bill-checkup/parser.js"]);
  const parser = sandbox.BILL_CHECKUP.parser;
  assert.ok(parser && typeof parser.decodeCsvBytes === "function");

  const utf8WithBom = new Uint8Array(
    Buffer.from("\uFEFF交易时间,商品\n2026-12-01,\"多行\n备注\"\t\n", "utf8")
  );
  const decodedUtf8 = parser.decodeCsvBytes(utf8WithBom);
  assert.ok(decodedUtf8.startsWith("交易时间"));
  const utf8Rows = clone(parser.parseCsvText(decodedUtf8));
  assert.deepEqual(utf8Rows[0], ["交易时间", "商品"]);
  assert.deepEqual(utf8Rows[1], ["2026-12-01", "多行\n备注"]);

  const gbkText = parser.decodeCsvBytes(buildGbkSampleBytes());
  const gbkRows = clone(parser.parseCsvText(gbkText));
  assert.deepEqual(gbkRows[0], ["交易时间", "收/支", "金额", "交易对方", "商品"]);
  assert.deepEqual(gbkRows[1], [
    "2026-12-12 09:15:00",
    "支出",
    "29.90",
    "瑞幸咖啡,拿铁",
    '生椰"大杯"',
  ]);
});

test("test_parse_wechat_alipay_new_legacy_and_bank_rows", () => {
  const sandbox = loadScripts(["bill-checkup/xlsx-reader.js", "bill-checkup/parser.js"]);
  const parser = sandbox.BILL_CHECKUP.parser;

  const wechatRows = [
    ["微信支付账单明细"],
    ["交易时间", "交易类型", "交易对方", "商品", "收/支", "金额(元)", "支付方式", "当前状态", "交易单号", "商户单号", "备注"],
    ["2026-12-12 23:18:05", "商户消费", "美团外卖", "夜宵烤串", "支出", "¥48.00", "招商银行", "支付成功", "wx1001", "m1", "/"],
    ["2026-12-12 10:00:00", "零钱提现", "零钱", "/", "/", "¥1000.00", "零钱", "已到账", "wx1002", "m2", "/"],
    ["2026-12-11 14:20:00", "商户消费", "京东自营", "收纳盒", "支出", "¥168.00", "零钱", "已退款(￥40.00)", "wx1003", "m3", "/"],
    ["2026-12-10 09:00:00", "商户消费", "某店铺", "取消订单", "支出", "¥50.00", "零钱", "交易关闭", "wx1004", "m4", "/"],
  ];
  const wxBatch = clone(parser.parseRowsToBatch(wechatRows, "wx.csv", "f1"));
  assert.equal(wxBatch.source, "微信");
  assert.equal(wxBatch.candidates.length, 2);
  assert.equal(wxBatch.candidates[0].date, "2026-12-12");
  assert.equal(wxBatch.candidates[0].time, "23:18");
  assert.equal(wxBatch.candidates[0].hour, 23);
  assert.equal(wxBatch.candidates[0].category, "餐饮");
  assert.equal(wxBatch.candidates[1].amount, 128);
  assert.equal(wxBatch.candidates[1]._partialRefundApplied, 40);
  assert.equal(wxBatch.neutralSkipped.length, 1);
  assert.equal(wxBatch.neutralSkipped[0].impactsExpense, false);
  assert.equal(wxBatch.neutralSkipped[0].restorable, false);
  assert.equal(wxBatch.invalidSkipped.length, 1);

  const alipayLegacyRows = [
    ["交易号", "商户订单号", "交易创建时间", "交易来源地", "类型", "交易对方", "商品名称", "金额（元）", "收/支", "交易状态", "成功退款（元）", "备注"],
    ["ali01", "m1", "2026-12-08 11:30:00", "淘宝", "即时到账交易", "淘宝旗舰店", "保暖外套", "299.00", "支出", "已全额退款", "299.00", ""],
    ["ali02", "m2", "2026-12-09 18:10:00", "淘宝", "即时到账交易", "盒马鲜生", "水果牛奶", "88.00", "支出", "交易成功", "0.00", ""],
  ];
  const aliBatch = clone(parser.parseRowsToBatch(alipayLegacyRows, "ali.csv", "f2"));
  assert.equal(aliBatch.source, "支付宝");
  assert.equal(aliBatch.skippedFullRefunds.length, 1);
  assert.equal(aliBatch.candidates.length, 1);
  assert.equal(aliBatch.candidates[0].category, "购物");

  const bankRows = [
    ["交易日期", "支出金额", "收入金额", "对方户名", "摘要", "流水号"],
    ["2026-12-05", "2500.00", "", "招商银行信用卡", "信用卡还款", "bk01"],
    ["2026-12-06", "2200.00", "", "房东陈先生", "房租转账", "bk02"],
    ["2026-12-07", "3000.00", "", "建行个贷", "房贷还款", "bk03"],
    ["2026-12-08", "", "8500.00", "某科技公司", "代发工资", "bk04"],
  ];
  const bkBatch = clone(parser.parseRowsToBatch(bankRows, "bank.csv", "f3"));
  assert.equal(bkBatch.source, "银行");
  assert.equal(bkBatch.neutralSkipped.length, 1);
  assert.equal(bkBatch.neutralSkipped[0].amount, 2500);
  assert.equal(bkBatch.neutralSkipped[0].impactsExpense, true);
  assert.equal(bkBatch.neutralSkipped[0].restorable, true);
  assert.equal(bkBatch.candidates.length, 3);
  assert.equal(bkBatch.candidates[0].time, "");
  assert.equal(bkBatch.candidates[0].hour, null);
  assert.equal(bkBatch.candidates[2].type, "收入");
  assert.equal(bkBatch.candidates[2].category, "工资");
});

test("test_parse_file_buffer_rejects_xls_and_pdf_with_chinese_guidance", async () => {
  const sandbox = loadScripts(["bill-checkup/xlsx-reader.js", "bill-checkup/parser.js"]);
  const parser = sandbox.BILL_CHECKUP.parser;

  await assert.rejects(
    () => parser.parseFileBuffer(new Uint8Array([1, 2, 3]), "old.xls", "fx1"),
    /另存为 \.xlsx 或 \.csv/
  );
  await assert.rejects(
    () => parser.parseFileBuffer(new Uint8Array([1, 2, 3]), "bank.pdf", "fx2"),
    /暂不支持直接解析 \.pdf/
  );
});
