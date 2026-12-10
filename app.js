/* ============================================================================
 * 奇美醫學中心精神醫學部職能治療室－五合一全自動活動策展與成果串接系統
 * 主控台邏輯 (app.js)
 * ============================================================================ */

const SETTINGS_KEY = "ot_system_settings_v1";
const CACHE_KEY = "ot_activities_cache_v1";
const CHECKLIST_KEY = "ot_checklist_state_v1";
const CUSTOM_GOALS_KEY = "ot_custom_goal_chips";
const CUSTOM_TEMPLATES_KEY = "ot_custom_templates_v1";

const DEFAULT_SETTINGS = {
  geminiKey: "",
  geminiModel: "auto",
  resolvedGeminiModel: "",
  availableGeminiModels: [],
  gasUrl: "",
  webhookUrl: "",
  webhookFallbackUrl: "http://127.0.0.1:8080/",
  docxFont: "標楷體"
};

const PREFERRED_GEMINI_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen"
];

const MATRIX_DIMENSIONS = [
  "主動性",
  "體力",
  "注意力",
  "粗動作",
  "精細動作",
  "知覺動作",
  "認知",
  "人際互動"
];

const DEFAULT_GOAL_CHIPS = [
  "人際互動",
  "社區適應",
  "生活技能",
  "休閒娛樂",
  "社交禮儀",
  "藝術文化",
  "認知強化",
  "體能訓練",
  "大眾運輸",
  "情緒釋放",
  "購票與金錢訓練",
  "執行功能規劃",
  "手部精細與手作",
  "家事處理技巧"
];

const DEFAULT_INTENT_PRECAUTIONS =
  "1. 請務必攜帶身心障礙手冊、愛心卡。 2. 搭乘公車若無愛心卡，請自備零錢（車上不找零）。";

const DEFAULT_INDOOR_PRECAUTIONS =
  "1. 請準時於院內活動室報到集合，並攜帶個人水壺與隨身藥物。 2. 活動過程中若有身體不適請主動告知治療師。";

let settings = loadSettings();
let currentActivity = null;
let cachedActivities = loadCache();
let registryEvents = [
  {
    id: "2026-12-chimei-pharaoh",
    title: "奇美博物館《埃及之王：法老》行前暖身",
    path: "events/2026-12-chimei-pharaoh/index.html",
    date: "2026-12",
    location: "奇美博物館 1F 特展廳",
    category: "大型特展暖身"
  }
];
let activeTab = "plan";
let selectedHistoryId = "";
let selectedGoals = new Set(["人際互動", "社區適應", "購票與金錢訓練"]);
let customGoalChips = loadCustomGoals();
let customTemplates = loadCustomTemplates();
let cloudTemplates = customTemplates;
let isManagingBlocks = false;
let editingTemplateRecord = null;

// ============================================================================
// 1. 設定、快取與自訂治療目標管理
// ============================================================================
function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const merged = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
      if (merged.webhookUrl === "https://unshaken-plentiful-such.ngrok-free.dev/") {
        merged.webhookUrl = "";
      }
      return merged;
    }
  } catch (e) {}
  return { ...DEFAULT_SETTINGS };
}

function saveSettings(newSettings) {
  settings = { ...DEFAULT_SETTINGS, ...newSettings };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function blockTypeToSectionSub(blockType) {
  switch (blockType) {
    case "purpose":
      return { section: "purpose", subSection: "" };
    case "method_prep":
      return { section: "method", subSection: "prep" };
    case "method_exec":
      return { section: "method", subSection: "exec" };
    case "method_fb":
      return { section: "method", subSection: "feedback" };
    case "timeline":
    case "flow":
      return { section: "flow", subSection: "" };
    default:
      return { section: String(blockType || "purpose"), subSection: "" };
  }
}

function sectionSubToBlockType(section, subSection, rawBlockType) {
  const bt = String(rawBlockType || "").trim();
  if (["purpose", "method_prep", "method_exec", "method_fb", "timeline"].includes(bt)) {
    return bt;
  }
  const sec = String(section || "").trim().toLowerCase();
  const sub = String(subSection || "").trim().toLowerCase();
  if (sec === "purpose" || sec === "活動目的") return "purpose";
  if (sec === "flow" || sec === "timeline" || sec === "活動流程") return "timeline";
  if (sec === "method" || sec === "進行方式") {
    if (sub === "prep" || sub === "事前準備") return "method_prep";
    if (sub === "exec" || sub === "過程執行") return "method_exec";
    if (sub === "feedback" || sub === "fb" || sub === "事後回饋") return "method_fb";
    return "method_prep";
  }
  return bt || sec;
}

function normalizeTemplateRecord(t) {
  if (!t || typeof t !== "object") return null;
  const id = String(t.Block_ID || t.blockId || t.Template_ID || t.templateId || t.id || "").trim();
  const rawSection = String(t.Section ?? t.section ?? "").trim();
  const rawSubSection = String(t.SubSection ?? t.subSection ?? "").trim();
  const blockType = sectionSubToBlockType(rawSection, rawSubSection, t.Block_Type || t.blockType || t.type);
  const mapped = blockTypeToSectionSub(blockType);
  const section = rawSection || mapped.section;
  const subSection = rawSubSection || mapped.subSection;
  const label = String(t.Label ?? t.label ?? t.Short_Name ?? t.shortName ?? t.name ?? t.key ?? "").trim();
  const content = String(t.Content ?? t.content ?? t.text ?? "");
  if (!id || !blockType) return null;
  return {
    Block_ID: id,
    id,
    Template_ID: id,
    Section: section,
    section,
    SubSection: subSection,
    subSection,
    Block_Type: blockType,
    Label: label,
    label,
    Short_Name: label,
    Content: content,
    content,
    Updated_At: t.Updated_At || t.updatedAt || ""
  };
}

function loadCustomTemplates() {
  try {
    const raw = localStorage.getItem(CUSTOM_TEMPLATES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(normalizeTemplateRecord).filter(Boolean) : [];
    }
  } catch (e) {}
  return [];
}

function saveCustomTemplates(list) {
  const normalized = (Array.isArray(list) ? list : []).map(normalizeTemplateRecord).filter(Boolean);
  customTemplates = normalized;
  cloudTemplates = customTemplates;
  localStorage.setItem(CUSTOM_TEMPLATES_KEY, JSON.stringify(customTemplates));
}

function loadCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (e) {}
  return [];
}

function upsertCache(activityObj) {
  const idx = cachedActivities.findIndex((a) => a.Activity_ID === activityObj.Activity_ID);
  if (idx >= 0) {
    cachedActivities[idx] = activityObj;
  } else {
    cachedActivities.unshift(activityObj);
  }
  localStorage.setItem(CACHE_KEY, JSON.stringify(cachedActivities.slice(0, 50)));
  renderHistorySelect();
  renderLobbyCards();
}

function loadCustomGoals() {
  try {
    const raw = localStorage.getItem(CUSTOM_GOALS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (e) {}
  return [];
}

function saveCustomGoals() {
  localStorage.setItem(CUSTOM_GOALS_KEY, JSON.stringify(customGoalChips));
}

function renderGoalChips() {
  const container = document.getElementById("goal-chips-container");
  if (!container) return;

  const allChips = [
    ...DEFAULT_GOAL_CHIPS.map((label) => ({ label, isCustom: false })),
    ...customGoalChips.map((label) => ({ label, isCustom: true }))
  ];

  container.innerHTML = allChips
    .map(({ label, isCustom }) => {
      const isSel = selectedGoals.has(label);
      return `
        <span class="goal-chip ${isSel ? "selected" : ""}" data-goal="${label}">
          <span>${isSel ? "✓ " : ""}${label}</span>
          ${isCustom ? `<span class="del-chip" data-del-goal="${label}" title="刪除此自訂目標">×</span>` : ""}
        </span>
      `;
    })
    .join("");

  container.querySelectorAll(".goal-chip").forEach((chip) => {
    chip.addEventListener("click", (e) => {
      const delTarget = e.target.closest("[data-del-goal]");
      if (delTarget) {
        const g = delTarget.getAttribute("data-del-goal");
        customGoalChips = customGoalChips.filter((item) => item !== g);
        selectedGoals.delete(g);
        saveCustomGoals();
        renderGoalChips();
        return;
      }
      const g = chip.getAttribute("data-goal");
      if (selectedGoals.has(g)) selectedGoals.delete(g);
      else selectedGoals.add(g);
      renderGoalChips();
    });
  });

  const countEl = document.getElementById("selected-goals-count");
  if (countEl) countEl.textContent = `已選 ${selectedGoals.size} 項`;
}

// ============================================================================
// 2. 日期解析（支援民國年、防 GMT+0806 亂碼）與 D-14 ~ D+1 計算
// ============================================================================
const EN_MONTH_MAP = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12"
};

function formatROCDate(val) {
  if (val === undefined || val === null) return "";
  const raw = String(val).trim();
  if (!raw) return "";

  // 1) JS Date.prototype.toString() 格式，例如：Tue Dec 03 0115 00:00:00 GMT+0806 ...
  const jsDateMatch = raw.match(/^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{1,4})\b/);
  if (jsDateMatch) {
    const mm = EN_MONTH_MAP[jsDateMatch[1].toLowerCase()] || "01";
    const dd = String(parseInt(jsDateMatch[2], 10)).padStart(2, "0");
    const rawY = parseInt(jsDateMatch[3], 10);
    const rocY = rawY < 1911 ? rawY : rawY - 1911;
    return `${rocY}年${mm}月${dd}日`;
  }

  // 2) ISO 含 T...Z 時間格式（例如 2026-12-19T16:00:00.000Z 或 0115-12-02T15:54:00.000Z）
  if (/^\d{3,4}-\d{2}-\d{2}T/.test(raw)) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
      // 補齊台北時區（含早期 +08:06 LMT 誤差容許）
      const tw = new Date(d.getTime() + 8.5 * 3600 * 1000);
      const rawY = tw.getUTCFullYear();
      const rocY = rawY < 1911 ? rawY : rawY - 1911;
      const mm = String(tw.getUTCMonth() + 1).padStart(2, "0");
      const dd = String(tw.getUTCDate()).padStart(2, "0");
      return `${rocY}年${mm}月${dd}日`;
    }
  }

  // 3) 純文字民國或西元日期（如 0115-12-03、115/12/3、115年12月3日、2026-12-03）
  const numMatch = raw.match(/(\d{2,4})\s*[年\/\-\.]\s*(\d{1,2})\s*[月\/\-\.]\s*(\d{1,2})日?/);
  if (numMatch) {
    const rawY = parseInt(numMatch[1], 10);
    const rocY = rawY < 1911 ? rawY : rawY - 1911;
    const mm = String(parseInt(numMatch[2], 10)).padStart(2, "0");
    const dd = String(parseInt(numMatch[3], 10)).padStart(2, "0");
    return `${rocY}年${mm}月${dd}日`;
  }

  return raw;
}

