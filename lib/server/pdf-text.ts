import "server-only";
import { inflateRawSync, inflateSync } from "node:zlib";

/*
 * Minimal, dependency-free PDF text reader used to pre-check a resume (email / phone) BEFORE the AI
 * call. It is not a full PDF renderer: it inflates Flate streams (including object streams), reads
 * ToUnicode CMaps to decode CID fonts (Word / Google Docs exports), and pulls the strings shown by
 * Tj / TJ / ' / " operators, plus URI annotations (mailto:, tel:). Anything it can't read is skipped;
 * the AI extraction and the save-time duplicate check remain the backstop.
 */

type Obj = { num: number; body: string; stream?: Buffer };

const latin1 = (b: Buffer) => b.toString("latin1");

function inflate(buf: Buffer): Buffer | null {
  for (const fn of [inflateSync, inflateRawSync]) {
    try {
      return fn(buf);
    } catch {
      /* try the next variant */
    }
  }
  // tolerate a truncated tail (common in hand-made PDFs)
  try {
    return inflateSync(buf, { finishFlush: 2 /* Z_SYNC_FLUSH */ });
  } catch {
    return null;
  }
}

/** Decode a stream's bytes according to its dictionary (Flate only; others are returned as-is or dropped). */
function decodeStream(dict: string, raw: Buffer): Buffer | null {
  const filters = dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/)?.[1] ?? "";
  if (!filters) return raw;
  if (/FlateDecode/.test(filters) && !/DCTDecode|JPXDecode|CCITT|JBIG2/.test(filters)) return inflate(raw);
  return null; // images and exotic encodings carry no text we need
}

/** Every "N G obj … endobj" in the file, with its stream decoded. Object streams are expanded too. */
function readObjects(pdf: Buffer): Obj[] {
  const s = latin1(pdf);
  const out: Obj[] = [];
  const re = /(\d+)\s+\d+\s+obj\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const end = s.indexOf("endobj", start);
    if (end < 0) break;
    let body = s.slice(start, end);
    let stream: Buffer | undefined;
    const si = body.search(/stream\r?\n/);
    if (si >= 0) {
      const dict = body.slice(0, si);
      const dataStart = start + si + (body[si + 6] === "\r" ? 8 : 7);
      const len = Number(dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/)?.[1]);
      const es = s.indexOf("endstream", dataStart);
      const dataEnd = Number.isFinite(len) && len > 0 && dataStart + len <= pdf.length ? dataStart + len : es >= 0 ? es : end;
      const decoded = decodeStream(dict, pdf.subarray(dataStart, dataEnd));
      if (decoded) stream = decoded;
      body = dict;
    }
    out.push({ num: Number(m[1]), body, stream });
    re.lastIndex = end;
  }
  // expand object streams (PDF 1.5+): "/Type /ObjStm /N n /First f"
  for (const o of [...out]) {
    if (!o.stream || !/\/Type\s*\/ObjStm/.test(o.body)) continue;
    const n = Number(o.body.match(/\/N\s+(\d+)/)?.[1]);
    const first = Number(o.body.match(/\/First\s+(\d+)/)?.[1]);
    if (!n || !Number.isFinite(first)) continue;
    const text = latin1(o.stream);
    const head = text.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n; i++) {
      const num = head[i * 2];
      const off = first + head[i * 2 + 1];
      const next = i + 1 < n ? first + head[(i + 1) * 2 + 1] : text.length;
      if (Number.isFinite(num) && Number.isFinite(off)) out.push({ num, body: text.slice(off, next) });
    }
  }
  return out;
}

type CMap = { bytes: number; map: Map<number, string> };

const hexToUtf16 = (hex: string) => {
  let r = "";
  for (let i = 0; i + 4 <= hex.length; i += 4) r += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
  if (hex.length % 4 === 2) r += String.fromCharCode(parseInt(hex.slice(-2), 16));
  return r;
};

