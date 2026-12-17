(function (global) {
  "use strict";

  var ns = (global.BILL_CHECKUP = global.BILL_CHECKUP || {});
  var TYPE_EXPENSE = "支出";

  function roundMoney(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
  }

  function computeInsights(records, summary) {
    var list = Array.isArray(records) ? records : [];
    var sum = summary || {};
    var netExpense = Number(sum.netExpense || 0);
    var netIncome = Number(sum.netIncome || 0);
    var netBalance = roundMoney(netIncome - netExpense);

    var latteCount = 0;
    var latteTotal = 0;
    var latteMerchantMap = {};
    var latteCatMap = {};

    var timedExpenseCount = 0;
    var lateNightCount = 0;
    var lateNightTotal = 0;

    var merchantMap = {};
    var foodTotal = 0;
    var computedExpense = 0;

    for (var i = 0; i < list.length; i += 1) {
      var r = list[i];
      if (!r || r.type !== TYPE_EXPENSE) continue;
      var amt = roundMoney(r.amount);
      if (amt <= 0) continue;
      computedExpense = roundMoney(computedExpense + amt);

      var mName = String(r.merchant || r.note || "未知商户").trim() || "未知商户";
      var cat = String(r.category || "其他支出").trim() || "其他支出";

      if (cat === "餐饮") {
        foodTotal = roundMoney(foodTotal + amt);
      }

      if (!merchantMap[mName]) {
        merchantMap[mName] = { name: mName, count: 0, total: 0 };
      }
      merchantMap[mName].count += 1;
      merchantMap[mName].total = roundMoney(merchantMap[mName].total + amt);

      if (amt <= 30) {
        latteCount += 1;
        latteTotal = roundMoney(latteTotal + amt);
        latteMerchantMap[mName] = (latteMerchantMap[mName] || 0) + 1;
        latteCatMap[cat] = roundMoney((latteCatMap[cat] || 0) + amt);
      }

      if (typeof r.hour === "number" && !isNaN(r.hour)) {
        timedExpenseCount += 1;
        if (r.hour >= 22 || r.hour < 4) {
          lateNightCount += 1;
          lateNightTotal = roundMoney(lateNightTotal + amt);
        }
      }
    }

    var denomExpense = netExpense > 0 ? netExpense : computedExpense;

    var topLatteMerchant = "";
    var topLatteMerchantCount = 0;
    for (var lm in latteMerchantMap) {
      if (Object.prototype.hasOwnProperty.call(latteMerchantMap, lm)) {
        if (latteMerchantMap[lm] > topLatteMerchantCount) {
          topLatteMerchantCount = latteMerchantMap[lm];
          topLatteMerchant = lm;
        }
      }
    }

    var topLatteCat = "";
    var topLatteCatTotal = 0;
    for (var lc in latteCatMap) {
      if (Object.prototype.hasOwnProperty.call(latteCatMap, lc)) {
        if (latteCatMap[lc] > topLatteCatTotal) {
          topLatteCatTotal = latteCatMap[lc];
          topLatteCat = lc;
        }
      }
    }

    var merchants = [];
    for (var k in merchantMap) {
      if (Object.prototype.hasOwnProperty.call(merchantMap, k)) {
        var entry = merchantMap[k];
        merchants.push({
          name: entry.name,
          count: entry.count,
          total: entry.total,
          share: denomExpense > 0 ? entry.total / denomExpense : 0
        });
      }
    }
    merchants.sort(function (a, b) {
      if (b.total !== a.total) return b.total - a.total;
      if (b.count !== a.count) return b.count - a.count;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });

    return {
      latte: {
        count: latteCount,
        total: latteTotal,
        share: denomExpense > 0 ? latteTotal / denomExpense : 0,
        topMerchant: topLatteMerchant,
        topCategory: topLatteCat
      },
      lateNight: {
        hasTimeData: timedExpenseCount > 0,
        timedExpenseCount: timedExpenseCount,
        count: lateNightCount,
        total: lateNightTotal,
        share: denomExpense > 0 ? lateNightTotal / denomExpense : 0
      },
      topMerchants: merchants.slice(0, 5),
      engel: {
        foodTotal: foodTotal,
        ratio: denomExpense > 0 ? foodTotal / denomExpense : null
      },
      savings: {
        netIncome: netIncome,
        netExpense: denomExpense,
        netBalance: netBalance,
        rate: netIncome > 0 ? netBalance / netIncome : null
      }
    };
  }

  function buildChannelCategoryFlows(records, maxCategories) {
    var limit = typeof maxCategories === "number" && maxCategories > 0 ? maxCategories : 7;
    var list = Array.isArray(records) ? records : [];
    var catTotals = {};
    var pairMap = {};
    var totalExpense = 0;

    for (var i = 0; i < list.length; i += 1) {
      var r = list[i];
      if (!r || r.type !== TYPE_EXPENSE) continue;
      var amt = roundMoney(r.amount);
      if (amt <= 0) continue;
      var src = String(r.source || "其他渠道");
      var cat = String(r.category || "其他支出");
      totalExpense = roundMoney(totalExpense + amt);
      catTotals[cat] = roundMoney((catTotals[cat] || 0) + amt);
      var key = src + "\u0000" + cat;
      pairMap[key] = roundMoney((pairMap[key] || 0) + amt);
    }

    if (totalExpense <= 0) {
      return { totalExpense: 0, flows: [] };
    }

    var sortedCats = Object.keys(catTotals).sort(function (a, b) {
      return catTotals[b] - catTotals[a];
    });
    var keptSet = {};
    var keepCount = sortedCats.length > limit ? limit : sortedCats.length;
    for (var c = 0; c < keepCount; c += 1) {
      keptSet[sortedCats[c]] = true;
    }

    var mergedPairs = {};
    for (var pk in pairMap) {
      if (!Object.prototype.hasOwnProperty.call(pairMap, pk)) continue;
      var parts = pk.split("\u0000");
      var srcName = parts[0];
      var catName = keptSet[parts[1]] ? parts[1] : "其他分类";
      var mk = srcName + "\u0000" + catName;
      mergedPairs[mk] = roundMoney((mergedPairs[mk] || 0) + pairMap[pk]);
    }

    var flows = [];
    for (var fKey in mergedPairs) {
      if (!Object.prototype.hasOwnProperty.call(mergedPairs, fKey)) continue;
      var fp = fKey.split("\u0000");
      flows.push({
        source: fp[0],
        target: fp[1],
        value: mergedPairs[fKey]
      });
    }

    flows.sort(function (a, b) {
      if (b.value !== a.value) return b.value - a.value;
      return a.source < b.source ? -1 : 1;
    });

    return {
      totalExpense: totalExpense,
      flows: flows
    };
  }

  ns.insights = {
    computeInsights: computeInsights,
    buildChannelCategoryFlows: buildChannelCategoryFlows
  };
})(typeof window !== "undefined" ? window : globalThis);
