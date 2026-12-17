(function (global) {
  "use strict";

  var ns = (global.BILL_CHECKUP = global.BILL_CHECKUP || {});

  var BUILTIN_DATE_FMT_IDS = {
    14: "date",
    15: "date",
    16: "date",
    17: "date",
    18: "time",
    19: "time",
    20: "time",
    21: "time",
    22: "datetime",
    45: "time",
    46: "time",
    47: "time"
  };

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function excelSerialToDateString(serial, hasTimeHint) {
    if (typeof serial !== "number" || !isFinite(serial)) return "";
    var wholeDays = Math.floor(serial);
    var frac = serial - wholeDays;
    var totalSec = Math.round(frac * 86400);
    if (totalSec >= 86400) {
      wholeDays += 1;
      totalSec = 0;
    }
    var ms = Date.UTC(1899, 11, 30) + wholeDays * 86400000;
    var d = new Date(ms);
    var datePart =
      d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
    if (totalSec > 0 || hasTimeHint) {
      var hh = Math.floor(totalSec / 3600);
      var mm = Math.floor((totalSec % 3600) / 60);
      var ss = totalSec % 60;
      return datePart + " " + pad2(hh) + ":" + pad2(mm) + ":" + pad2(ss);
    }
    return datePart;
  }

  function decodeXmlEntities(str) {
    if (!str) return "";
    return str
      .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) {
        return String.fromCodePoint(parseInt(hex, 16));
      })
      .replace(/&#(\d+);/g, function (_, dec) {
        return String.fromCodePoint(parseInt(dec, 10));
      })
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  }

  function parseAttributes(attrText) {
    var attrs = {};
    if (!attrText) return attrs;
    var re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    var m;
    while ((m = re.exec(attrText)) !== null) {
      attrs[m[1]] = decodeXmlEntities(m[2] !== undefined ? m[2] : m[3]);
    }
    return attrs;
  }

  function colLettersToIndex(ref) {
    var m = /^([A-Za-z]+)/.exec(ref || "");
    if (!m) return -1;
    var letters = m[1].toUpperCase();
    var idx = 0;
    for (var i = 0; i < letters.length; i += 1) {
      idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return idx - 1;
  }

  function findEocdOffset(bytes) {
    var minOffset = Math.max(0, bytes.length - 65557);
    for (var i = bytes.length - 22; i >= minOffset; i -= 1) {
      if (
        bytes[i] === 0x50 &&
        bytes[i + 1] === 0x4b &&
        bytes[i + 2] === 0x05 &&
        bytes[i + 3] === 0x06
      ) {
        return i;
      }
    }
    return -1;
  }

  function parseZipEntries(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 22) {
      throw new Error("无法解析该 .xlsx 文件，请确认是有效的标准 Excel 表格。");
    }
    var eocdOffset = findEocdOffset(bytes);
    if (eocdOffset < 0) {
      throw new Error("无法解析该 .xlsx 文件（非有效的 ZIP/Excel 表格格式）。");
    }

    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var totalEntries = view.getUint16(eocdOffset + 10, true);
    var cdOffset = view.getUint32(eocdOffset + 16, true);
    var decoder = new TextDecoder("utf-8");
    var entries = new Map();

    var pos = cdOffset;
    for (var i = 0; i < totalEntries; i += 1) {
      if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) {
        throw new Error("无法解析该 .xlsx 文件目录结构，可能文件已损坏。");
      }
      var flags = view.getUint16(pos + 8, true);
      if ((flags & 1) !== 0) {
        throw new Error("该 .xlsx 文件已加密，浏览器无法直接读取。请先用 Excel/WPS 解密后另存为无密码 .xlsx 或 .csv。");
      }
      var method = view.getUint16(pos + 10, true);
      var compSize = view.getUint32(pos + 20, true);
      var nameLen = view.getUint16(pos + 28, true);
      var extraLen = view.getUint16(pos + 30, true);
      var commentLen = view.getUint16(pos + 32, true);
      var localHeaderOffset = view.getUint32(pos + 42, true);

      var name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
      entries.set(name.replace(/\\/g, "/"), {
        name: name,
        method: method,
        compSize: compSize,
        localHeaderOffset: localHeaderOffset
      });

      pos += 46 + nameLen + extraLen + commentLen;
    }

    return entries;
  }

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("当前浏览器版本过低，不支持本地解压 .xlsx，请升级浏览器或导出 .csv 格式。");
    }
    var stream = new Blob([compressedBytes])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    var ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }

  async function readZipEntryText(bytes, entries, targetPath) {
    var entry = entries.get(targetPath);
    if (!entry) return null;

    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var lh = entry.localHeaderOffset;
    if (lh + 30 > bytes.length || view.getUint32(lh, true) !== 0x04034b50) {
      throw new Error("无法解析 .xlsx 内部数据段，请确认文件完整未损坏。");
    }
    var nameLen = view.getUint16(lh + 26, true);
    var extraLen = view.getUint16(lh + 28, true);
    var dataStart = lh + 30 + nameLen + extraLen;
    var slice = bytes.subarray(dataStart, dataStart + entry.compSize);

    var raw;
    if (entry.method === 0) {
      raw = slice;
    } else if (entry.method === 8) {
      raw = await inflateRaw(slice);
    } else {
      throw new Error("不支持的 .xlsx 压缩方式（method=" + entry.method + "），请另存为 .csv 后重试。");
    }
    return new TextDecoder("utf-8").decode(raw);
  }

  function parseSharedStrings(xml) {
    if (!xml) return [];
    var strings = [];
    var siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    var m;
    while ((m = siRe.exec(xml)) !== null) {
      var body = m[1];
      var tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      var tm;
      var parts = [];
      while ((tm = tRe.exec(body)) !== null) {
        parts.push(decodeXmlEntities(tm[1]));
      }
      strings.push(parts.join(""));
    }
    return strings;
  }

  function isDateFormatCode(code) {
    if (!code) return false;
    var cleaned = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").toLowerCase();
    return /[ymd]/.test(cleaned) && !/#/.test(cleaned);
  }

  function hasTimeFormatCode(code) {
    if (!code) return false;
    var cleaned = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").toLowerCase();
    return /h|s/.test(cleaned);
  }

  function parseDateStyles(stylesXml) {
    var dateStyleMap = {};
    if (!stylesXml) return dateStyleMap;

    var customFormats = {};
    var nfRe = /<numFmt\b([^>]*)\/?>/g;
    var m;
    while ((m = nfRe.exec(stylesXml)) !== null) {
      var attrs = parseAttributes(m[1]);
      if (attrs.numFmtId && attrs.formatCode) {
        customFormats[attrs.numFmtId] = attrs.formatCode;
      }
    }

    var xfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
    if (!xfsMatch) return dateStyleMap;

    var xfRe = /<xf\b([^>]*)(?:\/>|>[\s\S]*?<\/xf>)/g;
    var idx = 0;
    while ((m = xfRe.exec(xfsMatch[1])) !== null) {
      var xfAttrs = parseAttributes(m[1]);
      var fmtId = parseInt(xfAttrs.numFmtId || "0", 10);
      if (BUILTIN_DATE_FMT_IDS[fmtId]) {
        dateStyleMap[idx] = BUILTIN_DATE_FMT_IDS[fmtId];
      } else if (customFormats[String(fmtId)] && isDateFormatCode(customFormats[String(fmtId)])) {
        dateStyleMap[idx] = hasTimeFormatCode(customFormats[String(fmtId)]) ? "datetime" : "date";
      }
      idx += 1;
    }
    return dateStyleMap;
  }

  function resolveFirstSheetPath(workbookXml, relsXml) {
    var fallback = "xl/worksheets/sheet1.xml";
    if (!workbookXml || !relsXml) return fallback;

    var sheetMatch = /<sheet\b([^>]*)\/?>/.exec(workbookXml);
    if (!sheetMatch) return fallback;
    var sheetAttrs = parseAttributes(sheetMatch[1]);
    var rid = sheetAttrs["r:id"] || sheetAttrs.id;
    if (!rid) return fallback;

    var relRe = /<Relationship\b([^>]*)\/?>/g;
    var m;
    while ((m = relRe.exec(relsXml)) !== null) {
      var relAttrs = parseAttributes(m[1]);
      if (relAttrs.Id === rid && relAttrs.Target) {
        var target = relAttrs.Target.replace(/\\/g, "/");
        if (target.charAt(0) === "/") return target.slice(1);
        if (target.indexOf("xl/") === 0) return target;
        return "xl/" + target;
      }
    }
    return fallback;
  }

  function cleanCellString(val) {
    return String(val == null ? "" : val)
      .replace(/^[\t ]+|[\t ]+$/g, "");
  }

  function parseWorksheetXml(sheetXml, sharedStrings, dateStyles) {
    var rows = [];
    if (!sheetXml) return rows;

    var rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    var rm;
    while ((rm = rowRe.exec(sheetXml)) !== null) {
      var rowBody = rm[1];
      var cells = [];
      var autoCol = 0;
      var cellRe = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
      var cm;

      while ((cm = cellRe.exec(rowBody)) !== null) {
        var attrs = parseAttributes(cm[1]);
        var inner = cm[2] || "";
        var colIdx = attrs.r ? colLettersToIndex(attrs.r) : autoCol;
        if (colIdx < 0) colIdx = autoCol;
        while (cells.length < colIdx) {
          cells.push("");
        }

        var cellType = attrs.t || "";
        var value = "";
        if (cellType === "inlineStr") {
          var tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
          var tm;
          var parts = [];
          while ((tm = tRe.exec(inner)) !== null) {
            parts.push(decodeXmlEntities(tm[1]));
          }
          value = parts.join("");
        } else {
          var vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
          var rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : "";
          if (cellType === "s") {
            var sIdx = parseInt(rawVal, 10);
            value = !isNaN(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : "";
          } else if (cellType === "str" || cellType === "e") {
            value = rawVal;
          } else if (cellType === "b") {
            value = rawVal === "1" ? "TRUE" : "FALSE";
          } else if (rawVal !== "") {
            var styleIdx = attrs.s !== undefined ? parseInt(attrs.s, 10) : -1;
            var dateKind = styleIdx >= 0 ? dateStyles[styleIdx] : null;
            if (dateKind) {
              var num = parseFloat(rawVal);
              value = !isNaN(num) ? excelSerialToDateString(num, dateKind === "datetime") : rawVal;
            } else {
              value = rawVal;
            }
          }
        }

        cells[colIdx] = cleanCellString(value);
        autoCol = colIdx + 1;
      }

      rows.push(cells);
    }
    return rows;
  }

  async function readXlsxRows(input) {
    var bytes =
      input instanceof Uint8Array
        ? input
        : input instanceof ArrayBuffer
          ? new Uint8Array(input)
          : null;
    if (!bytes) {
      throw new Error("无法解析该 .xlsx 文件，输入数据无效。");
    }

    var entries = parseZipEntries(bytes);
    var workbookXml = await readZipEntryText(bytes, entries, "xl/workbook.xml");
    var relsXml = await readZipEntryText(bytes, entries, "xl/_rels/workbook.xml.rels");
    var sheetPath = resolveFirstSheetPath(workbookXml, relsXml);
    var sheetXml = await readZipEntryText(bytes, entries, sheetPath);
    if (!sheetXml) {
      sheetXml = await readZipEntryText(bytes, entries, "xl/worksheets/sheet1.xml");
    }
    if (!sheetXml) {
      throw new Error("无法在 .xlsx 中找到工作表内容，请确认文件是否为标准 Excel 账单。");
    }

    var sharedXml = await readZipEntryText(bytes, entries, "xl/sharedStrings.xml");
    var stylesXml = await readZipEntryText(bytes, entries, "xl/styles.xml");

    var sharedStrings = parseSharedStrings(sharedXml);
    var dateStyles = parseDateStyles(stylesXml);
    return parseWorksheetXml(sheetXml, sharedStrings, dateStyles);
  }

  ns.xlsxReader = {
    readXlsxRows: readXlsxRows,
    excelSerialToDateString: excelSerialToDateString
  };
})(typeof window !== "undefined" ? window : globalThis);
