import { getHtmlDOM } from "../../lib/http";
import { rm } from "../../lib/dom";
import { sleep } from "../../lib/misc";
import { log } from "../../log";
import { ChapterAbortError } from "../../main/Chapter";
import { mostreaderPaywallLimit } from "../../setting";
import { decodeMostReader } from "../lib/mostreaderFont";
import { mkRuleClass } from "./template";

/**
 * MostReader (https://mostreader.co) — เว็บนิยายภาษาไทย
 *
 * โครงสร้างที่ตรวจสอบจากหน้าจริงที่บันทึกไว้ (SingleFile) ของ /info/368 และ /novel/<id>:
 *  - หน้าเรื่อง  : https://mostreader.co/info/<titleId>
 *      ชื่อเรื่อง   main h1
 *      ปก          meta[property="og:image"]  (https://mostreader.co/thumb/<titleId>)
 *      เรื่องย่อ     div[x-data="{ expanded: false }"] > div (class line-clamp-4)
 *      ผู้แต่ง      หน้าเว็บไม่แสดงชื่อผู้แต่ง -> เว้นว่าง
 *      สารบัญ      แบ่งเป็นช่วงละ ~50 ตอน ปุ่ม button.ep-group-btn มี @click ที่ fetch
 *                  /api/episodes?title=<titleId>&group=<n> ได้ HTML ชิ้นส่วนเป็น a.ep-row
 *                  (ตอนที่หน้าเปิดมาใหม่ยังไม่มี a.ep-row ในหน้า จึงต้องเรียก API ทุกช่วง)
 *      ป้ายราคา     span.ep-badge.ep-free / span.ep-badge.ep-paid (ตัวอย่าง: "1.5 เหรียญ")
 *  - หน้าอ่านตอน : https://mostreader.co/novel/<chapterId>
 *      เนื้อหา      #novel-content > p  (อักษรถูกสลับด้วยฟอนต์ MReaderFont ดู ../lib/mostreaderFont.ts)
 *      ตอนที่ล็อก    ไม่มี #novel-content แต่มี [x-data="paywallHandler()"] และข้อความ "ตอนนี้ต้องปลดล็อค"
 *
 * ข้อควรทราบ:
 *  - ตอนที่ติด paywall จะถูกข้าม (ChapterAbortError) ไม่ถือเป็นข้อผิดพลาด และไม่ถูกนับในแถบความคืบหน้า
 *  - ยังไม่ทราบหน้าตาป้ายของตอนที่ผู้ใช้ซื้อ/ปลดล็อคแล้วเมื่อล็อกอิน จึงไม่ตัดตอนราคาเหรียญออกล่วงหน้า
 *    แต่ให้ตัดสินจากเนื้อหาที่ได้จริงของแต่ละตอนแทน
 *  - ตัวช่วยหยุดเร็ว (paywall ติดกันครบจำนวนที่ตั้งไว้) ใช้กับทุกตอนที่ "ไม่มีป้ายฟรี" ไม่ได้ผูกกับป้ายเสียเหรียญอย่างเดียว
 *    เพราะป้ายของตอนหลังๆ อาจต่างจาก .ep-paid ที่เคยตรวจสอบไว้
 */

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

const GROUP_API = /\/api\/episodes\?title=(\d+)&(?:amp;)?group=(\d+)/;
const EP_SELECTOR = "a.ep-row";
/**
 * ถ้าตอนที่ไม่มีป้ายฟรีติด paywall ต่อเนื่องครบจำนวนนี้ ตอนที่เหลือที่ไม่มีป้ายฟรีจะไม่ถูกลองดึง (ประหยัดเวลาและข้อมูล)
 * ตั้งได้ในหน้าตั้งค่า (หัวข้อ MostReader) ค่าเริ่มต้น 10; 0 = ปิดฟีเจอร์ (ลองดึงทุกตอน)
 * ค่าที่ไม่ใช่ตัวเลขหรือติดลบ จะถือว่าไม่ถูกต้องและกลับไปใช้ค่าเริ่มต้น 10
 */
