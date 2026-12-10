import { call } from '../api.js';
import { state, user, userName, activeUsers, canManage, isAdmin, EVENT_TYPES, AVAIL, PART } from '../store.js';
import { $, esc, avatar, fmt, ymd, hm, addDays, todayStr, toIso, toDate, weekdayIdx, renderBody, modal, confirmBox, toast } from '../util.js';
import { t, tErr, LANG, LOCALE } from '../i18n.js';

const WEEK = ['一', '二', '三', '四', '五', '六', '日'].map((w) => t(w));
const SEP = t('、');
let ui = { month: null, selected: null, tab: 'month', mine: localStorage.getItem('hh_cal_scope') !== 'all' };
let data = { events: [], availability: [] };

/* ---------- 给其他页面用的 Up Next 卡片 ---------- */
export function upNextCard(upcoming) {
  const next = upcoming?.[0];
  if (!next) {
    return `<div class="card upnext empty-upnext"><div class="eyebrow">UP NEXT</div><p class="muted">${t('接下来没有活动')}</p><a href="#/calendar" class="link-btn">${t('打开日历 →')}</a></div>`;
  }
  const ty = EVENT_TYPES[next.type] || EVENT_TYPES.meeting;
  return `
    <div class="card upnext" style="--accent:${ty.color}">
      <div class="eyebrow">UP NEXT · ${ty.label}</div>
      <h3>${esc(next.title)}</h3>
      <div class="muted small">📅 ${whenText(next)}</div>
      ${next.location ? `<div class="muted small">📍 ${esc(next.location)}</div>` : ''}
      ${next.link ? `<div class="small"><a href="${esc(next.link)}" target="_blank" rel="noopener">${t('🔗 会议链接')}</a></div>` : ''}
      <div class="countdown" data-start="${esc(eventStartIso(next))}"></div>
      ${upcoming.length > 1 ? `<div class="more-up">${upcoming.slice(1).map((e) => `<div class="small"><span class="dot" style="background:${(EVENT_TYPES[e.type] || ty).color}"></span>${esc(fmt.short(e.start))} · ${esc(e.title)}</div>`).join('')}</div>` : ''}
    </div>`;
}

function eventStartIso(e) {
  return e.allDay ? toDate(e.start).toISOString() : e.start;
}

let cdTimer = null;
export function startCountdowns(root) {
  clearInterval(cdTimer);
  const tick = () => {
    const els = root.querySelectorAll('.countdown');
    if (!els.length || !document.body.contains(root)) return clearInterval(cdTimer);
    els.forEach((el) => {
      let s = Math.max(0, Math.floor((Date.parse(el.dataset.start) - Date.now()) / 1000));
      if (s === 0) { el.innerHTML = `<span class="live">${t('进行中 / 已开始')}</span>`; return; }
      const d = Math.floor(s / 86400); s %= 86400;
      const h = Math.floor(s / 3600); s %= 3600;
      const m = Math.floor(s / 60); s %= 60;
      el.innerHTML = [[d, t('天')], [h, t('时')], [m, t('分')], [s, t('秒')]].map(([n, l]) => `<span><b>${String(n).padStart(2, '0')}</b><small>${l}</small></span>`).join('');
    });
  };
  tick();
  cdTimer = setInterval(tick, 1000);
}

function whenText(e) {
  if (e.allDay) return e.start === e.end ? fmt.date(e.start) + t(' · 全天') : `${fmt.short(e.start)} – ${fmt.short(e.end)}${t(' · 全天')}`;
  const sameDay = ymd(e.start) === ymd(e.end);
  return sameDay ? `${fmt.date(e.start)} ${hm(e.start)}–${hm(e.end)}` : `${fmt.short(e.start)} ${hm(e.start)} – ${fmt.short(e.end)} ${hm(e.end)}`;
}

/* ---------- 资料范围 ---------- */
function eventDays(e) {
  const s = ymd(e.start);
  const end = e.allDay ? e.end : ymd(new Date(Date.parse(e.end) - 1));
  return [s, end < s ? s : end];
}
const onDay = (range, day) => range[0] <= day && day <= range[1];
const isMine = (e) => e.attendees.includes(state.me.id);
const eventsOn = (day, everyone) => data.events.filter((e) => (everyone || !ui.mine || isMine(e)) && onDay(eventDays(e), day)).sort((a, b) => (a.allDay === b.allDay ? (a.start < b.start ? -1 : 1) : a.allDay ? -1 : 1));
const availOn = (day) => data.availability.filter((a) => onDay([a.start, a.end], day));

