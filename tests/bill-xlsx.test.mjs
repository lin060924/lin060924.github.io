import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { loadScripts, clone } from "./helpers.mjs";

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildMinimalZip(entries, { compress = false, encrypted = false } = {}) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const rawBytes = Buffer.from(content, "utf8");
    const dataBytes = compress ? zlib.deflateRawSync(rawBytes) : rawBytes;
    const method = compress ? 8 : 0;
    const flags = encrypted ? 1 : 0;
    const checksum = crc32(rawBytes);

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(dataBytes.length, 18);
    local.writeUInt32LE(rawBytes.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    nameBytes.copy(local, 30);

    localParts.push(local, dataBytes);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(dataBytes.length, 20);
    central.writeUInt32LE(rawBytes.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);

    centralParts.push(central);
    offset += local.length + dataBytes.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function sampleXlsxEntries() {
  return [
    {
      name: "xl/workbook.xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
        <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <sheets><sheet name="账单" sheetId="1" r:id="rId1"/></sheets>
        </workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      content: `<?xml version="1.0" encoding="UTF-8"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet_main.xml"/>
        </Relationships>`,
    },
    {
      name: "xl/sharedStrings.xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
        <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <si><t>交易时间</t></si>
          <si><r><t>瑞幸</t></r><r><t>咖啡 &amp; 拿铁</t></r></si>
          <si><t>支出</t></si>
        </sst>`,
    },
    {
      name: "xl/styles.xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
        <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <numFmts count="1">
            <numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm:ss"/>
          </numFmts>
          <cellXfs count="3">
            <xf numFmtId="0"/>
            <xf numFmtId="14"/>
            <xf numFmtId="164"/>
          </cellXfs>
        </styleSheet>`,
    },
    {
      name: "xl/worksheets/sheet_main.xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData>
            <row r="1">
              <c r="A1" t="s"><v>0</v></c>
              <c r="B1" t="inlineStr"><is><t>交易对方</t></is></c>
              <c r="C1" t="str"><v>收/支</v></c>
              <c r="D1" t="inlineStr"><is><t>金额(元)</t></is></c>
            </row>
            <row r="2">
              <c r="A2" s="2"><v>46368.5</v></c>
              <c r="B2" t="s"><v>1</v></c>
              <c r="D2"><v>29.9</v></c>
            </row>
            <row r="3">
              <c r="A3" s="1"><v>46369</v></c>
              <c r="C3" t="s"><v>2</v></c>
              <c r="D3" t="inlineStr"><is><t>¥18.50</t></is></c>
            </row>
          </sheetData>
        </worksheet>`,
    },
  ];
}

test("test_read_xlsx_stored_and_deflate_with_shared_strings_and_sparse_cols", async () => {
  const sandbox = loadScripts(["bill-checkup/xlsx-reader.js"]);
  const reader = sandbox.BILL_CHECKUP && sandbox.BILL_CHECKUP.xlsxReader;
  assert.ok(reader && typeof reader.readXlsxRows === "function");

  for (const compress of [false, true]) {
    const zipBuf = buildMinimalZip(sampleXlsxEntries(), { compress });
    const rows = clone(await reader.readXlsxRows(new Uint8Array(zipBuf)));
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[0], ["交易时间", "交易对方", "收/支", "金额(元)"]);
    assert.deepEqual(rows[1], ["2026-12-12 12:00:00", "瑞幸咖啡 & 拿铁", "", "29.9"]);
    assert.deepEqual(rows[2], ["2026-12-13", "", "支出", "¥18.50"]);
  }
});

test("test_read_xlsx_rejects_encrypted_or_invalid_zip", async () => {
  const sandbox = loadScripts(["bill-checkup/xlsx-reader.js"]);
  const reader = sandbox.BILL_CHECKUP.xlsxReader;

  await assert.rejects(
    () => reader.readXlsxRows(new Uint8Array(Buffer.from("not a zip file", "utf8"))),
    /无法解析|格式/
  );

  const encZip = buildMinimalZip(sampleXlsxEntries(), { encrypted: true });
  await assert.rejects(
    () => reader.readXlsxRows(new Uint8Array(encZip)),
    /加密/
  );
});
