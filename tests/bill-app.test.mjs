import test from "node:test";
import assert from "node:assert/strict";
import { loadScripts, clone } from "./helpers.mjs";

function createWorkbenchDoc() {
  const byId = new Map();

  function makeEl(tagName, id = "") {
    const listeners = {};
    const el = {
      tagName: tagName.toUpperCase(),
      id,
      children: [],
      attributes: {},
      className: "",
      hidden: false,
      disabled: false,
      value: "",
      checked: false,
      type: "",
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
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
      },
      get firstChild() {
        return this.children[0] || null;
      },
      setAttribute(k, v) {
        this.attributes[k] = String(v);
        if (k === "id") {
          this.id = String(v);
          byId.set(this.id, this);
        }
      },
      getAttribute(k) {
        return this.attributes[k] ?? null;
      },
      addEventListener(type, fn) {
        listeners[type] = listeners[type] || [];
        listeners[type].push(fn);
      },
      dispatch(type, evt = {}) {
        for (const fn of listeners[type] || []) {
          fn(evt);
        }
      },
      classList: {
        _set: new Set(),
        add(c) {
          this._set.add(c);
        },
        remove(c) {
          this._set.delete(c);
        },
        toggle(c, force) {
          if (force === undefined) {
            if (this._set.has(c)) this._set.delete(c);
            else this._set.add(c);
          } else if (force) {
            this._set.add(c);
          } else {
            this._set.delete(c);
          }
        },
        contains(c) {
          return this._set.has(c);
        },
      },
      querySelectorAll() {
        return [];
      },
      focus() {},
      click() {},
    };
    if (id) byId.set(id, el);
    return el;
  }

  const requiredIds = [
    "theme-toggle",
    "drop-zone",
    "file-input",
    "load-sample-btn",
    "clear-all-btn",
    "loaded-files",
    "import-error",
    "workspace-results",
    "summary-raw-expense",
    "summary-net-expense",
    "summary-expense-saved",
    "summary-net-income",
    "summary-net-balance",
    "summary-active-count",
    "note-neutral-value",
    "note-neutral-sub",
    "note-neutral-list",
    "note-refund-value",
    "note-refund-sub",
    "note-refund-list",
    "note-dup-value",
    "note-dup-sub",
    "note-dup-list",
    "conflicts-section",
    "conflicts-summary",
    "accept-all-conflicts-btn",
    "conflicts-list",
    "sankey-container",
    "sankey-status",
    "insights-grid",
    "filter-source",
    "filter-type",
    "filter-category",
    "filter-search",
    "export-csv-btn",
    "rules-bar",
    "rules-list",
    "reset-rules-btn",
    "records-count",
    "records-tbody",
    "show-all-records-btn",
  ];
  for (const id of requiredIds) {
    makeEl("div", id);
  }

  return {
    documentElement: makeEl("html"),
    body: makeEl("body"),
    getElementById(id) {
      return byId.get(id) || null;
    },
    createElement(tag) {
      return makeEl(tag);
    },
    createElementNS(_ns, tag) {
      return makeEl(tag);
    },
  };
}

function collectText(node) {
  let acc = node.textContent || "";
  for (const ch of node.children || []) {
    acc += "\n" + collectText(ch);
  }
  return acc;
}

