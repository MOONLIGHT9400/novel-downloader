import { el as buttonEl, style as buttonStyel, vm as buttonVm } from "./button";
import { style as chapterListStyel } from "./ChapterList";
import Dialog from "./dialog";
import { style as filterTabStyel } from "./FilterTab";
import mduiCss from "./mdui.css";
import { el as progressEl, style as progressStyel } from "./progress";
import { convertRemToPx, watchRemInShadowTree } from "./remFix";
import { el as settingEl, style as settingStyle } from "./setting";
import { style as testUIStyle } from "./TestUI";
import { initTheme } from "./theme";

function register() {
  customElements.define("dialog-ui", Dialog);
}

/**
 * 将本地 MDUI CSS 注入到 shadow root 中。
 * 通过 webpack css-loader 加载为字符串，创建 <style> 元素注入。
 *
 * 注意：rem 会被转换为 px（1rem = 16px）。
 * 因为 rem 永远以网页 <html> 的 font-size 为基准，即使在 Shadow DOM 里也一样，
 * 像 fanqienovel.com 把 <html> 设为 400%（1rem = 64px）时，界面会被放大 4 倍而无法使用。
 *
 * css-loader 在运行时返回的是带 toString() 的数组而不是真正的字符串，
 * 所以必须先用 String() 转换。转换失败时退回原始 CSS，保证按钮一定能显示。
 */
function injectMduiStyles(shadowRoot: ShadowRoot) {
  const styleEl = document.createElement("style");
  const rawCss = String(mduiCss);
  try {
    styleEl.textContent = convertRemToPx(rawCss);
  } catch (error) {
    console.warn("[novel-downloader] rem->px conversion failed", error);
    styleEl.textContent = rawCss;
  }
  shadowRoot.prepend(styleEl);
}

export async function init() {
  register();

  const shadowHost = document.createElement("div");
  shadowHost.id = "nd-shadow-host";
  document.body.appendChild(shadowHost);
  const shadowRoot = shadowHost.attachShadow({ mode: "open" });

  // 先开始监听：MDUI 组件（mdui-dialog 等）内部样式也使用 rem，
  // 需要在组件渲染之前把 rem 转换成 px。失败也不能影响按钮显示。
  try {
    watchRemInShadowTree(shadowRoot);
  } catch (error) {
    console.warn("[novel-downloader] rem watcher failed", error);
  }

  // 直接注入本地 MDUI CSS
  injectMduiStyles(shadowRoot);

  shadowRoot.appendChild(buttonEl);
  shadowRoot.appendChild(progressEl);
  shadowRoot.appendChild(settingEl);

  shadowRoot.appendChild(buttonStyel);
  shadowRoot.appendChild(progressStyel);
  shadowRoot.appendChild(settingStyle);
  shadowRoot.appendChild(filterTabStyel);
  shadowRoot.appendChild(chapterListStyel);
  shadowRoot.appendChild(testUIStyle);

  // CSS 已加载完毕，初始化主题
  initTheme(shadowHost);
}
