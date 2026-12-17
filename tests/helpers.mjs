import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, "..");

export function loadScripts(relPaths, extraGlobals = {}) {
  const sandbox = {
    console,
    Math,
    Date,
    JSON,
    Number,
    String,
    Array,
    Object,
    RegExp,
    Error,
    parseInt,
    parseFloat,
    isNaN,
    Uint8Array,
    Uint16Array,
    Uint32Array,
    ArrayBuffer,
    DataView,
    TextDecoder,
    TextEncoder,
    DecompressionStream,
    ReadableStream,
    Response,
    Blob,
    Promise,
    Set,
    Map,
    ...extraGlobals,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  for (const rel of relPaths) {
    const absPath = path.resolve(ROOT_DIR, rel);
    const code = fs.readFileSync(absPath, "utf8");
    vm.runInNewContext(code, sandbox, { filename: absPath });
  }
  return sandbox;
}

export function clone(val) {
  return JSON.parse(JSON.stringify(val));
}
