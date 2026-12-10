import { t, LOCALE } from './i18n.js';

export const TZ = 'Asia/Kuala_Lumpur';

export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- 日期（一律以马来西亚时间显示） ---------- */
const dtf = (opts) => new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, ...opts });
export const fmt = {
  date: (iso) => dtf({ year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' }).format(toDate(iso)),
  short: (iso) => dtf({ month: 'short', day: 'numeric' }).format(toDate(iso)),
  time: (iso) => dtf({ hour: '2-digit', minute: '2-digit', hour12: false }).format(toDate(iso)),
  full: (iso) => dtf({ year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(toDate(iso)),
};

/** 'YYYY-MM-DD' 视为马来西亚当天 0 点 */
export function toDate(s) {
  if (s instanceof Date) return s;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(s + 'T00:00:00+08:00');
  return new Date(s);
}

/** 任何时间 → 马来西亚日期 'YYYY-MM-DD' */
export function ymd(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(toDate(d));
}

export function hm(d) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(toDate(d));
}

export function addDays(dateStr, n) {
  const d = new Date(Date.parse(dateStr + 'T00:00:00Z') + n * 864e5);
  return d.toISOString().slice(0, 10);
}

export function todayStr() {
  return ymd(new Date());
}

/** 马来西亚的日期 + 时间 → ISO */
export function toIso(date, time) {
  return new Date(`${date}T${time || '00:00'}:00+08:00`).toISOString();
}

export function weekdayIdx(dateStr) {
  // 0 = 星期一 … 6 = 星期日
  return (new Date(dateStr + 'T00:00:00Z').getUTCDay() + 6) % 7;
}

export function ago(iso) {
  if (!iso) return '';
  const s = (Date.now() - toDate(iso).getTime()) / 1000;
  if (s < 60) return t('刚刚');
  if (s < 3600) return t('{n} 分钟前', { n: Math.floor(s / 60) });
  if (s < 86400) return t('{n} 小时前', { n: Math.floor(s / 3600) });
  if (s < 86400 * 7) return t('{n} 天前', { n: Math.floor(s / 86400) });
  return fmt.short(iso);
}

/* ---------- 内容显示 ---------- */
export function renderBody(text, users = []) {
  let h = esc(text);
  const names = users.map((u) => u.name).filter(Boolean).sort((a, b) => b.length - a.length).map((n) => esc('@' + n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // 网址遇到中文字、中文标点就停；最后面的句号、逗号、括号不算进去
  const url = "https?:\\/\\/(?:(?!&quot;|&#39;|&lt;|&gt;)[^\\s<\\u3000-\\u303f\\u4e00-\\u9fff\\uff00-\\uffef])+";
  h = h.replace(new RegExp([`(${url})`, ...(names.length ? [`(${names.join('|')})`] : [])].join('|'), 'g'), (m, u) => {
    if (!u) return `<span class="mention">${m}</span>`;
    const link = u.replace(/[.,:!?)\]]+$/, '');
    return `<a href="${link}" target="_blank" rel="noopener">${link}</a>${u.slice(link.length)}`;
  });
  return h.replace(/\n/g, '<br>');
}

const PALETTE = ['#5b5bd6', '#0e9f6e', '#d97706', '#db2777', '#0891b2', '#7c3aed', '#dc2626', '#4d7c0f'];
export function avatar(user, size = 36) {
  const name = user?.name || t('系统');
  if (user?.avatar) {
    return `<img class="avatar" src="${esc(user.avatar)}" alt="" referrerpolicy="no-referrer" style="width:${size}px;height:${size}px">`;
  }
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  const bg = user ? PALETTE[hash % PALETTE.length] : '#9ca3af';
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:${bg};font-size:${Math.round(size * 0.42)}px">${esc([...name][0].toUpperCase())}</span>`;
}

export function fileSize(n) {
  n = Number(n || 0);
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

/* ---------- 提示、对话框 ---------- */
export function toast(msg, type = 'ok') {
  document.querySelectorAll('.toast').forEach((x) => x.remove()); // 一次只显示最新一条，不要叠在一起
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, type === 'error' ? 5000 : 2600);
}

/**
 * 打开对话框。onSubmit(form) 回传 Promise；成功就关闭，失败显示错误。
 */
export function modal({ title, body, submitText = t('保存'), onSubmit, onMount, onClose, wide = false, footer = true }) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `
    <form class="modal ${wide ? 'modal-wide' : ''}" novalidate>
      <div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="icon-btn" data-close aria-label="${t('关闭')}">✕</button></div>
      <div class="modal-body">${body}</div>
      <div class="modal-error" hidden></div>
      ${footer ? `<div class="modal-foot"><button type="button" class="btn btn-ghost" data-close>${t('取消')}</button><button type="submit" class="btn btn-primary">${esc(submitText)}</button></div>` : ''}
    </form>`;
  document.body.appendChild(wrap);
  document.body.classList.add('no-scroll');
  const form = wrap.querySelector('form');
  const close = () => { wrap.remove(); document.body.classList.remove('no-scroll'); document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  wrap.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit) return close();
    const btn = form.querySelector('button[type=submit]');
    const errBox = form.querySelector('.modal-error');
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = t('处理中…');
    errBox.hidden = true;
    try {
      const keepOpen = await onSubmit(form);
      if (keepOpen !== true) close();
    } catch (err) {
      errBox.textContent = err.message || t('出错了');
      errBox.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  });
  onMount?.(form, close);
  setTimeout(() => form.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),textarea,select')?.focus(), 30);
  return close;
}

export function confirmBox(message, okText = t('确定')) {
  return new Promise((resolve) => {
    let ok = false;
    modal({
      title: t('请确认'), body: `<p>${esc(message)}</p>`, submitText: okText,
      onSubmit: async () => { ok = true; },
      onClose: () => resolve(ok),
    });
  });
}

/* ---------- 文件 ---------- */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error(t('读取文件失败')));
    r.readAsDataURL(file);
  });
}

