/* ============================================================================
 * 奇美醫學中心精神醫學部職能治療室－五合一全自動活動策展與成果串接系統
 * 主控台邏輯 (app.js)
 * ============================================================================ */

const SETTINGS_KEY = "ot_system_settings_v1";
const CACHE_KEY = "ot_activities_cache_v1";
const CHECKLIST_KEY = "ot_checklist_state_v1";

const DEFAULT_SETTINGS = {
  geminiKey: "",
  geminiModel: "auto",
  resolvedGeminiModel: "",
  availableGeminiModels: [],
  gasUrl: "",
  webhookUrl: "https://unshaken-plentiful-such.ngrok-free.dev/",
  webhookFallbackUrl: "http://127.0.0.1:8080/",
  docxFont: "標楷體"
};

const PREFERRED_GEMINI_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite"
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

let settings = loadSettings();
let currentActivity = null;
let cachedActivities = loadCache();
let activeTab = "plan";

// ============================================================================
// 1. 設定與本地儲存管理
// ============================================================================
function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch (e) {}
  return { ...DEFAULT_SETTINGS };
}

function saveSettings(newSettings) {
  settings = { ...DEFAULT_SETTINGS, ...newSettings };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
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
  localStorage.setItem(CACHE_KEY, JSON.stringify(cachedActivities.slice(0, 40)));
  renderHistorySelect();
}