const DEFAULT_PAYWALL_STREAK_LIMIT = 10;
function paywallStreakLimit(): number {
  const v = Number(mostreaderPaywallLimit.value);
  return Number.isFinite(v) && v >= 0 ? Math.floor(v) : DEFAULT_PAYWALL_STREAK_LIMIT;
}

interface EpisodeGroup {
  url: string;
  box: Element | null;
}

function collectGroups(): EpisodeGroup[] {
  const groups: EpisodeGroup[] = [];
  const seen = new Set<string>();
  for (const btn of Array.from(document.querySelectorAll<HTMLElement>("button.ep-group-btn"))) {
    const m = GROUP_API.exec(btn.getAttribute("@click") ?? "");
    if (!m) continue;
    const url = `${location.origin}/api/episodes?title=${m[1]}&group=${m[2]}`;
    if (seen.has(url)) continue;
    seen.add(url);
    groups.push({ url, box: btn.closest("[x-data]") });
  }
  return groups;
}

async function fetchGroupRows(url: string, attempts: number): Promise<HTMLAnchorElement[]> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const doc = await getHtmlDOM(url);
      return Array.from(doc.querySelectorAll<HTMLAnchorElement>(EP_SELECTOR));
    } catch (e) {
      lastError = e;
      if (i < attempts - 1) await sleep(500 * (i + 1));
    }
  }
  throw lastError;
}

/** จำนวนตอนทั้งหมดที่เว็บแจ้งไว้ (JSON-LD BookSeries.numberOfPages) ใช้ตรวจว่าโหลดสารบัญครบหรือไม่ */
function expectedChapterCount(): number | null {
  for (const s of Array.from(document.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      const data = JSON.parse(s.textContent ?? "");
      const n = Number(data?.numberOfPages);
      if (data?.["@type"] === "BookSeries" && Number.isFinite(n) && n > 0) return n;
    } catch {
      // ข้ามบล็อกที่ไม่ใช่ JSON ที่อ่านได้
    }
  }
  return null;
}

async function getChapterAnchors(): Promise<HTMLAnchorElement[]> {
  const all: HTMLAnchorElement[] = [];
  const groups = collectGroups();

  if (groups.length > 0) {
    for (const g of groups) {
      try {
        all.push(...(await fetchGroupRows(g.url, 3)));
      } catch (e) {
        // ถ้าผู้ใช้เปิดช่วงนี้ค้างไว้ในหน้าอยู่แล้ว ใช้ตอนที่มีในหน้าแทน
        const inDom = g.box ? Array.from(g.box.querySelectorAll<HTMLAnchorElement>(EP_SELECTOR)) : [];
        log.warn(`[mostreader] โหลดช่วงตอนไม่สำเร็จ: ${g.url} (ใช้ตอนที่มีในหน้า ${inDom.length} ตอนแทน)`, e);
        all.push(...inDom);
      }
      await sleep(150);
    }
  } else {
    // ไม่พบปุ่มช่วงตอน: เรียก API ไล่ group = 0,1,2,... จนกว่าจะว่าง
    const titleId = /^\/info\/(\d+)/.exec(location.pathname)?.[1];
    if (titleId) {
      for (let n = 0; n < 400; n++) {
        let rows: HTMLAnchorElement[];
        try {
          rows = await fetchGroupRows(`${location.origin}/api/episodes?title=${titleId}&group=${n}`, 1);
        } catch {
          break;
        }
        if (rows.length === 0) break;
        all.push(...rows);
        await sleep(150);
      }
    }
    if (all.length === 0) {
      all.push(...Array.from(document.querySelectorAll<HTMLAnchorElement>(EP_SELECTOR)));
    }
  }

  const seen = new Set<string>();
  const list = all.filter((a) => (seen.has(a.href) ? false : (seen.add(a.href), true)));
  if (list.length === 0) {
    log.error("[mostreader] ไม่พบรายชื่อตอนของเรื่องนี้ โครงสร้างหน้าเว็บหรือ API อาจเปลี่ยน");
    throw new Error("ไม่พบรายชื่อตอนของเรื่องนี้");
  }
  const expected = expectedChapterCount();
  if (expected !== null && expected !== list.length) {
    log.warn(`[mostreader] เว็บแจ้งว่ามี ${expected} ตอน แต่ดึงสารบัญได้ ${list.length} ตอน`);
  }
  return list;
}

