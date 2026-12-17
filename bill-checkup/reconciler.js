(function (global) {
  "use strict";

  var ns = (global.BILL_CHECKUP = global.BILL_CHECKUP || {});

  var TYPE_EXPENSE = "支出";
  var TYPE_INCOME = "收入";
  var SOURCE_WECHAT = "微信";
  var SOURCE_ALIPAY = "支付宝";
  var SOURCE_BANK = "银行";

  var BANK_WECHAT_KEYWORDS = ["财付通", "微信支付", "微信零钱", "tenpay", "wechat", "网联"];
  var BANK_ALIPAY_KEYWORDS = ["支付宝", "网联", "alipay", "蚂蚁"];
  var BANK_GENERIC_ONLINE_KEYWORDS = ["快捷支付", "网上支付", "银联在线", "代扣"];

  function roundMoney(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
  }

  function cloneRec(rec) {
    var out = {};
    for (var k in rec) {
      if (Object.prototype.hasOwnProperty.call(rec, k)) {
        out[k] = rec[k];
      }
    }
    return out;
  }

  function parseDateMs(dateStr) {
    var parts = String(dateStr || "").split("-");
    if (parts.length !== 3) return 0;
    return Date.UTC(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  }

  function daysBetween(startDate, endDate) {
    return Math.round((parseDateMs(endDate) - parseDateMs(startDate)) / 86400000);
  }

  function withinRefundWindow(expDate, refDate, maxDays) {
    var diff = daysBetween(expDate, refDate);
    return diff >= 0 && diff <= (maxDays || 14);
  }

  function textOverlaps(a, b) {
    var na = String(a || "").trim().toLowerCase();
    var nb = String(b || "").trim().toLowerCase();
    if (!na || !nb || na === "/" || nb === "/") return false;
    return na.indexOf(nb) !== -1 || nb.indexOf(na) !== -1;
  }

  function merchantMatches(aCp, aProd, bCp, bProd) {
    if (textOverlaps(aCp, bCp) || textOverlaps(aProd, bProd)) return true;
    return !String(aCp || "").trim() && !String(bCp || "").trim();
  }

  function appendRefundNote(note, refunded) {
    var tag = "(已扣减退款 " + Number(refunded).toFixed(2) + "元)";
    return note ? note + " " + tag : tag;
  }

  function containsAny(text, keywords) {
    for (var i = 0; i < keywords.length; i += 1) {
      if (text.indexOf(keywords[i]) !== -1) return true;
    }
    return false;
  }

  function extractMerchant(rec) {
    var cp = String(rec._counterparty || rec.counterparty || "").trim();
    if (cp && cp !== "/") return cp;
    var note = String(rec.note || "").trim();
    if (!note) return "未知商户";
    var idx = note.indexOf(" - ");
    return idx > 0 ? note.slice(0, idx).trim() : note;
  }

  function reconcileBatchRefunds(candidates, skippedFullRefunds) {
    var records = candidates.map(cloneRec);
    var fullList = (skippedFullRefunds || []).map(cloneRec);
    var removedIndices = {};
    var usedFull = {};
    var refundEvents = [];
    var refundExpenseSaved = 0;
    var refundIncomeOffset = 0;

    // 预登记行级已跳过的全额退款与行级预扣减部分退款
    for (var f = 0; f < fullList.length; f += 1) {
      refundExpenseSaved = roundMoney(refundExpenseSaved + fullList[f].amount);
      refundEvents.push({
        date: fullList[f].date,
        counterparty: fullList[f].counterparty || extractMerchant(fullList[f]),
        note: fullList[f].note || fullList[f].product || "全额退款原订单",
        source: fullList[f].source,
        kind: "full",
        expenseReduced: fullList[f].amount,
        incomeOffset: 0,
        _fullIndex: f
      });
    }

    for (var p = 0; p < records.length; p += 1) {
      var preRef = Number(records[p]._partialRefundApplied || 0);
      if (records[p].type === TYPE_EXPENSE && preRef > 0) {
        refundExpenseSaved = roundMoney(refundExpenseSaved + preRef);
        refundEvents.push({
          date: records[p].date,
          counterparty: records[p]._counterparty || extractMerchant(records[p]),
          note: records[p].note,
          source: records[p].source,
          kind: "partial",
          expenseReduced: preRef,
          incomeOffset: 0,
          _preRecIndex: p
        });
      }
    }

    for (var refIdx = 0; refIdx < records.length; refIdx += 1) {
      var rec = records[refIdx];
      if (!rec._isRefund) continue;

      var refDate = rec.date;
      var refAmt = rec.amount;
      var refCp = rec._counterparty || "";
      var refProd = rec._product || "";

      // 1. 匹配行解析阶段已跳过的全额退款原支出，消除独立退款收入行
      var matchedFull = false;
      for (var skipIdx = 0; skipIdx < fullList.length; skipIdx += 1) {
        if (usedFull[skipIdx]) continue;
        var expMeta = fullList[skipIdx];
        if (
          Math.abs(expMeta.amount - refAmt) < 0.005 &&
          withinRefundWindow(expMeta.date, refDate, 14) &&
          merchantMatches(expMeta.counterparty, expMeta.product, refCp, refProd)
        ) {
          usedFull[skipIdx] = true;
          removedIndices[refIdx] = true;
          refundIncomeOffset = roundMoney(refundIncomeOffset + refAmt);
          for (var ev = 0; ev < refundEvents.length; ev += 1) {
            if (refundEvents[ev]._fullIndex === skipIdx) {
              refundEvents[ev].incomeOffset = roundMoney(refundEvents[ev].incomeOffset + refAmt);
              break;
            }
          }
          matchedFull = true;
          break;
        }
      }
      if (matchedFull) continue;

      // 2. 匹配已提前在原订单状态扣减过的部分退款，消除伴生退款收入行
      var matchedPre = false;
      for (var expIdx = 0; expIdx < records.length; expIdx += 1) {
        if (removedIndices[expIdx] || records[expIdx].type !== TYPE_EXPENSE) continue;
        var preAmt = Number(records[expIdx]._partialRefundApplied || 0);
        if (
          preAmt > 0 &&
          Math.abs(preAmt - refAmt) < 0.005 &&
          withinRefundWindow(records[expIdx].date, refDate, 14) &&
          merchantMatches(records[expIdx]._counterparty, records[expIdx]._product, refCp, refProd)
        ) {
          records[expIdx]._partialRefundApplied = 0;
          removedIndices[refIdx] = true;
          refundIncomeOffset = roundMoney(refundIncomeOffset + refAmt);
          for (var ev2 = 0; ev2 < refundEvents.length; ev2 += 1) {
            if (refundEvents[ev2]._preRecIndex === expIdx) {
              refundEvents[ev2].incomeOffset = roundMoney(refundEvents[ev2].incomeOffset + refAmt);
              break;
            }
          }
          matchedPre = true;
          break;
        }
      }
      if (matchedPre) continue;

      // 3. 匹配未标记退款状态的原支出（全额优先，其次部分退款）
      var exactIdx = -1;
      var partialIdx = -1;
      for (var k = 0; k < records.length; k += 1) {
        if (removedIndices[k] || records[k].type !== TYPE_EXPENSE) continue;
        if (!withinRefundWindow(records[k].date, refDate, 14)) continue;
        if (!merchantMatches(records[k]._counterparty, records[k]._product, refCp, refProd)) continue;
        if (Math.abs(records[k].amount - refAmt) < 0.005) {
          exactIdx = k;
          break;
        }
        if (partialIdx === -1 && records[k].amount > refAmt) {
          partialIdx = k;
        }
      }

      if (exactIdx !== -1) {
        removedIndices[exactIdx] = true;
        removedIndices[refIdx] = true;
        refundExpenseSaved = roundMoney(refundExpenseSaved + refAmt);
        refundIncomeOffset = roundMoney(refundIncomeOffset + refAmt);
        refundEvents.push({
          date: records[exactIdx].date,
          counterparty: records[exactIdx]._counterparty || extractMerchant(records[exactIdx]),
          note: records[exactIdx].note,
          source: records[exactIdx].source,
          kind: "full",
          expenseReduced: refAmt,
          incomeOffset: refAmt
        });
      } else if (partialIdx !== -1) {
        records[partialIdx].amount = roundMoney(records[partialIdx].amount - refAmt);
        records[partialIdx].note = appendRefundNote(records[partialIdx].note || "", refAmt);
        removedIndices[refIdx] = true;
        refundExpenseSaved = roundMoney(refundExpenseSaved + refAmt);
        refundIncomeOffset = roundMoney(refundIncomeOffset + refAmt);
        refundEvents.push({
          date: records[partialIdx].date,
          counterparty: records[partialIdx]._counterparty || extractMerchant(records[partialIdx]),
          note: records[partialIdx].note,
          source: records[partialIdx].source,
          kind: "partial",
          expenseReduced: refAmt,
          incomeOffset: refAmt
        });
      }
      // 4. 找不到当期原支出的跨期退款，保留为「收入 / 退款」
    }

    var cleaned = [];
    for (var idx = 0; idx < records.length; idx += 1) {
      if (!removedIndices[idx]) {
        cleaned.push(records[idx]);
      }
    }

    var cleanEvents = refundEvents.map(function (ev) {
      return {
        date: ev.date,
        counterparty: ev.counterparty,
        note: ev.note,
        source: ev.source,
        kind: ev.kind,
        expenseReduced: roundMoney(ev.expenseReduced),
        incomeOffset: roundMoney(ev.incomeOffset)
      };
    });

    return {
      records: cleaned,
      refundEvents: cleanEvents,
      refundExpenseSaved: refundExpenseSaved,
      refundIncomeOffset: refundIncomeOffset
    };
  }

  function sortKeyForMatch(rec) {
    return (
      (rec.date || "") +
      "|" +
      (rec.time || "") +
      "|" +
      (rec.type || "") +
      "|" +
      Number(rec.amount || 0).toFixed(2) +
      "|" +
      (rec.source || "") +
      "|" +
      (rec.import_id || "")
    );
  }

  function bankMatchesThirdParty(bankRec, tpRec, dayDiff) {
    var bankText = ((bankRec.note || "") + " " + (bankRec.category || "")).toLowerCase();
    if (tpRec.source === SOURCE_WECHAT && containsAny(bankText, BANK_WECHAT_KEYWORDS)) {
      return true;
    }
    if (tpRec.source === SOURCE_ALIPAY && containsAny(bankText, BANK_ALIPAY_KEYWORDS)) {
      return true;
    }
    if (dayDiff === 0 && containsAny(bankText, BANK_GENERIC_ONLINE_KEYWORDS)) {
      return true;
    }
    return false;
  }

  function toPublicRecord(rec, tag, overrides) {
    var uid = rec.uid || rec.import_id;
    var defaultCat = rec.defaultCategory || rec.category;
    var merchant = extractMerchant(rec);
    var finalCat = defaultCat;

    var merchantRules = (overrides && overrides.merchantRules) || [];
    var searchHay = (merchant + " " + (rec.note || "")).toLowerCase();
    for (var r = 0; r < merchantRules.length; r += 1) {
      var rule = merchantRules[r];
      if (!rule || !rule.keyword || !rule.category) continue;
      if (rule.type && rule.type !== rec.type) continue;
      if (searchHay.indexOf(String(rule.keyword).toLowerCase()) !== -1) {
        finalCat = rule.category;
        break;
      }
    }

    var catOverrides = (overrides && overrides.recordCategoryOverrides) || {};
    if (catOverrides[uid]) {
      finalCat = catOverrides[uid];
    }

    return {
      uid: uid,
      import_id: rec.import_id,
      date: rec.date,
      time: rec.time || "",
      hour: rec.hour !== undefined ? rec.hour : null,
      type: rec.type,
      amount: roundMoney(rec.amount),
      category: finalCat,
      defaultCategory: defaultCat,
      merchant: merchant,
      note: rec.note || "",
      source: rec.source,
      tag: tag || ""
    };
  }

  function reconcileBatches(batches, overrides) {
    var opts = overrides || {};
    var conflictDecisions = opts.conflictDecisions || {};
    var restoredSet = {};
    var restoredIds = Array.isArray(opts.restoredNeutralIds) ? opts.restoredNeutralIds : [];
    for (var ri = 0; ri < restoredIds.length; ri += 1) {
      restoredSet[restoredIds[ri]] = true;
    }

    // 确定性排序批次，保证导入顺序无关
    var sortedBatches = (Array.isArray(batches) ? batches : []).slice().sort(function (a, b) {
      var ka = (a.source || "") + "|" + (a.fileName || "") + "|" + (a.fileId || "");
      var kb = (b.source || "") + "|" + (b.fileName || "") + "|" + (b.fileId || "");
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });

    var rawExpense = 0;
    var samePlatformExpenseSaved = 0;
    var refundExpenseSaved = 0;
    var refundIncomeOffset = 0;
    var neutralExpenseSaved = 0;
    var neutralNonExpenseCount = 0;
    var neutralNonExpenseAmount = 0;
    var crossPlatformExpenseSaved = 0;
    var crossPlatformIncomeSaved = 0;

    var seenImportIds = {};
    var samePlatformDuplicates = [];
    var allRefundEvents = [];
    var allNeutralItems = [];
    var allInvalidItems = [];
    var tpPool = [];
    var bankPool = [];
    var restoredRecords = [];

    for (var bIdx = 0; bIdx < sortedBatches.length; bIdx += 1) {
      var batch = sortedBatches[bIdx];
      if (!batch) continue;

      // 1. 收集无效状态行
      var invList = Array.isArray(batch.invalidSkipped) ? batch.invalidSkipped : [];
      for (var iv = 0; iv < invList.length; iv += 1) {
        allInvalidItems.push(cloneRec(invList[iv]));
      }

      // 2. 收集并统计中性流转项（含可恢复项处理）
      var neutList = Array.isArray(batch.neutralSkipped) ? batch.neutralSkipped : [];
      for (var ni = 0; ni < neutList.length; ni += 1) {
        var nItem = cloneRec(neutList[ni]);
        var isRestored = Boolean(nItem.restorable && restoredSet[nItem.id]);
        nItem.restored = isRestored;
        allNeutralItems.push(nItem);

        if (nItem.impactsExpense) {
          rawExpense = roundMoney(rawExpense + nItem.amount);
          if (!isRestored) {
            neutralExpenseSaved = roundMoney(neutralExpenseSaved + nItem.amount);
          }
        } else {
          neutralNonExpenseCount += 1;
          neutralNonExpenseAmount = roundMoney(neutralNonExpenseAmount + nItem.amount);
        }

        if (isRestored) {
          restoredRecords.push({
            uid: nItem.id,
            import_id: nItem.import_id,
            date: nItem.date,
            time: nItem.time || "",
            hour: nItem.hour !== undefined ? nItem.hour : null,
            type: nItem.type,
            amount: roundMoney(nItem.amount),
            category: nItem.category,
            defaultCategory: nItem.category,
            note: nItem.note,
            source: nItem.source,
            _counterparty: nItem.counterparty || ""
          });
        }
      }

      // 3. 统计原始有效支出并执行同平台去重（在退款冲销前去重，避免重复文件二次冲销）
      var rawCandidates = Array.isArray(batch.candidates) ? batch.candidates : [];
      var dedupedCandidates = [];
      for (var ci = 0; ci < rawCandidates.length; ci += 1) {
        var cand = rawCandidates[ci];
        if (cand.type === TYPE_EXPENSE) {
          var originalExp = roundMoney(cand.amount + Number(cand._partialRefundApplied || 0));
          rawExpense = roundMoney(rawExpense + originalExp);
        }
        if (cand.import_id && seenImportIds[cand.import_id]) {
          samePlatformDuplicates.push({
            source: cand.source,
            date: cand.date,
            type: cand.type,
            amount: roundMoney(cand.amount + Number(cand._partialRefundApplied || 0)),
            note: cand.note,
            import_id: cand.import_id
          });
          if (cand.type === TYPE_EXPENSE) {
            samePlatformExpenseSaved = roundMoney(
              samePlatformExpenseSaved + cand.amount + Number(cand._partialRefundApplied || 0)
            );
          }
          continue;
        }
        if (cand.import_id) seenImportIds[cand.import_id] = true;
        dedupedCandidates.push(cand);
      }

      // 全额退款原订单也先按 import_id 防止重复文件双计
      var rawFullRefunds = Array.isArray(batch.skippedFullRefunds) ? batch.skippedFullRefunds : [];
      var dedupedFullRefunds = [];
      for (var fi = 0; fi < rawFullRefunds.length; fi += 1) {
        var fullItem = rawFullRefunds[fi];
        rawExpense = roundMoney(rawExpense + fullItem.amount);
        var fullKey = fullItem.import_id ? "full:" + fullItem.import_id : null;
        if (fullKey && seenImportIds[fullKey]) {
          samePlatformDuplicates.push({
            source: fullItem.source,
            date: fullItem.date,
            type: TYPE_EXPENSE,
            amount: fullItem.amount,
            note: fullItem.note,
            import_id: fullItem.import_id
          });
          samePlatformExpenseSaved = roundMoney(samePlatformExpenseSaved + fullItem.amount);
          continue;
        }
        if (fullKey) seenImportIds[fullKey] = true;
        dedupedFullRefunds.push(fullItem);
      }

      // 4. 单批次内执行 14 天退款冲销
      var refundRes = reconcileBatchRefunds(dedupedCandidates, dedupedFullRefunds);
      refundExpenseSaved = roundMoney(refundExpenseSaved + refundRes.refundExpenseSaved);
      refundIncomeOffset = roundMoney(refundIncomeOffset + refundRes.refundIncomeOffset);
      for (var re = 0; re < refundRes.refundEvents.length; re += 1) {
        allRefundEvents.push(refundRes.refundEvents[re]);
      }

      for (var cr = 0; cr < refundRes.records.length; cr += 1) {
        var item = refundRes.records[cr];
        if (item.source === SOURCE_BANK) {
          bankPool.push(item);
        } else {
          tpPool.push(item);
        }
      }
    }

    // 5. 顺序无关的跨平台重复检测（第三方微信/支付宝 vs 银行）
    tpPool.sort(function (a, b) {
      var ka = sortKeyForMatch(a);
      var kb = sortKeyForMatch(b);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    bankPool.sort(function (a, b) {
      var ka = sortKeyForMatch(a);
      var kb = sortKeyForMatch(b);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });

    var usedBankIdx = {};
    var conflicts = [];
    var nonConflictRecords = [];

    for (var ti = 0; ti < tpPool.length; ti += 1) {
      var tp = tpPool[ti];
      var bestBankIdx = -1;
      var bestDayDiff = 99;

      for (var bi = 0; bi < bankPool.length; bi += 1) {
        if (usedBankIdx[bi]) continue;
        var bk = bankPool[bi];
        if (tp.type !== bk.type) continue;
        if (Math.abs(tp.amount - bk.amount) >= 0.005) continue;
        var dayDiff = Math.abs(daysBetween(tp.date, bk.date));
        if (dayDiff > 1) continue;
        if (!bankMatchesThirdParty(bk, tp, dayDiff)) continue;
        if (dayDiff < bestDayDiff) {
          bestDayDiff = dayDiff;
          bestBankIdx = bi;
          if (dayDiff === 0) break;
        }
      }

      if (bestBankIdx !== -1) {
        usedBankIdx[bestBankIdx] = true;
        var matchedBank = bankPool[bestBankIdx];
        var cid = "conflict|" + tp.import_id + "|" + matchedBank.import_id;
        var savedDecision = conflictDecisions[cid];
        var choice =
          savedDecision &&
          (savedDecision.choice === "keep_tp" ||
            savedDecision.choice === "keep_bank" ||
            savedDecision.choice === "keep_both")
            ? savedDecision.choice
            : "keep_tp";
        var confirmed = Boolean(savedDecision && savedDecision.confirmed);

        conflicts.push({
          id: cid,
          tpRecord: toPublicRecord(tp, "保留" + tp.source + "明细", opts),
          bankRecord: toPublicRecord(matchedBank, "保留银行记录", opts),
          dayDiff: bestDayDiff,
          reason:
            "同金额 ¥" +
            Number(tp.amount).toFixed(2) +
            " · 日期相差 " +
            bestDayDiff +
            " 天 · 银行摘要匹配" +
            tp.source +
            "渠道",
          choice: choice,
          confirmed: confirmed
        });
      } else {
        nonConflictRecords.push(toPublicRecord(tp, "", opts));
      }
    }

    for (var bi2 = 0; bi2 < bankPool.length; bi2 += 1) {
      if (!usedBankIdx[bi2]) {
        nonConflictRecords.push(toPublicRecord(bankPool[bi2], "", opts));
      }
    }

    // 6. 汇总生效记录与跨平台节省金额
    var activeRecords = nonConflictRecords.slice();
    var pendingConflictCount = 0;

    for (var cIdx = 0; cIdx < conflicts.length; cIdx += 1) {
      var cf = conflicts[cIdx];
      if (!cf.confirmed) pendingConflictCount += 1;

      if (cf.choice === "keep_tp") {
        var tpKeep = cloneRec(cf.tpRecord);
        tpKeep.tag = cf.confirmed ? "去重·保留" + tpKeep.source : "去重·暂留" + tpKeep.source + "(待确认)";
        activeRecords.push(tpKeep);
        if (cf.bankRecord.type === TYPE_EXPENSE) {
          crossPlatformExpenseSaved = roundMoney(crossPlatformExpenseSaved + cf.bankRecord.amount);
        } else {
          crossPlatformIncomeSaved = roundMoney(crossPlatformIncomeSaved + cf.bankRecord.amount);
        }
      } else if (cf.choice === "keep_bank") {
        var bkKeep = cloneRec(cf.bankRecord);
        bkKeep.tag = "去重·保留银行";
        activeRecords.push(bkKeep);
        if (cf.tpRecord.type === TYPE_EXPENSE) {
          crossPlatformExpenseSaved = roundMoney(crossPlatformExpenseSaved + cf.tpRecord.amount);
        } else {
          crossPlatformIncomeSaved = roundMoney(crossPlatformIncomeSaved + cf.tpRecord.amount);
        }
      } else {
        var tpBoth = cloneRec(cf.tpRecord);
        var bkBoth = cloneRec(cf.bankRecord);
        tpBoth.tag = "人工确认·保留双笔";
        bkBoth.tag = "人工确认·保留双笔";
        activeRecords.push(tpBoth);
        activeRecords.push(bkBoth);
      }
    }

    for (var rr = 0; rr < restoredRecords.length; rr += 1) {
      activeRecords.push(toPublicRecord(restoredRecords[rr], "已手动恢复", opts));
    }

    // 按日期与时间降序排列
    activeRecords.sort(function (a, b) {
      var ka = (a.date || "") + " " + (a.time || "00:00");
      var kb = (b.date || "") + " " + (b.time || "00:00");
      if (ka !== kb) return ka > kb ? -1 : 1;
      return (a.uid || "") < (b.uid || "") ? -1 : 1;
    });

    var netExpense = 0;
    var netIncome = 0;
    for (var ai = 0; ai < activeRecords.length; ai += 1) {
      if (activeRecords[ai].type === TYPE_EXPENSE) {
        netExpense = roundMoney(netExpense + activeRecords[ai].amount);
      } else if (activeRecords[ai].type === TYPE_INCOME) {
        netIncome = roundMoney(netIncome + activeRecords[ai].amount);
      }
    }

    var expenseSaved = roundMoney(rawExpense - netExpense);
    var netBalance = roundMoney(netIncome - netExpense);

    return {
      activeRecords: activeRecords,
      conflicts: conflicts,
      neutralItems: allNeutralItems,
      invalidItems: allInvalidItems,
      refundEvents: allRefundEvents,
      samePlatformDuplicates: samePlatformDuplicates,
      summary: {
        rawExpense: rawExpense,
        netExpense: netExpense,
        expenseSaved: expenseSaved,
        neutralExpenseSaved: neutralExpenseSaved,
        refundExpenseSaved: refundExpenseSaved,
        crossPlatformExpenseSaved: crossPlatformExpenseSaved,
        samePlatformExpenseSaved: samePlatformExpenseSaved,
        neutralNonExpenseCount: neutralNonExpenseCount,
        neutralNonExpenseAmount: neutralNonExpenseAmount,
        refundIncomeOffset: refundIncomeOffset,
        crossPlatformIncomeSaved: crossPlatformIncomeSaved,
        netIncome: netIncome,
        netBalance: netBalance,
        activeCount: activeRecords.length,
        pendingConflictCount: pendingConflictCount
      }
    };
  }

  function escapeCsvCell(val) {
    var str = String(val == null ? "" : val);
    // 防范 Excel 公式注入（以 = + - @ \t \r 开头时前置单引号）
    if (/^[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function exportCleanCsv(records) {
    var headers = ["日期", "时间", "收/支", "金额(元)", "分类", "渠道", "商户与备注", "对账标记"];
    var lines = [headers.join(",")];
    var list = Array.isArray(records) ? records : [];
    for (var i = 0; i < list.length; i += 1) {
      var r = list[i];
      var row = [
        escapeCsvCell(r.date || ""),
        escapeCsvCell(r.time || ""),
        escapeCsvCell(r.type || ""),
        Number(r.amount || 0).toFixed(2),
        escapeCsvCell(r.category || ""),
        escapeCsvCell(r.source || ""),
        escapeCsvCell(r.note || ""),
        escapeCsvCell(r.tag || "")
      ];
      lines.push(row.join(","));
    }
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  ns.reconciler = {
    reconcileBatches: reconcileBatches,
    exportCleanCsv: exportCleanCsv
  };
})(typeof window !== "undefined" ? window : globalThis);
