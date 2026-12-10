/**
 * ============================================================================
 * 奇美醫學中心精神醫學部職能治療室－五合一全自動活動策展與成果串接系統
 * Google Apps Script (GAS) 中繼資料庫後端程式碼
 * ============================================================================
 *
 * ⚠️【重要安全防呆：請建立全新獨立專案，切勿覆蓋原有專案！】⚠️
 * - 請直接前往 https://script.google.com/ 點擊左上角「新專案」建立一個
 *   「全新的獨立專案（建議命名為：OT_Activity_API）」並貼上此程式碼。
 * - ⛔ 切勿貼入或覆蓋原本 `ot-portal` 使用的 `OT_API` 專案！
 * - 本程式已內建 `SpreadsheetApp.openById('1XYGwlBfmeC4EoHv6fdaDdcfQkp-jjmOiUwHAuTRDb0I')`，
 *   獨立專案依然能直接讀寫同一份 Google 試算表，並僅針對 `OT_Activities`、
 *   `OT_Registrations` 與 `OT_Templates` 三個分頁進行自動建立與讀寫，完全不影響原有入口網密碼、
 *   占床率或其他既有分頁功能。
 *
 * 【部署步驟說明（約 2 分鐘完成）】
 * 1. 前往 https://script.google.com/（確認使用與試算表相同之 Google 帳號登入）。
 * 2. 點擊左上角「＋新專案」，將專案名稱改為 `OT_Activity_API`。
 * 3. 將本檔案全部程式碼複製貼上，取代原本的 Code.gs 內容並按 Ctrl+S 儲存。
 * 4. 點擊右上角「部署」➔「新增部署」。
 * 5. 類型選擇「網頁應用程式 (Web app)」：
 *    - 說明：OT_Activity_API（職能治療活動策展專用）
 *    - 執行身分：我 (Me)
 *    - 誰可以存取：所有人 (Anyone)  ← 務必選「所有人」，手機掃碼報名與前端頁面才能讀取
 * 6. 點擊「部署」並完成 Google 帳號權限審查（因為是獨立專案存取試算表，首次會要求授權）。
 * 7. 複製產生的「網頁應用程式網址 (https://script.google.com/macros/s/.../exec)」。
 * 8. 貼入主控台 (index.html) 右上角「系統設定」的 GAS Web App URL 欄位並測試連線即可！
 *
 * ※ 提醒：若日後修改此程式碼，請務必使用「部署」➔「管理部署」➔ 點選編輯並選擇「建立新版本」，
 *   新的設定才會生效。
 * ============================================================================
 */

const SPREADSHEET_ID = '1XYGwlBfmeC4EoHv6fdaDdcfQkp-jjmOiUwHAuTRDb0I';
const SHEET_ACTIVITIES = 'OT_Activities';
const SHEET_REGISTRATIONS = 'OT_Registrations';
const SHEET_TEMPLATES = 'OT_Templates';
const ALLOWED_SHEETS = [SHEET_ACTIVITIES, SHEET_REGISTRATIONS, SHEET_TEMPLATES];

const HEADERS_ACTIVITIES = [
  'Activity_ID',
  'Created_At',
  'Date',
  'Time',
  'Title',
  'Location',
  'Cost_Info',
  'Transport',
  'AI_JSON',
  'Attendance_Count',
  'Satisfaction_Avg',
  'Status'
];

const HEADERS_REGISTRATIONS = [
  'Timestamp',
  'Activity_ID',
  'Member_Name',
  'Goal_Selected',
  'Quiz_Score',
  'Source'
];

const HEADERS_TEMPLATES = [
  'Template_ID',
  'Block_Type',
  'Short_Name',
  'Content',
  'Updated_At'
];

/**
 * 取得試算表物件（明確綁定試算表 ID，支援獨立 GAS 專案安全讀寫）
 */
function getSpreadsheet_() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  if (!ss) {
    throw new Error('無法開啟試算表，請確認 SPREADSHEET_ID 是否正確：' + SPREADSHEET_ID);
  }
  return ss;
}

/**
 * 安全防呆：確保本 API 僅能操作活動策展專用分頁，絕不觸動原有 ot-portal 分頁
 */
function assertAllowedSheet_(sheetName) {
  if (ALLOWED_SHEETS.indexOf(sheetName) === -1) {
    throw new Error('安全防呆攔截：禁止存取未授權分頁 (' + sheetName + ')');
  }
}

/**
 * 自動初始化工作表與表頭（僅建立或補齊 OT_Activities 與 OT_Registrations）
 */