/**
 * ในเนื้อหาตอน ย่อหน้าแรกคือชื่อตอนซ้ำ (เช่น "ตอนที่ 1 ...")
 * บางตอนชื่อตอนติดกับประโยคแรกในย่อหน้าเดียวกัน จึงตัดเฉพาะส่วนชื่อตอนออก
 */
function dropDuplicatedHeading(content: HTMLElement, chapterName: string | null) {
  const name = norm(chapterName);
  const first = content.querySelector("p");
  if (!name || !first || first.children.length > 0) return;
  const raw = (first.textContent ?? "").trim();
  if (norm(raw) === name) {
    first.remove();
  } else if (raw.startsWith(name)) {
    first.textContent = raw.slice(name.length).trimStart();
  }
}

/** หน้าตอนนี้เป็นหน้า paywall (ตอนที่ล็อก) หรือไม่ ตรวจทั้งตัวจัดการ paywall, ข้อความใน article และข้อความทั้งหน้า */
function isPaywallPage(doc: Document): boolean {
  if (doc.querySelector('[x-data^="paywallHandler"]')) return true;
  if (/ปลดล็อค/.test(doc.querySelector("article")?.textContent ?? "")) return true;
  return /ตอนนี้ต้องปลดล็อค/.test(doc.body?.textContent ?? "");
}

/** สรุปท้ายการดาวน์โหลด: ตอนที่ถูกข้ามเพราะติด paywall (สคริปต์ไม่กดปลดล็อคให้ เพราะจะใช้เหรียญ/โควตาของบัญชี) */
function logLockedSummary(lockedNames: string[], skippedUntried: number, limit: number) {
  const total = lockedNames.length + skippedUntried;
  if (total === 0) return;
  const sample = lockedNames.slice(0, 3).join(", ");
  let msg = `[mostreader] ข้าม ${total} ตอนเพราะต้องปลดล็อค`;
  if (sample) msg += ` (เช่น ${sample}${lockedNames.length > 3 ? " ..." : ""})`;
  if (skippedUntried > 0) {
    msg += ` โดย ${skippedUntried} ตอนไม่ได้ลองดึง เพราะ ${limit} ตอนที่ไม่ฟรีก่อนหน้าติด paywall ต่อเนื่อง`;
  }
  msg += " สคริปต์ไม่กดปลดล็อคให้ หากต้องการตอนเหล่านี้ ให้ปลดล็อคในเว็บก่อน แล้วดาวน์โหลดใหม่ " +
    "(ถ้าปลดล็อคไว้เฉพาะบางตอนที่อยู่ท้ายสุด ให้เลือกช่วงตอนนั้นดาวน์โหลดแยก)";
  log.warn(msg);
}

