// 인사팀 화면: 설문 만들기, 링크 받기, 결과 보기, 엑셀 내려받기.
import { call, DEMO, resetDemo } from './api.js';
import { h, clear, fill, fmtDateTime, toLocalInput, fromLocalInput, toast, confirmBox, copyText, downloadBytes } from './util.js';
import {
  TYPES, isChoice, newQuestion, cleanQuestion, answerText, parseTargets, targetsToText,
  matchTargets, duplicateIds, summarize, percent,
} from './model.js';
import { buildWorkbook, fileName } from './export.js';
import { buildAllWorkbook, allFileName } from './export-all.js';
import { reportTab } from './report-view.js';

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

class AuthError extends Error {}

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

// 버튼 동작을 감싸 오류가 화면을 멈추지 않게 한다.
const guard = (fn) => async (...args) => {
  try {
    await fn(...args);
  } catch (error) {
    if (error instanceof AuthError) return;
    console.error(error);
    toast('처리하지 못했습니다. 잠시 뒤 다시 해 주세요.');
  }
};

/* ---------- 공통 조각 ---------- */
const badge = (text, kind) => h('span', { class: `badge ${kind || ''}` }, text);
const button = (text, onClick, kind) => h('button', { type: 'button', class: `btn ${kind || ''}`, onclick: guard(onClick) }, text);

function loading() {
  fill(root, h('p', { class: 'loading' }, '불러오는 중입니다.'));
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

const copyLink = async (id) => toast((await copyText(surveyLink(id))) ? '응답 링크를 복사했습니다.' : '복사하지 못했습니다. 링크를 직접 골라 복사해 주세요.');

function stateBadge(s) {
  if (s.open) return badge('받는 중', 'ok');
  return badge(s.status === 'closed' ? '마감' : '마감일 지남', 'muted');
}

function renderNav() {
  clear(nav);
  if (!pw) return;
  nav.append(h('a', { href: '#list' }, '설문 목록'), h('a', { href: '#new' }, '새 설문'));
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
function passwordInput(label, autocomplete) {
  const input = h('input', { type: 'password', autocomplete, maxLength: 72, required: true });
  return { input, el: h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input) };
}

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
    submit.disabled = true;
    const result = await call('admin_login', { p_pw: field.input.value });
    submit.disabled = false;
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
    submit.disabled = true;
    const result = await call('admin_set_password', { p_new: value });
    submit.disabled = false;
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
    submit.disabled = true;
    const result = await call('admin_set_password', { p_new: value, p_old: old.input.value });
    submit.disabled = false;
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
  trigger.disabled = true;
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
    trigger.disabled = false;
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

function surveyRow(s) {
  const people = `응답 ${s.response_count}명${s.target_count ? ` / 대상 ${s.target_count}명` : ''}`;
  const reopenBlocked = s.status === 'open' && !s.open; // 마감일이 지난 설문은 마감일을 고쳐야 다시 열린다
  return h('article', { class: 'card row' },
    h('div', { class: 'row-main' },
      h('h2', null, h('a', { href: `#result-${s.id}` }, s.title)),
      h('p', { class: 'badges' }, stateBadge(s), s.identity === 'anonymous' ? badge('익명') : badge('실명')),
      h('p', { class: 'meta' },
        h('strong', null, people), ` · 문항 ${s.question_count}개 · `,
        s.deadline ? `마감 ${fmtDateTime(s.deadline)}` : '마감일 없음',
        s.last_response_at ? ` · 마지막 응답 ${fmtDateTime(s.last_response_at)}` : '')),
    h('div', { class: 'row-actions' },
      h('a', { class: 'btn primary', href: `#result-${s.id}` }, '결과 보기'),
      button('링크 복사', () => copyLink(s.id)),
      button('엑셀 내려받기', () => exportOne(s)),
      h('a', { class: 'btn', href: `#edit-${s.id}` }, '고치기'),
      h('a', { class: 'btn', href: `#copy-${s.id}` }, '복사해 새로 만들기'),
      reopenBlocked ? null : button(s.status === 'open' ? '마감하기' : '다시 열기', () => setStatus(s.id, s.status === 'open' ? 'closed' : 'open')),
      button('지우기', () => removeSurvey(s, s.response_count), 'danger-text')));
}

async function viewList() {
  loading();
  const result = await api('admin_list');
  if (!result.ok) return failBox();
  const surveys = result.surveys || [];
  fill(root, 
    demoBanner(),
    h('div', { class: 'page-head' }, h('h1', null, '설문 목록'), h('div', { class: 'head-actions' },
      surveys.length ? button('전체 엑셀 내보내기', (event) => exportAll(surveys, event.currentTarget)) : null,
      h('a', { class: 'btn primary', href: '#new' }, '새 설문 만들기'))),
    surveys.length
      ? h('div', { class: 'list' }, surveys.map(surveyRow))
      : h('section', { class: 'card notice' },
        h('h2', null, '아직 만든 설문이 없습니다'),
        h('p', null, '설문을 만들면 응답 링크가 생깁니다. 그 링크를 메일이나 메신저로 보내면 됩니다.'),
        h('a', { class: 'btn primary', href: '#new' }, '첫 설문 만들기')));
  return null;
}

/* ---------- 설문 만들기, 고치기 ---------- */
function labeled(label, control, help) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, help ? h('span', { class: 'field-help' }, help) : null);
}