// ============================================================================
// 2. 日期解析（支援民國年 e.g. 115年12月20日）與 D-14 ~ D+1 計算
// ============================================================================
function parseActivityDate(dateStr) {
  const s = (dateStr || "").trim();
  const rocMatch = s.match(/(\d{2,3})\s*[年\/\-\.]\s*(\d{1,2})\s*[月\/\-\.]\s*(\d{1,2})/);
  if (rocMatch) {
    let year = parseInt(rocMatch[1], 10);
    if (year < 1911) year += 1911;
    const month = parseInt(rocMatch[2], 10) - 1;
    const day = parseInt(rocMatch[3], 10);
    const d = new Date(year, month, day);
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
  const names = ["日", "一", "二", "三", "四", "五", "六"];
  return names[dateObj.getDay()] || "";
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
    { offset: -5, tag: "D-5", label: "發放外出活動家屬同意書" },
    { offset: -2, tag: "D-2", label: "彙整保險名冊與確認車輛／交通" },
    { offset: 1, tag: "D+1", label: "回收滿意度調查表與成果結案拋轉" }
  ];

  let stateMap = {};
  try {
    stateMap = JSON.parse(localStorage.getItem(CHECKLIST_KEY) || "{}");
  } catch (e) {}
  const checkedSet = new Set(stateMap[activityId] || []);

  container.innerHTML = steps
    .map((step, i) => {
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
      try {
        map = JSON.parse(localStorage.getItem(CHECKLIST_KEY) || "{}");
      } catch (e) {}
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
// 3. 預設智慧臨床範本與 Gemini API（自動選模）生成
// ============================================================================
function readFormInputs() {
  return {
    title: document.getElementById("inp-title").value.trim() || "社區適應外出活動",
    date: document.getElementById("inp-date").value.trim() || "115年12月20日",
    time: document.getElementById("inp-time").value.trim() || "13:00-16:30",
    location: document.getElementById("inp-location").value.trim() || "社區活動場所",
    cost: document.getElementById("inp-cost").value.trim() || "午餐自理、車資愛心卡",
    transport: document.getElementById("inp-transport").value.trim() || "公車",
    leader: document.getElementById("inp-leader").value.trim() || "李宜峰職能治療師",
    notes: document.getElementById("inp-notes").value.trim()
  };
}

function buildSmartTemplate(input) {
  const dateObj = parseActivityDate(input.date);
  const wd = getWeekdayZh(dateObj);
  const shortLoc = input.location.split("（")[0].split("(")[0].trim();
  const hasUniform = /團服|團體服|制服/.test(input.notes);
  const uniformNote = hasUniform
    ? input.notes
    : "如團體無特別指定團服，請穿著寬鬆舒適之便服與運動鞋";

  return {
    plan: {
      groupName: "社區適應與生活功能訓練團體",
      leaders: `${input.leader}`,
      dateTime: `${input.date}（${wd}）${input.time}`,
      location: shortLoc,
      topic: input.title,
      purpose: `1. 透過「${input.title}」實地社區情境練習，提升學員交通搭乘、金錢預算規劃及自主消費決策能力。\n2. 促進同儕團體合作與合宜社交互動技巧，增強社區適應自信心與疾病復元動機。\n3. 練習戶外活動中之體耐力調節、自我生心理狀態監測與安全規範遵守。`,
      matrix: {
        主動性: "低-中",
        體力: "中",
        注意力: "中",
        粗動作: "低-中",
        精細動作: "低",
        知覺動作: "中",
        認知: "中-高",
        人際互動: "中-高"
      },
      method: `1. 行前暖身：出發前由治療師進行 15 分鐘互動式路線導覽、安全規範說明與預算模擬練習。\n2. 分組實作：抵達${shortLoc}後採小組結伴探索，依序完成交通感應、標示辨識與自主消費任務。\n3. 回饋總結：返院前安排休憩補水與同儕分享，引導學員覺察自我表現並填寫滿意度問卷。`,
      timeline: [
        { minutes: "20 分", stage: "報到集合與行前檢核", steps: `確認應到人數、檢查隨身證件與藥物、發放識別名牌與任務卡，重申安全規範（不可擅自脫隊）。` },
        { minutes: "40 分", stage: "交通轉乘實務體驗", steps: `搭乘「${input.transport}」，引導學員實際操作愛心卡感應、辨識站牌與乘車禮儀。` },
        { minutes: "90 分", stage: "社區場域探索與預算練習", steps: `於「${shortLoc}」分組進行定向尋寶、價格比對與自主餐飲／購物消費練習（${input.cost}）。` },
        { minutes: "25 分", stage: "同儕休憩與情緒分享", steps: `於休憩區補充水分、自我覺察體力負荷，並與同儕分享今日最滿意之體驗或戰利品。` },
        { minutes: "35 分", stage: "返程與賦歸總結", steps: `整隊清點人數搭車返院，引導學員填寫滿意度回饋並向家屬報平安。` }
      ],
      observation: "活動觀察記錄或特殊表現：\n【出席狀況】應到 ___ 人，實到 ___ 人。\n【團體觀察與個案表現】（供院內電腦填寫）：\n\n",
      reflection: "檢討建議與回饋：\n1. 動線與時間掌控：\n2. 安全與突發狀況處理：\n3. 下次活動調整建議："
    },
    intent: {
      title: `${input.title} 意向書`,
      dateTime: `${input.date}（${wd}）${input.time}`,
      content: `前往${shortLoc}進行社區生活適應、交通搭乘練習及團體社交互動體驗。`,
      cost: input.cost,
      transport: input.transport,
      itineraryNotice: `集合出發 ➔ 搭乘${input.transport}前往${shortLoc} ➔ 社區探索與餐飲預算實作 ➔ 返院總結。${input.notes ? "提醒：" + input.notes : "請自備水壺、健保卡、愛心卡與隨身藥物，並穿著輕便服裝與運動鞋。"}`
    },
    consent: {
      title: input.title,
      purpose: `本活動旨在協助學員透過「${input.title}」的實地社區體驗，練習規劃個人預算、使用大眾運輸工具及與同儕友善互動，培養獨立生活能力與正向復元信心，讓學員在安全、支持性的團體氛圍中享受社區生活。`,
      time: `${input.date}（${wd}）${input.time}`,
      meetingPlace: "奇美醫學中心精神醫學部門診大廳（請提前 15 分鐘報到）",
      location: input.location,
      cost: input.cost,
      uniformNote: uniformNote,
      slipTitle: input.title
    },
    survey: {
      greeting: `您好，感謝您參加職能治療師 ${input.date}(${wd})${input.time} 帶領的「${input.title}」活動，為幫助未來活動安排能更符合大家的需求，請您撥幾分鐘的時間給我們一些回饋與建議。`,
      importanceExample: `（例：練習外出搭車、看懂商品價格與規劃預算對我恢復正常生活的重要性）`,
      engagementExample: `（例：在「${input.title}」中我主動看路標、配合團體行動與和夥伴互動的程度）`,
      resourceItems: [
        `我學會並更熟悉前往「${shortLoc}」所需的交通工具（${input.transport}）搭乘方式`,
        `我能在活動中清楚掌握本次預算（${input.cost}）並妥善分配零用金`,
        `我知道外出遇身體不適、想上廁所或有疑問時，如何主動向治療師或工作人員求助`,
        `我能看懂場地內的指標、樓層導覽或消費標價等生活資訊`,
        `未來若自己或與家人再次前往類似社區場所，我更有信心運用今天的經驗`
      ],
      openQuestions: [
        `四、請回想今天前往「${shortLoc}」時，我們搭乘了什麼交通工具或經過了哪個重要地標？＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿`,
        `五、今天在活動中，你如何規劃與使用你的隨身零用金（或愛心卡）？請寫下一個你的聰明消費小撇步：＿＿＿＿＿＿＿＿＿＿＿＿＿`,
        `五-1、如果下次外出突然想上廁所或覺得有點累，應該要先怎麼做才最安全？＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿`,
        `六、今天在「${input.title}」活動裡，你最喜歡或印象最深刻的一個時刻是什麼？＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿`,
        `六-1、請寫下一位今天陪你一起參與活動的夥伴名字（或代號），並稱讚他一個優點：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿`
      ],
      benefitExamples: {
        cognitive: "（例：記住集合時間與地點、計算零用金餘額）",
        lifeSkill: "（例：使用愛心卡搭車、自己點餐付款與整理隨身物品）",
        leisure: "（例：認識社區休閒去處、享受戶外逛街放鬆心情）",
        social: "（例：主動跟同學聊天、遵守團體規範與互相照應）"
      }
    },
    game: {
      highlights: {
        date: `${input.date}（${wd}）`,
        meetingTime: input.time.split("-")[0] || "13:00",
        location: shortLoc,
        feature: `跟著治療師與夥伴一起搭乘「${input.transport}」前往${shortLoc}，練習自主規劃預算（${input.cost}）並享受自在的社區適應時光！`
      },
      stage1Quiz: [
        {
          q: `本次「${input.title}」預定出發的日期與時間是什麼時候呢？`,
          options: [
            `${input.date}（${wd}）${input.time}`,
            `下個月凌晨 04:00 摸黑出發`,
            `週三半夜 11:30 集合`
          ],
          answerIdx: 0,
          revealTitle: "📅 任務日期與時間解鎖",
          revealText: `沒錯！就是 ${input.date}（${wd}）${input.time}，記得提前 15 分鐘到大廳集合喔！`
        },
        {
          q: `這次我們的目的地是哪裡？將搭乘什麼交通工具前往？`,
          options: [
            `搭熱氣球飛去阿里山`,
            `前往 ${shortLoc}（交通：${input.transport}）`,
            `騎腳踏車去台北 101`
          ],
          answerIdx: 1,
          revealTitle: "📍 目的地與交通解鎖",
          revealText: `賓果！我們要一起搭乘「${input.transport}」前往「${shortLoc}」，沿途輕鬆看風景！`
        },
        {
          q: `關於本次活動的費用與隨身準備，下列哪一項最正確？`,
          options: [
            `${input.cost}，並帶好健保卡與開水`,
            `要帶十萬元現金在身上`,
            `什麼證件和藥物都不用帶`
          ],
          answerIdx: 0,
          revealTitle: "🎒 活動亮點與裝備解鎖",
          revealText: `太棒了！費用為「${input.cost}」，輕便裝備帶齊，就能安心出發！`
        }
      ],
      stage2Challenges: [
        {
          title: "情境挑戰 1：車資與零用金預算模擬",
          scenario: `本次活動須知為「${input.cost}」，出門前檢查錢包時，以下哪一種準備方式最適合？`,
          options: [
            { text: "確認愛心卡／零錢足夠，帶適量預算（約 300–500 元）並把貴重證件放進內袋", isCorrect: true, feedback: "完全正確！先確認車資與適量零用金，既能自主購物又安全無負擔。" },
            { text: "把全部存款提領出來帶在手上逛街", isCorrect: false, feedback: "帶太多現金容易遺失或增加心理壓力，建議帶適量零用金就好喔！" },
            { text: "不帶錢也不帶卡，到現場再說", isCorrect: false, feedback: "沒有車資或水錢會讓自己緊張，出發前先檢查錢包最安心！" }
          ]
        },
        {
          title: "情境挑戰 2：外出安全與自我照顧應變",
          scenario: `在「${shortLoc}」逛到一半時，如果突然覺得肚子不舒服、很想上廁所或有點頭暈，應該怎麼做？`,
          options: [
            { text: "自己默默跑掉去別的樓層躲起來", isCorrect: false, feedback: "千萬不可以擅自脫隊！這樣治療師和夥伴會找不到你而很擔心喔。" },
            { text: "馬上跟旁邊的治療師、工作人員或組長說一聲，請大家稍等或陪同前往休息／廁所", isCorrect: true, feedback: "答對了！主動告知工作人員是保護自己安全最棒的做法，大家都會互相照應！" },
            { text: "硬撐著不說，忍耐到回醫院為止", isCorrect: false, feedback: "身體不舒服千萬別硬撐，隨時舉手說出來，我們會立刻協助你休息！" }
          ]
        }
      ],
      stage3Goals: [
        `練習自己看路標／樓層圖，順利找到目的地`,
        `在預算內完成一次自己挑選的餐點或小物消費`,
        `主動跟至少兩位夥伴聊天互動，並隨時照顧自己的體力`
      ]
    }
  };
}

// ============================================================================
// 3-B. Gemini 模型自動偵測與智慧選模 (Auto-Model Discovery)
// ============================================================================
function pickBestGeminiModel(modelIds) {
  if (!Array.isArray(modelIds) || modelIds.length === 0) return "";

  const isLegacyOrNonText = (id) =>
    /embedding|aqa|imagen|veo|tts|native-audio|robotics|computer-use|gemini-1\.|gemini-2\.0|gemini-2\.5/i.test(id);

  const modernTextModels = modelIds.filter((id) => /^gemini-/i.test(id) && !isLegacyOrNonText(id));
  const pool = modernTextModels.length > 0 ? modernTextModels : modelIds.filter((id) => /^gemini-/i.test(id));

  // 1. 依優先順序尋找：gemini-4-hydrogen -> 3.8-flash -> 3.6-flash -> 3.5-flash-lite
  for (const pref of PREFERRED_GEMINI_MODELS) {
    const exact = pool.find((id) => id === pref);
    if (exact) return exact;
    const prefixed = pool.find((id) => id.startsWith(pref + "-"));
    if (prefixed) return prefixed;
  }

  // 2. 若無精確命中，優先挑選列表中最新的 hydrogen 或 flash 系列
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
      const aH = /hydrogen/i.test(a) ? 1 : 0;
      const bH = /hydrogen/i.test(b) ? 1 : 0;
      return bH - aH;
    });

  if (hydrogenOrFlash.length > 0) return hydrogenOrFlash[0];
  return pool[0] || modelIds[0];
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

  const best = pickBestGeminiModel(ids);
  return { best, models: ids };
}

function populateGeminiModelSelect(models, currentSelection, resolvedBest) {
  const sel = document.getElementById("cfg-gemini-model");
  if (!sel) return;
  const uniqueModels = Array.from(new Set([...(models || []), ...PREFERRED_GEMINI_MODELS]));
  const autoLabel = resolvedBest
    ? `🤖 自動智慧選模（目前鎖定：${resolvedBest}）`
    : "🤖 自動智慧選模（gemini-4-hydrogen ➔ 3.8-flash ➔ 3.6-flash ➔ 3.5-flash-lite）";

  sel.innerHTML =
    `<option value="auto">${autoLabel}</option>` +
    uniqueModels.map((m) => `<option value="${m}">${m}</option>`).join("");

  sel.value = currentSelection && (currentSelection === "auto" || uniqueModels.includes(currentSelection))
    ? currentSelection
    : "auto";
}

async function resolveActiveGeminiModel(forceRefresh = false) {
  const mode = settings.geminiModel || "auto";
  if (mode !== "auto") {
    return mode;
  }
  if (!forceRefresh && settings.resolvedGeminiModel) {
    return settings.resolvedGeminiModel;
  }
  const { best, models } = await discoverGeminiModels(settings.geminiKey);
  saveSettings({
    ...settings,
    availableGeminiModels: models,
    resolvedGeminiModel: best
  });
  return best;
}

async function generateWithGemini(input) {
  const modelId = await resolveActiveGeminiModel(false);
  const statusEl = document.getElementById("generate-status");
  if (statusEl) {
    statusEl.textContent = `⏳ 正在呼叫自動鎖定模型（${modelId}）生成五合一臨床企劃…`;
  }

  const dateObj = parseActivityDate(input.date);
  const wd = getWeekdayZh(dateObj);
  const shortLoc = input.location.split("（")[0].split("(")[0].trim();

  const prompt = `你是奇美醫學中心精神醫學部資深職能治療師，請根據以下活動資訊，為我一次生成「五合一臨床活動策展 JSON」，語氣需專業、溫暖、具精神復健與去汙名化復元觀點，繁體中文輸出：
- 活動主題：${input.title}
- 活動日期：${input.date}（星期${wd}）
- 活動時間：${input.time}
- 活動地點與地址：${input.location}
- 費用明細：${input.cost}
- 交通方式：${input.transport}
- 帶領者：${input.leader}
- 補充備註：${input.notes || "無"}

請嚴格回傳一個 JSON 物件（不要 markdown 圍欄），結構如下：
{
  "plan": {
    "groupName": "團體名稱（例如：社區適應與生活功能訓練團體）",
    "leaders": "${input.leader}",
    "dateTime": "${input.date}（${wd}）${input.time}",
    "location": "${shortLoc}",
    "topic": "${input.title}",
    "purpose": "1. 臨床目的1\\n2. 臨床目的2\\n3. 臨床目的3（必須以 1. 2. 3. 條列式分段呈現）",
    "matrix": {
      "主動性": "低或低-中或中或中-高或高",
      "體力": "低或低-中或中或中-高或高",
      "注意力": "低或低-中或中或中-高或高",
      "粗動作": "低或低-中或中或中-高或高",
      "精細動作": "低或低-中或中或中-高或高",
      "知覺動作": "低或低-中或中或中-高或高",
      "認知": "低或低-中或中或中-高或高",
      "人際互動": "低或低-中或中或中-高或高"
    },
    "method": "1. 行前暖身方式\\n2. 活動進行方式\\n3. 返院總結方式（必須以 1. 2. 3. 條列式分段呈現）",
    "timeline": [
      { "minutes": "例如 20 分", "stage": "階段名稱", "steps": "具體步驟與治療師引導重點" }
    ]
  },
  "intent": {
    "title": "${input.title} 意向書",
    "dateTime": "${input.date}（${wd}）${input.time}",
    "content": "簡明易懂的活動內容說明（45字內）",
    "cost": "${input.cost}",
    "transport": "${input.transport}",
    "itineraryNotice": "行程時間摘要與行前注意事項（70字內）"
  },
  "consent": {
    "title": "${input.title}",
    "purpose": "寫給家屬看的溫馨正向復元目的敘述（80-120字）",
    "time": "${input.date}（${wd}）${input.time}",
    "meetingPlace": "奇美醫學中心精神醫學部門診大廳（請提前15分鐘集合）",
    "location": "${input.location}",
    "cost": "${input.cost}",
    "uniformNote": "依補充備註決定是否穿著團服，無特別指定則寫依團體規範穿著",
    "slipTitle": "${input.title}"
  },
  "survey": {
    "greeting": "您好，感謝您參加職能治療師 ${input.date}(${wd})${input.time} 帶領的「${input.title}」活動，為幫助未來活動安排能更符合大家的需求，請您撥幾分鐘的時間給我們一些回饋與建議。",
    "importanceExample": "（依本次主題撰寫括號舉例，如：（例：...））",
    "engagementExample": "（依本次主題撰寫括號舉例，如：（例：...））",
    "resourceItems": ["5句具體的能力或資源運用自評敘述"],
    "openQuestions": [
      "四、依主題設計的認知記憶問題：＿＿＿＿＿＿＿＿＿＿",
      "五、依主題設計的生活應用問題：＿＿＿＿＿＿＿＿＿＿",
      "五-1、依主題設計的安全應變問題：＿＿＿＿＿＿＿＿＿＿",
      "六、依主題設計的正向體驗問題：＿＿＿＿＿＿＿＿＿＿",
      "六-1、同儕正向稱讚提問（寫下一位夥伴並稱讚優點）：＿＿＿＿＿＿＿＿＿＿"
    ],
    "benefitExamples": {
      "cognitive": "（依主題撰寫括號舉例）",
      "lifeSkill": "（依主題撰寫括號舉例）",
      "leisure": "（依主題撰寫括號舉例）",
      "social": "（依主題撰寫括號舉例）"
    }
  },
  "game": {
    "highlights": {
      "date": "${input.date}（${wd}）",
      "meetingTime": "${input.time.split("-")[0] || input.time}",
      "location": "${shortLoc}",
      "feature": "15分鐘互動頁用的親切白話亮點介紹"
    },
    "stage1Quiz": [
      {
        "q": "題目1",
        "options": ["選項A", "選項B", "選項C"],
        "answerIdx": 0,
        "revealTitle": "解鎖卡片標題",
        "revealText": "答對後揭曉的日期/時間/地點/亮點資訊"
      }
    ],
    "stage2Challenges": [
      {
        "title": "情境挑戰標題",
        "scenario": "預算或外出安全情境題幹",
        "options": [
          { "text": "選項1", "isCorrect": true, "feedback": "鼓勵回饋" },
          { "text": "選項2", "isCorrect": false, "feedback": "溫和提醒" },
          { "text": "選項3", "isCorrect": false, "feedback": "溫和提醒" }
        ]
      }
    ],
    "stage3Goals": ["正向挑戰小目標1", "正向挑戰小目標2", "正向挑戰小目標3"]
  }
}
請確保 timeline 共有 5 個步驟、stage1Quiz 共有 3 題、stage2Challenges 共有 2 題、stage3Goals 共有 3 個目標。`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(settings.geminiKey)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.65
      }
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API 錯誤 (${modelId} / ${res.status})：${errText.slice(0, 140)}`);
  }

  const json = await res.json();
  const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error("Gemini 未回傳有效內容");
  return JSON.parse(rawText);
}

// ============================================================================
// 4. 畫面渲染與雙向微調同步
// ============================================================================
function getPromoUrl(activityId) {
  return new URL(`promo.html?id=${encodeURIComponent(activityId)}`, window.location.href).href;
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

function renderActivityPreview(activityObj) {
  currentActivity = activityObj;
  const ai = activityObj.AI_JSON;
  const promoUrl = getPromoUrl(activityObj.Activity_ID);

  // 更新 ID 與連結
  document.getElementById("display-activity-id").textContent = activityObj.Activity_ID;
  document.getElementById("display-promo-url").textContent = promoUrl;
  document.getElementById("nav-promo-link").href = `promo.html?id=${encodeURIComponent(activityObj.Activity_ID)}`;

  // 綁定一般 [data-bind] 可編輯欄位
  document.querySelectorAll("[data-bind]").forEach((el) => {
    const key = el.getAttribute("data-bind");
    const val = getNestedValue(ai, key);
    if (val !== undefined && val !== "") {
      el.innerText = String(val);
    }
  });

  // 頁籤 1：參與要求矩陣（2 列 × 4 欄共 8 個等寬置中小格）
  const matrixGrid = document.getElementById("plan-matrix-grid");
  const matrix = ai.plan?.matrix || {};
  const row1Dims = MATRIX_DIMENSIONS.slice(0, 4);
  const row2Dims = MATRIX_DIMENSIONS.slice(4, 8);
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

  matrixGrid.innerHTML = renderMatrixRow(row1Dims) + renderMatrixRow(row2Dims);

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

  // 頁籤 1：時間軸流程
  const timelineBody = document.getElementById("plan-timeline-body");
  const timeline = ai.plan?.timeline || [];
  timelineBody.innerHTML = timeline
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

  // 頁籤 2：20 格報名表格（左右雙排 1-10 / 11-20，只保留「編號」與「姓名」兩欄）
  const signRows = document.getElementById("intent-sign-rows");
  let rowsHtml = "";
  for (let i = 1; i <= 10; i++) {
    rowsHtml += `
      <tr style="height: 1.22cm;">
        <td style="text-align:center; font-weight:bold;">${i}</td>
        <td></td>
        <td style="text-align:center; font-weight:bold;">${i + 10}</td>
        <td></td>
      </tr>
    `;
  }
  signRows.innerHTML = rowsHtml;

  // 頁籤 2：QR Code
  renderQRCode(promoUrl);

  // 頁籤 4：三、社會資源運用自評表（5 題）
  const resBody = document.getElementById("survey-resource-body");
  const resItems = ai.survey?.resourceItems || [];
  resBody.innerHTML = resItems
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

  // 頁籤 4：四、五、五-1、六、六-1 開放問答
  const openWrap = document.getElementById("survey-open-questions");
  const openQs = ai.survey?.openQuestions || [];
  openWrap.innerHTML = openQs
    .map(
      (q, idx) => `
      <div contenteditable="true" data-open-idx="${idx}" style="line-height:1.75; border-bottom:1px dotted #94A3B8; padding-bottom:4px;">
        ${q}
      </div>
    `
    )
    .join("");

  // 頁籤 4：七、疾病復元助益與整體滿意度表（9 列）
  const ex = ai.survey?.benefitExamples || {};
  const satRows = [
    { label: "1. 精神症狀改善助益", editableKey: "" },
    { label: `2. 認知層面改善助益${ex.cognitive || ""}`, editableKey: "cognitive" },
    { label: `3. 家事／生活處理技巧助益${ex.lifeSkill || ""}`, editableKey: "lifeSkill" },
    { label: `4. 休閒安排助益${ex.leisure || ""}`, editableKey: "leisure" },
    { label: `5. 社交互動助益${ex.social || ""}`, editableKey: "social" },
    { label: "6. 本活動氛圍和內容豐富度", editableKey: "" },
    { label: "7. 本活動地點和時間安排", editableKey: "" },
    { label: "8. 本活動帶領者的滿意度", editableKey: "" },
    { label: "9. 本活動整體活動流暢度", editableKey: "" }
  ];

  const satBody = document.getElementById("survey-satisfaction-body");
  satBody.innerHTML = satRows
    .map(
      (r, idx) => `
      <tr>
        <td contenteditable="true" data-sat-idx="${idx}" data-sat-key="${r.editableKey}">${r.label}</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
        <td style="text-align:center;">□</td>
      </tr>
    `
    )
    .join("");

  // 渲染籌備檢核表
  renderChecklist(activityObj.Activity_ID, activityObj.Date);
}

/**
 * 將右側所有 contenteditable 的微調結果寫回 currentActivity.AI_JSON
 */
function harvestDomEdits() {
  if (!currentActivity) return;
  const ai = currentActivity.AI_JSON;

  document.querySelectorAll("[data-bind]").forEach((el) => {
    const key = el.getAttribute("data-bind");
    setNestedValue(ai, key, el.innerText.trim());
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
    if (ai.survey?.openQuestions) ai.survey.openQuestions[idx] = el.innerText.trim();
  });

  // 同步基礎欄位
  currentActivity.Title = ai.plan?.topic || currentActivity.Title;
  currentActivity.Location = ai.consent?.location || currentActivity.Location;
  upsertCache(currentActivity);
}

// ============================================================================
// 5. GAS 後端 API 串接
// ============================================================================
async function syncActivityToGAS(activityObj) {
  const badge = document.getElementById("sync-status-badge");
  if (!settings.gasUrl) {
    badge.textContent = "已暫存於本機（未設定 GAS）";
    badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]";
    return false;
  }

  badge.textContent = "雲端同步中…";
  try {
    const res = await fetch(settings.gasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "saveActivity",
        activity: activityObj
      })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "GAS 寫入失敗");
    badge.textContent = "已同步 Google 試算表";
    badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-[#CCFBF1] text-[#115E59] border border-[#14B8A6]";
    return true;
  } catch (err) {
    badge.textContent = "雲端同步失敗（已本機備份）";
    badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-[#FEE2E2] text-[#991B1B] border border-[#F87171]";
    console.warn("GAS sync failed:", err);
    return false;
  }
}

async function fetchActivityListFromGAS() {
  if (!settings.gasUrl) {
    renderHistorySelect();
    return;
  }
  const badge = document.getElementById("sync-status-badge");
  badge.textContent = "讀取雲端清單中…";
  try {
    const sep = settings.gasUrl.includes("?") ? "&" : "?";
    const res = await fetch(`${settings.gasUrl}${sep}action=list`);
    const data = await res.json();
    if (data.ok && Array.isArray(data.activities)) {
      cachedActivities = data.activities.map((a) => ({
        ...a,
        AI_JSON: a.AI_JSON || buildSmartTemplate({
          title: a.Title,
          date: a.Date,
          time: a.Time,
          location: a.Location,
          cost: a.Cost_Info,
          transport: a.Transport,
          leader: "李宜峰職能治療師",
          notes: ""
        })
      }));
      localStorage.setItem(CACHE_KEY, JSON.stringify(cachedActivities.slice(0, 40)));
      renderHistorySelect();
      badge.textContent = `已連線 GAS（${cachedActivities.length} 筆）`;
      badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-[#CCFBF1] text-[#115E59] border border-[#14B8A6]";
    }
  } catch (err) {
    badge.textContent = "離線／本機模式";
    renderHistorySelect();
  }
}

function renderHistorySelect() {
  const sel = document.getElementById("history-select");
  const curId = currentActivity?.Activity_ID || "";
  sel.innerHTML = `<option value="">-- 選擇歷史活動 (${cachedActivities.length} 筆) --</option>` +
    cachedActivities
      .map((a) => `<option value="${a.Activity_ID}" ${a.Activity_ID === curId ? "selected" : ""}>${a.Date || ""}｜${a.Title || a.Activity_ID}</option>`)
      .join("");
}

// ============================================================================
// 6. Word (.docx) 匯出引擎（嚴格 A4 邊界 1.2cm、14pt、標題 20pt、標楷體、PageBreak）
// ============================================================================
function getDocxFont() {
  return settings.docxFont || "標楷體";
}

function getA4PageSectionConfig() {
  return {
    page: {
      size: { width: 11906, height: 16838 }, // A4 Portrait (twips)
      margin: { top: 680, right: 680, bottom: 680, left: 680 } // 嚴格上下左右 1.2 cm
    }
  };
}

function makeTextRun(text, opts = {}) {
  const { TextRun } = window.docx;
  const font = getDocxFont();
  return new TextRun({
    text: text || "",
    font: { name: font, eastAsia: font },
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

  return new Paragraph({
    alignment: opts.align || AlignmentType.LEFT,
    spacing: {
      before: opts.spaceBefore !== undefined ? opts.spaceBefore : 40,
      after: opts.spaceAfter !== undefined ? opts.spaceAfter : 40,
      line: opts.line || 320
    },
    children
  });
}

function makeTableCell(childrenParagraphs, opts = {}) {
  const { TableCell, WidthType, ShadingType, VerticalAlign } = window.docx;
  return new TableCell({
    width: opts.widthPct ? { size: opts.widthPct, type: WidthType.PERCENTAGE } : undefined,
    columnSpan: opts.colSpan || 1,
    shading: opts.fill ? { fill: opts.fill, type: ShadingType.CLEAR } : undefined,
    verticalAlign: opts.vAlign || VerticalAlign.CENTER,
    margins: { top: 70, bottom: 70, left: 100, right: 100 },
    children: Array.isArray(childrenParagraphs) ? childrenParagraphs : [childrenParagraphs]
  });
}

function getQRCodeImageBytes() {
  const qrCanvas = document.querySelector("#intent-qrcode canvas");
  if (!qrCanvas) return null;
  const dataUrl = qrCanvas.toDataURL("image/png");
  const base64 = dataUrl.split(",")[1];
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

function buildPlanDocx() {
  const { Document, Table, TableRow, WidthType, AlignmentType, PageBreak, Paragraph, HeightRule } = window.docx;
  const p = currentActivity.AI_JSON.plan;
  const matrix = p.matrix || {};

  // 第 1 頁表頭：緊湊雙欄表頭（42% / 58%）＋ 課程主題全橫跨
  const headerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeTableCell(
            makeParagraph([
              makeTextRun("團體活動名稱：", { bold: true, size: 28 }),
              makeTextRun(p.groupName || "", { size: 28 })
            ]),
            { widthPct: 42 }
          ),
          makeTableCell(
            makeParagraph([
              makeTextRun("治療者【Leader】：", { bold: true, size: 28 }),
              makeTextRun(p.leaders || "", { size: 28 })
            ]),
            { widthPct: 58 }
          )
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(
            makeParagraph([
              makeTextRun("時間：", { bold: true, size: 28 }),
              makeTextRun(p.dateTime || "", { size: 28 })
            ]),
            { widthPct: 42 }
          ),
          makeTableCell(
            makeParagraph([
              makeTextRun("活動地點：", { bold: true, size: 28 }),
              makeTextRun(p.location || "", { size: 28 })
            ]),
            { widthPct: 58 }
          )
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(
            makeParagraph([
              makeTextRun("課程主題：", { bold: true, size: 28 }),
              makeTextRun(p.topic || "", { bold: true, size: 28 })
            ]),
            { colSpan: 2, widthPct: 100 }
          )
        ]
      })
    ]
  });

  // 參與要求 2×4 等寬置中巢狀表
  const makeMatrixCell = (dim) =>
    makeTableCell(
      [
        makeParagraph(dim, { bold: true, size: 24, align: AlignmentType.CENTER, spaceBefore: 10, spaceAfter: 10, line: 260 }),
        makeParagraph(matrix[dim] || "低-中", { size: 24, align: AlignmentType.CENTER, spaceBefore: 10, spaceAfter: 10, line: 260 })
      ],
      { widthPct: 25 }
    );

  const matrixNestedTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ children: MATRIX_DIMENSIONS.slice(0, 4).map(makeMatrixCell) }),
      new TableRow({ children: MATRIX_DIMENSIONS.slice(4, 8).map(makeMatrixCell) })
    ]
  });

  const timelineNestedTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeTableCell(makeParagraph("時間", { bold: true, size: 24, align: AlignmentType.CENTER }), { widthPct: 15 }),
          makeTableCell(makeParagraph("階段", { bold: true, size: 24, align: AlignmentType.CENTER }), { widthPct: 23 }),
          makeTableCell(makeParagraph("執行步驟與引導重點", { bold: true, size: 24, align: AlignmentType.CENTER }), { widthPct: 62 })
        ]
      }),
      ...(p.timeline || []).map(
        (r) =>
          new TableRow({
            children: [
              makeTableCell(makeParagraph(r.minutes || "", { bold: true, size: 24, align: AlignmentType.CENTER }), { widthPct: 15 }),
              makeTableCell(makeParagraph(r.stage || "", { bold: true, size: 24 }), { widthPct: 23 }),
              makeTableCell(makeParagraph(r.steps || "", { size: 24 }), { widthPct: 62 })
            ]
          })
      )
    ]
  });

  // 第 1 頁極窄左側 7% / 93% 表格
  const bodyPlanTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeTableCell(makeParagraph("活動\n目的", { bold: true, size: 26, align: AlignmentType.CENTER }), { widthPct: 7 }),
          makeTableCell(makeParagraph(p.purpose || "", { size: 26 }), { widthPct: 93 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("參與\n要求", { bold: true, size: 26, align: AlignmentType.CENTER }), { widthPct: 7 }),
          makeTableCell([matrixNestedTable], { widthPct: 93 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("進行\n方式", { bold: true, size: 26, align: AlignmentType.CENTER }), { widthPct: 7 }),
          makeTableCell(makeParagraph(p.method || "", { size: 26 }), { widthPct: 93 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("活動\n流程", { bold: true, size: 26, align: AlignmentType.CENTER }), { widthPct: 7 }),
          makeTableCell([timelineNestedTable], { widthPct: 93 })
        ]
      })
    ]
  });

  // 第 2 頁課後紀錄（相同 20pt 標題＋觀察/檢討/2×2 照片拼貼格）
  const photoGridTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        height: { value: 2800, rule: HeightRule.ATLEAST },
        children: [
          makeTableCell(makeParagraph("照片 1", { size: 26, align: AlignmentType.CENTER, color: "64748B" }), { widthPct: 50 }),
          makeTableCell(makeParagraph("照片 2", { size: 26, align: AlignmentType.CENTER, color: "64748B" }), { widthPct: 50 })
        ]
      }),
      new TableRow({
        height: { value: 2800, rule: HeightRule.ATLEAST },
        children: [
          makeTableCell(makeParagraph("照片 3", { size: 26, align: AlignmentType.CENTER, color: "64748B" }), { widthPct: 50 }),
          makeTableCell(makeParagraph("照片 4", { size: 26, align: AlignmentType.CENTER, color: "64748B" }), { widthPct: 50 })
        ]
      })
    ]
  });

  const recordTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        height: { value: 3600, rule: HeightRule.ATLEAST },
        children: [
          makeTableCell(makeParagraph("觀察\n記錄", { bold: true, size: 26, align: AlignmentType.CENTER }), { widthPct: 7 }),
          makeTableCell(makeParagraph(p.observation || "活動觀察記錄或特殊表現：\n", { size: 28 }), { widthPct: 93 })
        ]
      }),
      new TableRow({
        height: { value: 2500, rule: HeightRule.ATLEAST },
        children: [
          makeTableCell(makeParagraph("檢討\n回饋", { bold: true, size: 26, align: AlignmentType.CENTER }), { widthPct: 7 }),
          makeTableCell(makeParagraph(p.reflection || "檢討建議與回饋：\n", { size: 28 }), { widthPct: 93 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("活動\n照片", { bold: true, size: 26, align: AlignmentType.CENTER }), { widthPct: 7 }),
          makeTableCell([
            makeParagraph("活動照片拼貼格（已去識別化／打碼 2×2）", { bold: true, size: 26, align: AlignmentType.CENTER }),
            photoGridTable
          ], { widthPct: 93 })
        ]
      })
    ]
  });

  return new Document({
    sections: [
      {
        properties: getA4PageSectionConfig(),
        children: [
          makeParagraph("奇美醫學中心精神醫學部職能治療團體活動企劃書與紀錄", { bold: true, size: 40, align: AlignmentType.CENTER, spaceAfter: 80 }),
          headerTable,
          bodyPlanTable,
          new Paragraph({ children: [new PageBreak()] }),
          makeParagraph("奇美醫學中心精神醫學部職能治療團體活動企劃書與紀錄", { bold: true, size: 40, align: AlignmentType.CENTER, spaceAfter: 80 }),
          recordTable
        ]
      }
    ]
  });
}

function buildIntentDocx() {
  const { Document, Table, TableRow, WidthType, AlignmentType, ImageRun } = window.docx;
  const it = currentActivity.AI_JSON.intent;
  const qrBytes = getQRCodeImageBytes();

  // 頂部左右平行對齊（左側基本資料表 78% ＋ 右側 QR Code 22%）
  const infoTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeTableCell(makeParagraph("日期／時間", { bold: true, size: 26 }), { widthPct: 24 }),
          makeTableCell(makeParagraph(it.dateTime || "", { size: 26 }), { widthPct: 76 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("活動內容", { bold: true, size: 26 }), { widthPct: 24 }),
          makeTableCell(makeParagraph(it.content || "", { size: 26 }), { widthPct: 76 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("自付額", { bold: true, size: 26 }), { widthPct: 24 }),
          makeTableCell(makeParagraph(it.cost || "", { size: 26 }), { widthPct: 76 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("交通方式", { bold: true, size: 26 }), { widthPct: 24 }),
          makeTableCell(makeParagraph(it.transport || "", { size: 26 }), { widthPct: 76 })
        ]
      })
    ]
  });

  const qrCellChildren = [];
  if (qrBytes) {
    qrCellChildren.push(
      new window.docx.Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new ImageRun({ data: qrBytes, transformation: { width: 98, height: 98 } })]
      })
    );
  }
  qrCellChildren.push(makeParagraph("掃描 QR Code\n線上搶先報名", { bold: true, size: 20, align: AlignmentType.CENTER, spaceBefore: 40 }));

  const topParallelTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeTableCell([infoTable], { widthPct: 78 }),
          makeTableCell(qrCellChildren, { widthPct: 22 })
        ]
      })
    ]
  });

  // 獨立全橫跨「行程說明與注意事項」欄位
  const noticeTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeTableCell(
            makeParagraph([
              makeTextRun("行程說明與注意事項：", { bold: true, size: 26 }),
              makeTextRun(it.itineraryNotice || "", { size: 26 })
            ]),
            { widthPct: 100 }
          )
        ]
      })
    ]
  });

  // 精簡報名表格（左右雙排 1-10 / 11-20，只保留「編號」與「姓名」兩欄）
  const signRows = [
    new TableRow({
      children: [
        makeTableCell(makeParagraph("編號", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthPct: 10 }),
        makeTableCell(makeParagraph("姓　　名", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthPct: 40 }),
        makeTableCell(makeParagraph("編號", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthPct: 10 }),
        makeTableCell(makeParagraph("姓　　名", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthPct: 40 })
      ]
    })
  ];

  for (let i = 1; i <= 10; i++) {
    signRows.push(
      new TableRow({
        height: { value: 690, rule: window.docx.HeightRule.ATLEAST },
        children: [
          makeTableCell(makeParagraph(String(i), { bold: true, size: 28, align: AlignmentType.CENTER }), { widthPct: 10 }),
          makeTableCell(makeParagraph("", { size: 28 }), { widthPct: 40 }),
          makeTableCell(makeParagraph(String(i + 10), { bold: true, size: 28, align: AlignmentType.CENTER }), { widthPct: 10 }),
          makeTableCell(makeParagraph("", { size: 28 }), { widthPct: 40 })
        ]
      })
    );
  }

  return new Document({
    sections: [
      {
        properties: getA4PageSectionConfig(),
        children: [
          makeParagraph("奇美醫學中心精神醫學部職能治療室", { bold: true, size: 26, align: AlignmentType.CENTER, spaceAfter: 20 }),
          makeParagraph(it.title || "", { bold: true, size: 36, align: AlignmentType.CENTER, spaceAfter: 80 }),
          topParallelTable,
          makeParagraph("", { size: 8, spaceBefore: 20, spaceAfter: 20 }),
          noticeTable,
          makeParagraph("", { size: 8, spaceBefore: 20, spaceAfter: 20 }),
          new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: signRows }),
          makeParagraph(
            "*報名後會參酌平日活動出席、參與狀況<例：是否準時出席、上廁所頻率、體耐力、報名動機>人數超過或不足會評估適合的人選參與",
            { bold: true, size: 24, spaceBefore: 80 }
          )
        ]
      }
    ]
  });
}

function buildConsentDocx() {
  const { Document, Table, TableRow, WidthType, AlignmentType, PageBreak, Paragraph, BorderStyle } = window.docx;
  const c = currentActivity.AI_JSON.consent;

  // 第 1 頁（正面）：上方標題 + 活動資訊，下方保留乾淨空白區
  const infoTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeTableCell(makeParagraph("活動目的", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthPct: 24 }),
          makeTableCell(makeParagraph(c.purpose || "", { size: 28 }), { widthPct: 76 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("活動時間", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthPct: 24 }),
          makeTableCell(makeParagraph(c.time || "", { size: 28 }), { widthPct: 76 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("集合地點", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthPct: 24 }),
          makeTableCell(makeParagraph(c.meetingPlace || "", { size: 28 }), { widthPct: 76 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("活動地點", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthPct: 24 }),
          makeTableCell(makeParagraph(c.location || "", { size: 28 }), { widthPct: 76 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("所需費用明細", { bold: true, size: 28, align: AlignmentType.CENTER }), { widthPct: 24 }),
          makeTableCell(makeParagraph(c.cost || "", { size: 28 }), { widthPct: 76 })
        ]
      })
    ]
  });

  // 第 2 頁（背面）：上方 8 條安全注意事項；下方撕線＋粗框雙欄回條
  const notices = [
    [
      makeTextRun("1. 當天逾時不候，若有不可抗拒之原因而無法出席者，請於當天上班時間 08：00 電話通知 TEL：", { size: 26 }),
      makeTextRun("06-2228116 轉 58211/58212", { bold: true, underline: true, size: 26 }),
      makeTextRun(" 醫院工作人員。", { size: 26 })
    ],
    [
      makeTextRun("2. 訓練過程中", { size: 26 }),
      makeTextRun("治療師和學員需隨時監控個人生、心理變化(本身慢性疾病、情緒反應等)", { bold: true, underline: true, size: 26 }),
      makeTextRun("，同時需遵守團體規範和治療師的指示以維護自身安全。", { size: 26 })
    ],
    [
      makeTextRun("3. 活動過程中應遵守大會規定和工作人員指示，", { size: 26 }),
      makeTextRun("不可擅自離隊，切勿脫隊", { bold: true, underline: true, size: 26 }),
      makeTextRun("，欲離開團體請先告知。", { size: 26 })
    ],
    [
      makeTextRun("4. 活動結束後若有其他事情，", { size: 26 }),
      makeTextRun("請自行告知家屬個人動向", { bold: true, underline: true, size: 26 }),
      makeTextRun("。", { size: 26 })
    ],
    [
      makeTextRun("5. 請自備", { size: 26 }),
      makeTextRun("遮陽帽、防蚊液", { bold: true, underline: true, size: 26 }),
      makeTextRun("等防曬、防蚊措施，請穿著", { size: 26 }),
      makeTextRun("寬鬆、排汗", { bold: true, underline: true, size: 26 }),
      makeTextRun("的衣物並穿著", { size: 26 }),
      makeTextRun("運動鞋", { bold: true, underline: true, size: 26 }),
      makeTextRun(`以便於行動（${c.uniformNote || "依團體服規定"}）。`, { size: 26 })
    ],
    [
      makeTextRun("6. 隨身裝備應", { size: 26 }),
      makeTextRun("簡單、方便", { bold: true, underline: true, size: 26 }),
      makeTextRun("，僅攜帶貴重和隨身物品，如：身分證、健保卡、身心障礙手冊(或重大傷病卡)、衛生紙、隨身藥物、零錢、輕便雨衣等。", { size: 26 })
    ],
    [
      makeTextRun("7. 若有中暑前兆或身體不適者應", { size: 26 }),
      makeTextRun("主動", { bold: true, underline: true, size: 26 }),
      makeTextRun("告知工作人員。", { size: 26 })
    ],
    [
      makeTextRun("8. 現場備有醫護及警消人員，並已投保公共意外險，故若有任何", { size: 26 }),
      makeTextRun("醫護問題，治療師會協助送至緊急救護站和後送", { bold: true, underline: true, size: 26 }),
      makeTextRun("。", { size: 26 })
    ]
  ].map((runs) => makeParagraph(runs, { spaceBefore: 25, spaceAfter: 25, line: 270 }));

  const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const slipFieldsTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder, insideVertical: noBorder, insideHorizontal: noBorder },
    rows: [
      new TableRow({
        children: [
          makeTableCell(makeParagraph("個案姓名：＿＿＿＿＿＿＿＿", { size: 28 }), { widthPct: 48 }),
          makeTableCell(makeParagraph("生日：＿＿＿年＿＿＿月＿＿＿日", { size: 28 }), { widthPct: 52 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("身分證字號：＿＿＿＿＿＿＿", { size: 28 }), { widthPct: 48 }),
          makeTableCell(makeParagraph("（僅供保險或報名使用）", { size: 28 }), { widthPct: 52 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("緊急聯絡人：＿＿＿＿＿＿＿", { size: 28 }), { widthPct: 48 }),
          makeTableCell(makeParagraph("緊急聯絡電話：＿＿＿＿＿＿＿＿", { size: 28 }), { widthPct: 52 })
        ]
      }),
      new TableRow({
        children: [
          makeTableCell(makeParagraph("家屬簽名：＿＿＿＿＿＿＿＿", { size: 28 }), { widthPct: 48 }),
          makeTableCell(makeParagraph("日期：＿＿＿年＿＿＿月＿＿＿日", { size: 28 }), { widthPct: 52 })
        ]
      })
    ]
  });

  const boldBorder = { style: BorderStyle.SINGLE, size: 18, color: "000000" };
  const slipOuterTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { top: boldBorder, bottom: boldBorder, left: boldBorder, right: boldBorder },
    rows: [
      new TableRow({
        children: [
          makeTableCell([
            makeParagraph("外出活動家屬同意書", { bold: true, size: 34, align: AlignmentType.CENTER, spaceAfter: 80 }),
            makeParagraph(`□同意　□不同意，並了解＿＿＿＿＿＿＿＿貴子女參加「${c.slipTitle}」相關事宜，且在外期間應聽從工作人員一切指示。`, { size: 28, spaceAfter: 80 }),
            makeParagraph("□同意自行解散，自負個人交通與安全　□不同意原地解散，需與治療師一同返回樹林院區。", { size: 28, spaceAfter: 100 }),
            slipFieldsTable
          ], { widthPct: 100 })
        ]
      })
    ]
  });

  return new Document({
    sections: [
      {
        properties: getA4PageSectionConfig(),
        children: [
          makeParagraph("奇美醫學中心精神醫學部職能治療外出活動", { bold: true, size: 30, align: AlignmentType.CENTER, spaceAfter: 40 }),
          makeParagraph(`${c.title || ""} 家屬同意書`, { bold: true, size: 40, align: AlignmentType.CENTER, spaceAfter: 180 }),
          infoTable,
          new Paragraph({ children: [new PageBreak()] }),
          makeParagraph("【外出活動安全與注意事項（請詳閱）】", { bold: true, size: 30, spaceBefore: 0, spaceAfter: 60 }),
          ...notices,
          makeParagraph("---------------------請沿線撕下---------------------", { bold: true, size: 28, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 100 }),
          slipOuterTable
        ]
      }
    ]
  });
}

function buildSurveyDocx() {
  const { Document, Table, TableRow, WidthType, AlignmentType, PageBreak, Paragraph } = window.docx;
  const s = currentActivity.AI_JSON.survey;

  const resourceTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeTableCell(makeParagraph("內　　容", { bold: true, size: 26, align: AlignmentType.CENTER }), { widthPct: 50, fill: "F1F5F9" }),
          makeTableCell(makeParagraph("非常同意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthPct: 10, fill: "F1F5F9" }),
          makeTableCell(makeParagraph("同意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthPct: 10, fill: "F1F5F9" }),
          makeTableCell(makeParagraph("無意見", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthPct: 10, fill: "F1F5F9" }),
          makeTableCell(makeParagraph("不同意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthPct: 10, fill: "F1F5F9" }),
          makeTableCell(makeParagraph("非常不同意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthPct: 10, fill: "F1F5F9" })
        ]
      }),
      ...(s.resourceItems || []).map(
        (txt, i) =>
          new TableRow({
            children: [
              makeTableCell(makeParagraph(`${i + 1}. ${txt}`, { size: 24 }), { widthPct: 50 }),
              makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthPct: 10 }),
              makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthPct: 10 }),
              makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthPct: 10 }),
              makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthPct: 10 }),
              makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthPct: 10 })
            ]
          })
      )
    ]
  });

  const openParagraphs = (s.openQuestions || []).map((q) => makeParagraph(q, { size: 26, spaceBefore: 60, spaceAfter: 80 }));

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

  const satTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeTableCell(makeParagraph("內　　容", { bold: true, size: 26, align: AlignmentType.CENTER }), { widthPct: 50, fill: "F1F5F9" }),
          makeTableCell(makeParagraph("非常滿意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthPct: 10, fill: "F1F5F9" }),
          makeTableCell(makeParagraph("滿意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthPct: 10, fill: "F1F5F9" }),
          makeTableCell(makeParagraph("尚可", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthPct: 10, fill: "F1F5F9" }),
          makeTableCell(makeParagraph("不滿意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthPct: 10, fill: "F1F5F9" }),
          makeTableCell(makeParagraph("非常不滿意", { bold: true, size: 22, align: AlignmentType.CENTER }), { widthPct: 10, fill: "F1F5F9" })
        ]
      }),
      ...satItems.map(
        (txt) =>
          new TableRow({
            children: [
              makeTableCell(makeParagraph(txt, { size: 24 }), { widthPct: 50 }),
              makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthPct: 10 }),
              makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthPct: 10 }),
              makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthPct: 10 }),
              makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthPct: 10 }),
              makeTableCell(makeParagraph("□", { size: 26, align: AlignmentType.CENTER }), { widthPct: 10 })
            ]
          })
      )
    ]
  });

  return new Document({
    sections: [
      {
        properties: getA4PageSectionConfig(),
        children: [
          makeParagraph("活動滿意度調查表", { bold: true, size: 34, align: AlignmentType.CENTER }),
          makeParagraph("　　" + s.greeting, { size: 26 }),
          makeParagraph("奇美醫學中心精神醫學部職能治療室", { bold: true, size: 26, align: AlignmentType.RIGHT }),
          makeParagraph(`一、疾病復元重要性自評${s.importanceExample || ""}：`, { bold: true, size: 28 }),
          makeParagraph("(低重要)　1　2　3　4　5　6　7　8　9　10　(高重要)", { bold: true, size: 28, align: AlignmentType.CENTER }),
          makeParagraph(`二、活動投入程度自評${s.engagementExample || ""}：`, { bold: true, size: 28 }),
          makeParagraph("(低投入)　1　2　3　4　5　6　7　8　9　10　(高投入)", { bold: true, size: 28, align: AlignmentType.CENTER }),
          makeParagraph("三、社會資源運用自評表（請勾選 ✓）：", { bold: true, size: 28, spaceBefore: 60 }),
          resourceTable,
          makeParagraph("認知與知識面開放問答：", { bold: true, size: 28, spaceBefore: 80 }),
          ...openParagraphs,
          new Paragraph({ children: [new PageBreak()] }),
          makeParagraph("七、疾病復元助益與整體滿意度表（請勾選 ✓）：", { bold: true, size: 28 }),
          satTable,
          makeParagraph(
            "針對本次活動可調整的地方或其他建議，以提供活動修正參考：\n□沒有　□有，建議及感想：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿",
            { size: 28, spaceBefore: 120 }
          ),
          makeParagraph(
            "設想你是活動主辦者，關於下次的中秋節、端午節、聖誕節等室內活動，你會想到那些主題與活動內容：\n• 中　秋：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿\n• 端　午：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿\n• 聖誕節：＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿",
            { size: 28, spaceBefore: 120 }
          ),
          makeParagraph("~ 感謝您的參與 ~", { bold: true, size: 32, align: AlignmentType.CENTER, spaceBefore: 180 })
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
  const doc = target.fn();
  const blob = await window.docx.Packer.toBlob(doc);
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
// 7. 事件綁定與初始化
// ============================================================================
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

document.querySelectorAll(".doc-tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
});

document.getElementById("activity-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = readFormInputs();
  const btn = document.getElementById("generate-btn");
  const statusEl = document.getElementById("generate-status");

  btn.disabled = true;
  btn.classList.add("opacity-70");
  statusEl.textContent = settings.geminiKey
    ? "⏳ 正在自動偵測最佳 Gemini 模型並生成五合一臨床企劃…"
    : "⏳ 未填寫 Gemini API Key，正在以臨床智慧範本產生五合一企劃…";

  try {
    const aiData = settings.geminiKey
      ? await generateWithGemini(input)
      : buildSmartTemplate(input);

    const dateNum = input.date.replace(/\D/g, "").slice(0, 8) || "1151220";
    const activityId = `ACT-${dateNum}-${Math.floor(1000 + Math.random() * 9000)}`;

    const newActivity = {
      Activity_ID: activityId,
      Created_At: new Date().toISOString(),
      Date: input.date,
      Time: input.time,
      Title: input.title,
      Location: input.location,
      Cost_Info: input.cost,
      Transport: input.transport,
      AI_JSON: aiData,
      Attendance_Count: "",
      Satisfaction_Avg: "",
      Status: "籌備中"
    };

    upsertCache(newActivity);
    renderActivityPreview(newActivity);
    await syncActivityToGAS(newActivity);

    const activeModelLabel = settings.geminiModel && settings.geminiModel !== "auto"
      ? settings.geminiModel
      : (settings.resolvedGeminiModel || "自動模型");

    statusEl.textContent = settings.geminiKey
      ? `✅ AI 五合一企劃生成完成！（${activityId}｜模型：${activeModelLabel}）`
      : `✅ 已生成臨床範本企劃（${activityId}），可至「系統設定」填入 Gemini API Key 啟用全 AI 客製。`;
  } catch (err) {
    console.error(err);
    statusEl.textContent = `⚠️ 生成發生錯誤：${err.message}（已改用智慧範本載入）`;
    const fallback = buildSmartTemplate(input);
    const activityId = `ACT-${Date.now().toString().slice(-6)}`;
    const newActivity = {
      Activity_ID: activityId,
      Created_At: new Date().toISOString(),
      Date: input.date,
      Time: input.time,
      Title: input.title,
      Location: input.location,
      Cost_Info: input.cost,
      Transport: input.transport,
      AI_JSON: fallback,
      Status: "籌備中"
    };
    upsertCache(newActivity);
    renderActivityPreview(newActivity);
  } finally {
    btn.disabled = false;
    btn.classList.remove("opacity-70");
  }
});

document.getElementById("fill-sample-btn").addEventListener("click", () => {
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
  if (!id) return;
  const found = cachedActivities.find((a) => a.Activity_ID === id);
  if (!found) return;
  document.getElementById("inp-title").value = found.Title || "";
  document.getElementById("inp-date").value = found.Date || "";
  document.getElementById("inp-time").value = found.Time || "";
  document.getElementById("inp-location").value = found.Location || "";
  document.getElementById("inp-cost").value = found.Cost_Info || "";
  document.getElementById("inp-transport").value = found.Transport || "";
  renderActivityPreview(found);
});

document.getElementById("refresh-list-btn").addEventListener("click", fetchActivityListFromGAS);

document.getElementById("save-edits-btn").addEventListener("click", async () => {
  harvestDomEdits();
  await syncActivityToGAS(currentActivity);
  document.getElementById("generate-status").textContent = "✅ 已儲存您的線上微調內容！";
});

document.getElementById("download-current-docx-btn").addEventListener("click", downloadCurrentDocx);
document.getElementById("download-all-docx-btn").addEventListener("click", downloadAllDocxBundle);
document.getElementById("print-current-btn").addEventListener("click", () => {
  harvestDomEdits();
  window.print();
});

document.getElementById("copy-promo-url-btn").addEventListener("click", async () => {
  const url = document.getElementById("display-promo-url").textContent;
  try {
    await navigator.clipboard.writeText(url);
    document.getElementById("generate-status").textContent = "✅ 已複製 15 分鐘互動報名連結！";
  } catch (e) {
    prompt("請手動複製下方網址：", url);
  }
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
  document.getElementById("cfg-webhook-url").value = settings.webhookUrl || DEFAULT_SETTINGS.webhookUrl;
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
    saveSettings({
      ...settings,
      geminiKey: key,
      availableGeminiModels: models,
      resolvedGeminiModel: best
    });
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

  // 若填入新 Key 且尚未偵測過，順手背景偵測鎖定最佳模型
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
    webhookUrl: document.getElementById("cfg-webhook-url").value.trim() || DEFAULT_SETTINGS.webhookUrl,
    webhookFallbackUrl: document.getElementById("cfg-webhook-fallback").value.trim() || DEFAULT_SETTINGS.webhookFallbackUrl,
    docxFont: document.getElementById("cfg-docx-font").value
  });
  closeSettingsModal();
  fetchActivityListFromGAS();
});

document.getElementById("test-gas-btn").addEventListener("click", async () => {
  const url = document.getElementById("cfg-gas-url").value.trim();
  const out = document.getElementById("gas-test-result");
  if (!url) {
    out.textContent = "請先貼上 GAS Web App URL";
    return;
  }
  out.textContent = "測試連線中…";
  try {
    const sep = url.includes("?") ? "&" : "?";
    const res = await fetch(`${url}${sep}action=ping`);
    const data = await res.json();
    out.textContent = data.ok ? `✅ ${data.message}` : `⚠️ ${data.error}`;
  } catch (err) {
    out.textContent = `❌ 無法連線（請確認 GAS 已部署且存取權限為「所有人」）：${err.message}`;
  }
});

// 初始化首次畫面
(function init() {
  if (window.lucide) window.lucide.createIcons();

  if (cachedActivities.length > 0) {
    renderHistorySelect();
    renderActivityPreview(cachedActivities[0]);
  } else {
    const initInput = readFormInputs();
    const initAct = {
      Activity_ID: "ACT-1151220-DEMO",
      Created_At: new Date().toISOString(),
      Date: initInput.date,
      Time: initInput.time,
      Title: initInput.title,
      Location: initInput.location,
      Cost_Info: initInput.cost,
      Transport: initInput.transport,
      AI_JSON: buildSmartTemplate(initInput),
      Status: "範本預覽"
    };
    upsertCache(initAct);
    renderActivityPreview(initAct);
  }

  fetchActivityListFromGAS();
})();
