import {
  computed,
  defineComponent,
  inject,
  onMounted,
  provide,
  ref,
  watch,
} from "vue";
import { createStyle } from "../lib/dom";
import { Chapter } from "../main/Chapter";
import ChapterList from "./ChapterList";
import FilterTabCss from "./FilterTab.css";
import FilterTabHtml from "./FilterTab.html";

interface FilterOption {
  raw: (arg: string) => ((chapter: Chapter) => boolean) | undefined;
  description: string;
  abbreviation: string;
}

interface FilterOptionDict {
  [index: string]: FilterOption;
}

export const filterOptionDict: FilterOptionDict = {
  null: {
    raw: () => {
      return () => true;
    },
    description: "<p>ไม่ใช้ตัวกรองใดๆ (ค่าเริ่มต้น)</p>",
    abbreviation: "ไม่กรอง",
  },
  // 基于章节序号过滤
  number: {
    raw: (arg: string) => {
      function characterCheck() {
        return /^[\s\d\-,，]+$/.test(arg);
      }

      function match(s: string, n: number) {
        switch (true) {
          // 13
          case /^\d+$/.test(s): {
            const _m = s.match(/^(\d+)$/);
            if (_m?.length === 2) {
              const m = parseInt(_m[1]);
              if (m === n) {
                return true;
              }
            }
            return false;
          }
          // 1-5
          case /^\d+-\d+$/.test(s): {
            const _m = s.match(/^(\d+)-(\d+)$/);
            if (_m?.length === 3) {
              const m = _m.map((_s) => Number(_s));
              if (n >= m[1] && n <= m[2]) {
                return true;
              }
            }
            return false;
          }
          // 2-
          case /^\d+-$/.test(s): {
            const _m = s.match(/^(\d+)-$/);
            if (_m?.length === 2) {
              const m = parseInt(_m[1]);
              if (n >= m) {
                return true;
              }
            }
            return false;
          }
          // -89
          case /^-\d+$/.test(s): {
            const _m = s.match(/^-(\d+)$/);
            if (_m?.length === 2) {
              const m = parseInt(_m[1]);
              if (n <= m) {
                return true;
              }
            }
            return false;
          }
          default: {
            return false;
          }
        }
      }

      if (!characterCheck()) {
        return;
      }

      return (chapter: Chapter) => {
        const n = chapter.chapterNumber;

        const ss = arg.split(/[,，]/).map((s) => s.replace(/\s/g, "").trim());
        return ss.map((s) => match(s, n)).some((b) => b);
      };
    },
    description:
      "<p>กรองตามลำดับตอน ดูลำดับของแต่ละตอนได้โดยแตะค้างที่ชื่อตอน</p><p>รูปแบบที่รองรับ: 13, 1-5, 2-, -89 ใช้หลายเงื่อนไขพร้อมกันได้โดยคั่นด้วยเครื่องหมายจุลภาค (,)</p>",
    abbreviation: "ลำดับตอน",
  },
  // 包含有相应名称章节
  baseOnString: {
    raw: (arg: string) => {
      return (chapter: Chapter) => {
        return (chapter && chapter.chapterName?.includes(arg)) || false;
      };
    },
    description: "<p>กรองเฉพาะตอนที่ชื่อมีข้อความตามเงื่อนไข</p>",
    abbreviation: "ชื่อตอน",
  },
};

export function getFunctionBody(fn: FilterOption["raw"]) {
  return `return (${fn.toString()})(arg)`;
}

export function getFilterFunction(arg: string, functionBody: string) {
  const filterFunctionFactor = new Function("arg", functionBody);
  const filterFunction = filterFunctionFactor(arg);
  if (typeof filterFunction === "function") {
    return filterFunction as unknown as (chapter: Chapter) => boolean;
  } else {
    return undefined;
  }
}

export interface FilterSetting {
  arg: string;
  hiddenBad: boolean;
  filterType: string;
  functionBody: string;
}

export default defineComponent({
  components: { "chapter-list": ChapterList },
  emits: ["filterupdate"],
  setup(props, { emit }) {
    const arg = ref("");
    const hiddenBad = ref(true);
    const filterType = ref("null");
    const filterOptionList = Object.entries(filterOptionDict);
    const functionBody = computed(() =>
      getFunctionBody(filterOptionDict[filterType.value].raw)
    );
    const filterDescription = computed(
      () => filterOptionDict[filterType.value].description
    );
    const filterSetting = computed(() => ({
      arg: arg.value,
      hiddenBad: hiddenBad.value,
      filterType: filterType.value,
      functionBody: functionBody.value,
    }));
    provide("filterSetting", filterSetting);
    watch(
      filterSetting,
      () => {
        emit("filterupdate", filterSetting.value);
      },
      {
        deep: true,
      }
    );

    const getFilterSetting = inject("getFilterSetting") as () =>
      | FilterSetting
      | undefined;
    onMounted(() => {
      const faterFilterSetting = getFilterSetting();
      if (faterFilterSetting) {
        arg.value = faterFilterSetting.arg;
        hiddenBad.value = faterFilterSetting.hiddenBad;
        filterType.value = faterFilterSetting.filterType;
      }
    });

    return {
      arg,
      hiddenBad,
      filterType,
      filterOptionList,
      filterDescription,
    };
  },
  template: FilterTabHtml,
});
export const style = createStyle(FilterTabCss);
