import { call } from '../api.js';
import { state, user, userName, activeUsers, isAdmin } from '../store.js';
import { $, esc, avatar, fmt, todayStr, modal, confirmBox, toast } from '../util.js';
import { t, LOCALE } from '../i18n.js';
import { icon } from '../icons.js';
import { csv } from './projects.js';

/*
 * 业绩报表。后台已经过滤好：非管理员只会收到自己有份的记录，而且只有自己那一份（myShare），
 * 没有别人的分配。管理员收到全部（shares）。
 */

const nf = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rm = (n) => 'RM ' + nf.format(Number(n) || 0);
const rmShort = (n) => {
  n = Number(n) || 0;
  if (n >= 1e6) return 'RM ' + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e3) return 'RM ' + (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k';
  return 'RM ' + Math.round(n);
};
// 柱子颜色跟着外观走：CSS .chart .bar 用 var(--gold)（日间 #a87420、夜间 #c9a15a，都已检查过对比）
const monthName = (m) => new Intl.DateTimeFormat(LOCALE, { month: 'short' }).format(new Date(2026, m, 1));

export async function view(query) {
  const year = query.get('year') || todayStr().slice(0, 4);
  const q = (query.get('q') || '').toLowerCase();
  const d = await call('sales.list', { year });
  const admin = d.admin;
  if (admin && query.get('who')) return person(query, d, year);
  const years = [...new Set([todayStr().slice(0, 4), ...d.years])].sort().reverse();
  const mon = monthOf(query, year);
  const recs = d.records.filter((r) => (!mon || r.date.startsWith(mon)) && (!q || (r.project + ' ' + (r.client || '')).toLowerCase().includes(q)));
  const value = (r) => (admin ? r.amount : r.myShare);
  const thisMonth = todayStr().slice(0, 7);
  const sum = (list, f) => list.reduce((s, r) => s + (Number(f(r)) || 0), 0);

  // 每月
  const months = Array.from({ length: 12 }, (_, m) => {
    const key = `${year}-${String(m + 1).padStart(2, '0')}`;
    return { m, key, v: sum(d.records.filter((r) => r.date.slice(0, 7) === key), value) };
  });
  const yearTotal = sum(d.records, value);
  const monthTotal = sum(d.records.filter((r) => r.date.slice(0, 7) === thisMonth), value);
  const stat = (n, l, s) => `<div class="stat"><div class="stat-n money">${n}</div><div class="stat-l">${l}</div>${s ? `<div class="stat-s">${s}</div>` : ''}</div>`;

  // 管理员：每个人
  let people = [];
  if (admin) {
    const by = {};
    d.records.forEach((r) => r.shares.forEach((s) => { by[s.userId] = by[s.userId] || { total: 0, n: 0 }; by[s.userId].total += s.amount; by[s.userId].n += 1; }));
    const all = sum(Object.values(by), (x) => x.total);
    people = Object.entries(by).map(([id, x]) => ({ id, ...x, pct: all ? (x.total / all) * 100 : 0 })).sort((a, b) => b.total - a.total);
  }

  $('#view').innerHTML = `
    <div class="page-head"><div><div class="eyebrow">${admin ? t('管理员 · 全部业绩') : t('我的业绩')}</div><h1>${t('业绩报表')}</h1>
      <p class="muted small">${admin ? t('只有你（管理员）看得到每个人的分配。成员只看到自己有份的记录和自己那一份。') : t('你只会看到自己有份的项目：项目总额和你分到的金额。')}</p></div>
      <div class="head-actions">
        <select id="year">${years.map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>
        <button class="btn btn-ghost btn-sm" id="export">${icon('download', 15)} ${t('导出 CSV')}</button>
        ${admin ? `<button class="btn btn-primary btn-sm" id="add">${icon('plus', 15)} ${t('新增业绩')}</button>` : ''}
      </div></div>
    <div class="stats">
      ${admin
        ? stat(rm(yearTotal), t('{y} 年团队业绩', { y: year }), t('{n} 笔记录', { n: d.records.length })) + stat(rm(monthTotal), t('本月团队业绩'), '') + stat(people.length, t('有业绩的成员'), '') + stat(rm(d.records.length ? yearTotal / d.records.length : 0), t('平均每笔'), '')
        : stat(rm(yearTotal), t('{y} 年我的业绩', { y: year }), '') + stat(rm(monthTotal), t('本月我的业绩'), '') + stat(d.records.length, t('参与的项目'), '') + stat(rm(sum(d.records, (r) => r.amount)), t('参与项目总额'), t('团队一起完成的金额'))}
    </div>
    <div class="${admin ? 'dash-grid' : ''}">
      <div class="card pad">
        <div class="card-head"><h3>${admin ? t('每月团队业绩') : t('每月我的业绩')}</h3><small class="muted">${year} · RM</small></div>
        ${chart(months, mon)}
      </div>
      ${admin ? `<div class="card pad">
        <div class="card-head"><h3>${t('成员业绩')}</h3><small class="muted">${t('点名字看明细')}</small></div>
        ${people.length ? `<table class="tbl compact"><thead><tr><th>${t('成员')}</th><th class="num">${t('笔数')}</th><th class="num">${t('业绩')}</th><th class="num">%</th><th></th></tr></thead><tbody>
          ${people.map((x) => `<tr class="row-link" data-href="${whoLink(x.id, year)}"><td><a class="person" href="${whoLink(x.id, year)}" title="${t('看这笔业绩从哪里来')}">${avatar(user(x.id), 22)} ${esc(userName(x.id))}</a></td><td class="num">${x.n}</td><td class="num"><b>${rm(x.total)}</b></td><td class="num muted">${x.pct.toFixed(0)}%</td><td class="go">›</td></tr>`).join('')}
        </tbody></table>` : `<p class="muted small">${t('这一年还没有记录')}</p>`}
      </div>` : ''}
    </div>
    <div class="filters" style="margin-top:22px">
      <label class="search">${icon('search', 15)}<input id="q" placeholder="${t('搜寻项目或客户')}" value="${esc(query.get('q') || '')}"></label>${monthChip(mon)}
    </div>
    <div class="card table-wrap"><table class="tbl"><thead><tr>
      <th>${t('日期')}</th><th>${t('项目')}</th><th>${t('客户')}</th><th class="num">${t('项目总额')}</th>
      ${admin ? `<th>${t('分配')}</th><th></th>` : `<th class="num">${t('我的业绩')}</th>`}
    </tr></thead><tbody>
      ${recs.map((r) => `<tr>
        <td class="nowrap">${esc(fmt.short(r.date))}</td><td><b>${esc(r.project)}</b>${admin && r.notes ? `<div class="small muted">${esc(r.notes)}</div>` : ''}</td><td>${esc(r.client || '')}</td>
        <td class="num">${rm(r.amount)}</td>
        ${admin
          ? `<td class="small">${r.shares.map((s) => `<a class="share" href="${whoLink(s.userId, year)}">${esc(userName(s.userId))} <b>${rm(s.amount)}</b></a>`).join('')}</td>
             <td class="right nowrap"><button class="icon-btn" data-edit="${r.id}" title="${t('编辑')}">${icon('edit', 15)}</button><button class="icon-btn danger-text" data-del="${r.id}" title="${t('删除')}">${icon('trash', 15)}</button></td>`
          : `<td class="num"><b>${rm(r.myShare)}</b></td>`}
      </tr>`).join('') || `<tr><td colspan="${admin ? 6 : 5}" class="empty small">${t('这一年还没有记录')}</td></tr>`}
    </tbody>
    ${recs.length ? `<tfoot><tr><td colspan="3">${t('合计')}</td><td class="num">${rm(sum(recs, (r) => r.amount))}</td>${admin ? '<td></td><td></td>' : `<td class="num">${rm(sum(recs, (r) => r.myShare))}</td>`}</tr></tfoot>` : ''}
    </table></div>`;

  const qs = (patch) => '#/sales?' + new URLSearchParams({ year, q: query.get('q') || '', m: query.get('m') || '', ...patch }).toString();
  $('#year').addEventListener('change', (e) => (location.hash = qs({ year: e.target.value, m: '' })));
  $('#q').addEventListener('change', (e) => (location.hash = qs({ q: e.target.value })));
  $('#export').addEventListener('click', () => csv(`sales-${year}.csv`, admin
    ? [[t('日期'), t('项目'), t('客户'), t('项目总额'), t('成员'), t('业绩'), t('备注')],
      ...recs.flatMap((r) => r.shares.map((s) => [r.date, r.project, r.client, r.amount, userName(s.userId), s.amount, r.notes]))]
    : [[t('日期'), t('项目'), t('客户'), t('项目总额'), t('我的业绩')], ...recs.map((r) => [r.date, r.project, r.client, r.amount, r.myShare])]));
  $('#add')?.addEventListener('click', () => saleForm(null, query));
  $('#view').querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => saleForm(d.records.find((r) => r.id === b.dataset.edit), query)));
  $('#view').querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const r = d.records.find((x) => x.id === b.dataset.del);
    if (!(await confirmBox(t('删除「{p}」这笔业绩？', { p: r.project }), t('删除')))) return;
    await call('sales.delete', { id: r.id });
    toast(t('已删除'));
    view(query);
  }));
  bindChart((m) => (location.hash = qs({ m: mon.endsWith('-' + m) ? '' : m })));
  $('#m-clear')?.addEventListener('click', () => (location.hash = qs({ m: '' })));
  bindRowLinks($('#view'));
}