function bind(el, onInput) {
  el.addEventListener('input', () => {
    dirty = true;
    onInput(el.type === 'checkbox' ? el.checked : el.value);
  });
  return el;
}

function questionEditor(draft, q, index, rerender) {
  const move = (step) => {
    const to = index + step;
    if (to < 0 || to >= draft.questions.length) return;
    draft.questions.splice(to, 0, draft.questions.splice(index, 1)[0]);
    dirty = true;
    rerender();
  };
  const typeSelect = h('select', { 'aria-label': '답 받는 방식' },
    Object.entries(TYPES).map(([value, label]) => h('option', { value, selected: q.type === value }, label)));
  typeSelect.addEventListener('change', () => {
    q.type = typeSelect.value;
    dirty = true;
    rerender();
  });

  let detail = null;
  if (isChoice(q)) {
    detail = h('div', { class: 'q-detail' },
      labeled('선택지', bind(h('textarea', { rows: Math.max(3, q.options.length + 1), value: q.options.join('\n'), placeholder: '찬성\n반대' }), (v) => { q.options = v.split(/\r?\n/); }), '한 줄에 하나씩 적습니다.'),
      h('label', { class: 'check' }, bind(h('input', { type: 'checkbox', checked: q.other }), (v) => { q.other = v; }), '"기타(직접 적기)" 넣기'));
  } else if (q.type === 'scale') {
    const maxSelect = h('select', null, [5, 7, 10].map((n) => h('option', { value: String(n), selected: q.max === n }, `1점부터 ${n}점`)));
    maxSelect.addEventListener('change', () => {
      q.max = Number(maxSelect.value);
      dirty = true;
    });
    detail = h('div', { class: 'q-detail three' },
      labeled('점수 범위', maxSelect),
      labeled('1점의 뜻', bind(h('input', { type: 'text', value: q.minLabel, maxLength: 30, placeholder: '예: 매우 불만족' }), (v) => { q.minLabel = v; })),
      labeled('가장 높은 점수의 뜻', bind(h('input', { type: 'text', value: q.maxLabel, maxLength: 30, placeholder: '예: 매우 만족' }), (v) => { q.maxLabel = v; })));
  } else if (q.type === 'address') {
    detail = h('p', { class: 'meta' }, '응답자가 우편번호를 검색해 넣고 상세주소를 따로 적습니다. 엑셀에서는 우편번호, 주소, 상세주소가 세 칸으로 나뉩니다.');
  }

  return h('section', { class: 'card q-edit', id: `e-${q.id}` },
    h('div', { class: 'q-edit-head' },
      h('span', { class: 'q-no' }, String(index + 1)),
      typeSelect,
      h('label', { class: 'check' }, bind(h('input', { type: 'checkbox', checked: q.required }), (v) => { q.required = v; }), '꼭 답해야 함'),
      h('span', { class: 'grow' }),
      button('위로', () => move(-1), 'small'),
      button('아래로', () => move(1), 'small'),
      button('복제', () => {
        const twin = { ...cleanQuestion(q), ...newQuestionId(), title: q.title, options: [...q.options] };
        draft.questions.splice(index + 1, 0, twin);
        dirty = true;
        rerender();
      }, 'small'),
      button('삭제', () => {
        draft.questions.splice(index, 1);
        dirty = true;
        rerender();
      }, 'small danger-text')),
    labeled('질문', bind(h('input', { type: 'text', value: q.title, maxLength: 300, placeholder: '예: 가장 듣고 싶은 교육 분야를 골라 주세요.' }), (v) => { q.title = v; })),
    labeled('설명 (비워도 됨)', bind(h('input', { type: 'text', value: q.help, maxLength: 300 }), (v) => { q.help = v; })),
    detail,
    h('p', { class: 'q-error', role: 'alert', hidden: true }));
}

