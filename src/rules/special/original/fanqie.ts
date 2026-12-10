import { rm } from "../../../lib/dom";
import {
    getAttachment,
    getAttachmentClassCache,
    getRandomName,
    putAttachmentClassCache,
} from "../../../lib/attachments";
import { ReferrerMode, Status } from "../../../main/main";
import { BaseRuleClass } from "../../../rules";
import { Book, BookAdditionalMetadate } from "../../../main/Book";
import { getHtmlDOM, gfetch } from "../../../lib/http";
import { cleanDOM } from "../../../lib/cleanDOM";
import { Chapter } from "../../../main/Chapter";
import { introDomHandle } from "../../../lib/rule";
import { log } from "../../../log";
import { getFrameContentConditionWithWindow } from "../../../lib/http";
import { _GM_xmlhttpRequest } from "../../../lib/GM";
import { AttachmentClass } from "../../../main/Attachment";
import { sleep } from "../../../lib/misc";

export class fanqie extends BaseRuleClass {
    public constructor() {
        super();
        this.attachmentMode = "TM";
        this.concurrencyLimit = 1;
        this.maxRunLimit = 1;
        this.maxSleepTime = 10000;
        this.sleepTime = 900;
    }
    public async bookParse() {
        const bookUrl = document.location.href;
        // หน้าเว็บของ fanqie มี 2 แบบ: เดสก์ท็อป (.info-name h1, div.chapter-item)
        // และมือถือ (h1.info-name, div.chapter_item แบบแบน) ซึ่ง UA มือถือจะได้หน้าแบบหลังเสมอ
        const isMobile =
            document.querySelector(".page-directory-content .chapter_item") !== null ||
            (document.querySelector(".info-name h1") === null &&
                document.querySelector("h1.info-name") !== null);
        const additionalMetadate: BookAdditionalMetadate = {};
        const parsed = isMobile
            ? await this.parseMobilePage(bookUrl)
            : this.parseDesktopPage(bookUrl);
        if (!parsed.bookname) {
            throw new Error(
                "[fanqie] ไม่พบชื่อเรื่อง (.info-name h1 / h1.info-name) โครงสร้างหน้าเว็บอาจเปลี่ยน"
            );
        }
        additionalMetadate.tags = parsed.tags;
        const [introduction, introductionHTML] = await introDomHandle(parsed.introDom);
        const coverUrl = await waitForCoverUrl(isMobile);
        if (coverUrl) {
            getAttachment(coverUrl, this.attachmentMode, "cover-")
                .then((coverClass) => {
                    additionalMetadate.cover = coverClass;
                })
                .catch((error) => log.error(error));
        } else {
            log.warn("[fanqie] ไม่พบรูปปก ดาวน์โหลดต่อโดยไม่มีปก");
        }
        return new Book({
            bookUrl,
            bookname: parsed.bookname,
            author: parsed.author,
            introduction,
            introductionHTML,
            additionalMetadate,
            chapters: parsed.chapters,
        });
    }

    /** หน้าเดสก์ท็อป: โครงสร้างเดิม แยกเล่มเป็นกล่อง แต่ละกล่องมี div.volume และ div.chapter-item */
    private parseDesktopPage(bookUrl: string): ParsedBookPage {
        const bookname =
            (document.querySelector(".info-name h1") as HTMLElement | null)?.innerText.trim() ?? "";
        const author =
            (document.querySelector(".author-name") as HTMLElement | null)?.innerText.trim() ?? "";
        const introDom = document.querySelector(".page-abstract-content") as HTMLElement | null;
        const tags = Array.from(document.querySelectorAll("span.info-label-grey")).map(
            (a) => (a as HTMLElement).innerText
        );
        const chapters: Chapter[] = [];
        let chapterNumber = 0;
        let sectionName: string | null = null;
        let sectionNumber = 0;
        let sectionChapterNumber = 0;
        const sectionList = document.querySelector(".page-directory-content")?.childNodes ?? [];
        sectionList.forEach((sectionElem) => {
            const node = sectionElem as HTMLElement;
            if (typeof node.querySelector !== "function") return;
            sectionName = (node.querySelector("div.volume") as HTMLElement | null)?.innerText.trim() ?? null;
            sectionChapterNumber = 0;
            sectionNumber++;
            const chapterList = node.querySelectorAll("div.chapter-item");
            chapterList.forEach((chapterElem) => {
                const a = chapterElem.querySelector("a") as HTMLAnchorElement | null;
                if (!a) return;
                sectionChapterNumber++;
                chapterNumber++;
                chapters.push(
                    new Chapter({
                        bookUrl,
                        bookname,
                        chapterUrl: a.href,
                        chapterNumber,
                        chapterName: a.innerText,
                        isVIP: chapterElem.querySelector(".chapter-item-lock") ? true : false,
                        isPaid: false,
                        sectionName,
                        sectionNumber,
                        sectionChapterNumber,
                        chapterParse: this.chapterParse,
                        charset: this.charset,
                        options: {},
                    })
                );
            });
        });
        return { bookname, author, introDom, tags, chapters };
    }

