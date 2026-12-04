function err_(message, code) {
  const e = new Error(message);
  e.code = code || 400;
  return e;
}

function now_() {
  return new Date().toISOString();
}

function uid_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 16);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** 清理用户输入的文字：转成字串、去头尾空白、限制长度 */
function text_(v, max) {
  const s = v == null ? '' : String(v).trim();
  return s.slice(0, max || 500);
}

function required_(v, label) {
  if (!v) throw err_('请填写' + label);
  return v;
}

/** 'YYYY-MM-DD' 当成马来西亚时间的当天 0 点；其他当 ISO 时间 */
function toMs_(s) {
  if (!s) return NaN;
  s = String(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(s + 'T00:00:00+08:00');
  return Date.parse(s);
}

function isDate_(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
}

function addDays_(dateStr, n) {
  const d = new Date(Date.parse(dateStr + 'T00:00:00Z') + n * 864e5);
  return d.toISOString().slice(0, 10);
}

function canManage_(me) {
  return me.role === 'admin' || me.role === 'core';
}

function audit_(me, action, detail) {
  try {
    Db.insert('AuditLog', { at: now_(), userId: me ? me.id : '', action: action, detail: typeof detail === 'string' ? detail : JSON.stringify(detail || '') });
  } catch (e) { /* 日志失败不影响主流程 */ }
}

function logError_(action, e) {
  try {
    Db.insert('ErrorLog', { at: now_(), action: action || '', message: String(e && e.message || e), stack: String(e && e.stack || '').slice(0, 2000) });
  } catch (x) { console.error(x); }
}

function siteLink_(hash) {
  const base = SETTINGS.SITE_URL || '';
  return base ? base.replace(/#.*$/, '') + (hash ? '#' + hash : '') : '';
}