/** Parse a ToUnicode CMap (bfchar + bfrange). */
function parseCMap(src: string): CMap {
  const map = new Map<number, string>();
  const cs = src.match(/begincodespacerange\s*<([0-9a-fA-F]+)>/);
  const bytes = cs ? Math.max(1, cs[1].length / 2) : 2;
  for (const block of src.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const e of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) map.set(parseInt(e[1], 16), hexToUtf16(e[2]));
  }
  for (const block of src.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const e of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(\[[^\]]*\]|<[0-9a-fA-F]*>)/g)) {
      const lo = parseInt(e[1], 16);
      const hi = Math.min(parseInt(e[2], 16), lo + 0xffff);
      if (e[3].startsWith("[")) {
        [...e[3].matchAll(/<([0-9a-fA-F]*)>/g)].forEach((d, i) => lo + i <= hi && map.set(lo + i, hexToUtf16(d[1])));
      } else {
        const base = e[3].slice(1, -1);
        const start = parseInt(base.slice(-4) || "0", 16);
        const prefix = hexToUtf16(base.slice(0, -4));
        for (let c = lo; c <= hi; c++) map.set(c, prefix + String.fromCharCode(start + (c - lo)));
      }
    }
  }
  return { bytes, map };
}

/** Bytes of a PDF literal string "(…)" with escapes resolved. */
function literalBytes(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== "\\") {
      out.push(c.charCodeAt(0) & 0xff);
      continue;
    }
    const n = s[++i];
    if (n === undefined) break;
    const esc: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12, "(": 40, ")": 41, "\\": 92 };
    if (n in esc) out.push(esc[n]);
    else if (/[0-7]/.test(n)) {
      let oct = n;
      while (oct.length < 3 && /[0-7]/.test(s[i + 1] ?? "")) oct += s[++i];
      out.push(parseInt(oct, 8) & 0xff);
    } else if (n === "\r" || n === "\n") {
      if (n === "\r" && s[i + 1] === "\n") i++;
    } else out.push(n.charCodeAt(0) & 0xff);
  }
  return out;
}

function decodeBytes(bytes: number[], cmap?: CMap): string {
  if (!cmap) return String.fromCharCode(...bytes);
  let r = "";
  for (let i = 0; i + cmap.bytes <= bytes.length; i += cmap.bytes) {
    let code = 0;
    for (let k = 0; k < cmap.bytes; k++) code = (code << 8) | bytes[i + k];
    r += cmap.map.get(code) ?? (cmap.bytes === 1 ? String.fromCharCode(code) : "");
  }
  return r;
}

