<div align="center">

# 📚 Novel Downloader — ฉบับ MOONLIGHT9400

ตัวดาวน์โหลดนิยายแบบ UserScript ที่ขยายรองรับเว็บได้เรื่อย ๆ
บันทึกนิยายทั้งเรื่องเป็นไฟล์ **TXT** และ **EPUB** ได้ในคลิกเดียว

<br>

<a href="https://github.com/MOONLIGHT9400/novel-downloader/raw/gh-pages/bundle.user.js">
  <img src="https://img.shields.io/badge/Install-Violentmonkey%20Script-2ea44f?style=for-the-badge" alt="Install userscript">
</a>

<sub>กดปุ่มด้านบน → Violentmonkey จะเปิดหน้าติดตั้งสคริปต์ขึ้นมาให้ → กด <b>Confirm installation</b></sub>

<br>

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](license.txt)
[![Forked from](https://img.shields.io/badge/fork%20of-404--novel--project%2Fnovel--downloader-lightgrey)](https://github.com/404-novel-project/novel-downloader)

</div>

---

## 🚀 ติดตั้ง

### 1) ติดตั้งตัวจัดการสคริปต์ (ทำครั้งเดียว)

สคริปต์นี้ต้องใช้ตัวจัดการ UserScript ในเบราว์เซอร์ แนะนำ **Violentmonkey**

- ดาวน์โหลด Violentmonkey: <https://violentmonkey.github.io/get-it/>
- ใช้ Tampermonkey หรือ Greasemonkey แทนก็ได้

> 📱 **บน Android:** Chrome บนมือถือไม่รองรับส่วนขยาย ให้ใช้ **Firefox for Android** แล้วติดตั้ง Violentmonkey จากหน้า Add-ons

### 2) กดปุ่มติดตั้ง

<p align="center">
  <a href="https://github.com/MOONLIGHT9400/novel-downloader/raw/gh-pages/bundle.user.js">
    <img src="https://img.shields.io/badge/Install-Violentmonkey%20Script-2ea44f?style=for-the-badge" alt="Install userscript">
  </a>
</p>

Violentmonkey จะตรวจจับลิงก์ `.user.js` และเปิดหน้าติดตั้งให้อัตโนมัติ กด **Confirm installation** เป็นอันเสร็จ

**ถ้าหน้าติดตั้งไม่ขึ้น** ให้ติดตั้งด้วยมือ:

1. เปิด Dashboard ของ Violentmonkey
2. กดปุ่ม **+** แล้วเลือก **Install from URL**
3. วางลิงก์นี้แล้วยืนยัน:

```
https://github.com/MOONLIGHT9400/novel-downloader/raw/gh-pages/bundle.user.js
```

### 3) อัปเดต

สคริปต์ตั้งค่าให้ตรวจเวอร์ชันใหม่จากรีโป fork นี้โดยตรง (`gh-pages`) ทุกครั้งที่มีการ push ขึ้น `master` ระบบจะ build และเผยแพร่เวอร์ชันใหม่ให้อัตโนมัติ Violentmonkey จะอัปเดตตามรอบตรวจสอบของมัน หรือกด **Check for updates** ใน Dashboard เพื่ออัปเดตทันที

---

## 📖 วิธีใช้งาน

1. เปิดหน้า **รายละเอียดนิยาย / สารบัญตอน** ของเว็บที่รองรับ
2. จะเห็นไอคอนดาวน์โหลดที่มุมขวาบนของหน้า กดเพื่อเริ่มดาวน์โหลด
3. ดูความคืบหน้าได้ที่แถบด้านขวาล่าง หรือกด `F12` เพื่อดู Console
4. เมื่อเสร็จ สคริปต์จะบันทึกไฟล์ **TXT** และ **EPUB** ให้

ข้อควรรู้:

- นิยายยาวใช้เวลานาน โปรดรอจนแถบความคืบหน้าเสร็จ
- ระหว่างดาวน์โหลดสคริปต์จะเล่นเสียงเงียบ เพื่อไม่ให้เบราว์เซอร์พักแท็บเมื่ออยู่เบื้องหลัง
- ตอนที่ต้องซื้อ/ต้องล็อกอิน ต้องล็อกอินบัญชีที่ซื้อตอนนั้นไว้แล้วในเบราว์เซอร์ ตอนที่ไม่มีสิทธิ์อ่านจะถูกข้าม
- เว็บแบบ SPA (เช่น pixiv, gongzicp) ถ้าไอคอนไม่ขึ้น ให้กด `F5` รีโหลดหน้า

---

## 🌐 เว็บที่รองรับ

รองรับเว็บนิยายจำนวนมาก ตัวอย่างบางส่วน: Fanqie (番茄小说), Qidian (起点), Jinjiang (晋江), Pixiv Novel, Kakuyomu, Syosetu (小説家になろう), ESJ Zone, MostReader, ReadRealm และอื่น ๆ

รายชื่อเว็บทั้งหมดและหมายเหตุของแต่ละเว็บ ดูได้ที่ [README ต้นฉบับ](https://github.com/404-novel-project/novel-downloader#%E7%9B%AE%E5%89%8D%E6%94%AF%E6%8C%81%E5%B0%8F%E8%AF%B4%E7%BD%91%E7%AB%99%E9%83%A8%E5%88%86) ส่วน “目前支持小说网站”

---

## ✨ สิ่งที่ fork นี้เพิ่ม/แก้จากต้นฉบับ

- **UI ภาษาไทย** สำหรับหน้าต่างของสคริปต์
- **เพิ่มกฎของ MostReader** พร้อมตัวถอดรหัสฟอนต์ และ **MostReader / ReadRealm จะข้ามตอนที่ล็อกอยู่** แทนการเก็บหน้าเปล่า
- **Fanqie หน้ามือถือ:** รองรับเลย์เอาต์หน้าหนังสือแบบมือถือ กดขยาย “查看更多” อัตโนมัติ และรองรับลำดับตอนแบบ “倒序”
- **แก้ UI ถูกขยายตามขนาดฟอนต์ของเว็บ:** ปรับ `rem` ให้เป็น 16px เพื่อไม่ให้หน้าต่างสคริปต์ใหญ่ผิดปกติบนเว็บที่ตั้ง root font-size สูง (เช่น fanqienovel) และทำให้ปุ่มดาวน์โหลดแสดงผลเสมอ
- **ลิงก์ติดตั้งและอัปเดตชี้มาที่ fork นี้** (`downloadURL` / `updateURL` → `gh-pages` ของรีโปนี้)

---

## 🛠️ แก้ปัญหาเบื้องต้น

| อาการ | วิธีแก้ |
| --- | --- |
| กดปุ่มติดตั้งแล้วไม่มีอะไรขึ้น | ตรวจว่า Violentmonkey เปิดใช้งานอยู่ แล้วลองติดตั้งแบบ **Install from URL** ตามด้านบน |
| ไม่เห็นไอคอนดาวน์โหลด | ต้องอยู่ที่หน้ารายละเอียด/สารบัญของเว็บที่รองรับ ลองกด `F5` และตรวจว่าสคริปต์เปิดอยู่ใน Violentmonkey |
| ดาวน์โหลดค้าง ไม่ได้ไฟล์ | เปิดโหมดดีบักในหน้าตั้งค่าของสคริปต์ แล้วดู log (`F12`) |

ถ้ายังแก้ไม่ได้ แจ้งปัญหาที่ [Issues](https://github.com/MOONLIGHT9400/novel-downloader/issues) พร้อมแนบลิงก์หน้าเว็บที่ใช้และ log จากโหมดดีบัก (ลบ token หรือข้อมูลส่วนตัวออกก่อน)

---

## 💻 สำหรับนักพัฒนา

โปรเจกต์นี้เป็นโปรเจกต์ webpack-userscript ใช้ Yarn

| คำสั่ง | หน้าที่ |
| --- | --- |
| `yarn install` | ติดตั้ง dependencies |
| `yarn dev` | รัน dev server ที่ `http://webpack.localhost:11944/bundle.proxy.user.js` |
| `yarn build` | build สคริปต์สำหรับใช้งานจริง |
| `yarn build-greasyfork` | build เวอร์ชันไม่บีบอัดโค้ด |
| `yarn lint` | ตรวจโค้ด |

การเพิ่มเว็บใหม่: เพิ่มกฎใน `src/rules/` ลงทะเบียน route ใน `src/router/download.ts` และเพิ่ม match pattern ใน `src/header.json`

Workflow `Build and Deploy` จะ build และ deploy ไฟล์ใน `dist/` ไปยังสาขา `gh-pages` อัตโนมัติเมื่อ push ขึ้น `master`

---

## 🔒 ความเป็นส่วนตัว

ต้นฉบับมีฟีเจอร์เก็บถาวรหน้าหนังสือไปยัง archive.org ซึ่งตาม README ต้นฉบับจะทำเมื่อผู้ใช้ยินยอมเท่านั้น และมีการส่งข้อมูลบางอย่าง เช่น IP, User-Agent, Referer, URL หน้าหนังสือ และเวอร์ชันสคริปต์ อ่านรายละเอียดฉบับเต็มได้ที่ [README ต้นฉบับ](https://github.com/404-novel-project/novel-downloader#%E5%85%B3%E4%BA%8E-404-%E5%B0%8F%E8%AF%B4%E6%96%87%E5%BA%93%E9%A1%B9%E7%9B%AE)

---

## 📄 License และเครดิต

- โปรเจกต์ต้นทาง: [404-novel-project/novel-downloader](https://github.com/404-novel-project/novel-downloader) โดย bgme และผู้ร่วมพัฒนา
- เผยแพร่ภายใต้สัญญาอนุญาต **AGPL-3.0** ดูไฟล์ [license.txt](license.txt) และ [third-party-license.txt](third-party-license.txt)
- รายงานบั๊กหรือขอเพิ่มเว็บได้ที่ [Issues ของ repo นี้](https://github.com/MOONLIGHT9400/novel-downloader/issues) ส่วนบั๊กที่เป็นของโค้ดต้นฉบับโดยตรง อาจแจ้งที่ [issues ของต้นฉบับ](https://github.com/404-novel-project/novel-downloader/issues) ด้วยก็ได้

> ⚠️ ใช้เพื่อสำรองนิยายไว้อ่านส่วนตัวเท่านั้น โปรดเคารพลิขสิทธิ์ของผู้เขียนและเงื่อนไขการใช้งานของแต่ละเว็บไซต์