function parseActivityDate(dateStr) {
  const s = formatROCDate(dateStr) || String(dateStr || "").trim();
  const rocMatch = s.match(/(\d{2,3})\s*[年\/\-\.]\s*(\d{1,2})\s*[月\/\-\.]\s*(\d{1,2})/);
  if (rocMatch) {
    let year = parseInt(rocMatch[1], 10);
    if (year < 1911) year += 1911;
    const d = new Date(year, parseInt(rocMatch[2], 10) - 1, parseInt(rocMatch[3], 10));
    if (!Number.isNaN(d.getTime())) return d;
  }
  const adMatch = s.match(/(20\d{2})\s*[年\/\-\.]\s*(\d{1,2})\s*[月\/\-\.]\s*(\d{1,2})/);
  if (adMatch) {
    const d = new Date(parseInt(adMatch[1], 10), parseInt(adMatch[2], 10) - 1, parseInt(adMatch[3], 10));
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

function getWeekdayZh(dateObj) {
  return ["日", "一", "二", "三", "四", "五", "六"][dateObj.getDay()] || "";
}

function formatRocDate(dateObj) {
  const rocY = dateObj.getFullYear() - 1911;
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${rocY}/${m}/${d}（${getWeekdayZh(dateObj)}）`;
}

function renderChecklist(activityId, dateStr) {
  const container = document.getElementById("checklist-container");
  const baseDate = parseActivityDate(dateStr);
  const steps = [
    { offset: -14, tag: "D-14", label: "張貼意向書（報名表）於病房公布欄" },
    { offset: -7, tag: "D-7", label: "截止報名與評估適合參與名單" },
    { offset: -5, tag: "D-5", label: "發放活動家屬同意書" },
    { offset: -2, tag: "D-2", label: "彙整保險名冊與確認車輛／場地" },
    { offset: 1, tag: "D+1", label: "回收滿意度調查表與成果結案" }
  ];

  let stateMap = {};
  try { stateMap = JSON.parse(localStorage.getItem(CHECKLIST_KEY) || "{}"); } catch (e) {}
  const checkedSet = new Set(stateMap[activityId] || []);

  container.innerHTML = steps
    .map((step) => {
      const target = new Date(baseDate.getTime());
      target.setDate(target.getDate() + step.offset);
      const isChecked = checkedSet.has(step.tag);
      return `
        <label class="flex items-start gap-3 p-2.5 rounded-xl border ${isChecked ? "bg-[#DDF4F1] border-[#0D9488]" : "bg-white/90 border-[#BBDCE0]"} cursor-pointer transition">
          <input type="checkbox" data-step-tag="${step.tag}" ${isChecked ? "checked" : ""} class="mt-1 w-5 h-5 accent-[#0F766E] cursor-pointer" />
          <div class="flex-1">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2 py-0.5 rounded-md text-xs font-black ${step.offset < 0 ? "bg-[#E4F2F3] text-[#14535B]" : "bg-[#FEF3C7] text-[#92400E]"}">${step.tag}</span>
              <span class="text-xs font-bold text-[#3D5D63]">${formatRocDate(target)}</span>
            </div>
            <p class="text-sm font-bold text-[#132529] mt-1 ${isChecked ? "line-through opacity-70" : ""}">${step.label}</p>
          </div>
        </label>
      `;
    })
    .join("");

  container.querySelectorAll("input[type='checkbox']").forEach((cb) => {
    cb.addEventListener("change", () => {
      const tag = cb.getAttribute("data-step-tag");
      let map = {};
      try { map = JSON.parse(localStorage.getItem(CHECKLIST_KEY) || "{}"); } catch (e) {}
      const arr = new Set(map[activityId] || []);
      if (cb.checked) arr.add(tag);
      else arr.delete(tag);
      map[activityId] = Array.from(arr);
      localStorage.setItem(CHECKLIST_KEY, JSON.stringify(map));
      renderChecklist(activityId, dateStr);
    });
  });
}

// ============================================================================
// 3. 智慧地點／交通補全、5大臨床分類 ＋ 免AI四維度標準積木庫
// ============================================================================
function isIndoorCategory(cat) {
  return ["創作工藝與美感表達", "節慶同樂與大型團體", "院內節慶與公益活動"].includes(cat);
}

function isMarketCategory(cat) {
  return ["復健訓練與公益市場", "義賣與復健市集"].includes(cat);
}

function normalizeClinicalCategory(cat) {
  if (cat === "社區適應外出") return "社區適應與生活實境";
  if (cat === "院內節慶與公益活動") return "節慶同樂與大型團體";
  if (cat === "義賣與復健市集") return "復健訓練與公益市場";
  return CATEGORY_MATRIX_PRESETS[cat] ? cat : "社區適應與生活實境";
}

const PURPOSE_BLOCKS = [
  { key: "社區適應與大眾運輸", text: "強化社區環境辨識、大眾運輸購票乘車禮儀及現代化設施操作能力。" },
  { key: "金錢預算與消費決策", text: "練習點餐預算分配、商品比價、現金找零及電子票證（愛心卡）管理。" },
  { key: "人際互動與同儕合作", text: "在團體競賽或分組任務中促進成員交流、合作默契與合宜社交表達。" },
  { key: "節慶體驗與生活定向", text: "透過共同慶祝傳統節慶，強化時間與現實感定向，增加生活參與動機。" },
  { key: "精細操作與執行功能", text: "訓練手部工具操作（剪貼、摺疊、組裝）與步驟規劃，發揮美感創意並獲致成就感。" },
  { key: "體耐力調節與安全規範", text: "練習活動中之體能負荷調節、自我生理狀態監測及團體安全規範遵守。" },
  { key: "情緒調節與正向抒發", text: "學習覺察身心壓力訊號，透過藝術創作或休閒體驗達到放鬆與情緒調節。" },
  { key: "復健成果肯定與去汙名", text: "肯定工作訓練學員之日常努力，透過社區互動與服務展現復健潛能。" }
];

const CATEGORY_MATRIX_PRESETS = {
  "社區適應與生活實境": {
    label: "1. 社區適應與生活實境",
    matrix: { 主動性: "中", 體力: "中", 注意力: "中", 粗動作: "中", 精細動作: "低", 知覺動作: "中", 認知: "中", 人際互動: "中" }
  },
  "體適能運動與競技賽事": {
    label: "2. 體適能運動與競技賽事",
    matrix: { 主動性: "高", 體力: "高", 注意力: "中", 粗動作: "高", 精細動作: "低", 知覺動作: "中-高", 認知: "低-中", 人際互動: "中-高" }
  },
  "創作工藝與美感表達": {
    label: "3. 創作工藝與美感表達",
    matrix: { 主動性: "中", 體力: "低", 注意力: "中", 粗動作: "低-中", 精細動作: "中", 知覺動作: "中", 認知: "中", 人際互動: "低-中" }
  },
  "節慶同樂與大型團體": {
    label: "4. 節慶同樂與大型團體",
    matrix: { 主動性: "中-高", 體力: "中-高", 注意力: "中-高", 粗動作: "低-中", 精細動作: "低", 知覺動作: "中", 認知: "低-高", 人際互動: "中-高" }
  },
  "復健訓練與公益市場": {
    label: "5. 復健訓練與公益市場",
    matrix: { 主動性: "中-高", 體力: "中", 注意力: "中-高", 粗動作: "低-中", 精細動作: "中", 知覺動作: "中", 認知: "中-高", 人際互動: "高" }
  }
};

const METHOD_BLOCKS = {
  prep: [
    { key: "名單評估與分組編制", text: "【事前準備】活動前治療師宣布並評估適合出席個案，採 4～5 人一組編制（每組配置組長或具備手機成員），行前檢核愛心卡儲值、零錢與隨身物品。" },
    { key: "器材與作品前置檢核", text: "【事前準備】治療師事前備妥草稿紙、工具材料或示範成品（或提前兩日督促成員完成自備物品檢核），確保規格安全無虞。" },
    { key: "路線班次與情境預演", text: "【事前準備】行前共同查詢大眾運輸班次時刻表、教學售票機操作與乘車權益，並講解任務學習單重點與安全注意事項。" }
  ],
  exec: [
    { key: "分組任務與情境實作", text: "【過程執行】由組員合作依任務學習單指示探索並完成挑戰，治療師於旁部分監督與提示，留意成員外出安全、點餐計算與社交禮儀。" },
    { key: "團體示範後個別創作", text: "【過程執行】帶領者先進行主題引入與步驟示範，隨後由個案依個人創意自行操作安排，並針對能力較弱者提供一對一個別指導。" },
    { key: "分組輪流計時競賽", text: "【過程執行】全體成員分組依序輪流上場採計時或積分制競賽，工作人員負責計時、規則提示與秩序維護，鼓勵同儕加油互動。" }
  ],
  fb: [
    { key: "學習單檢討與補助核發", text: "【事後回饋】活動尾聲全體集合，針對任務學習單進行重點檢討、成員表現回饋與心得分享，並核發餐費或車資補助。" },
    { key: "作品欣賞與策略總結", text: "【事後回饋】邀請成員展示個人作品並分享創作理念，治療師給予正向肯定，總結可應用於日常生活之技巧與替代策略。" },
    { key: "頒獎鼓勵與經驗延伸", text: "【事後回饋】公布競賽名次並頒發獎項（含參加獎鼓勵全員參與），引導成員回顧合作經驗並連結未來社區生活目標。" }
  ]
};

const TIMELINE_PRESETS = [
  {
    id: "comm_halfday",
    label: "社區適應｜半日交通＋午餐＋任務探索（300分）",
    shortLabel: "社區半日遊(300分)",
    rows: [
      { minutes: "10分", stage: "集合出發", steps: "集合點名、分組排隊與外出安全及愛心卡檢核" },
      { minutes: "60分", stage: "大眾運輸前往", steps: "搭乘大眾運輸：練習看時刻表、購票／刷卡與乘車禮儀" },
      { minutes: "60分", stage: "午餐消費實戰", steps: "午餐自主消費實戰：點餐技能、金錢計算與用餐禮儀" },
      { minutes: "100分", stage: "任務實境探索", steps: "分組任務學習單實境探索：治療師適度提示與安全監督" },
      { minutes: "60分", stage: "大眾運輸返院", steps: "核對返程班次並搭乘大眾運輸返院" },
      { minutes: "10分", stage: "檢討與補助", steps: "學習單檢討、心得回饋與補助發放" }
    ]
  },
  {
    id: "comm_museum",
    label: "社區適應｜半日藝文特展／博物館導覽（205分）",
    shortLabel: "藝文博物館(205分)",
    rows: [
      { minutes: "15分", stage: "行前集合衛教", steps: "行前集合、展館禮儀衛教與分組" },
      { minutes: "40分", stage: "搭車購票入場", steps: "搭乘公車前往展館並辦理優待票／愛心票入場" },
      { minutes: "90分", stage: "特展導覽尋寶", steps: "特展導覽與分組尋寶學習單任務" },
      { minutes: "25分", stage: "休憩水分補給", steps: "休憩區水分補給與心得交流" },
      { minutes: "35分", stage: "返院與總結", steps: "清點人數搭車返院與總結" }
    ]
  },
  {
    id: "fitness_walk",
    label: "體適能運動｜戶外健走／路跑競賽（150分）",
    shortLabel: "健走競賽(150分)",
    rows: [
      { minutes: "15分", stage: "集合與暖身操", steps: "集合點名、防曬補水檢核與動態暖身操" },
      { minutes: "20分", stage: "路線分組叮嚀", steps: "路線說明、配速分組與安全叮嚀" },
      { minutes: "75分", stage: "戶外健走實作", steps: "戶外健走／路跑實作與中途生理狀態監測" },
      { minutes: "20分", stage: "緩和伸展補水", steps: "緩和伸展運動與補充水分" },
      { minutes: "20分", stage: "完賽表揚返院", steps: "完賽表揚、心得分享與返院" }
    ]
  },
  {
    id: "craft_indoor",
    label: "創作工藝｜院內美術／手作工藝課程（105分）",
    shortLabel: "手作工藝(105分)",
    rows: [
      { minutes: "15分", stage: "引入與工具說明", steps: "主題引入、成品範例賞析與安全工具使用說明" },
      { minutes: "80分", stage: "實體分步驟創作", steps: "實體分步驟創作：材料挑選、構圖剪裁、逐層組裝修飾，含個別指導" },
      { minutes: "10分", stage: "欣賞讚美收拾", steps: "作品展示欣賞、同儕讚美與環境收拾" }
    ]
  },
  {
    id: "festival_party",
    label: "節慶同樂｜大型節慶競賽＋交換禮物（120分）",
    shortLabel: "節慶同樂(120分)",
    rows: [
      { minutes: "事前", stage: "前置物品檢核", steps: "提前兩日檢核成員準備物品規格並編號造冊" },
      { minutes: "40分", stage: "趣味分組接力", steps: "主題趣味分組接力賽：說明規則、輪流計時上場與統計積分" },
      { minutes: "70分", stage: "節慶同樂主活動", steps: "節慶同樂主活動：抽籤互動、才藝歡唱與點心共享" },
      { minutes: "10分", stage: "頒獎分享合照", steps: "頒發前三名與參加獎、全體心得分享與大合照" }
    ]
  },
  {
    id: "market_charity",
    label: "復健訓練｜社區市集義賣擺攤（240分）",
    shortLabel: "市集義賣(240分)",
    rows: [
      { minutes: "30分", stage: "攤位陳列點交", steps: "攤位陳列佈置、價格牌核對與零錢箱點交" },
      { minutes: "20分", stage: "角色分工演練", steps: "角色分工：招呼組、收銀找零組、補貨整理組與話術演練" },
      { minutes: "150分", stage: "實境擺攤營業", steps: "實境擺攤營業與去汙名化理念宣導" },
      { minutes: "40分", stage: "清點結算回饋", steps: "撤場清點、營業額結算與學員表現回饋" }
    ]
  }
];

let selectedPurposeBlockKeys = [];
let selectedMethodBlockKeys = [];
let selectedTimelinePresetId = "";

const CATEGORY_AUTO_BLOCKS = {
  "社區適應與生活實境": {
    purposeKeys: ["社區適應與大眾運輸", "金錢預算與消費決策"],
    methodKeys: ["名單評估與分組編制", "分組任務與情境實作", "學習單檢討與補助核發"],
    timelineId: "comm_halfday"
  },
  "體適能運動與競技賽事": {
    purposeKeys: ["體耐力調節與安全規範", "人際互動與同儕合作"],
    methodKeys: ["名單評估與分組編制", "分組輪流計時競賽", "頒獎鼓勵與經驗延伸"],
    timelineId: "fitness_walk"
  },
  "創作工藝與美感表達": {
    purposeKeys: ["精細操作與執行功能", "情緒調節與正向抒發"],
    methodKeys: ["器材與作品前置檢核", "團體示範後個別創作", "作品欣賞與策略總結"],
    timelineId: "craft_indoor"
  },
  "節慶同樂與大型團體": {
    purposeKeys: ["節慶體驗與生活定向", "人際互動與同儕合作"],
    methodKeys: ["器材與作品前置檢核", "分組輪流計時競賽", "頒獎鼓勵與經驗延伸"],
    timelineId: "festival_party"
  },
  "復健訓練與公益市場": {
    purposeKeys: ["復健成果肯定與去汙名", "金錢預算與消費決策"],
    methodKeys: ["名單評估與分組編制", "分組任務與情境實作", "學習單檢討與補助核發"],
    timelineId: "market_charity"
  }
};

const CATEGORY_SURVEY_BANK = {
  "社區適應與生活實境": {
    importanceExample: "（例：練習社區交通搭乘、消費預算與生活自理對我恢復正常生活的重要性）",
    engagementExample: "（例：在本次社區適應活動中我主動參與討論、遵守乘車禮儀與完成任務的程度）",
    resourceItems: [
      "我學會查詢大眾運輸路線與購票刷卡流程",
      "我能遵守外出乘車與公共場所禮儀",
      "我能順利完成點餐與金錢預算計算",
      "我能與組員合作完成任務學習單",
      "這次活動讓我更有信心走入社區生活"
    ],
    openQuestions: [
      "四、今天我們是搭乘什麼交通工具前往活動地點？請問你還記得上下車的站名或路線編號嗎？",
      "五、今天在社區消費或買票時，你總共花了多少錢？大約還剩下多少零錢／愛心卡餘額？",
      "五-1、如果在社區裡不小心跟隊伍走散，或忘記帶錢／愛心卡時，你會怎麼處理？",
      "六、今天參訪或活動的場域位於哪一個行政區？你印象最深刻的一個亮點是什麼？",
      "六-1、請寫下一位今天陪你一起參與活動的夥伴名字（或代號），並稱讚他一個優點："
    ],
    benefitExamples: {
      cognitive: "（例：路線方向辨識與購物預算計算）",
      lifeSkill: "（例：獨立搭乘大眾運輸與外出隨身物品管理）",
      leisure: "（例：認識台南在地藝文與社區休閒去處）",
      social: "（例：分組合作尋寶與店員點餐合宜應對）"
    }
  },
  "體適能運動與競技賽事": {
    importanceExample: "（例：培養規律體能運動、調節體耐力與團隊合作對我身心復元的重要性）",
    engagementExample: "（例：在本次體適能與競賽活動中我全程投入暖身、配速與配合團隊的程度）",
    resourceItems: [
      "我能跟上團體暖身與運動節奏",
      "活動中我能覺察並調節自己的體力負荷",
      "我能遵守比賽規則並展現運動家精神",
      "我能與隊友互相加油與合作",
      "運動後我感到身心舒暢更有活力"
    ],
    openQuestions: [
      "四、運動前做「動態暖身」與運動後做「緩和伸展」，最主要的目的是什麼？",
      "五、在運動過程中，當你感覺心跳加速、很喘或頭暈時，應該採取哪個安全做法？",
      "五-1、戶外運動時，除了帶水壺補充水分，還需要注意哪些防曬或防中暑措施？",
      "六、今天這項運動主要訓練到身體的哪個部位或能力？你給自己今天的體力表現打幾分？",
      "六-1、請寫下一位今天陪你一起參與活動的夥伴名字（或代號），並稱讚他一個優點："
    ],
    benefitExamples: {
      cognitive: "（例：競賽規則理解與運動配速策略規劃）",
      lifeSkill: "（例：體耐力提升以應付日常家務與採買步行）",
      leisure: "（例：培養規律戶外健走與健康運動休閒習慣）",
      social: "（例：團隊接力默契配合與正向互相激勵）"
    }
  },
  "創作工藝與美感表達": {
    importanceExample: "（例：練習手部精細操作、專注步驟規劃與情緒抒發對我恢復生活功能的重要性）",
    engagementExample: "（例：在本次創作工藝活動中我專注聽取示範、動手實作與分享作品的程度）",
    resourceItems: [
      "我能專注聽懂老師的步驟示範與工具用法",
      "我能耐心完成手部剪貼或組裝精細動作",
      "我在創作過程中能發揮自己的想法與配色創意",
      "完成作品讓我感到很有成就感",
      "這次手作活動幫助我放鬆心情與抒發壓力"
    ],
    openQuestions: [
      "四、今天這件手作作品使用了哪些主要材料或環保回收素材？",
      "五、請寫出今天創作過程中最關鍵的兩個製作步驟：",
      "五-1、在操作剪刀、白膠或彩繪工具時，你遇到了什麼小困難？後來用了什麼方法解決？",
      "六、你為自己的這件作品取了什麼名字？回家後你打算把它擺放在哪裡欣賞或使用？",
      "六-1、請寫下一位今天陪你一起參與活動的夥伴名字（或代號），並稱讚他一個優點："
    ],
    benefitExamples: {
      cognitive: "（例：多步驟製作流程記憶與空間構圖規劃）",
      lifeSkill: "（例：工具安全操作與環保素材分類再利用）",
      leisure: "（例：發展居家靜態手作與美感創作興趣）",
      social: "（例：同儕材料借用禮儀與作品分享讚美）"
    }
  },
  "節慶同樂與大型團體": {
    importanceExample: "（例：透過參與節慶同樂與大型社交互動維持生活定向與愉快心情的重要性）",
    engagementExample: "（例：在本次節慶團體活動中我主動參與遊戲、遵守規則與祝福同儕的程度）",
    resourceItems: [
      "這個活動讓我感受到濃厚的節慶氣氛與生活樂趣",
      "我在競賽與遊戲中能積極參與並遵守規則",
      "我能與其他病友開心互動與交流",
      "看到大家的表現與分享讓我覺得很溫暖",
      "我期待未來能繼續參加這類大型節慶團體"
    ],
    openQuestions: [
      "四、今天慶祝的是哪一個重要節日？這個節日有哪些代表性的傳統習俗或應景食物？",
      "五、在分組趣味競賽中，你們這一組用了什麼團隊策略或分工方式來爭取勝利？",
      "五-1、參加大型團體活動時，如果遇到規則聽不清楚或抽獎沒抽到想要的禮物，你會如何調適心情？",
      "六、今天活動中最讓你感到開心或印象深刻的一個片段是什麼？",
      "六-1、請寫下一位今天陪你一起參與活動的夥伴名字（或代號），並稱讚他一個優點："
    ],
    benefitExamples: {
      cognitive: "（例：節慶時序現實感定向與遊戲規則反應）",
      lifeSkill: "（例：節慶應景食材處理與活動場地善後整理）",
      leisure: "（例：參與大型節慶社交聚會與才藝娛樂體驗）",
      social: "（例：跨組團體交流、輪流等待與同儕祝福分享）"
    }
  },
  "復健訓練與公益市場": {
    importanceExample: "（例：透過工作技能訓練、金錢找零與社會服務展現復健成果的重要性）",
    engagementExample: "（例：在本次公益市集／復健訓練中我主動招呼、承擔分工與團隊補位的程度）",
    resourceItems: [
      "我清楚自己在攤位上的工作分工與任務",
      "面對顧客詢問時我能有禮貌地應對與介紹",
      "我能正確協助商品點交或收銀找零",
      "我為自己能透過工作能力服務社區感到驕傲",
      "這次擺攤經驗提升了我的工作自信心"
    ],
    openQuestions: [
      "四、今天你在攤位上主要負責哪一項工作任務（招呼介紹／收銀找零／商品補貨）？",
      "五、假設顧客買了一件 80 元的商品並拿出 100 元紙鈔，請問應該找給他多少元？",
      "五-1、當顧客詢問商品特色或猶豫要不要購買時，你會用哪一句話向他推薦？",
      "六、透過今天的社區擺攤與民眾互動，你覺得自己哪一項工作能力進步最多？",
      "六-1、請寫下一位今天陪你一起參與活動的夥伴名字（或代號），並稱讚他一個優點："
    ],
    benefitExamples: {
      cognitive: "（例：商品價格心算找零與顧客需求即時應變）",
      lifeSkill: "（例：攤位陳列收納整理與盤點核對紀律）",
      leisure: "（例：參與公益市集文創推廣與社區共融活動）",
      social: "（例：主動招呼民眾、產品介紹與團隊補位合作）"
    }
  }
};

function parseTimelineRowsFromText(rawText) {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) {
    return [{ minutes: "進行", stage: "活動步驟", steps: String(rawText || "").trim() || "請填寫流程內容" }];
  }
  return lines.map((line) => {
    const parts = line.split(/[｜|]/).map((s) => s.trim());
    if (parts.length >= 3) {
      return {
        minutes: parts[0] || "進行",
        stage: parts[1] || "活動步驟",
        steps: parts.slice(2).join("｜")
      };
    }
    if (parts.length === 2) {
      const stepText = parts[1] || "";
      const autoStage = stepText.replace(/[：:，。].*$/, "").slice(0, 8) || "活動步驟";
      return {
        minutes: parts[0] || "進行",
        stage: autoStage,
        steps: stepText
      };
    }
    return {
      minutes: "進行",
      stage: "活動步驟",
      steps: parts[0]
    };
  });
}

function formatTimelineRowsToText(rows) {
  return (rows || [])
    .map((r) => `${r.minutes || ""}｜${r.stage || ""}｜${r.steps || ""}`)
    .join("\n");
}

function getMergedPurposeBlocks() {
  const cloudMap = new Map(cloudTemplates.map((t) => [t.Template_ID, t]));
  const merged = [];

  PURPOSE_BLOCKS.forEach((b, idx) => {
    const id = `builtin_purpose_${idx}`;
    const override = cloudMap.get(id);
    if (override) {
      if (override.Short_Name === "__DELETED__" || override.Content === "__DELETED__") return;
      merged.push({
        id,
        blockType: "purpose",
        key: override.Short_Name || b.key,
        defaultKey: b.key,
        text: override.Content || b.text,
        isBuiltin: true
      });
    } else {
      merged.push({
        id,
        blockType: "purpose",
        key: b.key,
        defaultKey: b.key,
        text: b.text,
        isBuiltin: true
      });
    }
  });

  cloudTemplates.forEach((t) => {
    if (
      t.Block_Type === "purpose" &&
      !String(t.Template_ID || "").startsWith("builtin_") &&
      t.Short_Name !== "__DELETED__"
    ) {
      merged.push({
        id: t.Template_ID,
        blockType: "purpose",
        key: t.Short_Name,
        defaultKey: t.Short_Name,
        text: t.Content,
        isBuiltin: false
      });
    }
  });
  return merged;
}

function getMergedMethodBlocks() {
  const cloudMap = new Map(cloudTemplates.map((t) => [t.Template_ID, t]));
  const mergeStage = (defaults, stageName, blockType) => {
    const out = [];
    defaults.forEach((m, idx) => {
      const id = `builtin_method_${stageName}_${idx}`;
      const override = cloudMap.get(id);
      if (override) {
        if (override.Short_Name === "__DELETED__" || override.Content === "__DELETED__") return;
        out.push({
          id,
          blockType,
          key: override.Short_Name || m.key,
          defaultKey: m.key,
          text: override.Content || m.text,
          isBuiltin: true
        });
      } else {
        out.push({
          id,
          blockType,
          key: m.key,
          defaultKey: m.key,
          text: m.text,
          isBuiltin: true
        });
      }
    });
    cloudTemplates.forEach((t) => {
      if (
        t.Block_Type === blockType &&
        !String(t.Template_ID || "").startsWith("builtin_") &&
        t.Short_Name !== "__DELETED__"
      ) {
        out.push({
          id: t.Template_ID,
          blockType,
          key: t.Short_Name,
          defaultKey: t.Short_Name,
          text: t.Content,
          isBuiltin: false
        });
      }
    });
    return out;
  };
  return {
    prep: mergeStage(METHOD_BLOCKS.prep, "prep", "method_prep"),
    exec: mergeStage(METHOD_BLOCKS.exec, "exec", "method_exec"),
    fb: mergeStage(METHOD_BLOCKS.fb, "fb", "method_fb")
  };
}

function getMergedTimelinePresets() {
  const cloudMap = new Map(cloudTemplates.map((t) => [t.Template_ID, t]));
  const out = [];
  TIMELINE_PRESETS.forEach((t) => {
    const id = `builtin_timeline_${t.id}`;
    const override = cloudMap.get(id);
    if (override) {
      if (override.Short_Name === "__DELETED__" || override.Content === "__DELETED__") return;
      out.push({
        id,
        rawId: t.id,
        blockType: "timeline",
        shortLabel: override.Short_Name || t.shortLabel,
        label: override.Short_Name || t.label,
        rows: parseTimelineRowsFromText(override.Content),
        isBuiltin: true
      });
    } else {
      out.push({
        id,
        rawId: t.id,
        blockType: "timeline",
        shortLabel: t.shortLabel,
        label: t.label,
        rows: t.rows,
        isBuiltin: true
      });
    }
  });
  cloudTemplates.forEach((t) => {
    if (
      t.Block_Type === "timeline" &&
      !String(t.Template_ID || "").startsWith("builtin_") &&
      t.Short_Name !== "__DELETED__"
    ) {
      out.push({
        id: t.Template_ID,
        rawId: t.Template_ID,
        blockType: "timeline",
        shortLabel: t.Short_Name,
        label: t.Short_Name,
        rows: parseTimelineRowsFromText(t.Content),
        isBuiltin: false
      });
    }
  });
  return out;
}

function inferLocationAndTransport(title, category) {
  const t = title || "";
  if (isIndoorCategory(category) && !/公園|戶外|健走|路跑|博物館|Outlet|老街/i.test(t)) {
    return {
      location: "奇美醫學中心樹林院區（台南市南區樹林街二段442號）",
      transport: "院內步行集合（無須搭乘外部交通工具）"
    };
  }
  if (/奇美博物館|埃及|法老/.test(t)) {
    return {
      location: "奇美博物館（台南市仁德區文華路二段66號）",
      transport: "大台南公車 紅3 / 紅4 或 臺鐵保安站轉乘接駁公車"
    };
  }
  if (/三井|Outlet/i.test(t)) {
    return {
      location: "MITSUI OUTLET PARK 台南（台南市歸仁區歸仁大道101號）",
      transport: "大台南公車 H31 / 紅3 或 臺鐵沙崙線"
    };
  }
  if (/美術館/.test(t)) {
    return {
      location: "臺南市美術館二館（台南市中西區忠義路二段1號）",
      transport: "大台南公車 1 路 / 2 路 / 6 路至美術館站"
    };
  }
  if (/安平|老街|古堡/.test(t)) {
    return {
      location: "安平老街與古堡園區（台南市安平區延平街）",
      transport: "大台南公車 2 路 / 99 路台灣好行"
    };
  }
  if (isMarketCategory(category)) {
    return {
      location: "奇美醫學中心樹林院區一樓大廳／社區市集廣場",
      transport: "院內集合步行（或大台南公車接駁）"
    };
  }
  return {
    location: `${t.slice(0, 12)}（台南市社區活動場域）`,
    transport: "大台南公車（使用愛心卡或零錢）"
  };
}

function readFormInputs() {
  const category = document.getElementById("inp-category").value || "社區適應與生活實境";
  const promoTemplate = document.getElementById("inp-promo-template")?.value || "ai_custom";
  const title = document.getElementById("inp-title").value.trim() || "社區適應活動";
  const inferred = inferLocationAndTransport(title, category);

  const rawLoc = document.getElementById("inp-location").value.trim();
  const rawTrans = document.getElementById("inp-transport").value.trim();
  const rawDate = document.getElementById("inp-date").value.trim();

  return {
    category,
    promoTemplate,
    title,
    date: formatROCDate(rawDate) || "115年12月20日",
    time: document.getElementById("inp-time").value.trim() || "13:00-16:30",
    location: rawLoc || inferred.location,
    locationWasBlank: !rawLoc,
    cost: document.getElementById("inp-cost").value.trim() || (isIndoorCategory(category) ? "免費參加" : "午餐自理、車資愛心卡"),
    transport: rawTrans || inferred.transport,
    transportWasBlank: !rawTrans,
    leader: document.getElementById("inp-leader").value.trim() || "李宜峰職能治療師",
    notes: document.getElementById("inp-notes").value.trim(),
    goals: Array.from(selectedGoals)
  };
}

function normalizeOpenQuestions(rawQuestions) {
  const prefixes = ["四、", "五、", "五-1、", "六、", "六-1、"];
  return (rawQuestions || []).map((q, idx) => {
    if (typeof q === "object" && q !== null && q.text) {
      return {
        id: q.id || `oq-${idx}`,
        type: q.type || "short",
        text: q.text,
        options: Array.isArray(q.options) ? q.options : []
      };
    }
    return {
      id: `oq-${idx}`,
      type: "short",
      text: String(q || `${prefixes[idx] || ""}請簡述您的想法：`),
      options: []
    };
  });
}

function buildPromoTemplateGameData(input) {
  const tpl = input.promoTemplate || "ai_custom";
  const dateObj = parseActivityDate(input.date);
  const wd = getWeekdayZh(dateObj);
  const shortLoc = (input.location || "").split("（")[0].split("(")[0].trim() || "活動場地";
  const goalsText = input.goals && input.goals.length > 0 ? input.goals.join("、") : "人際互動、社區適應、生活技能";
  const firstGoal = input.goals?.[0] || "人際互動";
  const secondGoal = input.goals?.[1] || "生活技能";

  const baseGame = {
    templateType: tpl,
    highlights: {
      date: `${input.date}（${wd}）`,
      meetingTime: (input.time || "13:00").split("-")[0] || "13:00",
      location: shortLoc,
      feature: `跟著治療師與夥伴一起參與「${input.title}」，輕鬆體驗${goalsText}！`
    },
    stage1Quiz: [
      {
        q: `本次「${input.title}」預定舉行的日期與時間是什麼時候呢？`,
        options: [`${input.date}（${wd}）${input.time}`, "凌晨 04:00 摸黑集合", "週三半夜 11:30"],
        answerIdx: 0,
        revealTitle: "📅 任務日期與時間解鎖",
        revealText: `沒錯！就是 ${input.date}（${wd}）${input.time}，請準時集合喔！`
      },
      {
        q: `這次活動地點在哪裡？主要練習哪些能力？`,
        options: ["搭火箭飛去月球", `${shortLoc}（練習：${firstGoal}、${secondGoal}）`, "騎單車環島 7 天"],
        answerIdx: 1,
        revealTitle: "📍 地點與挑戰目標解鎖",
        revealText: `答對了！我們將在「${shortLoc}」輕鬆練習${goalsText}！`
      },
      {
        q: `關於本次活動的費用與隨身準備，下列哪一項最正確？`,
        options: [`${input.cost}，並帶好手冊／愛心卡／開水`, "要帶十萬元現金在身上", "什麼都不用帶"],
        answerIdx: 0,
        revealTitle: "🎒 裝備與費用解鎖",
        revealText: `太棒了！費用說明：「${input.cost}」，帶齊物品就能開心出發！`
      }
    ],
    stage2Challenges: [
      {
        title: "情境挑戰 1：行前準備與預算模擬",
        scenario: `本次費用須知為「${input.cost}」，出發前檢查隨身包包時，哪一種準備最妥當？`,
        options: [
          { text: "確認身心障礙手冊、愛心卡或適量零錢已放進隨身包，並帶開水與藥物", isCorrect: true, feedback: "100 分！準備周全最安心！" },
          { text: "把全部存摺跟幾萬元現金拿在手上", isCorrect: false, feedback: "帶太多財物容易遺失，適量準備就好喔！" },
          { text: "不帶手冊也不帶愛心卡或零錢", isCorrect: false, feedback: "提醒搭公車需要愛心卡或零錢（車上不找零），先檢查好最安心！" }
        ]
      },
      {
        title: "情境挑戰 2：活動安全與身體覺察",
        scenario: "在活動過程中如果突然覺得頭暈、肚子不舒服或想上廁所，應該怎麼做？",
        options: [
          { text: "自己默默離開不告訴任何人", isCorrect: false, feedback: "千萬別擅自離隊喔！大家會找不到你而著急。" },
          { text: "馬上告訴旁邊的治療師或工作人員，請大家陪同休息或如廁", isCorrect: true, feedback: "完全正確！主動告知工作人員就能獲得即時照顧與安全陪伴！" },
          { text: "忍耐到回家都不說", isCorrect: false, feedback: "身體不舒服別硬撐，隨時告訴治療師就會協助你休息！" }
        ]
      }
    ],
    stage3Goals: [
      `在活動中主動練習「${firstGoal}」一次以上`,
      `挑戰自己完成「${secondGoal}」並與夥伴分享心得`,
      "全程留意自己體力與補水，遇到需要時主動向治療師表達"
    ]
  };

  if (tpl === "museum") {
    baseGame.flipCards = [
      { icon: "🏛️", clue: "展館地點與亮點", title: `${shortLoc} 導覽亮點`, detail: `本次前往「${shortLoc}」，跟著專業導覽與治療師看故事、吹冷氣輕鬆逛！` },
      { icon: "🎧", clue: "時間與集合情報", title: `${input.date}（${wd}）${input.time}`, detail: "請於門診大廳準時集合，隨身攜帶健保卡、身心障礙手冊與輕便水壺。" },
      { icon: "🎫", clue: "門票與交通提示", title: `${input.transport}`, detail: `費用說明：「${input.cost}」，進出展廳記得跟緊隊伍、輕聲細語欣賞展品。` }
    ];
    baseGame.bingoItems = [
      "進入展廳保持輕聲細語",
      "雙手不隨意觸摸展品",
      "拍照先確認是否禁用閃光燈",
      "找到 1 件最喜歡的展品",
      "中途記得喝水休息一下",
      "仔細聽導覽老師講 1 個故事",
      "跟 1 位夥伴分享你的參觀心得",
      "想去洗手間先告訴治療師",
      "快樂跟團體拍一張大合照"
    ];
    baseGame.stage3Goals = [
      "專心聽 1 個展覽故事並記下最有印象的展品名稱",
      "全程遵守展館禮儀（輕聲細語、不觸摸展品）",
      "主動和 1 位夥伴分享自己最喜歡的展覽亮點"
    ];
  } else if (tpl === "shopping") {
    baseGame.budgetLimit = 350;
    baseGame.menuItems = [
      { id: "m1", icon: "🍱", name: "元氣招牌簡餐／便當", price: 160, category: "主餐" },
      { id: "m2", icon: "🍜", name: "溫暖湯麵套餐", price: 140, category: "主餐" },
      { id: "m3", icon: "🥗", name: "輕食鮮蔬三明治", price: 95, category: "輕食" },
      { id: "m4", icon: "🧋", name: "無糖／微糖鮮奶茶", price: 65, category: "飲品" },
      { id: "m5", icon: "🍵", name: "冰涼無糖綠茶", price: 40, category: "飲品" },
      { id: "m6", icon: "🧁", name: "小點心伴手禮", price: 110, category: "點心" }
    ];
    baseGame.stage2Challenges = [
      {
        title: "突發情境 1：結帳發現店員找錯錢",
        scenario: "買 140 元的餐點並付了 500 元，店員只找回 260 元（少了 100 元），這時怎麼做最有禮貌又有效？",
        options: [
          { text: "站在櫃檯大吼大叫責罵店員", isCorrect: false, feedback: "保持冷靜與禮貌溝通，問題會更容易解決喔！" },
          { text: "拿著發票與零錢，禮貌地說：「不好意思，我剛付 500 元，好像少找 100 元，麻煩幫我確認一下。」", isCorrect: true, feedback: "太棒了！有禮貌又具體說明金額，店員會立刻幫你核對！" },
          { text: "算了不敢說，直接走掉", isCorrect: false, feedback: "維護自己的權益很重要，也可以請旁邊的治療師陪你一起確認！" }
        ]
      },
      {
        title: "突發情境 2：美食街找不到空位或同行夥伴",
        scenario: "端著餐點卻突然看不到同組夥伴坐哪一桌，該怎麼處理最安全？",
        options: [
          { text: "端著熱湯到處跑來跑去", isCorrect: false, feedback: "端熱食跑動很危險！先在原地或安全處看清楚再移動。" },
          { text: "先原地找明顯地標站定，或打電話／請工作人員協助聯繫治療師", isCorrect: true, feedback: "100 分！原地或找固定地標會合最安全！" },
          { text: "自己一個人走出賣場去馬路上找", isCorrect: false, feedback: "切勿擅自離開建築物或隊伍，治療師都會在約定區域留意大家！" }
        ]
      }
    ];
    baseGame.stage3Goals = [
      "在預設零用金預算內完成點餐與自己結帳核對找零",
      "練習向店員說「謝謝」並有禮貌地取餐",
      "看懂商場樓層圖或指標，順利找到洗手間與集合點"
    ];
  } else if (tpl === "transport") {
    baseGame.transportSteps = [
      { id: "t1", label: "① 檢查隨身物品：健保卡、身心障礙手冊、愛心卡、開水與防曬用品", correctOrder: 1 },
      { id: "t2", label: "② 於本院門診大廳集合清點人數，聆聽治療師行前安全叮嚀", correctOrder: 2 },
      { id: "t3", label: `③ 依序排隊搭乘「${input.transport}」，上下車記得刷愛心卡並扶好扶手`, correctOrder: 3 },
      { id: "t4", label: `④ 抵達「${shortLoc}」分組探索，每 30 分鐘記得主動補水休息`, correctOrder: 4 },
      { id: "t5", label: "⑤ 依約定時間回到集合點清點人數，安全返院並填寫回饋", correctOrder: 5 }
    ];
    baseGame.safetyChecklist = [
      "已準備遮陽帽／防曬乳／防蚊液",
      "已備妥個人隨身開水與定時補水提醒",
      "已確認愛心卡餘額（或備妥搭車零錢）",
      "已攜帶身分證、健保卡、身心障礙手冊與隨身藥物",
      "牢記原則：想上廁所或身體不適先告訴治療師，絕不脫隊"
    ];
    baseGame.stage3Goals = [
      "自己完成公車／捷運上下車刷卡並記住下車站名",
      "活動中每半小時主動喝水並留意自身體力",
      "全程配合團體節奏，與夥伴互相照應不脫隊"
    ];
  } else if (tpl === "festival") {
    baseGame.riddleCards = [
      { icon: "🏮", question: "節慶趣味題 1：團體活動「最怕忘記帶」的三樣小法寶是？", answer: "水壺、衛生紙、開心好心情（以及隨身藥物）！", funFact: "保持身心舒適，才能專心享受手作與互動喔！" },
      { icon: "🎨", question: `節慶趣味題 2：這次「${input.title}」什麼時候舉行？`, answer: `${input.date}（${wd}）${input.time}｜地點：${shortLoc}`, funFact: "於院內安全場域輕鬆進行，還能把成果帶回家或分享！" },
      { icon: "🤝", question: "節慶趣味題 3：如果手作步驟卡關了，最棒的做法是？", answer: "舉手請教治療師，或跟旁邊的夥伴互相幫忙！", funFact: "互助合作是團體裡最溫暖的風景！" }
    ];
    baseGame.toolPairs = [
      { step: "步驟 A：裁剪或整形材料", tool: "安全剪刀／造型模具" },
      { step: "步驟 B：固定與黏合作品", tool: "白膠／雙面膠／固定夾" },
      { step: "步驟 C：裝飾美化與寫祝福", tool: "彩色筆／裝飾貼紙" },
      { step: "步驟 D：清潔桌面與收納", tool: "抹布／工具收納籃" }
    ];
    baseGame.stage3Goals = [
      "專心完成屬於自己獨一無二的節慶／手作作品",
      "把成品或一句祝福的話分享給身邊的夥伴或家人",
      "體驗完畢主動幫忙整理桌面工具與環境"
    ];
  } else if (tpl === "charity") {
    baseGame.customerChallenges = [
      {
        title: "顧客應對情境 1：客人詢問商品特色",
        scenario: "有民眾停在義賣攤位前看著大家做的商品，略顯猶豫，這時如何開啟親切對話？",
        options: [
          { text: "低頭不看客人也不講話", isCorrect: false, feedback: "抬頭微笑就能給人好印象，不用緊張！" },
          { text: "微笑點頭說：「您好！歡迎參觀看看，這是我們職能治療團體用心製作的義賣品喔！」", isCorrect: true, feedback: "太讚了！親切自然又不給人壓力，最受歡迎！" },
          { text: "一直強迫客人一定要買三個", isCorrect: false, feedback: "自在介紹特色就好，讓客人輕鬆挑選最棒！" }
        ]
      },
      {
        title: "顧客應對情境 2：同時有兩位客人要結帳",
        scenario: "前面客人還在找零錢時，另一位客人也拿著東西想問價錢，怎麼應對最從容？",
        options: [
          { text: "慌張到兩邊都不理", isCorrect: false, feedback: "深呼吸慢慢來，一次處理一件事就好，也能隨時請旁邊夥伴支援！" },
          { text: "先向第二位客人微笑說：「請稍等一下喔，馬上為您服務！」或請同組夥伴先協助招呼", isCorrect: true, feedback: "滿分！懂得禮貌安撫客人又懂得團隊補位分工！" },
          { text: "叫第二位客人自己拿走不用給錢", isCorrect: false, feedback: "先請夥伴幫忙招呼或請客人稍候 10 秒鐘即可！" }
        ]
      }
    ];
    baseGame.cashChallenges = [
      { itemCost: 120, paidAmount: 500, changeAnswer: 380, options: [280, 380, 420], hint: "500 - 120 = 380 元（三張百元＋八十元）" },
      { itemCost: 65, paidAmount: 100, changeAnswer: 35, options: [25, 35, 45], hint: "100 - 65 = 35 元（三個十元＋一個五元）" }
    ];
    baseGame.serviceRoles = [
      "🌟 熱情迎賓小天使（負責微笑打招呼與發簡介）",
      "📣 親切商品介紹員（負責介紹作品由來與價錢）",
      "💰 細心收銀小幫手（負責點收金額與禮貌找零）",
      "🎁 精美包裝整理師（負責裝袋遞給客人與整理桌面）"
    ];
    baseGame.stage3Goals = baseGame.serviceRoles;
  }

  return baseGame;
}

function buildSmartTemplate(input) {
  const formattedDate = formatROCDate(input.date) || input.date;
  const dateObj = parseActivityDate(formattedDate);
  const wd = getWeekdayZh(dateObj);
  const shortLoc = input.location.split("（")[0].split("(")[0].trim();
  const normCat = normalizeClinicalCategory(input.category);
  const isIndoor = isIndoorCategory(input.category);
  const isMarket = isMarketCategory(input.category);
  const goalsText = input.goals && input.goals.length > 0 ? input.goals.join("、") : "人際互動、社區適應、生活技能";
  const firstGoal = input.goals?.[0] || "人際互動";
  const secondGoal = input.goals?.[1] || "生活技能";

  const hasUniform = /團服|團體服|制服/.test(input.notes);
  const uniformNote = hasUniform ? input.notes : "請穿著寬鬆舒適衣物與運動鞋（依團體規範穿著）";

  const purposeText = isIndoor
    ? `1. 結合「${goalsText}」等核心職能治療目標，透過「${input.title}」團體體驗提升日常參與動機。\n2. 增進同儕正向交流、合作分工與情緒紓壓，營造溫暖支持性的復元氛圍。\n3. 強化專注力、手部操作或活動步驟執行等實際生活功能。`
    : isMarket
      ? `1. 扣合「${goalsText}」等治療目標，透過「${input.title}」實作訓練攤位陳列、商品介紹與金錢找零計算能力。\n2. 提升與社會大眾及同儕互動之自信心與合宜社交禮儀。\n3. 練習團隊分工、物品整理與體耐力調節技巧。`
      : `1. 扣合「${goalsText}」等職能治療目標，透過「${input.title}」實地情境練習自主規劃與生活技能。\n2. 促進同儕團體合作與合宜社交互動技巧，增強社區適應自信心與疾病復元動機。\n3. 練習活動中之體耐力調節、自我生心理狀態監測與安全規範遵守。`;

  const methodText = isIndoor
    ? `1. 行前說明：由治療師說明「${input.title}」活動流程與分組任務。\n2. 團體體驗：於院內活動空間採分組合作進行操作與互動（扣合${firstGoal}與${secondGoal}）。\n3. 分享總結：活動後進行同儕作品欣賞、心得分享與填寫滿意度調查表。`
    : `1. 行前暖身：出發前由治療師進行 15 分鐘路線說明、安全規範與預算模擬練習。\n2. 分組實作：抵達${shortLoc}後採小組結伴探索，依序完成${firstGoal}、${secondGoal}等任務。\n3. 回饋總結：返院前安排休憩補水與同儕分享，引導學員覺察自我表現並填寫滿意度問卷。`;

  const presetMatrix = { ...(CATEGORY_MATRIX_PRESETS[normCat]?.matrix || CATEGORY_MATRIX_PRESETS["社區適應與生活實境"].matrix) };
  const timelinePreset =
    normCat === "體適能運動與競技賽事" ? TIMELINE_PRESETS[2].rows
      : normCat === "創作工藝與美感表達" ? TIMELINE_PRESETS[3].rows
        : normCat === "節慶同樂與大型團體" ? TIMELINE_PRESETS[4].rows
          : normCat === "復健訓練與公益市場" ? TIMELINE_PRESETS[5].rows
            : TIMELINE_PRESETS[0].rows;

  return {
    category: normCat,
    goals: input.goals,
    autoLocation: input.location,
    autoTransport: input.transport,
    plan: {
      groupName: normCat === "體適能運動與競技賽事"
        ? "體適能與動態生活功能團體"
        : normCat === "創作工藝與美感表達"
          ? "創作工藝與職能美感團體"
          : normCat === "節慶同樂與大型團體"
            ? "節慶同樂與團體社交團體"
            : isMarket
              ? "復健市集與工作社交訓練團體"
              : "社區適應與生活功能訓練團體",
      leaders: input.leader,
      dateTime: `${formattedDate}（${wd}）${input.time}`,
      location: shortLoc,
      topic: input.title,
      purpose: purposeText,
      matrix: presetMatrix,
      method: methodText,
      timeline: JSON.parse(JSON.stringify(timelinePreset)),
      observation: "活動觀察記錄或特殊表現：\n【出席狀況】應到 ___ 人，實到 ___ 人。\n（此欄位保留供下載 Word 後於院內電腦填寫個案表現，不在公開網頁儲存個資）\n\n",
      reflection: "檢討建議與回饋：\n1. 動線與時間掌控：\n2. 安全與突發狀況處理：\n3. 下次活動調整建議："
    },
    intent: {
      title: `${input.title} 意向書`,
      dateTime: `${input.date}（${wd}）${input.time}`,
      content: `辦理「${input.title}」，練習${goalsText}。`,
      cost: input.cost,
      transport: input.transport,
      itinerary: isIndoor
        ? `院內報到集合 ➔ 主題團體體驗與分組互動 ➔ 心得分享與滿意度填寫`
        : `準時集合出發 ➔ 搭乘${input.transport}前往${shortLoc} ➔ 社區探索與實作練習 ➔ 返院總結。${input.notes ? "（" + input.notes + "）" : ""}`,
      precautions: isIndoor ? DEFAULT_INDOOR_PRECAUTIONS : DEFAULT_INTENT_PRECAUTIONS
    },
    consent: {
      category: input.category,
      title: input.title,
      purpose: `本活動旨在協助學員透過「${input.title}」之團體體驗，練習「${goalsText}」，培養獨立生活功能、同儕友善互動與正向復元信心，在安全支持性的環境下提升日常參與感。`,
      time: `${input.date}（${wd}）${input.time}`,
      meetingPlace: "奇美醫學中心精神醫學部門診大廳（請提前 15 分鐘報到）",
      location: input.location,
      cost: input.cost,
      uniformNote: uniformNote,
      slipTitle: input.title
    },
    survey: (() => {
      const bank = CATEGORY_SURVEY_BANK[normCat] || CATEGORY_SURVEY_BANK["社區適應與生活實境"];
      return {
        greeting: `您好，感謝您參加職能治療師 ${formattedDate}(${wd})${input.time} 帶領的「${input.title}」活動，為幫助未來活動安排能更符合大家的需求，請您撥幾分鐘的時間給我們一些回饋與建議。`,
        importanceExample: bank.importanceExample,
        engagementExample: bank.engagementExample,
        resourceItems: [...bank.resourceItems],
        openQuestions: normalizeOpenQuestions(bank.openQuestions),
        benefitExamples: { ...bank.benefitExamples },
        festivalDeleted: false,
        enablePage3: false,
        festivalPrompt: "設想你是活動主辦者，關於下次的中秋節、端午節、聖誕節等室內活動，你會想到那些主題與活動內容：",
        festivalItems:
          "• 中　秋：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿\n" +
          "• 端　午：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿\n" +
          "• 聖誕節：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿"
      };
    })(),
    game: buildPromoTemplateGameData(input)
  };
}

// ============================================================================
// 3-B. Gemini Auto-Model Discovery
// ============================================================================
function pickBestGeminiModel(modelIds) {
  if (!Array.isArray(modelIds) || modelIds.length === 0) return "";
  const isLegacyOrNonText = (id) =>
    /embedding|aqa|imagen|veo|tts|native-audio|robotics|computer-use|gemini-1\.|gemini-2\.0|gemini-2\.5/i.test(id);
  const modernText = modelIds.filter((id) => /^gemini-/i.test(id) && !isLegacyOrNonText(id));
  const pool = modernText.length > 0 ? modernText : modelIds.filter((id) => /^gemini-/i.test(id));

  for (const pref of PREFERRED_GEMINI_MODELS) {
    const exact = pool.find((id) => id === pref);
    if (exact) return exact;
    const prefixed = pool.find((id) => id.startsWith(pref + "-"));
    if (prefixed) return prefixed;
  }

  const extractVer = (id) => {
    const m = id.match(/gemini-(\d+(?:\.\d+)?)/i);
    return m ? parseFloat(m[1]) : 0;
  };
  const hydrogenOrFlash = pool
    .filter((id) => /hydrogen|flash/i.test(id))
    .sort((a, b) => {
      const va = extractVer(a);
      const vb = extractVer(b);
      if (vb !== va) return vb - va;
      return (/hydrogen/i.test(b) ? 1 : 0) - (/hydrogen/i.test(a) ? 1 : 0);
    });
  return hydrogenOrFlash[0] || pool[0] || modelIds[0];
}

async function discoverGeminiModels(apiKey) {
  const key = (apiKey || "").trim();
  if (!key) throw new Error("請先輸入 Gemini API Key");

  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`無法取得可用模型清單 (${res.status})：${errText.slice(0, 120)}`);
  }

  const data = await res.json();
  const ids = (data.models || [])
    .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
    .map((m) => String(m.name || "").replace(/^models\//, ""))
    .filter(Boolean);

  if (ids.length === 0) {
    throw new Error("此 API Key 帳號目前沒有支援 generateContent 的模型");
  }
  return { best: pickBestGeminiModel(ids), models: ids };
}

function populateGeminiModelSelect(models, currentSelection, resolvedBest) {
  const sel = document.getElementById("cfg-gemini-model");
  if (!sel) return;
  const uniqueModels = Array.from(new Set([...(models || []), ...PREFERRED_GEMINI_MODELS]));
  const autoLabel = resolvedBest
    ? `⚡ 自動極速選模（目前鎖定：${resolvedBest}）`
    : "⚡ 自動極速選模（gemini-3.8-flash ➔ 3.6-flash ➔ 3.5-flash-lite）";

  sel.innerHTML =
    `<option value="auto">${autoLabel}</option>` +
    uniqueModels.map((m) => `<option value="${m}">${m}</option>`).join("");

  sel.value = currentSelection && (currentSelection === "auto" || uniqueModels.includes(currentSelection))
    ? currentSelection
    : "auto";
}

async function resolveActiveGeminiModel(forceRefresh = false) {
  const mode = settings.geminiModel || "auto";
  if (mode !== "auto") return mode;
  if (!forceRefresh && settings.resolvedGeminiModel) return settings.resolvedGeminiModel;
  const { best, models } = await discoverGeminiModels(settings.geminiKey);
  saveSettings({ ...settings, availableGeminiModels: models, resolvedGeminiModel: best });
  return best;
}

function setGenerateProgress(pct, msg) {
  const wrap = document.getElementById("generate-progress-wrap");
  const bar = document.getElementById("generate-progress-bar");
  const statusEl = document.getElementById("generate-status");
  if (wrap && bar) {
    if (pct > 0 && pct <= 100) {
      wrap.classList.remove("hidden");
      bar.style.width = `${pct}%`;
    } else {
      wrap.classList.add("hidden");
      bar.style.width = "0%";
    }
  }
  if (statusEl && msg !== undefined) statusEl.textContent = msg;
}

async function generateWithGemini(input) {
  setGenerateProgress(22, "⏳ [1/3] 正在鎖定極速 Gemini Flash 模型…");
  const modelId = await resolveActiveGeminiModel(false);
  setGenerateProgress(48, `⚡ [2/3] 正在呼叫極速模型（${modelId}）生成五合一企劃（預計 5–10 秒）…`);

  const dateObj = parseActivityDate(input.date);
  const wd = getWeekdayZh(dateObj);
  const goalsListStr = input.goals.length > 0 ? input.goals.join("、") : "人際互動、社區適應、生活技能";
  const isIndoor = isIndoorCategory(input.category);

  // 精簡高效的系統提示詞，大幅縮短首字延遲與生成時間
  const prompt = `你是奇美醫院精神部職能治療師，請用繁體中文、去汙名化專業語氣快速輸出「五合一活動 JSON」（無 markdown）：
類型:${input.category} | 主題:${input.title} | 日期:${input.date}(${wd}) ${input.time}
地點:${input.locationWasBlank ? "留白請補全台南精準地址" : input.location}
費用:${input.cost} | 交通:${input.transportWasBlank ? "留白請補全台南公車路線" : input.transport}
治療目標:${goalsListStr} | 帶領者:${input.leader} | 備註:${input.notes || "無"}

規定:
- 目的與進行方式必須以 "1. ...\\n2. ...\\n3. ..." 條列並扣合上述治療目標。
- 問卷資源自評(5題)、開放問答(5題)及助益舉例須扣合上述目標。
- 回傳 JSON：
{
  "category": "${input.category}",
  "autoLocation": "完整地點與地址",
  "autoTransport": "完整交通方式",
  "plan": {
    "groupName": "團體名稱",
    "leaders": "${input.leader}",
    "dateTime": "${input.date}（${wd}）${input.time}",
    "location": "精簡地點",
    "topic": "${input.title}",
    "purpose": "1. ...\\n2. ...\\n3. ...",
    "matrix": { "主動性":"低-中","體力":"中","注意力":"中","粗動作":"低-中","精細動作":"低","知覺動作":"中","認知":"中-高","人際互動":"中-高" },
    "method": "1. ...\\n2. ...\\n3. ...",
    "timeline": [{ "minutes":"20分","stage":"階段","steps":"步驟" }]
  },
  "intent": {
    "title": "${input.title} 意向書",
    "dateTime": "${input.date}（${wd}）${input.time}",
    "content": "40字內簡介",
    "cost": "${input.cost}",
    "transport": "交通方式",
    "itinerary": "50字內簡要行程",
    "precautions": "${isIndoor ? DEFAULT_INDOOR_PRECAUTIONS : DEFAULT_INTENT_PRECAUTIONS}"
  },
  "consent": {
    "category": "${input.category}",
    "title": "${input.title}",
    "purpose": "70-100字正向復元目的",
    "time": "${input.date}（${wd}）${input.time}",
    "meetingPlace": "奇美醫學中心精神醫學部門診大廳（請提前 15 分鐘報到）",
    "location": "完整地址",
    "cost": "${input.cost}",
    "uniformNote": "依備註或穿著寬鬆衣物與運動鞋",
    "slipTitle": "${input.title}"
  },
  "survey": {
    "greeting": "您好，感謝您參加職能治療師 ${input.date}(${wd})${input.time} 帶領的「${input.title}」活動，為幫助未來活動安排能更符合大家的需求，請您撥幾分鐘的時間給我們一些回饋與建議。",
    "importanceExample": "（例：...）",
    "engagementExample": "（例：...）",
    "resourceItems": ["5句能力自評"],
    "openQuestions": ["四、...", "五、...", "五-1、...", "六、...", "六-1、請寫下一位今天陪你一起參與活動的夥伴名字（或代號），並稱讚他一個優點："],
    "benefitExamples": { "cognitive":"（例：...）","lifeSkill":"（例：...）","leisure":"（例：...）","social":"（例：...）" }
  },
  "game": {
    "highlights": { "date":"${input.date}（${wd}）","meetingTime":"${input.time.split("-")[0] || input.time}","location":"地點","feature":"40字內亮點" },
    "stage1Quiz": [{ "q":"題目","options":["A","B","C"],"answerIdx":0,"revealTitle":"標題","revealText":"揭曉" }],
    "stage2Challenges": [{ "title":"標題","scenario":"情境","options":[{"text":"A","isCorrect":true,"feedback":"鼓勵"},{"text":"B","isCorrect":false,"feedback":"提醒"},{"text":"C","isCorrect":false,"feedback":"提醒"}] }],
    "stage3Goals": ["目標1","目標2","目標3"]
  }
}`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(settings.geminiKey)}`;
  const callApi = async (useThinkingBudget) => {
    const genCfg = { responseMimeType: "application/json", temperature: 0.55 };
    if (useThinkingBudget) genCfg.thinkingConfig = { thinkingBudget: 0 };
    return fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: genCfg
      })
    });
  };

  let res = await callApi(true);
  if (res.status === 400) {
    const errPreview = await res.clone().text();
    if (/thinkingConfig|thinking_budget/i.test(errPreview)) {
      res = await callApi(false);
    }
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API 錯誤 (${modelId} / ${res.status})：${errText.slice(0, 140)}`);
  }

  setGenerateProgress(84, "⚡ [3/3] 解析企劃內容並同步更新四份 A4 預覽…");
  const json = await res.json();
  const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error("Gemini 未回傳有效內容");
  const parsed = JSON.parse(rawText);

  if (parsed.survey) {
    parsed.survey.openQuestions = normalizeOpenQuestions(parsed.survey.openQuestions);
    parsed.survey.festivalDeleted = false;
    parsed.survey.enablePage3 = false;
    parsed.survey.festivalPrompt = parsed.survey.festivalPrompt || "設想你是活動主辦者，關於下次的中秋節、端午節、聖誕節等室內活動，你會想到那些主題與活動內容：";
    parsed.survey.festivalItems = parsed.survey.festivalItems ||
      "• 中　秋：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿\n" +
      "• 端　午：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿\n" +
      "• 聖誕節：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿";
  }

  // 依所選互動網頁模板整合遊戲關卡設定
  const tplInput = {
    ...input,
    location: parsed.autoLocation || input.location,
    transport: parsed.autoTransport || input.transport
  };
  const tplGame = buildPromoTemplateGameData(tplInput);
  if ((input.promoTemplate || "ai_custom") === "ai_custom") {
    parsed.game = {
      ...tplGame,
      ...(parsed.game || {}),
      templateType: "ai_custom"
    };
  } else {
    parsed.game = {
      ...tplGame,
      highlights: parsed.game?.highlights || tplGame.highlights,
      templateType: input.promoTemplate
    };
  }
  return parsed;
}

// ============================================================================
// 4. 畫面渲染（4 份 A4 ＋ 動態滿意度問答編輯器 ＋ 雙向同步）
// ============================================================================
function getPromoUrl(activityId) {
  const url = new URL(`promo.html?id=${encodeURIComponent(activityId)}`, window.location.href);
  if (settings.gasUrl) {
    url.searchParams.set("gas", settings.gasUrl);
  }
  return url.href;
}

function renderQRCode(promoUrl) {
  const el = document.getElementById("intent-qrcode");
  el.innerHTML = "";
  if (typeof QRCode === "function") {
    new QRCode(el, {
      text: promoUrl,
      width: 102,
      height: 102,
      colorDark: "#000000",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.M
    });
  }
}

function setNestedValue(obj, path, val) {
  const parts = path.split(".");
  let ref = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!ref[parts[i]]) ref[parts[i]] = {};
    ref = ref[parts[i]];
  }
  ref[parts[parts.length - 1]] = val;
}

function getNestedValue(obj, path) {
  return path.split(".").reduce((acc, p) => (acc && acc[p] !== undefined ? acc[p] : ""), obj);
}

function renderConsentNotices(ai) {
  const isIndoor = isIndoorCategory(ai.consent?.category || ai.category);
  document.getElementById("consent-header-sub").textContent = isIndoor
    ? "奇美醫學中心精神醫學部職能治療活動"
    : "奇美醫學中心精神醫學部職能治療外出活動";
  document.getElementById("consent-notices-heading").textContent = isIndoor
    ? "【院內活動安全與注意事項（請詳閱）】"
    : "【外出活動安全與注意事項（請詳閱）】";
  document.getElementById("consent-slip-heading").textContent = isIndoor
    ? "院內活動家屬同意書"
    : "外出活動家屬同意書";

  const dismissalWrap = document.getElementById("consent-dismissal-wrap");
  if (isIndoor) {
    dismissalWrap.classList.add("hidden");
  } else {
    dismissalWrap.classList.remove("hidden");
  }

  const uniformNote = ai.consent?.uniformNote || "依團體服規定穿著";
  const items = isIndoor
    ? [
        `1. 若有不可抗拒之原因而無法出席者，請於當天上班時間 08：00 電話通知 TEL：<strong style="text-decoration:underline;">06-2228116 轉 58211/58212</strong> 醫院工作人員。`,
        `2. 活動過程中<strong style="text-decoration:underline;">治療師和學員需隨時監控個人生、心理變化(本身慢性疾病、情緒反應等)</strong>，同時需遵守團體規範和治療師的指示。`,
        `3. 活動過程中應遵守工作人員指示，<strong style="text-decoration:underline;">不可擅自離場</strong>，欲離開活動室請先告知。`,
        `4. 活動結束後若有其他安排，<strong style="text-decoration:underline;">請自行告知家屬個人動向</strong>。`,
        `5. 請穿著<strong style="text-decoration:underline;">寬鬆、舒適</strong>的衣物並穿著<strong style="text-decoration:underline;">平底鞋／運動鞋</strong>以便於活動（${uniformNote}）。`,
        `6. 請隨身攜帶衛生紙、個人水壺與必備隨身藥物。`,
        `7. 活動期間若有任何身體不適者應<strong style="text-decoration:underline;">主動</strong>告知工作人員。`,
        `8. 本活動於院內安全場域進行，若有任何<strong style="text-decoration:underline;">醫護問題，治療師會立即協助處置或聯繫醫療團隊</strong>。`
      ]
    : [
        `1. 當天逾時不候，若有不可抗拒之原因而無法出席者，請於當天上班時間 08：00 電話通知 TEL：<strong style="text-decoration:underline;">06-2228116 轉 58211/58212</strong> 醫院工作人員。`,
        `2. 訓練過程中<strong style="text-decoration:underline;">治療師和學員需隨時監控個人生、心理變化(本身慢性疾病、情緒反應等)</strong>，同時需遵守團體規範和治療師的指示以維護自身安全。`,
        `3. 活動過程中應遵守大會規定和工作人員指示，<strong style="text-decoration:underline;">不可擅自離隊，切勿脫隊</strong>，欲離開團體請先告知。`,
        `4. 活動結束後若有其他事情，<strong style="text-decoration:underline;">請自行告知家屬個人動向</strong>。`,
        `5. 請自備<strong style="text-decoration:underline;">遮陽帽、防蚊液</strong>等防曬、防蚊措施，請穿著<strong style="text-decoration:underline;">寬鬆、排汗</strong>的衣物並穿著<strong style="text-decoration:underline;">運動鞋</strong>以便於行動（${uniformNote}）。`,
        `6. 隨身裝備應<strong style="text-decoration:underline;">簡單、方便</strong>，僅攜帶貴重和隨身物品，如：身分證、健保卡、身心障礙手冊(或重大傷病卡)、衛生紙、隨身藥物、零錢、輕便雨衣等。`,
        `7. 若有中暑前兆或身體不適者應<strong style="text-decoration:underline;">主動</strong>告知工作人員。`,
        `8. 現場備有醫護及警消人員，並已投保公共意外險，故若有任何<strong style="text-decoration:underline;">醫護問題，治療師會協助送至緊急救護站和後送</strong>。`
      ];

  document.getElementById("consent-notices-list").innerHTML = items
    .map((html) => `<p style="margin:0;">${html}</p>`)
    .join("");
}

function escapeHtmlText(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function splitNumberedListLines(text) {
  let raw = String(text || "").trim();
  if (!raw) return [];
  raw = raw.replace(/([^\n\d])(?=(?:[2-9]|1[0-9])\.(?!\d)\s*)/g, "$1\n");
  return raw.split(/\n+/).map((l) => l.trim()).filter(Boolean);
}

function renderNumberedListIntoCell(el, text) {
  const lines = splitNumberedListLines(text);
  if (lines.length === 0) {
    el.innerHTML = "<p></p>";
    return;
  }
  el.innerHTML = lines.map((line) => `<p>${escapeHtmlText(line)}</p>`).join("");
}

function applySurveyPageModeUI() {
  const enablePage3 = Boolean(currentActivity?.AI_JSON?.survey?.enablePage3);
  const toggleEl = document.getElementById("survey-page3-toggle");
  const badgeEl = document.getElementById("survey-page-mode-badge");
  const dividerEl = document.getElementById("survey-page3-divider");
  const surveySheet = document.getElementById("sheet-survey-p1");
  const openCount = currentActivity?.AI_JSON?.survey?.openQuestions?.length || 0;

  if (toggleEl) toggleEl.checked = enablePage3;
  if (dividerEl) dividerEl.classList.toggle("hidden", !enablePage3);
  if (badgeEl) {
    badgeEl.textContent = enablePage3 ? "目前：3 頁圖文評量擴充模式" : "目前：標準雙面 2 頁模式";
    badgeEl.className = enablePage3
      ? "px-3 py-1 rounded-full bg-[#FEF3C7] border border-[#F59E0B] text-xs font-black text-[#92400E]"
      : "px-3 py-1 rounded-full bg-white border border-[#88C2C8] text-xs font-black text-[#0F766E]";
  }
  if (surveySheet) {
    surveySheet.classList.toggle("survey-page3-mode", enablePage3);
    surveySheet.classList.toggle("survey-compact", !enablePage3 && openCount > 5);
  }
}

function renderSurveyOpenQuestions() {
  const openWrap = document.getElementById("survey-open-questions");
  const openQs = normalizeOpenQuestions(currentActivity.AI_JSON.survey?.openQuestions || []);
  currentActivity.AI_JSON.survey.openQuestions = openQs;
  const enablePage3 = Boolean(currentActivity.AI_JSON.survey?.enablePage3);

  applySurveyPageModeUI();

  openWrap.innerHTML = openQs
    .map((q, idx) => {
      let bodyHtml = "";
      if (q.type === "single") {
        const opts = q.options.length > 0 ? q.options : ["選項一", "選項二", "選項三", "選項四"];
        bodyHtml = `<div style="display:flex; flex-wrap:wrap; gap:14px; margin-top:3px;">` +
          opts.map((o, oi) => `<span contenteditable="true" data-oq-opt="${idx}-${oi}">○ ${o}</span>`).join("") +
          `</div>`;
      } else if (q.type === "multi") {
        const opts = q.options.length > 0 ? q.options : ["選項一", "選項二", "選項三", "選項四"];
        bodyHtml = `<div style="display:flex; flex-wrap:wrap; gap:14px; margin-top:3px;">` +
          opts.map((o, oi) => `<span contenteditable="true" data-oq-opt="${idx}-${oi}">□ ${o}</span>`).join("") +
          `</div>`;
      } else if (q.type === "media") {
        const boxW = enablePage3 ? "220px" : "120px";
        const boxH = enablePage3 ? "115px" : "58px";
        bodyHtml = `
          <div style="display:flex; gap:12px; align-items:center; margin-top:6px;">
            <div style="width:${boxW}; height:${boxH}; border:1.5px dashed #000; display:flex; align-items:center; justify-content:center; font-size:11pt; flex-shrink:0;">預留圖文評量圖片框</div>
            <div style="flex:1; display:flex; flex-direction:column; gap:18px;">
              <div style="border-bottom:1px solid #000; height:24px;"></div>
              ${enablePage3 ? '<div style="border-bottom:1px solid #000; height:24px;"></div>' : ""}
            </div>
          </div>`;
      } else {
        bodyHtml = `<div style="border-bottom:1px solid #000; height:22px; margin-top:2px;"></div>`;
      }

      return `
        <div style="padding-bottom:4px; position:relative;">
          <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:6px;">
            <div contenteditable="true" data-open-idx="${idx}" style="flex:1; font-weight:normal;">${q.text}</div>
            <div class="no-print" style="display:flex; gap:3px; flex-shrink:0; font-family:sans-serif;">
              <button type="button" onclick="moveSurveyQ(${idx}, -1)" class="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs cursor-pointer" title="上移">↑</button>
              <button type="button" onclick="moveSurveyQ(${idx}, 1)" class="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs cursor-pointer" title="下移">↓</button>
              <button type="button" onclick="deleteSurveyQ(${idx})" class="px-1.5 py-0.5 rounded bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs cursor-pointer" title="刪除">×</button>
            </div>
          </div>
          ${bodyHtml}
        </div>
      `;
    })
    .join("");
}

window.moveSurveyQ = function (idx, delta) {
  harvestDomEdits();
  const arr = currentActivity.AI_JSON.survey.openQuestions;
  const target = idx + delta;
  if (target < 0 || target >= arr.length) return;
  [arr[idx], arr[target]] = [arr[target], arr[idx]];
  renderSurveyOpenQuestions();
};

window.deleteSurveyQ = function (idx) {
  harvestDomEdits();
  currentActivity.AI_JSON.survey.openQuestions.splice(idx, 1);
  renderSurveyOpenQuestions();
};

function renderActivityPreview(activityObj) {
  currentActivity = activityObj;
  const ai = activityObj.AI_JSON;
  if (ai.survey) {
    ai.survey.openQuestions = normalizeOpenQuestions(ai.survey.openQuestions);
  }
  const promoUrl = getPromoUrl(activityObj.Activity_ID);

  document.getElementById("display-activity-id").textContent = activityObj.Activity_ID;
  document.getElementById("display-promo-url").textContent = promoUrl;
  const navPromoEl = document.getElementById("nav-promo-link");
  if (navPromoEl) navPromoEl.href = promoUrl;

  document.querySelectorAll("[data-bind]").forEach((el) => {
    const key = el.getAttribute("data-bind");
    const val = getNestedValue(ai, key);
    const textVal = val !== undefined && val !== null ? String(val) : "";
    if (key === "plan.purpose" || key === "plan.method" || key === "consent.purpose") {
      renderNumberedListIntoCell(el, textVal);
    } else {
      el.innerText = textVal;
    }
  });

  // 頁籤 1：參與要求 2×4 矩陣
  const matrixGrid = document.getElementById("plan-matrix-grid");
  const matrix = ai.plan?.matrix || {};
  const renderMatrixRow = (dims) =>
    `<tr>${dims
      .map((dim) => {
        const lvl = matrix[dim] || "低-中";
        return `
          <td style="width:25%; text-align:center; padding:3px 4px; cursor:pointer;" class="matrix-cell" data-dim="${dim}" data-level="${lvl}" title="點擊切換等級">
            <div style="font-weight:bold; font-size:12.5pt; line-height:1.25;">${dim}</div>
            <div class="matrix-val" style="font-size:12.5pt; line-height:1.25; margin-top:2px;">${lvl}</div>
          </td>
        `;
      })
      .join("")}</tr>`;
  matrixGrid.innerHTML = renderMatrixRow(MATRIX_DIMENSIONS.slice(0, 4)) + renderMatrixRow(MATRIX_DIMENSIONS.slice(4, 8));

  matrixGrid.querySelectorAll(".matrix-cell").forEach((cell) => {
    cell.addEventListener("click", () => {
      const order = ["低", "低-中", "中", "中-高", "高"];
      const cur = cell.getAttribute("data-level") || "低-中";
      const next = order[(order.indexOf(cur) + 1) % order.length];
      cell.setAttribute("data-level", next);
      cell.querySelector(".matrix-val").textContent = next;
      const dim = cell.getAttribute("data-dim");
      if (!currentActivity.AI_JSON.plan.matrix) currentActivity.AI_JSON.plan.matrix = {};
      currentActivity.AI_JSON.plan.matrix[dim] = next;
    });
  });

  // 頁籤 1：流程表
  const timelineBody = document.getElementById("plan-timeline-body");
  timelineBody.innerHTML = (ai.plan?.timeline || [])
    .map(
      (row, idx) => `
      <tr>
        <td style="text-align:center; font-weight:bold;" contenteditable="true" data-tl-idx="${idx}" data-tl-field="minutes">${row.minutes || ""}</td>
        <td style="font-weight:bold;" contenteditable="true" data-tl-idx="${idx}" data-tl-field="stage">${row.stage || ""}</td>
        <td contenteditable="true" data-tl-idx="${idx}" data-tl-field="steps">${row.steps || ""}</td>
      </tr>
    `
    )
    .join("");

  // 頁籤 2：20 格精簡報名表
  const signRows = document.getElementById("intent-sign-rows");
  let rowsHtml = "";
  for (let i = 1; i <= 10; i++) {
    rowsHtml += `
      <tr style="height: 1.2cm;">
        <td style="text-align:center; font-weight:bold;">${i}</td>
        <td></td>
        <td style="text-align:center; font-weight:bold;">${i + 10}</td>
        <td></td>
      </tr>
    `;
  }
  signRows.innerHTML = rowsHtml;
  renderQRCode(promoUrl);

  // 頁籤 3：家屬同意書條列注意事項與解散條款
  renderConsentNotices(ai);

  // 頁籤 4：社會資源運用表 + 動態問答 + 節慶許願池狀態
  const resBody = document.getElementById("survey-resource-body");
  resBody.innerHTML = (ai.survey?.resourceItems || [])
    .map(
      (txt, idx) => `
      <tr>
        <td contenteditable="true" data-res-idx="${idx}">${idx + 1}. ${txt}</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
      </tr>
    `
    )
    .join("");

  renderSurveyOpenQuestions();

  const ex = ai.survey?.benefitExamples || {};
  const satRows = [
    "1. 精神症狀改善助益",
    `2. 認知層面改善助益${ex.cognitive || ""}`,
    `3. 家事／生活處理技巧助益${ex.lifeSkill || ""}`,
    `4. 休閒安排助益${ex.leisure || ""}`,
    `5. 社交互動助益${ex.social || ""}`,
    "6. 本活動氛圍和內容豐富度",
    "7. 本活動地點和時間安排",
    "8. 本活動帶領者的滿意度",
    "9. 本活動整體活動流暢度"
  ];
  document.getElementById("survey-satisfaction-body").innerHTML = satRows
    .map(
      (txt, idx) => `
      <tr>
        <td contenteditable="true" data-sat-idx="${idx}">${txt}</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
      </tr>
    `
    )
    .join("");

  const festDeleted = Boolean(ai.survey?.festivalDeleted);
  document.getElementById("survey-festival-box").classList.toggle("hidden", festDeleted);
  document.getElementById("survey-festival-restore-bar").classList.toggle("hidden", !festDeleted);

  renderChecklist(activityObj.Activity_ID, activityObj.Date);
}

function harvestDomEdits() {
  if (!currentActivity) return;
  const ai = currentActivity.AI_JSON;

  document.querySelectorAll("[data-bind]").forEach((el) => {
    const key = el.getAttribute("data-bind");
    const rawVal = el.innerText.trim();
    const cleanedVal = (key === "plan.purpose" || key === "plan.method" || key === "consent.purpose")
      ? splitNumberedListLines(rawVal).join("\n")
      : rawVal;
    setNestedValue(ai, key, cleanedVal);
  });

  document.querySelectorAll("[data-tl-idx]").forEach((el) => {
    const idx = parseInt(el.getAttribute("data-tl-idx"), 10);
    const field = el.getAttribute("data-tl-field");
    if (ai.plan?.timeline?.[idx]) {
      ai.plan.timeline[idx][field] = el.innerText.trim();
    }
  });

  document.querySelectorAll("[data-res-idx]").forEach((el) => {
    const idx = parseInt(el.getAttribute("data-res-idx"), 10);
    const cleaned = el.innerText.trim().replace(/^\d+\.\s*/, "");
    if (ai.survey?.resourceItems) ai.survey.resourceItems[idx] = cleaned;
  });

  document.querySelectorAll("[data-open-idx]").forEach((el) => {
    const idx = parseInt(el.getAttribute("data-open-idx"), 10);
    if (ai.survey?.openQuestions?.[idx]) {
      ai.survey.openQuestions[idx].text = el.innerText.trim();
    }
  });

  document.querySelectorAll("[data-oq-opt]").forEach((el) => {
    const [qIdxStr, oIdxStr] = el.getAttribute("data-oq-opt").split("-");
    const qIdx = parseInt(qIdxStr, 10);
    const oIdx = parseInt(oIdxStr, 10);
    if (ai.survey?.openQuestions?.[qIdx]?.options) {
      ai.survey.openQuestions[qIdx].options[oIdx] = el.innerText.trim().replace(/^[○□]\s*/, "");
    }
  });

  currentActivity.Title = ai.plan?.topic || currentActivity.Title;
  currentActivity.Location = ai.consent?.location || currentActivity.Location;
  upsertCache(currentActivity);
}

// ============================================================================
// 5. 活動總覽大廳（橫向 3 欄正方形卡片網格）＋ GAS 雲端同步
// ============================================================================
const OFFLINE_REGISTRY_FALLBACK = [
  {
    id: "2026-12-chimei-pharaoh",
    title: "奇美博物館《埃及之王：法老》行前暖身",
    path: "events/2026-12-chimei-pharaoh/index.html",
    date: "2026-12",
    location: "奇美博物館 1F 特展廳",
    category: "大型特展暖身"
  }
];

async function loadRegistry() {
  try {
    const res = await fetch("registry.json", { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    registryEvents = Array.isArray(data) ? data : (data.events || []);
  } catch (e) {
    registryEvents = OFFLINE_REGISTRY_FALLBACK;
  }
  renderLobbyCards();
}

function getCardThemeBanner(title, category) {
  const txt = `${title || ""} ${category || ""}`;
  if (/博物館|展|法老|藝術/.test(txt)) {
    return {
      c1: "#F5EFE6",
      c2: "#E6D7B9",
      icon: "🏛️",
      sublabel: "藝文特展導覽",
      textColor: "#6B532B"
    };
  }
  if (/Outlet|購物|餐|吃|市集/i.test(txt)) {
    return {
      c1: "#F9EBEA",
      c2: "#F2D7D5",
      icon: "🛍️",
      sublabel: "社區消費實戰",
      textColor: "#7A3E3B"
    };
  }
  if (/公車|火車|公園|踏青|健行/.test(txt)) {
    return {
      c1: "#E8F3EE",
      c2: "#CFE5DC",
      icon: "🚌",
      sublabel: "大眾運輸探索",
      textColor: "#245744"
    };
  }
  if (/柚子|中秋|節|手作|義賣|燈籠/.test(txt)) {
    return {
      c1: "#FDF2E9",
      c2: "#F8DFC8",
      icon: "🏮",
      sublabel: "節慶復健手作",
      textColor: "#844D1B"
    };
  }
  return {
    c1: "#E6F4F1",
    c2: "#BCE3DA",
    icon: "📋",
    sublabel: "職能治療團體",
    textColor: "#14535B"
  };
}

function renderLobbyCards() {
  const grid = document.getElementById("lobby-cards-grid");
  if (!grid) return;
  const kw = (document.getElementById("lobby-search-input")?.value || "").trim().toLowerCase();

  const cards = [];

  // 1) 加入 GAS / 本機已建立的正式活動（僅顯示真實雲端資料，隱藏未儲存的空白草稿佔位卡）
  cachedActivities.forEach((act) => {
    const title = String(act.Title || "").trim();
    if (!title || act.Status === "空白草稿" || /新活動企劃草稿|尚未建立/.test(title)) {
      return;
    }
    cards.push({
      kind: "gas",
      id: act.Activity_ID,
      title,
      date: formatROCDate(act.Date) || "-",
      category: normalizeClinicalCategory(act.AI_JSON?.category || "社區適應與生活實境"),
      status: act.Status || "籌備中",
      regCount: Number(act.Registration_Count || (act.Registrations ? act.Registrations.length : 0)),
      promoHref: getPromoUrl(act.Activity_ID),
      actObj: act
    });
  });

  const filtered = cards.filter((c) => {
    if (!kw) return true;
    return `${c.title} ${c.date} ${c.category} ${c.id}`.toLowerCase().includes(kw);
  });

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="col-span-full glass-card rounded-3xl p-10 text-center text-lg font-bold text-[#476268]">目前尚無活動或找不到符合關鍵字的紀錄，請點擊右上角「＋ 新增／編輯活動」建立第一筆企劃！</div>`;
    return;
  }

  grid.innerHTML = filtered
    .map((c, idx) => {
      const banner = getCardThemeBanner(c.title, c.category);
      return `
      <article class="glass-card rounded-3xl lobby-square-card border-2 border-white/95 hover:border-[#0D9488] transition shadow-md" style="padding: 0; overflow: hidden;">
        <!-- 智慧主題視覺橫幅（純行內樣式確保 100% 呈現漸層且緊貼頂部左右圓角） -->
        <div style="height: 88px; width: 100%; display: flex; align-items: center; justify-content: space-between; padding: 0 20px; border-bottom: 1px solid rgba(0,0,0,0.06); background: linear-gradient(135deg, ${banner.c1} 0%, ${banner.c2} 100%); box-sizing: border-box; flex-shrink: 0;">
          <div style="display: flex; align-items: center; gap: 12px; min-width: 0;">
            <span style="width: 48px; height: 48px; border-radius: 14px; background: rgba(255,255,255,0.85); box-shadow: 0 2px 6px rgba(0,0,0,0.06); display: flex; align-items: center; justify-content: center; font-size: 28px; flex-shrink: 0;" aria-hidden="true">${banner.icon}</span>
            <div style="min-width: 0;">
              <p style="margin: 0; font-size: 13px; font-weight: 900; color: ${banner.textColor}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${banner.sublabel}</p>
              <p style="margin: 2px 0 0 0; font-size: 12px; font-weight: 700; opacity: 0.85; color: ${banner.textColor}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${c.category}</p>
            </div>
          </div>
          <span class="px-2.5 py-1 rounded-full shrink-0 ${c.status === "已結案" ? "bg-emerald-100 text-emerald-800" : "bg-white/90 text-[#92400E]"} font-black text-xs shadow-sm">${c.status}</span>
        </div>

        <div class="p-5 flex-1 flex flex-col justify-between gap-3">
          <div class="space-y-2">
            <p class="text-sm font-bold text-[#2A6F77] flex items-center gap-1.5">
              <span>📅 ${c.date}</span>
              ${c.regCount !== null ? `<span>｜👥 ${c.regCount} 人報名</span>` : `<span>｜🏺 專題網頁</span>`}
            </p>
            <a href="${c.promoHref}" target="_blank" rel="noopener noreferrer" class="block text-xl font-black text-[#132529] hover:text-[#0F766E] leading-snug line-clamp-3 transition">${c.title}</a>
            <p class="text-xs font-mono text-[#5B7A80] truncate">${c.id}</p>
          </div>

          <div class="space-y-2 pt-3 border-t border-[#DCECEE]">
            <a href="${c.promoHref}" target="_blank" rel="noopener noreferrer" class="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#0D9488] to-[#0F766E] text-white font-black text-sm flex items-center justify-center gap-1.5 shadow-sm hover:brightness-105 transition">
              <span>🎮 開啟 15 分鐘互動報名網頁</span>
            </a>
            <div class="grid grid-cols-2 gap-2">
              <button type="button" data-load-card="${idx}" class="py-2 px-2.5 rounded-xl bg-white hover:bg-[#E4F2F3] border-2 border-[#68B0B8] text-[#14535B] font-black text-sm flex items-center justify-center gap-1 cursor-pointer transition">
                <span>✏️ 編輯</span>
              </button>
              <a href="report.html?id=${encodeURIComponent(c.id)}" class="py-2 px-2.5 rounded-xl bg-[#F4EFE6] hover:bg-[#EAE0CE] border border-[#D4BA88] text-[#5C4318] font-bold text-sm flex items-center justify-center gap-1 transition">
                <span>📊 成果結案</span>
              </a>
            </div>
          </div>
        </div>
      </article>
    `;
    })
    .join("");

  grid.querySelectorAll("[data-load-card]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const card = filtered[parseInt(btn.getAttribute("data-load-card"), 10)];
      if (!card || !card.actObj) return;
      loadActivityIntoEditor(card.actObj);
      switchTopView("editor");
    });
  });
}

