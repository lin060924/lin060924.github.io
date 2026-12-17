(function (global) {
  "use strict";

  var ns = (global.BILL_CHECKUP = global.BILL_CHECKUP || {});
  var SVG_NS = "http://www.w3.org/2000/svg";

  var SOURCE_COLORS = {
    "微信": "#2e6b55",
    "支付宝": "#3e7fa8",
    "银行": "#d99226"
  };

  var TARGET_PALETTE = [
    "#c96b4b",
    "#2e6b55",
    "#b5446e",
    "#3e7fa8",
    "#d99226",
    "#7b5ea7",
    "#5b8a72",
    "#9c7a62"
  ];

  function round2(v) {
    return Math.round(v * 100) / 100;
  }

  function clearNode(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function computeSankeyLayout(flows, width, height) {
    var w = width || 760;
    var h = height || 360;
    var list = Array.isArray(flows)
      ? flows.filter(function (f) {
          return f && Number(f.value) > 0;
        })
      : [];

    if (list.length === 0) {
      return { width: w, height: h, total: 0, leftNodes: [], rightNodes: [], links: [] };
    }

    var leftMap = {};
    var rightMap = {};
    var total = 0;

    for (var i = 0; i < list.length; i += 1) {
      var f = list[i];
      var val = Number(f.value);
      total += val;
      leftMap[f.source] = (leftMap[f.source] || 0) + val;
      rightMap[f.target] = (rightMap[f.target] || 0) + val;
    }

    var leftNames = Object.keys(leftMap).sort(function (a, b) {
      return leftMap[b] - leftMap[a];
    });
    var rightNames = Object.keys(rightMap).sort(function (a, b) {
      return rightMap[b] - rightMap[a];
    });

    var padTop = 24;
    var padBottom = 24;
    var padLeft = 148;
    var padRight = 158;
    var nodeWidth = 18;
    var nodeGap = 16;
    var minNodeHeight = 22;
    var usableH = Math.max(180, h - padTop - padBottom);

    var leftScale = (usableH - nodeGap * Math.max(0, leftNames.length - 1)) / total;
    var rightScale = (usableH - nodeGap * Math.max(0, rightNames.length - 1)) / total;
    var scale = Math.max(0.02, Math.min(leftScale, rightScale));

    function measureColumn(names, valueMap) {
      var heights = [];
      var sumH = 0;
      for (var idx = 0; idx < names.length; idx += 1) {
        var nh = Math.max(minNodeHeight, valueMap[names[idx]] * scale);
        heights.push(nh);
        sumH += nh;
      }
      var totalH = sumH + nodeGap * Math.max(0, names.length - 1);
      return { heights: heights, totalH: totalH };
    }

    var leftMetrics = measureColumn(leftNames, leftMap);
    var rightMetrics = measureColumn(rightNames, rightMap);
    var finalH = Math.max(
      h,
      Math.ceil(Math.max(leftMetrics.totalH, rightMetrics.totalH) + padTop + padBottom)
    );
    var innerH = finalH - padTop - padBottom;

    var leftNodes = [];
    var leftByName = {};
    var ly = padTop + Math.max(0, (innerH - leftMetrics.totalH) / 2);

    for (var li = 0; li < leftNames.length; li += 1) {
      var ln = leftNames[li];
      var lVal = leftMap[ln];
      var lh = leftMetrics.heights[li];
      var lNode = {
        name: ln,
        value: round2(lVal),
        share: lVal / total,
        x: padLeft,
        y: round2(ly),
        w: nodeWidth,
        h: round2(lh),
        color: SOURCE_COLORS[ln] || "#6e564b",
        cursorY: ly
      };
      leftNodes.push(lNode);
      leftByName[ln] = lNode;
      ly += lh + nodeGap;
    }

    var rightNodes = [];
    var rightByName = {};
    var ry = padTop + Math.max(0, (innerH - rightMetrics.totalH) / 2);

    for (var ri = 0; ri < rightNames.length; ri += 1) {
      var rn = rightNames[ri];
      var rVal = rightMap[rn];
      var rh = rightMetrics.heights[ri];
      var rNode = {
        name: rn,
        value: round2(rVal),
        share: rVal / total,
        x: w - padRight - nodeWidth,
        y: round2(ry),
        w: nodeWidth,
        h: round2(rh),
        color: TARGET_PALETTE[ri % TARGET_PALETTE.length],
        cursorY: ry
      };
      rightNodes.push(rNode);
      rightByName[rn] = rNode;
      ry += rh + nodeGap;
    }

    // 排序连线，尽量减少交叉
    var leftOrder = {};
    var rightOrder = {};
    for (var a = 0; a < leftNames.length; a += 1) leftOrder[leftNames[a]] = a;
    for (var b = 0; b < rightNames.length; b += 1) rightOrder[rightNames[b]] = b;

    var sortedLinks = list.slice().sort(function (x, y) {
      if (leftOrder[x.source] !== leftOrder[y.source]) {
        return leftOrder[x.source] - leftOrder[y.source];
      }
      return rightOrder[x.target] - rightOrder[y.target];
    });

    var links = [];
    for (var k = 0; k < sortedLinks.length; k += 1) {
      var fl = sortedLinks[k];
      var sn = leftByName[fl.source];
      var tn = rightByName[fl.target];
      var valAmt = Number(fl.value);
      var sh = (valAmt / sn.value) * sn.h;
      var th = (valAmt / tn.value) * tn.h;

      var x0 = sn.x + sn.w;
      var x1 = tn.x;
      var cx = round2((x0 + x1) / 2);

      var y0Top = round2(sn.cursorY);
      var y0Bot = round2(sn.cursorY + sh);
      var y1Top = round2(tn.cursorY);
      var y1Bot = round2(tn.cursorY + th);

      sn.cursorY += sh;
      tn.cursorY += th;

      var pathD =
        "M " + x0 + " " + y0Top +
        " C " + cx + " " + y0Top + ", " + cx + " " + y1Top + ", " + x1 + " " + y1Top +
        " L " + x1 + " " + y1Bot +
        " C " + cx + " " + y1Bot + ", " + cx + " " + y0Bot + ", " + x0 + " " + y0Bot +
        " Z";

      links.push({
        source: fl.source,
        target: fl.target,
        value: round2(valAmt),
        sourceShare: valAmt / sn.value,
        totalShare: valAmt / total,
        color: sn.color,
        path: pathD
      });
    }

    return {
      width: w,
      height: finalH,
      total: round2(total),
      leftNodes: leftNodes,
      rightNodes: rightNodes,
      links: links
    };
  }

  function renderSankeySvg(container, flows, doc, statusEl) {
    if (!container || !doc) return;
    clearNode(container);

    var layout = computeSankeyLayout(flows, 760, 340);
    if (!layout.links.length) {
      var empty = doc.createElement("p");
      empty.className = "sankey-empty";
      empty.textContent = "暂无支出数据可绘制资金流向图（可载入示例账单或包含支出的流水文件）。";
      container.appendChild(empty);
      if (statusEl) statusEl.textContent = "等待支出数据…";
      return;
    }

    var defaultStatus =
      "将鼠标移到任意渠道、分类或连线上，可高亮查看精确流向金额（当前净支出合计 ¥" +
      layout.total.toFixed(2) +
      "）。";
    if (statusEl) statusEl.textContent = defaultStatus;

    var svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + layout.width + " " + layout.height);
    svg.setAttribute("class", "sankey-svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "支付渠道到消费分类的资金流向桑基图");

    var linkEls = [];
    var linksGroup = doc.createElementNS(SVG_NS, "g");
    linksGroup.setAttribute("class", "sankey-links");

    function setHighlight(predicate, message) {
      for (var i = 0; i < linkEls.length; i += 1) {
        var entry = linkEls[i];
        if (!predicate) {
          entry.el.setAttribute("class", "sankey-link");
        } else if (predicate(entry.data)) {
          entry.el.setAttribute("class", "sankey-link is-active");
        } else {
          entry.el.setAttribute("class", "sankey-link is-dimmed");
        }
      }
      if (statusEl) {
        statusEl.textContent = message || defaultStatus;
      }
    }

    for (var i = 0; i < layout.links.length; i += 1) {
      (function (lk) {
        var pathEl = doc.createElementNS(SVG_NS, "path");
        pathEl.setAttribute("d", lk.path);
        pathEl.setAttribute("fill", lk.color);
        pathEl.setAttribute("class", "sankey-link");
        pathEl.setAttribute("tabindex", "0");
        var msg =
          lk.source +
          " → " +
          lk.target +
          "：¥" +
          lk.value.toFixed(2) +
          "（占" +
          lk.source +
          "支出 " +
          (lk.sourceShare * 100).toFixed(1) +
          "%，占总净支出 " +
          (lk.totalShare * 100).toFixed(1) +
          "%）";
        pathEl.setAttribute("aria-label", msg);

        pathEl.addEventListener("mouseenter", function () {
          setHighlight(function (d) {
            return d.source === lk.source && d.target === lk.target;
          }, msg);
        });
        pathEl.addEventListener("focus", function () {
          setHighlight(function (d) {
            return d.source === lk.source && d.target === lk.target;
          }, msg);
        });
        pathEl.addEventListener("mouseleave", function () {
          setHighlight(null, defaultStatus);
        });
        pathEl.addEventListener("blur", function () {
          setHighlight(null, defaultStatus);
        });

        linksGroup.appendChild(pathEl);
        linkEls.push({ el: pathEl, data: lk });
      })(layout.links[i]);
    }
    svg.appendChild(linksGroup);

    var nodesGroup = doc.createElementNS(SVG_NS, "g");
    nodesGroup.setAttribute("class", "sankey-nodes");

    function renderNodeList(nodes, side) {
      for (var n = 0; n < nodes.length; n += 1) {
        (function (nd) {
          var g = doc.createElementNS(SVG_NS, "g");
          g.setAttribute("class", "sankey-node");
          g.setAttribute("tabindex", "0");

          var rect = doc.createElementNS(SVG_NS, "rect");
          rect.setAttribute("x", String(nd.x));
          rect.setAttribute("y", String(nd.y));
          rect.setAttribute("width", String(nd.w));
          rect.setAttribute("height", String(nd.h));
          rect.setAttribute("rx", "5");
          rect.setAttribute("fill", nd.color);
          rect.setAttribute("class", "sankey-node-rect");
          g.appendChild(rect);

          var label = doc.createElementNS(SVG_NS, "text");
          var midY = round2(nd.y + nd.h / 2);
          label.setAttribute("y", String(midY - 3));
          label.setAttribute("class", "sankey-node-label");
          if (side === "left") {
            label.setAttribute("x", String(nd.x - 10));
            label.setAttribute("text-anchor", "end");
          } else {
            label.setAttribute("x", String(nd.x + nd.w + 10));
            label.setAttribute("text-anchor", "start");
          }
          label.textContent = nd.name;
          g.appendChild(label);

          var sub = doc.createElementNS(SVG_NS, "text");
          sub.setAttribute("y", String(midY + 13));
          sub.setAttribute("class", "sankey-node-meta");
          if (side === "left") {
            sub.setAttribute("x", String(nd.x - 10));
            sub.setAttribute("text-anchor", "end");
          } else {
            sub.setAttribute("x", String(nd.x + nd.w + 10));
            sub.setAttribute("text-anchor", "start");
          }
          sub.textContent = "¥" + nd.value.toFixed(2) + " · " + (nd.share * 100).toFixed(1) + "%";
          g.appendChild(sub);

          var nodeMsg =
            (side === "left" ? "支付渠道「" : "消费分类「") +
            nd.name +
            "」：¥" +
            nd.value.toFixed(2) +
            "（占总净支出 " +
            (nd.share * 100).toFixed(1) +
            "%）";
          g.setAttribute("aria-label", nodeMsg);

          g.addEventListener("mouseenter", function () {
            setHighlight(function (d) {
              return side === "left" ? d.source === nd.name : d.target === nd.name;
            }, nodeMsg);
          });
          g.addEventListener("focus", function () {
            setHighlight(function (d) {
              return side === "left" ? d.source === nd.name : d.target === nd.name;
            }, nodeMsg);
          });
          g.addEventListener("mouseleave", function () {
            setHighlight(null, defaultStatus);
          });
          g.addEventListener("blur", function () {
            setHighlight(null, defaultStatus);
          });

          nodesGroup.appendChild(g);
        })(nodes[n]);
      }
    }

    renderNodeList(layout.leftNodes, "left");
    renderNodeList(layout.rightNodes, "right");
    svg.appendChild(nodesGroup);
    container.appendChild(svg);
  }

  ns.sankey = {
    computeSankeyLayout: computeSankeyLayout,
    renderSankeySvg: renderSankeySvg
  };
})(typeof window !== "undefined" ? window : globalThis);
