import { gfetch } from "../../lib/http";
import { log } from "../../log";

/**
 * MostReader (mostreader.co) ป้องกันการคัดลอกเนื้อหาตอนด้วยฟอนต์สลับตัวอักษร:
 *
 *  - ข้อความใน #novel-content ไม่ใช่อักษรไทย แต่เป็นอักษรจีนช่วง U+4FF1–U+504B
 *    แล้วใช้ฟอนต์ "MReaderFont" (ฝังเป็น base64 ใน <style> ของหน้าอ่านตอน) แสดงเป็นอักษรไทย
 *  - ระหว่างตัวอักษรแทรก U+200B (zero-width space) ไว้ทุกตัว
 *
 * ตัวอย่างที่ตรวจสอบจากหน้าจริงที่บันทึกไว้ (ตอนที่ 1 และตอนที่ 3 ของ /info/368):
 *  - ฟอนต์ถูกต้องตรงกันทั้ง 2 ตอน cmap แมป U+4FF1.. -> glyph ชื่อ uni0E01.. (ระยะห่างคงที่ 0x41F0)
 *  - ถอดรหัสแล้วชื่อตอนตรงกับชื่อที่หน้าเว็บแสดงเป็นตัวอักษรปกติ และไม่เหลืออักษรจีนตกค้าง
 *
 * วิธีถอดรหัส (เรียงตามลำดับความน่าเชื่อถือ):
 *  1) อ่านตาราง cmap + post ของ MReaderFont ที่ฝังอยู่ในหน้านั้น ๆ โดยตรง (ถ้าเว็บเปลี่ยนตารางสลับ
 *     สคริปต์ยังถอดได้เอง ตราบใดที่ชื่อ glyph ยังเป็น uniXXXX)
 *  2) ถ้าอ่านฟอนต์ไม่ได้ ใช้ตารางสำรองแบบคงที่ (U+4FF1–U+504B -> U+0E01–U+0E5B)
 */