/* ---------- 主页面 ---------- */
export async function view(query) {
  const today = todayStr();
  if (query.get('d')) { ui.selected = query.get('d'); ui.month = query.get('d').slice(0, 7); }
  if (query.get('tab')) ui.tab = query.get('tab');
  if (query.get('all')) ui.mine = false; // 从搜索点进来：可能是别人的活动
  ui.month = ui.month || today.slice(0, 7);
  ui.selected = ui.selected || today;
  await render();
}

function gridRange() {
  const first = ui.month + '-01';
  const start = addDays(first, -weekdayIdx(first));
  return { start, end: addDays(start, 42) };
}

let loadSeq = 0;
async function load() {
  const r = ui.tab === 'team' ? { start: todayStr(), end: addDays(todayStr(), 14) } : gridRange();
  const n = ++loadSeq;
  const d = await call('calendar.data', { from: r.start, to: r.end });
  if (n !== loadSeq) return null; // 已经再按到别的月份，用最新那次
  data = d;
  return r;
}

async function render() {
  const view = $('#view');
  const [range, upcoming] = await Promise.all([load(), call('events.upcoming', { limit: 3 })]);
  if (!range) return;
  const [y, m] = ui.month.split('-').map(Number);
  view.innerHTML = `
    <div class="cal-top">
      <div class="seg">
        <button class="${ui.tab === 'month' ? 'active' : ''}" data-tab="month">${t('月历')}</button>
        <button class="${ui.tab === 'team' ? 'active' : ''}" data-tab="team">${t('团队忙闲')}</button>
      </div>
      <div class="cal-actions">
        <button class="btn btn-ghost" id="add-avail">${t('＋ 填我的忙闲')}</button>
        ${canManage() ? `<button class="btn btn-primary" id="add-event">${t('＋ 建活动')}</button>` : ''}
      </div>
    </div>
    ${ui.tab === 'month' ? `
      <div class="layout-2 cal-layout">
        <section>
          <div class="cal-nav">
            <button class="icon-btn" id="prev" aria-label="${t('上个月')}">‹</button>
            <h2>${t('{y} 年 {m} 月', { y, m, month: new Intl.DateTimeFormat(LOCALE, { month: 'long' }).format(new Date(y, m - 1, 1)) })}</h2>
            <button class="icon-btn" id="next" aria-label="${t('下个月')}">›</button>
            <button class="btn btn-ghost btn-sm" id="today">${t('今天')}</button>
            <div class="seg cal-scope" role="group" aria-label="${t('显示谁的活动')}">
              <button class="${ui.mine ? 'active' : ''}" data-scope="mine" aria-pressed="${ui.mine}">${t('我的')}</button>
              <button class="${ui.mine ? '' : 'active'}" data-scope="all" aria-pressed="${!ui.mine}">${t('全部人')}</button>
            </div>
          </div>
          ${legend()}
          ${monthGrid(range)}
        </section>
        <aside class="side">
          ${upNextCard(upcoming)}
          <div id="day-panel" class="card day-panel">${dayPanel(ui.selected)}</div>
        </aside>
      </div>` : teamGrid(range)}`;
  startCountdowns(view);
  bind(view);
}

function legend() {
  return `<div class="legend">
    ${Object.values(EVENT_TYPES).map((x) => `<span><i style="background:${x.color}"></i>${x.label}</span>`).join('')}
    <span class="sep"></span>
    ${Object.values(AVAIL).map((x) => `<span><i class="ring" style="border-color:${x.color}"></i>${x.label}</span>`).join('')}
  </div>`;
}

