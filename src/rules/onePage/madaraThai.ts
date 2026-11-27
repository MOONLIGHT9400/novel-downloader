import { getHtmlDOM } from "../../lib/http";
import { rm, rm2 } from "../../lib/dom";
import { decodeGlyphShield, GlyphShieldOptions, NOVELPDF_MAP } from "../lib/thaiGlyphShield";
import { mkRuleClass } from "./template";

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

async function getChapterAnchors(): Promise<HTMLAnchorElement[]> {
  const SEL = "li.wp-manga-chapter > a";
  let list = Array.from(document.querySelectorAll<HTMLAnchorElement>(SEL));
  if (list.length === 0) { // ถ้ารายชื่อตอนยังไม่อยู่ใน DOM ให้ขอผ่าน AJAX ของ Madara
    const base = location.origin + location.pathname.replace(/\/?$/, "/");
    const id = document.querySelector<HTMLElement>("#manga-chapters-holder")?.dataset.id ?? "";
    const attempts: Array<() => Promise<Response>> = [
      () => fetch(base + "ajax/chapters/", {
        method: "POST", credentials: "include",
        headers: { "X-Requested-With": "XMLHttpRequest" },
      }),
      () => fetch(location.origin + "/wp-admin/admin-ajax.php", {
        method: "POST", credentials: "include",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: `action=manga_get_chapters&manga=${id}`,
      }),
    ];
    for (const go of attempts) {
      try {
        const r = await go();
        if (!r.ok) continue;
        const d = new DOMParser().parseFromString(await r.text(), "text/html");
        list = Array.from(d.querySelectorAll<HTMLAnchorElement>(SEL));
        if (list.length) break;
      } catch { /* ลองวิธีถัดไป */ }
    }
  }
  const seen = new Set<string>();
  list = list.filter((a) => (seen.has(a.href) ? false : (seen.add(a.href), true)));
  const num = (a: HTMLAnchorElement) => Number(/(\d+)/.exec(a.textContent ?? "")?.[1] ?? NaN);
  const first = num(list[0]);
  const last = num(list[list.length - 1]);
  if (Number.isNaN(first) || Number.isNaN(last) || first > last) list.reverse(); // ให้เรียงตอนแรก -> ล่าสุด
  return list;
}

function dropDuplicatedHeading(content: HTMLElement, chapterName: string | null) {
  const ps = Array.from(content.querySelectorAll<HTMLElement>(":scope > p"));
  const head = norm(ps[0]?.textContent);
  if (!head || head.length > 120 || !/^(บทที่|ตอนที่|ตอน|บท|chapter)/i.test(head)) return;
  for (const p of ps.slice(1, 3)) {
    const t = norm(p.textContent);
    if (t && head.includes(t)) p.remove();
  }
  if (head === norm(chapterName)) ps[0].remove();
}

interface MadaraThaiOptions { glyph: GlyphShieldOptions; junk: RegExp[]; }

async function mkMadaraThai({ glyph, junk }: MadaraThaiOptions) {
  const titleEl = document.querySelector(".post-title h1")!.cloneNode(true) as HTMLElement;
  titleEl.querySelectorAll("span").forEach((e) => e.remove());
  const og = document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content;
  const imgSrc = document.querySelector<HTMLImageElement>(".summary_image img")?.getAttribute("data-src");
  return mkRuleClass({
    bookUrl: document.location.href,
    bookname: norm(titleEl.textContent),
    author: "", // เว็บเหล่านี้ไม่แสดงชื่อผู้แต่งในหน้าสารบัญ
    language: "th",
    introDom: document.querySelector(".description-summary .summary__content") as HTMLElement,
    introDomPatch: (dom) => {
      dom.innerHTML = dom.innerHTML.replace(/\*\*/g, "");
      return dom;
    },
    coverUrl: og || imgSrc || null,
    aList: await getChapterAnchors(),
    getAName: (a) => norm(a.textContent),
    getContentFromUrl: async (chapterUrl, chapterName, charset) => {
      const doc = await getHtmlDOM(chapterUrl, charset);
      const content =
        doc.querySelector<HTMLElement>(".reading-content .text-left") ??
        doc.querySelector<HTMLElement>(".reading-content");
      if (!content) return null;
      const bad = await decodeGlyphShield(content, doc, glyph);
      if (bad > 0) console.warn(`[novel-downloader] ถอดรหัสตัวอักษรไม่ได้ ${bad} ตัว: ${chapterUrl}`);
      dropDuplicatedHeading(content, chapterName);
      return content;
    },
    contentPatch: (content) => {
      rm("script, style, iframe, ins, input, .c-ads, .ad, .adsbygoogle, #text-chapter-toolbar", true, content);
      rm2(junk, content);
      return content;
    },
  });
}

export const aileenNovel = () =>
  mkMadaraThai({ glyph: { familyRe: /^MadaraGlyphShield/i }, junk: [/aileen-?novel\.online/i] });

export const novelpdf = () =>
  mkMadaraThai({
    glyph: { familyRe: /^K2D-Regulan$/i, staticMap: NOVELPDF_MAP },
    junk: [/novelpdf\.xyz/i],
  });

// browniee.online ใช้ฟอนต์สลับตัวอักษรตระกูลเดียวกับ aileen-novel (MadaraGlyphShield-NNN โดย NNN เปลี่ยนตามตอน)
export const browniee = () =>
  mkMadaraThai({ glyph: { familyRe: /^MadaraGlyphShield/i }, junk: [/browniee\.online/i] });