    /**
     * หน้ามือถือ (fanqienovel.com/page/* เมื่อเปิดด้วย UA มือถือ):
     *  - ชื่อเรื่อง h1.info-name, ผู้แต่ง div.info-author ("ชื่อ / 著"), เรื่องย่อ .abstract-content-text
     *  - สารบัญเป็นรายการแบน: div.chapter_volume (ชื่อเล่ม) ตามด้วย div.chapter_item > a.chapter-title
     *  - ตอนแรกแสดงแค่ ~50 ตอน ต้องกด div.page-directory-more ("查看更多") ให้โหลดครบก่อน
     *  - เรียงจากตอนล่าสุดไปตอนแรก (倒序) จึงต้องกลับลำดับ
     *  - ไม่มีป้ายตอนล็อกในสารบัญมือถือ จึงตั้ง isVIP = false ทุกตอน
     */
    private async parseMobilePage(bookUrl: string): Promise<ParsedBookPage> {
        const bookname =
            (document.querySelector("h1.info-name") as HTMLElement | null)?.innerText.trim() ?? "";
        const author = (
            (document.querySelector(".info-author") as HTMLElement | null)?.innerText ?? ""
        )
            .replace(/\s*\/\s*著\s*$/, "")
            .trim();
        const introDom = document.querySelector(".abstract-content-text") as HTMLElement | null;
        const tagSet = new Set<string>();
        document
            .querySelectorAll(".info-label-grey, .category-list .category-item")
            .forEach((el) => {
                const t = (el as HTMLElement).innerText.trim();
                if (t) tagSet.add(t);
            });

        await expandMobileDirectory();

        const container = document.querySelector(".page-directory-content");
        const items: { url: string; name: string; volume: string | null }[] = [];
        let currentVolume: string | null = null;
        container?.querySelectorAll(".chapter_volume, .chapter_item").forEach((el) => {
            if (el.classList.contains("chapter_volume")) {
                currentVolume = (el as HTMLElement).innerText.trim() || null;
                return;
            }
            const a = el.querySelector("a") as HTMLAnchorElement | null;
            if (!a || !a.href) return;
            items.push({ url: a.href, name: a.innerText.trim(), volume: currentVolume });
        });
        if (items.length === 0) {
            throw new Error(
                "[fanqie] ไม่พบรายการตอนในหน้ามือถือ (.page-directory-content .chapter_item) โครงสร้างหน้าเว็บอาจเปลี่ยน"
            );
        }
        if (isDescending(items.map((i) => i.url))) items.reverse();

        const chapters: Chapter[] = [];
        let sectionName: string | null = null;
        let sectionNumber = 0;
        let sectionChapterNumber = 0;
        items.forEach((item, index) => {
            if (index === 0 || item.volume !== sectionName) {
                sectionName = item.volume;
                sectionNumber++;
                sectionChapterNumber = 0;
            }
            sectionChapterNumber++;
            chapters.push(
                new Chapter({
                    bookUrl,
                    bookname,
                    chapterUrl: item.url,
                    chapterNumber: index + 1,
                    chapterName: item.name,
                    isVIP: false,
                    isPaid: false,
                    sectionName,
                    sectionNumber,
                    sectionChapterNumber,
                    chapterParse: this.chapterParse,
                    charset: this.charset,
                    options: {},
                })
            );
        });
        log.info(`[fanqie] หน้ามือถือ: พบ ${chapters.length} ตอน`);
        return { bookname, author, introDom, tags: Array.from(tagSet), chapters };
    }

