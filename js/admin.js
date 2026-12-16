// 인사팀 화면의 뼈대: 들어가기, 설문 목록, 화면 이동. 만들기는 editor.js, 결과는 result.js 에 있다.
import { call, DEMO, resetDemo } from './api.js';
import { h, clear, fill, fmtDateTime, toast, confirmBox, copyText, downloadBytes } from './util.js';
import { newQuestion, cleanQuestion, targetsToText } from './model.js';
import { buildWorkbook, fileName } from './export.js';
import { buildAllWorkbook, allFileName } from './export-all.js';
import { AuthError, busy, button, deadlineBadge, moreMenu, passwordInput, ring, skeleton } from './ui.js';
import { renderEditor } from './editor.js';
import { renderResult } from './result.js';

const root = document.getElementById('app');
const nav = document.getElementById('nav');

/* ---------- 비밀번호: 이 창을 닫을 때까지만 기억한다 ---------- */
const keep = {
  get() {
    try {
      return sessionStorage.getItem('sv:admin') || '';
    } catch {
      return '';
    }
  },
  set(value) {
    try {
      if (value) sessionStorage.setItem('sv:admin', value);
      else sessionStorage.removeItem('sv:admin');
    } catch {
      // 저장이 막힌 브라우저에서는 새로 고칠 때마다 다시 묻는다.
    }
  },
};
let pw = DEMO ? 'demo' : keep.get();
let dirty = false;

const AUTH_MESSAGES = {
  bad_password: '비밀번호가 맞지 않습니다.',
  locked: '여러 번 틀려 잠겼습니다. 10분 뒤에 다시 해 주세요.',
  network: '연결이 되지 않았습니다. 잠시 뒤 다시 해 주세요.',
};

async function api(fn, params = {}) {
  const result = await call(fn, { p_pw: pw, ...params });
  if (!result.ok && ['bad_password', 'not_set', 'locked'].includes(result.error)) {
    pw = '';
    keep.set('');
    if (result.error === 'not_set') renderSetup();
    else renderLogin(result.error === 'locked' ? AUTH_MESSAGES.locked : '비밀번호를 다시 넣어 주세요.');
    throw new AuthError(result.error);
  }
  return result;
}

/* ---------- 공통 조각 ---------- */
function loading() {
  fill(root, skeleton());
}

function failBox(message) {
  fill(root, h('section', { class: 'card notice' },
    h('h1', null, message || '불러오지 못했습니다'),
    h('p', null, '연결 상태를 확인한 뒤 다시 해 주세요.'),
    h('a', { class: 'btn', href: '#list' }, '설문 목록으로')));
}

function demoBanner() {
  return DEMO ? h('p', { class: 'banner' }, '연습 화면입니다. 이름과 답은 모두 지어낸 것이고, 여기서 바꾼 내용은 이 브라우저에만 남습니다.') : null;
}

function surveyLink(id) {
  const url = new URL('./', location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('s', id);
  if (DEMO) url.searchParams.set('demo', '1');
  return url.toString();
}

// 복사가 막힌 브라우저에서는 링크를 창에 띄워 직접 고르게 한다.
async function copyLink(id) {
  const link = surveyLink(id);
  if (await copyText(link)) toast('응답 링크를 복사했습니다.');
  else await confirmBox({ title: '링크를 직접 복사해 주세요', body: link, okText: '닫기', cancelText: '취소' });
}

function renderNav() {
  clear(nav);
  if (!pw) return;
  nav.append(h('a', { href: '#list' }, '설문 목록'));
  if (DEMO) {
    nav.append(button('연습 자료 처음으로', async () => {
      resetDemo();
      toast('연습 자료를 처음 상태로 돌렸습니다.');
      if (location.hash && location.hash !== '#list') location.hash = '#list';
      else await route();
    }, 'link'));
    return;
  }
  nav.append(h('a', { href: '#password' }, '비밀번호 바꾸기'), button('잠그기', () => {
    pw = '';
    keep.set('');
    renderNav();
    renderLogin();
  }, 'link'));
}

/* ---------- 들어가기 ---------- */
function renderLogin(message) {
  renderNav();
  const field = passwordInput('관리 비밀번호', 'current-password');
  const status = h('p', { class: 'form-status', role: 'alert', hidden: !message }, message || '');
  const submit = h('button', { type: 'submit', class: 'btn primary' }, '들어가기');
  const form = h('form', { class: 'card gate' },
    h('h1', null, '설문 관리'),
    h('p', { class: 'meta' }, '인사팀 화면입니다. 비밀번호를 넣어 주세요.'),
    field.el, status, submit);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const release = busy(submit, '확인하는 중');
    const result = await call('admin_login', { p_pw: field.input.value });
    release();
    if (result.ok) {
      pw = field.input.value;
      keep.set(pw);
      await route();
      return;
    }
    if (result.error === 'not_set') {
      renderSetup();
      return;
    }
    status.textContent = AUTH_MESSAGES[result.error] || '들어가지 못했습니다. 잠시 뒤 다시 해 주세요.';
    status.hidden = false;
    field.input.select();
  });
  fill(root, form);
  field.input.focus();
}