export function downloadBase64(data, name, mime) {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime || 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name || 'file';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ---------- @提到 自动完成 ---------- */
export function attachMentions(textarea, getUsers) {
  const box = document.createElement('div');
  box.className = 'mention-box';
  box.hidden = true;
  textarea.parentElement.style.position = 'relative';
  textarea.parentElement.appendChild(box);
  let matches = [];
  let active = 0;

  const query = () => {
    const before = textarea.value.slice(0, textarea.selectionStart);
    const m = before.match(/(?:^|[^A-Za-z0-9._%+-])@([^\s@]{0,20})$/);
    return m ? m[1] : null;
  };
  const insert = (u) => {
    const pos = textarea.selectionStart;
    const before = textarea.value.slice(0, pos).replace(/@([^\s@]{0,20})$/, '@' + u.name + ' ');
    textarea.value = before + textarea.value.slice(pos);
    textarea.selectionStart = textarea.selectionEnd = before.length;
    box.hidden = true;
    textarea.focus();
  };
  const render = () => {
    box.innerHTML = matches.map((u, i) => `<div class="mention-item ${i === active ? 'active' : ''}" data-i="${i}">${avatar(u, 22)}<span>${esc(u.name)}</span></div>`).join('');
  };
  textarea.addEventListener('input', () => {
    const q = query();
    if (q === null) { box.hidden = true; return; }
    matches = getUsers().filter((u) => u.status === 'active' && u.name.toLowerCase().includes(q.toLowerCase())).slice(0, 6);
    active = 0;
    box.hidden = !matches.length;
    render();
  });
  textarea.addEventListener('keydown', (e) => {
    if (box.hidden) return;
    if (e.key === 'ArrowDown') { active = (active + 1) % matches.length; render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = (active - 1 + matches.length) % matches.length; render(); e.preventDefault(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { insert(matches[active]); e.preventDefault(); }
    else if (e.key === 'Escape') { box.hidden = true; e.stopPropagation(); }
  });
  box.addEventListener('mousedown', (e) => {
    const it = e.target.closest('.mention-item');
    if (it) { e.preventDefault(); insert(matches[Number(it.dataset.i)]); }
  });
  textarea.addEventListener('blur', () => setTimeout(() => (box.hidden = true), 150));
}

export function loading() {
  return '<div class="loading"><span class="spinner"></span>' + t('载入中…') + '</div>';
}

export function errorView(err) {
  return `<div class="empty">😕 ${esc(err?.message || t('载入失败'))}<br><button class="btn btn-ghost" onclick="location.reload()">${t('重新整理')}</button></div>`;
}