/** Rough advance width of a string in em (good enough to tell a letter gap from a word gap). */
function emWidth(t: string): number {
  let w = 0;
  for (const ch of t) w += /[@MWmw%]/.test(ch) ? 0.9 : /[A-Z0-9#&]/.test(ch) ? 0.65 : /[iljtfrI.,:;'|!()[\] -]/.test(ch) ? 0.3 : 0.52;
  return w;
}

/**
 * Text shown by one content stream. Positions are tracked so that per-glyph placement (Canva,
 * some design tools) joins letters into words: a line break when the baseline moves, a space when
 * the horizontal jump is clearly larger than the glyphs just drawn, otherwise nothing.
 */
function contentText(src: string, fonts: Map<string, CMap>): string {
  let out = "";
  let cmap: CMap | undefined;
  let i = 0;
  const pending: string[] = []; // string operands of the current operator
  const nums: number[] = []; // numeric operands of the current operator
  let lastName = "";
  let fontSize = 10;
  let scale = 1; // text-matrix scale
  let lineX = 0, lineY = 0; // start of the current line (text space → user space, approx.)
  let x = 0, y = 0; // where the last move put us
  let drawn = 0; // estimated width (in em) drawn since the last move
  const eff = () => Math.max(1, Math.abs(fontSize * scale));
  const moveTo = (nx: number, ny: number) => {
    if (out && drawn) {
      if (Math.abs(ny - y) > 0.5 * eff()) out += "\n";
      else if (nx > x + (drawn + 0.3) * eff() || nx < x - eff()) out += " ";
    }
    x = nx;
    y = ny;
    drawn = 0;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "(") {
      let depth = 1;
      let j = i + 1;
      for (; j < src.length && depth; j++) {
        if (src[j] === "\\") j++;
        else if (src[j] === "(") depth++;
        else if (src[j] === ")") depth--;
      }
      pending.push(decodeBytes(literalBytes(src.slice(i + 1, j - 1)), cmap));
      i = j;
    } else if (c === "<" && src[i + 1] !== "<") {
      const j = src.indexOf(">", i);
      const hex = src.slice(i + 1, j < 0 ? src.length : j).replace(/\s+/g, "");
      const bytes: number[] = [];
      for (let k = 0; k < hex.length; k += 2) bytes.push(parseInt(hex.slice(k, k + 2).padEnd(2, "0"), 16));
      pending.push(decodeBytes(bytes, cmap));
      i = j < 0 ? src.length : j + 1;
    } else if (c === "[" || c === "]") {
      i++;
    } else if (c === "/") {
      const m = /^\/([^\s/<>[\]()%]+)/.exec(src.slice(i, i + 128));
      lastName = m?.[1] ?? "";
      i += (m?.[0].length ?? 1);
    } else if (/[-+.\d]/.test(c)) {
      const m = /^[-+]?\d*\.?\d+/.exec(src.slice(i, i + 32));
      const v = Number(m?.[0]);
      if (v < -180 && pending.length) pending.push(" "); // large TJ kerning gap = word space
      if (Number.isFinite(v)) nums.push(v);
      i += m?.[0].length || 1;
    } else if (/[A-Za-z'"*]/.test(c)) {
      const m = /^[A-Za-z'"*]+/.exec(src.slice(i, i + 8))!;
      const op = m[0];
      const n = (k: number) => nums[nums.length - k] ?? 0; // k-th operand from the end
      if (op === "Tf") {
        cmap = fonts.get(lastName);
        fontSize = n(1) || fontSize;
      } else if (op === "BT") {
        lineX = lineY = 0;
        scale = 1;
      } else if (op === "Tm" && nums.length >= 6) {
        scale = Math.hypot(n(6), n(5)) || 1;
        lineX = n(2);
        lineY = n(1);
        moveTo(lineX, lineY);
      } else if ((op === "Td" || op === "TD") && nums.length >= 2) {
        lineX += n(2) * scale;
        lineY += n(1) * scale;
        moveTo(lineX, lineY);
      } else if (op === "T*") {
        out += "\n";
        drawn = 0;
      } else if (op === "Tj" || op === "TJ" || op === "'" || op === '"') {
        if (op !== "Tj" && op !== "TJ") out += "\n";
        const t = pending.join("");
        out += t;
        drawn += emWidth(t);
      } else if (op === "ET") {
        out += "\n";
        drawn = 0;
      }
      pending.length = 0;
      nums.length = 0;
      i += op.length;
    } else i++;
  }
  return out;
}

/** Plain text of a PDF (best effort). Never throws; returns "" when nothing readable is found. */
export function pdfText(pdf: Buffer): string {
  try {
    const objs = readObjects(pdf);
    const byNum = new Map(objs.map((o) => [o.num, o]));
    // font object number → CMap
    const fontCMap = new Map<number, CMap>();
    for (const o of objs) {
      const ref = o.body.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
      const cm = ref && byNum.get(Number(ref[1]))?.stream;
      if (cm) fontCMap.set(o.num, parseCMap(latin1(cm)));
    }
    // resource name (/F1) → CMap, from every /Font << … >> dictionary (inline or referenced)
    const fonts = new Map<string, CMap>();
    const addFontDict = (d: string) => {
      for (const e of d.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) {
        const cm = fontCMap.get(Number(e[2]));
        if (cm && !fonts.has(e[1])) fonts.set(e[1], cm);
      }
    };
    for (const o of objs) {
      for (const m of o.body.matchAll(/\/Font\s*(<<[\s\S]*?>>|(\d+)\s+\d+\s+R)/g)) {
        if (m[2]) addFontDict(byNum.get(Number(m[2]))?.body ?? "");
        else addFontDict(m[1]);
      }
    }
    let text = "";
    for (const o of objs) {
      if (!o.stream || /\/Subtype\s*\/(Image|XML)|\/Type\s*\/(ObjStm|XRef|Metadata)|\/Length1|begincmap/.test(o.body + (o.stream.length < 400 ? latin1(o.stream) : ""))) continue;
      const src = latin1(o.stream);
      if (!/\bBT\b/.test(src)) continue;
      text += contentText(src, fonts) + "\n";
    }
    // link annotations often carry the email / phone as mailto: / tel:
    for (const o of objs) for (const u of o.body.matchAll(/\/URI\s*\(([^)]*)\)/g)) text += `\n${u[1]}`;
    return text.replace(/\u0000/g, "").replace(/[ \t]+/g, " ");
  } catch {
    return "";
  }
}