function renderSetup() {
  renderNav();
  const first = passwordInput('새 비밀번호 (8자 이상)', 'new-password');
  const second = passwordInput('한 번 더', 'new-password');
  const status = h('p', { class: 'form-status', role: 'alert', hidden: true });
  const submit = h('button', { type: 'submit', class: 'btn primary' }, '비밀번호 정하기');
  const form = h('form', { class: 'card gate' },
    h('h1', null, '처음 설정'),
    h('p', { class: 'meta' }, '인사팀 화면을 여는 비밀번호를 정합니다. 이 비밀번호를 아는 사람만 설문을 만들고 응답을 볼 수 있습니다.'),
    first.el, second.el, status, submit);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = first.input.value;
    const problem = value.length < 8 ? '8자 이상으로 정해 주세요.' : value !== second.input.value ? '두 칸의 비밀번호가 다릅니다.' : '';
    if (problem) {
      status.textContent = problem;
      status.hidden = false;
      return;
    }
    const release = busy(submit, '정하는 중');
    const result = await call('admin_set_password', { p_new: value });
    release();
    if (result.ok) {
      pw = value;
      keep.set(pw);
      toast('비밀번호를 정했습니다.');
      await route();
      return;
    }
    if (result.error === 'bad_password' || result.error === 'not_set') {
      renderLogin('비밀번호가 이미 정해져 있습니다. 그 비밀번호로 들어와 주세요.');
      return;
    }
    status.textContent = result.error === 'weak_password' ? '8자 이상 72자 이하로 정해 주세요.' : (AUTH_MESSAGES[result.error] || '정하지 못했습니다. 잠시 뒤 다시 해 주세요.');
    status.hidden = false;
  });
  fill(root, form);
  first.input.focus();
}

function viewPassword() {
  const old = passwordInput('지금 비밀번호', 'current-password');
  const first = passwordInput('새 비밀번호 (8자 이상)', 'new-password');
  const second = passwordInput('한 번 더', 'new-password');
  const status = h('p', { class: 'form-status', role: 'alert', hidden: true });
  const submit = h('button', { type: 'submit', class: 'btn primary' }, '바꾸기');
  const form = h('form', { class: 'card gate' }, h('h1', null, '비밀번호 바꾸기'), old.el, first.el, second.el, status, submit);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = first.input.value;
    const problem = value.length < 8 ? '8자 이상으로 정해 주세요.' : value !== second.input.value ? '두 칸의 새 비밀번호가 다릅니다.' : '';
    if (problem) {
      status.textContent = problem;
      status.hidden = false;
      return;
    }
    const release = busy(submit, '바꾸는 중');
    const result = await call('admin_set_password', { p_new: value, p_old: old.input.value });
    release();
    if (result.ok) {
      pw = value;
      keep.set(pw);
      toast('비밀번호를 바꿨습니다.');
      location.hash = '#list';
      return;
    }
    status.textContent = result.error === 'bad_password' ? '지금 비밀번호가 맞지 않습니다.' : (AUTH_MESSAGES[result.error] || '바꾸지 못했습니다. 잠시 뒤 다시 해 주세요.');
    status.hidden = false;
  });
  fill(root, form);
  old.input.focus();
}

/* ---------- 설문 목록 ---------- */
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function exportOne(s) {
  if (!s.response_count) {
    toast('아직 응답이 없어 내보낼 내용이 없습니다.');
    return;
  }
  const result = await api('admin_detail', { p_id: s.id });
  if (!result.ok) {
    toast('불러오지 못했습니다. 잠시 뒤 다시 해 주세요.');
    return;
  }
  downloadBytes(fileName(result.survey), buildWorkbook(result.survey, result.responses), XLSX);
  toast('엑셀 파일을 만들었습니다.');
}

