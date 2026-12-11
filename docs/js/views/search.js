import { call } from '../api.js';
import { user, TAGS, EVENT_TYPES } from '../store.js';
import { $, esc, ago, fmt, loading } from '../util.js';
import { icon } from '../icons.js';
import { tSys, t, LANG, builtIn } from '../i18n.js';

const KINDS = [['post', t('讨论区'), 'chat'], ['project', t('项目'), 'board'], ['task', LANG === 'en' ? 'Tasks' : t('任务'), 'check'], ['item', t('资料和文件'), 'folder'], ['event', t('日历'), 'calendar']];

/** 中文一个字就可以找；英文至少两个字母 */
const longEnough = (q) => q.length >= 2 || /[^\x00-\x7f]/.test(q);

export async function view(query) {
  const root = $('#view');
  const start = (query.get('q') || '').trim();
  root.innerHTML = `
    <div class="narrow">
      <div class="page-head"><div><h1>${t('搜索')}</h1></div></div>
      <form class="search search-big" id="sform">${icon('search', 18)}<input name="q" type="search" autocomplete="off" maxlength="80" placeholder="${t('找帖子、项目、任务、资料、活动…')}" value="${esc(start)}"></form>
      <div id="results"></div>
    </div>`;
  const input = $('#sform input');
  const box = $('#results');
  let only = 'all';
  let seq = 0;
  let timer = null;
  let last = null;

  const draw = () => {
    if (!last) return;
    const total = KINDS.reduce((n, [k]) => n + (last.data[k] || []).length, 0);
    if (!total) { box.innerHTML = `<div class="empty">${t('找不到「{q}」。试试短一点的字，或换另一种语言。', { q: esc(last.q) })}</div>`; return; }
    const kinds = KINDS.filter(([k]) => (last.data[k] || []).length);
    const shown = kinds.some(([k]) => k === only) ? only : 'all';
    box.innerHTML = `
      <div class="chips">${[['all', t('全部'), total], ...kinds.map(([k, l]) => [k, l, last.data[k].length])].map(([k, l, n]) => `<button type="button" class="chip ${k === shown ? 'active' : ''}" data-kind="${k}">${l} <b class="chip-n">${n}</b></button>`).join('')}</div>
      ${kinds.filter(([k]) => shown === 'all' || shown === k).map(([k, l, ic]) => `
        <h5>${l}</h5><div class="card rows">${last.data[k].map((x) => result(k, ic, x, last.q)).join('')}</div>`).join('')}`;
    box.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { only = b.dataset.kind; draw(); }));
  };

  const run = async () => {
    const q = input.value.trim();
    if (!document.body.contains(input) || (last && q === last.q)) return; // 已离开这一页 / 没变
    const mine = ++seq;
    history.replaceState(null, '', '#/search' + (q ? '?q=' + encodeURIComponent(q) : ''));
    if (!longEnough(q)) { last = null; box.innerHTML = hint(); return; }
    last = null;
    box.innerHTML = loading();
    try {
      const data = await call('search', { q });
      if (mine !== seq || !document.body.contains(box)) return; // 已经改搜别的字
      last = { q, data };
      draw();
    } catch (e) { if (mine === seq) box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  };
  $('#sform').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); run(); });
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 500); });
  box.innerHTML = hint();
  input.focus();
  input.setSelectionRange(start.length, start.length);
  if (start) run();
}

const hint = () => `<p class="muted small search-hint">${t('一次打几个字会找「全部都有」的结果。看不到的项目和资料不会出现。')}</p>`;

function mark(text, q) {
  const words = q.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return esc(text);
  // 先切开再逐段转义；奇数段就是找到的字
  return String(text ?? '').split(new RegExp('(' + words.join('|') + ')', 'i')).map((s, i) => (i % 2 ? `<mark>${esc(s)}</mark>` : esc(s))).join('');
}

function result(kind, ic, x, q) {
  const label = kind === 'post' ? TAGS[x.sub]?.label : kind === 'event' ? EVENT_TYPES[x.sub]?.label : tSys(x.sub);
  const who = user(x.by)?.name;
  const when = kind === 'event' ? fmt.date(x.at) : kind === 'task' ? (x.done ? t('已完成') : x.dueDate ? fmt.short(x.dueDate) : '') : ago(x.at);
  const sub = [label, who, when].filter(Boolean).map(esc).join(' · ');
  return `<div class="row-line"><a class="row-main" href="#${esc(x.link)}"><span class="row-ic">${icon(ic, 17)}</span><span class="grow"><b>${mark(builtIn(x).title, q)}</b>${x.snippet && builtIn(x) === x ? `<span class="row-snip">${mark(x.snippet, q)}</span>` : ''}<small class="muted">${sub}</small></span></a></div>`;
}