function buildBlankDraftActivity(freshId) {
  return {
    Activity_ID: freshId,
    Created_At: new Date().toISOString(),
    Date: "",
    Time: "",
    Title: "",
    Location: "",
    Cost_Info: "",
    Transport: "",
    Attendance_Count: "",
    Satisfaction_Avg: "",
    Status: "空白草稿",
    AI_JSON: {
      category: "社區適應與生活實境",
      goals: [],
      notes: "",
      autoLocation: "",
      autoTransport: "",
      plan: {
        groupName: "",
        leaders: "",
        dateTime: "",
        location: "",
        topic: "",
        purpose: "1. \n2. \n3. ",
        matrix: { ...CATEGORY_MATRIX_PRESETS["社區適應與生活實境"].matrix },
        method: "1. \n2. \n3. ",
        timeline: [
          { minutes: "", stage: "報到暖身", steps: "" },
          { minutes: "", stage: "主要活動", steps: "" },
          { minutes: "", stage: "總結分享", steps: "" }
        ],
        observation: "活動觀察記錄或特殊表現：\n",
        reflection: "檢討建議與回饋：\n1. \n2. "
      },
      intent: {
        title: "＿＿＿＿＿＿＿＿ 意向書",
        dateTime: "",
        content: "",
        cost: "",
        transport: "",
        itinerary: "",
        precautions: DEFAULT_INTENT_PRECAUTIONS
      },
      consent: {
        category: "社區適應與生活實境",
        title: "＿＿＿＿＿＿＿＿",
        purpose: "",
        time: "",
        meetingPlace: "奇美醫學中心精神醫學部門診大廳（請提前 15 分鐘報到）",
        location: "",
        cost: "",
        uniformNote: "依團體服規定穿著",
        slipTitle: "＿＿＿＿＿＿＿＿"
      },
      survey: {
        greeting: "您好，感謝您參加職能治療師帶領的「＿＿＿＿＿＿＿＿」活動，為幫助未來活動安排能更符合大家的需求，請您撥幾分鐘的時間給我們一些回饋與建議。",
        importanceExample: "（例：）",
        engagementExample: "（例：）",
        resourceItems: ["", "", "", "", ""],
        openQuestions: normalizeOpenQuestions([
          "四、",
          "五、",
          "五-1、",
          "六、",
          "六-1、請寫下一位今天陪你一起參與活動的夥伴名字（或代號），並稱讚他一個優點："
        ]),
        benefitExamples: {
          cognitive: "（例：）",
          lifeSkill: "（例：）",
          leisure: "（例：）",
          social: "（例：）"
        },
        festivalDeleted: false,
        enablePage3: false,
        festivalPrompt: "設想你是活動主辦者，關於下次的中秋節、端午節、聖誕節等室內活動，你會想到那些主題與活動內容：",
        festivalItems:
          "• 中　秋：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿\n" +
          "• 端　午：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿\n" +
          "• 聖誕節：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿"
      },
      game: {
        templateType: "ai_custom",
        highlights: { date: "", meetingTime: "", location: "", feature: "" },
        stage1Quiz: [],
        stage2Challenges: [],
        stage3Goals: []
      }
    }
  };
}