    public async chapterParse(
        chapterUrl: string,
        chapterName: string | null,
        isVIP: boolean,
        isPaid: boolean,
        charset: string,
        options: object
    ) {
        const contentRaw = document.createElement('div');
        if (isVIP) {
            log.debug('未购买SVIP,尝试第三方API获取章节内容');
            const id = chapterUrl.match(/\d+/);
            const url = `https://tt.sjmyzq.cn/api/raw_full?item_id=${id}`;
            const result: string = await new Promise((resolve) => {
                _GM_xmlhttpRequest({
                    url: url,
                    method: "GET",
                    onload: function (response) {
                        if (response.status === 200) {
                            resolve(response.responseText);
                        } else {
                            log.error(response);
                            resolve('');
                        }
                    },
                });
            });
            let json = null;
            let content: string;
            try {
                json = JSON.parse(result);
            } catch (error) {
                log.error('JSON.parse(result) error', error);
            }
            const data = json?.data ?? null;
            if (!data) {
                log.debug(url, result);
                content = '你没有购买SVIP,且第三方API获取章节内容失败';
            }
            else if (data.need_pay)
                content = '你没有购买SVIP,且第三方API未购买VIP';
            else content = data.content;
            if (content.includes('\n'))
                contentRaw.innerText = content;
            else contentRaw.innerHTML = content;
        } else {
            const textSelector = '.muye-reader-content';
            const html = await getFrameContentConditionWithWindow(chapterUrl, (frame) => {
                const doc = frame.contentWindow?.document ?? null;
                if (doc) {
                    return doc.querySelectorAll(textSelector).length !== 0;
                } else {
                    return false;
                }
            });
            const doc = html?.contentWindow?.document?.querySelector(textSelector) ?? null;
            if (!html?.contentWindow || !doc) {
                contentRaw.innerHTML = '获取章节内容失败';
            } else {
                const [fontName, fontlink] = await getFont(html?.contentWindow);
                if (fontName && fontlink) {
                    // Replace Text
                    contentRaw.innerHTML = await replaceFanqieCharacter(
                        fontName,
                        fontlink,
                        doc.innerHTML
                    );
                } else {
                    log.error('字体替换失败,字体名称:', fontName, '字体链接:', fontlink);
                    contentRaw.innerHTML = '字体替换失败';
                }
            }
            html?.remove();
        }
        const { dom, text, images } = await cleanDOM(contentRaw, "TM");
        return {
            chapterName,
            contentRaw: contentRaw,
            contentText: text,
            contentHTML: dom,
            contentImages: images,
            additionalMetadate: null,
        };
    }

}

interface ParsedBookPage {
    bookname: string;
    author: string;
    introDom: HTMLElement | null;
    tags: string[];
    chapters: Chapter[];
}

/** จำนวนตอนทั้งหมดจากหัวสารบัญมือถือ เช่น "目录 · 708章" ไม่พบคืน null */
function getMobileChapterTotal(): number | null {
    const text = (document.querySelector(".page-directory-header") as HTMLElement | null)?.innerText ?? "";
    const m = text.match(/(\d+)\s*章/);
    return m ? parseInt(m[1], 10) : null;
}

