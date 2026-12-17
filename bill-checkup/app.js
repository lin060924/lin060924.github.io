(function (global) {
  "use strict";

  var ns = (global.BILL_CHECKUP = global.BILL_CHECKUP || {});
  var PAGE_LIMIT = 50;

  function clearNode(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function formatYuan(n) {
    var val = Number(n || 0);
    return "¥" + val.toFixed(2);
  }

  function formatPct(ratio) {
    return (Number(ratio || 0) * 100).toFixed(1) + "%";
  }

  function sourceTagClass(source) {
    if (source === "微信") return "bc-source-tag bc-source-tag--wx";
    if (source === "支付宝") return "bc-source-tag bc-source-tag--ali";
    return "bc-source-tag bc-source-tag--bank";
  }

  function initBillCheckupApp(doc, globalObj) {
    var win = globalObj || global;
    var parser = ns.parser;
    var reconciler = ns.reconciler;
    var insightsMod = ns.insights;
    var sankeyMod = ns.sankey;
    var sampleData = ns.sampleData;

    // 主题联动（与主站共用 portfolio-theme，绝不写入任何账单数据）
    var themeBtn = doc.getElementById("theme-toggle");
    var currentTheme = "light";
    try {
      var saved = win.localStorage && win.localStorage.getItem("portfolio-theme");
      if (saved === "dark" || saved === "light") currentTheme = saved;
    } catch (e) {
      currentTheme = "light";
    }

    function applyTheme(theme) {
      currentTheme = theme;
      if (doc.documentElement) {
        doc.documentElement.setAttribute("data-theme", theme);
      }
      if (themeBtn) {
        themeBtn.textContent = theme === "dark" ? "浅色模式" : "深色模式";
      }
      try {
        if (win.localStorage) {
          win.localStorage.setItem("portfolio-theme", theme);
        }
      } catch (e) {
        // 忽略受限存储环境
      }
    }
    applyTheme(currentTheme);
    if (themeBtn) {
      themeBtn.addEventListener("click", function () {
        applyTheme(currentTheme === "dark" ? "light" : "dark");
      });
    }

    // 会话内状态（仅驻留内存，刷新即清空）
    var state = {
      batches: [],
      conflictDecisions: {},
      restoredNeutralIds: [],
      recordCategoryOverrides: {},
      merchantRules: [],
      editingUid: null,
      showAllRecords: false,
      filters: {
        source: "ALL",
        type: "ALL",
        category: "ALL",
        search: ""
      },
      result: null,
      insights: null,
      flows: []
    };

    var fileSeq = 0;
    var ruleSeq = 0;

    // DOM 引用
    var dropZone = doc.getElementById("drop-zone");
    var fileInput = doc.getElementById("file-input");
    var loadSampleBtn = doc.getElementById("load-sample-btn");
    var clearAllBtn = doc.getElementById("clear-all-btn");
    var loadedFilesEl = doc.getElementById("loaded-files");
    var importErrorEl = doc.getElementById("import-error");
    var workspaceResultsEl = doc.getElementById("workspace-results");

    var summaryRawEl = doc.getElementById("summary-raw-expense");
    var summaryNetEl = doc.getElementById("summary-net-expense");
    var summarySavedEl = doc.getElementById("summary-expense-saved");
    var summaryIncomeEl = doc.getElementById("summary-net-income");
    var summaryBalanceEl = doc.getElementById("summary-net-balance");
    var summaryActiveCountEl = doc.getElementById("summary-active-count");

    var noteNeutralValEl = doc.getElementById("note-neutral-value");
    var noteNeutralSubEl = doc.getElementById("note-neutral-sub");
    var noteNeutralListEl = doc.getElementById("note-neutral-list");
    var noteRefundValEl = doc.getElementById("note-refund-value");
    var noteRefundSubEl = doc.getElementById("note-refund-sub");
    var noteRefundListEl = doc.getElementById("note-refund-list");
    var noteDupValEl = doc.getElementById("note-dup-value");
    var noteDupSubEl = doc.getElementById("note-dup-sub");
    var noteDupListEl = doc.getElementById("note-dup-list");

    var conflictsSummaryEl = doc.getElementById("conflicts-summary");
    var acceptAllBtn = doc.getElementById("accept-all-conflicts-btn");
    var conflictsListEl = doc.getElementById("conflicts-list");

    var sankeyContainer = doc.getElementById("sankey-container");
    var sankeyStatusEl = doc.getElementById("sankey-status");
    var insightsGridEl = doc.getElementById("insights-grid");

    var filterSourceEl = doc.getElementById("filter-source");
    var filterTypeEl = doc.getElementById("filter-type");
    var filterCategoryEl = doc.getElementById("filter-category");
    var filterSearchEl = doc.getElementById("filter-search");
    var exportCsvBtn = doc.getElementById("export-csv-btn");
    var rulesBarEl = doc.getElementById("rules-bar");
    var rulesListEl = doc.getElementById("rules-list");
    var resetRulesBtn = doc.getElementById("reset-rules-btn");
    var recordsCountEl = doc.getElementById("records-count");
    var recordsTbodyEl = doc.getElementById("records-tbody");
    var showAllRecordsBtn = doc.getElementById("show-all-records-btn");

    function showError(msg) {
      if (!importErrorEl) return;
      if (!msg) {
        importErrorEl.hidden = true;
        importErrorEl.textContent = "";
      } else {
        importErrorEl.hidden = false;
        importErrorEl.textContent = msg;
      }
    }

    function recomputeAndRender() {
      if (!state.batches.length) {
        state.result = null;
        state.insights = null;
        state.flows = [];
        if (workspaceResultsEl) workspaceResultsEl.hidden = true;
        if (clearAllBtn) clearAllBtn.hidden = true;
        renderLoadedFiles();
        return;
      }

      state.result = reconciler.reconcileBatches(state.batches, {
        conflictDecisions: state.conflictDecisions,
        restoredNeutralIds: state.restoredNeutralIds,
        recordCategoryOverrides: state.recordCategoryOverrides,
        merchantRules: state.merchantRules
      });
      state.insights = insightsMod.computeInsights(state.result.activeRecords, state.result.summary);
      var flowRes = insightsMod.buildChannelCategoryFlows(state.result.activeRecords, 7);
      state.flows = flowRes.flows;

      if (workspaceResultsEl) workspaceResultsEl.hidden = false;
      if (clearAllBtn) clearAllBtn.hidden = false;

      renderLoadedFiles();
      renderSummaryAndAuditNotes();
      renderConflicts();
      sankeyMod.renderSankeySvg(sankeyContainer, state.flows, doc, sankeyStatusEl);
      renderInsights();
      renderRulesBar();
      syncCategoryFilterOptions();
      renderRecordsTable();
    }

    function renderLoadedFiles() {
      if (!loadedFilesEl) return;
      clearNode(loadedFilesEl);
      loadedFilesEl.hidden = state.batches.length === 0;
      for (var i = 0; i < state.batches.length; i += 1) {
        (function (batch) {
          var pill = doc.createElement("span");
          pill.className = "bc-file-pill";
          var totalRows =
            batch.candidates.length +
            batch.skippedFullRefunds.length +
            batch.neutralSkipped.length;
          var label = doc.createElement("span");
          label.textContent =
            "[" + batch.source + "] " + batch.fileName + "（" + totalRows + " 条有效行）";
          var rmBtn = doc.createElement("button");
          rmBtn.type = "button";
          rmBtn.className = "bc-file-remove";
          rmBtn.setAttribute("aria-label", "移除文件 " + batch.fileName);
          rmBtn.textContent = "×";
          rmBtn.addEventListener("click", function () {
            removeFile(batch.fileId);
          });
          pill.appendChild(label);
          pill.appendChild(rmBtn);
          loadedFilesEl.appendChild(pill);
        })(state.batches[i]);
      }
    }

    function renderSummaryAndAuditNotes() {
      var res = state.result;
      var s = res.summary;

      if (summaryRawEl) summaryRawEl.textContent = formatYuan(s.rawExpense);
      if (summaryNetEl) summaryNetEl.textContent = formatYuan(s.netExpense);
      if (summarySavedEl) summarySavedEl.textContent = formatYuan(s.expenseSaved);
      if (summaryIncomeEl) summaryIncomeEl.textContent = formatYuan(s.netIncome);
      if (summaryBalanceEl) {
        summaryBalanceEl.textContent = (s.netBalance >= 0 ? "+" : "") + formatYuan(s.netBalance);
      }
      if (summaryActiveCountEl) {
        summaryActiveCountEl.textContent = "生效记录 " + s.activeCount + " 笔";
      }

      // 便签 1：中性内部流转与无效单
      if (noteNeutralValEl) {
        noteNeutralValEl.textContent = "减少支出虚高 " + formatYuan(s.neutralExpenseSaved);
      }
      if (noteNeutralSubEl) {
        var extraParts = [];
        if (s.neutralNonExpenseCount > 0) {
          extraParts.push(
            "另拦截 " +
              s.neutralNonExpenseCount +
              " 笔非支出流转（" +
              formatYuan(s.neutralNonExpenseAmount) +
              "，未计入原始支出）"
          );
        }
        if (res.invalidItems.length > 0) {
          extraParts.push("跳过 " + res.invalidItems.length + " 笔关闭/失败单");
        }
        noteNeutralSubEl.textContent = extraParts.length
          ? extraParts.join("；")
          : "点击展开查看明细（支持误判恢复入账）";
      }
      if (noteNeutralListEl) {
        clearNode(noteNeutralListEl);
        if (!res.neutralItems.length && !res.invalidItems.length) {
          var emptyN = doc.createElement("div");
          emptyN.textContent = "本期未检测到中性内部流转或关闭失败单。";
          noteNeutralListEl.appendChild(emptyN);
        } else {
          for (var ni = 0; ni < res.neutralItems.length; ni += 1) {
            (function (item) {
              var row = doc.createElement("div");
              row.className = "bc-audit-row";
              var main = doc.createElement("div");
              main.className = "bc-audit-row-main";
              var title = doc.createElement("strong");
              title.textContent =
                "[" + item.source + "] " + item.note + " · " + formatYuan(item.amount);
              var meta = doc.createElement("span");
              meta.className = "bc-audit-row-meta";
              meta.textContent =
                item.date +
                " · " +
                item.reason +
                (item.impactsExpense ? "（已从支出扣除）" : "（非支出流转，未计入原始支出）");
              main.appendChild(title);
              main.appendChild(meta);
              row.appendChild(main);

              if (item.restorable) {
                var toggleBtn = doc.createElement("button");
                toggleBtn.type = "button";
                toggleBtn.className = item.restored ? "bc-mini-btn is-restored" : "bc-mini-btn";
                toggleBtn.textContent = item.restored ? "重新过滤" : "恢复入账";
                toggleBtn.addEventListener("click", function () {
                  toggleNeutralRestore(item.id);
                });
                row.appendChild(toggleBtn);
              }
              noteNeutralListEl.appendChild(row);
            })(res.neutralItems[ni]);
          }
          for (var iv = 0; iv < res.invalidItems.length; iv += 1) {
            var inv = res.invalidItems[iv];
            var iRow = doc.createElement("div");
            iRow.className = "bc-audit-row";
            var iMain = doc.createElement("div");
            iMain.className = "bc-audit-row-main";
            var iTitle = doc.createElement("strong");
            iTitle.textContent = "[" + inv.source + "] " + (inv.note || "无效记录");
            var iMeta = doc.createElement("span");
            iMeta.className = "bc-audit-row-meta";
            iMeta.textContent = inv.date + " · 状态：" + inv.reason;
            iMain.appendChild(iTitle);
            iMain.appendChild(iMeta);
            iRow.appendChild(iMain);
            noteNeutralListEl.appendChild(iRow);
          }
        }
      }

      // 便签 2：14 天退款冲销
      if (noteRefundValEl) {
        noteRefundValEl.textContent = "减少支出虚高 " + formatYuan(s.refundExpenseSaved);
      }
      if (noteRefundSubEl) {
        noteRefundSubEl.textContent = res.refundEvents.length
          ? "共冲销 " +
            res.refundEvents.length +
            " 笔退款，同时抵消退款收入 " +
            formatYuan(s.refundIncomeOffset)
          : "本期未检测到可冲销的退款订单";
      }
      if (noteRefundListEl) {
        clearNode(noteRefundListEl);
        if (!res.refundEvents.length) {
          var emptyR = doc.createElement("div");
          emptyR.textContent = "未发现 14 天内同商户全额或部分退款。";
          noteRefundListEl.appendChild(emptyR);
        } else {
          for (var rf = 0; rf < res.refundEvents.length; rf += 1) {
            var ev = res.refundEvents[rf];
            var rRow = doc.createElement("div");
            rRow.className = "bc-audit-row";
            var rMain = doc.createElement("div");
            rMain.className = "bc-audit-row-main";
            var rTitle = doc.createElement("strong");
            rTitle.textContent =
              "[" + ev.source + "] " + ev.note + " · -" + formatYuan(ev.expenseReduced);
            var rMeta = doc.createElement("span");
            rMeta.className = "bc-audit-row-meta";
            rMeta.textContent =
              ev.date +
              " · " +
              (ev.kind === "full" ? "全额双向冲销" : "部分退款净额扣减") +
              (ev.incomeOffset > 0 ? "（同步消除退款收入 " + formatYuan(ev.incomeOffset) + "）" : "");
            rMain.appendChild(rTitle);
            rMain.appendChild(rMeta);
            rRow.appendChild(rMain);
            noteRefundListEl.appendChild(rRow);
          }
        }
      }

      // 便签 3：重复消费拦截
      var dupTotalExpSaved = Math.round((s.crossPlatformExpenseSaved + s.samePlatformExpenseSaved) * 100) / 100;
      if (noteDupValEl) {
        noteDupValEl.textContent = "减少支出虚高 " + formatYuan(dupTotalExpSaved);
      }
      if (noteDupSubEl) {
        var dupParts = [
          "跨平台重复 " + res.conflicts.length + " 组（节省 " + formatYuan(s.crossPlatformExpenseSaved) + "）"
        ];
        if (res.samePlatformDuplicates.length > 0) {
          dupParts.push(
            "同平台重传去重 " +
              res.samePlatformDuplicates.length +
              " 笔（节省支出 " +
              formatYuan(s.samePlatformExpenseSaved) +
              "）"
          );
        }
        if (s.crossPlatformIncomeSaved > 0) {
          dupParts.push("收入侧跨平台去重 " + formatYuan(s.crossPlatformIncomeSaved));
        }
        noteDupSubEl.textContent = dupParts.join("；");
      }
      if (noteDupListEl) {
        clearNode(noteDupListEl);
        if (!res.conflicts.length && !res.samePlatformDuplicates.length) {
          var emptyD = doc.createElement("div");
          emptyD.textContent = "未发现跨平台或同平台重复记录。";
          noteDupListEl.appendChild(emptyD);
        } else {
          for (var ci = 0; ci < res.conflicts.length; ci += 1) {
            var cf = res.conflicts[ci];
            var dRow = doc.createElement("div");
            dRow.className = "bc-audit-row";
            var dMain = doc.createElement("div");
            dMain.className = "bc-audit-row-main";
            var dTitle = doc.createElement("strong");
            dTitle.textContent =
              cf.tpRecord.source + " × 银行 · " + formatYuan(cf.tpRecord.amount);
            var dMeta = doc.createElement("span");
            dMeta.className = "bc-audit-row-meta";
            var choiceLabel =
              cf.choice === "keep_tp"
                ? "当前：保留" + cf.tpRecord.source + "明细"
                : cf.choice === "keep_bank"
                  ? "当前：保留银行记录"
                  : "当前：两笔都保留（未扣减）";
            dMeta.textContent = cf.tpRecord.date + " · " + choiceLabel;
            dMain.appendChild(dTitle);
            dMain.appendChild(dMeta);
            dRow.appendChild(dMain);
            noteDupListEl.appendChild(dRow);
          }
          for (var sd = 0; sd < res.samePlatformDuplicates.length; sd += 1) {
            var sp = res.samePlatformDuplicates[sd];
            var sRow = doc.createElement("div");
            sRow.className = "bc-audit-row";
            var sMain = doc.createElement("div");
            sMain.className = "bc-audit-row-main";
            var sTitle = doc.createElement("strong");
            sTitle.textContent = "[同平台重传] " + sp.source + " · " + formatYuan(sp.amount);
            var sMeta = doc.createElement("span");
            sMeta.className = "bc-audit-row-meta";
            sMeta.textContent = sp.date + " · " + sp.note;
            sMain.appendChild(sTitle);
            sMain.appendChild(sMeta);
            sRow.appendChild(sMain);
            noteDupListEl.appendChild(sRow);
          }
        }
      }
    }

    function renderConflicts() {
      if (!conflictsListEl) return;
      clearNode(conflictsListEl);
      var list = state.result.conflicts;
      var pending = state.result.summary.pendingConflictCount;

      if (!list.length) {
        if (conflictsSummaryEl) {
          conflictsSummaryEl.textContent = "已核对全部渠道，当前未发现银行卡与微信/支付宝之间的跨平台重复消费。";
        }
        if (acceptAllBtn) acceptAllBtn.hidden = true;
        var okMsg = doc.createElement("p");
        okMsg.className = "bc-conflict-empty";
        okMsg.textContent = "账单干净，无跨平台重复冲突需要处理。";
        conflictsListEl.appendChild(okMsg);
        return;
      }

      if (conflictsSummaryEl) {
        conflictsSummaryEl.textContent =
          "共发现 " +
          list.length +
          " 组跨平台疑似重复（待确认 " +
          pending +
          " 组）。默认暂留商户更清晰的微信/支付宝明细，你可随时在三项之间切换并立即看到报表变化。";
      }
      if (acceptAllBtn) {
        acceptAllBtn.hidden = pending === 0;
      }

      for (var i = 0; i < list.length; i += 1) {
        (function (cf) {
          var card = doc.createElement("article");
          card.className = cf.confirmed ? "bc-conflict-card" : "bc-conflict-card is-pending";

          var head = doc.createElement("div");
          head.className = "bc-conflict-head";
          var reason = doc.createElement("span");
          reason.className = "bc-conflict-reason";
          reason.textContent = cf.reason;
          var badge = doc.createElement("span");
          badge.className = cf.confirmed ? "bc-status-badge is-confirmed" : "bc-status-badge is-pending";
          badge.textContent = cf.confirmed ? "已确认" : "待确认（暂按推荐）";
          head.appendChild(reason);
          head.appendChild(badge);
          card.appendChild(head);

          var pair = doc.createElement("div");
          pair.className = "bc-conflict-pair";

          function buildSide(rec, isKept, isDropped) {
            var side = doc.createElement("div");
            side.className =
              "bc-conflict-side" +
              (isKept ? " is-kept" : "") +
              (isDropped ? " is-dropped" : "");
            var top = doc.createElement("div");
            top.className = "bc-side-top";
            var srcTag = doc.createElement("span");
            srcTag.className = sourceTagClass(rec.source);
            srcTag.textContent = rec.source + "明细";
            var amt = doc.createElement("strong");
            amt.className = "bc-side-amount";
            amt.textContent = formatYuan(rec.amount);
            top.appendChild(srcTag);
            top.appendChild(amt);

            var noteEl = doc.createElement("div");
            noteEl.className = "bc-side-note";
            noteEl.textContent = rec.note || rec.merchant;
            var metaEl = doc.createElement("div");
            metaEl.className = "bc-side-meta";
            metaEl.textContent =
              rec.date + (rec.time ? " " + rec.time : "") + " · 分类：" + rec.category;

            side.appendChild(top);
            side.appendChild(noteEl);
            side.appendChild(metaEl);
            return side;
          }

          var tpKept = cf.choice === "keep_tp" || cf.choice === "keep_both";
          var bkKept = cf.choice === "keep_bank" || cf.choice === "keep_both";
          pair.appendChild(buildSide(cf.tpRecord, tpKept, !tpKept));
          pair.appendChild(buildSide(cf.bankRecord, bkKept, !bkKept));
          card.appendChild(pair);

          var actions = doc.createElement("div");
          actions.className = "bc-conflict-actions";
          var choices = [
            { key: "keep_tp", label: "保留" + cf.tpRecord.source + "明细（推荐）" },
            { key: "keep_bank", label: "保留银行记录" },
            { key: "keep_both", label: "两笔都保留" }
          ];
          for (var c = 0; c < choices.length; c += 1) {
            (function (opt) {
              var btn = doc.createElement("button");
              btn.type = "button";
              btn.className = cf.choice === opt.key ? "bc-choice-btn is-active" : "bc-choice-btn";
              btn.setAttribute("aria-pressed", cf.choice === opt.key ? "true" : "false");
              btn.textContent = opt.label;
              btn.addEventListener("click", function () {
                setConflictDecision(cf.id, opt.key, true);
              });
              actions.appendChild(btn);
            })(choices[c]);
          }
          card.appendChild(actions);
          conflictsListEl.appendChild(card);
        })(list[i]);
      }
    }

    function renderInsights() {
      if (!insightsGridEl || !state.insights) return;
      clearNode(insightsGridEl);
      var ins = state.insights;

      // 卡片 1：拿铁因子
      var c1 = doc.createElement("article");
      c1.className = "bc-insight-card bc-insight-card--0";
      var k1 = doc.createElement("span");
      k1.className = "bc-insight-kicker";
      k1.textContent = "拿铁因子 · 单笔 ≤ ¥30 小额高频";
      var t1 = doc.createElement("h3");
      t1.className = "bc-insight-title";
      t1.textContent = ins.latte.count + " 笔 · 合计 " + formatYuan(ins.latte.total);
      var d1 = doc.createElement("p");
      d1.className = "bc-insight-desc";
      d1.textContent =
        ins.latte.count > 0
          ? "占本期总净支出的 " +
            formatPct(ins.latte.share) +
            "。" +
            (ins.latte.topMerchant ? "最高频小额商户是「" + ins.latte.topMerchant + "」" : "") +
            (ins.latte.topCategory ? "，主要集中在「" + ins.latte.topCategory + "」。" : "。")
          : "本期没有单笔 30 元以下的小额支出。";
      c1.appendChild(k1);
      c1.appendChild(t1);
      c1.appendChild(d1);
      insightsGridEl.appendChild(c1);

      // 卡片 2：深夜消费
      var c2 = doc.createElement("article");
      c2.className = "bc-insight-card bc-insight-card--1";
      var k2 = doc.createElement("span");
      k2.className = "bc-insight-kicker";
      k2.textContent = "深夜消费 · 22:00 – 04:00";
      var t2 = doc.createElement("h3");
      t2.className = "bc-insight-title";
      var d2 = doc.createElement("p");
      d2.className = "bc-insight-desc";
      if (!ins.lateNight.hasTimeData) {
        t2.textContent = "暂无时段数据";
        d2.textContent = "当前导入账单不含具体消费时间（如仅含日期的银行日流水），暂无法统计深夜时段。";
      } else {
        t2.textContent = ins.lateNight.count + " 笔 · 合计 " + formatYuan(ins.lateNight.total);
        d2.textContent =
          ins.lateNight.count > 0
            ? "在带时间记录的 " +
              ins.lateNight.timedExpenseCount +
              " 笔支出中，深夜消费占总净支出的 " +
              formatPct(ins.lateNight.share) +
              "，适合复盘是否有冲动下单。"
            : "太自律了！带时间记录的支出中未发现 22:00–04:00 深夜下单。";
      }
      c2.appendChild(k2);
      c2.appendChild(t2);
      c2.appendChild(d2);
      insightsGridEl.appendChild(c2);

      // 卡片 3：常逛商户 Top 5
      var c3 = doc.createElement("article");
      c3.className = "bc-insight-card bc-insight-card--2";
      var k3 = doc.createElement("span");
      k3.className = "bc-insight-kicker";
      k3.textContent = "常逛商户 Top 5（按支出额排序）";
      var t3 = doc.createElement("h3");
      t3.className = "bc-insight-title";
      t3.textContent = ins.topMerchants.length
        ? "榜首：" + ins.topMerchants[0].name
        : "暂无支出商户";
      c3.appendChild(k3);
      c3.appendChild(t3);

      if (ins.topMerchants.length) {
        var bars = doc.createElement("div");
        bars.className = "bc-merchant-bars";
        var maxAmt = ins.topMerchants[0].total || 1;
        for (var m = 0; m < ins.topMerchants.length; m += 1) {
          var item = ins.topMerchants[m];
          var row = doc.createElement("div");
          row.className = "bc-merchant-row";
          var head = doc.createElement("div");
          head.className = "bc-merchant-head";
          var nameSpan = doc.createElement("span");
          nameSpan.textContent = (m + 1) + ". " + item.name + "（" + item.count + "次）";
          var amtSpan = doc.createElement("span");
          amtSpan.textContent = formatYuan(item.total);
          head.appendChild(nameSpan);
          head.appendChild(amtSpan);

          var track = doc.createElement("div");
          track.className = "bc-bar-track";
          var fill = doc.createElement("div");
          fill.className = "bc-bar-fill";
          fill.style.width = Math.max(6, Math.round((item.total / maxAmt) * 100)) + "%";
          track.appendChild(fill);

          row.appendChild(head);
          row.appendChild(track);
          bars.appendChild(row);
        }
        c3.appendChild(bars);
      } else {
        var d3 = doc.createElement("p");
        d3.className = "bc-insight-desc";
        d3.textContent = "导入支出账单后将自动汇总消费最多的前 5 个商户。";
        c3.appendChild(d3);
      }
      insightsGridEl.appendChild(c3);

      // 卡片 4：恩格尔系数与净结余率
      var c4 = doc.createElement("article");
      c4.className = "bc-insight-card bc-insight-card--3";
      var k4 = doc.createElement("span");
      k4.className = "bc-insight-kicker";
      k4.textContent = "生活结构 · 恩格尔系数与净结余率";
      var t4 = doc.createElement("h3");
      t4.className = "bc-insight-title";
      var engelStr = ins.engel.ratio === null ? "—" : formatPct(ins.engel.ratio);
      var savingsStr = ins.savings.rate === null ? "未导入收入" : formatPct(ins.savings.rate);
      t4.textContent = "恩格尔 " + engelStr + " · 结余率 " + savingsStr;
      var d4 = doc.createElement("p");
      d4.className = "bc-insight-desc";
      d4.textContent =
        "餐饮净支出 " +
        formatYuan(ins.engel.foodTotal) +
        (ins.savings.rate === null
          ? "；当前未导入收入流水（如工资卡），导入后可自动计算真实储蓄结余率。"
          : "；本期净收入 " +
            formatYuan(ins.savings.netIncome) +
            "，扣除真实净支出后净结余 " +
            formatYuan(ins.savings.netBalance) +
            "。");
      c4.appendChild(k4);
      c4.appendChild(t4);
      c4.appendChild(d4);
      insightsGridEl.appendChild(c4);
    }

    function renderRulesBar() {
      if (!rulesBarEl || !rulesListEl) return;
      clearNode(rulesListEl);
      var overrideCount = Object.keys(state.recordCategoryOverrides).length;
      if (!state.merchantRules.length && overrideCount === 0) {
        rulesBarEl.hidden = true;
        return;
      }
      rulesBarEl.hidden = false;

      for (var i = 0; i < state.merchantRules.length; i += 1) {
        (function (rule) {
          var pill = doc.createElement("span");
          pill.className = "bc-rule-pill";
          var txt = doc.createElement("span");
          txt.textContent = "商户含「" + rule.keyword + "」→ " + rule.category;
          var del = doc.createElement("button");
          del.type = "button";
          del.className = "bc-file-remove";
          del.setAttribute("aria-label", "删除规则 " + rule.keyword);
          del.textContent = "×";
          del.addEventListener("click", function () {
            removeMerchantRule(rule.id);
          });
          pill.appendChild(txt);
          pill.appendChild(del);
          rulesListEl.appendChild(pill);
        })(state.merchantRules[i]);
      }

      if (overrideCount > 0) {
        var singlePill = doc.createElement("span");
        singlePill.className = "bc-rule-pill";
        singlePill.textContent = "另有 " + overrideCount + " 条单笔分类微调";
        rulesListEl.appendChild(singlePill);
      }
    }

    function syncCategoryFilterOptions() {
      if (!filterCategoryEl || !state.result) return;
      var current = state.filters.category;
      var cats = {};
      for (var i = 0; i < state.result.activeRecords.length; i += 1) {
        cats[state.result.activeRecords[i].category] = true;
      }
      var sorted = Object.keys(cats).sort();
      clearNode(filterCategoryEl);
      var allOpt = doc.createElement("option");
      allOpt.value = "ALL";
      allOpt.textContent = "全部分类";
      filterCategoryEl.appendChild(allOpt);
      for (var j = 0; j < sorted.length; j += 1) {
        var opt = doc.createElement("option");
        opt.value = sorted[j];
        opt.textContent = sorted[j];
        filterCategoryEl.appendChild(opt);
      }
      filterCategoryEl.value = cats[current] ? current : "ALL";
      if (!cats[current]) state.filters.category = "ALL";
    }

    function getFilteredRecords() {
      if (!state.result) return [];
      var list = state.result.activeRecords;
      var f = state.filters;
      var q = String(f.search || "").trim().toLowerCase();
      var out = [];
      for (var i = 0; i < list.length; i += 1) {
        var r = list[i];
        if (f.source !== "ALL" && r.source !== f.source) continue;
        if (f.type !== "ALL" && r.type !== f.type) continue;
        if (f.category !== "ALL" && r.category !== f.category) continue;
        if (q) {
          var hay = (r.merchant + " " + r.note + " " + r.category).toLowerCase();
          if (hay.indexOf(q) === -1) continue;
        }
        out.push(r);
      }
      return out;
    }

    function renderRecordsTable() {
      if (!recordsTbodyEl) return;
      clearNode(recordsTbodyEl);
      var filtered = getFilteredRecords();
      if (recordsCountEl) {
        recordsCountEl.textContent = "共 " + filtered.length + " 条";
      }

      var displayCount = state.showAllRecords
        ? filtered.length
        : Math.min(filtered.length, PAGE_LIMIT);

      if (showAllRecordsBtn) {
        if (!state.showAllRecords && filtered.length > PAGE_LIMIT) {
          showAllRecordsBtn.hidden = false;
          showAllRecordsBtn.textContent = "显示全部 " + filtered.length + " 条记录";
        } else {
          showAllRecordsBtn.hidden = true;
        }
      }

      if (!filtered.length) {
        var emptyTr = doc.createElement("tr");
        var emptyTd = doc.createElement("td");
        emptyTd.setAttribute("colspan", "6");
        emptyTd.textContent = "没有符合当前筛选条件的记录。";
        emptyTr.appendChild(emptyTd);
        recordsTbodyEl.appendChild(emptyTr);
        return;
      }

      for (var i = 0; i < displayCount; i += 1) {
        (function (rec) {
          var tr = doc.createElement("tr");

          var tdDate = doc.createElement("td");
          tdDate.textContent = rec.date + (rec.time ? " " + rec.time : "");
          tr.appendChild(tdDate);

          var tdSrc = doc.createElement("td");
          var srcSpan = doc.createElement("span");
          srcSpan.className = sourceTagClass(rec.source);
          srcSpan.textContent = rec.source;
          tdSrc.appendChild(srcSpan);
          tr.appendChild(tdSrc);

          var tdCat = doc.createElement("td");
          if (state.editingUid === rec.uid) {
            var editor = doc.createElement("div");
            editor.className = "bc-cat-editor";

            var presets =
              rec.type === "收入"
                ? parser.DEFAULT_INCOME_CATEGORIES
                : parser.DEFAULT_EXPENSE_CATEGORIES;
            var sel = doc.createElement("select");
            for (var p = 0; p < presets.length; p += 1) {
              var opt = doc.createElement("option");
              opt.value = presets[p];
              opt.textContent = presets[p];
              sel.appendChild(opt);
            }
            if (presets.indexOf(rec.category) === -1) {
              var curOpt = doc.createElement("option");
              curOpt.value = rec.category;
              curOpt.textContent = rec.category;
              sel.appendChild(curOpt);
            }
            sel.value = rec.category;

            var customInput = doc.createElement("input");
            customInput.type = "text";
            customInput.setAttribute("placeholder", "或输入自定义分类名…");

            var checkLabel = doc.createElement("label");
            checkLabel.className = "bc-cat-editor-check";
            var cb = doc.createElement("input");
            cb.type = "checkbox";
            cb.checked = true;
            var cbText = doc.createElement("span");
            cbText.textContent = "同步应用到所有含「" + rec.merchant + "」的记录";
            checkLabel.appendChild(cb);
            checkLabel.appendChild(cbText);

            var btnRow = doc.createElement("div");
            btnRow.className = "bc-cat-editor-row";
            var saveBtn = doc.createElement("button");
            saveBtn.type = "button";
            saveBtn.className = "bc-mini-btn is-restored";
            saveBtn.textContent = "保存";
            saveBtn.addEventListener("click", function () {
              var chosen = String(customInput.value || "").trim() || sel.value;
              updateRecordCategory(rec.uid, chosen, cb.checked);
            });
            var cancelBtn = doc.createElement("button");
            cancelBtn.type = "button";
            cancelBtn.className = "bc-mini-btn";
            cancelBtn.textContent = "取消";
            cancelBtn.addEventListener("click", function () {
              state.editingUid = null;
              renderRecordsTable();
            });
            btnRow.appendChild(saveBtn);
            btnRow.appendChild(cancelBtn);

            editor.appendChild(sel);
            editor.appendChild(customInput);
            editor.appendChild(checkLabel);
            editor.appendChild(btnRow);
            tdCat.appendChild(editor);
          } else {
            var catBtn = doc.createElement("button");
            catBtn.type = "button";
            catBtn.className = "bc-cat-btn";
            catBtn.setAttribute("title", "点击修改分类或生成同商户规则");
            catBtn.textContent = rec.category + " ✎";
            catBtn.addEventListener("click", function () {
              state.editingUid = rec.uid;
              renderRecordsTable();
            });
            tdCat.appendChild(catBtn);
          }
          tr.appendChild(tdCat);

          var tdNote = doc.createElement("td");
          tdNote.textContent = rec.note || rec.merchant;
          tr.appendChild(tdNote);

          var tdAmt = doc.createElement("td");
          tdAmt.className = "is-num " + (rec.type === "收入" ? "bc-amt-income" : "bc-amt-expense");
          tdAmt.textContent = (rec.type === "收入" ? "+" : "-") + Number(rec.amount).toFixed(2);
          tr.appendChild(tdAmt);

          var tdTag = doc.createElement("td");
          if (rec.tag) {
            var chip = doc.createElement("span");
            chip.className = "bc-tag-chip";
            chip.textContent = rec.tag;
            tdTag.appendChild(chip);
          }
          tr.appendChild(tdTag);

          recordsTbodyEl.appendChild(tr);
        })(filtered[i]);
      }
    }

    // ---------- 状态变更动作 ----------
    function loadSamplePack() {
      showError("");
      var samples = sampleData.getSampleFiles();
      var batches = [];
      for (var i = 0; i < samples.length; i += 1) {
        var rows = parser.parseCsvText(samples[i].csvText);
        batches.push(parser.parseRowsToBatch(rows, samples[i].fileName, samples[i].fileId));
      }
      state.batches = batches;
      state.conflictDecisions = {};
      state.restoredNeutralIds = [];
      state.recordCategoryOverrides = {};
      state.merchantRules = [];
      state.editingUid = null;
      state.showAllRecords = false;
      recomputeAndRender();
    }

    async function loadFiles(fileList) {
      showError("");
      var files = Array.prototype.slice.call(fileList || []);
      if (!files.length) return;

      // 如果当前载入的是示例包，拖入真实文件时自动清掉示例包避免混在一起
      var isOnlySample =
        state.batches.length > 0 &&
        state.batches.every(function (b) {
          return String(b.fileId || "").indexOf("sample-") === 0;
        });
      if (isOnlySample) {
        state.batches = [];
        state.conflictDecisions = {};
        state.restoredNeutralIds = [];
        state.recordCategoryOverrides = {};
        state.merchantRules = [];
      }

      var errors = [];
      for (var i = 0; i < files.length; i += 1) {
        var file = files[i];
        try {
          var buf = await file.arrayBuffer();
          fileSeq += 1;
          var batch = await parser.parseFileBuffer(buf, file.name, "user-" + fileSeq);
          state.batches.push(batch);
        } catch (err) {
          errors.push((file.name || "文件") + "：" + (err && err.message ? err.message : String(err)));
        }
      }

      if (errors.length) {
        showError(errors.join("；"));
      }
      state.editingUid = null;
      recomputeAndRender();
    }

    function removeFile(fileId) {
      state.batches = state.batches.filter(function (b) {
        return b.fileId !== fileId;
      });
      state.editingUid = null;
      recomputeAndRender();
    }

    function clearAll() {
      showError("");
      state.batches = [];
      state.conflictDecisions = {};
      state.restoredNeutralIds = [];
      state.recordCategoryOverrides = {};
      state.merchantRules = [];
      state.editingUid = null;
      state.showAllRecords = false;
      recomputeAndRender();
    }

    function setConflictDecision(conflictId, choice, confirmed) {
      state.conflictDecisions[conflictId] = {
        choice: choice,
        confirmed: Boolean(confirmed)
      };
      recomputeAndRender();
    }

    function acceptAllRecommended() {
      if (!state.result) return;
      for (var i = 0; i < state.result.conflicts.length; i += 1) {
        var cf = state.result.conflicts[i];
        state.conflictDecisions[cf.id] = { choice: "keep_tp", confirmed: true };
      }
      recomputeAndRender();
    }

    function toggleNeutralRestore(neutralId) {
      var idx = state.restoredNeutralIds.indexOf(neutralId);
      if (idx >= 0) {
        state.restoredNeutralIds.splice(idx, 1);
      } else {
        state.restoredNeutralIds.push(neutralId);
      }
      recomputeAndRender();
    }

    function updateRecordCategory(uid, newCategory, applyToMerchant) {
      var cat = String(newCategory || "").trim();
      if (!cat || !state.result) return;
      var rec = null;
      for (var i = 0; i < state.result.activeRecords.length; i += 1) {
        if (state.result.activeRecords[i].uid === uid) {
          rec = state.result.activeRecords[i];
          break;
        }
      }
      if (!rec) return;

      if (applyToMerchant && rec.merchant && rec.merchant !== "未知商户") {
        // 移除同关键词旧规则，把新规则放到最前面
        state.merchantRules = state.merchantRules.filter(function (r) {
          return !(r.keyword === rec.merchant && r.type === rec.type);
        });
        ruleSeq += 1;
        state.merchantRules.unshift({
          id: "rule-" + ruleSeq,
          keyword: rec.merchant,
          category: cat,
          type: rec.type
        });
        delete state.recordCategoryOverrides[uid];
      } else {
        state.recordCategoryOverrides[uid] = cat;
      }

      state.editingUid = null;
      recomputeAndRender();
    }

    function removeMerchantRule(ruleId) {
      state.merchantRules = state.merchantRules.filter(function (r) {
        return r.id !== ruleId;
      });
      recomputeAndRender();
    }

    function resetCategoryRules() {
      state.merchantRules = [];
      state.recordCategoryOverrides = {};
      state.editingUid = null;
      recomputeAndRender();
    }

    function buildExportCsv() {
      var records = state.result ? state.result.activeRecords : [];
      return reconciler.exportCleanCsv(records);
    }

    function triggerDownloadCsv() {
      if (!state.result || !state.result.activeRecords.length) return;
      var csv = buildExportCsv();
      if (typeof win.Blob !== "function" || !win.URL || typeof win.URL.createObjectURL !== "function") {
        return;
      }
      var blob = new win.Blob([csv], { type: "text/csv;charset=utf-8;" });
      var url = win.URL.createObjectURL(blob);
      var a = doc.createElement("a");
      var now = new Date();
      var stamp =
        String(now.getFullYear()) +
        ("0" + (now.getMonth() + 1)).slice(-2) +
        ("0" + now.getDate()).slice(-2);
      a.setAttribute("href", url);
      a.setAttribute("download", "bill-checkup-clean-" + stamp + ".csv");
      doc.body.appendChild(a);
      a.click();
      doc.body.removeChild(a);
      win.URL.revokeObjectURL(url);
    }

    // ---------- DOM 事件绑定 ----------
    if (loadSampleBtn) {
      loadSampleBtn.addEventListener("click", loadSamplePack);
    }
    if (clearAllBtn) {
      clearAllBtn.addEventListener("click", clearAll);
    }
    if (acceptAllBtn) {
      acceptAllBtn.addEventListener("click", acceptAllRecommended);
    }
    if (resetRulesBtn) {
      resetRulesBtn.addEventListener("click", resetCategoryRules);
    }
    if (exportCsvBtn) {
      exportCsvBtn.addEventListener("click", triggerDownloadCsv);
    }
    if (showAllRecordsBtn) {
      showAllRecordsBtn.addEventListener("click", function () {
        state.showAllRecords = true;
        renderRecordsTable();
      });
    }

    if (fileInput) {
      fileInput.addEventListener("change", function () {
        if (fileInput.files && fileInput.files.length) {
          loadFiles(fileInput.files);
          fileInput.value = "";
        }
      });
    }

    if (dropZone) {
      dropZone.addEventListener("dragover", function (e) {
        if (e && e.preventDefault) e.preventDefault();
        dropZone.classList.add("is-dragover");
      });
      dropZone.addEventListener("dragleave", function () {
        dropZone.classList.remove("is-dragover");
      });
      dropZone.addEventListener("drop", function (e) {
        if (e && e.preventDefault) e.preventDefault();
        dropZone.classList.remove("is-dragover");
        if (e && e.dataTransfer && e.dataTransfer.files) {
          loadFiles(e.dataTransfer.files);
        }
      });
      dropZone.addEventListener("keydown", function (e) {
        if (e && (e.key === "Enter" || e.key === " ") && fileInput) {
          e.preventDefault();
          fileInput.click();
        }
      });
    }

    if (filterSourceEl) {
      filterSourceEl.addEventListener("change", function () {
        state.filters.source = filterSourceEl.value || "ALL";
        state.showAllRecords = false;
        renderRecordsTable();
      });
    }
    if (filterTypeEl) {
      filterTypeEl.addEventListener("change", function () {
        state.filters.type = filterTypeEl.value || "ALL";
        state.showAllRecords = false;
        renderRecordsTable();
      });
    }
    if (filterCategoryEl) {
      filterCategoryEl.addEventListener("change", function () {
        state.filters.category = filterCategoryEl.value || "ALL";
        state.showAllRecords = false;
        renderRecordsTable();
      });
    }
    if (filterSearchEl) {
      filterSearchEl.addEventListener("input", function () {
        state.filters.search = filterSearchEl.value || "";
        state.showAllRecords = false;
        renderRecordsTable();
      });
    }

    return {
      loadSamplePack: loadSamplePack,
      loadFiles: loadFiles,
      removeFile: removeFile,
      clearAll: clearAll,
      setConflictDecision: setConflictDecision,
      acceptAllRecommended: acceptAllRecommended,
      toggleNeutralRestore: toggleNeutralRestore,
      updateRecordCategory: updateRecordCategory,
      removeMerchantRule: removeMerchantRule,
      resetCategoryRules: resetCategoryRules,
      buildExportCsv: buildExportCsv,
      getState: function () {
        return {
          batches: state.batches,
          result: state.result,
          insights: state.insights,
          flows: state.flows,
          merchantRules: state.merchantRules,
          recordCategoryOverrides: state.recordCategoryOverrides,
          restoredNeutralIds: state.restoredNeutralIds
        };
      }
    };
  }

  ns.app = {
    initBillCheckupApp: initBillCheckupApp
  };

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", function () {
      initBillCheckupApp(document, global);
    });
  }
})(typeof window !== "undefined" ? window : globalThis);
