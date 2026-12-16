(function (global) {
  "use strict";

  global.PORTFOLIO_WIDGETS = global.PORTFOLIO_WIDGETS || {};

  function getInitialRecords() {
    return [
      { id: 1, date: "2026-10-15", source: "手动", type: "支出", category: "居住", amount: 2400.0, note: "月付房租" },
      { id: 2, date: "2026-11-10", source: "银行", type: "收入", category: "工资", amount: 8500.0, note: "11月薪资" },
      { id: 3, date: "2026-11-18", source: "支付宝", type: "支出", category: "购物", amount: 299.0, note: "淘宝 - 冬装外套" },
      { id: 4, date: "2026-12-05", source: "银行", type: "收入", category: "工资", amount: 8500.0, note: "12月薪资" },
      { id: 5, date: "2026-12-10", source: "支付宝", type: "支出", category: "餐饮", amount: 38.5, note: "美团外卖 - 午餐" },
      { id: 6, date: "2026-12-12", source: "银行", type: "支出", category: "其他支出", amount: 35.5, note: "财付通 - 快捷支付" }
    ];
  }

  function getWechatSampleBatch() {
    return {
      newItems: [
        { date: "2026-12-13", source: "微信", type: "支出", category: "交通", amount: 18.0, note: "滴滴出行 - 快车" }
      ],
      conflict: {
        matchedBankId: 6,
        incoming: {
          date: "2026-12-12",
          source: "微信",
          type: "支出",
          category: "餐饮",
          amount: 35.5,
          note: "瑞幸咖啡 - 生椰拿铁"
        }
      },
      refundSkipped: 2,
      neutralSkipped: 1
    };
  }

  function formatMoney(n) {
    return Number(n).toFixed(2);
  }

  function menuLines() {
    return [
      "====== 命令行记账本（仿真体验）======",
      "1. 添加一笔收支",
      "2. 查看所有记录",
      "3. 按月统计各分类总额（2026-12）",
      "4. 模拟导入微信账单（体验跨平台去重）",
      "5. 查看年度趋势柱状图（2026）",
      "R. 重置演示数据"
    ];
  }

  function createEngine() {
    var records = getInitialRecords();
    var mode = "MENU";
    var draft = null;
    var pendingImport = null;
    var importDone = false;
    var lines = [
      "欢迎体验「命令行记账本」网页仿真器（预设脱敏示例数据，放心点击试玩）",
      ""
    ].concat(menuLines());

    function getPromptAndActions() {
      if (mode === "ADD_TYPE") {
        return {
          prompt: "收支类型（1.支出 / 2.收入，默认1）:",
          quickActions: [
            { label: "1. 支出", value: "1" },
            { label: "2. 收入", value: "2" },
            { label: "R. 重置", value: "R" }
          ]
        };
      }
      if (mode === "ADD_AMOUNT") {
        return {
          prompt: "金额（元）:",
          quickActions: [
            { label: "35.5", value: "35.5" },
            { label: "120", value: "120" },
            { label: "R. 重置", value: "R" }
          ]
        };
      }
      if (mode === "ADD_CATEGORY") {
        return {
          prompt: "分类（如 餐饮 / 交通 / 工资）:",
          quickActions: [
            { label: "餐饮", value: "餐饮" },
            { label: "交通", value: "交通" },
            { label: "购物", value: "购物" }
          ]
        };
      }
      if (mode === "ADD_NOTE") {
        return {
          prompt: "备注（可选，直接回车跳过）:",
          quickActions: [
            { label: "午饭", value: "午饭" },
            { label: "跳过(回车)", value: "" }
          ]
        };
      }
      if (mode === "IMPORT_CONFLICT") {
        return {
          prompt: "请选择跨平台重复处理方式（1-3，默认 1）:",
          quickActions: [
            { label: "1. 跳过重复", value: "1" },
            { label: "2. 用微信明细替换银行记录(推荐)", value: "2" },
            { label: "3. 全部导入", value: "3" }
          ]
        };
      }
      return {
        prompt: "请选择操作（1-5 或 R）:",
        quickActions: [
          { label: "1. 记一笔", value: "1" },
          { label: "2. 查看记录", value: "2" },
          { label: "3. 月度统计", value: "3" },
          { label: "4. 模拟微信导入", value: "4" },
          { label: "5. 年度趋势", value: "5" },
          { label: "R. 重置", value: "R" }
        ]
      };
    }

    function appendLines(newLines) {
      for (var i = 0; i < newLines.length; i += 1) {
        lines.push(newLines[i]);
      }
      if (lines.length > 160) {
        lines = lines.slice(lines.length - 160);
      }
    }

    function nextId() {
      var maxId = 0;
      for (var i = 0; i < records.length; i += 1) {
        if (records[i].id > maxId) maxId = records[i].id;
      }
      return maxId + 1;
    }

    function renderViewRecords() {
      var sorted = records.slice().sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        return a.id - b.id;
      });
      var out = [
        "",
        "--- 所有收支记录 ---",
        "ID   日期        来源    类型  分类        金额(元)  备注",
        "---------------------------------------------------------------"
      ];
      var totalInc = 0;
      var totalExp = 0;
      for (var i = 0; i < sorted.length; i += 1) {
        var r = sorted[i];
        var sign = r.type === "收入" ? "+" : "-";
        if (r.type === "收入") totalInc += r.amount;
        else totalExp += r.amount;
        out.push(
          String(r.id).padStart(2, " ") + "   " +
          r.date + "  " +
          r.source + "    " +
          r.type + "  " +
          r.category + "      " +
          sign + formatMoney(r.amount) + "  " +
          (r.note || "")
        );
      }
      var bal = totalInc - totalExp;
      out.push("---------------------------------------------------------------");
      out.push(
        "共 " + records.length + " 笔 | 总收入: +" + formatMoney(totalInc) +
        " 元 | 总支出: -" + formatMoney(totalExp) +
        " 元 | 结余: " + (bal >= 0 ? "+" : "") + formatMoney(bal) + " 元"
      );
      return out;
    }

    function renderMonthlySummary() {
      var month = "2026-12";
      var expCats = {};
      var incCats = {};
      var totalExp = 0;
      var totalInc = 0;
      for (var i = 0; i < records.length; i += 1) {
        var r = records[i];
        if (r.date.indexOf(month) !== 0) continue;
        if (r.type === "收入") {
          incCats[r.category] = (incCats[r.category] || 0) + r.amount;
          totalInc += r.amount;
        } else {
          expCats[r.category] = (expCats[r.category] || 0) + r.amount;
          totalExp += r.amount;
        }
      }
      var out = ["", "========== " + month + " 月度账单统计 ==========", "[支出分类统计] 合计: " + formatMoney(totalExp) + " 元"];
      var expKeys = Object.keys(expCats).sort(function (a, b) { return expCats[b] - expCats[a]; });
      if (expKeys.length === 0) {
        out.push("  （无支出记录）");
      } else {
        for (var j = 0; j < expKeys.length; j += 1) {
          var k = expKeys[j];
          var ratio = totalExp > 0 ? (expCats[k] / totalExp) * 100 : 0;
          out.push("  " + k + "  " + formatMoney(expCats[k]) + " 元  (" + ratio.toFixed(1) + "%)");
        }
      }
      out.push("[收入分类统计] 合计: " + formatMoney(totalInc) + " 元");
      var incKeys = Object.keys(incCats).sort(function (a, b) { return incCats[b] - incCats[a]; });
      for (var m = 0; m < incKeys.length; m += 1) {
        var ik = incKeys[m];
        var ir = totalInc > 0 ? (incCats[ik] / totalInc) * 100 : 0;
        out.push("  " + ik + "  " + formatMoney(incCats[ik]) + " 元  (" + ir.toFixed(1) + "%)");
      }
      var net = totalInc - totalExp;
      out.push("------------------------------------------");
      out.push("本月净结余: " + (net >= 0 ? "+" : "") + formatMoney(net) + " 元");
      return out;
    }

    function renderAnnualChart() {
      var monthlyExp = {};
      var monthlyInc = {};
      for (var m = 1; m <= 12; m += 1) {
        monthlyExp[m] = 0;
        monthlyInc[m] = 0;
      }
      for (var i = 0; i < records.length; i += 1) {
        var r = records[i];
        if (r.date.indexOf("2026-") !== 0) continue;
        var mo = parseInt(r.date.slice(5, 7), 10);
        if (mo >= 1 && mo <= 12) {
          if (r.type === "收入") monthlyInc[mo] += r.amount;
          else monthlyExp[mo] += r.amount;
        }
      }
      var maxExp = 0;
      var totalExp = 0;
      var peakMonth = 1;
      for (var k = 1; k <= 12; k += 1) {
        totalExp += monthlyExp[k];
        if (monthlyExp[k] > maxExp) {
          maxExp = monthlyExp[k];
          peakMonth = k;
        }
      }
      var out = [
        "",
        "========== 2026 年度月度趋势 ==========",
        "月份    支出柱状图               支出(元)    收入(元)"
      ];
      for (var mon = 1; mon <= 12; mon += 1) {
        var exp = monthlyExp[mon];
        var inc = monthlyInc[mon];
        if (exp === 0 && inc === 0 && mon < 10) continue;
        var filled = maxExp > 0 ? Math.round((exp / maxExp) * 18) : 0;
        if (exp > 0 && filled === 0) filled = 1;
        var bar = "";
        for (var b = 0; b < 18; b += 1) bar += b < filled ? "█" : " ";
        var mm = mon < 10 ? "0" + mon : String(mon);
        out.push(mm + "月    " + bar + "  " + formatMoney(exp).padStart(9, " ") + "  " + formatMoney(inc).padStart(9, " "));
      }
      out.push("----------------------------------------------------");
      out.push("全年总支出: -" + formatMoney(totalExp) + " 元 | 最高支出月份: " + (peakMonth < 10 ? "0" + peakMonth : peakMonth) + "月 (" + formatMoney(maxExp) + " 元)");
      return out;
    }

    function reset() {
      records = getInitialRecords();
      mode = "MENU";
      draft = null;
      pendingImport = null;
      importDone = false;
      lines = ["[已重置为初始演示账本]", ""].concat(menuLines());
    }

    function submit(rawInput) {
      var inputText = typeof rawInput === "string" ? rawInput.trim() : "";
      appendLines(["> " + (inputText === "" ? "(回车)" : inputText)]);

      if (inputText.toUpperCase() === "R") {
        reset();
        return getState();
      }

      if (mode === "MENU") {
        if (inputText === "1") {
          draft = { date: "2026-12-16", source: "手动" };
          mode = "ADD_TYPE";
          appendLines(["--- 添加一笔收支 ---", "请选择收支类型（1.支出 / 2.收入，默认1）"]);
        } else if (inputText === "2") {
          appendLines(renderViewRecords());
        } else if (inputText === "3") {
          appendLines(renderMonthlySummary());
        } else if (inputText === "4") {
          if (importDone) {
            appendLines([
              "识别来源：微信账单",
              "解析结果：可新增 0 笔 | 同平台重复跳过 2 笔 | 退款冲销跳过 2 笔",
              "（该示例账单已导入过，请点「R. 重置」后再试，或先看「2. 查看记录」）"
            ]);
          } else {
            var batch = getWechatSampleBatch();
            var bankMatch = null;
            for (var i = 0; i < records.length; i += 1) {
              if (records[i].id === batch.conflict.matchedBankId && records[i].source === "银行") {
                bankMatch = records[i];
                break;
              }
            }
            if (!bankMatch) {
              for (var j = 0; j < batch.newItems.length; j += 1) {
                var item = Object.assign({ id: nextId() }, batch.newItems[j]);
                records.push(item);
              }
              importDone = true;
              appendLines(["导入成功！新增 " + batch.newItems.length + " 笔微信记录。"]);
            } else {
              pendingImport = { batch: batch, bankMatch: bankMatch };
              mode = "IMPORT_CONFLICT";
              var inc = batch.conflict.incoming;
              appendLines([
                "--- 模拟导入：微信账单流水.xlsx ---",
                "解析结果：可新增 1 笔 | 跨平台疑似重复 1 笔 | 退款冲销跳过 " + batch.refundSkipped + " 笔 | 中性交易跳过 " + batch.neutralSkipped + " 笔",
                "检测到跨平台疑似重复：",
                "  待导入：" + inc.date + " | 微信 | " + formatMoney(inc.amount) + " 元 | " + inc.note,
                "  已有记录：[#" + bankMatch.id + "] " + bankMatch.date + " | 银行 | " + formatMoney(bankMatch.amount) + " 元 | " + bankMatch.note,
                "请选择处理方式：1. 跳过（默认） / 2. 用微信明细替换银行记录 / 3. 全部导入"
              ]);
            }
          }
        } else if (inputText === "5") {
          appendLines(renderAnnualChart());
        } else {
          appendLines(["无效选项，请输入 1-5 或 R（重置）。"]);
        }
        return getState();
      }

      if (mode === "ADD_TYPE") {
        if (inputText === "" || inputText === "1" || inputText === "支出") {
          draft.type = "支出";
          mode = "ADD_AMOUNT";
          appendLines(["已选：支出。请输入金额（元）："]);
        } else if (inputText === "2" || inputText === "收入") {
          draft.type = "收入";
          mode = "ADD_AMOUNT";
          appendLines(["已选：收入。请输入金额（元）："]);
        } else {
          appendLines(["输入无效，请输入 1（支出）或 2（收入）。"]);
        }
        return getState();
      }

      if (mode === "ADD_AMOUNT") {
        var val = Number(inputText);
        if (!inputText || isNaN(val)) {
          appendLines(["请输入有效的数字，例如 35.5 或 100。"]);
          return getState();
        }
        val = Math.round(val * 100) / 100;
        if (val <= 0) {
          appendLines(["金额必须大于 0，请重新输入。"]);
          return getState();
        }
        draft.amount = val;
        mode = "ADD_CATEGORY";
        appendLines(["请输入分类（如 餐饮 / 交通 / 工资）："]);
        return getState();
      }

      if (mode === "ADD_CATEGORY") {
        if (!inputText) {
          appendLines(["分类不能为空，请重新输入。"]);
          return getState();
        }
        draft.category = inputText;
        mode = "ADD_NOTE";
        appendLines(["请输入备注（可选，直接回车跳过）："]);
        return getState();
      }

      if (mode === "ADD_NOTE") {
        draft.note = inputText;
        draft.id = nextId();
        records.push(draft);
        appendLines([
          "已保存：[#" + draft.id + "] " + draft.date + " | " + draft.type + " | " + draft.category + " | " + formatMoney(draft.amount) + " 元" + (draft.note ? " | " + draft.note : "")
        ]);
        draft = null;
        mode = "MENU";
        return getState();
      }

      if (mode === "IMPORT_CONFLICT") {
        var choice = inputText === "" ? "1" : inputText;
        if (choice !== "1" && choice !== "2" && choice !== "3") {
          appendLines(["输入无效，请输入 1（跳过）、2（替换）或 3（全部导入）。"]);
          return getState();
        }
        var batchInfo = pendingImport.batch;
        var matched = pendingImport.bankMatch;
        var conflictInc = batchInfo.conflict.incoming;

        var added = 0;
        var replaced = 0;
        for (var n = 0; n < batchInfo.newItems.length; n += 1) {
          records.push(Object.assign({ id: nextId() }, batchInfo.newItems[n]));
          added += 1;
        }

        if (choice === "2") {
          matched.date = conflictInc.date;
          matched.type = conflictInc.type;
          matched.amount = conflictInc.amount;
          matched.category = conflictInc.category;
          matched.note = conflictInc.note;
          matched.source = conflictInc.source;
          replaced = 1;
        } else if (choice === "3") {
          records.push(Object.assign({ id: nextId() }, conflictInc));
          added += 1;
        }

        pendingImport = null;
        importDone = true;
        mode = "MENU";
        appendLines([
          "导入完成！已新增 " + added + " 笔、替换 " + replaced + " 笔微信记录（可输入 2 查看当前记录变化）。"
        ]);
        return getState();
      }

      return getState();
    }

    function getState() {
      var meta = getPromptAndActions();
      return {
        mode: mode,
        records: records.map(function (r) { return Object.assign({}, r); }),
        prompt: meta.prompt,
        quickActions: meta.quickActions,
        lines: lines.slice()
      };
    }

    return {
      getState: getState,
      submit: submit,
      reset: reset
    };
  }

  function mount(container, docOverride) {
    var doc = docOverride || (typeof document !== "undefined" ? document : null);
    if (!doc || !container) return null;

    var engine = createEngine();

    var root = doc.createElement("div");
    root.className = "sim-shell";

    var topBar = doc.createElement("div");
    topBar.className = "sim-topbar";
    var titleEl = doc.createElement("span");
    titleEl.className = "sim-title";
    titleEl.textContent = "python ledger.py（网页交互仿真器）";
    var resetBtn = doc.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "sim-reset-btn";
    resetBtn.textContent = "重置演示";
    topBar.appendChild(titleEl);
    topBar.appendChild(resetBtn);

    var outputBox = doc.createElement("pre");
    outputBox.className = "sim-output";

    var actionsBar = doc.createElement("div");
    actionsBar.className = "sim-quick-actions";

    var form = doc.createElement("form");
    form.className = "sim-input-row";
    var promptLabel = doc.createElement("span");
    promptLabel.className = "sim-prompt";
    var inputEl = doc.createElement("input");
    inputEl.type = "text";
    inputEl.className = "sim-input";
    inputEl.setAttribute("aria-label", "仿真器命令输入");
    inputEl.placeholder = "输入选项或点击上方快捷按钮...";
    var sendBtn = doc.createElement("button");
    sendBtn.type = "submit";
    sendBtn.className = "sim-send-btn";
    sendBtn.textContent = "执行";
    form.appendChild(promptLabel);
    form.appendChild(inputEl);
    form.appendChild(sendBtn);

    root.appendChild(topBar);
    root.appendChild(outputBox);
    root.appendChild(actionsBar);
    root.appendChild(form);
    container.appendChild(root);

    function syncUI() {
      var st = engine.getState();
      outputBox.textContent = st.lines.join("\n");
      outputBox.scrollTop = outputBox.scrollHeight;
      promptLabel.textContent = st.prompt;

      while (actionsBar.firstChild) {
        actionsBar.removeChild(actionsBar.firstChild);
      }
      for (var i = 0; i < st.quickActions.length; i += 1) {
        (function (act) {
          var btn = doc.createElement("button");
          btn.type = "button";
          btn.className = "sim-chip";
          btn.textContent = act.label;
          btn.addEventListener("click", function () {
            engine.submit(act.value);
            syncUI();
          });
          actionsBar.appendChild(btn);
        })(st.quickActions[i]);
      }
    }

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var val = inputEl.value;
      inputEl.value = "";
      engine.submit(val);
      syncUI();
      inputEl.focus();
    });

    resetBtn.addEventListener("click", function () {
      engine.reset();
      syncUI();
    });

    syncUI();
    return engine;
  }

  global.PORTFOLIO_WIDGETS["cli-ledger-sim"] = {
    createEngine: createEngine,
    mount: mount
  };
})(typeof window !== "undefined" ? window : globalThis);