/** กด "查看更多" ในหน้ามือถือ แล้วรอจนรายการตอนครบ (หรือจำนวนตอนไม่เพิ่มแล้ว) จำกัดเวลารวม 30 วินาที */
async function expandMobileDirectory(timeoutMs = 30000) {
    const total = getMobileChapterTotal();
    const count = () => document.querySelectorAll(".page-directory-content .chapter_item").length;
    const start = Date.now();
    let last = -1;
    let stableSince = Date.now();
    while (Date.now() - start < timeoutMs) {
        const more = document.querySelector(".page-directory-more") as HTMLElement | null;
        if (more) more.click();
        await sleep(500);
        const now = count();
        if (total !== null && now >= total) return;
        if (now !== last) {
            last = now;
            stableSince = Date.now();
        } else if (!more && Date.now() - stableSince >= 2000) {
            break;
        }
    }
    const now = count();
    if (total !== null && now < total) {
        log.warn(`[fanqie] โหลดสารบัญได้ ${now}/${total} ตอน (ปุ่ม 查看更多 อาจไม่ทำงาน) จะดาวน์โหลดเท่าที่โหลดได้`);
    }
}

/** ตรวจว่ารายการเรียงจากใหม่ไปเก่าหรือไม่ โดยเทียบเลข id ตอนใน URL (/reader/<id>) ของตอนแรกกับตอนท้าย */
function isDescending(urls: string[]): boolean {
    if (urls.length < 2) return false;
    const idOf = (u: string) => {
        const m = u.match(/\/reader\/(\d+)/);
        return m ? BigInt(m[1]) : null;
    };
    const first = idOf(urls[0]);
    const last = idOf(urls[urls.length - 1]);
    if (first === null || last === null) return false;
    return first > last;
}

/** หา URL รูปปก รอได้ไม่เกิน timeoutMs (เดิมวนรอไม่มีกำหนด ทำให้หน้าที่ไม่มี .book-cover ค้างตลอดไป) */
async function waitForCoverUrl(isMobile: boolean, timeoutMs = 10000): Promise<string | null> {
    const pick = (): string | null => {
        const candidates = isMobile
            ? [
                  document.querySelector(".page-header-img")?.getAttribute("src"),
                  document.querySelector('meta[property="og:image"]')?.getAttribute("content"),
              ]
            : [
                  document.querySelector(".book-cover img.loaded")?.getAttribute("src"),
                  document.querySelector('meta[property="og:image"]')?.getAttribute("content"),
              ];
        for (const c of candidates) {
            if (c && /^https?:\/\//.test(c)) return c;
            if (c && c.startsWith("//")) return document.location.protocol + c;
        }
        return null;
    };
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        const url = pick();
        if (url) return url;
        await sleep(500);
    }
    return null;
}

async function getFont(
    dom: Window,
): Promise<
    [string | null, string | null]