const newQuestionId = () => ({ id: newQuestion().id });

function checkDraft(draft) {
  const problems = [];
  if (!draft.title.trim()) problems.push(['basic', '설문 제목을 적어 주세요.']);
  if (!draft.questions.length) problems.push(['basic', '문항을 하나 이상 넣어 주세요.']);
  for (const q of draft.questions) {
    const clean = cleanQuestion(q);
    if (!clean.title) problems.push([q.id, '질문을 적어 주세요.']);
    else if (isChoice(clean) && clean.options.length + (clean.other ? 1 : 0) < 2) problems.push([q.id, '선택지를 두 개 이상 적어 주세요.']);
  }
  return problems;
}

function renderEditor(draft) {
  dirty = false;
  const list = h('div', { class: 'q-list' });
  const rerender = () => {
    clear(list).append(...draft.questions.map((q, i) => questionEditor(draft, q, i, rerender)));
  };
  rerender();

  const addSelect = h('select', { 'aria-label': '더할 문항의 방식' }, Object.entries(TYPES).map(([value, label]) => h('option', { value }, label)));
  const add = button('문항 더하기', () => {
    const q = newQuestion(addSelect.value);
    draft.questions.push(q);
    dirty = true;
    rerender();
    const card = document.getElementById(`e-${q.id}`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const input = card.querySelector('input[type="text"]');
      if (input) input.focus({ preventScroll: true });
    }
  }, 'primary');

  const identity = (value, label) => {
    const input = h('input', { type: 'radio', name: 'identity', checked: draft.identity === value });
    input.addEventListener('change', () => {
      draft.identity = value;
      dirty = true;
      targetCard.hidden = value === 'anonymous';
    });
    return h('label', { class: 'check' }, input, label);
  };

  const targetCard = h('section', { class: 'card', hidden: draft.identity === 'anonymous' },
    h('h2', null, '대상자 명단 (비워도 됨)'),
    h('p', { class: 'meta' }, '명단을 넣어 두면 결과 화면에서 아직 내지 않은 사람을 바로 볼 수 있습니다. 한 줄에 한 명씩 "이름" 또는 "이름, 소속"으로 적습니다. 엑셀에서 이름과 소속 두 칸을 복사해 붙여도 됩니다.'),
    bind(h('textarea', { rows: 6, value: draft.targetsText, placeholder: '김하늘, 경영지원팀\n이도윤, 경영지원팀', 'aria-label': '대상자 명단' }), (v) => { draft.targetsText = v; }));

  const status = h('p', { class: 'form-status', role: 'alert', hidden: true });
  const saveButton = h('button', { type: 'button', class: 'btn primary big' }, draft.id ? '고친 내용 저장' : '설문 만들기');
  saveButton.addEventListener('click', guard(async () => {
    for (const card of root.querySelectorAll('.has-error')) card.classList.remove('has-error');
    for (const line of root.querySelectorAll('.q-error')) line.hidden = true;
    status.hidden = true;
    const problems = checkDraft(draft);
    if (problems.length) {
      let first = null;
      for (const [id, message] of problems) {
        const card = document.getElementById(`e-${id}`);
        if (!card) continue;
        card.classList.add('has-error');
        const line = card.querySelector('.q-error');
        line.textContent = message;
        line.hidden = false;
        first = first || card;
      }
      status.textContent = `고칠 곳이 ${problems.length}군데 있습니다.`;
      status.hidden = false;
      if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    saveButton.disabled = true;
    const result = await api('admin_save', {
      p_survey: {
        id: draft.id,
        title: draft.title.trim(),
        intro: draft.intro.trim(),
        deadline: draft.deadline || '',
        identity: draft.identity,
        ask_dept: draft.ask_dept,
        status: draft.status,
        questions: draft.questions.map(cleanQuestion),
        targets: draft.identity === 'anonymous' ? [] : parseTargets(draft.targetsText),
      },
    });
    saveButton.disabled = false;
    if (!result.ok) {
      status.textContent = '저장하지 못했습니다. 잠시 뒤 다시 눌러 주세요.';
      status.hidden = false;
      return;
    }
    dirty = false;
    toast(draft.id ? '저장했습니다.' : '설문을 만들었습니다. 응답 링크를 복사해 보내세요.');
    location.hash = `#result-${result.id}`;
  }));

  const cancel = button('취소', async () => {
    if (dirty && !(await confirmBox({ title: '저장하지 않고 나갈까요?', body: '고친 내용이 사라집니다.', okText: '나가기', danger: true }))) return;
    dirty = false;
    location.hash = draft.id ? `#result-${draft.id}` : '#list';
  });

  fill(root, 
    demoBanner(),
    h('div', { class: 'page-head' }, h('h1', null, draft.id ? '설문 고치기' : '새 설문 만들기')),
    draft.responseCount ? h('p', { class: 'banner warn' }, `이미 응답 ${draft.responseCount}건이 들어와 있습니다. 문항을 지우면 그 문항의 답이 결과에서 빠지고, 선택지 글자를 바꾸면 먼저 낸 답은 "기타"로 모입니다.`) : null,
    h('section', { class: 'card', id: 'e-basic' },
      h('h2', null, '기본 정보'),
      labeled('설문 제목', bind(h('input', { type: 'text', value: draft.title, maxLength: 200, placeholder: '예: 2027년 상반기 사내 교육 수요 조사' }), (v) => { draft.title = v; })),
      labeled('안내 글 (비워도 됨)', bind(h('textarea', { rows: 3, value: draft.intro, maxLength: 5000, placeholder: '설문 목적, 걸리는 시간, 문의처를 적습니다.' }), (v) => { draft.intro = v; })),
      labeled('마감 일시 (비워도 됨)', bind(h('input', { type: 'datetime-local', value: toLocalInput(draft.deadline) }), (v) => { draft.deadline = fromLocalInput(v); }), '이 시각이 지나면 답을 받지 않습니다. 비워 두면 직접 마감할 때까지 받습니다.'),
      h('div', { class: 'field' },
        h('span', { class: 'field-label' }, '응답자 확인'),
        h('div', { class: 'check-row' }, identity('named', '이름을 받음'), identity('anonymous', '이름을 받지 않음(익명)')),
        h('label', { class: 'check' }, bind(h('input', { type: 'checkbox', checked: draft.ask_dept }), (v) => { draft.ask_dept = v; }), '소속(팀 이름)도 받음')),
      h('p', { class: 'q-error', role: 'alert', hidden: true })),
    h('h2', { class: 'section-title' }, '문항'),
    list,
    h('div', { class: 'add-bar' }, addSelect, add),
    targetCard,
    h('div', { class: 'save-bar' }, status, cancel, saveButton));
  window.scrollTo(0, 0);
}

async function viewEdit(id, copyId) {
  if (!id && !copyId) {
    renderEditor({ id: null, title: '', intro: '', deadline: '', identity: 'named', ask_dept: true, status: 'open', questions: [newQuestion('single')], targetsText: '', responseCount: 0 });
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
  });
}