const whoLink = (id, year) => `#/sales?${new URLSearchParams({ year, who: id })}`;

/** 网址里的 m=08 → '2026-08'（没有就空白） */
function monthOf(query, year) {
  const m = query.get('m') || '';
  return /^(0[1-9]|1[0-2])$/.test(m) ? `${year}-${m}` : '';
}

function monthChip(mon) {
  return mon ? `<span class="filter-chip">${esc(monthName(Number(mon.slice(5)) - 1))} <button type="button" class="chip-x" id="m-clear" aria-label="${t('清除筛选')}">${icon('x', 12)}</button></span>` : '';
}

/** 整列都可以点（里面的连结、按钮照旧） */
function bindRowLinks(root) {
  root.querySelectorAll('tr[data-href]').forEach((tr) => tr.addEventListener('click', (e) => { if (!e.target.closest('a,button')) location.hash = tr.dataset.href; }));
}

/* ---------------- 管理员：某个人的明细（钱从哪里来） ---------------- */
function person(query, d, year) {
  const id = query.get('who');
  const u = user(id);
  const years = [...new Set([todayStr().slice(0, 4), year, ...d.years])].sort().reverse();
  const mon = monthOf(query, year);
  const cut = (n) => Math.round(n * 100) / 100;
  // 一笔记录里同一个人出现两次就加起来
  const all = d.records.map((r) => ({ ...r, mine: cut(r.shares.filter((s) => s.userId === id).reduce((a, s) => a + s.amount, 0)), in: r.shares.some((s) => s.userId === id) })).filter((r) => r.in);
  const sum = (list) => cut(list.reduce((a, r) => a + r.mine, 0));
  const total = sum(all);
  const team = d.records.reduce((a, r) => a + r.shares.reduce((b, s) => b + s.amount, 0), 0);
  const months = Array.from({ length: 12 }, (_, m) => {
    const key = `${year}-${String(m + 1).padStart(2, '0')}`;
    return { m, key, v: sum(all.filter((r) => r.date.startsWith(key))) };
  });
  const list = all.filter((r) => !mon || r.date.startsWith(mon)).sort((a, b) => (a.date < b.date ? 1 : -1));
  const listTotal = sum(list);
  const top = all.slice().sort((a, b) => b.mine - a.mine)[0];
  const qs = (patch) => '#/sales?' + new URLSearchParams({ year, who: id, m: query.get('m') || '', ...patch }).toString();
  const others = [...new Set(d.records.flatMap((r) => r.shares.map((s) => s.userId)))].concat(id).filter((x, i, a) => a.indexOf(x) === i);
  const stat = (n, l, s) => `<div class="stat"><div class="stat-n money">${n}</div><div class="stat-l">${l}</div>${s ? `<div class="stat-s">${s}</div>` : ''}</div>`;

  $('#view').innerHTML = `
    <a class="back" href="#/sales?year=${year}">${icon('arrowLeft', 15)} ${t('业绩报表')}</a>
    <div class="page-head"><div class="who-head">${avatar(u, 46)}<div><div class="eyebrow">${t('管理员 · 成员业绩明细')}</div><h1>${esc(userName(id))}</h1></div></div>
      <div class="head-actions">
        <select id="who" aria-label="${t('成员')}">${others.map((x) => `<option value="${esc(x)}" ${x === id ? 'selected' : ''}>${esc(userName(x))}</option>`).join('')}</select>
        <select id="year" aria-label="${t('年份')}">${years.map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>
        <button class="btn btn-ghost btn-sm" id="export">${icon('download', 15)} ${t('导出 CSV')}</button>
      </div></div>
    <div class="stats">
      ${stat(rm(total), t('{y} 年个人业绩', { y: year }), t('{n} 笔记录', { n: all.length }))}
      ${stat((team ? (total / team) * 100 : 0).toFixed(0) + '%', t('占团队分配'), '')}
      ${stat(rm(all.length ? total / all.length : 0), t('平均每笔'), '')}
      ${stat(top ? rm(top.mine) : '—', t('最大的一笔'), top ? esc(top.project) : '')}
    </div>
    <div class="card pad" style="margin-bottom:18px">
      <div class="card-head"><h3>${t('每月个人业绩')}</h3><small class="muted">${t('点月份只看那个月')}</small></div>
      ${chart(months, mon)}
    </div>
    <div class="card-head" style="align-items:center"><h3>${t('{v} 从哪里来', { v: rm(listTotal) })}</h3>${monthChip(mon)}</div>
    <div class="card table-wrap"><table class="tbl"><thead><tr>
      <th>${t('日期')}</th><th>${t('项目')}</th><th>${t('客户')}</th><th class="num">${t('项目总额')}</th><th>${t('一起分的人')}</th><th class="num">${t('个人业绩')}</th><th>${t('占比')}</th><th></th>
    </tr></thead><tbody>
      ${list.map((r) => { const pct = listTotal ? (r.mine / listTotal) * 100 : 0; return `<tr>
        <td class="nowrap">${esc(fmt.date(r.date))}</td><td><b>${esc(r.project)}</b>${r.notes ? `<div class="small muted">${esc(r.notes)}</div>` : ''}</td><td>${esc(r.client || '')}</td>
        <td class="num">${rm(r.amount)}</td>
        <td class="small">${r.shares.filter((s) => s.userId !== id).map((s) => `<a class="share" href="${whoLink(s.userId, year)}">${esc(userName(s.userId))} <b>${rm(s.amount)}</b></a>`).join('') || '<span class="muted">—</span>'}</td>
        <td class="num"><b>${rm(r.mine)}</b></td>
        <td class="nowrap"><span class="mini-bar"><i style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%"></i></span> <small class="muted">${pct.toFixed(0)}%</small></td>
        <td class="right"><button class="icon-btn" data-edit="${r.id}" title="${t('编辑')}">${icon('edit', 15)}</button></td>
      </tr>`; }).join('') || `<tr><td colspan="8" class="empty small">${t('没有记录')}</td></tr>`}
    </tbody>
    ${list.length ? `<tfoot><tr><td colspan="5">${t('合计')} · ${t('{n} 笔记录', { n: list.length })}</td><td class="num">${rm(listTotal)}</td><td></td><td></td></tr></tfoot>` : ''}
    </table></div>`;

  $('#who').addEventListener('change', (e) => (location.hash = qs({ who: e.target.value })));
  $('#year').addEventListener('change', (e) => (location.hash = qs({ year: e.target.value, m: '' })));
  $('#m-clear')?.addEventListener('click', () => (location.hash = qs({ m: '' })));
  $('#export').addEventListener('click', () => csv(`sales-${year}-${userName(id)}.csv`, [[t('日期'), t('项目'), t('客户'), t('项目总额'), t('个人业绩'), t('备注')], ...list.map((r) => [r.date, r.project, r.client, r.amount, r.mine, r.notes]), [t('合计'), '', '', '', listTotal, '']]));
  $('#view').querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => saleForm(d.records.find((r) => r.id === b.dataset.edit), query)));
  bindChart((m) => (location.hash = qs({ m: mon.endsWith('-' + m) ? '' : m })));
}

