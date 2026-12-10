/**
 * 极简 Google Sheets 数据库。
 * - 每个分页第一行是栏位名，其余每行一笔资料。
 * - 写入时所有值都存成「纯文字」（前面加 '），避免 Sheets 自作主张把内容变成日期、数字或公式。
 * - 读出来全部是字串；布尔值用 '1' / '' 表示，阵列 / 物件用 JSON。
 * - 同一次请求内会快取读取结果；写入后自动清掉该分页的快取。
 *
 * 速度：每叫一次 Google 表格要等半秒左右，所以——
 * - 读：先看共用快取（CacheService，10 分钟）；没有的分页，用 Sheets API 一次全部拿回来。
 * - 写：排到队后重新读一次最新的（不用共用快取），写完换掉「版本号」，别人的旧快取就自动作废。
 * - 快取、Sheets API 出任何问题，都会自动退回一张一张读，只是比较慢，不会出错。
 */
const Db = (function () {
  let ss = null;
  const cache = {};

  const SLOW = { ProjectThumbs: true, AuditLog: true, ErrorLog: true }; // 很大、或很少读的分页：不放快取
  const TTL = 600;
  const CHUNK = 30000; // CacheService 一格最多 100KB
  let vers = null;     // 这次请求看到的各分页版本号
  let fresh = false;   // 正在排队写入：只用最新资料
  let batched = false;
  let touched = {};    // 这次请求改过的分页
  let lastRow = {};

  function shared() { return CacheService.getScriptCache(); }
  function names() { return Object.keys(SCHEMA).filter(function (n) { return !SLOW[n]; }); }

  function loadVers() {
    if (vers) return;
    const keys = names().map(function (n) { return 'v_' + n; });
    const got = shared().getAll(keys);
    const put = {};
    vers = {};
    names().forEach(function (n) {
      vers[n] = got['v_' + n];
      if (!vers[n]) put['v_' + n] = vers[n] = uid_();
    });
    if (Object.keys(put).length) shared().putAll(put, TTL);
  }

  /** 从共用快取拿 */
  function fromShared() {
    loadVers();
    const key = {};
    names().forEach(function (n) { if (!cache[n] && !touched[n] && vers[n] !== '-') key['d_' + n + '_' + vers[n] + '_'] = n; });
    const first = shared().getAll(Object.keys(key).map(function (k) { return k + '0'; }));
    Object.keys(key).forEach(function (k) {
      let s = first[k + '0'];
      if (!s) return;
      const cut = s.indexOf('|');
      const count = Number(s.slice(0, cut));
      s = s.slice(cut + 1);
      for (let i = 1; i < count; i++) {
        const more = shared().get(k + i);
        if (!more) return;
        s += more;
      }
      cache[key[k]] = toRecords(key[k], JSON.parse(s));
    });
  }

  function toShared(name, rows) {
    if (fresh || touched[name] || !vers || !vers[name] || vers[name] === '-') return;
    // 表情符号不能被切成两半，先换成 \\u 写法
    const s = JSON.stringify(rows).replace(/[\ud800-\udfff]/g, function (c) { return '\\u' + c.charCodeAt(0).toString(16); });
    const count = Math.ceil(s.length / CHUNK);
    if (count > 12) return;
    const put = {};
    for (let i = 0; i < count; i++) put['d_' + name + '_' + vers[name] + '_' + i] = (i ? '' : count + '|') + s.slice(i * CHUNK, (i + 1) * CHUNK);
    shared().putAll(put, TTL);
  }

  /** 还没有的分页，一次全部读回来 */
  function batch() {
    if (batched) return;
    batched = true;
    const want = names().filter(function (n) { return !cache[n] && !touched[n]; });
    const get = function () {
      return Sheets.Spreadsheets.Values.batchGet(prop_('SHEET_ID'), {
        ranges: want.map(function (n) { return n + '!A1:Z'; }), majorDimension: 'ROWS', valueRenderOption: 'FORMATTED_VALUE',
      });
    };
    let res;
    try {
      res = get();
    } catch (e) {
      // 有一张分页还没建，整批就会失败：先建好再拿一次
      const missing = want.filter(function (n) { return !book().getSheetByName(n); });
      if (!missing.length) throw e;
      missing.forEach(sheet);
      SpreadsheetApp.flush();
      res = get();
    }
    want.forEach(function (n, k) {
      const all = res.valueRanges[k].values || [];
      const rows = all.slice(1).map(function (r) { return SCHEMA[n].map(function (c, j) { return r[j] === undefined || r[j] === null ? '' : String(r[j]); }); });
      if ((all[0] || []).length >= SCHEMA[n].length) headerOk[n] = true;
      cache[n] = toRecords(n, rows);
      if (fresh) lastRow[n] = Math.max(1, all.length);
      else try { toShared(n, rows); } catch (e) { /* 放不进快取也没关系 */ }
    });
  }

  function toRecords(name, rows) {
    return rows.map(function (r, i) {
      const o = { _row: i + 2 };
      SCHEMA[name].forEach(function (c, j) { o[c] = r[j] === undefined ? '' : r[j]; });
      return o;
    });
  }

  /** 排到队了、开始写入前：丢掉之前读的，全部重新来 */
  function begin() {
    Object.keys(cache).forEach(function (k) { delete cache[k]; });
    fresh = true;
    batched = false;
    vers = null;
    touched = {};
    lastRow = {};
  }

  /** 要改这个分页了：改完之前，别人不要把读到的放进快取 */
  function touch(name) {
    delete cache[name];
    if (touched[name]) return;
    touched[name] = true;
    if (!SLOW[name]) try { shared().put('v_' + name, '-', TTL); } catch (e) { /* 忽略 */ }
  }

  /** 全部写好了：换新的版本号 */
  function publish() {
    const put = {};
    Object.keys(touched).forEach(function (n) { if (!SLOW[n]) put['v_' + n] = uid_(); });
    if (Object.keys(put).length) try { shared().putAll(put, TTL); } catch (e) {
      try { shared().removeAll(Object.keys(put)); } catch (e2) { /* 快取坏了：版本号还是「-」，大家会直接读资料表 */ }
    }
    fresh = false;
    touched = {};
    vers = null;
    lastRow = {};
  }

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
    if (!SLOW[name] && !touched[name]) {
      if (!fresh && !vers) try { fromShared(); } catch (e) { console.error('cache: ' + e.message); }
      if (cache[name]) return cache[name];
      try { batch(); } catch (e) { console.error('batch: ' + e.message); }
      if (cache[name]) return cache[name];
    }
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
    append(name, [rowOf(name, obj)]);
    return plain(name, obj);
  }

  function insertMany(name, list) {
    if (list.length) append(name, list.map(function (o) { return rowOf(name, o); }));
  }

  function append(name, rows) {
    const sh = writable(name);
    const at = (lastRow[name] || sh.getLastRow()) + 1;
    touch(name);
    sh.getRange(at, 1, rows.length, SCHEMA[name].length).setValues(rows);
    if (fresh) lastRow[name] = at + rows.length - 1;
  }

  /** record 必须是 all() 读出来的物件（带 _row） */
  function update(name, record, patch) {
    const merged = Object.assign({}, record, patch);
    const sh = writable(name);
    touch(name);
    sh.getRange(record._row, 1, 1, SCHEMA[name].length).setValues([rowOf(name, merged)]);
    return plain(name, merged);
  }

  /** 一次改同一个分页的很多行：{ 编号: 要改的栏位 } */
  function updateMany(name, patches) {
    const rows = all(name);
    const sh = writable(name);
    touch(name);
    rows.forEach(function (r) {
      if (patches[r.id]) sh.getRange(r._row, 1, 1, SCHEMA[name].length).setValues([rowOf(name, Object.assign({}, r, patches[r.id]))]);
    });
  }

  /** 真正删除整行（只用于登录凭证、通知这类可丢弃的资料） */
  function removeRows(name, records) {
    if (!records.length) return;
    const sh = sheet(name);
    touch(name);
    delete lastRow[name];
    records.map(function (r) { return r._row; })
      .sort(function (a, b) { return b - a; })
      .forEach(function (row) { sh.deleteRow(row); });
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

  function live(name) {
    return all(name).filter(function (r) { return r.deleted !== '1'; });
  }

  return { book: book, sheet: sheet, all: all, live: live, byId: byId, whereFirst: whereFirst, begin: begin, publish: publish, insert: insert, insertMany: insertMany, update: update, updateMany: updateMany, removeRows: removeRows };
})();