const FONT_FAMILY_RE = /font-family\s*:\s*["']?MReaderFont\b/i;
const THAI_FIRST = 0x0e01;
const THAI_LAST = 0x0e5b;
const STATIC_FIRST = 0x4ff1;
const STATIC_LAST = 0x504b;
const STATIC_OFFSET = 0x41f0;
const LEFTOVER_RE = /[\u3400-\u9fff]/g;

export interface MostReaderDecodeResult {
  source: "font" | "static";
  replaced: number; // จำนวนอักขระที่ถูกแทนที่
  unknown: number; // อักษรจีนที่ยังเหลืออยู่หลังถอดรหัส (ควรเป็น 0)
}

/** ตารางสำรอง: U+4FF1..U+504B -> U+0E01..U+0E5B */
export function buildStaticMap(): Map<string, string> {
  const map = new Map<string, string>();
  for (let cp = STATIC_FIRST; cp <= STATIC_LAST; cp++) {
    map.set(String.fromCharCode(cp), String.fromCharCode(cp - STATIC_OFFSET));
  }
  return map;
}

function readTag(dv: DataView, off: number): string {
  return String.fromCharCode(
    dv.getUint8(off),
    dv.getUint8(off + 1),
    dv.getUint8(off + 2),
    dv.getUint8(off + 3)
  );
}

/** อ่าน cmap (รูปแบบ 4 และ 12) -> Map<codepoint, glyphId> เฉพาะช่วง BMP */
function parseCmap(dv: DataView, base: number): Map<number, number> {
  const out = new Map<number, number>();
  const numTables = dv.getUint16(base + 2);
  for (let i = 0; i < numTables; i++) {
    const rec = base + 4 + i * 8;
    const sub = base + dv.getUint32(rec + 4);
    const format = dv.getUint16(sub);
    if (format === 4) {
      const segX2 = dv.getUint16(sub + 6);
      const segCount = segX2 / 2;
      const endBase = sub + 14;
      const startBase = endBase + segX2 + 2; // +2 = reservedPad
      const deltaBase = startBase + segX2;
      const rangeBase = deltaBase + segX2;
      for (let s = 0; s < segCount; s++) {
        const end = dv.getUint16(endBase + 2 * s);
        const start = dv.getUint16(startBase + 2 * s);
        const delta = dv.getUint16(deltaBase + 2 * s);
        const rangeOffset = dv.getUint16(rangeBase + 2 * s);
        if (start === 0xffff) continue;
        for (let c = start; c <= end; c++) {
          let gid: number;
          if (rangeOffset === 0) {
            gid = (c + delta) & 0xffff;
          } else {
            const g = dv.getUint16(rangeBase + 2 * s + rangeOffset + 2 * (c - start));
            if (g === 0) continue;
            gid = (g + delta) & 0xffff;
          }
          if (gid !== 0 && !out.has(c)) out.set(c, gid);
        }
      }
    } else if (format === 12) {
      const nGroups = dv.getUint32(sub + 12);
      for (let g = 0; g < nGroups; g++) {
        const o = sub + 16 + g * 12;
        const start = dv.getUint32(o);
        const end = Math.min(dv.getUint32(o + 4), 0xffff);
        const startGid = dv.getUint32(o + 8);
        for (let c = start; c <= end; c++) {
          const gid = startGid + (c - start);
          if (gid !== 0 && !out.has(c)) out.set(c, gid);
        }
      }
    }
  }
  return out;
}

/** อ่านชื่อ glyph จากตาราง post เวอร์ชัน 2.0 (ชื่อมาตรฐาน Mac 0-257 ไม่ได้ใช้ จึงคืนค่าว่าง) */
function parsePostNames(dv: DataView, base: number, length: number): string[] | null {
  if (dv.getUint32(base) !== 0x00020000) return null;
  const numGlyphs = dv.getUint16(base + 32);
  const idxBase = base + 34;
  const end = base + length;
  let p = idxBase + numGlyphs * 2;
  const strings: string[] = [];
  while (p < end) {
    const len = dv.getUint8(p);
    let s = "";
    for (let k = 0; k < len; k++) s += String.fromCharCode(dv.getUint8(p + 1 + k));
    strings.push(s);
    p += 1 + len;
  }
  const names: string[] = [];
  for (let g = 0; g < numGlyphs; g++) {
    const idx = dv.getUint16(idxBase + 2 * g);
    names.push(idx >= 258 ? strings[idx - 258] ?? "" : "");
  }
  return names;
}

/**
 * อ่านตารางสลับจากไฟล์ฟอนต์ TTF: อักขระที่ cmap ชี้ไปยัง glyph ชื่อ uniXXXX (อักษรไทย)
 * คืน null ถ้าอ่านไม่ได้หรือไม่พบรายการเลย
 */
export function parseFontMap(buf: ArrayBuffer): Map<string, string> | null {
  try {
    const dv = new DataView(buf);
    const sfnt = dv.getUint32(0);
    if (sfnt !== 0x00010000 && readTag(dv, 0) !== "true") return null; // ไม่ใช่ TTF (เช่น woff2)
    const numTables = dv.getUint16(4);
    const tables: Record<string, { off: number; len: number }> = {};
    for (let i = 0; i < numTables; i++) {
      const rec = 12 + i * 16;
      tables[readTag(dv, rec)] = { off: dv.getUint32(rec + 8), len: dv.getUint32(rec + 12) };
    }
    if (!tables.cmap || !tables.post) return null;
    const cmap = parseCmap(dv, tables.cmap.off);
    const names = parsePostNames(dv, tables.post.off, tables.post.len);
    if (!names) return null;
    const map = new Map<string, string>();
    for (const [cp, gid] of cmap) {
      const m = /^uni([0-9A-F]{4})$/i.exec(names[gid] ?? "");
      if (!m) continue;
      const thai = parseInt(m[1], 16);
      if (thai < THAI_FIRST || thai > THAI_LAST || thai === cp) continue;
      map.set(String.fromCharCode(cp), String.fromCharCode(thai));
    }
    return map.size > 0 ? map : null;
  } catch (e) {
    log.warn("[mostreader] อ่านตารางฟอนต์ไม่สำเร็จ", e);
    return null;
  }
}

/** หา @font-face ของ MReaderFont ใน <style> ของหน้า แล้วคืนไบต์ของไฟล์ฟอนต์ */
async function loadFontBuffer(doc: Document): Promise<ArrayBuffer | null> {
  for (const st of Array.from(doc.querySelectorAll("style"))) {
    const css = st.textContent ?? "";
    if (!css.includes("MReaderFont")) continue;
    let from = 0;
    for (;;) {
      const i = css.indexOf("@font-face", from);
      if (i < 0) break;
      const j = css.indexOf("}", i);
      const block = css.slice(i, j < 0 ? css.length : j);
      from = i + 10;
      if (!FONT_FAMILY_RE.test(block)) continue;
      const d = block.indexOf("base64,");
      if (d >= 0) {
        const rest = block.slice(d + 7);
        const e = rest.search(/[)"'\s]/);
        const bin = atob(e < 0 ? rest : rest.slice(0, e));
        const bytes = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
        return bytes.buffer;
      }
      const url = /url\(\s*["']?([^"')]+)["']?\s*\)/i.exec(block)?.[1];
      if (url) {
        const res = await gfetch(new URL(url, doc.baseURI).href, { responseType: "arraybuffer" });
        if (res.response instanceof ArrayBuffer) return res.response;
      }
    }
  }
  return null;
}

/**
 * ถอดรหัสข้อความใน root (ที่มาจาก doc) ให้เป็นอักษรไทย และลบ U+200B ทิ้ง
 * แก้ไข root โดยตรง
 */
export async function decodeMostReader(
  root: HTMLElement,
  doc: Document
): Promise<MostReaderDecodeResult> {
  let map: Map<string, string> | null = null;
  let source: "font" | "static" = "font";
  try {
    const buf = await loadFontBuffer(doc);
    if (buf) map = parseFontMap(buf);
  } catch (e) {
    log.warn("[mostreader] โหลดฟอนต์ MReaderFont ไม่สำเร็จ", e);
  }
  if (!map) {
    source = "static";
    map = buildStaticMap();
    log.warn("[mostreader] อ่านตารางสลับจากฟอนต์ไม่ได้ ใช้ตารางสำรองแบบคงที่แทน");
  }

  let replaced = 0;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const value = node.nodeValue ?? "";
    let out = "";
    let changed = false;
    for (const ch of value) {
      if (ch === "\u200b") {
        changed = true;
        continue;
      }
      const thai = map.get(ch);
      if (thai !== undefined) {
        out += thai;
        replaced++;
        changed = true;
      } else {
        out += ch;
      }
    }
    if (changed) node.nodeValue = out;
  }
  const unknown = (root.textContent ?? "").match(LEFTOVER_RE)?.length ?? 0;
  return { source, replaced, unknown };
}