function resetEditorToBlank() {
  selectedHistoryId = "";
  const freshId = `act_${Date.now()}`;

  const catEl = document.getElementById("inp-category");
  if (catEl) catEl.value = "社區適應與生活實境";
  const tplEl = document.getElementById("inp-promo-template");
  if (tplEl) tplEl.value = "ai_custom";

  ["inp-title", "inp-date", "inp-time", "inp-location", "inp-cost", "inp-transport", "inp-leader", "inp-notes"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });

  selectedGoals = new Set();
  selectedPurposeBlockKeys = [];
  selectedMethodBlockKeys = [];
  selectedTimelinePresetId = "";
  renderGoalChips();
  renderClinicalBuildingBlocks();

  const sel = document.getElementById("history-select");
  if (sel) sel.value = "";

  const blankActivity = buildBlankDraftActivity(freshId);
  renderActivityPreview(blankActivity);

  const badge = document.getElementById("sync-status-badge");
  if (badge) {
    badge.textContent = "準備就緒（新空白草稿）";
    badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-[#E4F2F3] text-[#14535B] border border-[#96CDD3]";
  }
  const statusEl = document.getElementById("generate-status");
  if (statusEl) statusEl.textContent = "";
}

function loadActivityIntoEditor(act) {
  selectedHistoryId = act.Activity_ID || "";
  const normalizedCat = normalizeClinicalCategory(act.AI_JSON?.category || "社區適應與生活實境");
  const formattedDate = formatROCDate(act.Date || "");
  if (formattedDate) act.Date = formattedDate;
  document.getElementById("inp-category").value = normalizedCat;
  const tplSel = document.getElementById("inp-promo-template");
  if (tplSel) tplSel.value = act.AI_JSON?.game?.templateType || "ai_custom";
  document.getElementById("inp-title").value = act.Title || "";
  document.getElementById("inp-date").value = formattedDate;
  document.getElementById("inp-time").value = act.Time || "";
  document.getElementById("inp-location").value = act.Location || "";
  document.getElementById("inp-cost").value = act.Cost_Info || "";
  document.getElementById("inp-transport").value = act.Transport || "";
  const leaderEl = document.getElementById("inp-leader");
  if (leaderEl) leaderEl.value = act.AI_JSON?.plan?.leaders || "";
  const notesEl = document.getElementById("inp-notes");
  if (notesEl) notesEl.value = act.AI_JSON?.notes || "";
  if (Array.isArray(act.AI_JSON?.goals)) {
    selectedGoals = new Set(act.AI_JSON.goals);
    renderGoalChips();
  }
  selectedPurposeBlockKeys = [];
  selectedMethodBlockKeys = [];
  selectedTimelinePresetId = "";
  renderClinicalBuildingBlocks();
  renderHistorySelect();
  renderActivityPreview(act);
}