function monthGrid(range) {
  const today = todayStr();
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = addDays(range.start, i);
    const evs = eventsOn(d);
    const av = availOn(d);
    cells += `
      <button class="day ${d.slice(0, 7) !== ui.month ? 'other' : ''} ${d === today ? 'today' : ''} ${d === ui.selected ? 'selected' : ''}" data-day="${d}">
        <span class="num">${Number(d.slice(8))}</span>
        ${evs.slice(0, 3).map((e) => `<span class="ev" style="--c:${(EVENT_TYPES[e.type] || EVENT_TYPES.meeting).color}">${e.allDay ? '' : hm(e.start) + ' '}${esc(e.title)}</span>`).join('')}
        ${evs.length > 3 ? `<span class="more">${t('还有 {n} 个', { n: evs.length - 3 })}</span>` : ''}
        ${av.length ? `<span class="aways">${av.slice(0, 4).map((a) => `<span class="away" style="--c:${(AVAIL[a.status] || AVAIL.busy).color}" title="${esc(userName(a.userId))}${t('：')}${AVAIL[a.status]?.label}">${avatar(user(a.userId), 18)}</span>`).join('')}${av.length > 4 ? `<small>+${av.length - 4}</small>` : ''}</span>` : ''}
      </button>`;
  }
  return `<div class="month"><div class="wk">${WEEK.map((w) => `<span>${w}</span>`).join('')}</div><div class="cells">${cells}</div></div>`;
}

function dayPanel(day) {
  const evs = eventsOn(day);
  const others = ui.mine ? eventsOn(day, true).length - evs.length : 0;
  const av = availOn(day);
  return `
    <h4>${fmt.date(day)}</h4>
    ${evs.length ? evs.map((e) => {
      const ty = EVENT_TYPES[e.type] || EVENT_TYPES.meeting;
      return `
        <div class="ev-detail" style="--c:${ty.color}">
          <div class="ev-head"><span class="tag" style="background:${ty.color}1a;color:${ty.color}">${ty.label}</span>
            ${canManage() ? `<span class="ev-tools"><button class="link-btn small" data-edit="${e.id}">${t('编辑')}</button><button class="link-btn small danger-text" data-delev="${e.id}">${t('取消活动')}</button></span>` : ''}</div>
          <b>${esc(e.title)}</b>
          <div class="muted small">${whenText(e)}</div>
          ${e.location ? `<div class="small">📍 ${esc(e.location)}</div>` : ''}
          ${e.link ? `<div class="small"><a href="${esc(e.link)}" target="_blank" rel="noopener">🔗 ${esc(e.link.length > 40 ? e.link.slice(0, 40) + '…' : e.link)}</a></div>` : ''}
          ${e.description ? `<div class="small body">${renderBody(e.description, state.users)}</div>` : ''}
          <div class="small muted">${t('加到谁的日历：')}${e.attendees.length === activeUsers().length ? t('全部成员') : e.attendees.map(userName).join(SEP) || '—'}
            ${e.pushToCalendar ? t(' · 也在 Google 日历') : t(' · 只在平台显示')}</div>
        </div>`;
    }).join('') : `<p class="muted small">${ui.mine ? t('这天没有你的活动') : t('这天没有活动')}</p>`}
    ${others ? `<p class="muted small">${t('另外有 {n} 个活动跟你无关', { n: others })} · <button class="link-btn small" data-scope="all">${t('看全部')}</button></p>` : ''}
    <h5>${t('谁没空')}</h5>
    ${av.length ? av.map((a) => `
      <div class="away-row">${avatar(user(a.userId), 24)}
        <span><b>${esc(userName(a.userId))}</b> <span class="pill" style="--c:${(AVAIL[a.status] || AVAIL.busy).color}">${AVAIL[a.status]?.label || a.status} · ${PART[a.part] || t('全天')}</span>
        ${a.note ? `<br><small class="muted">${esc(a.note)}</small>` : ''}</span>
        ${a.userId === state.me.id || isAdmin() ? `<button class="link-btn small danger-text" data-delav="${a.id}">${t('删除')}</button>` : ''}
      </div>`).join('') : `<p class="muted small">${t('大家都有空 🙌')}</p>`}`;
}

