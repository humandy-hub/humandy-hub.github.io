import { call } from '../api.js';
import { state, isAdmin, ROLE_LABEL } from '../store.js';
import { $, esc, avatar, toast } from '../util.js';
import { tSys, t, LANG } from '../i18n.js';

/* 权限表（只有管理员）：每个人在每个项目分类 / 资料库分类的等级 */

export const LEVELS = ['none', 'view', 'contribute', 'edit', 'manage'];
// 「编辑」在英文界面平常是按钮 Edit，这里是等级名称，所以用 Editor
export const levelName = (l) => ({ none: t('没有权限'), view: t('检视'), contribute: t('参与'), edit: LANG === 'en' ? 'Editor' : '编辑', manage: t('管理') })[l] || l;
export const rank = (l) => Math.max(0, LEVELS.indexOf(l));

export function adminTabs(active) {
  return `<div class="seg admin-tabs">
    <a class="${active === 'members' ? 'active' : ''}" href="#/admin">${t('成员')}</a>
    <a class="${active === 'access' ? 'active' : ''}" href="#/admin/access">${t('权限')}</a>
  </div>`;
}

export async function view() {
  const v = $('#view');
  if (!isAdmin()) { v.innerHTML = `<div class="empty">${t('只有管理员可以进入这一页')}</div>`; return; }
  const [m, boot] = await Promise.all([call('access.matrix'), call('bootstrap')]);
  state.users = boot.users;
  const users = boot.users.filter((u) => u.status === 'active')
    .sort((a, b) => (a.role === 'admin') !== (b.role === 'admin') ? (a.role === 'admin' ? -1 : 1) : a.name.localeCompare(b.name));
  const grant = {};
  m.grants.forEach((g) => { grant[`${g.userId}|${g.area}|${g.areaId}`] = g.level; });
  const cols = [
    ...m.sections.map((s) => ({ area: 'section', ...s })),
    ...m.folders.map((f) => ({ area: 'folder', ...f })),
  ];
  // Core 没有个别设定时至少是「编辑」
  const effectiveDefault = (u, c) => (u.role === 'core' && rank(c.defaultLevel) < rank('edit') ? 'edit' : c.defaultLevel);
  const opts = (cur, extra = '') => extra + LEVELS.map((l) => `<option value="${l}" ${cur === l ? 'selected' : ''}>${levelName(l)}</option>`).join('');

  v.innerHTML = `
    <div class="members-head"><h2>${t('成员管理')}</h2></div>
    ${adminTabs('access')}
    <p class="muted">${t('设定每个人在每个分类可以做什么。没有个别设定的人用那一栏的「预设」。管理员永远拥有全部权限。')}</p>
    <div class="card pad access-legend">
      <div><b>${levelName('none')}</b> ${t('看不到这个分类；但被列为负责人 / 参与成员、或有任务交给他的项目还是看得到')}</div>
      <div><b>${levelName('view')}</b> ${t('看得到全部内容、可以下载和留言，不能新增或修改')}</div>
      <div><b>${levelName('contribute')}</b> ${t('可以新增项目 / 上传资料；只能改自己负责、参与或上传的')}</div>
      <div><b>${levelName('edit')}</b> ${t('可以修改、删除这个分类里的任何东西')}</div>
      <div><b>${levelName('manage')}</b> ${t('编辑能做的一切，再加上改分类设定（名称、阶段、说明）')}</div>
    </div>
    ${cols.length ? `
    <div class="card table-wrap access-wrap">
      <table class="tbl access-table">
        <thead>
          <tr class="group-row"><th></th>
            ${m.sections.length ? `<th colspan="${m.sections.length}">${t('项目分类')}</th>` : ''}
            ${m.folders.length ? `<th colspan="${m.folders.length}" class="group-start">${t('资料库')}</th>` : ''}</tr>
          <tr><th>${t('成员')}</th>${cols.map((c, i) => `<th class="${i === m.sections.length && i ? 'group-start' : ''}">${c.area === 'section' ? `<i class="sw" style="background:${esc(c.color || '#6b6f76')}"></i> ` : ''}${esc(tSys(c.name))}</th>`).join('')}</tr>
        </thead>
        <tbody>
          <tr class="default-row"><td><b>${t('预设（所有人）')}</b><br><small class="muted">${t('新成员也会用这个')}</small></td>
            ${cols.map((c, i) => `<td class="${i === m.sections.length && i ? 'group-start' : ''}"><select data-default="${c.area}|${c.id}">${opts(c.defaultLevel)}</select></td>`).join('')}</tr>
          ${users.map((u) => `<tr>
            <td><div class="who">${avatar(u, 26)}<div><b>${esc(u.name || u.email)}</b><br><small class="muted">${ROLE_LABEL[u.role]}</small></div></div></td>
            ${cols.map((c, i) => {
              const cls = i === m.sections.length && i ? 'group-start' : '';
              if (u.role === 'admin') return `<td class="${cls}"><span class="full-access">${t('全部权限')}</span></td>`;
              const own = grant[`${u.id}|${c.area}|${c.id}`] || '';
              return `<td class="${cls}"><select data-grant="${u.id}|${c.area}|${c.id}" class="${own ? 'custom' : ''}">${opts(own, `<option value="" ${own ? '' : 'selected'}>${t('预设：{level}', { level: levelName(effectiveDefault(u, c)) })}</option>`)}</select></td>`;
            }).join('')}
          </tr>`).join('')}
        </tbody>
      </table>
    </div>` : `<div class="card empty">${t('还没有项目分类或资料库分类。')}</div>`}`;

  v.querySelectorAll('[data-grant]').forEach((s) => s.addEventListener('change', async () => {
    const [userId, area, areaId] = s.dataset.grant.split('|');
    try {
      await call('access.set', { userId, area, areaId, level: s.value });
      s.classList.toggle('custom', !!s.value);
      toast(t('已更新权限'));
    } catch (e) { toast(e.message, 'error'); view(); }
  }));
  v.querySelectorAll('[data-default]').forEach((s) => s.addEventListener('change', async () => {
    const [area, areaId] = s.dataset.default.split('|');
    try {
      await call('access.setDefault', { area, areaId, level: s.value });
      toast(t('已更新预设'));
      view();
    } catch (e) { toast(e.message, 'error'); view(); }
  }));
}
