/**
 * 极简 Google Sheets 数据库。
 * - 每个分页第一行是栏位名，其余每行一笔资料。
 * - 写入时所有值都存成「纯文字」（前面加 '），避免 Sheets 自作主张把内容变成日期、数字或公式。
 * - 读出来全部是字串；布尔值用 '1' / '' 表示，阵列 / 物件用 JSON。
 * - 同一次请求内会快取读取结果；写入后自动清掉该分页的快取。
 */
const Db = (function () {
  let ss = null;
  const cache = {};

  function book() {
    if (!ss) {
      const id = prop_('SHEET_ID');
      if (!id) throw err_('系统还没完成设定（请先在 Apps Script 执行 setup）', 500);
      ss = SpreadsheetApp.openById(id);
    }
    return ss;
  }

  function sheet(name) {
    let sh = book().getSheetByName(name);
    if (!sh && SCHEMA[name]) {
      // 新版本加的分页：第一次用到时自动建立
      sh = book().insertSheet(name);
      sh.getRange(1, 1, 1, SCHEMA[name].length).setValues([SCHEMA[name]]).setFontWeight('bold').setBackground('#eef0ff');
      sh.setFrozenRows(1);
    }
    if (!sh) throw err_('找不到资料表：' + name, 500);
    return sh;
  }

  /** 写入前确认标题列有新栏位（后来加在最后面的栏位），每次请求每个分页只检查一次 */
  const headerOk = {};
  function writable(name) {
    const sh = sheet(name);
    if (!headerOk[name]) {
      const cols = SCHEMA[name];
      if (sh.getLastColumn() < cols.length) sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#eef0ff');
      headerOk[name] = true;
    }
    return sh;
  }

  function enc(v) {
    if (v === undefined || v === null || v === false || v === '') return '';
    if (v === true) return "'1";
    if (typeof v === 'object') v = JSON.stringify(v);
    return "'" + String(v);
  }

  function all(name) {
    if (cache[name]) return cache[name];
    const sh = sheet(name);
    const cols = SCHEMA[name];
    const last = sh.getLastRow();
    const rows = last < 2 ? [] : sh.getRange(2, 1, last - 1, cols.length).getValues();
    const out = rows.map(function (r, i) {
      const o = { _row: i + 2 };
      cols.forEach(function (c, j) { o[c] = r[j] === '' || r[j] == null ? '' : String(r[j]); });
      return o;
    });
    cache[name] = out;
    return out;
  }

  /** 写进去的值变成跟 all() 读出来一样的样子（全部字串），回传的资料才跟资料表一致 */
  function plain(name, obj) {
    const out = Object.assign({}, obj);
    SCHEMA[name].forEach(function (c) { out[c] = enc(obj[c]).replace(/^'/, ''); });
    return out;
  }

  function rowOf(name, obj) {
    return SCHEMA[name].map(function (c) { return enc(obj[c]); });
  }

  function insert(name, obj) {
    const sh = writable(name);
    sh.getRange(sh.getLastRow() + 1, 1, 1, SCHEMA[name].length).setValues([rowOf(name, obj)]);
    delete cache[name];
    return plain(name, obj);
  }

  function insertMany(name, list) {
    if (!list.length) return;
    const sh = writable(name);
    sh.getRange(sh.getLastRow() + 1, 1, list.length, SCHEMA[name].length)
      .setValues(list.map(function (o) { return rowOf(name, o); }));
    delete cache[name];
  }

  /** record 必须是 all() 读出来的物件（带 _row） */
  function update(name, record, patch) {
    const merged = Object.assign({}, record, patch);
    writable(name).getRange(record._row, 1, 1, SCHEMA[name].length).setValues([rowOf(name, merged)]);
    delete cache[name];
    return plain(name, merged);
  }

  /** 真正删除整行（只用于登录凭证、通知这类可丢弃的资料） */
  function removeRows(name, records) {
    const sh = sheet(name);
    records.map(function (r) { return r._row; })
      .sort(function (a, b) { return b - a; })
      .forEach(function (row) { sh.deleteRow(row); });
    delete cache[name];
  }

  function byId(name, id) {
    if (!id) return null;
    return all(name).find(function (r) { return r.id === String(id); }) || null;
  }

  /**
   * 只读「第一栏等于 value」的列（先读第一栏，再只拿需要的那几段）。
   * 给资料量大、又不需要整张读的分页用，例如照片缩图。
   */
  function whereFirst(name, value) {
    const sh = sheet(name);
    const cols = SCHEMA[name];
    const last = sh.getLastRow();
    if (last < 2) return [];
    const keys = sh.getRange(2, 1, last - 1, 1).getValues();
    const out = [];
    let from = -1;
    for (let i = 0; i <= keys.length; i++) {
      const hit = i < keys.length && String(keys[i][0]) === String(value);
      if (hit && from < 0) from = i;
      if (!hit && from >= 0) {
        sh.getRange(from + 2, 1, i - from, cols.length).getValues().forEach(function (r, k) {
          const o = { _row: from + 2 + k };
          cols.forEach(function (c, j) { o[c] = r[j] === '' || r[j] == null ? '' : String(r[j]); });
          out.push(o);
        });
        from = -1;
      }
    }
    return out;
  }

  /** 丢掉快取：排队等到自己写入时，要重新读一次最新的 */
  function forget(name) {
    delete cache[name];
  }

  function live(name) {
    return all(name).filter(function (r) { return r.deleted !== '1'; });
  }

  return { book: book, sheet: sheet, all: all, live: live, byId: byId, whereFirst: whereFirst, forget: forget, insert: insert, insertMany: insertMany, update: update, removeRows: removeRows };
})();
