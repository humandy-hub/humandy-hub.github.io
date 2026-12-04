import { call } from '../api.js';
import { state, isAdmin, ROLE_LABEL } from '../store.js';
import { $, esc, avatar, modal, confirmBox, toast } from '../util.js';
import { t } from '../i18n.js';
import { adminTabs } from './access.js';

export async function view() {
  const view = $('#view');
  if (!isAdmin()) {
    view.innerHTML = `<div class="empty">${t('只有管理员可以进入这一页')}</div>`;
    return;
  }
  const d = await call('bootstrap');
  state.users = d.users;
  const users = [...d.users].sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === 'active' ? -1 : 1));
  view.innerHTML = `
    <div class="members-head"><h2>${t('成员管理')}</h2><button class="btn btn-primary" id="add">${t('＋ 加入成员')}</button></div>
    ${adminTabs('members')}
    <p class="muted">${t('只有名单上、状态为「启用」的 Google email 才能登录。停用后，那个人在所有设备上会立刻被登出，但他发过的内容会保留。')}</p>
    <div class="card table-wrap">
      <table class="admin-table">
        <thead><tr><th>${t('名字')}</th><th>Google email</th><th>${t('角色')}</th><th>${t('状态')}</th><th></th></tr></thead>
        <tbody>
          ${users.map((u) => `
            <tr class="${u.status !== 'active' ? 'inactive' : ''}">
              <td><div class="who">${avatar(u, 30)}<input class="name-input" data-name="${u.id}" value="${esc(u.name)}" maxlength="60" placeholder="${t('名字')}" title="${t('改完按 Enter 或点别处就会保存')}"></div></td>
              <td><small class="muted">${esc(u.email)}</small></td>
              <td><select data-role="${u.id}" ${u.id === state.me.id ? 'disabled' : ''}>
                ${Object.entries(ROLE_LABEL).map(([k, l]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${l}</option>`).join('')}
              </select></td>
              <td>${u.status === 'active' ? `<span class="ok-text">${t('启用')}</span>` : `<span class="muted">${t('已停用')}</span>`}</td>
              <td class="right">${u.id === state.me.id ? `<small class="muted">${t('（我）')}</small>` : `<button class="btn btn-ghost btn-sm" data-toggle="${u.id}">${u.status === 'active' ? t('停用') : t('重新启用')}</button>`}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div class="card side-card">
      <h4>${t('角色说明')}</h4>
      <ul class="rules">
        <li><b>${ROLE_LABEL.admin}</b>${t('：加入 / 停用成员、改角色，以及 Core 能做的一切')}</li>
        <li><b>${ROLE_LABEL.core}</b>${t('：发公告、置顶、建资料库分类、上传资料、建活动并推送到大家的日历')}</li>
        <li><b>${ROLE_LABEL.member}</b>${t('：发帖、留言、填忙闲；在开放的分类上传资料')}</li>
      </ul>
    </div>`;

  $('#add').addEventListener('click', addForm);
  view.querySelectorAll('[data-name]').forEach((inp) => {
    const save = async () => {
      const u = users.find((x) => x.id === inp.dataset.name);
      const name = inp.value.trim();
      if (name === u.name) return;
      if (!name) { inp.value = u.name; return toast(t('请填写名字'), 'error'); }
      try {
        await call('users.update', { id: u.id, name });
        u.name = name;
        if (u.id === state.me.id) state.me.name = name;
        toast(t('已更新名字'));
      } catch (e) { inp.value = u.name; toast(e.message, 'error'); }
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = users.find((x) => x.id === inp.dataset.name).name; inp.blur(); } });
    inp.addEventListener('blur', save);
  });
  view.querySelectorAll('[data-role]').forEach((s) => s.addEventListener('change', async () => {
    try {
      await call('users.update', { id: s.dataset.role, role: s.value });
      toast(t('已更新角色'));
    } catch (e) { toast(e.message, 'error'); view_(); }
  }));
  view.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', async () => {
    const u = users.find((x) => x.id === b.dataset.toggle);
    const off = u.status === 'active';
    if (off && !(await confirmBox(t('停用 {name}？他会立刻被登出，之后无法登录。', { name: u.name }), t('停用')))) return;
    await call('users.update', { id: u.id, status: off ? 'inactive' : 'active' });
    toast(off ? t('已停用') : t('已重新启用'));
    view_();
  }));
}

const view_ = () => view();

function addForm() {
  modal({
    title: t('加入成员'),
    submitText: t('加入'),
    body: `
      <label>${t('名字')}<input name="name" maxlength="60" required placeholder="${t('例如：Eileen（同事打 @ 时用这个名字）')}"></label>
      <label>Google email<input name="email" type="email" required placeholder="name@gmail.com"></label>
      <label>${t('职位（可选）')}<input name="title" maxlength="80"></label>
      <label>${t('角色')}<select name="role">${Object.entries(ROLE_LABEL).map(([k, l]) => `<option value="${k}" ${k === 'member' ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <p class="hint">${t('加入后，请把平台网址传给他，用这个 Google 账号点「用 Google 登录」就可以进来。')}</p>`,
    async onSubmit(form) {
      if (!form.name.value.trim()) throw new Error(t('请填写名字'));
      await call('users.add', { email: form.email.value, name: form.name.value, title: form.title.value, role: form.role.value });
      toast(t('已加入'));
      view_();
    },
  });
}