/* ---------- 결과 ---------- */
let resultTab = 'summary';

function who(item, named) {
  const parts = [named ? item.name : '', item.dept].filter(Boolean);
  return parts.length ? h('span', { class: 'who' }, parts.join(' · ')) : null;
}

function barRows(rows, total) {
  return h('div', { class: 'bars' }, rows.map((row) => {
    const p = percent(row.count, total);
    return h('div', { class: 'bar-row' },
      h('span', { class: 'bar-label' }, row.label),
      h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: `width:${p}%` })),
      h('span', { class: 'bar-num' }, `${row.count}명 (${p}%)`));
  }));
}

function textList(items, named) {
  if (!items.length) return h('p', { class: 'meta' }, '아직 적은 사람이 없습니다.');
  const LIMIT = 5;
  const list = h('ul', { class: 'answers' }, items.slice(0, LIMIT).map((item) => h('li', null, who(item, named), h('span', null, item.text))));
  if (items.length <= LIMIT) return list;
  const more = h('button', { type: 'button', class: 'btn small' }, `모두 보기 (${items.length}건)`);
  more.addEventListener('click', () => {
    list.append(...items.slice(LIMIT).map((item) => h('li', null, who(item, named), h('span', null, item.text))));
    more.remove();
  });
  return h('div', null, list, more);
}