test("test_app_sample_load_conflict_toggle_neutral_restore_and_category_rule", () => {
  const storageKeysWritten = [];
  const mockStorage = {
    _data: {},
    getItem(k) {
      return this._data[k] ?? null;
    },
    setItem(k, v) {
      storageKeysWritten.push(k);
      this._data[k] = String(v);
    },
  };

  const sandbox = loadScripts(
    [
      "bill-checkup/xlsx-reader.js",
      "bill-checkup/parser.js",
      "bill-checkup/reconciler.js",
      "bill-checkup/insights.js",
      "bill-checkup/sankey.js",
      "bill-checkup/sample-data.js",
      "bill-checkup/app.js",
    ],
    { localStorage: mockStorage }
  );

  const doc = createWorkbenchDoc();
  const ctrl = sandbox.BILL_CHECKUP.app.initBillCheckupApp(doc, sandbox);
  ctrl.loadSamplePack();

  const s1 = clone(ctrl.getState());
  assert.ok(s1.result.summary.rawExpense > s1.result.summary.netExpense);
  assert.ok(s1.result.conflicts.length >= 2);
  const initialNet = s1.result.summary.netExpense;
  const firstConflict = s1.result.conflicts[0];

  // 切换第一组冲突为 keep_both
  ctrl.setConflictDecision(firstConflict.id, "keep_both", true);
  const s2 = clone(ctrl.getState());
  assert.ok(
    Math.abs(s2.result.summary.netExpense - (initialNet + firstConflict.tpRecord.amount)) < 0.01
  );
  assert.equal(s2.result.summary.pendingConflictCount, s1.result.summary.pendingConflictCount - 1);

  // 一键采纳全部推荐
  ctrl.acceptAllRecommended();
  const s3 = clone(ctrl.getState());
  assert.equal(s3.result.summary.pendingConflictCount, 0);
  assert.ok(Math.abs(s3.result.summary.netExpense - initialNet) < 0.01);

  // 恢复银行信用卡还款中性项 (+2500)
  const ccItem = s3.result.neutralItems.find((n) => n.source === "银行" && n.amount === 2500);
  assert.ok(ccItem);
  ctrl.toggleNeutralRestore(ccItem.id);
  const s4 = clone(ctrl.getState());
  assert.ok(Math.abs(s4.result.summary.netExpense - (initialNet + 2500)) < 0.01);

  // 轻点改分类并同步生成商户规则
  const studyRec = s4.result.activeRecords.find((r) => r.merchant === "星辰自习室");
  assert.ok(studyRec);
  ctrl.updateRecordCategory(studyRec.uid, "学习", true);
  const s5 = clone(ctrl.getState());
  const updatedRec = s5.result.activeRecords.find((r) => r.uid === studyRec.uid);
  assert.equal(updatedRec.category, "学习");
  assert.equal(s5.merchantRules.length, 1);

  // 重置规则后恢复原分类
  ctrl.resetCategoryRules();
  const s6 = clone(ctrl.getState());
  assert.equal(s6.merchantRules.length, 0);
  const restoredCatRec = s6.result.activeRecords.find((r) => r.uid === studyRec.uid);
  assert.equal(restoredCatRec.category, restoredCatRec.defaultCategory);

  // 仅允许 localStorage 写入 portfolio-theme，绝不写入任何账单或商户数据
  for (const key of storageKeysWritten) {
    assert.equal(key, "portfolio-theme");
  }

  // 导出 CSV 可用且带 BOM
  const csv = ctrl.buildExportCsv();
  assert.equal(csv.charCodeAt(0), 0xfeff);
});

test("test_app_renders_xss_merchant_safely_without_innerhtml", async () => {
  const sandbox = loadScripts([
    "bill-checkup/xlsx-reader.js",
    "bill-checkup/parser.js",
    "bill-checkup/reconciler.js",
    "bill-checkup/insights.js",
    "bill-checkup/sankey.js",
    "bill-checkup/sample-data.js",
    "bill-checkup/app.js",
  ]);
  const doc = createWorkbenchDoc();
  const ctrl = sandbox.BILL_CHECKUP.app.initBillCheckupApp(doc, sandbox);

  const xssPayload = "<img src=x onerror=alert(1)>";
  const csv = [
    "交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,备注",
    `2026-12-12 10:00:00,商户消费,${xssPayload},测试商品,支出,¥19.90,零钱,支付成功,wx_xss_1,/`,
  ].join("\n");

  const fakeFile = {
    name: "xss.csv",
    async arrayBuffer() {
      const buf = Buffer.from(csv, "utf8");
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    },
  };
  await ctrl.loadFiles([fakeFile]);

  const tbodyText = collectText(doc.getElementById("records-tbody"));
  assert.ok(tbodyText.includes(xssPayload));
});