function teamGrid(range) {
  const days = Array.from({ length: 14 }, (_, i) => addDays(range.start, i));
  const users = activeUsers().sort((a, b) => (a.id === state.me.id ? -1 : b.id === state.me.id ? 1 : 0));
  return `
    <div class="card team-wrap">
      <p class="muted small">${t('未来 14 天，每个人自己登记的忙闲。空白 = 有空。')}</p>
      ${legend()}
      <div class="team-scroll">
        <table class="team">
          <thead><tr><th></th>${days.map((d) => `<th class="${weekdayIdx(d) >= 5 ? 'wkend' : ''}"><small>${WEEK[weekdayIdx(d)]}</small><br>${LANG === 'en' ? `${Number(d.slice(8))}/${Number(d.slice(5, 7))}` : `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`}</th>`).join('')}</tr></thead>
          <tbody>
            ${users.map((u) => `<tr><th class="who">${avatar(u, 26)}<span>${esc(u.name)}${u.id === state.me.id ? t('（我）') : ''}</span></th>
              ${days.map((d) => {
                const a = data.availability.find((x) => x.userId === u.id && onDay([x.start, x.end], d));
                const evs = eventsOn(d, true).filter((e) => e.attendees.includes(u.id));
                if (a) {
                  const s = AVAIL[a.status] || AVAIL.busy;
                  return `<td class="${weekdayIdx(d) >= 5 ? 'wkend' : ''}"><span class="cellpill" style="--c:${s.color}" title="${esc(s.label + ' · ' + (PART[a.part] || '') + (a.note ? ' · ' + a.note : ''))}">${s.label}${a.part !== 'full' ? '<small>' + PART[a.part] + '</small>' : ''}</span></td>`;
                }
                return `<td class="${weekdayIdx(d) >= 5 ? 'wkend' : ''}">${evs.length ? `<span class="evdot" title="${esc(evs.map((e) => e.title).join(SEP))}">●${evs.length > 1 ? evs.length : ''}</span>` : ''}</td>`;
              }).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </div>
      <p class="muted small">${t('● = 当天有平台上的活动')}</p>
    </div>`;
}

function bind(view) {
  view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; render(); }));
  view.querySelectorAll('.cal-scope [data-scope]').forEach((b) => b.addEventListener('click', () => { setScope(b.dataset.scope === 'mine'); render(); }));
  $('#prev', view)?.addEventListener('click', () => shiftMonth(-1));
  $('#next', view)?.addEventListener('click', () => shiftMonth(1));
  $('#today', view)?.addEventListener('click', () => { ui.month = todayStr().slice(0, 7); ui.selected = todayStr(); render(); });
  $('#add-event', view)?.addEventListener('click', () => eventForm(null, ui.selected));
  $('#add-avail', view)?.addEventListener('click', () => availForm(ui.tab === 'month' ? ui.selected : todayStr()));
  view.querySelectorAll('.day').forEach((b) => b.addEventListener('click', () => {
    ui.selected = b.dataset.day;
    view.querySelectorAll('.day.selected').forEach((x) => x.classList.remove('selected'));
    b.classList.add('selected');
    $('#day-panel').innerHTML = dayPanel(ui.selected);
    bindPanel(view);
    if (window.innerWidth < 900) $('#day-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  bindPanel(view);
}

function setScope(mine) {
  ui.mine = mine;
  localStorage.setItem('hh_cal_scope', mine ? 'mine' : 'all');
}

function bindPanel(view) {
  view.querySelectorAll('#day-panel [data-scope]').forEach((b) => b.addEventListener('click', () => { setScope(false); render(); }));
  view.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => eventForm(data.events.find((e) => e.id === b.dataset.edit))));
  view.querySelectorAll('[data-delev]').forEach((b) => b.addEventListener('click', async () => {
    const e = data.events.find((x) => x.id === b.dataset.delev);
    const msg = e.pushToCalendar ? t('取消「{title}」？也会从他们的 Google 日历拿掉。', { title: e.title }) : t('取消「{title}」？', { title: e.title });
    if (!(await confirmBox(msg, t('取消活动')))) return;
    await call('events.delete', { id: e.id });
    toast(t('活动已取消'));
    render();
  }));
  view.querySelectorAll('[data-delav]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox(t('删除这笔忙闲登记？'), t('删除')))) return;
    await call('availability.delete', { id: b.dataset.delav });
    render();
  }));
}

function shiftMonth(n) {
  let [y, m] = ui.month.split('-').map(Number);
  m += n;
  if (m < 1) { m = 12; y--; }
  if (m > 12) { m = 1; y++; }
  ui.month = `${y}-${String(m).padStart(2, '0')}`;
  ui.selected = ui.month + '-01';
  render();
}

/* ---------- 建活动 / 编辑活动 ---------- */
function eventForm(ev, day) {
  const users = activeUsers();
  const d0 = ev ? ymd(ev.start) : day || todayStr();
  const picked = ev ? ev.attendees : [state.me.id]; // 新活动先只勾自己，要加谁自己选
  modal({
    title: ev ? t('编辑活动') : t('建活动'),
    wide: true,
    submitText: ev ? t('保存') : t('建立'),
    body: `
      <div class="row2">
        <label>${t('类型')}<select name="type">${Object.entries(EVENT_TYPES).map(([k, x]) => `<option value="${k}" ${ev?.type === k ? 'selected' : ''}>${x.label}</option>`).join('')}</select></label>
        <label>${t('标题')}<input name="title" maxlength="150" required value="${esc(ev?.title || '')}" placeholder="${t('例如：每周例会')}"></label>
      </div>
      <label class="check"><input type="checkbox" name="allDay" ${ev?.allDay ? 'checked' : ''}> ${t('全天')}</label>
      <div class="row2">
        <label>${t('开始日期')}<input type="date" name="date" value="${d0}" required></label>
        <label class="only-allday">${t('结束日期')}<input type="date" name="endDate" value="${ev?.allDay ? ev.end : d0}"></label>
        <label class="only-timed">${t('开始时间')}<input type="time" name="startTime" value="${ev && !ev.allDay ? hm(ev.start) : '10:00'}"></label>
        <label class="only-timed">${t('结束时间')}<input type="time" name="endTime" value="${ev && !ev.allDay ? hm(ev.end) : '11:00'}"></label>
      </div>
      <fieldset class="who-pick">
        <legend>${t('添加到谁的日历')}</legend>
        <div class="pick-bar"><span class="muted small" id="pick-count"></span>
          <button type="button" class="link-btn small" id="pick-all">${t('全选')}</button>
          <button type="button" class="link-btn small" id="pick-none">${t('清空')}</button></div>
        <div class="people">
          ${users.map((u) => `<label class="check person"><input type="checkbox" name="att" value="${u.id}" ${picked.includes(u.id) ? 'checked' : ''}>${avatar(u, 22)}<span>${esc(u.name)}${u.id === state.me.id ? t('（我）') : ''}<small class="busy-tag" data-busy="${u.id}"></small></span></label>`).join('')}
        </div>
        <p class="muted small">${t('没勾的人：日历不会出现、不会收到通知，也不会收到 email。')}</p>
        <div class="conflicts" id="conflicts"></div>
      </fieldset>
      <div class="row2">
        <label>${t('地点')}<input name="location" maxlength="300" value="${esc(ev?.location || '')}" placeholder="${t('例如：公司会议室 / 线上')}"></label>
        <label>${t('会议链接（Zoom / Meet）')}<input name="link" maxlength="1000" value="${esc(ev?.link || '')}" placeholder="https://…"></label>
      </div>
      <label>${t('说明')}<textarea name="description" rows="3" placeholder="${t('议程、要准备的东西…')}">${esc(ev?.description || '')}</textarea></label>
      <label class="check push"><input type="checkbox" name="push" ${!ev || ev.pushToCalendar ? 'checked' : ''}> ${t('同时放进他们的 Google 日历（不寄 email）')}</label>
      <label class="check meet" ${ev?.link ? 'hidden' : ''}><input type="checkbox" name="meet"> ${t('自动产生 Google Meet 链接')} <small class="muted">${t('（免费版 3 人以上会议限 60 分钟）')}</small></label>`,
    onMount(form) {
      const sync = () => {
        const ad = form.allDay.checked;
        form.querySelectorAll('.only-allday').forEach((el) => (el.hidden = !ad));
        form.querySelectorAll('.only-timed').forEach((el) => (el.hidden = ad));
        form.querySelector('label.meet').hidden = !form.push.checked || !!form.link.value.trim();
      };
      form.addEventListener('change', sync);
      form.link.addEventListener('input', sync);
      sync();
      let away = [];
      const boxes = [...form.querySelectorAll('input[name=att]')];
      const showPicked = () => {
        const ids = boxes.filter((b) => b.checked).map((b) => b.value);
        $('#pick-count', form).textContent = t('已选 {n} / {total} 人', { n: ids.length, total: boxes.length });
        form.querySelectorAll('[data-busy]').forEach((el) => {
          const a = away.find((x) => x.userId === el.dataset.busy);
          el.textContent = a ? (AVAIL[a.status]?.label || '') + (a.part !== 'full' ? '·' + PART[a.part] : '') : '';
        });
        const clash = [...new Set(away.map((a) => a.userId))].filter((id) => ids.includes(id));
        const box = $('#conflicts', form);
        box.className = 'conflicts warn';
        box.innerHTML = clash.length ? t('⚠️ 你选的人当中，这段时间没空：') + clash.map((id) => `<b>${esc(userName(id))}</b>`).join(SEP) : '';
      };
      form.querySelector('.people').addEventListener('change', showPicked);
      const tickAll = (on) => { boxes.forEach((b) => (b.checked = on)); showPicked(); };
      $('#pick-all', form).addEventListener('click', () => tickAll(true));
      $('#pick-none', form).addEventListener('click', () => tickAll(false));
      let seq = 0;
      const loadAway = async () => {
        const n = ++seq;
        const from = form.date.value;
        const to = form.allDay.checked && form.endDate.value ? form.endDate.value : from;
        if (!from) return;
        let list = [];
        try {
          const d = await call('calendar.data', { from, to: addDays(to, 1) });
          list = d.availability.filter((a) => a.start <= to && a.end >= from);
        } catch { /* 查不到忙闲就不显示，不影响建活动 */ }
        if (n !== seq) return; // 日期又改了，用最新那次
        away = list;
        showPicked();
      };
      form.date.addEventListener('change', loadAway);
      form.endDate.addEventListener('change', loadAway);
      form.allDay.addEventListener('change', loadAway);
      showPicked();
      loadAway();
    },
    async onSubmit(form) {
      const allDay = form.allDay.checked;
      const date = form.date.value;
      if (!form.title.value.trim()) throw new Error(t('请填写标题'));
      if (!date) throw new Error(t('请选择日期'));
      let start, end;
      if (allDay) {
        start = date;
        end = form.endDate.value || date;
        if (end < start) throw new Error(t('结束日期不能早于开始日期'));
      } else {
        start = toIso(date, form.startTime.value);
        end = toIso(date, form.endTime.value);
        if (Date.parse(end) <= Date.parse(start)) throw new Error(t('结束时间要晚于开始时间'));
      }
      const attendees = [...form.querySelectorAll('input[name=att]:checked')].map((x) => x.value);
      if (!attendees.length) throw new Error(t('请至少选一个人'));
      const saved = await call('events.save', {
        id: ev?.id, type: form.type.value, title: form.title.value, description: form.description.value,
        location: form.location.value, link: form.link.value, start, end, allDay, attendees,
        pushToCalendar: form.push.checked, addMeet: form.meet.checked && !form.querySelector('label.meet').hidden,
      });
      if (saved.warning) toast(tErr(saved.warning), 'error');
      else toast(t('已加到 {n} 人的日历', { n: attendees.length }));
      if (!attendees.includes(state.me.id)) ui.mine = false; // 自己不在里面：切到「全部人」，才看得到刚建的活动
      ui.selected = allDay ? start : ymd(start);
      ui.month = ui.selected.slice(0, 7);
      render();
    },
  });
}

/* ---------- 填我的忙闲 ---------- */
function availForm(day) {
  modal({
    title: t('填我的忙闲'),
    submitText: t('登记'),
    body: `
      <p class="hint">${t('只会显示在平台上给同事看，不会写进任何人的 Google 日历。')}</p>
      <label>${t('状态')}<select name="status">${Object.entries(AVAIL).map(([k, s]) => `<option value="${k}">${s.label}</option>`).join('')}</select></label>
      <div class="row2">
        <label>${t('从')}<input type="date" name="start" value="${day}" required></label>
        <label>${t('到')}<input type="date" name="end" value="${day}" required></label>
      </div>
      <label>${t('时段')}<select name="part">${Object.entries(PART).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label>${t('备注（可选）')}<input name="note" maxlength="200" placeholder="${t('例如：吉隆坡上课、下午 3 点后有空')}"></label>`,
    async onSubmit(form) {
      if (form.end.value < form.start.value) throw new Error(t('结束日期不能早于开始日期'));
      await call('availability.save', { status: form.status.value, part: form.part.value, start: form.start.value, end: form.end.value, note: form.note.value });
      toast(t('已登记'));
      render();
    },
  });
}
