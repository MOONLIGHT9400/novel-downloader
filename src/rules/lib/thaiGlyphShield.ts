import { gfetch } from "../../lib/http";

const PUA_RE = /[\uE000-\uF8FF]/g;
const HAS_PUA = /[\uE000-\uF8FF]/;

/** ตารางคงที่ของ novelpdf.xyz (ฟอนต์ K2D-Regulan) */
export const NOVELPDF_MAP: Record<string, string> = {
  "\uE100": "ง", "\uE101": "จ", "\uE102": "ช", "\uE103": "ซ",
  "\uE104": "ญ", "\uE105": "ด", "\uE106": "ต", "\uE107": "ถ",
  "\uE108": "บ", "\uE109": "ป", "\uE10A": "ผ", "\uE10B": "พ",
  "\uE10C": "ม", "\uE10D": "ย", "\uE10E": "ล", "\uE10F": "ว",
  "\uE110": "ห", "\uE111": "อ",
};

export interface GlyphShieldOptions {
  familyRe: RegExp; // ชื่อ font-family ของฟอนต์สลับตัวอักษร
  staticMap?: Record<string, string>;
}

const SIZE = 64;
const W = SIZE * 2;
const H = SIZE * 2;
let seq = 0;
let refCache: Map<string, Float32Array> | null = null;

function thaiCandidates(): string[] {
  const out: string[] = [];
  for (let c = 0x0e01; c <= 0x0e3a; c++) out.push(String.fromCharCode(c));
  for (let c = 0x0e40; c <= 0x0e4e; c++) out.push(String.fromCharCode(c));
  return out;
}

/** หา src ของ @font-face ที่ font-family ตรงเงื่อนไข (และผ่าน accept ถ้ามี) */
function findFontSrc(
  doc: Document,
  familyRe: RegExp,
  accept?: (block: string) => boolean
): string | null {
  for (const st of Array.from(doc.querySelectorAll("style"))) {
    const css = st.textContent ?? "";
    let from = 0;
    for (;;) {
      const i = css.indexOf("@font-face", from);
      if (i < 0) break;
      const j = css.indexOf("}", i);
      const block = css.slice(i, j < 0 ? css.length : j);
      from = i + 10;
      const fam = /font-family\s*:\s*["']?([^"';]+)/i.exec(block)?.[1];
      if (!fam || !familyRe.test(fam.trim())) continue;
      if (accept && !accept(block)) continue;
      const src = /url\(\s*["']?([^"')]+)["']?\s*\)/i.exec(block)?.[1];
      if (src) return src.startsWith("data:") ? src : new URL(src, doc.baseURI).href;
    }
  }
  return null;
}

async function loadFace(
  src: string | ArrayBuffer
): Promise<{ family: string; face: FontFace }> {
  const family = `nd-glyph-${Date.now().toString(36)}-${seq++}`;
  const face = new FontFace(
    family,
    typeof src === "string" ? `url("${src}")` : src
  );
  await face.load();
  document.fonts.add(face);
  return { family, face };
}

function renderAlpha(ctx: CanvasRenderingContext2D, font: string, ch: string): Float32Array {
  ctx.clearRect(0, 0, W, H);
  ctx.font = font;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000";
  ctx.fillText(ch, SIZE / 2, SIZE * 1.2);
  const px = ctx.getImageData(0, 0, W, H).data;
  const a = new Float32Array(W * H);
  for (let i = 0; i < a.length; i++) a[i] = px[i * 4 + 3] / 255;
  return a;
}

/**
 * หน้าเว็บจริงของ aileen-novel ไม่ได้ฝัง K2D ไว้ แค่ลิงก์ Google Fonts
 * จึงขอฟอนต์ K2D (น้ำหนัก 400) เฉพาะอักษรไทยที่ใช้เทียบรูปทรงโดยตรง
 */
async function fetchK2dFromGoogle(): Promise<ArrayBuffer> {
  const text = encodeURIComponent(thaiCandidates().join(""));
  const cssRes = await gfetch(
    `https://fonts.googleapis.com/css2?family=K2D:wght@400&text=${text}`,
    { headers: { Accept: "text/css,*/*;q=0.1" } }
  );
  const css = String(cssRes.responseText ?? "");
  const url = /url\(\s*["']?(https:\/\/[^"')\s]+)["']?\s*\)/i.exec(css)?.[1];
  if (!url) throw new Error("K2D font url not found in Google Fonts css");
  const fontRes = await gfetch(url, { responseType: "arraybuffer" });
  if (!(fontRes.response instanceof ArrayBuffer)) {
    throw new Error("K2D font download failed");
  }
  return fontRes.response;
}

/**
 * ภาพอ้างอิงของอักษรไทยจากฟอนต์ K2D ที่หน้าอ่านตอนฝังมาให้เอง
 * (@font-face ที่ครอบคลุมช่วง U+0E01) จึงไม่ต้องฝังฟอนต์ไว้ในสคริปต์
 */
async function getReferences(
  ctx: CanvasRenderingContext2D,
  doc: Document
): Promise<Map<string, Float32Array>> {
  if (refCache) return refCache;
  // 1) หน้าที่บันทึกไว้ (ฝัง K2D ช่วงอักษรไทยมาในตัว) 2) หน้าเว็บจริง: โหลดจาก Google Fonts
  const src =
    findFontSrc(doc, /^K2D$/i, (b) => /U\+0E01/i.test(b)) ??
    (await fetchK2dFromGoogle());
  const { family } = await loadFace(src);
  const font = `${SIZE}px "${family}"`;
  const m = new Map<string, Float32Array>();
  for (const ch of thaiCandidates()) m.set(ch, renderAlpha(ctx, font, ch));
  refCache = m;
  return m;
}

async function matchByShape(
  used: string[], doc: Document, familyRe: RegExp
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const src = findFontSrc(doc, familyRe);
  if (!src) return result;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const refs = await getReferences(ctx, doc);
  const { family, face } = await loadFace(src);
  try {
    for (const p of used) {
      const img = renderAlpha(ctx, `${SIZE}px "${family}"`, p);
      let best = "";
      let bestScore = Infinity;
      for (const [ch, ref] of refs) {
        let s = 0;
        for (let i = 0; i < img.length; i++) {
          const d = img[i] - ref[i];
          s += d * d;
        }
        if (s < bestScore) { bestScore = s; best = ch; }
      }
      if (best) result[p] = best;
    }
  } finally {
    document.fonts.delete(face);
  }
  return result;
}

/** แทนที่อักขระ PUA ใน root โดยตรง คืนจำนวนตัวที่ถอดไม่ได้ */
export async function decodeGlyphShield(
  root: HTMLElement, doc: Document, { familyRe, staticMap = {} }: GlyphShieldOptions
): Promise<number> {
  const used = Array.from(new Set(root.textContent?.match(PUA_RE) ?? []));
  if (used.length === 0) return 0;
  const map: Record<string, string> = {};
  const unknown: string[] = [];
  for (const p of used) {
    if (staticMap[p]) map[p] = staticMap[p];
    else unknown.push(p);
  }
  if (unknown.length > 0) {
    try {
      Object.assign(map, await matchByShape(unknown, doc, familyRe));
    } catch (e) {
      console.warn("[glyph-shield] decode by shape failed", e);
    }
  }
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const t = node.nodeValue ?? "";
    if (HAS_PUA.test(t)) node.nodeValue = t.replace(PUA_RE, (c) => map[c] ?? c);
  }
  return used.filter((p) => !map[p]).length;
}