function ensureSheets_() {
  const ss = getSpreadsheet_();
  assertAllowedSheet_(SHEET_ACTIVITIES);
  assertAllowedSheet_(SHEET_REGISTRATIONS);
  assertAllowedSheet_(SHEET_TEMPLATES);

  let actSheet = ss.getSheetByName(SHEET_ACTIVITIES);
  if (!actSheet) {
    actSheet = ss.insertSheet(SHEET_ACTIVITIES);
    actSheet.getRange(1, 1, 1, HEADERS_ACTIVITIES.length).setValues([HEADERS_ACTIVITIES]);
    actSheet.setFrozenRows(1);
    actSheet.getRange(1, 1, 1, HEADERS_ACTIVITIES.length)
      .setFontWeight('bold')
      .setBackground('#E4F2F3');
  } else if (actSheet.getLastRow() === 0) {
    actSheet.getRange(1, 1, 1, HEADERS_ACTIVITIES.length).setValues([HEADERS_ACTIVITIES]);
    actSheet.setFrozenRows(1);
  }

  let regSheet = ss.getSheetByName(SHEET_REGISTRATIONS);
  if (!regSheet) {
    regSheet = ss.insertSheet(SHEET_REGISTRATIONS);
    regSheet.getRange(1, 1, 1, HEADERS_REGISTRATIONS.length).setValues([HEADERS_REGISTRATIONS]);
    regSheet.setFrozenRows(1);
    regSheet.getRange(1, 1, 1, HEADERS_REGISTRATIONS.length)
      .setFontWeight('bold')
      .setBackground('#FEF3C7');
  } else if (regSheet.getLastRow() === 0) {
    regSheet.getRange(1, 1, 1, HEADERS_REGISTRATIONS.length).setValues([HEADERS_REGISTRATIONS]);
    regSheet.setFrozenRows(1);
  }

  let tplSheet = ss.getSheetByName(SHEET_TEMPLATES);
  if (!tplSheet) {
    tplSheet = ss.insertSheet(SHEET_TEMPLATES);
    tplSheet.getRange(1, 1, 1, HEADERS_TEMPLATES.length).setValues([HEADERS_TEMPLATES]);
    tplSheet.setFrozenRows(1);
    tplSheet.getRange(1, 1, 1, HEADERS_TEMPLATES.length)
      .setFontWeight('bold')
      .setBackground('#FDF2E9');
  } else if (tplSheet.getLastRow() === 0) {
    tplSheet.getRange(1, 1, 1, HEADERS_TEMPLATES.length).setValues([HEADERS_TEMPLATES]);
    tplSheet.setFrozenRows(1);
  }

  return { actSheet: actSheet, regSheet: regSheet, tplSheet: tplSheet };
}

function getTemplatesList_(tplSheet) {
  return sheetToObjects_(tplSheet)
    .filter(function (r) {
      return String(r.Template_ID || '').trim() !== '';
    })
    .map(function (r) {
      return {
        Template_ID: String(r.Template_ID || '').trim(),
        Block_Type: String(r.Block_Type || '').trim(),
        Short_Name: String(r.Short_Name || ''),
        Content: String(r.Content || ''),
        Updated_At: r.Updated_At || ''
      };
    });
}

/**
 * 統一 JSON 回應格式
 */
function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * 將工作表列轉為物件陣列
 */
function sheetToObjects_(sheet) {
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  const headers = values[0];
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.join('') === '') continue;
    const obj = { _rowIndex: i + 1 };
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = row[c];
    }
    rows.push(obj);
  }
  return rows;
}

/**
 * 安全解析 AI_JSON 欄位
 */
function safeParseJson_(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch (e) {
    return null;
  }
}