async function syncActivityToGAS(activityObj) {
  const badge = document.getElementById("sync-status-badge");
  if (!settings.gasUrl) {
    badge.textContent = "已暫存於本機（未設定 GAS）";
    badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]";
    return { synced: false, id: activityObj.Activity_ID };
  }

  badge.textContent = "雲端同步中…";
  badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]";
  try {
    const res = await fetch(settings.gasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "saveActivity", activity: activityObj })
    });
    const data = await res.json();
    const isOk = data.ok === true || data.status === "ok";
    if (!isOk) throw new Error(data.error || data.message || "GAS 寫入失敗");

    const returnedId = String(data.id || data.Activity_ID || activityObj.Activity_ID || "").trim();
    if (returnedId) {
      activityObj.Activity_ID = returnedId;
      selectedHistoryId = returnedId;
      document.getElementById("display-activity-id").textContent = returnedId;
      const promoUrl = getPromoUrl(returnedId);
      document.getElementById("display-promo-url").textContent = promoUrl;
      renderQRCode(promoUrl);
    }

    upsertCache(activityObj);
    renderHistorySelect();

    badge.textContent = "雲端已同步";
    badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-400";
    return { synced: true, id: activityObj.Activity_ID };
  } catch (err) {
    badge.textContent = "雲端同步失敗（已本機備份）";
    badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-[#FEE2E2] text-[#991B1B] border border-[#F87171]";
    return { synced: false, id: activityObj.Activity_ID };
  }
}