/* 单一系列的月份柱状图：一个颜色、不需要图例；滑过显示数值；下方表格就是资料表 */
function chart(months, picked = '') {
  const max = Math.max(...months.map((x) => x.v), 0);
  const nice = niceMax(max);
  const W = 640, H = 220, L = 52, R = 8, T = 10, B = 26;
  const bw = (W - L - R) / 12;
  const barW = Math.min(24, bw * 0.55);
  const y = (v) => T + (H - T - B) * (1 - v / nice);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => nice * f);
  const bars = months.map((x, i) => {
    const cx = L + bw * i + bw / 2;
    const top = y(x.v);
    const h = H - B - top;
    const r = Math.min(4, h);
    const path = h > 0 ? `M${cx - barW / 2},${H - B} V${top + r} Q${cx - barW / 2},${top} ${cx - barW / 2 + r},${top} H${cx + barW / 2 - r} Q${cx + barW / 2},${top} ${cx + barW / 2},${top + r} V${H - B} Z` : '';
    return `<g class="bar-g ${picked && x.key !== picked ? 'dim' : ''}" data-m="${x.key.slice(5)}" tabindex="0" role="button" aria-label="${esc(monthName(x.m))}: ${esc(rm(x.v))}" data-tip="${esc(monthName(x.m))}: ${esc(rm(x.v))}">
      <rect x="${L + bw * i}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent"/>
      ${path ? `<path d="${path}" class="bar"/>` : ''}
      <text x="${cx}" y="${H - 8}" text-anchor="middle" class="ax">${esc(monthName(x.m))}</text></g>`;
  }).join('');
  return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(t('每月业绩'))}">
    ${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" class="ax">${esc(rmShort(v).replace('RM ', ''))}</text>`).join('')}
    ${bars}</svg><div class="tip" hidden></div></div>`;
}

function niceMax(v) {
  if (v <= 0) return 1000;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function bindChart(onPick) {
  const wrap = $('.chart-wrap');
  if (!wrap) return;
  const tip = $('.tip', wrap);
  wrap.querySelectorAll('.bar-g').forEach((g) => {
    g.addEventListener('click', () => onPick(g.dataset.m));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(g.dataset.m); } });
    g.addEventListener('mouseenter', () => { tip.textContent = g.dataset.tip; tip.hidden = false; g.classList.add('hover'); });
    g.addEventListener('mousemove', (e) => { const b = wrap.getBoundingClientRect(); tip.style.left = (e.clientX - b.left + 12) + 'px'; tip.style.top = (e.clientY - b.top - 30) + 'px'; });
    g.addEventListener('mouseleave', () => { tip.hidden = true; g.classList.remove('hover'); });
  });
}

/* ---------------- 新增 / 编辑（管理员） ---------------- */
async function saleForm(r, query) {
  if (!isAdmin()) return;
  let projects = [];
  try { projects = (await call('projects.overview')).projects; } catch { /* 没有也没关系 */ }
  const users = state.users.filter((u) => u.status === 'active' || r?.shares.some((s) => s.userId === u.id));
  let rows = r ? r.shares.map((s) => ({ ...s })) : [{ userId: '', amount: '' }];
  modal({
    title: r ? t('编辑业绩') : t('新增业绩'),
    wide: true,
    submitText: r ? t('保存') : t('建立'),
    body: `
      <div class="row2">
        <label>${t('日期')}<input type="date" name="date" required value="${esc(r?.date || todayStr())}"></label>
        <label>${t('项目总额（RM）')}<input name="amount" inputmode="decimal" required value="${r ? r.amount : ''}" placeholder="0.00"></label>
      </div>
      <div class="row2">
        <label>${t('项目名称')}<input name="project" list="proj-list" maxlength="150" required value="${esc(r?.project || '')}">
          <datalist id="proj-list">${projects.map((p) => `<option value="${esc(p.title)}">`).join('')}</datalist></label>
        <label>${t('客户（可选）')}<input name="client" maxlength="150" value="${esc(r?.client || '')}"></label>
      </div>
      <fieldset><legend>${t('参与成员和各自的业绩')}</legend>
        <div id="shares"></div>
        <div class="share-tools"><button type="button" class="link-btn" id="sh-add">${icon('plus', 14)} ${t('加一位')}</button>
          <button type="button" class="link-btn" id="sh-split">${t('平分总额')}</button><span class="grow"></span><span id="sh-sum" class="small"></span></div>
      </fieldset>
      <label>${t('备注（只有管理员看得到）')}<textarea name="notes" rows="2" maxlength="1000">${esc(r?.notes || '')}</textarea></label>`,
    onMount(form) {
      const box = $('#shares', form);
      const total = () => Number(String(form.amount.value).replace(/[, ]/g, '')) || 0;
      const updateSum = () => {
        const s = rows.reduce((a, x) => a + (Number(x.amount) || 0), 0);
        const left = Math.round((total() - s) * 100) / 100;
        $('#sh-sum', form).innerHTML = `${t('已分配')} <b>${rm(s)}</b> / ${rm(total())}` + (left < 0 ? ` <span class="danger-text">${t('超过总额')}</span>` : left > 0 ? ` <span class="muted">· ${t('未分配')} ${rm(left)}</span>` : ' <span class="ok-text">✓</span>');
      };
      const draw = () => {
        box.innerHTML = rows.map((x, i) => `
          <div class="share-row">
            <select data-u="${i}"><option value="">${t('选择成员')}</option>${users.map((u) => `<option value="${u.id}" ${x.userId === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
            <input data-a="${i}" inputmode="decimal" placeholder="RM" value="${x.amount === '' ? '' : x.amount}">
            <button type="button" class="icon-btn" data-rm="${i}" ${rows.length > 1 ? '' : 'disabled'}>${icon('x', 15)}</button>
          </div>`).join('');
        box.querySelectorAll('[data-u]').forEach((s) => s.addEventListener('change', () => { rows[s.dataset.u].userId = s.value; }));
        box.querySelectorAll('[data-a]').forEach((s) => s.addEventListener('input', () => { rows[s.dataset.a].amount = s.value.replace(/[, ]/g, ''); updateSum(); }));
        box.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { rows.splice(+b.dataset.rm, 1); draw(); }));
        updateSum();
      };
      draw();
      form.amount.addEventListener('input', updateSum);
      $('#sh-add', form).addEventListener('click', () => { rows.push({ userId: '', amount: '' }); draw(); });
      $('#sh-split', form).addEventListener('click', () => {
        const picked = rows.filter((x) => x.userId);
        if (!picked.length) return toast(t('请先选择成员'), 'error');
        const cents = Math.round(total() * 100);
        const each = Math.floor(cents / picked.length);
        let extra = cents - each * picked.length;
        rows = picked.map((x) => ({ userId: x.userId, amount: ((each + (extra-- > 0 ? 1 : 0)) / 100).toFixed(2) }));
        draw();
      });
    },
    async onSubmit(form) {
      const shares = rows.filter((x) => x.userId).map((x) => ({ userId: x.userId, amount: Number(x.amount) || 0 }));
      if (!form.project.value.trim()) throw new Error(t('请填写项目名称'));
      if (!shares.length) throw new Error(t('请至少选一位参与的成员'));
      await call('sales.save', { id: r?.id, date: form.date.value, amount: form.amount.value, project: form.project.value, client: form.client.value, shares, notes: form.notes.value });
      toast(r ? t('已保存') : t('已建立'));
      view(query);
    },
  });
}
