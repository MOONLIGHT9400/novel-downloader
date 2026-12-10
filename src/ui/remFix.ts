/**
 * แก้ปัญหา UI ขยาย/หดผิดปกติบนเว็บที่ตั้งค่า font-size ของ <html> ไม่ใช่ 16px
 *
 * สาเหตุ:
 * - หน่วย `rem` อ้างอิง font-size ของ <html> ของ "หน้าเว็บหลัก" เสมอ
 *   แม้ element จะอยู่ใน Shadow DOM ก็ตาม (`:host{font-size:16px}` ไม่มีผลกับ rem)
 * - fanqienovel.com หน้า /page/* ตั้ง <html style="font-size:400%"> (1rem = 64px)
 *   หน้าอ่าน /reader/* ตั้งเป็น 10px
 * - CSS ของ MDUI (mdui.css และ stylesheet ภายในแต่ละคอมโพเนนต์ เช่น mdui-dialog
 *   ที่มี padding:3rem) เขียนด้วย rem จึงถูกขยายเป็น 4 เท่าบน fanqie
 *
 * วิธีแก้:
 * - แปลงทุกค่า `rem` เป็น `px` โดยกำหนดให้ 1rem = 16px (ตามที่ MDUI ออกแบบไว้)
 * - ทำงานกับ CSS ที่เรา inject เอง (convertRemToPx) และกับ stylesheet ภายใน
 *   shadow root ของคอมโพเนนต์ MDUI ที่ถูกสร้างขึ้นภายหลัง (watchRemInShadowTree)
 *
 * หมายเหตุ: ค่าที่ css-loader ส่งมาตอน runtime ไม่ใช่ string จริง แต่เป็น array ที่มี toString()
 * (ถึงแม้ htmlcss.d.ts จะประกาศเป็น string) จึงต้องแปลงด้วย String() ก่อนเรียก .replace เสมอ
 */

const REM_BASE_PX = 16;

/** ตรงกับตัวเลขที่ตามด้วยหน่วย rem เช่น 3rem, .5rem, 0.875rem, -0.25rem */
const REM_REGEX = /(?<![\w.-])(-?(?:\d+\.?\d*|\.\d+))rem\b/g;

/** แปลงค่า rem ทั้งหมดในข้อความ CSS ให้เป็น px (1rem = 16px) */
export function convertRemToPx(css: string): string {
  // css-loader คืนค่าเป็น array ที่มี toString() ไม่ใช่ string จริง จึงบังคับแปลงก่อน
  const text = String(css);
  return text.replace(REM_REGEX, (_match: string, value: string) => {
    const px = parseFloat(value) * REM_BASE_PX;
    // ตัดทศนิยมยาวๆ ทิ้ง เช่น 0.0625rem -> 1px
    return `${Number(px.toFixed(4))}px`;
  });
}

const patchedSheets = new WeakSet<CSSStyleSheet>();
const patchedStyleEls = new WeakSet<HTMLStyleElement>();
const watchedRoots = new WeakSet<Node>();

/** แปลง rem -> px ใน CSSStyleSheet แบบ constructable (ที่ Lit/MDUI ใช้ผ่าน adoptedStyleSheets) */
function patchSheet(sheet: CSSStyleSheet) {
  if (patchedSheets.has(sheet)) return;
  patchedSheets.add(sheet);
  try {
    const text = Array.from(sheet.cssRules)
      .map((rule) => rule.cssText)
      .join("\n");
    if (!/rem\b/.test(text)) return;
    sheet.replaceSync(convertRemToPx(text));
  } catch {
    // stylesheet ที่อ่าน cssRules ไม่ได้ หรือ replaceSync ไม่ได้ ให้ข้ามไป
  }
}

/** แปลง rem -> px ใน <style> element ที่อยู่ใน shadow root */
function patchStyleEl(styleEl: HTMLStyleElement) {
  if (patchedStyleEls.has(styleEl)) return;
  patchedStyleEls.add(styleEl);
  try {
    const text = styleEl.textContent ?? "";
    if (!/rem\b/.test(text)) return;
    styleEl.textContent = convertRemToPx(text);
  } catch {
    // ข้ามไปถ้าแก้ไม่ได้
  }
}

/** แปลง stylesheet ทั้งหมดที่ shadow root นี้ใช้อยู่ ณ ตอนนี้ */
function patchRoot(root: ShadowRoot) {
  try {
    const sheets = root.adoptedStyleSheets ?? [];
    for (const sheet of sheets) {
      patchSheet(sheet);
    }
  } catch {
    // เบราว์เซอร์ที่ไม่รองรับ adoptedStyleSheets
  }
  root.querySelectorAll("style").forEach((el) => patchStyleEl(el));
}

/** เดินดู element ทั้งหมดใต้ node นี้ ถ้ามี shadowRoot ให้แก้และเฝ้าดูต่อ */
function scanNode(node: Node) {
  if (
    node.nodeType !== Node.ELEMENT_NODE &&
    node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE
  ) {
    return;
  }
  if (node instanceof HTMLStyleElement) {
    patchStyleEl(node);
  }
  if (node instanceof Element && node.shadowRoot) {
    watchRemInShadowTree(node.shadowRoot);
  }
  const children = (node as Element | DocumentFragment).querySelectorAll?.("*");
  children?.forEach((child) => {
    if (child instanceof HTMLStyleElement) {
      patchStyleEl(child);
    }
    if (child.shadowRoot) {
      watchRemInShadowTree(child.shadowRoot);
    }
  });
}

/**
 * แก้ rem -> px ให้ shadow root นี้ และ shadow root ของ element ลูกทุกตัว (รวมที่ถูกสร้างทีหลัง)
 * MutationObserver จะทำงานเป็น microtask ก่อนที่ Lit จะ render ครั้งแรก จึงไม่เห็นภาพกระพริบ
 */
export function watchRemInShadowTree(root: ShadowRoot) {
  if (watchedRoots.has(root)) return;
  watchedRoots.add(root);

  patchRoot(root);
  scanNode(root);

  const observer = new MutationObserver((mutations) => {
    try {
      patchRoot(root);
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((added) => scanNode(added));
      }
    } catch {
      // ห้ามให้ตัวแก้ rem ทำให้ UI หลักพัง
    }
  });
  observer.observe(root, { childList: true, subtree: true });
}
