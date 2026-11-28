import { getHtmlDOM } from "../../lib/http";
import { rm } from "../../lib/dom";
import { sleep } from "../../lib/misc";
import { mkRuleClass } from "./template";

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

const CHAPTER_A = 'li > a[href*="/novel/chapter/"]';
const GROUP_LABEL = /^\d+\s*-\s*\d+$/;

/** สารบัญของ ReadRealm แบ่งเป็นช่วง (1 - 50, 51 - 100, ...) ช่วงที่ไม่ใช่ช่วงแรกต้องกดเปิดก่อนถึงจะมีลิงก์ตอน */
async function expandAllGroups(): Promise<void> {
  const headers = Array.from(document.querySelectorAll<HTMLElement>("div.cursor-pointer")).filter(
    (el) => GROUP_LABEL.test(norm(el.querySelector("span.font-bold")?.textContent))
  );
  for (const header of headers) {
    const box = header.parentElement;
    if (!box || box.querySelector(CHAPTER_A)) continue; // เปิดอยู่แล้ว
    header.click();
    for (let i = 0; i < 50; i++) { // รอสูงสุด ~10 วินาทีต่อช่วง
      await sleep(200);
      if (box.querySelector(CHAPTER_A)) break;
    }
  }
}

async function getChapterAnchors(): Promise<HTMLAnchorElement[]> {
  await expandAllGroups();
  const seen = new Set<string>();
  const list = Array.from(document.querySelectorAll<HTMLAnchorElement>(CHAPTER_A)).filter((a) =>
    seen.has(a.href) ? false : (seen.add(a.href), true)
  );
  // ดูเฉพาะตอนที่ชื่อขึ้นต้น "บทที่ N" (ตอนพิเศษ/ภาคพิเศษไม่มีเลขลำดับที่เทียบได้)
  const nums = list
    .map((a) => Number(/^บทที่\s*(\d+)/.exec(a.querySelector("p")?.textContent?.trim() ?? "")?.[1] ?? NaN))
    .filter((n) => !Number.isNaN(n));
  if (nums.length > 1 && nums[0] > nums[nums.length - 1]) list.reverse(); // ให้เรียงตอนแรก -> ล่าสุด
  return list;
}

const CONTENT_SELECTORS = [
  "#chapter-content div.disable-text-selection > div",
  "#chapter-content div.disable-text-selection",
  "#chapter-content",
];

const pickContent = (root: ParentNode): HTMLElement | null => {
  for (const sel of CONTENT_SELECTORS) {
    const el = root.querySelector<HTMLElement>(sel);
    if (!el) continue;
    // มีย่อหน้าที่มีข้อความ (กันเอากล่องว่าง/ข้อความ "กำลังโหลด" มาแทนเนื้อหา)
    const hasText = Array.from(el.querySelectorAll("p")).some((p) => norm(p.textContent).length > 0);
    if (hasText || norm(el.textContent).length > 200) return el;
  }
  return null;
};

/** หน้าตอนของ ReadRealm โหลดเนื้อหาด้วย JavaScript ทีหลัง (fetch ตรง ๆ ได้หน้าว่าง)
 *  จึงเปิดตอนในกรอบซ่อน (same-origin) ให้เบราว์เซอร์เรนเดอร์จริง แล้วรอจนเนื้อหาขึ้นค่อยดึง */
async function getContentByIframe(chapterUrl: string, timeoutMs = 30000): Promise<HTMLElement | null> {
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;left:-9999px;top:0;width:800px;height:600px;opacity:0;pointer-events:none;border:0;";
  iframe.setAttribute("aria-hidden", "true");
  iframe.src = chapterUrl;
  document.body.appendChild(iframe);
  try {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      await sleep(400);
      let found: HTMLElement | null = null;
      try {
        const idoc = iframe.contentDocument;
        if (idoc) found = pickContent(idoc);
      } catch {
        return null; // เข้าถึงกรอบไม่ได้ (ไม่ใช่ same-origin)
      }
      if (found) {
        await sleep(600); // รอให้เนื้อหาเรนเดอร์ครบ ไม่ใช่แค่ย่อหน้าแรก
        const again = iframe.contentDocument ? pickContent(iframe.contentDocument) : found;
        return document.importNode(again ?? found, true) as HTMLElement;
      }
    }
    return null;
  } finally {
    iframe.remove();
  }
}

export const readrealm = async () => {
  const title = norm(document.querySelector("main h1")?.textContent);
  const author = norm(document.querySelector('main section a[href*="/profile/"] h2')?.textContent);
  const cover = document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content;

  return mkRuleClass({
    bookUrl: document.location.href,
    bookname: title,
    author,
    language: "th",
    introDom: document.querySelector(".content-text-story") as HTMLElement,
    introDomPatch: (dom) => dom,
    coverUrl: cover || null,
    aList: await getChapterAnchors(),
    getAName: (a) => norm(a.querySelector("p")?.textContent) || norm(a.textContent),
    // "ซื้อแล้ว" = ตอนเสียเหรียญที่บัญชีนี้ซื้อไว้แล้ว
    getIsVIP: (a) => {
      const bought = /ซื้อแล้ว/.test(a.textContent ?? "");
      return { isVIP: bought, isPaid: bought };
    },
    concurrencyLimit: 3,
    getContentFromUrl: async (chapterUrl, _chapterName, charset) => {
      try {
        const doc = await getHtmlDOM(chapterUrl, charset);
        const direct = pickContent(doc);
        if (direct) return direct;
      } catch {
        // ไปลองวิธีสำรองต่อ
      }
      return getContentByIframe(chapterUrl);
    },
    contentPatch: (content) => {
      rm("script, style, iframe, ins, input, button, svg", true, content);
      // บรรทัดว่าง (<p>&nbsp;</p>) ที่เว็บใช้เว้นย่อหน้า ให้คงไว้เพียงบรรทัดละ 1 ช่อง
      content.querySelectorAll("p").forEach((p) => {
        if (!norm(p.textContent) && p.previousElementSibling && !norm(p.previousElementSibling.textContent)) p.remove();
      });
      return content;
    },
  });
};