> {

    const style = (dom.document.querySelector('div.muye-reader-box') as HTMLElement)?.style;
    // 获取字体链接
    const fontFamily = style?.fontFamily.split(',')[0] ?? null;
    const styleSheets = dom?.document?.styleSheets ?? null;
    if (!fontFamily || !styleSheets) {
        return [null, null];
    }
    // 遍历所有样式表
    for (const styleSheet of Array.from(styleSheets)) {
        try {
            // 获取样式表中的所有规则
            const cssRules = styleSheet.cssRules;

            // 遍历所有规则
            for (const rule of Array.from(cssRules)) {
                // 检查是否为 @font-face 规则
                const ruleElem = rule as CSSFontFaceRule
                // 获取字体名称
                const font = ruleElem?.style?.fontFamily?.replace(/['"]/g, '') ?? null;
                // 检查字体名称是否匹配
                if (font && fontFamily.includes(font)) {
                    // 获取字体文件的 URL
                    let src = ruleElem.style.getPropertyValue('src');
                    const match = src.match(/url\(["']?([^"')]+)["']?\)/);
                    if (match) {
                        src = match[1];
                        const fileNameMatch = src.match(/[^/]+$/);
                        const fileName = fileNameMatch ? fileNameMatch[0] : null;
                        return [fileName, src];
                    }
                }

            }
        } catch (e) {
            log.error('Cannot find stylesheet:', e);
        }
    }
    // const s = dom.querySelectorAll("body > style")[1] as HTMLStyleElement;
    // let fontNameI = "";
    // let fontUrlI = "";

    // if (s.sheet) {
    //     const f = s.sheet.cssRules[s.sheet.cssRules.length - 2];

    //     const m1 = f.cssText.match(/jjwxcfont_[\d\w]+/);
    //     const m2 = f.cssText.match(/{(.*)}/);
    //     if (m1 && m2) {
    //         fontNameI = m1[0];

    //         const ft = m2[1];
    //         for (const k of ft.split(",")) {
    //             if (k.includes('format("woff2")')) {
    //                 const m3 = k.match(/url\("(.*)"\)\s/);
    //                 if (m3) {
    //                     fontUrlI = document.location.protocol + m3[1];
    //                     return [fontNameI, fontUrlI];
    //                 }
    //             }
    //         }
    //     }
    // }

    // if (fontNameI !== "") {
    //     fontUrlI = `${document.location.protocol}//static.jjwxc.net/tmp/fonts/${fontNameI}.woff2?h=my.jjwxc.net`;
    //     return [fontNameI, fontUrlI];
    // } else {
    //     const css = dom.querySelector("div.noveltext")?.classList;
    //     if (css) {
    //         fontNameI = Array.from(css).filter((cn) =>
    //             cn.startsWith("jjwxcfont_")
    //         )[0];
    //         if (fontNameI) {
    //             fontUrlI = `${document.location.protocol}//static.jjwxc.net/tmp/fonts/${fontNameI}.woff2?h=my.jjwxc.net`;
    //             return [fontNameI, fontUrlI];
    //         }
    //     }
    // }

    return [null, null];
}

export async function replaceFanqieCharacter(
    fontName: string,
    fontlink: string,
    inputText: string,
) {
    let outputText = inputText;
    const FontTable = await getFanqieFontTable(fontName, fontlink);
    if (FontTable) {
        for (const Character in FontTable) {
            if (
                Object.prototype.hasOwnProperty.call(FontTable, Character)
            ) {
                const normalCharacter = FontTable[Character];
                outputText = outputText.replaceAll(Character, normalCharacter);
            }
        }
        // outputText = outputText.replace(/\u200c/g, "");
    } else {
        return `[fanqie-font]字体对照表 ${fontName} 未找到,请前往https://github.com/404-novel-project/fanqie_font_tables 提交字体链接, ${fontlink}`;
    }
    return outputText;
}

async function getFanqieFontTable(fontName: string, fontlink: string) {
    const FontTable = await fetchRemoteFont(fontName);
    if (!FontTable) {
        log.error(`[fanqie-font]字体对照表 ${fontName} 未找到,请前往https://github.com/404-novel-project/fanqie_font_tables 提交字体链接, ${fontlink}`);
    } else {
        log.debug(`[fanqie-font]字体对照表 ${fontName}已找到,如果你认为字体对应有错误,请前往https://github.com/404-novel-project/fanqie_font_tables 重新提交字体链接, ${fontlink}`);
    }
    return FontTable;
}

async function fetchRemoteFont(fontName: string) {
    const url = `https://fastly.jsdelivr.net/gh/404-novel-project/fanqie_font_tables@master/${fontName}.json`;
    log.info(`[fanqie-font]开始请求远程字体对照表 ${fontName}`);
    const retryLimit = 10;
    let retry = retryLimit;
    while (retry > 0) {
        let responseStatus = -1;
        try {
            const response = await new Promise<FontTable | undefined>((resolve, reject) => {
                GM_xmlhttpRequest({
                    method: 'GET',
                    url: url,
                    onload: (response) => {
                        responseStatus = response.status;
                        if (response.status >= 200 && response.status < 300) {
                            log.info(`[fanqie-font]远程字体对照表 ${fontName} 下载成功`);
                            resolve(JSON.parse(response.responseText) as FontTable);
                        } 
                        else {
                            reject(new Error(`HTTP status ${response.status}`));
                        }
                    },
                    onerror: (error) => {
                        reject(error);
                    }
                });
            });

            if (response) {
                return response;
            }
        } catch (error) {
            log.error(error);
            retry--;
            if (responseStatus === 404 || retry < 0) {
                log.info(`[fanqie-font]远程字体对照表 ${fontName} 下载失败`);
                return undefined;
            }
            else {
                await sleep(2000);
                continue;
            }
        }
    }
}

interface FontTable {
    [index: string]: string;
}