function summaryTab(survey, responses) {
  const named = survey.identity !== 'anonymous';
  if (!responses.length) return h('section', { class: 'card notice' }, h('h2', null, '아직 응답이 없습니다'), h('p', null, '응답 링크를 보내면 여기에 바로 모입니다.'));
  return h('div', { class: 'summary' }, survey.questions.map((q, i) => {
    const s = summarize(q, responses);
    let body;
    if (s.kind === 'choice') {
      body = [barRows(s.rows, s.answered), s.others.length ? h('div', { class: 'others' }, h('p', { class: 'meta' }, '기타로 적은 내용'), textList(s.others, named)) : null];
    } else if (s.kind === 'scale') {
      body = [h('p', { class: 'average' }, '평균 ', h('strong', null, s.average == null ? '-' : s.average.toFixed(2)), ` / ${q.max || 5}점`), barRows(s.rows.map((row) => ({ ...row, label: `${row.label}점` })), s.answered)];
    } else body = [textList(s.items, named)];
    return h('section', { class: 'card' },
      h('h2', { class: 'q-title' }, h('span', { class: 'q-no' }, String(i + 1)), h('span', null, q.title)),
      h('p', { class: 'meta' }, `${TYPES[q.type] || ''} · 답한 사람 ${s.answered}명${q.type === 'multi' ? ' · 여러 개를 고를 수 있어 비율 합이 100%를 넘을 수 있습니다' : ''}`),
      body);
  }));
}

function responsesTab(survey, responses, reload) {
  const named = survey.identity !== 'anonymous';
  if (!responses.length) return h('section', { class: 'card notice' }, h('h2', null, '아직 응답이 없습니다'));
  const twice = named ? duplicateIds(responses) : new Set();
  const cut = (text, n) => (text.length > n ? `${text.slice(0, n)}…` : text);
  const head = h('tr', null,
    h('th', null, '번호'), h('th', null, '제출 시각'),
    named ? h('th', null, '이름') : null,
    survey.ask_dept ? h('th', null, '소속') : null,
    survey.questions.map((q, i) => h('th', { title: q.title }, `${i + 1}. ${cut(q.title, 16)}`)),
    h('th', null, ''));
  const rows = responses.map((r, i) => h('tr', null,
    h('td', { class: 'num' }, String(i + 1)),
    h('td', { class: 'nowrap' }, fmtDateTime(r.updated_at || r.submitted_at)),
    named ? h('td', { class: 'nowrap' }, r.name, twice.has(r.id) ? badge('같은 이름', 'warn') : null) : null,
    survey.ask_dept ? h('td', { class: 'nowrap' }, r.dept) : null,
    survey.questions.map((q) => {
      const text = answerText(q, r.answers ? r.answers[q.id] : null);
      return h('td', { title: text.length > 60 ? text : null }, cut(text, 60));
    }),
    h('td', null, button('지우기', async () => {
      const yes = await confirmBox({ title: '이 응답을 지울까요?', body: `${named ? r.name : `${i + 1}번`} 응답이 지워지고 되돌릴 수 없습니다.`, okText: '지우기', danger: true });
      if (!yes) return;
      const result = await api('admin_delete_response', { p_response_id: r.id });
      toast(result.ok ? '지웠습니다.' : '지우지 못했습니다.');
      await reload();
    }, 'small danger-text'))));
  return h('div', null,
    twice.size ? h('p', { class: 'banner warn' }, '같은 이름으로 두 번 이상 낸 응답이 있습니다. 다른 기기에서 다시 냈거나 이름이 같은 사람일 수 있으니 확인한 뒤 필요 없는 쪽을 지우세요.') : null,
    h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', null, head), h('tbody', null, rows))));
}

function missingTab(survey, responses) {
  const targets = survey.targets || [];
  if (survey.identity === 'anonymous') return h('section', { class: 'card notice' }, h('h2', null, '익명 설문은 미응답자를 알 수 없습니다'), h('p', null, '이름을 받지 않아 누가 냈는지 확인할 수 없습니다.'));
  if (!targets.length) {
    return h('section', { class: 'card notice' },
      h('h2', null, '대상자 명단이 없습니다'),
      h('p', null, '설문 고치기에서 대상자 명단을 넣으면 아직 내지 않은 사람이 여기에 나옵니다.'),
      h('a', { class: 'btn', href: `#edit-${survey.id}` }, '명단 넣으러 가기'));
  }
  const { missing, extra } = matchTargets(targets, responses);
  const names = (list) => h('ul', { class: 'people' }, list.map((p) => h('li', null, h('strong', null, p.name), p.dept ? h('span', { class: 'who' }, p.dept) : null)));
  return h('div', null,
    h('section', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', null, `아직 내지 않은 사람 ${missing.length}명`),
        missing.length ? button('이름 복사', async () => toast((await copyText(missing.map((p) => p.name).join(', '))) ? '미응답자 이름을 복사했습니다.' : '복사하지 못했습니다.'), 'small') : null),
      missing.length ? names(missing) : h('p', { class: 'meta' }, '명단의 모든 사람이 냈습니다.')),
    extra.length ? h('section', { class: 'card' },
      h('h2', null, `명단과 맞지 않는 응답 ${extra.length}건`),
      h('p', { class: 'meta' }, '명단에 없는 이름이거나, 이름을 다르게 적었거나, 같은 사람이 두 번 낸 경우입니다.'),
      names(extra)) : null);
}

