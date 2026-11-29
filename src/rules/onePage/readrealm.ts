import { getHtmlDOM } from "../../lib/http";
import { rm } from "../../lib/dom";
import { sleep } from "../../lib/misc";
import { log } from "../../log";
import { ChapterAbortError } from "../../main/Chapter";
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

/**
 * เนื้อหาจริงของตอน อยู่ใน div.disable-text-selection ภายใน #chapter-content
 * (ตรวจจากไฟล์ EPUB ที่ดาวน์โหลดมาแล้ว: ตอนที่อ่านได้จะได้ข้อความเนื้อเรื่อง ส่วนตอนที่ล็อกจะได้แค่เปลือกหน้าเว็บ
 *  คือเมนูนำทาง ชื่อตอน ชื่อผู้แต่ง "ยอดเหรียญของคุณ ..." และ "อ่านตอนนี้แล้วถูกใจหรือเปล่า?" ไม่มีเนื้อเรื่อง)
 */
const CONTENT_SELECTORS = [
  "#chapter-content div.disable-text-selection > div",
  "#chapter-content div.disable-text-selection",
];

/** ข้อความที่พบในเปลือกหน้าเว็บ (ไม่ใช่เนื้อเรื่อง) ใช้บอกว่าหน้าเรนเดอร์เสร็จแล้ว และใช้กันไม่ให้เอาเปลือกหน้าไปเป็นเนื้อหา */
const SHELL_MARKER = /ยอดเหรียญของคุณ|อ่านตอนนี้แล้วถูกใจหรือเปล่า/;

/** หน้าเรนเดอร์เสร็จแล้ว (เห็นเปลือกหน้า) แต่ยังไม่มีเนื้อหานานเท่านี้ ถือว่าตอนนี้ล็อกอยู่ (มิลลิวินาที) */
const LOCK_GRACE_MS = 5000;

const hasBodyText = (el: HTMLElement): boolean =>
  Array.from(el.querySelectorAll("p")).some((p) => norm(p.textContent).length > 0) ||
  norm(el.textContent).length > 200;

const pickContent = (root: ParentNode): HTMLElement | null => {
  for (const sel of CONTENT_SELECTORS) {
    const el = root.querySelector<HTMLElement>(sel);
    if (!el) continue;
    // มีย่อหน้าที่มีข้อความ (กันเอากล่องว่าง/ข้อความ "กำลังโหลด" มาแทนเนื้อหา)
    if (hasBodyText(el)) return el;
  }
  // วิธีสำรอง: ใช้ #chapter-content ทั้งก้อน แต่ต้องไม่ใช่เปลือกหน้าของตอนที่ล็อก
  const wrap = root.querySelector<HTMLElement>("#chapter-content");
  if (wrap && !SHELL_MARKER.test(wrap.textContent ?? "") && hasBodyText(wrap)) return wrap;
  return null;
};

/** หน้าเรนเดอร์ส่วนเปลือกเสร็จแล้วหรือยัง (เห็นข้อความเปลือกหน้า หรือ #chapter-content มีข้อความพอสมควร) */
function isShellRendered(idoc: Document): boolean {
  const wrap = idoc.querySelector("#chapter-content");
  const text = norm((wrap ?? idoc.body)?.textContent);
  if (SHELL_MARKER.test(text)) return true;
  return !!wrap && text.length >= 100;
}

type IframeResult =
  | { kind: "content"; el: HTMLElement }
  | { kind: "locked" }
  | { kind: "blocked" }
  | { kind: "timeout" };

/** หน้าตอนของ ReadRealm โหลดเนื้อหาด้วย JavaScript ทีหลัง (fetch ตรง ๆ ได้หน้าว่าง)
 *  จึงเปิดตอนในกรอบซ่อน (same-origin) ให้เบราว์เซอร์เรนเดอร์จริง แล้วรอจนเนื้อหาขึ้นค่อยดึง
 *  ถ้าหน้าเรนเดอร์เปลือกเสร็จแล้วแต่ไม่มีเนื้อหาเลยเกิน LOCK_GRACE_MS ถือว่าตอนนี้ล็อก */