// 하나라도 불러오지 못하면 빠진 채로 내보내지 않고 멈춘다.
async function exportAll(surveys, trigger) {
  const release = busy(trigger, '모으는 중');
  try {
    const items = [];
    for (const s of surveys) {
      const result = await api('admin_detail', { p_id: s.id });
      if (!result.ok) {
        toast(`"${s.title}" 설문을 불러오지 못해 멈췄습니다. 다시 해 주세요.`);
        return;
      }
      items.push({ survey: result.survey, responses: result.responses });
    }
    downloadBytes(allFileName(), buildAllWorkbook(items, surveyLink), XLSX);
    toast(`설문 ${items.length}개를 엑셀 파일 하나로 만들었습니다.`);
  } finally {
    release();
  }
}

async function setStatus(id, status) {
  const result = await api('admin_set_status', { p_id: id, p_status: status });
  toast(result.ok ? (status === 'closed' ? '마감했습니다. 이제 답을 받지 않습니다.' : '다시 열었습니다.') : '바꾸지 못했습니다.');
  await route();
}

async function removeSurvey(s, count) {
  const yes = await confirmBox({
    title: '설문을 지울까요?',
    body: `"${s.title}" 설문과 응답 ${count}건이 모두 지워지고 되돌릴 수 없습니다. 필요하면 먼저 엑셀로 내려받아 두세요.`,
    okText: '지우기',
    danger: true,
  });
  if (!yes) return;
  const result = await api('admin_delete_survey', { p_id: s.id });
  toast(result.ok ? '지웠습니다.' : '지우지 못했습니다.');
  if (location.hash && location.hash !== '#list') location.hash = '#list';
  else await route();
}

function surveyCard(s) {
  const matched = s.matched_count ?? s.response_count; // 명단과 맞는 응답 수
  const left = s.target_count - matched;
  const outside = s.target_count ? s.response_count - matched : 0;
  const people = s.target_count ? `${matched}명 답함, ${left > 0 ? `${left}명 남음` : '모두 답함'}` : `${s.response_count}명 답함`;
  const reopenBlocked = s.status === 'open' && !s.open; // 마감일이 지난 설문은 마감일을 고쳐야 다시 열린다
  return h('article', { class: 'card survey' },
    ring(matched, s.target_count, s.response_count),
    h('div', { class: 'survey-main' },
      h('h2', null, h('a', { href: `#result-${s.id}` }, s.title)),
      h('p', { class: 'meta' }, [people, outside > 0 ? `명단 밖 응답 ${outside}건` : null, `문항 ${s.question_count}개`, s.identity === 'anonymous' ? '익명' : null].filter(Boolean).join(' · '),
        s.last_response_at ? h('span', { class: 'last' }, ` · 마지막 응답 ${fmtDateTime(s.last_response_at)}`) : null)),
    deadlineBadge(s),
    h('div', { class: 'survey-actions' },
      h('a', { class: 'btn', href: `#result-${s.id}` }, '결과 보기'),
      button('링크 복사', () => copyLink(s.id)),
      moreMenu([
        { label: '엑셀 내려받기', onClick: () => exportOne(s) },
        { label: '고치기', href: `#edit-${s.id}` },
        { label: '복사해 새로 만들기', href: `#copy-${s.id}` },
        reopenBlocked ? null : { label: s.status === 'open' ? '마감하기' : '다시 열기', onClick: () => setStatus(s.id, s.status === 'open' ? 'closed' : 'open') },
        { label: '지우기', danger: true, onClick: () => removeSurvey(s, s.response_count) },
      ], `${s.title} 다른 작업`)));
}

let listFilter = 'all';