export const mostreader = async () => {
  const lockedNames: string[] = []; // ตอนที่ถูกข้ามเพราะติด paywall ในการดาวน์โหลดรอบนี้
  let skippedUntried = 0; // ตอนที่ไม่ได้ลองดึง เพราะติด paywall ต่อเนื่องแล้ว
  let paywallStreak = 0; // จำนวนตอนที่ไม่ฟรีซึ่งติด paywall ติดกันล่าสุด (รีเซ็ตเมื่อดึงตอนใดสำเร็จ)
  const title = norm(document.querySelector("main h1")?.textContent);
  if (!title) {
    log.error("[mostreader] ไม่พบชื่อเรื่อง (main h1) โครงสร้างหน้าเว็บอาจเปลี่ยน");
    throw new Error("ไม่พบชื่อเรื่อง");
  }
  const cover = document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content;
  const introDom =
    document.querySelector<HTMLElement>('div[x-data*="expanded"] > div') ??
    document.querySelector<HTMLElement>("main section div.line-clamp-4");

  const aList = await getChapterAnchors();
  // ตอนที่ "ไม่มีป้ายฟรี" ถือว่าอาจติด paywall (เดิมนับเฉพาะตอนที่มี .ep-paid ทำให้ตัวช่วยหยุดเร็วไม่ทำงาน
  // ถ้าป้ายของตอนหลังๆ ต่างจากที่เคยตรวจสอบไว้) ตอนที่มีป้ายฟรีจะถูกดึงเสมอ
  const maybeLockedUrls = new Set(
    aList.filter((a) => !a.querySelector(".ep-badge.ep-free")).map((a) => a.href)
  );

  return mkRuleClass({
    bookUrl: document.location.href,
    bookname: title,
    author: "", // หน้าเว็บไม่แสดงชื่อผู้แต่ง
    language: "th",
    introDom: introDom as HTMLElement,
    introDomPatch: (dom) => dom,
    coverUrl: cover || null,
    aList,
    getAName: (a) =>
      a.getAttribute("title")?.trim() || norm(a.querySelector("span.truncate")?.textContent) || norm(a.textContent),
    concurrencyLimit: 3,
    sleepTime: 300,
    maxSleepTime: 800,
    overrideConstructor: (classThis) => {
      // postHook ถูกเรียกครั้งเดียวเมื่อการดาวน์โหลดจบ (ทั้งกรณีสำเร็จและเกิดข้อผิดพลาด)
      const rule = classThis as unknown as { postHook: () => void };
      const original = rule.postHook.bind(rule);
      rule.postHook = () => {
        logLockedSummary(lockedNames, skippedUntried, paywallStreakLimit());
        lockedNames.length = 0;
        skippedUntried = 0;
        paywallStreak = 0;
        original();
      };
    },
    getContentFromUrl: async (chapterUrl, chapterName, charset) => {
      const limit = paywallStreakLimit();
      if (limit > 0 && paywallStreak >= limit && maybeLockedUrls.has(chapterUrl)) {
        skippedUntried++;
        throw new ChapterAbortError(
          `ข้ามโดยไม่ดึง: ตอนที่ไม่ฟรี ${limit} ตอนก่อนหน้าติด paywall ต่อเนื่อง`
        );
      }
      const doc = await getHtmlDOM(chapterUrl, charset);
      const content = doc.querySelector<HTMLElement>("#novel-content");
      if (!content) {
        if (isPaywallPage(doc)) {
          lockedNames.push(chapterName ?? chapterUrl);
          if (maybeLockedUrls.has(chapterUrl)) paywallStreak++;
          throw new ChapterAbortError("ตอนนี้ต้องปลดล็อค (ใช้เหรียญหรือเข้าสู่ระบบ) ข้ามตอนนี้");
        }
        throw new Error("ไม่พบเนื้อหาตอน (#novel-content) โครงสร้างหน้าเว็บอาจเปลี่ยน");
      }
      if (norm(content.textContent).length === 0) {
        throw new Error("เนื้อหาตอนว่างเปล่า (#novel-content ไม่มีข้อความ)");
      }
      paywallStreak = 0; // ได้เนื้อหาจริง แสดงว่าตอนที่ไม่ฟรีไม่ได้ติดล็อกทั้งหมด
      const { source, unknown } = await decodeMostReader(content, doc);
      if (unknown > 0) {
        log.warn(
          `[mostreader] ถอดรหัสตัวอักษรไม่ได้ ${unknown} ตัว (วิธี: ${source}) ตอน: ${chapterName ?? chapterUrl} ` +
            "ตารางฟอนต์ของเว็บอาจเปลี่ยน"
        );
      }
      dropDuplicatedHeading(content, chapterName);
      return content;
    },
    contentPatch: (content) => {
      rm("script, style, iframe, ins, button, svg", true, content);
      return content;
    },
  });
};