/**
 * GET 路由
 * - ?action=ping : 測試連線與自動初始化分頁
 * - ?action=get&id=ACT-xxx : 取得單筆活動完整資料與該場報名名單
 * - ?action=list : 取得所有歷史活動清單（依建立時間倒序）及各活動報名人數統計
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const action = params.action || 'list';
    const sheets = ensureSheets_();

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        message: 'GAS 後端連線正常，資料表已就緒',
        spreadsheetId: SPREADSHEET_ID,
        timestamp: new Date().toISOString()
      });
    }

    if (action === 'templates') {
      return jsonResponse_({
        ok: true,
        templates: getTemplatesList_(sheets.tplSheet)
      });
    }

    const activitiesRaw = sheetToObjects_(sheets.actSheet);
    const registrationsRaw = sheetToObjects_(sheets.regSheet);

    // 依 Activity_ID 整理報名紀錄
    const regMap = {};
    registrationsRaw.forEach(function (reg) {
      const aid = String(reg.Activity_ID || '').trim();
      if (!aid) return;
      if (!regMap[aid]) regMap[aid] = [];
      regMap[aid].push({
        timestamp: reg.Timestamp,
        memberName: reg.Member_Name,
        goalSelected: reg.Goal_Selected,
        quizScore: reg.Quiz_Score,
        source: reg.Source
      });
    });

    if (action === 'get') {
      const targetId = String(params.id || '').trim();
      if (!targetId) {
        return jsonResponse_({ ok: false, error: '缺少活動編號 id 參數' });
      }
      const found = activitiesRaw.find(function (a) {
        return String(a.Activity_ID).trim() === targetId;
      });
      if (!found) {
        return jsonResponse_({ ok: false, error: '找不到活動：' + targetId });
      }
      const regs = regMap[targetId] || [];
      return jsonResponse_({
        ok: true,
        activity: {
          Activity_ID: found.Activity_ID,
          Created_At: found.Created_At,
          Date: found.Date,
          Time: found.Time,
          Title: found.Title,
          Location: found.Location,
          Cost_Info: found.Cost_Info,
          Transport: found.Transport,
          AI_JSON: safeParseJson_(found.AI_JSON),
          Attendance_Count: found.Attendance_Count,
          Satisfaction_Avg: found.Satisfaction_Avg,
          Status: found.Status,
          Registration_Count: regs.length,
          Registrations: regs
        }
      });
    }

    // 預設 list：依 Created_At 倒序排列
    const list = activitiesRaw.map(function (item) {
      const aid = String(item.Activity_ID || '').trim();
      const regs = regMap[aid] || [];
      return {
        Activity_ID: aid,
        Created_At: item.Created_At,
        Date: item.Date,
        Time: item.Time,
        Title: item.Title,
        Location: item.Location,
        Cost_Info: item.Cost_Info,
        Transport: item.Transport,
        AI_JSON: safeParseJson_(item.AI_JSON),
        Attendance_Count: item.Attendance_Count,
        Satisfaction_Avg: item.Satisfaction_Avg,
        Status: item.Status || '籌備中',
        Registration_Count: regs.length,
        Registrations: regs
      };
    });

    list.sort(function (a, b) {
      return String(b.Created_At || '').localeCompare(String(a.Created_At || ''));
    });

    return jsonResponse_({
      ok: true,
      count: list.length,
      activities: list,
      templates: getTemplatesList_(sheets.tplSheet)
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

/**
 * POST 路由（支援 text/plain JSON，避免瀏覽器 CORS preflight 阻擋）
 * - action: "saveActivity"   新增或更新活動
 * - action: "registerMember" 學員電子報名（僅存姓名/代號、目標、答對題數）
 * - action: "updateReport"   更新出席人數、滿意度均分與結案狀態
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const data = JSON.parse(rawBody);
    const action = data.action;
    const sheets = ensureSheets_();

    if (action === 'saveActivity') {
      const act = data.activity || data;
      const activityId = String(act.Activity_ID || act.id || '').trim() || ('ACT-' + Date.now());
      const nowIso = new Date().toISOString();
      const aiJsonStr = typeof act.AI_JSON === 'string'
        ? act.AI_JSON
        : JSON.stringify(act.AI_JSON || act.aiData || {});

      const existing = sheetToObjects_(sheets.actSheet).find(function (r) {
        return String(r.Activity_ID).trim() === activityId;
      });

      const rowValues = [
        activityId,
        existing ? existing.Created_At : (act.Created_At || nowIso),
        act.Date || '',
        act.Time || '',
        act.Title || '',
        act.Location || '',
        act.Cost_Info || '',
        act.Transport || '',
        aiJsonStr,
        act.Attendance_Count !== undefined ? act.Attendance_Count : (existing ? existing.Attendance_Count : ''),
        act.Satisfaction_Avg !== undefined ? act.Satisfaction_Avg : (existing ? existing.Satisfaction_Avg : ''),
        act.Status || (existing ? existing.Status : '籌備中')
      ];

      if (existing) {
        sheets.actSheet.getRange(existing._rowIndex, 1, 1, HEADERS_ACTIVITIES.length).setValues([rowValues]);
      } else {
        sheets.actSheet.appendRow(rowValues);
      }

      return jsonResponse_({
        ok: true,
        action: 'saveActivity',
        Activity_ID: activityId,
        updated: Boolean(existing)
      });
    }

    if (action === 'registerMember' || action === 'register') {
      const activityId = String(data.Activity_ID || data.activityId || '').trim();
      const memberName = String(data.Member_Name || data.memberName || '').trim();
      const goalSelected = String(data.Goal_Selected || data.goalSelected || '').trim();
      const quizScore = data.Quiz_Score !== undefined ? data.Quiz_Score : (data.quizScore || 0);
      const source = String(data.Source || data.source || 'promo.html').trim();

      if (!activityId || !memberName) {
        return jsonResponse_({ ok: false, error: '活動編號與姓名／代號為必填' });
      }

      // 僅記錄姓名/代號、目標與答對題數，不儲存任何敏感個資
      sheets.regSheet.appendRow([
        new Date().toISOString(),
        activityId,
        memberName,
        goalSelected,
        quizScore,
        source
      ]);

      // 回傳最新該場報名名單供前端即時顯示
      const allRegs = sheetToObjects_(sheets.regSheet).filter(function (r) {
        return String(r.Activity_ID).trim() === activityId;
      }).map(function (r) {
        return {
          timestamp: r.Timestamp,
          memberName: r.Member_Name,
          goalSelected: r.Goal_Selected,
          quizScore: r.Quiz_Score,
          source: r.Source
        };
      });

      return jsonResponse_({
        ok: true,
        action: 'registerMember',
        Activity_ID: activityId,
        registrationCount: allRegs.length,
        registrations: allRegs
      });
    }

    if (action === 'updateReport') {
      const activityId = String(data.Activity_ID || data.activityId || '').trim();
      if (!activityId) {
        return jsonResponse_({ ok: false, error: '缺少 Activity_ID' });
      }

      const existing = sheetToObjects_(sheets.actSheet).find(function (r) {
        return String(r.Activity_ID).trim() === activityId;
      });
      if (!existing) {
        return jsonResponse_({ ok: false, error: '找不到對應活動：' + activityId });
      }

      const rowIdx = existing._rowIndex;
      if (data.Attendance_Count !== undefined) {
        sheets.actSheet.getRange(rowIdx, 10).setValue(data.Attendance_Count);
      }
      if (data.Satisfaction_Avg !== undefined) {
        sheets.actSheet.getRange(rowIdx, 11).setValue(data.Satisfaction_Avg);
      }
      sheets.actSheet.getRange(rowIdx, 12).setValue(data.Status || '已結案');

      // 若有回傳更新後的 AI_JSON（例如潤飾後成果摘要），一併更新
      if (data.AI_JSON) {
        const merged = safeParseJson_(existing.AI_JSON) || {};
        const patch = safeParseJson_(data.AI_JSON) || {};
        const combined = Object.assign({}, merged, patch);
        sheets.actSheet.getRange(rowIdx, 9).setValue(JSON.stringify(combined));
      }

      return jsonResponse_({
        ok: true,
        action: 'updateReport',
        Activity_ID: activityId,
        Status: data.Status || '已結案'
      });
    }

    if (action === 'saveTemplate') {
      const tpl = data.template || data;
      const templateId = String(tpl.Template_ID || tpl.id || '').trim() || ('tpl_' + Date.now());
      const blockType = String(tpl.Block_Type || tpl.blockType || 'purpose').trim();
      const shortName = String(tpl.Short_Name || tpl.shortName || '').trim();
      const content = String(tpl.Content || tpl.content || '');
      const updatedAt = new Date().toISOString();

      if (!shortName) {
        return jsonResponse_({ ok: false, error: '按鈕短名稱為必填' });
      }

      const existing = sheetToObjects_(sheets.tplSheet).find(function (r) {
        return String(r.Template_ID).trim() === templateId;
      });
      const rowValues = [templateId, blockType, shortName, content, updatedAt];
      if (existing) {
        sheets.tplSheet.getRange(existing._rowIndex, 1, 1, HEADERS_TEMPLATES.length).setValues([rowValues]);
      } else {
        sheets.tplSheet.appendRow(rowValues);
      }

      return jsonResponse_({
        ok: true,
        action: 'saveTemplate',
        Template_ID: templateId,
        templates: getTemplatesList_(sheets.tplSheet)
      });
    }

    if (action === 'deleteTemplate') {
      const templateId = String(data.Template_ID || data.templateId || data.id || '').trim();
      const blockType = String(data.Block_Type || data.blockType || '').trim();
      if (!templateId) {
        return jsonResponse_({ ok: false, error: '缺少 Template_ID' });
      }

      const existing = sheetToObjects_(sheets.tplSheet).find(function (r) {
        return String(r.Template_ID).trim() === templateId;
      });

      if (templateId.indexOf('builtin_') === 0 || data.isBuiltin === true) {
        const deletedRow = [templateId, blockType || (existing ? existing.Block_Type : ''), '__DELETED__', '__DELETED__', new Date().toISOString()];
        if (existing) {
          sheets.tplSheet.getRange(existing._rowIndex, 1, 1, HEADERS_TEMPLATES.length).setValues([deletedRow]);
        } else {
          sheets.tplSheet.appendRow(deletedRow);
        }
      } else if (existing) {
        sheets.tplSheet.deleteRow(existing._rowIndex);
      }

      return jsonResponse_({
        ok: true,
        action: 'deleteTemplate',
        Template_ID: templateId,
        templates: getTemplatesList_(sheets.tplSheet)
      });
    }

    return jsonResponse_({ ok: false, error: '未知的 action：' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}