async function fetchActivityListFromGAS() {
  const syncBadge = document.getElementById("sync-status-badge");
  const refreshBtn = document.getElementById("refresh-list-btn");
  if (!settings.gasUrl) {
    cachedActivities = loadCache();
    renderHistorySelect();
    renderLobbyCards();
    return;
  }

  if (syncBadge) {
    syncBadge.textContent = "雲端讀取中…";
    syncBadge.className = "px-3 py-1 rounded-full text-xs font-bold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]";
  }
  if (refreshBtn) refreshBtn.disabled = true;

  try {
    const sep = settings.gasUrl.includes("?") ? "&" : "?";
    const res = await fetch(`${settings.gasUrl}${sep}action=list&_t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    const cloudRaw = Array.isArray(data?.activities)
      ? data.activities
      : Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data)
          ? data
          : null;

    if (cloudRaw === null) {
      throw new Error(data?.error || data?.message || "GAS 未回傳有效活動陣列");
    }

    // 雲端唯一真實來源（Cloud-First Overwrite）：直接以雲端回傳陣列完全覆蓋前端狀態與 localStorage
    const cloudList = cloudRaw.map((a) => {
      const aid = String(a.Activity_ID || a.id || "").trim();
      const title = a.Title || a.title || "";
      const date = formatROCDate(a.Date || a.date || "");
      const time = a.Time || a.time || "";
      const location = a.Location || a.location || "";
      const costInfo = a.Cost_Info || a.cost_info || "";
      const transport = a.Transport || a.transport || "";

      let parsedAi = a.AI_JSON || a.ai_json || a.aiData || null;
      if (typeof parsedAi === "string") {
        try { parsedAi = JSON.parse(parsedAi); } catch (e) { parsedAi = null; }
      }
      if (parsedAi) {
        parsedAi.category = normalizeClinicalCategory(parsedAi.category || "社區適應與生活實境");
      }

      return {
        ...a,
        Activity_ID: aid,
        Title: title,
        Date: date,
        Time: time,
        Location: location,
        Cost_Info: costInfo,
        Transport: transport,
        AI_JSON: parsedAi || buildSmartTemplate({
          category: "社區適應與生活實境",
          title,
          date,
          time,
          location,
          cost: costInfo,
          transport,
          leader: "李宜峰職能治療師",
          notes: "",
          goals: Array.from(selectedGoals)
        })
      };
    });

    cachedActivities = cloudList;
    localStorage.setItem(CACHE_KEY, JSON.stringify(cachedActivities.slice(0, 50)));

    if (Array.isArray(data?.templates)) {
      saveCustomTemplates(data.templates.map(normalizeTemplateRecord).filter(Boolean));
      renderClinicalBuildingBlocks();
    }

    if (selectedHistoryId && !cachedActivities.some((a) => a.Activity_ID === selectedHistoryId)) {
      selectedHistoryId = "";
    }

    renderHistorySelect();
    renderLobbyCards();
    if (syncBadge) {
      syncBadge.textContent = `雲端已同步（${cachedActivities.length} 筆）`;
      syncBadge.className = "px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-400";
    }
  } catch (err) {
    // 僅於完全離線或 fetch 失敗時，才讀取 localStorage 作為備援顯示
    cachedActivities = loadCache();
    if (syncBadge) {
      syncBadge.textContent = "離線／本機備援";
      syncBadge.className = "px-3 py-1 rounded-full text-xs font-bold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]";
    }
    renderHistorySelect();
    renderLobbyCards();
  } finally {
    if (refreshBtn) refreshBtn.disabled = false;
  }
}

function renderHistorySelect() {
  const sel = document.getElementById("history-select");
  if (!sel) return;
  sel.innerHTML = `<option value="">＋ 建立全新空白活動（清空欄位）</option>` +
    cachedActivities
      .map((a) => `<option value="${a.Activity_ID}" ${a.Activity_ID === selectedHistoryId ? "selected" : ""}>${formatROCDate(a.Date) || ""}｜${a.Title || a.Activity_ID}</option>`)
      .join("");
  sel.value = selectedHistoryId && cachedActivities.some((a) => a.Activity_ID === selectedHistoryId) ? selectedHistoryId : "";
}

window.fetchActivitiesFromGAS = fetchActivityListFromGAS;

// ============================================================================
// 6. Word (.docx) 固定欄寬 DXA 精準匯出引擎（標楷體、14pt、標題 20pt、頂部 1.5cm 安全邊界）
// ============================================================================
const A4_CONTENT_DXA = 10466; // 11906 - 720 * 2 (左右 1.27 cm 邊界)

function getDocxFont() {
  return settings.docxFont || "標楷體";
}

function getA4PageSectionConfig() {
  return {
    page: {
      size: { width: 11906, height: 16838 },
      margin: { top: 850, right: 720, bottom: 720, left: 720 } // 頂部約 1.5cm 防標題裁切，其餘約 1.27cm
    }
  };
}

function getAtLeastLineRule() {
  return (window.docx && window.docx.LineRuleType && window.docx.LineRuleType.AT_LEAST) || "atLeast";
}

function makeTextRun(text, opts = {}) {
  const { TextRun } = window.docx;
  const font = getDocxFont();
  return new TextRun({
    text: text || "",
    font: { name: font, ascii: font, hAnsi: font, eastAsia: font, cs: font },
    size: opts.size || 28, // 14pt
    bold: Boolean(opts.bold),
    underline: opts.underline ? {} : undefined,
    color: opts.color || "000000"
  });
}

function makeParagraph(runsOrText, opts = {}) {
  const { Paragraph, AlignmentType } = window.docx;
  const children = typeof runsOrText === "string"
    ? runsOrText.split("\n").flatMap((line, i, arr) => {
        const arrOut = [makeTextRun(line, opts)];
        if (i < arr.length - 1) arrOut.push(new window.docx.TextRun({ break: 1 }));
        return arrOut;
      })
    : runsOrText;

  const spacing = {
    before: opts.spaceBefore !== undefined ? opts.spaceBefore : 30,
    after: opts.spaceAfter !== undefined ? opts.spaceAfter : 30,
    line: opts.line || 324 // 全域預設 1.35 倍行高
  };
  if (opts.lineRule) {
    spacing.lineRule = opts.lineRule;
  }

  return new Paragraph({
    alignment: opts.align || AlignmentType.LEFT,
    indent: opts.indent || undefined,
    spacing,
    children
  });
}

/**
 * 將帶有點項編號（1. 2. 3. / •）的文字拆成獨立段落，套用懸掛縮排
 * 確保 LibreOffice Writer 第二行精準對齊第一行中文字首，絕不跑到數字下方
 */
function makeHangingParagraphs(text, opts = {}) {
  const lines = splitNumberedListLines(text);
  if (lines.length === 0) return [makeParagraph("", opts)];
  const hangWidth = opts.hangWidth || 420;
  return lines.map((line) => {
    const hasMarker = /^\s*(\d+[\.\、\)]|[•\-])/.test(line);
    return makeParagraph(line, {
      ...opts,
      indent: hasMarker ? { left: hangWidth, hanging: hangWidth } : opts.indent
    });
  });
}

function makeTableCell(childrenParagraphs, opts = {}) {
  const { TableCell, WidthType, VerticalAlign } = window.docx;
  const m = opts.margins || { top: 75, bottom: 75, left: 85, right: 85 };
  return new TableCell({
    width: opts.widthDxa
      ? { size: opts.widthDxa, type: WidthType.DXA }
      : opts.widthPct
        ? { size: opts.widthPct, type: WidthType.PERCENTAGE }
        : undefined,
    columnSpan: opts.colSpan || 1,
    verticalAlign: opts.vAlign || VerticalAlign.CENTER,
    margins: m,
    children: Array.isArray(childrenParagraphs) ? childrenParagraphs : [childrenParagraphs]
  });
}

function makeFixedTable(columnWidthsDxa, rows, extraOpts = {}) {
  const { Table, WidthType, TableLayoutType } = window.docx;
  const totalDxa = columnWidthsDxa.reduce((a, b) => a + b, 0);
  return new Table({
    layout: TableLayoutType.FIXED,
    width: { size: totalDxa, type: WidthType.DXA },
    columnWidths: columnWidthsDxa,
    rows,
    ...extraOpts
  });
}

function getQRCodeImageBytes() {
  const qrCanvas = document.querySelector("#intent-qrcode canvas");
  if (!qrCanvas) return null;
  const dataUrl = qrCanvas.toDataURL("image/png");
  const base64 = dataUrl.split(",")[1];
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  return bytes;
}

function buildPlanDocx() {
  const { Document, TableRow, AlignmentType, PageBreak, Paragraph, HeightRule, VerticalAlign } = window.docx;
  const p = currentActivity.AI_JSON.plan;
  const matrix = p.matrix || {};
  const atLeastRule = getAtLeastLineRule();
  const p1Margins = { top: 100, bottom: 100, left: 95, right: 95 };
  const compactOpts = { size: 26, line: 312, spaceBefore: 24, spaceAfter: 24 };

  // 嚴格 42% / 58% 雙欄表頭（4396 + 6070 = 10466 DXA）
  const W_42 = 4396;
  const W_58 = 6070;
  const headerTable = makeFixedTable([W_42, W_58], [
    new TableRow({
      children: [
        makeTableCell(makeParagraph([makeTextRun("團體活動名稱：", { bold: true, size: 26 }), makeTextRun(p.groupName || "", { size: 26 })], compactOpts), { widthDxa: W_42, margins: p1Margins }),
        makeTableCell(makeParagraph([makeTextRun("治療者【Leader】：", { bold: true, size: 26 }), makeTextRun(p.leaders || "", { size: 26 })], compactOpts), { widthDxa: W_58, margins: p1Margins })
      ]
    }),
    new TableRow({
      children: [
        makeTableCell(makeParagraph([makeTextRun("時間：", { bold: true, size: 26 }), makeTextRun(p.dateTime || "", { size: 26 })], compactOpts), { widthDxa: W_42, margins: p1Margins }),
        makeTableCell(makeParagraph([makeTextRun("活動地點：", { bold: true, size: 26 }), makeTextRun(p.location || "", { size: 26 })], compactOpts), { widthDxa: W_58, margins: p1Margins })
      ]
    }),
    new TableRow({
      children: [
        makeTableCell(makeParagraph([makeTextRun("課程主題：", { bold: true, size: 26 }), makeTextRun(p.topic || "", { bold: true, size: 26 })], compactOpts), { colSpan: 2, widthDxa: A4_CONTENT_DXA, margins: p1Margins })
      ]
    })
  ]);

  // 嚴格 7% / 93% 主表格（733 + 9733 = 10466 DXA）
  const W_7 = 733;
  const W_93 = 9733;

  // 參與要求 2×4 等寬置中表（每欄 2385 DXA，總寬 9540 DXA）
  const makeMatrixCell = (dim) =>
    makeTableCell(
      [
        makeParagraph(dim, { bold: true, size: 24, align: AlignmentType.CENTER, spaceBefore: 10, spaceAfter: 10, line: 280 }),
        makeParagraph(matrix[dim] || "低-中", { size: 24, align: AlignmentType.CENTER, spaceBefore: 10, spaceAfter: 10, line: 280 })
      ],
      { widthDxa: 2385, margins: { top: 70, bottom: 70, left: 50, right: 50 } }
    );

  const matrixNestedTable = makeFixedTable([2385, 2385, 2385, 2385], [
    new TableRow({ children: MATRIX_DIMENSIONS.slice(0, 4).map(makeMatrixCell) }),
    new TableRow({ children: MATRIX_DIMENSIONS.slice(4, 8).map(makeMatrixCell) })
  ]);

  // 活動流程巢狀表（15% / 23% / 62% = 1431 / 2194 / 5915 = 9540 DXA）
  const tlMargins = { top: 80, bottom: 80, left: 75, right: 75 };
  const timelineNestedTable = makeFixedTable([1431, 2194, 5915], [
    new TableRow({
      children: [
        makeTableCell(makeParagraph("時間", { bold: true, size: 24, align: AlignmentType.CENTER, line: 312, spaceBefore: 16, spaceAfter: 16 }), { widthDxa: 1431, margins: tlMargins }),
        makeTableCell(makeParagraph("階段", { bold: true, size: 24, align: AlignmentType.CENTER, line: 312, spaceBefore: 16, spaceAfter: 16 }), { widthDxa: 2194, margins: tlMargins }),
        makeTableCell(makeParagraph("執行步驟與引導重點", { bold: true, size: 24, align: AlignmentType.CENTER, line: 312, spaceBefore: 16, spaceAfter: 16 }), { widthDxa: 5915, margins: tlMargins })
      ]
    }),
    ...(p.timeline || []).map(
      (r) =>
        new TableRow({
          children: [
            makeTableCell(makeParagraph(r.minutes || "", { bold: true, size: 24, align: AlignmentType.CENTER, line: 312, spaceBefore: 16, spaceAfter: 16 }), { widthDxa: 1431, margins: tlMargins }),
            makeTableCell(makeParagraph(r.stage || "", { bold: true, size: 24, line: 312, spaceBefore: 16, spaceAfter: 16 }), { widthDxa: 2194, margins: tlMargins }),
            makeTableCell(makeParagraph(r.steps || "", { size: 24, line: 312, spaceBefore: 16, spaceAfter: 16 }), { widthDxa: 5915, margins: tlMargins })
          ]
        })
    )
  ]);

  const bodyPlanTable = makeFixedTable([W_7, W_93], [
    new TableRow({
      children: [
        makeTableCell(makeParagraph("活動\n目的", { bold: true, size: 26, align: AlignmentType.CENTER, line: 312 }), { widthDxa: W_7, margins: p1Margins }),
        makeTableCell(makeHangingParagraphs(p.purpose || "", compactOpts), { widthDxa: W_93, margins: p1Margins })
      ]
    }),
    new TableRow({
      children: [
        makeTableCell(makeParagraph("參與\n要求", { bold: true, size: 26, align: AlignmentType.CENTER, line: 312 }), { widthDxa: W_7, margins: p1Margins }),
        makeTableCell([matrixNestedTable], { widthDxa: W_93, margins: { top: 60, bottom: 60, left: 60, right: 60 } })
      ]
    }),
    new TableRow({
      children: [
        makeTableCell(makeParagraph("進行\n方式", { bold: true, size: 26, align: AlignmentType.CENTER, line: 312 }), { widthDxa: W_7, margins: p1Margins }),
        makeTableCell(makeHangingParagraphs(p.method || "", compactOpts), { widthDxa: W_93, margins: p1Margins })
      ]
    }),
    new TableRow({
      children: [
        makeTableCell(makeParagraph("活動\n流程", { bold: true, size: 26, align: AlignmentType.CENTER, line: 312 }), { widthDxa: W_7, margins: p1Margins }),
        makeTableCell([timelineNestedTable], { widthDxa: W_93, margins: { top: 60, bottom: 60, left: 60, right: 60 } })
      ]
    })
  ]);

  // 第 2 頁課後紀錄（相同 20pt 標題，撐滿第 2 頁 A4 供院內 LibreOffice 續填）
  const recordTable = makeFixedTable([W_7, W_93], [
    new TableRow({
      height: { value: 7300, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("觀察\n記錄", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthDxa: W_7 }),
        makeTableCell(makeParagraph(p.observation || "活動觀察記錄或特殊表現：\n", { size: 28, line: 324 }), { widthDxa: W_93, vAlign: VerticalAlign.TOP })
      ]
    }),
    new TableRow({
      height: { value: 5700, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("檢討\n回饋", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthDxa: W_7 }),
        makeTableCell(makeHangingParagraphs(p.reflection || "檢討建議與回饋：\n", { size: 28, line: 324 }), { widthDxa: W_93, vAlign: VerticalAlign.TOP })
      ]
    })
  ]);

  return new Document({
    sections: [
      {
        properties: getA4PageSectionConfig(),
        children: [
          makeParagraph("奇美醫學中心精神醫學部職能治療團體活動企劃書與紀錄", { bold: true, size: 40, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 160, line: 360, lineRule: atLeastRule }),
          headerTable,
          bodyPlanTable,
          new Paragraph({ children: [new PageBreak()] }),
          makeParagraph("奇美醫學中心精神醫學部職能治療團體活動企劃書與紀錄", { bold: true, size: 40, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 160, line: 360, lineRule: atLeastRule }),
          recordTable
        ]
      }
    ]
  });
}

function buildIntentDocx() {
  const { Document, TableRow, AlignmentType, ImageRun, HeightRule } = window.docx;
  const it = currentActivity.AI_JSON.intent;
  const qrBytes = getQRCodeImageBytes();
  const atLeastRule = getAtLeastLineRule();

  const W_LEFT = 8146;
  const W_RIGHT = 2320;
  const infoMargins = { top: 75, bottom: 75, left: 90, right: 90 };
  const infoTable = makeFixedTable([1900, 6060], [
    new TableRow({
      height: { value: 460, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("日期／時間", { bold: true, size: 26, line: 290 }), { widthDxa: 1900, margins: infoMargins }),
        makeTableCell(makeParagraph(it.dateTime || "", { size: 26, line: 290 }), { widthDxa: 6060, margins: infoMargins })
      ]
    }),
    new TableRow({
      height: { value: 500, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("活動內容", { bold: true, size: 26, line: 290 }), { widthDxa: 1900, margins: infoMargins }),
        makeTableCell(makeParagraph(it.content || "", { size: 26, line: 290 }), { widthDxa: 6060, margins: infoMargins })
      ]
    }),
    new TableRow({
      height: { value: 460, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("自付額", { bold: true, size: 26, line: 290 }), { widthDxa: 1900, margins: infoMargins }),
        makeTableCell(makeParagraph(it.cost || "", { size: 26, line: 290 }), { widthDxa: 6060, margins: infoMargins })
      ]
    }),
    new TableRow({
      height: { value: 460, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("交通方式", { bold: true, size: 26, line: 290 }), { widthDxa: 1900, margins: infoMargins }),
        makeTableCell(makeParagraph(it.transport || "", { size: 26, line: 290 }), { widthDxa: 6060, margins: infoMargins })
      ]
    })
  ]);

  const qrCellChildren = [];
  if (qrBytes) {
    qrCellChildren.push(
      new window.docx.Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new ImageRun({ data: qrBytes, transformation: { width: 98, height: 98 } })]
      })
    );
  }
  qrCellChildren.push(makeParagraph("掃描 QR Code\n線上搶先報名", { bold: true, size: 20, align: AlignmentType.CENTER, spaceBefore: 40, line: 260 }));

  const topParallelTable = makeFixedTable([W_LEFT, W_RIGHT], [
    new TableRow({
      children: [
        makeTableCell([infoTable], { widthDxa: W_LEFT, margins: { top: 40, bottom: 40, left: 40, right: 40 } }),
        makeTableCell(qrCellChildren, { widthDxa: W_RIGHT })
      ]
    })
  ]);

  const boxMargins = { top: 75, bottom: 75, left: 100, right: 100 };
  const itineraryTable = makeFixedTable([A4_CONTENT_DXA], [
    new TableRow({
      height: { value: 740, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(
          [
            makeParagraph("行程說明：", { bold: true, size: 26, spaceBefore: 10, spaceAfter: 15, line: 290 }),
            ...makeHangingParagraphs(it.itinerary || "", { size: 26, spaceBefore: 10, spaceAfter: 15, line: 290 })
          ],
          { widthDxa: A4_CONTENT_DXA, margins: boxMargins }
        )
      ]
    })
  ]);

  const precautionsTable = makeFixedTable([A4_CONTENT_DXA], [
    new TableRow({
      height: { value: 800, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(
          [
            makeParagraph("注意事項：", { bold: true, size: 26, spaceBefore: 10, spaceAfter: 15, line: 290 }),
            ...makeHangingParagraphs(it.precautions || "", { size: 26, spaceBefore: 10, spaceAfter: 15, line: 290 })
          ],
          { widthDxa: A4_CONTENT_DXA, margins: boxMargins }
        )
      ]
    })
  ]);

  // 20 人報名簽名表：加大列高（700 twips ≈ 1.24cm）自然撐滿單頁 A4 且預留頂部安全空間
  const signWidths = [1046, 4187, 1046, 4187];
  const signMargins = { top: 75, bottom: 75, left: 85, right: 85 };
  const signRows = [
    new TableRow({
      height: { value: 500, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("編號", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: signMargins }),
        makeTableCell(makeParagraph("姓　　名", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthDxa: 4187, margins: signMargins }),
        makeTableCell(makeParagraph("編號", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: signMargins }),
        makeTableCell(makeParagraph("姓　　名", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthDxa: 4187, margins: signMargins })
      ]
    })
  ];

  for (let i = 1; i <= 10; i++) {
    signRows.push(
      new TableRow({
        height: { value: 700, rule: HeightRule.ATLEAST },
        children: [
          makeTableCell(makeParagraph(String(i), { bold: true, size: 28, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: signMargins }),
          makeTableCell(makeParagraph("", { size: 28 }), { widthDxa: 4187, margins: signMargins }),
          makeTableCell(makeParagraph(String(i + 10), { bold: true, size: 28, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: signMargins }),
          makeTableCell(makeParagraph("", { size: 28 }), { widthDxa: 4187, margins: signMargins })
        ]
      })
    );
  }

  return new Document({
    sections: [
      {
        properties: getA4PageSectionConfig(),
        children: [
          makeParagraph("奇美醫學中心精神醫學部職能治療室", { bold: true, size: 28, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 160, line: 360, lineRule: atLeastRule }),
          makeParagraph(it.title || "", { bold: true, size: 38, align: AlignmentType.CENTER, spaceBefore: 0, spaceAfter: 80, line: 360, lineRule: atLeastRule }),
          topParallelTable,
          makeParagraph("", { size: 6, spaceBefore: 12, spaceAfter: 12, line: 160 }),
          itineraryTable,
          makeParagraph("", { size: 6, spaceBefore: 12, spaceAfter: 12, line: 160 }),
          precautionsTable,
          makeParagraph("", { size: 6, spaceBefore: 12, spaceAfter: 12, line: 160 }),
          makeFixedTable(signWidths, signRows),
          makeParagraph(
            "*報名後會參酌平日活動出席、參與狀況<例：是否準時出席、上廁所頻率、體耐力、報名動機>",
            { bold: true, size: 24, align: AlignmentType.CENTER, spaceBefore: 70, spaceAfter: 10, line: 280 }
          ),
          makeParagraph(
            "*人數超過或不足會評估適合的人選參與",
            { bold: true, size: 24, align: AlignmentType.CENTER, spaceBefore: 10, spaceAfter: 0, line: 280 }
          )
        ]
      }
    ]
  });
}

function buildConsentDocx() {
  const { Document, TableRow, AlignmentType, PageBreak, Paragraph, BorderStyle, HeightRule, VerticalAlign } = window.docx;
  const c = currentActivity.AI_JSON.consent;
  const isIndoor = isIndoorCategory(c.category || currentActivity.AI_JSON.category);
  const atLeastRule = getAtLeastLineRule();

  // 第 1 頁（正面）：上下對半分配，上方活動資訊表自然佔滿正面上半部約 45%–50% 頁面高度，下半部維持空白
  const p1Margins = { top: 110, bottom: 110, left: 100, right: 100 };
  const infoTable = makeFixedTable([2512, 7954], [
    new TableRow({
      height: { value: 1680, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("活動目的", { bold: true, size: 28, align: AlignmentType.CENTER, line: 324 }), { widthDxa: 2512, margins: p1Margins }),
        makeTableCell(makeHangingParagraphs(c.purpose || "", { size: 28, line: 324 }), { widthDxa: 7954, margins: p1Margins })
      ]
    }),
    new TableRow({
      height: { value: 1060, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("活動時間", { bold: true, size: 28, align: AlignmentType.CENTER, line: 324 }), { widthDxa: 2512, margins: p1Margins }),
        makeTableCell(makeParagraph(c.time || "", { size: 28, line: 324 }), { widthDxa: 7954, margins: p1Margins })
      ]
    }),
    new TableRow({
      height: { value: 1060, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("集合地點", { bold: true, size: 28, align: AlignmentType.CENTER, line: 324 }), { widthDxa: 2512, margins: p1Margins }),
        makeTableCell(makeParagraph(c.meetingPlace || "", { size: 28, line: 324 }), { widthDxa: 7954, margins: p1Margins })
      ]
    }),
    new TableRow({
      height: { value: 1060, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("活動地點", { bold: true, size: 28, align: AlignmentType.CENTER, line: 324 }), { widthDxa: 2512, margins: p1Margins }),
        makeTableCell(makeParagraph(c.location || "", { size: 28, line: 324 }), { widthDxa: 7954, margins: p1Margins })
      ]
    }),
    new TableRow({
      height: { value: 1060, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("所需費用明細", { bold: true, size: 28, align: AlignmentType.CENTER, line: 324 }), { widthDxa: 2512, margins: p1Margins }),
        makeTableCell(makeParagraph(c.cost || "", { size: 28, line: 324 }), { widthDxa: 7954, margins: p1Margins })
      ]
    })
  ]);

  // 第 2 頁（背面）上半部：1.～8. 注意事項（單倍／緊湊行距 line: 260，精準首行凸排 indent: { left: 360, hanging: 360 }）
  const rawNotices = isIndoor
    ? [
        [makeTextRun("1. 若有不可抗拒之原因而無法出席者，請於當天上班時間 08：00 電話通知 TEL：", { size: 26 }), makeTextRun("06-2228116 轉 58211/58212", { bold: true, underline: true, size: 26 }), makeTextRun(" 醫院工作人員。", { size: 26 })],
        [makeTextRun("2. 活動過程中", { size: 26 }), makeTextRun("治療師和學員需隨時監控個人生、心理變化(本身慢性疾病、情緒反應等)", { bold: true, underline: true, size: 26 }), makeTextRun("，同時需遵守團體規範和治療師的指示。", { size: 26 })],
        [makeTextRun("3. 活動過程中應遵守工作人員指示，", { size: 26 }), makeTextRun("不可擅自離場", { bold: true, underline: true, size: 26 }), makeTextRun("，欲離開活動室請先告知。", { size: 26 })],
        [makeTextRun("4. 活動結束後若有其他安排，", { size: 26 }), makeTextRun("請自行告知家屬個人動向", { bold: true, underline: true, size: 26 }), makeTextRun("。", { size: 26 })],
        [makeTextRun("5. 請穿著", { size: 26 }), makeTextRun("寬鬆、舒適", { bold: true, underline: true, size: 26 }), makeTextRun("的衣物並穿著", { size: 26 }), makeTextRun("平底鞋／運動鞋", { bold: true, underline: true, size: 26 }), makeTextRun(`以便於活動（${c.uniformNote || "依團體服規定"}）。`, { size: 26 })],
        [makeTextRun("6. 請隨身攜帶衛生紙、個人水壺與必備隨身藥物。", { size: 26 })],
        [makeTextRun("7. 活動期間若有任何身體不適者應", { size: 26 }), makeTextRun("主動", { bold: true, underline: true, size: 26 }), makeTextRun("告知工作人員。", { size: 26 })],
        [makeTextRun("8. 本活動於院內安全場域進行，若有任何", { size: 26 }), makeTextRun("醫護問題，治療師會立即協助處置或聯繫醫療團隊", { bold: true, underline: true, size: 26 }), makeTextRun("。", { size: 26 })]
      ]
    : [
        [makeTextRun("1. 當天逾時不候，若有不可抗拒之原因而無法出席者，請於當天上班時間 08：00 電話通知 TEL：", { size: 26 }), makeTextRun("06-2228116 轉 58211/58212", { bold: true, underline: true, size: 26 }), makeTextRun(" 醫院工作人員。", { size: 26 })],
        [makeTextRun("2. 訓練過程中", { size: 26 }), makeTextRun("治療師和學員需隨時監控個人生、心理變化(本身慢性疾病、情緒反應等)", { bold: true, underline: true, size: 26 }), makeTextRun("，同時需遵守團體規範和治療師的指示以維護自身安全。", { size: 26 })],
        [makeTextRun("3. 活動過程中應遵守大會規定和工作人員指示，", { size: 26 }), makeTextRun("不可擅自離隊，切勿脫隊", { bold: true, underline: true, size: 26 }), makeTextRun("，欲離開團體請先告知。", { size: 26 })],
        [makeTextRun("4. 活動結束後若有其他事情，", { size: 26 }), makeTextRun("請自行告知家屬個人動向", { bold: true, underline: true, size: 26 }), makeTextRun("。", { size: 26 })],
        [makeTextRun("5. 請自備", { size: 26 }), makeTextRun("遮陽帽、防蚊液", { bold: true, underline: true, size: 26 }), makeTextRun("等防曬、防蚊措施，請穿著", { size: 26 }), makeTextRun("寬鬆、排汗", { bold: true, underline: true, size: 26 }), makeTextRun("的衣物並穿著", { size: 26 }), makeTextRun("運動鞋", { bold: true, underline: true, size: 26 }), makeTextRun(`以便於行動（${c.uniformNote || "依團體服規定"}）。`, { size: 26 })],
        [makeTextRun("6. 隨身裝備應", { size: 26 }), makeTextRun("簡單、方便", { bold: true, underline: true, size: 26 }), makeTextRun("，僅攜帶貴重和隨身物品，如：身分證、健保卡、身心障礙手冊(或重大傷病卡)、衛生紙、隨身藥物、零錢、輕便雨衣等。", { size: 26 })],
        [makeTextRun("7. 若有中暑前兆或身體不適者應", { size: 26 }), makeTextRun("主動", { bold: true, underline: true, size: 26 }), makeTextRun("告知工作人員。", { size: 26 })],
        [makeTextRun("8. 現場備有醫護及警消人員，並已投保公共意外險，故若有任何", { size: 26 }), makeTextRun("醫護問題，治療師會協助送至緊急救護站和後送", { bold: true, underline: true, size: 26 }), makeTextRun("。", { size: 26 })]
      ];

  const notices = rawNotices.map((runs) =>
    makeParagraph(runs, {
      indent: { left: 360, hanging: 360 },
      spaceBefore: 24,
      spaceAfter: 24,
      line: 360
    })
  );

  // 無框線容器鎖定背面上半部高度（~6500 twips），使撕下線精準落在頁面中線處，與正面資訊表對齊
  const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const noBordersAll = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder, insideVertical: noBorder, insideHorizontal: noBorder };
  const noticeTopContainer = makeFixedTable([A4_CONTENT_DXA], [
    new TableRow({
      height: { value: 6500, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(
          [
            makeParagraph(isIndoor ? "【院內活動安全與注意事項（請詳閱）】" : "【外出活動安全與注意事項（請詳閱）】", { bold: true, size: 30, spaceBefore: 120, spaceAfter: 60, line: 360, lineRule: atLeastRule }),
            ...notices
          ],
          { widthDxa: A4_CONTENT_DXA, vAlign: VerticalAlign.TOP, margins: { top: 0, bottom: 0, left: 0, right: 0 } }
        )
      ]
    })
  ], {
    borders: noBordersAll
  });

  // 第 2 頁（背面）下半部：粗框回條佔滿背面下半部
  const slipFieldMargins = { top: 75, bottom: 75, left: 60, right: 60 };
  const slipFieldsTable = makeFixedTable([4946, 5200], [
    new TableRow({
      height: { value: 600, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("個案姓名：＿＿＿＿＿＿＿＿", { size: 28 }), { widthDxa: 4946, margins: slipFieldMargins }),
        makeTableCell(makeParagraph("生日：＿＿＿年＿＿＿月＿＿＿日", { size: 28 }), { widthDxa: 5200, margins: slipFieldMargins })
      ]
    }),
    new TableRow({
      height: { value: 600, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("身分證字號：＿＿＿＿＿＿＿", { size: 28 }), { widthDxa: 4946, margins: slipFieldMargins }),
        makeTableCell(makeParagraph("（僅供保險或報名使用）", { size: 28 }), { widthDxa: 5200, margins: slipFieldMargins })
      ]
    }),
    new TableRow({
      height: { value: 600, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("緊急聯絡人：＿＿＿＿＿＿＿", { size: 28 }), { widthDxa: 4946, margins: slipFieldMargins }),
        makeTableCell(makeParagraph("緊急聯絡電話：＿＿＿＿＿＿＿＿", { size: 28 }), { widthDxa: 5200, margins: slipFieldMargins })
      ]
    }),
    new TableRow({
      height: { value: 600, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("家屬簽名：＿＿＿＿＿＿＿＿", { size: 28 }), { widthDxa: 4946, margins: slipFieldMargins }),
        makeTableCell(makeParagraph("日期：＿＿＿年＿＿＿月＿＿＿日", { size: 28 }), { widthDxa: 5200, margins: slipFieldMargins })
      ]
    })
  ], {
    borders: noBordersAll
  });

  const slipChildren = [
    makeParagraph(isIndoor ? "院內活動家屬同意書" : "外出活動家屬同意書", { bold: true, size: 34, align: AlignmentType.CENTER, spaceAfter: 80 }),
    makeParagraph(`□同意　□不同意，並了解＿＿＿＿＿＿＿＿貴子女參加「${c.slipTitle}」相關事宜，且活動期間應聽從工作人員一切指示。`, { size: 28, spaceAfter: 80, line: 340 })
  ];

  if (!isIndoor) {
    slipChildren.push(
      makeParagraph("□ 同意自行解散，自負個人交通與安全", { size: 28, spaceBefore: 12, spaceAfter: 12, line: 340 }),
      makeParagraph("□ 不同意原地解散，需與治療師一同返回樹林院區", { size: 28, spaceBefore: 12, spaceAfter: 80, line: 340 })
    );
  }
  slipChildren.push(slipFieldsTable);

  const boldBorder = { style: BorderStyle.SINGLE, size: 18, color: "000000" };
  const slipOuterTable = makeFixedTable([A4_CONTENT_DXA], [
    new TableRow({
      height: { value: 6800, rule: HeightRule.ATLEAST },
      children: [makeTableCell(slipChildren, { widthDxa: A4_CONTENT_DXA, margins: { top: 140, bottom: 140, left: 160, right: 160 } })]
    })
  ], {
    borders: { top: boldBorder, bottom: boldBorder, left: boldBorder, right: boldBorder }
  });

  return new Document({
    sections: [
      {
        properties: getA4PageSectionConfig(),
        children: [
          makeParagraph(isIndoor ? "奇美醫學中心精神醫學部職能治療活動" : "奇美醫學中心精神醫學部職能治療外出活動", { bold: true, size: 32, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 160, line: 360, lineRule: atLeastRule }),
          makeParagraph(`${c.title || ""} 家屬同意書`, { bold: true, size: 40, align: AlignmentType.CENTER, spaceBefore: 0, spaceAfter: 160, line: 380, lineRule: atLeastRule }),
          infoTable,
          new Paragraph({ children: [new PageBreak()] }),
          noticeTopContainer,
          makeParagraph("---------------------請沿線撕下---------------------", { bold: true, size: 28, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 120, line: 300 }),
          slipOuterTable
        ]
      }
    ]
  });
}

function buildSurveyDocx() {
  const { Document, TableRow, AlignmentType, PageBreak, Paragraph, BorderStyle, HeightRule } = window.docx;
  const s = currentActivity.AI_JSON.survey;
  const atLeastRule = getAtLeastLineRule();
  const openQs = normalizeOpenQuestions(s.openQuestions || []);
  const enablePage3 = Boolean(s.enablePage3);
  const isCompact = !enablePage3 && openQs.length > 5;
  const likertWidths = [5234, 1046, 1046, 1046, 1047, 1047];
  const surveyCellMargins = isCompact
    ? { top: 45, bottom: 45, left: 85, right: 85 }
    : { top: 80, bottom: 80, left: 85, right: 85 };
  const likertHeaderH = isCompact ? 400 : 480;
  const likertRowH = isCompact ? 440 : 540;

  const resourceTable = makeFixedTable(likertWidths, [
    new TableRow({
      height: { value: likertHeaderH, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("內　　容", { bold: true, size: 26, align: AlignmentType.CENTER }), { widthDxa: 5234, margins: surveyCellMargins }),
        makeTableCell(makeParagraph("非常同意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
        makeTableCell(makeParagraph("同意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
        makeTableCell(makeParagraph("無意見", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
        makeTableCell(makeParagraph("不同意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthDxa: 1047, margins: surveyCellMargins }),
        makeTableCell(makeParagraph("非常不同意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthDxa: 1047, margins: surveyCellMargins })
      ]
    }),
    ...(s.resourceItems || []).map(
      (txt, i) =>
        new TableRow({
          height: { value: likertRowH, rule: HeightRule.ATLEAST },
          children: [
            makeTableCell(makeParagraph(`${i + 1}. ${txt}`, { size: 25, line: isCompact ? 280 : 310 }), { widthDxa: 5234, margins: surveyCellMargins }),
            makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
            makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
            makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
            makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthDxa: 1047, margins: surveyCellMargins }),
            makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthDxa: 1047, margins: surveyCellMargins })
          ]
        })
    )
  ]);

  const dashedBorder = { style: BorderStyle.DASHED, size: 8, color: "444444" };
  const openParagraphs = [];
  openQs.forEach((q) => {
    openParagraphs.push(
      ...makeHangingParagraphs(q.text, {
        size: 26,
        spaceBefore: isCompact ? 35 : 55,
        spaceAfter: isCompact ? 15 : 25,
        line: isCompact ? 280 : 320
      })
    );
    if (q.type === "single" || q.type === "multi") {
      const sym = q.type === "single" ? "○" : "□";
      const opts = q.options.length > 0 ? q.options : ["選項一", "選項二", "選項三", "選項四"];
      openParagraphs.push(
        makeParagraph(opts.map((o) => `${sym} ${o}`).join("　　"), {
          size: 25,
          indent: { left: 420 },
          spaceBefore: isCompact ? 10 : 15,
          spaceAfter: isCompact ? 45 : 70
        })
      );
    } else if (q.type === "media") {
      if (enablePage3) {
        const mediaBoxTable = makeFixedTable([4200, 6266], [
          new TableRow({
            height: { value: 2100, rule: HeightRule.ATLEAST },
            children: [
              makeTableCell(
                makeParagraph("【預留圖文評量圖片框】\n（請插入或貼上測驗圖片）", { size: 22, align: AlignmentType.CENTER, line: 280 }),
                { widthDxa: 4200, margins: { top: 100, bottom: 100, left: 100, right: 100 } }
              ),
              makeTableCell(
                [
                  makeParagraph("作答欄：", { bold: true, size: 25, spaceAfter: 120 }),
                  makeParagraph("＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿", { size: 25, spaceAfter: 140 }),
                  makeParagraph("＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿", { size: 25 })
                ],
                { widthDxa: 6266, margins: { top: 100, bottom: 100, left: 120, right: 120 } }
              )
            ]
          })
        ], {
          borders: { top: dashedBorder, bottom: dashedBorder, left: dashedBorder, right: dashedBorder, insideVertical: dashedBorder, insideHorizontal: dashedBorder }
        });
        openParagraphs.push(mediaBoxTable, makeParagraph("", { size: 6, spaceBefore: 30, spaceAfter: 30 }));
      } else {
        openParagraphs.push(
          makeParagraph("[ 圖片提示區 ]　作答：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿", {
            size: 25,
            indent: { left: 420 },
            spaceBefore: 15,
            spaceAfter: 70
          })
        );
      }
    } else {
      openParagraphs.push(
        makeParagraph("＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿", {
          size: 25,
          indent: { left: 420 },
          spaceBefore: isCompact ? 10 : 20,
          spaceAfter: isCompact ? 45 : 70
        })
      );
    }
  });

  const ex = s.benefitExamples || {};
  const satItems = [
    "1. 精神症狀改善助益",
    `2. 認知層面改善助益${ex.cognitive || ""}`,
    `3. 家事／生活處理技巧助益${ex.lifeSkill || ""}`,
    `4. 休閒安排助益${ex.leisure || ""}`,
    `5. 社交互動助益${ex.social || ""}`,
    "6. 本活動氛圍和內容豐富度",
    "7. 本活動地點和時間安排",
    "8. 本活動帶領者的滿意度",
    "9. 本活動整體活動流暢度"
  ];

  const satTable = makeFixedTable(likertWidths, [
    new TableRow({
      height: { value: likertHeaderH, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell(makeParagraph("內　　容", { bold: true, size: 26, align: AlignmentType.CENTER }), { widthDxa: 5234, margins: surveyCellMargins }),
        makeTableCell(makeParagraph("非常滿意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
        makeTableCell(makeParagraph("滿意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
        makeTableCell(makeParagraph("尚可", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
        makeTableCell(makeParagraph("不滿意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthDxa: 1047, margins: surveyCellMargins }),
        makeTableCell(makeParagraph("非常不滿意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthDxa: 1047, margins: surveyCellMargins })
      ]
    }),
    ...satItems.map(
      (txt) =>
        new TableRow({
          height: { value: likertRowH, rule: HeightRule.ATLEAST },
          children: [
            makeTableCell(makeParagraph(txt, { size: 25, line: isCompact ? 280 : 310 }), { widthDxa: 5234, margins: surveyCellMargins }),
            makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
            makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
            makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthDxa: 1046, margins: surveyCellMargins }),
            makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthDxa: 1047, margins: surveyCellMargins }),
            makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthDxa: 1047, margins: surveyCellMargins })
          ]
        })
    )
  ]);

  const boxMargins = isCompact ? { top: 85, bottom: 85, left: 120, right: 120 } : { top: 120, bottom: 120, left: 140, right: 140 };
  const suggestionBox = makeFixedTable([A4_CONTENT_DXA], [
    new TableRow({
      height: { value: isCompact ? 1350 : 1850, rule: HeightRule.ATLEAST },
      children: [
        makeTableCell([
          makeParagraph("針對本次活動可調整的地方或其他建議，以提供活動修正參考：", { bold: true, size: 28, spaceAfter: 60 }),
          makeParagraph("□沒有　□有，建議及感想：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿", { size: 28, line: isCompact ? 360 : 400 })
        ], { widthDxa: A4_CONTENT_DXA, margins: boxMargins })
      ]
    })
  ]);

  const p2Children = [];
  if (enablePage3) {
    // 勾選第 3 頁圖文評量附頁時，第七大題強制換頁獨立成第 3 頁正面
    p2Children.push(new Paragraph({ children: [new PageBreak()] }));
  }
  p2Children.push(
    makeParagraph("七、疾病復元助益與整體滿意度表（請勾選 ✓）：", {
      bold: true,
      size: 28,
      spaceBefore: enablePage3 ? 120 : 200,
      spaceAfter: 70,
      line: enablePage3 ? 360 : 340,
      lineRule: enablePage3 ? atLeastRule : undefined
    }),
    satTable,
    makeParagraph("", { size: 6, spaceBefore: 35, spaceAfter: 35 }),
    suggestionBox
  );

  if (!s.festivalDeleted) {
    const festBox = makeFixedTable([A4_CONTENT_DXA], [
      new TableRow({
        height: { value: isCompact ? 1850 : 2400, rule: HeightRule.ATLEAST },
        children: [
          makeTableCell([
            makeParagraph(s.festivalPrompt || "", { bold: true, size: 28, spaceAfter: 60 }),
            ...makeHangingParagraphs(s.festivalItems || "", { size: 28, line: isCompact ? 340 : 380, spaceBefore: 25, spaceAfter: 25 })
          ], { widthDxa: A4_CONTENT_DXA, margins: boxMargins })
        ]
      })
    ]);
    p2Children.push(makeParagraph("", { size: 6, spaceBefore: 35, spaceAfter: 35 }), festBox);
  }
  p2Children.push(makeParagraph("~ 感謝您的參與 ~", { bold: true, size: 32, align: AlignmentType.CENTER, spaceBefore: isCompact ? 120 : 180 }));

  return new Document({
    sections: [
      {
        properties: getA4PageSectionConfig(),
        children: [
          makeParagraph("活動滿意度調查表", { bold: true, size: 36, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 160, line: 360, lineRule: atLeastRule }),
          makeParagraph("　　" + s.greeting, { size: 26, line: isCompact ? 290 : 316 }),
          makeParagraph("奇美醫學中心精神醫學部職能治療室", { bold: true, size: 26, align: AlignmentType.RIGHT, spaceAfter: isCompact ? 45 : 65 }),
          makeParagraph(`一、疾病復元重要性自評${s.importanceExample || ""}：`, { bold: true, size: 28, spaceBefore: isCompact ? 35 : 50 }),
          makeParagraph("(低重要)　1　2　3　4　5　6　7　8　9　10　(高重要)", { bold: true, size: 28, align: AlignmentType.CENTER, spaceAfter: isCompact ? 45 : 65 }),
          makeParagraph(`二、活動投入程度自評${s.engagementExample || ""}：`, { bold: true, size: 28, spaceBefore: isCompact ? 35 : 50 }),
          makeParagraph("(低投入)　1　2　3　4　5　6　7　8　9　10　(高投入)", { bold: true, size: 28, align: AlignmentType.CENTER, spaceAfter: isCompact ? 45 : 65 }),
          makeParagraph("三、社會資源運用自評表（請勾選 ✓）：", { bold: true, size: 28, spaceBefore: isCompact ? 45 : 65, spaceAfter: isCompact ? 35 : 50 }),
          resourceTable,
          makeParagraph("認知與知識面開放問答（請作答）：", { bold: true, size: 28, spaceBefore: isCompact ? 60 : 85, spaceAfter: isCompact ? 25 : 35 }),
          ...openParagraphs,
          ...p2Children
        ]
      }
    ]
  });
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function downloadCurrentDocx() {
  if (!window.docx) {
    alert("docx.js 尚未載入完成，請檢查網路連線後重試。");
    return;
  }
  harvestDomEdits();
  const base = (currentActivity.Title || "OT活動").replace(/[\\/:*?"<>|]/g, "_");
  const map = {
    plan: { fn: buildPlanDocx, name: `${base}_1_活動企劃書與紀錄.docx` },
    intent: { fn: buildIntentDocx, name: `${base}_2_活動意向書.docx` },
    consent: { fn: buildConsentDocx, name: `${base}_3_家屬同意書.docx` },
    survey: { fn: buildSurveyDocx, name: `${base}_4_滿意度調查表.docx` }
  };
  const target = map[activeTab];
  const blob = await window.docx.Packer.toBlob(target.fn());
  triggerBlobDownload(blob, target.name);
}

async function downloadAllDocxBundle() {
  if (!window.docx) {
    alert("docx.js 尚未載入完成，請檢查網路連線。");
    return;
  }
  harvestDomEdits();
  const base = (currentActivity.Title || "OT活動").replace(/[\\/:*?"<>|]/g, "_");
  const docs = [
    { name: `${base}_1_活動企劃書與紀錄.docx`, doc: buildPlanDocx() },
    { name: `${base}_2_活動意向書.docx`, doc: buildIntentDocx() },
    { name: `${base}_3_家屬同意書.docx`, doc: buildConsentDocx() },
    { name: `${base}_4_滿意度調查表.docx`, doc: buildSurveyDocx() }
  ];

  if (window.JSZip) {
    const zip = new window.JSZip();
    for (const item of docs) {
      const blob = await window.docx.Packer.toBlob(item.doc);
      zip.file(item.name, blob);
    }
    const zipBlob = await zip.generateAsync({ type: "blob" });
    triggerBlobDownload(zipBlob, `${base}_全套四份公文.zip`);
  } else {
    for (const item of docs) {
      const blob = await window.docx.Packer.toBlob(item.doc);
      triggerBlobDownload(blob, item.name);
    }
  }
}

// ============================================================================
// 7. 事件綁定、頂部視圖切換與初始化
// ============================================================================
function switchTopView(viewName) {
  const lobby = document.getElementById("view-lobby");
  const editor = document.getElementById("view-editor");
  const btnLobby = document.getElementById("nav-btn-lobby");
  const btnEditor = document.getElementById("nav-btn-editor");

  if (viewName === "lobby") {
    lobby.classList.remove("hidden");
    editor.classList.add("hidden");
    btnLobby.className = "top-view-btn px-4 py-2.5 rounded-xl bg-[#0F766E] text-white font-bold text-base flex items-center gap-2 shadow-sm cursor-pointer transition";
    btnEditor.className = "top-view-btn px-4 py-2.5 rounded-xl bg-white hover:bg-[#E4F2F3] text-[#132529] border border-[#9CCED3] font-bold text-base flex items-center gap-2 cursor-pointer transition";
    renderLobbyCards();
  } else {
    lobby.classList.add("hidden");
    editor.classList.remove("hidden");
    btnEditor.className = "top-view-btn px-4 py-2.5 rounded-xl bg-[#0F766E] text-white font-bold text-base flex items-center gap-2 shadow-sm cursor-pointer transition";
    btnLobby.className = "top-view-btn px-4 py-2.5 rounded-xl bg-white hover:bg-[#E4F2F3] text-[#132529] border border-[#9CCED3] font-bold text-base flex items-center gap-2 cursor-pointer transition";
  }
}

function switchTab(tabName) {
  activeTab = tabName;
  document.querySelectorAll(".tab-pane").forEach((pane) => pane.classList.add("hidden"));
  document.getElementById(`tab-${tabName}`).classList.remove("hidden");

  document.querySelectorAll(".doc-tab-btn").forEach((btn) => {
    const isTarget = btn.getAttribute("data-tab") === tabName;
    btn.className = isTarget
      ? "doc-tab-btn px-4 py-2.5 rounded-xl font-black text-base bg-[#0F766E] text-white cursor-pointer transition"
      : "doc-tab-btn px-4 py-2.5 rounded-xl font-bold text-base bg-white text-[#132529] border border-[#9CCED3] hover:bg-[#E4F2F3] cursor-pointer transition";
  });
}

document.getElementById("nav-btn-lobby").addEventListener("click", () => switchTopView("lobby"));
document.getElementById("nav-btn-editor").addEventListener("click", () => switchTopView("editor"));
document.getElementById("lobby-new-event-btn").addEventListener("click", () => {
  resetEditorToBlank();
  switchTopView("editor");
  document.getElementById("inp-title").focus();
});
document.getElementById("lobby-search-input").addEventListener("input", renderLobbyCards);

document.querySelectorAll(".doc-tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
});

// 自訂治療目標 Chips 新增
document.getElementById("add-custom-goal-btn").addEventListener("click", () => {
  const inp = document.getElementById("custom-goal-input");
  const val = inp.value.trim();
  if (!val) return;
  if (!DEFAULT_GOAL_CHIPS.includes(val) && !customGoalChips.includes(val)) {
    customGoalChips.push(val);
    saveCustomGoals();
  }
  selectedGoals.add(val);
  inp.value = "";
  renderGoalChips();
});

// 清除第 2 頁個資欄位按鈕
document.getElementById("clear-pii-btn").addEventListener("click", () => {
  if (!currentActivity) return;
  currentActivity.AI_JSON.plan.observation =
    "活動觀察記錄或特殊表現：\n【出席狀況】應到 ___ 人，實到 ___ 人。\n（已清空個資欄位，請於下載 Word 後於院內電腦編輯）\n\n";
  currentActivity.AI_JSON.plan.reflection =
    "檢討建議與回饋：\n1. 動線與時間掌控：\n2. 安全與突發狀況處理：\n3. 下次活動調整建議：";
  renderActivityPreview(currentActivity);
  document.getElementById("generate-status").textContent = "🧹 已清空第 2 頁課後觀察與回饋欄位！";
});

// 主表單 AI 一鍵生成五合一企劃
document.getElementById("activity-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = readFormInputs();
  const btn = document.getElementById("generate-btn");
  const statusEl = document.getElementById("generate-status");

  btn.disabled = true;
  btn.classList.add("opacity-70");
  setGenerateProgress(
    12,
    settings.geminiKey
      ? "⏳ [1/3] 準備呼叫極速 Gemini Flash 模型…"
      : "⏳ 未填寫 Gemini API Key，正在以臨床智慧範本產生五合一企劃…"
  );

  try {
    const aiData = settings.geminiKey ? await generateWithGemini(input) : buildSmartTemplate(input);

    const finalLocation = aiData.autoLocation || input.location;
    const finalTransport = aiData.autoTransport || input.transport;
    if (input.locationWasBlank) document.getElementById("inp-location").value = finalLocation;
    if (input.transportWasBlank) document.getElementById("inp-transport").value = finalTransport;

    const existingId = currentActivity?.Activity_ID && currentActivity.Activity_ID !== "尚未建立"
      ? currentActivity.Activity_ID
      : `act_${Date.now()}`;
    const activityId = existingId;

    const newActivity = {
      Activity_ID: activityId,
      Created_At: currentActivity?.Created_At || new Date().toISOString(),
      Date: input.date,
      Time: input.time,
      Title: input.title,
      Location: finalLocation,
      Cost_Info: input.cost,
      Transport: finalTransport,
      AI_JSON: { ...aiData, notes: input.notes },
      Attendance_Count: currentActivity?.Attendance_Count || "",
      Satisfaction_Avg: currentActivity?.Satisfaction_Avg || "",
      Status: currentActivity?.Status === "已結案" ? "已結案" : "籌備中"
    };

    selectedHistoryId = newActivity.Activity_ID;
    upsertCache(newActivity);
    renderActivityPreview(newActivity);
    setGenerateProgress(92, "⚡ 正在存入 Google 試算表並鎖定活動編號…");
    const syncRes = await syncActivityToGAS(newActivity);
    const lockedId = syncRes?.id || newActivity.Activity_ID;

    const activeModelLabel = settings.geminiModel && settings.geminiModel !== "auto"
      ? settings.geminiModel
      : (settings.resolvedGeminiModel || "極速模型");

    setGenerateProgress(
      100,
      settings.geminiKey
        ? `✅ AI 五合一企劃生成完成並已存檔！（${lockedId}｜模型：${activeModelLabel}）`
        : `✅ 已生成臨床範本企劃（${lockedId}），可至「系統設定」填入 Gemini API Key 啟用極速 AI 客製。`
    );
  } catch (err) {
    console.error(err);
    setGenerateProgress(
      100,
      `⚠️ 生成發生錯誤：${err.message}（已改用智慧範本載入）`
    );
    const fallback = buildSmartTemplate(input);
    const activityId = currentActivity?.Activity_ID && currentActivity.Activity_ID !== "尚未建立"
      ? currentActivity.Activity_ID
      : `act_${Date.now()}`;
    const newActivity = {
      Activity_ID: activityId,
      Created_At: new Date().toISOString(),
      Date: input.date,
      Time: input.time,
      Title: input.title,
      Location: input.location,
      Cost_Info: input.cost,
      Transport: input.transport,
      AI_JSON: { ...fallback, notes: input.notes },
      Status: "籌備中"
    };
    selectedHistoryId = newActivity.Activity_ID;
    upsertCache(newActivity);
    renderActivityPreview(newActivity);
    await syncActivityToGAS(newActivity);
  } finally {
    btn.disabled = false;
    btn.classList.remove("opacity-70");
    setTimeout(() => {
      const wrap = document.getElementById("generate-progress-wrap");
      if (wrap) wrap.classList.add("hidden");
    }, 1800);
  }
});

document.getElementById("fill-sample-btn").addEventListener("click", () => {
  document.getElementById("inp-category").value = "社區適應與生活實境";
  document.getElementById("inp-title").value = "台南三井 Outlet 社區適應外出";
  document.getElementById("inp-date").value = "115年12月20日";
  document.getElementById("inp-time").value = "13:00-16:30";
  document.getElementById("inp-location").value = "MITSUI OUTLET PARK 台南（台南市歸仁區歸仁大道101號）";
  document.getElementById("inp-cost").value = "午餐自理、車資愛心卡（建議帶 300-500 元零用金）";
  document.getElementById("inp-transport").value = "大台南公車 / 臺鐵沙崙線";
  document.getElementById("inp-leader").value = "李宜峰職能治療師";
  document.getElementById("inp-notes").value = "請穿著統一藍色團體服、自備環保水壺與愛心卡，中午 12:45 於本院門診大廳集合出發。";
});

document.getElementById("history-select").addEventListener("change", function () {
  const id = this.value;
  if (!id) {
    resetEditorToBlank();
    return;
  }
  const found = cachedActivities.find((a) => a.Activity_ID === id);
  if (found) loadActivityIntoEditor(found);
});

document.getElementById("refresh-list-btn").addEventListener("click", fetchActivityListFromGAS);

document.getElementById("save-edits-btn").addEventListener("click", async () => {
  if (!currentActivity) return;
  if (!currentActivity.Activity_ID || currentActivity.Activity_ID === "尚未建立") {
    currentActivity.Activity_ID = `act_${Date.now()}`;
  }

  // 途徑 B（手動存檔）：同步左側表單手動填寫內容 ＋ 右側 contenteditable 文件微調
  const leftTitle = document.getElementById("inp-title").value.trim();
  const leftDate = document.getElementById("inp-date").value.trim();
  const leftTime = document.getElementById("inp-time").value.trim();
  const leftLoc = document.getElementById("inp-location").value.trim();
  const leftCost = document.getElementById("inp-cost").value.trim();
  const leftTrans = document.getElementById("inp-transport").value.trim();
  const leftLeader = document.getElementById("inp-leader").value.trim();
  const leftNotes = document.getElementById("inp-notes").value.trim();
  const leftCat = document.getElementById("inp-category").value;

  harvestDomEdits();

  if (leftTitle) {
    currentActivity.Title = leftTitle;
    if (!currentActivity.AI_JSON.plan.topic) currentActivity.AI_JSON.plan.topic = leftTitle;
    if (!currentActivity.AI_JSON.intent.title || currentActivity.AI_JSON.intent.title.includes("＿＿＿＿")) {
      currentActivity.AI_JSON.intent.title = `${leftTitle} 意向書`;
    }
    if (!currentActivity.AI_JSON.consent.title || currentActivity.AI_JSON.consent.title.includes("＿＿＿＿")) {
      currentActivity.AI_JSON.consent.title = leftTitle;
      currentActivity.AI_JSON.consent.slipTitle = leftTitle;
    }
  }
  if (leftDate) currentActivity.Date = formatROCDate(leftDate);
  if (leftTime) currentActivity.Time = leftTime;
  if (leftDate || leftTime) {
    const dt = `${currentActivity.Date || ""} ${currentActivity.Time || ""}`.trim();
    if (!currentActivity.AI_JSON.plan.dateTime) currentActivity.AI_JSON.plan.dateTime = dt;
    if (!currentActivity.AI_JSON.intent.dateTime) currentActivity.AI_JSON.intent.dateTime = dt;
    if (!currentActivity.AI_JSON.consent.time) currentActivity.AI_JSON.consent.time = dt;
  }
  if (leftLoc) {
    currentActivity.Location = leftLoc;
    if (!currentActivity.AI_JSON.plan.location) currentActivity.AI_JSON.plan.location = leftLoc;
    if (!currentActivity.AI_JSON.consent.location) currentActivity.AI_JSON.consent.location = leftLoc;
  }
  if (leftCost) {
    currentActivity.Cost_Info = leftCost;
    if (!currentActivity.AI_JSON.intent.cost) currentActivity.AI_JSON.intent.cost = leftCost;
    if (!currentActivity.AI_JSON.consent.cost) currentActivity.AI_JSON.consent.cost = leftCost;
  }
  if (leftTrans) {
    currentActivity.Transport = leftTrans;
    if (!currentActivity.AI_JSON.intent.transport) currentActivity.AI_JSON.intent.transport = leftTrans;
  }
  if (leftLeader && !currentActivity.AI_JSON.plan.leaders) {
    currentActivity.AI_JSON.plan.leaders = leftLeader;
  }
  currentActivity.AI_JSON.category = leftCat;
  currentActivity.AI_JSON.notes = leftNotes;
  currentActivity.AI_JSON.goals = Array.from(selectedGoals);
  if (!currentActivity.AI_JSON.game || !Array.isArray(currentActivity.AI_JSON.game.stage3Goals) || currentActivity.AI_JSON.game.stage3Goals.length === 0) {
    const curTpl = document.getElementById("inp-promo-template")?.value || currentActivity.AI_JSON.game?.templateType || "ai_custom";
    const builtGame = buildPromoTemplateGameData(readFormInputs());
    builtGame.templateType = curTpl;
    currentActivity.AI_JSON.game = builtGame;
  }
  if (currentActivity.Status === "空白草稿") currentActivity.Status = "籌備中";

  selectedHistoryId = currentActivity.Activity_ID;
  upsertCache(currentActivity);
  renderActivityPreview(currentActivity);
  renderHistorySelect();

  const btn = document.getElementById("save-edits-btn");
  btn.disabled = true;
  const syncRes = await syncActivityToGAS(currentActivity);
  btn.disabled = false;

  document.getElementById("generate-status").textContent = syncRes?.synced
    ? `✅ 已儲存並同步至雲端！（${currentActivity.Activity_ID}）`
    : `✅ 已暫存於本機與選單（${currentActivity.Activity_ID}）`;
});

document.getElementById("download-current-docx-btn").addEventListener("click", downloadCurrentDocx);
document.getElementById("download-all-docx-btn").addEventListener("click", downloadAllDocxBundle);
document.getElementById("print-current-btn").addEventListener("click", () => {
  harvestDomEdits();
  window.print();
});

document.getElementById("copy-promo-url-btn").addEventListener("click", async () => {
  const btn = document.getElementById("copy-promo-url-btn");
  const url = document.getElementById("display-promo-url").textContent;
  try {
    await navigator.clipboard.writeText(url);
    btn.textContent = "✓ 已複製連結";
    setTimeout(() => { btn.textContent = "複製報名連結"; }, 2000);
  } catch (e) {
    prompt("請手動複製下方網址：", url);
  }
});

// 滿意度自訂題目彈窗控制
const sqModal = document.getElementById("survey-q-modal");
document.getElementById("add-survey-q-btn").addEventListener("click", () => {
  document.getElementById("sq-title").value = "";
  document.getElementById("sq-options").value = "";
  document.getElementById("sq-type").value = "short";
  document.getElementById("sq-options-wrap").classList.add("hidden");
  sqModal.classList.remove("hidden");
  sqModal.classList.add("flex");
});

document.getElementById("sq-type").addEventListener("change", function () {
  const needsOpts = this.value === "single" || this.value === "multi";
  document.getElementById("sq-options-wrap").classList.toggle("hidden", !needsOpts);
});

const closeSqModal = () => {
  sqModal.classList.add("hidden");
  sqModal.classList.remove("flex");
};
document.getElementById("close-sq-modal-btn").addEventListener("click", closeSqModal);
document.getElementById("cancel-sq-btn").addEventListener("click", closeSqModal);

document.getElementById("confirm-sq-btn").addEventListener("click", () => {
  const type = document.getElementById("sq-type").value;
  const text = document.getElementById("sq-title").value.trim() || "自訂開放／回饋題目：";
  const rawOpts = document.getElementById("sq-options").value.trim();
  const options = rawOpts
    ? rawOpts.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean)
    : ["選項一", "選項二", "選項三", "選項四"];

  harvestDomEdits();
  currentActivity.AI_JSON.survey.openQuestions.push({
    id: `oq-${Date.now()}`,
    type,
    text,
    options: type === "single" || type === "multi" ? options : []
  });
  renderSurveyOpenQuestions();
  closeSqModal();
});

document.getElementById("survey-page3-toggle").addEventListener("change", (e) => {
  if (!currentActivity) return;
  if (!currentActivity.AI_JSON.survey) currentActivity.AI_JSON.survey = {};
  currentActivity.AI_JSON.survey.enablePage3 = Boolean(e.target.checked);
  renderSurveyOpenQuestions();
  upsertCache(currentActivity);
});

document.getElementById("inp-promo-template").addEventListener("change", () => {
  if (!currentActivity) return;
  const input = readFormInputs();
  currentActivity.AI_JSON.game = buildPromoTemplateGameData(input);
  upsertCache(currentActivity);
  document.getElementById("generate-status").textContent = "✅ 已切換 15 分鐘互動網頁模板！點選「儲存線上微調」或重新生成即可同步雲端。";
});

// 滿意度第 2 頁節慶許願池快速編輯與刪除／恢復
document.getElementById("edit-festival-btn").addEventListener("click", () => {
  const currentText = currentActivity.AI_JSON.survey.festivalItems || "";
  const edited = prompt("請輸入要顯示的節慶項目（以逗號分隔，例如：中秋節, 端午節, 聖誕節）：", "中秋節, 端午節, 聖誕節");
  if (!edited) return;
  const lines = edited
    .split(/[,，、\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => `• ${name}：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿`);
  currentActivity.AI_JSON.survey.festivalItems = lines.join("\n");
  renderActivityPreview(currentActivity);
});

document.getElementById("toggle-festival-btn").addEventListener("click", () => {
  harvestDomEdits();
  currentActivity.AI_JSON.survey.festivalDeleted = true;
  renderActivityPreview(currentActivity);
});

document.getElementById("restore-festival-btn").addEventListener("click", () => {
  currentActivity.AI_JSON.survey.festivalDeleted = false;
  renderActivityPreview(currentActivity);
});

// 系統設定彈窗控制
const settingsModal = document.getElementById("settings-modal");
function updateGeminiStatusUI() {
  const statusEl = document.getElementById("gemini-model-status");
  if (!statusEl) return;
  const selVal = document.getElementById("cfg-gemini-model")?.value || settings.geminiModel || "auto";
  if (selVal !== "auto") {
    statusEl.textContent = `🔒 目前手動指定模型：${selVal}`;
  } else if (settings.resolvedGeminiModel) {
    const count = (settings.availableGeminiModels || []).length;
    statusEl.textContent = `✅ 自動偵測並鎖定最佳模型：${settings.resolvedGeminiModel}${count ? `（帳號共 ${count} 個可用模型）` : ""}`;
  } else {
    statusEl.textContent = "尚未偵測（填入 Key 後按「測試連線／偵測模型」或 AI 生成將自動偵測鎖定）";
  }
}

function openSettingsModal() {
  document.getElementById("cfg-gemini-key").value = settings.geminiKey || "";
  populateGeminiModelSelect(settings.availableGeminiModels, settings.geminiModel, settings.resolvedGeminiModel);
  document.getElementById("cfg-gas-url").value = settings.gasUrl || "";
  document.getElementById("cfg-webhook-url").value = settings.webhookUrl || "";
  document.getElementById("cfg-webhook-fallback").value = settings.webhookFallbackUrl || DEFAULT_SETTINGS.webhookFallbackUrl;
  document.getElementById("cfg-docx-font").value = settings.docxFont || "標楷體";
  document.getElementById("gas-test-result").textContent = "";
  updateGeminiStatusUI();
  settingsModal.classList.remove("hidden");
  settingsModal.classList.add("flex");
}

function closeSettingsModal() {
  settingsModal.classList.add("hidden");
  settingsModal.classList.remove("flex");
}

document.getElementById("open-settings-btn").addEventListener("click", openSettingsModal);
document.getElementById("close-settings-btn").addEventListener("click", closeSettingsModal);
document.getElementById("cancel-settings-btn").addEventListener("click", closeSettingsModal);
document.getElementById("cfg-gemini-model").addEventListener("change", updateGeminiStatusUI);

document.getElementById("test-gemini-btn").addEventListener("click", async () => {
  const key = document.getElementById("cfg-gemini-key").value.trim();
  const statusEl = document.getElementById("gemini-model-status");
  if (!key) {
    statusEl.textContent = "⚠️ 請先填入 Gemini API Key";
    return;
  }
  statusEl.textContent = "⏳ 正在向 Google API 查詢帳號支援 generateContent 的模型清單…";
  try {
    const { best, models } = await discoverGeminiModels(key);
    const chosenMode = document.getElementById("cfg-gemini-model").value || "auto";
    saveSettings({ ...settings, geminiKey: key, availableGeminiModels: models, resolvedGeminiModel: best });
    populateGeminiModelSelect(models, chosenMode, best);
    statusEl.textContent = `✅ 連線成功！已自動偵測並鎖定最佳模型：${best}（共發現 ${models.length} 個可用模型）`;
  } catch (err) {
    statusEl.textContent = `❌ 偵測失敗：${err.message}`;
  }
});

document.getElementById("save-settings-btn").addEventListener("click", async () => {
  const newKey = document.getElementById("cfg-gemini-key").value.trim();
  const selectedModel = document.getElementById("cfg-gemini-model").value || "auto";
  let resolvedBest = settings.resolvedGeminiModel || "";
  let modelList = settings.availableGeminiModels || [];

  if (newKey && newKey !== settings.geminiKey) {
    try {
      const discovered = await discoverGeminiModels(newKey);
      resolvedBest = discovered.best;
      modelList = discovered.models;
    } catch (e) {}
  }

  saveSettings({
    geminiKey: newKey,
    geminiModel: selectedModel,
    resolvedGeminiModel: resolvedBest,
    availableGeminiModels: modelList,
    gasUrl: document.getElementById("cfg-gas-url").value.trim(),
    webhookUrl: document.getElementById("cfg-webhook-url").value.trim(),
    webhookFallbackUrl: document.getElementById("cfg-webhook-fallback").value.trim() || DEFAULT_SETTINGS.webhookFallbackUrl,
    docxFont: document.getElementById("cfg-docx-font").value
  });
  closeSettingsModal();
  if (currentActivity) renderActivityPreview(currentActivity);
  fetchActivityListFromGAS();
});

document.getElementById("test-gas-btn").addEventListener("click", async () => {
  const url = document.getElementById("cfg-gas-url").value.trim();
  const out = document.getElementById("gas-test-result");
  if (!url) {
    out.className = "text-xs font-bold mt-1 text-amber-700";
    out.textContent = "⚠️ 請先貼上 GAS Web App URL";
    return;
  }
  out.className = "text-xs font-bold mt-1 text-[#0F766E]";
  out.textContent = "測試連線中…";
  try {
    const sep = url.includes("?") ? "&" : "?";
    const res = await fetch(`${url}${sep}action=ping`);
    const data = await res.json();
    const isOk = data.ok === true || data.status === "ok";
    if (isOk) {
      out.className = "text-xs font-bold mt-1 text-emerald-700";
      out.textContent = `✅ ${data.message || "GAS 雲端資料庫連線成功，資料表已就緒！"}`;
    } else {
      out.className = "text-xs font-bold mt-1 text-amber-700";
      out.textContent = `⚠️ ${data.error || data.message || "後端回傳異常狀態"}`;
    }
  } catch (err) {
    out.className = "text-xs font-bold mt-1 text-rose-700";
    out.textContent = `❌ 無法連線（請確認 GAS 已部署且存取權限為「所有人」）：${err.message}`;
  }
});

// ============================================================================
// 8. 免 AI 臨床標準積木庫（目的、8項參與矩陣、進行方式三階段、6套標準流程）
// ============================================================================
function applyLeftHeadersToCurrentPlan() {
  if (!currentActivity) currentActivity = buildBlankDraftActivity(`act_${Date.now()}`);
  const p = currentActivity.AI_JSON.plan;
  const it = currentActivity.AI_JSON.intent || (currentActivity.AI_JSON.intent = {});
  const c = currentActivity.AI_JSON.consent || (currentActivity.AI_JSON.consent = {});

  const cat = normalizeClinicalCategory(document.getElementById("inp-category")?.value || currentActivity.AI_JSON.category || "社區適應與生活實境");
  currentActivity.AI_JSON.category = cat;
  c.category = cat;

  const title = document.getElementById("inp-title")?.value.trim();
  if (title) {
    currentActivity.Title = title;
    p.groupName = title;
    p.topic = title;
    it.title = `${title} 意向書`;
    c.title = title;
    c.slipTitle = title;
  }

  const rawDate = document.getElementById("inp-date")?.value.trim();
  const fmtDate = formatROCDate(rawDate);
  const time = document.getElementById("inp-time")?.value.trim();
  if (fmtDate) currentActivity.Date = fmtDate;
  if (time) currentActivity.Time = time;
  if (fmtDate || time) {
    const dt = `${fmtDate || currentActivity.Date || ""} ${time || currentActivity.Time || ""}`.trim();
    p.dateTime = dt;
    it.dateTime = dt;
    c.time = dt;
  }

  const loc = document.getElementById("inp-location")?.value.trim();
  if (loc) {
    currentActivity.Location = loc;
    p.location = loc;
    c.location = loc;
  }

  const cost = document.getElementById("inp-cost")?.value.trim();
  if (cost) {
    currentActivity.Cost_Info = cost;
    it.cost = cost;
    c.cost = cost;
  }

  const trans = document.getElementById("inp-transport")?.value.trim();
  if (trans) {
    currentActivity.Transport = trans;
    it.transport = trans;
  }

  const leader = document.getElementById("inp-leader")?.value.trim();
  if (leader) {
    p.leaders = leader;
  }

  currentActivity.AI_JSON.goals = Array.from(selectedGoals);

  if (currentActivity.Status === "空白草稿") {
    currentActivity.Status = "籌備中";
  }
}

function syncAllDocsFromBlocksAndCategory({ applyFullSurveyBank = false } = {}) {
  if (!currentActivity) currentActivity = buildBlankDraftActivity(`act_${Date.now()}`);
  const ai = currentActivity.AI_JSON;
  const p = ai.plan || (ai.plan = {});
  const it = ai.intent || (ai.intent = {});
  const c = ai.consent || (ai.consent = {});
  const sv = ai.survey || (ai.survey = {});

  const normCat = normalizeClinicalCategory(
    document.getElementById("inp-category")?.value || ai.category || "社區適應與生活實境"
  );
  ai.category = normCat;
  c.category = normCat;
  ai.goals = Array.from(selectedGoals);

  const isIndoor = isIndoorCategory(normCat);
  const leftTitle = document.getElementById("inp-title")?.value.trim() || currentActivity.Title || "";
  const rawDate = document.getElementById("inp-date")?.value.trim() || currentActivity.Date || "";
  const fmtDate = formatROCDate(rawDate);
  const timeStr = document.getElementById("inp-time")?.value.trim() || currentActivity.Time || "";
  const locVal = document.getElementById("inp-location")?.value.trim() || currentActivity.Location || "";
  const costVal = document.getElementById("inp-cost")?.value.trim() || currentActivity.Cost_Info || "";
  const transVal = document.getElementById("inp-transport")?.value.trim() || currentActivity.Transport || "";
  const inferred = inferLocationAndTransport(leftTitle || normCat, normCat);

  let wd = "";
  if (fmtDate) {
    const parsed = parseActivityDate(fmtDate);
    if (!Number.isNaN(parsed.getTime())) wd = getWeekdayZh(parsed);
  }
  const dtLabel = fmtDate
    ? `${fmtDate}${wd ? `（${wd}）` : ""}${timeStr}`
    : (timeStr || p.dateTime || "");

  // 1) 同步 2. 意向書（活動內容＝進行方式摘要，行程說明＝活動流程重點）
  it.title = `${leftTitle || "＿＿＿＿＿＿＿＿"} 意向書`;
  if (dtLabel) it.dateTime = dtLabel;
  it.cost = costVal || it.cost || (isIndoor ? "免費參加" : "依實支付 / 愛心卡");
  it.transport = transVal || it.transport || inferred.transport;

  const methodLines = splitNumberedListLines(p.method || "")
    .map((l) => l.replace(/^\d+[\.、]\s*/, "").replace(/^【[^】]+】\s*/, "").trim())
    .filter(Boolean);
  if (methodLines.length > 0) {
    it.content = `${leftTitle ? `辦理「${leftTitle}」，` : ""}${methodLines.join("；")}`;
  } else if (leftTitle) {
    it.content = `辦理「${leftTitle}」職能治療團體活動。`;
  }

  const timelineSummary = (p.timeline || [])
    .filter((r) => (r.stage || "").trim() || (r.steps || "").trim())
    .map((r) => {
      const m = (r.minutes || "").trim();
      const s = (r.stage || "").trim();
      const st = (r.steps || "").trim();
      return `${m ? m + " " : ""}${s}${st ? "：" + st : ""}`.trim();
    })
    .join(" ➔ ");
  if (timelineSummary) {
    it.itinerary = timelineSummary;
  }

  if (!it.precautions || it.precautions === DEFAULT_INTENT_PRECAUTIONS || it.precautions === DEFAULT_INDOOR_PRECAUTIONS) {
    it.precautions = isIndoor ? DEFAULT_INDOOR_PRECAUTIONS : DEFAULT_INTENT_PRECAUTIONS;
  }

  // 2) 同步 3. 家屬同意書（活動目的＝企劃書活動目的 1. 2. 3.）
  c.title = leftTitle || "＿＿＿＿＿＿＿＿";
  c.slipTitle = leftTitle || "＿＿＿＿＿＿＿＿";
  if ((p.purpose || "").replace(/[\d\.\s]/g, "").length > 0) {
    c.purpose = p.purpose;
  }
  if (dtLabel) c.time = dtLabel;
  c.location = locVal || c.location || inferred.location;
  c.cost = costVal || c.cost || it.cost;

  // 3) 同步 4. 活動滿意度調查表（表頭活動名稱 ＋ 5大類別完整標準題庫）
  sv.greeting = `您好，感謝您參加職能治療師 ${fmtDate ? `${fmtDate}${wd ? `(${wd})` : ""} ` : ""}${timeStr ? `${timeStr} ` : ""}帶領的「${leftTitle || "＿＿＿＿＿＿＿＿"}」活動，為幫助未來活動安排能更符合大家的需求，請您撥幾分鐘的時間給我們一些回饋與建議。`;

  const hasExistingSurveyItems = (sv.resourceItems || []).some((x) => String(x || "").trim().length > 0);
  if (applyFullSurveyBank || !hasExistingSurveyItems) {
    const bank = CATEGORY_SURVEY_BANK[normCat] || CATEGORY_SURVEY_BANK["社區適應與生活實境"];
    sv.importanceExample = bank.importanceExample;
    sv.engagementExample = bank.engagementExample;
    sv.resourceItems = [...bank.resourceItems];
    const extraCustomQs = (sv.openQuestions || []).slice(5);
    sv.openQuestions = [...normalizeOpenQuestions(bank.openQuestions), ...extraCustomQs];
    sv.benefitExamples = { ...bank.benefitExamples };
  }
}

function applyPurposeBlocksToPlan() {
  if (!currentActivity) currentActivity = buildBlankDraftActivity(`act_${Date.now()}`);
  const pool = getMergedPurposeBlocks();
  const lines = selectedPurposeBlockKeys
    .map((key, idx) => {
      const item = pool.find((b) => b.id === key || b.key === key);
      return item ? `${idx + 1}. ${item.text}` : "";
    })
    .filter(Boolean);
  currentActivity.AI_JSON.plan.purpose = lines.length ? lines.join("\n") : "1. \n2. \n3. ";
  applyLeftHeadersToCurrentPlan();
  syncAllDocsFromBlocksAndCategory({ applyFullSurveyBank: false });
  renderActivityPreview(currentActivity);
  renderClinicalBuildingBlocks();
}

function applyCategoryMatrixToPlan(catKey, shouldSwitchTab = true) {
  const normalized = normalizeClinicalCategory(catKey);
  const preset = CATEGORY_MATRIX_PRESETS[normalized];
  if (!preset) return;
  if (!currentActivity) currentActivity = buildBlankDraftActivity(`act_${Date.now()}`);
  currentActivity.AI_JSON.plan.matrix = { ...preset.matrix };
  currentActivity.AI_JSON.category = normalized;
  if (!currentActivity.AI_JSON.consent) currentActivity.AI_JSON.consent = {};
  currentActivity.AI_JSON.consent.category = normalized;

  const catSel = document.getElementById("inp-category");
  if (catSel && catSel.value !== normalized) {
    catSel.value = normalized;
  }

  applyLeftHeadersToCurrentPlan();
  syncAllDocsFromBlocksAndCategory({ applyFullSurveyBank: true });
  renderActivityPreview(currentActivity);
  if (shouldSwitchTab && activeTab !== "plan") switchTab("plan");
  renderClinicalBuildingBlocks();
}

function applyCategoryPresetBundle(catKey) {
  const normalized = normalizeClinicalCategory(catKey);
  const preset = CATEGORY_MATRIX_PRESETS[normalized];
  const bundle = CATEGORY_AUTO_BLOCKS[normalized];
  if (!currentActivity) currentActivity = buildBlankDraftActivity(`act_${Date.now()}`);

  if (preset) {
    currentActivity.AI_JSON.plan.matrix = { ...preset.matrix };
  }
  currentActivity.AI_JSON.category = normalized;
  if (!currentActivity.AI_JSON.consent) currentActivity.AI_JSON.consent = {};
  currentActivity.AI_JSON.consent.category = normalized;

  if (bundle) {
    const purposePool = getMergedPurposeBlocks();
    const matchedPurposes = bundle.purposeKeys
      .map((pk) => purposePool.find((b) => b.defaultKey === pk || b.key === pk))
      .filter(Boolean);
    selectedPurposeBlockKeys = matchedPurposes.map((b) => b.id);
    if (matchedPurposes.length) {
      currentActivity.AI_JSON.plan.purpose = matchedPurposes
        .map((b, idx) => `${idx + 1}. ${b.text}`)
        .join("\n");
    }

    const methodPools = getMergedMethodBlocks();
    const allMethods = [...methodPools.prep, ...methodPools.exec, ...methodPools.fb];
    const matchedMethods = bundle.methodKeys
      .map((mk) => allMethods.find((m) => m.defaultKey === mk || m.key === mk))
      .filter(Boolean);
    selectedMethodBlockKeys = matchedMethods.map((m) => m.id);
    if (matchedMethods.length) {
      currentActivity.AI_JSON.plan.method = matchedMethods
        .map((m, idx) => `${idx + 1}. ${m.text}`)
        .join("\n");
    }

    const timelinePool = getMergedTimelinePresets();
    const matchedTimeline = timelinePool.find(
      (t) => t.rawId === bundle.timelineId || t.id === bundle.timelineId || t.id === `builtin_timeline_${bundle.timelineId}`
    );
    if (matchedTimeline) {
      selectedTimelinePresetId = matchedTimeline.id;
      currentActivity.AI_JSON.plan.timeline = matchedTimeline.rows.map((r) => ({ ...r }));
    }
  }

  applyLeftHeadersToCurrentPlan();
  syncAllDocsFromBlocksAndCategory({ applyFullSurveyBank: true });
  renderActivityPreview(currentActivity);
  renderClinicalBuildingBlocks();
}

function applyMethodBlocksToPlan() {
  if (!currentActivity) currentActivity = buildBlankDraftActivity(`act_${Date.now()}`);
  const pools = getMergedMethodBlocks();
  const allMethods = [...pools.prep, ...pools.exec, ...pools.fb];
  const chosen = allMethods.filter((m) => selectedMethodBlockKeys.includes(m.id) || selectedMethodBlockKeys.includes(m.key));
  currentActivity.AI_JSON.plan.method = chosen.length
    ? chosen.map((m, idx) => `${idx + 1}. ${m.text}`).join("\n")
    : "1. \n2. \n3. ";
  applyLeftHeadersToCurrentPlan();
  syncAllDocsFromBlocksAndCategory({ applyFullSurveyBank: false });
  renderActivityPreview(currentActivity);
  renderClinicalBuildingBlocks();
}

function applyTimelinePresetToPlan(presetId) {
  const pool = getMergedTimelinePresets();
  const preset = pool.find((t) => t.id === presetId || t.rawId === presetId);
  if (!preset) return;
  if (!currentActivity) currentActivity = buildBlankDraftActivity(`act_${Date.now()}`);
  selectedTimelinePresetId = preset.id;
  currentActivity.AI_JSON.plan.timeline = preset.rows.map((r) => ({ ...r }));
  applyLeftHeadersToCurrentPlan();
  syncAllDocsFromBlocksAndCategory({ applyFullSurveyBank: false });
  renderActivityPreview(currentActivity);
  renderClinicalBuildingBlocks();
}

function setTemplateSyncStatus(message, tone = "info") {
  const el = document.getElementById("template-sync-status");
  if (!el) return;
  if (!message) {
    el.classList.add("hidden");
    el.textContent = "";
    return;
  }
  el.classList.remove("hidden");
  el.className = `text-xs font-bold ${
    tone === "error" ? "text-rose-700" : tone === "warn" ? "text-amber-700" : "text-[#0F766E]"
  }`;
  el.textContent = message;
}

async function saveTemplateToGASAndLocal(record) {
  const normalizedRec = normalizeTemplateRecord(record) || record;
  const tempId = normalizedRec.Template_ID;

  // 先即時更新前端狀態、localStorage 並立刻重新渲染按鈕列
  const nextList = [...customTemplates];
  const idx = nextList.findIndex((t) => t.Template_ID === tempId);
  if (idx >= 0) {
    nextList[idx] = normalizedRec;
  } else {
    nextList.push(normalizedRec);
  }
  saveCustomTemplates(nextList);
  renderClinicalBuildingBlocks();

  if (!settings.gasUrl) {
    setTemplateSyncStatus(`✅ 已將「${normalizedRec.Short_Name}」儲存於本機（未設定 GAS 時僅本機生效）`, "warn");
    return;
  }

  setTemplateSyncStatus("⏳ 正在同步自訂積木至 Google 試算表 (OT_Templates)…");
  try {
    const payloadRow = {
      Block_ID: normalizedRec.Block_ID,
      id: normalizedRec.Block_ID,
      Section: normalizedRec.Section,
      section: normalizedRec.Section,
      SubSection: normalizedRec.SubSection,
      subSection: normalizedRec.SubSection,
      Label: normalizedRec.Label,
      label: normalizedRec.Label,
      Content: normalizedRec.Content,
      content: normalizedRec.Content,
      Template_ID: normalizedRec.Block_ID,
      Block_Type: normalizedRec.Block_Type,
      Short_Name: normalizedRec.Label,
      Updated_At: normalizedRec.Updated_At || new Date().toISOString()
    };
    const res = await fetch(settings.gasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "saveTemplate",
        ...payloadRow,
        template: { ...payloadRow },
        row: { ...payloadRow }
      })
    });
    const data = await res.json();
    if (!(data.ok === true || data.status === "ok")) {
      throw new Error(data.error || "GAS 儲存積木失敗");
    }

    // 取得 GAS 回傳的 id 並立即將新積木寫入 customTemplates、localStorage 與畫面按鈕列
    const returnedId = String(
      data.Block_ID ||
      data.id ||
      data.Template_ID ||
      data.template?.Block_ID ||
      data.template?.id ||
      data.template?.Template_ID ||
      data.row?.Block_ID ||
      data.row?.id ||
      tempId
    ).trim();
    const finalRecord = normalizeTemplateRecord({ ...payloadRow, Block_ID: returnedId, id: returnedId, Template_ID: returnedId });

    let syncedList = Array.isArray(data.templates)
      ? data.templates.map(normalizeTemplateRecord).filter(Boolean)
      : [...customTemplates];

    if (returnedId !== tempId) {
      syncedList = syncedList.filter((t) => t.Template_ID !== tempId);
    }
    const existingFinalIdx = syncedList.findIndex((t) => t.Template_ID === finalRecord.Template_ID);
    if (existingFinalIdx >= 0) {
      syncedList[existingFinalIdx] = finalRecord;
    } else {
      syncedList.push(finalRecord);
    }

    saveCustomTemplates(syncedList);
    renderClinicalBuildingBlocks();
    setTemplateSyncStatus(`✅ 已儲存「${finalRecord.Label}」並同步至雲端 OT_Templates（免重整已顯示於抽屜）`);
  } catch (err) {
    setTemplateSyncStatus(`⚠️ 已儲存於本機，雲端同步失敗（請確認 GAS 已更新部署）：${err.message}`, "warn");
  }
}

async function deleteTemplateFromGASAndLocal(blockMeta) {
  const ok = window.confirm(`確定要移除「${blockMeta.shortName}」積木嗎？`);
  if (!ok) return;

  const nextList = [...customTemplates];
  const idx = nextList.findIndex((t) => t.Template_ID === blockMeta.id);
  if (blockMeta.isBuiltin) {
    const tombstone = {
      Template_ID: blockMeta.id,
      Block_Type: blockMeta.blockType,
      Short_Name: "__DELETED__",
      Content: "__DELETED__",
      Updated_At: new Date().toISOString()
    };
    if (idx >= 0) nextList[idx] = tombstone;
    else nextList.push(tombstone);
  } else if (idx >= 0) {
    nextList.splice(idx, 1);
  }

  selectedPurposeBlockKeys = selectedPurposeBlockKeys.filter((k) => k !== blockMeta.id);
  selectedMethodBlockKeys = selectedMethodBlockKeys.filter((k) => k !== blockMeta.id);
  if (selectedTimelinePresetId === blockMeta.id) selectedTimelinePresetId = "";

  saveCustomTemplates(nextList);
  renderClinicalBuildingBlocks();

  if (!settings.gasUrl) {
    setTemplateSyncStatus(`✅ 已從本機移除「${blockMeta.shortName}」`, "warn");
    return;
  }

  setTemplateSyncStatus("⏳ 正在從雲端 OT_Templates 移除積木…");
  try {
    const { section, subSection } = blockTypeToSectionSub(blockMeta.blockType);
    const res = await fetch(settings.gasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "deleteTemplate",
        Block_ID: blockMeta.id,
        id: blockMeta.id,
        Template_ID: blockMeta.id,
        Section: section,
        section,
        SubSection: subSection,
        subSection,
        Block_Type: blockMeta.blockType,
        isBuiltin: Boolean(blockMeta.isBuiltin)
      })
    });
    const data = await res.json();
    if (!(data.ok === true || data.status === "ok")) {
      throw new Error(data.error || "GAS 刪除積木失敗");
    }
    if (Array.isArray(data.templates)) {
      saveCustomTemplates(data.templates.map(normalizeTemplateRecord).filter(Boolean));
      renderClinicalBuildingBlocks();
    }
    setTemplateSyncStatus(`✅ 已從雲端移除「${blockMeta.shortName}」`);
  } catch (err) {
    setTemplateSyncStatus(`⚠️ 本機已移除，雲端同步失敗：${err.message}`, "warn");
  }
}

function updateTbModalHint() {
  const typeEl = document.getElementById("tb-block-type");
  const hintEl = document.getElementById("tb-timeline-hint");
  const contentEl = document.getElementById("tb-content");
  if (!typeEl || !hintEl || !contentEl) return;
  const isTimeline = typeEl.value === "timeline";
  hintEl.classList.toggle("hidden", !isTimeline);
  contentEl.placeholder = isTimeline
    ? "15分｜集合點名與安全叮嚀\n60分｜搭乘大眾運輸前往目的地\n60分｜主題探索與分組實作"
    : "請輸入點擊積木後要填入企劃書的完整文字敘述…";
}

function openTemplateModalForCreate() {
  const modal = document.getElementById("template-block-modal");
  if (!modal) return;
  editingTemplateRecord = null;
  document.getElementById("tb-modal-title").textContent = "＋ 新增自訂積木";
  const typeEl = document.getElementById("tb-block-type");
  typeEl.disabled = false;
  typeEl.value = "purpose";
  document.getElementById("tb-short-name").value = "";
  document.getElementById("tb-content").value = "";
  updateTbModalHint();
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function openTemplateModalForEdit(blockMeta) {
  const modal = document.getElementById("template-block-modal");
  if (!modal) return;
  editingTemplateRecord = blockMeta;
  document.getElementById("tb-modal-title").textContent = "✏️ 修改積木內容";
  const typeEl = document.getElementById("tb-block-type");
  typeEl.value = blockMeta.blockType;
  typeEl.disabled = true;
  document.getElementById("tb-short-name").value = blockMeta.shortName || "";
  document.getElementById("tb-content").value = blockMeta.rawContent || "";
  updateTbModalHint();
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeTemplateModal() {
  const modal = document.getElementById("template-block-modal");
  if (!modal) return;
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

function createBlockPillElement({
  id,
  displayText,
  titleText,
  isSelected,
  selectedClass,
  onToggle,
  blockType,
  shortName,
  rawContent,
  isBuiltin
}) {
  const wrap = document.createElement("div");
  wrap.className = "block-pill-wrap";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `block-pill ${isSelected ? selectedClass : ""}`;
  btn.textContent = displayText;
  btn.title = titleText;
  btn.addEventListener("click", onToggle);
  wrap.appendChild(btn);

  if (isManagingBlocks) {
    const actions = document.createElement("span");
    actions.className = "block-manage-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "block-edit-mini";
    editBtn.title = "修改積木";
    editBtn.textContent = "✎";
    editBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openTemplateModalForEdit({ id, blockType, shortName, rawContent, isBuiltin });
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "block-del-mini";
    delBtn.title = "刪除積木";
    delBtn.textContent = "×";
    delBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteTemplateFromGASAndLocal({ id, blockType, shortName, isBuiltin });
    });

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    wrap.appendChild(actions);
  }

  return wrap;
}

function renderClinicalBuildingBlocks() {
  const manageBtn = document.getElementById("toggle-manage-blocks-btn");
  if (manageBtn) {
    manageBtn.setAttribute("aria-pressed", String(isManagingBlocks));
    manageBtn.className = isManagingBlocks
      ? "px-3 py-1.5 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-xs flex items-center gap-1 cursor-pointer shadow-sm transition"
      : "px-3 py-1.5 rounded-xl bg-white hover:bg-[#E4F2F3] border border-[#68B0B8] text-[#14535B] font-bold text-xs flex items-center gap-1 cursor-pointer transition";
    manageBtn.innerHTML = isManagingBlocks ? "<span>✅ 完成管理積木</span>" : "<span>✏️ 管理積木</span>";
  }

  // 1) 活動目的積木
  const purposeWrap = document.getElementById("block-purpose-pills");
  if (purposeWrap) {
    purposeWrap.innerHTML = "";
    getMergedPurposeBlocks().forEach((b) => {
      const isSelected = selectedPurposeBlockKeys.includes(b.id) || selectedPurposeBlockKeys.includes(b.key);
      const selectedIdx = selectedPurposeBlockKeys.indexOf(b.id);
      const orderNum = isSelected && selectedIdx >= 0 ? `${selectedIdx + 1}. ` : "";
      purposeWrap.appendChild(
        createBlockPillElement({
          id: b.id,
          displayText: `${orderNum}${b.key}`,
          titleText: b.text,
          isSelected,
          selectedClass: "selected",
          onToggle: () => {
            if (selectedPurposeBlockKeys.includes(b.id)) {
              selectedPurposeBlockKeys = selectedPurposeBlockKeys.filter((k) => k !== b.id);
            } else {
              selectedPurposeBlockKeys.push(b.id);
            }
            applyPurposeBlocksToPlan();
          },
          blockType: "purpose",
          shortName: b.key,
          rawContent: b.text,
          isBuiltin: b.isBuiltin
        })
      );
    });
  }

  // 2) 參與要求矩陣積木
  const matrixWrap = document.getElementById("block-matrix-pills");
  if (matrixWrap) {
    matrixWrap.innerHTML = "";
    const curMatrix = currentActivity?.AI_JSON?.plan?.matrix || {};
    Object.keys(CATEGORY_MATRIX_PRESETS).forEach((catKey) => {
      const preset = CATEGORY_MATRIX_PRESETS[catKey];
      const isMatch = Object.keys(preset.matrix).every((dim) => curMatrix[dim] === preset.matrix[dim]);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `block-pill ${isMatch ? "sand-selected" : ""}`;
      btn.textContent = preset.label;
      btn.addEventListener("click", () => applyCategoryMatrixToPlan(catKey, true));
      matrixWrap.appendChild(btn);
    });
  }

  // 3) 進行方式三階段積木
  const methodPools = getMergedMethodBlocks();
  const renderMethodGroup = (containerId, items) => {
    const wrap = document.getElementById(containerId);
    if (!wrap) return;
    wrap.innerHTML = "";
    items.forEach((m) => {
      const isSelected = selectedMethodBlockKeys.includes(m.id) || selectedMethodBlockKeys.includes(m.key);
      wrap.appendChild(
        createBlockPillElement({
          id: m.id,
          displayText: m.key,
          titleText: m.text,
          isSelected,
          selectedClass: "selected",
          onToggle: () => {
            if (selectedMethodBlockKeys.includes(m.id)) {
              selectedMethodBlockKeys = selectedMethodBlockKeys.filter((k) => k !== m.id);
            } else {
              selectedMethodBlockKeys.push(m.id);
            }
            applyMethodBlocksToPlan();
          },
          blockType: m.blockType,
          shortName: m.key,
          rawContent: m.text,
          isBuiltin: m.isBuiltin
        })
      );
    });
  };
  renderMethodGroup("block-method-prep-pills", methodPools.prep);
  renderMethodGroup("block-method-exec-pills", methodPools.exec);
  renderMethodGroup("block-method-fb-pills", methodPools.fb);

  // 4) 活動流程時間軸積木
  const timelinePool = getMergedTimelinePresets();
  const timelineSel = document.getElementById("block-timeline-select");
  if (timelineSel) {
    timelineSel.innerHTML = `<option value="">-- 選擇標準時間軸套餐並立即填入流程表 --</option>` +
      timelinePool.map((t) => `<option value="${t.id}">${t.label}</option>`).join("");
    timelineSel.value = selectedTimelinePresetId || "";
  }
  const timelineWrap = document.getElementById("block-timeline-pills");
  if (timelineWrap) {
    timelineWrap.innerHTML = "";
    timelinePool.forEach((t) => {
      const isSelected = selectedTimelinePresetId === t.id || selectedTimelinePresetId === t.rawId;
      timelineWrap.appendChild(
        createBlockPillElement({
          id: t.id,
          displayText: t.shortLabel,
          titleText: t.label,
          isSelected,
          selectedClass: "sand-selected",
          onToggle: () => applyTimelinePresetToPlan(t.id),
          blockType: "timeline",
          shortName: t.shortLabel,
          rawContent: formatTimelineRowsToText(t.rows),
          isBuiltin: t.isBuiltin
        })
      );
    });
  }
}

document.getElementById("add-template-block-btn")?.addEventListener("click", openTemplateModalForCreate);
document.getElementById("toggle-manage-blocks-btn")?.addEventListener("click", () => {
  isManagingBlocks = !isManagingBlocks;
  renderClinicalBuildingBlocks();
});
document.getElementById("tb-block-type")?.addEventListener("change", updateTbModalHint);
document.getElementById("close-tb-modal-btn")?.addEventListener("click", closeTemplateModal);
document.getElementById("cancel-tb-btn")?.addEventListener("click", closeTemplateModal);
document.getElementById("confirm-tb-btn")?.addEventListener("click", async () => {
  const blockType = document.getElementById("tb-block-type").value;
  const shortName = document.getElementById("tb-short-name").value.trim();
  const content = document.getElementById("tb-content").value.trim();
  if (!shortName) {
    alert("請輸入「按鈕短名稱」");
    return;
  }
  if (!content) {
    alert("請輸入「完整敘述內容」");
    return;
  }
  const targetBlockType = editingTemplateRecord ? editingTemplateRecord.blockType : blockType;
  const targetId = editingTemplateRecord ? editingTemplateRecord.id : `tpl_${Date.now()}`;
  const { section, subSection } = blockTypeToSectionSub(targetBlockType);
  const record = {
    Block_ID: targetId,
    id: targetId,
    Template_ID: targetId,
    Section: section,
    section,
    SubSection: subSection,
    subSection,
    Block_Type: targetBlockType,
    Label: shortName,
    label: shortName,
    Short_Name: shortName,
    Content: content,
    content,
    Updated_At: new Date().toISOString()
  };
  closeTemplateModal();
  await saveTemplateToGASAndLocal(record);
});

document.getElementById("clear-purpose-blocks-btn")?.addEventListener("click", () => {
  selectedPurposeBlockKeys = [];
  if (currentActivity?.AI_JSON?.plan) {
    currentActivity.AI_JSON.plan.purpose = "1. \n2. \n3. ";
    renderActivityPreview(currentActivity);
  }
  renderClinicalBuildingBlocks();
});

document.getElementById("clear-method-blocks-btn")?.addEventListener("click", () => {
  selectedMethodBlockKeys = [];
  if (currentActivity?.AI_JSON?.plan) {
    currentActivity.AI_JSON.plan.method = "1. \n2. \n3. ";
    renderActivityPreview(currentActivity);
  }
  renderClinicalBuildingBlocks();
});

document.getElementById("block-timeline-select")?.addEventListener("change", function () {
  if (this.value) {
    applyTimelinePresetToPlan(this.value);
  }
});

document.getElementById("inp-category")?.addEventListener("change", function () {
  applyCategoryPresetBundle(this.value);
});

// 初始化首次畫面：預設進入「＋ 建立全新空白活動（清空欄位）」狀態並顯示反白範例提示
(function init() {
  renderGoalChips();
  if (window.lucide) window.lucide.createIcons();

  renderHistorySelect();
  renderLobbyCards();
  resetEditorToBlank();
  renderClinicalBuildingBlocks();

  const params = new URLSearchParams(window.location.search);
  switchTopView(params.get("view") === "editor" ? "editor" : "lobby");

  fetchActivityListFromGAS();
})();
