import { call } from '../api.js';
import { state, activeUsers, ROLE_LABEL } from '../store.js';
import { $, esc, avatar, modal, toast } from '../util.js';
import { t } from '../i18n.js';

export async function view() {
  const view = $('#view');
  const users = activeUsers().sort((a, b) => (a.id === state.me.id ? -1 : b.id === state.me.id ? 1 : a.name.localeCompare(b.name)));
  view.innerHTML = `
    <div class="members-head"><h2>${t('成员')} <small class="muted">${t('{n} 人', { n: users.length })}</small></h2>
      <button class="btn btn-ghost" id="edit-me">${t('编辑我的资料')}</button></div>
    <div class="member-grid">
      ${users.map((u) => `
        <div class="card member">
          ${avatar(u, 56)}
          <div class="grow">
            <b>${esc(u.name)}</b> ${u.id === state.me.id ? `<span class="muted small">${t('（我）')}</span>` : ''}
            <div class="small"><span class="role role-${u.role}">${ROLE_LABEL[u.role]}</span> ${esc(u.title || '')}</div>
            ${u.expertise ? `<div class="small expertise">🎓 ${esc(u.expertise)}</div>` : ''}
            <a class="small muted" href="mailto:${esc(u.email)}">${esc(u.email)}</a>
          </div>
        </div>`).join('')}
    </div>`;
  $('#edit-me').addEventListener('click', editMe);
  if (new URLSearchParams(location.hash.split('?')[1] || '').get('edit') === 'me') {
    history.replaceState(null, '', '#/members');
    editMe();
  }
}

function editMe() {
  const me = state.me;
  modal({
    title: t('编辑我的资料'),
    body: `
      <label>${t('名字（同事打 @ 时用这个名字）')}<input name="name" maxlength="60" required value="${esc(me.name)}"></label>
      <label>${t('职位')}<input name="title" maxlength="80" value="${esc(me.title || '')}" placeholder="${t('例如：资深讲师')}"></label>
      <label>${t('擅长的课程 / 主题')}<input name="expertise" maxlength="300" value="${esc(me.expertise || '')}" placeholder="${t('例如：AI 行销、领导力、公开演讲')}"></label>
      <p class="hint">${t('头像会自动使用你的 Google 头像。')}</p>
      <label class="check"><input type="checkbox" name="digest" ${me.digest === false ? '' : 'checked'}> ${t('每周摘要 email（星期一早上一封，没有跟我有关的事就不寄）')}</label>`,
    async onSubmit(form) {
      const u = await call('profile.update', { name: form.name.value, title: form.title.value, expertise: form.expertise.value, digest: form.digest.checked });
      Object.assign(state.me, u);
      const i = state.users.findIndex((x) => x.id === u.id);
      if (i >= 0) state.users[i] = { ...state.users[i], ...u };
      toast(t('已保存'));
      view();
    },
  });
}