async function viewList() {
  loading();
  const result = await api('admin_list');
  if (!result.ok) return failBox();
  const surveys = result.surveys || [];
  const box = h('div', { class: 'list', 'aria-live': 'polite' });
  const kinds = [['all', '전체', surveys], ['open', '받는 중', surveys.filter((s) => s.open)], ['closed', '마감', surveys.filter((s) => !s.open)]];
  const filter = h('div', { class: 'seg', role: 'group', 'aria-label': '설문 나눠 보기' });
  const show = (name) => {
    listFilter = name;
    for (const el of filter.children) el.setAttribute('aria-pressed', String(el.dataset.kind === name));
    const list = kinds.find(([kind]) => kind === name)[2];
    fill(box, list.length ? list.map(surveyCard) : h('p', { class: 'card none' }, name === 'open' ? '지금 답을 받는 설문이 없습니다.' : '마감한 설문이 없습니다.'));
  };
  for (const [name, label, list] of kinds) {
    const el = h('button', { type: 'button', onclick: () => show(name) }, `${label} ${list.length}`);
    el.dataset.kind = name;
    filter.append(el);
  }
  fill(root,
    demoBanner(),
    h('div', { class: 'page-head' }, h('h1', null, '설문 목록'), h('div', { class: 'head-actions' },
      surveys.length ? button('전체 엑셀 내보내기', (event) => exportAll(surveys, event.currentTarget)) : null,
      h('a', { class: 'btn primary', href: '#new' }, '새 설문 만들기'))),
    surveys.length > 1 ? filter : null,
    surveys.length
      ? box
      : h('section', { class: 'card notice' },
        h('h2', null, '아직 만든 설문이 없습니다'),
        h('p', null, '설문을 만들면 응답 링크가 생깁니다. 그 링크를 메일이나 메신저로 보내면 됩니다.')));
  if (surveys.length) show(surveys.length > 1 ? listFilter : 'all');
  return null;
}

/* ---------- 설문 만들기, 고치기 ---------- */
const context = {
  root, api, demoBanner, surveyLink, copyLink, setStatus,
  getPw: () => pw,
  setDirty: (value) => { dirty = value; },
  isDirty: () => dirty,
};

async function viewEdit(id, copyId) {
  if (!id && !copyId) {
    renderEditor({ id: null, title: '', intro: '', deadline: '', identity: 'named', ask_dept: true, status: 'open', questions: [newQuestion('single')], targetsText: '', responseCount: 0 }, context);
    return;
  }
  loading();
  const result = await api('admin_detail', { p_id: id || copyId });
  if (!result.ok) {
    failBox('설문을 찾을 수 없습니다');
    return;
  }
  const s = result.survey;
  renderEditor({
    id: id ? s.id : null,
    title: id ? s.title : `${s.title} (복사)`,
    intro: s.intro || '',
    deadline: id ? s.deadline || '' : '',
    identity: s.identity,
    ask_dept: s.ask_dept,
    status: id ? s.status : 'open',
    questions: (s.questions || []).map(cleanQuestion),
    targetsText: targetsToText(s.targets),
    responseCount: id ? result.responses.length : 0,
  }, context);
}

/* ---------- 결과 ---------- */
async function viewResult(id) {
  loading();
  const load = async () => {
    const result = await api('admin_detail', { p_id: id });
    if (!result.ok) {
      failBox('설문을 찾을 수 없습니다');
      return;
    }
    renderResult(result.survey, result.responses || [], load, context);
  };
  await load();
}

/* ---------- 길 찾기 ---------- */
async function route() {
  renderNav();
  if (!pw) return;
  const raw = location.hash.replace(/^#/, '');
  const cut = raw.indexOf('-');
  const name = cut < 0 ? raw : raw.slice(0, cut);
  const arg = cut < 0 ? '' : raw.slice(cut + 1);
  try {
    if (name === 'new') await viewEdit(null, null);
    else if (name === 'copy' && arg) await viewEdit(null, arg);
    else if (name === 'edit' && arg) await viewEdit(arg, null);
    else if (name === 'result' && arg) await viewResult(arg);
    else if (name === 'password' && !DEMO) viewPassword();
    else await viewList();
  } catch (error) {
    if (error instanceof AuthError) return;
    console.error(error);
    failBox();
  }
}

window.addEventListener('hashchange', () => {
  dirty = false;
  route();
});
window.addEventListener('beforeunload', (event) => {
  if (dirty) event.preventDefault();
});

async function start() {
  if (DEMO) {
    await route();
    return;
  }
  if (pw) {
    const result = await call('admin_login', { p_pw: pw });
    if (result.ok) {
      await route();
      return;
    }
    pw = '';
    keep.set('');
  }
  const state = await call('admin_state');
  if (!state.ok) {
    renderNav();
    const retry = h('button', { type: 'button', class: 'btn' }, '다시 불러오기');
    retry.addEventListener('click', () => location.reload());
    fill(root, h('section', { class: 'card notice' }, h('h1', null, '연결하지 못했습니다'), h('p', null, '연결 상태를 확인한 뒤 다시 해 주세요.'), retry));
    return;
  }
  if (state.password_set) renderLogin();
  else renderSetup();
}

start();