function renderResult(survey, responses, reload) {
  const named = survey.identity !== 'anonymous';
  const targets = survey.targets || [];
  const match = named && targets.length ? matchTargets(targets, responses) : null;
  const last = responses.reduce((max, r) => (max > (r.updated_at || '') ? max : r.updated_at || ''), '');
  const link = surveyLink(survey.id);
  const linkInput = h('input', { type: 'text', readOnly: true, value: link, 'aria-label': '응답 링크' });
  linkInput.addEventListener('focus', () => linkInput.select());

  const body = h('div', { class: 'tab-body' });
  const tabs = [['summary', '문항별 집계'], ['responses', `응답 목록 ${responses.length}`], ['missing', match ? `미응답자 ${match.missing.length}` : '미응답자'], ['ai', 'AI 보고서']];
  const tabBar = h('div', { class: 'tabs', role: 'tablist' });
  const show = (name) => {
    resultTab = name;
    for (const el of tabBar.children) el.setAttribute('aria-selected', String(el.dataset.tab === name));
    clear(body).append(name === 'responses' ? responsesTab(survey, responses, reload) : name === 'missing' ? missingTab(survey, responses) : name === 'ai' ? reportTab(survey, responses, { api, getPw: () => pw }) : summaryTab(survey, responses));
  };
  for (const [name, label] of tabs) {
    const tab = h('button', { type: 'button', class: 'tab', role: 'tab' }, label);
    tab.dataset.tab = name;
    tab.addEventListener('click', () => show(name));
    tabBar.append(tab);
  }

  const tile = (label, value, sub) => h('div', { class: 'tile' }, h('span', { class: 'tile-label' }, label), h('strong', null, value), sub ? h('span', { class: 'tile-sub' }, sub) : null);

  fill(root, 
    demoBanner(),
    h('div', { class: 'page-head' },
      h('div', null, h('h1', null, survey.title), h('p', { class: 'badges' }, stateBadge(survey), named ? badge('실명') : badge('익명'), h('span', { class: 'meta' }, survey.deadline ? `마감 ${fmtDateTime(survey.deadline)}` : '마감일 없음'))),
      h('div', { class: 'head-actions' },
        button('새로 고침', reload),
        button('엑셀 내려받기', () => {
          downloadBytes(fileName(survey), buildWorkbook(survey, responses), XLSX);
          toast('엑셀 파일을 만들었습니다.');
        }, 'primary'),
        h('a', { class: 'btn', href: `#edit-${survey.id}` }, '고치기'),
        survey.status === 'open' && !survey.open ? null : button(survey.status === 'open' ? '마감하기' : '다시 열기', () => setStatus(survey.id, survey.status === 'open' ? 'closed' : 'open')))),
    h('section', { class: 'card link-card' },
      h('span', { class: 'field-label' }, '응답 링크'),
      h('div', { class: 'link-row' }, linkInput, button('복사', () => copyLink(survey.id), 'primary'), h('a', { class: 'btn', href: link, target: '_blank', rel: 'noopener' }, '열어 보기')),
      h('p', { class: 'meta' }, survey.open ? '이 링크를 메일이나 메신저로 보내면 로그인 없이 바로 답할 수 있습니다.' : '지금은 답을 받지 않는 상태입니다. 링크를 열면 마감 안내가 나옵니다.')),
    h('div', { class: 'tiles' },
      tile('응답', `${responses.length}명`, match ? `대상 ${targets.length}명 중 ${percent(match.matched, targets.length)}%` : null),
      match ? tile('미응답', `${match.missing.length}명`) : null,
      tile('마지막 응답', last ? fmtDateTime(last) : '-')),
    tabBar,
    body);
  show(tabs.some(([name]) => name === resultTab) ? resultTab : 'summary');
}

async function viewResult(id) {
  loading();
  const load = async () => {
    const result = await api('admin_detail', { p_id: id });
    if (!result.ok) {
      failBox('설문을 찾을 수 없습니다');
      return;
    }
    renderResult(result.survey, result.responses || [], load);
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
