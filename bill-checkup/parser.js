(function (global) {
  "use strict";

  var ns = (global.BILL_CHECKUP = global.BILL_CHECKUP || {});

  var TYPE_EXPENSE = "支出";
  var TYPE_INCOME = "收入";

  var SOURCE_WECHAT = "微信";
  var SOURCE_ALIPAY = "支付宝";
  var SOURCE_BANK = "银行";

  var DEFAULT_EXPENSE_CATEGORIES = [
    "餐饮",
    "交通",
    "购物",
    "生活缴费",
    "娱乐",
    "医疗",
    "学习",
    "居住",
    "其他支出"
  ];

  var DEFAULT_INCOME_CATEGORIES = [
    "工资",
    "理财",
    "退款",
    "转账红包",
    "其他收入"
  ];

  var ALIPAY_CATEGORY_MAP = {
    "餐饮美食": "餐饮",
    "交通出行": "交通",
    "日用百货": "购物",
    "服饰装扮": "购物",
    "数码电器": "购物",
    "充值缴费": "生活缴费",
    "住房物业": "居住",
    "医疗健康": "医疗",
    "文化休闲": "娱乐",
    "运动户外": "娱乐",
    "教育培训": "学习",
    "工资理财": "理财",
    "投资理财": "理财"
  };

  var EXPENSE_KEYWORD_RULES = [
    ["餐饮", ["美团", "饿了么", "瑞幸", "星巴克", "肯德基", "麦当劳", "蜜雪", "喜茶", "茶百道", "霸王茶姬", "餐饮", "饭店", "外卖", "咖啡", "奶茶", "食堂", "火锅", "烧烤", "拉面", "早餐", "午餐", "晚餐", "夜宵", "烘焙", "面包"]],
    ["交通", ["滴滴", "打车", "高德", "地铁", "公交", "12306", "铁路", "火车", "航空", "机票", "加油", "石化", "石油", "停车", "高速", "etc", "哈啰", "青桔", "单车", "出行"]],
    ["购物", ["淘宝", "天猫", "京东", "拼多多", "抖音", "唯品会", "超市", "便利店", "盒马", "山姆", "沃尔玛", "永辉", "罗森", "全家", "7-11", "屈臣氏", "百货", "商城"]],
    ["生活缴费", ["电费", "水费", "燃气", "国家电网", "话费", "中国移动", "中国联通", "中国电信", "宽带", "物业", "房租", "供暖"]],
    ["娱乐", ["电影", "猫眼", "淘票票", "网易云", "qq音乐", "腾讯视频", "爱奇艺", "哔哩哔哩", "bilibili", "steam", "游戏", "会员", "ktv"]],
    ["医疗", ["医院", "药房", "药店", "门诊", "体检", "诊所", "挂号", "医疗"]],
    ["学习", ["书店", "当当", "课程", "考试", "培训", "知乎", "极客时间"]]
  ];

  var INCOME_KEYWORD_RULES = [
    ["工资", ["工资", "代发", "薪资", "薪酬", "奖金", "津贴", "报销"]],
    ["理财", ["利息", "结息", "理财", "基金", "分红", "收益", "余额宝"]],
    ["退款", ["退款", "退货", "返还", "冲正"]],
    ["转账红包", ["红包", "转账", "收款"]]
  ];

  var GENERIC_RAW_CATEGORIES = {
    "商户消费": true,
    "扫二维码付款": true,
    "消费": true,
    "支出": true,
    "收入": true,
    "即时到账交易": true,
    "即时到账": true,
    "担保交易": true
  };

  // 窄边界无歧义内部资金流转与信用/理财划转关键词（绝不拦截单独的“转账”或“还款”）
  var NARROW_NEUTRAL_KEYWORDS = [
    "零钱充值",
    "零钱提现",
    "零钱通",
    "信用卡还款",
    "花呗还款",
    "白条还款",
    "理财通",
    "余额宝转入",
    "余额宝转出",
    "基金申购",
    "基金赎回",
    "理财购买",
    "理财赎回"
  ];

  var FULL_REFUND_STATUSES = ["已全额退款", "对方已退还", "已退全款", "已撤回"];
  var ALIPAY_FULL_REFUND_STATUSES = ["已全额退款", "退款成功"];

  var BANK_DATE_COLS = ["交易日期", "记账日期", "交易时间", "日期", "发生日期"];
  var BANK_AMOUNT_COLS = ["交易金额", "发生额", "金额", "金额(元)", "金额（元）"];
  var BANK_EXPENSE_COLS = ["支出", "支出金额", "支出(元)", "借方发生额", "借方金额", "转出金额"];
  var BANK_INCOME_COLS = ["收入", "收入金额", "收入(元)", "贷方发生额", "贷方金额", "转入金额"];
  var BANK_DIRECTION_COLS = ["收/支", "收支标志", "借贷标志", "交易方向", "资金流向"];
  var BANK_COUNTERPARTY_COLS = ["对方户名", "交易对方", "对手名称", "对方名称", "对方账号名称"];
  var BANK_SUMMARY_COLS = ["摘要", "交易摘要", "交易说明", "附言", "用途", "备注", "商品说明", "交易类型"];
  var BANK_TX_ID_COLS = ["流水号", "交易流水号", "交易单号", "凭证号", "核心流水号"];

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function roundMoney(v) {
    return Math.round(v * 100) / 100;
  }

  function trimCell(s) {
    return String(s == null ? "" : s).replace(/^[\t \r]+|[\t \r]+$/g, "");
  }

  function dedupJoin(parts) {
    var seen = {};
    var out = [];
    for (var i = 0; i < parts.length; i += 1) {
      var p = trimCell(parts[i]);
      if (!p || p === "/" || seen[p]) continue;
      seen[p] = true;
      out.push(p);
    }
    return out.join(" - ");
  }

  function decodeCsvBytes(input) {
    var bytes =
      input instanceof Uint8Array
        ? input
        : input instanceof ArrayBuffer
          ? new Uint8Array(input)
          : null;
    if (!bytes) {
      throw new Error("无法读取 CSV 文件内容。");
    }

    var text = null;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (e) {
      try {
        text = new TextDecoder("gb18030").decode(bytes);
      } catch (e2) {
        text = new TextDecoder("utf-8").decode(bytes);
      }
    }

    if (text && text.charCodeAt(0) === 0xfeff) {
      text = text.slice(1);
    }
    return text || "";
  }

  function parseCsvText(text) {
    var rows = [];
    var row = [];
    var cell = "";
    var inQuotes = false;
    var i = 0;
    var len = text.length;

    while (i < len) {
      var ch = text.charAt(i);
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < len && text.charAt(i + 1) === '"') {
            cell += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i += 1;
          continue;
        }
        cell += ch;
        i += 1;
      } else {
        if (ch === '"' && cell.length === 0) {
          inQuotes = true;
          i += 1;
        } else if (ch === ",") {
          row.push(trimCell(cell));
          cell = "";
          i += 1;
        } else if (ch === "\r") {
          row.push(trimCell(cell));
          rows.push(row);
          row = [];
          cell = "";
          if (i + 1 < len && text.charAt(i + 1) === "\n") {
            i += 2;
          } else {
            i += 1;
          }
        } else if (ch === "\n") {
          row.push(trimCell(cell));
          rows.push(row);
          row = [];
          cell = "";
          i += 1;
        } else {
          cell += ch;
          i += 1;
        }
      }
    }

    if (cell.length > 0 || row.length > 0) {
      row.push(trimCell(cell));
      rows.push(row);
    }

    return rows;
  }

  function parseDateAndTime(raw) {
    var cleaned = trimCell(raw);
    if (!cleaned) return null;

    var y = 0;
    var m = 0;
    var d = 0;
    var hh = null;
    var mm = null;

    var mFull = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(cleaned);
    if (mFull) {
      y = parseInt(mFull[1], 10);
      m = parseInt(mFull[2], 10);
      d = parseInt(mFull[3], 10);
      if (mFull[4] !== undefined && mFull[5] !== undefined) {
        hh = parseInt(mFull[4], 10);
        mm = parseInt(mFull[5], 10);
      }
    } else {
      var mCompact = /^(\d{4})(\d{2})(\d{2})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(cleaned);
      if (!mCompact) {
        var mFallback = /(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/.exec(cleaned);
        if (!mFallback) return null;
        y = parseInt(mFallback[1], 10);
        m = parseInt(mFallback[2], 10);
        d = parseInt(mFallback[3], 10);
      } else {
        y = parseInt(mCompact[1], 10);
        m = parseInt(mCompact[2], 10);
        d = parseInt(mCompact[3], 10);
        if (mCompact[4] !== undefined && mCompact[5] !== undefined) {
          hh = parseInt(mCompact[4], 10);
          mm = parseInt(mCompact[5], 10);
        }
      }
    }

    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    var check = new Date(Date.UTC(y, m - 1, d));
    if (
      check.getUTCFullYear() !== y ||
      check.getUTCMonth() !== m - 1 ||
      check.getUTCDate() !== d
    ) {
      return null;
    }

    var timeStr = "";
    var hourVal = null;
    if (hh !== null && mm !== null && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      timeStr = pad2(hh) + ":" + pad2(mm);
      hourVal = hh;
    }

    return {
      date: y + "-" + pad2(m) + "-" + pad2(d),
      time: timeStr,
      hour: hourVal
    };
  }

  function parseAmount(raw) {
    var cleaned = trimCell(raw);
    if (!cleaned || cleaned === "--" || cleaned === "-" || cleaned === "/" || cleaned === "无") {
      return null;
    }
    cleaned = cleaned.replace(/[¥￥,\s元]/g, "");
    var val = parseFloat(cleaned);
    if (isNaN(val) || !isFinite(val)) return null;
    return roundMoney(val);
  }

  function inferCategory(recordType, textParts, rawCategory, customRules) {
    var parts = Array.isArray(textParts) ? textParts : [];
    var combined = parts.filter(Boolean).join(" ").toLowerCase();

    if (Array.isArray(customRules) && customRules.length > 0) {
      for (var cr = 0; cr < customRules.length; cr += 1) {
        var rule = customRules[cr];
        if (!rule || !rule.keyword || !rule.category) continue;
        if (rule.type && rule.type !== recordType) continue;
        if (combined.indexOf(String(rule.keyword).toLowerCase()) !== -1) {
          return rule.category;
        }
      }
    }

    var rawCat = trimCell(rawCategory || "");
    if (rawCat && rawCat !== "/" && rawCat !== "-" && rawCat !== "其他" && rawCat !== "其它") {
      if (ALIPAY_CATEGORY_MAP[rawCat]) {
        return ALIPAY_CATEGORY_MAP[rawCat];
      }
      if (!GENERIC_RAW_CATEGORIES[rawCat]) {
        return rawCat;
      }
    }

    var rules = recordType === TYPE_INCOME ? INCOME_KEYWORD_RULES : EXPENSE_KEYWORD_RULES;
    for (var i = 0; i < rules.length; i += 1) {
      var cat = rules[i][0];
      var kws = rules[i][1];
      for (var k = 0; k < kws.length; k += 1) {
        if (combined.indexOf(kws[k].toLowerCase()) !== -1) {
          return cat;
        }
      }
    }

    return recordType === TYPE_INCOME ? "其他收入" : "其他支出";
  }

  function fnv1aHex(str) {
    var h1 = 0x811c9dc5;
    var h2 = 0x9e3779b9;
    for (var i = 0; i < str.length; i += 1) {
      var c = str.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= c + i;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    var p1 = ("00000000" + h1.toString(16)).slice(-8);
    var p2 = ("00000000" + h2.toString(16)).slice(-8);
    return p1 + p2;
  }

  function makeFingerprint(source, dateStr, recordType, amount, note, occurrence) {
    var payload =
      source +
      "|" +
      dateStr +
      "|" +
      recordType +
      "|" +
      Number(amount).toFixed(2) +
      "|" +
      note +
      "|" +
      occurrence;
    return source + ":fp:" + fnv1aHex(payload);
  }

  function hasAnyCol(colSet, candidates) {
    for (var i = 0; i < candidates.length; i += 1) {
      if (colSet[candidates[i]]) return true;
    }
    return false;
  }

  function findHeaderAndFormat(rows) {
    var limit = Math.min(rows.length, 50);
    for (var idx = 0; idx < limit; idx += 1) {
      var row = rows[idx];
      if (!Array.isArray(row)) continue;
      var nonEmpty = 0;
      var colSet = {};
      var cleanedRow = [];
      for (var j = 0; j < row.length; j += 1) {
        var c = trimCell(row[j]);
        cleanedRow.push(c);
        if (c) {
          nonEmpty += 1;
          colSet[c] = true;
        }
      }
      if (nonEmpty < 3) continue;

      if (colSet["交易时间"] && colSet["收/支"] && (colSet["交易单号"] || colSet["支付方式"])) {
        return { format: "wechat", headerIndex: idx, headers: cleanedRow };
      }
      if (colSet["交易时间"] && colSet["收/支"] && (colSet["交易分类"] || colSet["交易订单号"])) {
        return { format: "alipay", headerIndex: idx, headers: cleanedRow };
      }
      if (colSet["交易号"] && colSet["交易创建时间"] && colSet["收/支"]) {
        return { format: "alipay_legacy", headerIndex: idx, headers: cleanedRow };
      }

      var hasDate = hasAnyCol(colSet, BANK_DATE_COLS);
      var hasAmount =
        hasAnyCol(colSet, BANK_AMOUNT_COLS) ||
        hasAnyCol(colSet, BANK_EXPENSE_COLS) ||
        hasAnyCol(colSet, BANK_INCOME_COLS);
      if (hasDate && hasAmount) {
        return { format: "bank", headerIndex: idx, headers: cleanedRow };
      }
    }

    throw new Error(
      "未能自动识别该文件的账单表头。目前支持：微信支付、支付宝（新版/经典版），以及含日期与金额/收支列的常见银行流水（.csv / .xlsx）。"
    );
  }

  function getFirst(rowDict, candidates) {
    for (var i = 0; i < candidates.length; i += 1) {
      var val = trimCell(rowDict[candidates[i]] || "");
      if (val) return val;
    }
    return "";
  }

  function matchNeutralKeyword(parts) {
    var combined = parts.filter(Boolean).join(" ");
    for (var i = 0; i < NARROW_NEUTRAL_KEYWORDS.length; i += 1) {
      if (combined.indexOf(NARROW_NEUTRAL_KEYWORDS[i]) !== -1) {
        return NARROW_NEUTRAL_KEYWORDS[i];
      }
    }
    return null;
  }

  function containsAny(str, list) {
    if (!str) return false;
    for (var i = 0; i < list.length; i += 1) {
      if (str.indexOf(list[i]) !== -1) return true;
    }
    return false;
  }

  function appendRefundNote(note, refunded) {
    var tag = "(已扣减退款 " + Number(refunded).toFixed(2) + "元)";
    return note ? note + " " + tag : tag;
  }

  function parseWechatRow(rowDict) {
    var dt = parseDateAndTime(rowDict["交易时间"] || "");
    if (!dt) return { kind: "invalid", reason: "日期无效" };

    var direction = trimCell(rowDict["收/支"] || "");
    var txType = trimCell(rowDict["交易类型"] || "");
    var status = trimCell(rowDict["当前状态"] || "");
    var counterparty = trimCell(rowDict["交易对方"] || "");
    var product = trimCell(rowDict["商品"] || rowDict["商品名称"] || "");
    var remark = trimCell(rowDict["备注"] || "");
    var txId = trimCell(rowDict["交易单号"] || "");
    var amount = parseAmount(rowDict["金额(元)"] || rowDict["金额"] || "");
    var note = dedupJoin([counterparty, product, remark]) || txType;

    if (containsAny(status, ["交易关闭", "未支付", "支付失败"])) {
      return {
        kind: "invalid",
        item: { date: dt.date, amount: amount || 0, note: note, source: SOURCE_WECHAT, reason: status }
      };
    }

    if (amount === null || amount <= 0) {
      return { kind: "invalid", reason: "金额无效" };
    }

    var absAmt = Math.abs(amount);
    var neutralKw = matchNeutralKeyword([txType, counterparty, product, remark]);
    if (direction !== TYPE_EXPENSE && direction !== TYPE_INCOME) {
      return {
        kind: "neutral",
        item: {
          date: dt.date,
          time: dt.time,
          hour: dt.hour,
          type: direction || "/",
          amount: absAmt,
          category: "内部流转",
          note: note,
          source: SOURCE_WECHAT,
          counterparty: counterparty,
          reason: neutralKw ? "中性内部流转（" + neutralKw + "）" : "非收支记录（" + (direction || "/") + "）",
          impactsExpense: false,
          restorable: false,
          import_id: txId ? "wechat:" + txId : null
        }
      };
    }

    if (neutralKw) {
      return {
        kind: "neutral",
        item: {
          date: dt.date,
          time: dt.time,
          hour: dt.hour,
          type: direction,
          amount: absAmt,
          category: inferCategory(direction, [counterparty, product, txType, remark], txType),
          note: note,
          source: SOURCE_WECHAT,
          counterparty: counterparty,
          reason: "中性内部流转（" + neutralKw + "）",
          impactsExpense: direction === TYPE_EXPENSE,
          restorable: true,
          import_id: txId ? "wechat:" + txId : null
        }
      };
    }

    var finalAmount = absAmt;
    var partialRefundApplied = 0;
    var isRefund = false;

    if (direction === TYPE_EXPENSE) {
      if (containsAny(status, FULL_REFUND_STATUSES)) {
        return {
          kind: "refund_full",
          item: {
            date: dt.date,
            time: dt.time,
            hour: dt.hour,
            amount: finalAmount,
            counterparty: counterparty,
            product: product,
            note: note,
            source: SOURCE_WECHAT,
            import_id: txId ? "wechat:" + txId : null
          }
        };
      }
      var partMatch = /已退款[（(][¥￥]?\s*([\d.,]+)[)）]/.exec(status);
      if (partMatch) {
        var refunded = parseAmount(partMatch[1]);
        if (refunded && refunded >= finalAmount) {
          return {
            kind: "refund_full",
            item: {
              date: dt.date,
              time: dt.time,
              hour: dt.hour,
              amount: finalAmount,
              counterparty: counterparty,
              product: product,
              note: note,
              source: SOURCE_WECHAT,
              import_id: txId ? "wechat:" + txId : null
            }
          };
        }
        if (refunded && refunded > 0 && refunded < finalAmount) {
          finalAmount = roundMoney(finalAmount - refunded);
          note = appendRefundNote(note, refunded);
          partialRefundApplied = refunded;
        }
      }
    } else if (
      txType.indexOf("退款") !== -1 ||
      product.indexOf("退款") !== -1 ||
      status.indexOf("退款") !== -1
    ) {
      isRefund = true;
    }

    var category = isRefund
      ? "退款"
      : inferCategory(direction, [counterparty, product, txType, remark], txType);

    return {
      kind: "ok",
      import_id: txId ? "wechat:" + txId : null,
      record: {
        date: dt.date,
        time: dt.time,
        hour: dt.hour,
        type: direction,
        amount: finalAmount,
        category: category,
        note: note,
        source: SOURCE_WECHAT,
        _counterparty: counterparty,
        _product: product,
        _rawCategory: txType,
        _partialRefundApplied: partialRefundApplied,
        _isRefund: isRefund
      }
    };
  }

  function parseAlipayRow(rowDict, legacy) {
    var dateRaw = legacy ? rowDict["交易创建时间"] || "" : rowDict["交易时间"] || "";
    var dt = parseDateAndTime(dateRaw);
    if (!dt) return { kind: "invalid", reason: "日期无效" };

    var direction = trimCell(rowDict["收/支"] || "");
    var status = trimCell(rowDict["交易状态"] || "");
    var rawCat = trimCell(legacy ? rowDict["类型"] || "" : rowDict["交易分类"] || "");
    var counterparty = trimCell(rowDict["交易对方"] || "");
    var product = trimCell(legacy ? rowDict["商品名称"] || "" : rowDict["商品说明"] || "");
    var remark = trimCell(rowDict["备注"] || "");
    var txId = trimCell(legacy ? rowDict["交易号"] || "" : rowDict["交易订单号"] || "");
    var amountRaw = legacy
      ? rowDict["金额（元）"] || rowDict["金额(元)"] || ""
      : rowDict["金额"] || rowDict["金额(元)"] || "";
    var amount = parseAmount(amountRaw);
    var note = dedupJoin([counterparty, product, remark]) || rawCat;

    if (containsAny(status, ["交易关闭", "等待付款", "失败"])) {
      return {
        kind: "invalid",
        item: { date: dt.date, amount: amount || 0, note: note, source: SOURCE_ALIPAY, reason: status }
      };
    }

    if (amount === null || amount <= 0) {
      return { kind: "invalid", reason: "金额无效" };
    }

    var absAmt = Math.abs(amount);
    var neutralKw = matchNeutralKeyword([rawCat, counterparty, product, remark]);
    if (direction !== TYPE_EXPENSE && direction !== TYPE_INCOME) {
      return {
        kind: "neutral",
        item: {
          date: dt.date,
          time: dt.time,
          hour: dt.hour,
          type: direction || "不计收支",
          amount: absAmt,
          category: "内部流转",
          note: note,
          source: SOURCE_ALIPAY,
          counterparty: counterparty,
          reason: neutralKw ? "中性内部流转（" + neutralKw + "）" : "非收支记录（" + (direction || "不计收支") + "）",
          impactsExpense: false,
          restorable: false,
          import_id: txId ? "alipay:" + txId : null
        }
      };
    }

    if (neutralKw) {
      return {
        kind: "neutral",
        item: {
          date: dt.date,
          time: dt.time,
          hour: dt.hour,
          type: direction,
          amount: absAmt,
          category: inferCategory(direction, [counterparty, product, remark], rawCat),
          note: note,
          source: SOURCE_ALIPAY,
          counterparty: counterparty,
          reason: "中性内部流转（" + neutralKw + "）",
          impactsExpense: direction === TYPE_EXPENSE,
          restorable: true,
          import_id: txId ? "alipay:" + txId : null
        }
      };
    }

    var finalAmount = absAmt;
    var partialRefundApplied = 0;
    var isRefund = false;

    if (direction === TYPE_EXPENSE) {
      if (containsAny(status, ALIPAY_FULL_REFUND_STATUSES)) {
        return {
          kind: "refund_full",
          item: {
            date: dt.date,
            time: dt.time,
            hour: dt.hour,
            amount: finalAmount,
            counterparty: counterparty,
            product: product,
            note: note,
            source: SOURCE_ALIPAY,
            import_id: txId ? "alipay:" + txId : null
          }
        };
      }
      if (legacy) {
        var refRaw = rowDict["成功退款（元）"] || rowDict["成功退款(元)"] || "";
        var refunded = parseAmount(refRaw);
        if (refunded && refunded >= finalAmount) {
          return {
            kind: "refund_full",
            item: {
              date: dt.date,
              time: dt.time,
              hour: dt.hour,
              amount: finalAmount,
              counterparty: counterparty,
              product: product,
              note: note,
              source: SOURCE_ALIPAY,
              import_id: txId ? "alipay:" + txId : null
            }
          };
        }
        if (refunded && refunded > 0 && refunded < finalAmount) {
          finalAmount = roundMoney(finalAmount - refunded);
          note = appendRefundNote(note, refunded);
          partialRefundApplied = refunded;
        }
      }
    } else if (
      product.indexOf("退款") !== -1 ||
      status.indexOf("退款") !== -1 ||
      rawCat.indexOf("退款") !== -1
    ) {
      isRefund = true;
    }

    var category = isRefund
      ? "退款"
      : inferCategory(direction, [counterparty, product, remark], rawCat);

    return {
      kind: "ok",
      import_id: txId ? "alipay:" + txId : null,
      record: {
        date: dt.date,
        time: dt.time,
        hour: dt.hour,
        type: direction,
        amount: finalAmount,
        category: category,
        note: note,
        source: SOURCE_ALIPAY,
        _counterparty: counterparty,
        _product: product,
        _rawCategory: rawCat,
        _partialRefundApplied: partialRefundApplied,
        _isRefund: isRefund
      }
    };
  }

  function parseBankRow(rowDict) {
    var dt = parseDateAndTime(getFirst(rowDict, BANK_DATE_COLS));
    if (!dt) return { kind: "invalid", reason: "日期无效" };

    var recordType = null;
    var amount = null;

    var expenseVal = parseAmount(getFirst(rowDict, BANK_EXPENSE_COLS));
    var incomeVal = parseAmount(getFirst(rowDict, BANK_INCOME_COLS));

    if (expenseVal && Math.abs(expenseVal) > 0) {
      recordType = TYPE_EXPENSE;
      amount = Math.abs(expenseVal);
    } else if (incomeVal && Math.abs(incomeVal) > 0) {
      recordType = TYPE_INCOME;
      amount = Math.abs(incomeVal);
    } else {
      var singleVal = parseAmount(getFirst(rowDict, BANK_AMOUNT_COLS));
      if (singleVal === null || singleVal === 0) {
        return { kind: "invalid", reason: "金额无效" };
      }
      var dirRaw = getFirst(rowDict, BANK_DIRECTION_COLS);
      if (containsAny(dirRaw, ["支", "借", "转出", "扣"])) {
        recordType = TYPE_EXPENSE;
        amount = Math.abs(singleVal);
      } else if (containsAny(dirRaw, ["收", "贷", "转入", "存"])) {
        recordType = TYPE_INCOME;
        amount = Math.abs(singleVal);
      } else {
        recordType = singleVal < 0 ? TYPE_EXPENSE : TYPE_INCOME;
        amount = Math.abs(singleVal);
      }
    }

    var counterparty = getFirst(rowDict, BANK_COUNTERPARTY_COLS);
    var summary = getFirst(rowDict, BANK_SUMMARY_COLS);
    var txId = getFirst(rowDict, BANK_TX_ID_COLS);
    var note = dedupJoin([counterparty, summary]);
    var category = inferCategory(recordType, [counterparty, summary]);

    var neutralKw = matchNeutralKeyword([counterparty, summary]);
    if (neutralKw) {
      return {
        kind: "neutral",
        item: {
          date: dt.date,
          time: dt.time,
          hour: dt.hour,
          type: recordType,
          amount: amount,
          category: category,
          note: note,
          source: SOURCE_BANK,
          counterparty: counterparty,
          reason: "中性内部流转（" + neutralKw + "）",
          impactsExpense: recordType === TYPE_EXPENSE,
          restorable: true,
          import_id: txId ? "bank:" + txId : null
        }
      };
    }

    return {
      kind: "ok",
      import_id: txId ? "bank:" + txId : null,
      record: {
        date: dt.date,
        time: dt.time,
        hour: dt.hour,
        type: recordType,
        amount: amount,
        category: category,
        note: note,
        source: SOURCE_BANK,
        _counterparty: counterparty,
        _product: summary,
        _rawCategory: "",
        _partialRefundApplied: 0,
        _isRefund: false
      }
    };
  }

  function parseRowsToBatch(rows, fileName, fileId) {
    var detected = findHeaderAndFormat(rows);
    var fmt = detected.format;
    var headers = detected.headers;
    var sourceMap = {
      wechat: SOURCE_WECHAT,
      alipay: SOURCE_ALIPAY,
      alipay_legacy: SOURCE_ALIPAY,
      bank: SOURCE_BANK
    };
    var source = sourceMap[fmt];

    var candidates = [];
    var skippedFullRefunds = [];
    var neutralSkipped = [];
    var invalidSkipped = [];
    var fpCounts = {};
    var neutralSeq = 0;

    for (var i = detected.headerIndex + 1; i < rows.length; i += 1) {
      var row = rows[i];
      if (!Array.isArray(row)) continue;
      var hasAny = false;
      for (var c = 0; c < row.length; c += 1) {
        if (trimCell(row[c])) {
          hasAny = true;
          break;
        }
      }
      if (!hasAny) continue;
      if (trimCell(row[0]).indexOf("---") === 0) continue;

      var rowDict = {};
      for (var h = 0; h < headers.length; h += 1) {
        if (headers[h]) {
          rowDict[headers[h]] = h < row.length ? trimCell(row[h]) : "";
        }
      }

      var parsed;
      if (fmt === "wechat") {
        parsed = parseWechatRow(rowDict);
      } else if (fmt === "alipay") {
        parsed = parseAlipayRow(rowDict, false);
      } else if (fmt === "alipay_legacy") {
        parsed = parseAlipayRow(rowDict, true);
      } else {
        parsed = parseBankRow(rowDict);
      }

      if (parsed.kind === "refund_full") {
        skippedFullRefunds.push(parsed.item);
      } else if (parsed.kind === "neutral") {
        neutralSeq += 1;
        var nItem = parsed.item;
        if (!nItem.import_id) {
          var nKey = [nItem.source, nItem.date, nItem.type, nItem.amount.toFixed(2), nItem.note].join("|");
          fpCounts[nKey] = (fpCounts[nKey] || 0) + 1;
          nItem.import_id = makeFingerprint(nItem.source, nItem.date, nItem.type, nItem.amount, nItem.note, fpCounts[nKey]);
        }
        nItem.id = "neutral:" + (fileId || source) + ":" + neutralSeq + ":" + fnv1aHex(nItem.import_id);
        neutralSkipped.push(nItem);
      } else if (parsed.kind === "invalid") {
        if (parsed.item) invalidSkipped.push(parsed.item);
      } else if (parsed.kind === "ok" && parsed.record) {
        var rec = parsed.record;
        var importId = parsed.import_id;
        if (!importId) {
          var fpKey = [rec.source, rec.date, rec.type, rec.amount.toFixed(2), rec.note].join("|");
          fpCounts[fpKey] = (fpCounts[fpKey] || 0) + 1;
          importId = makeFingerprint(rec.source, rec.date, rec.type, rec.amount, rec.note, fpCounts[fpKey]);
        }
        rec.import_id = importId;
        candidates.push(rec);
      }
    }

    return {
      fileId: fileId || fnv1aHex(fileName || String(Date.now())),
      fileName: fileName || "未命名账单",
      source: source,
      format: fmt,
      candidates: candidates,
      skippedFullRefunds: skippedFullRefunds,
      neutralSkipped: neutralSkipped,
      invalidSkipped: invalidSkipped
    };
  }

  async function parseFileBuffer(arrayBuffer, fileName, fileId) {
    var name = String(fileName || "");
    var dotIdx = name.lastIndexOf(".");
    var ext = dotIdx >= 0 ? name.slice(dotIdx).toLowerCase() : "";

    if (ext === ".xls") {
      throw new Error("旧版 .xls 二进制表格暂不支持直接读取，请先用 Excel / WPS 另存为 .xlsx 或 .csv 后重新上传。");
    }
    if (ext === ".pdf") {
      throw new Error("当前版本暂不支持直接解析 .pdf 流水，请在银行 App 导出 .xlsx 或 .csv 格式后上传。");
    }

    var rows;
    if (ext === ".xlsx") {
      if (!ns.xlsxReader || typeof ns.xlsxReader.readXlsxRows !== "function") {
        throw new Error("XLSX 解析模块未加载。");
      }
      rows = await ns.xlsxReader.readXlsxRows(arrayBuffer);
    } else if (ext === ".csv" || ext === ".txt" || ext === "") {
      var text = decodeCsvBytes(arrayBuffer);
      rows = parseCsvText(text);
    } else {
      throw new Error("不支持的文件格式：" + ext + "（目前仅支持 .csv 和 .xlsx 账单文件）。");
    }

    return parseRowsToBatch(rows, name, fileId);
  }

  ns.parser = {
    TYPE_EXPENSE: TYPE_EXPENSE,
    TYPE_INCOME: TYPE_INCOME,
    SOURCE_WECHAT: SOURCE_WECHAT,
    SOURCE_ALIPAY: SOURCE_ALIPAY,
    SOURCE_BANK: SOURCE_BANK,
    DEFAULT_EXPENSE_CATEGORIES: DEFAULT_EXPENSE_CATEGORIES,
    DEFAULT_INCOME_CATEGORIES: DEFAULT_INCOME_CATEGORIES,
    NARROW_NEUTRAL_KEYWORDS: NARROW_NEUTRAL_KEYWORDS,
    decodeCsvBytes: decodeCsvBytes,
    parseCsvText: parseCsvText,
    parseDateAndTime: parseDateAndTime,
    parseAmount: parseAmount,
    inferCategory: inferCategory,
    makeFingerprint: makeFingerprint,
    findHeaderAndFormat: findHeaderAndFormat,
    parseRowsToBatch: parseRowsToBatch,
    parseFileBuffer: parseFileBuffer
  };
})(typeof window !== "undefined" ? window : globalThis);