async function getContentByIframe(chapterUrl: string, timeoutMs = 30000): Promise<IframeResult> {
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;left:-9999px;top:0;width:800px;height:600px;opacity:0;pointer-events:none;border:0;";
  iframe.setAttribute("aria-hidden", "true");
  iframe.src = chapterUrl;
  document.body.appendChild(iframe);
  try {
    const start = Date.now();
    let renderedSince = 0;
    while (Date.now() - start < timeoutMs) {
      await sleep(400);
      let idoc: Document | null = null;
      try {
        idoc = iframe.contentDocument;
      } catch {
        return { kind: "blocked" }; // เข้าถึงกรอบไม่ได้ (ไม่ใช่ same-origin)
      }
      if (!idoc) continue;
      const found = pickContent(idoc);
      if (found) {
        await sleep(600); // รอให้เนื้อหาเรนเดอร์ครบ ไม่ใช่แค่ย่อหน้าแรก
        const again = pickContent(idoc);
        return { kind: "content", el: document.importNode(again ?? found, true) as HTMLElement };
      }
      if (isShellRendered(idoc)) {
        if (renderedSince === 0) {
          renderedSince = Date.now();
        } else if (Date.now() - renderedSince >= LOCK_GRACE_MS) {
          return { kind: "locked" };
        }
      } else {
        renderedSince = 0;
      }
    }
    return { kind: "timeout" };
  } finally {
    iframe.remove();
  }
}

/** สรุปท้ายการดาวน์โหลด: ตอนที่ถูกข้ามเพราะล็อกอยู่ (สคริปต์ไม่กดซื้อ/ปลดล็อคให้ เพราะจะใช้เหรียญของบัญชี) */
function logLockedSummary(lockedNames: string[]) {
  if (lockedNames.length === 0) return;
  const sample = lockedNames.slice(0, 3).join(", ");
  log.warn(
    `[readrealm] ข้าม ${lockedNames.length} ตอนเพราะยังล็อกอยู่ (เช่น ${sample}${lockedNames.length > 3 ? " ..." : ""}) ` +
      "สคริปต์ไม่กดปลดล็อคให้ หากต้องการตอนเหล่านี้ ให้ปลดล็อคในเว็บก่อน แล้วดาวน์โหลดใหม่"
  );
}

export const readrealm = async () => {
  const lockedNames: string[] = []; // ตอนที่ถูกข้ามเพราะล็อกในการดาวน์โหลดรอบนี้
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
    overrideConstructor: (classThis) => {
      // postHook ถูกเรียกครั้งเดียวเมื่อการดาวน์โหลดจบ (ทั้งกรณีสำเร็จและเกิดข้อผิดพลาด)
      const rule = classThis as unknown as { postHook: () => void };
      const original = rule.postHook.bind(rule);
      rule.postHook = () => {
        logLockedSummary(lockedNames);
        lockedNames.length = 0;
        original();
      };
    },
    getContentFromUrl: async (chapterUrl, chapterName, charset) => {
      try {
        const doc = await getHtmlDOM(chapterUrl, charset);
        const direct = pickContent(doc);
        if (direct) return direct;
      } catch {
        // ไปลองวิธีสำรองต่อ
      }
      const result = await getContentByIframe(chapterUrl);
      if (result.kind === "content") return result.el;
      if (result.kind === "locked") {
        lockedNames.push(chapterName ?? chapterUrl);
        throw new ChapterAbortError("ตอนนี้ยังล็อกอยู่ (เห็นแต่เปลือกหน้าเว็บ ไม่มีเนื้อหา) ข้ามตอนนี้");
      }
      if (result.kind === "blocked") {
        throw new Error("เข้าถึงกรอบเรนเดอร์ตอนไม่ได้ (ไม่ใช่ same-origin)");
      }
      throw new Error("รอเนื้อหาตอนไม่ขึ้นภายในเวลาที่กำหนด (อาจเป็นเพราะเครือข่ายช้า)");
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
