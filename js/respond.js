// 응답 화면. 주소의 ?s=설문번호 로 설문을 열고, 답을 받아 제출한다.
import { call, DEMO } from './api.js';
import { DEMO_ID } from './demo.js';
import { h, fill, fmtDateTime } from './util.js';
import { splitAddress, joinAddress, addressProblem, fromPostcode } from './address.js';
import { findAddress } from './postcode.js';
import { busy, deadlineBadge, successCheck } from './ui.js';
import { OTHER, OTHER_PREFIX, isChoice, isEmptyAnswer, splitOther } from './model.js';

const root = document.getElementById('app');
const query = new URLSearchParams(location.search);
const surveyId = (query.get('s') || '').trim() || (DEMO ? DEMO_ID : '');

/* ---------- 이 브라우저에 남기는 것: 내 응답 열쇠, 쓰던 답, 이름과 소속 ---------- */
const memory = {};
function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return memory[key] ?? null;
  }
}
function write(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    if (value == null) delete memory[key];
    else memory[key] = value;
  }
}
function readJson(key) {
  try {
    return JSON.parse(read(key) || 'null');
  } catch {
    return null;
  }
}

function clientKey() {
  const key = `sv:key:${surveyId}`;
  let value = read(key);
  if (!value || value.length < 16) {
    value = crypto.randomUUID
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    write(key, value);
  }
  return value;
}

const draftKey = `sv:draft:${surveyId}`;

/* ---------- 상태 ---------- */
let survey = null;
let form = { name: '', dept: '', values: {}, others: {} };
let draftTimer = 0;

function saveDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => write(draftKey, JSON.stringify(form)), 400);
}

// 저장된 답을 입력 칸 상태로 바꾼다.
function formFromAnswers(mine) {
  const next = { name: mine.name || '', dept: mine.dept || '', values: {}, others: {} };
  for (const q of survey.questions) {
    const value = mine.answers ? mine.answers[q.id] : undefined;
    if (isEmptyAnswer(value)) continue;
    if (q.type === 'single') {
      const other = splitOther(q, value);
      if (other != null) {
        next.values[q.id] = OTHER;
        next.others[q.id] = other;
      } else next.values[q.id] = value;
    } else if (q.type === 'multi') {
      next.values[q.id] = (Array.isArray(value) ? value : [value]).map((item) => {
        const other = splitOther(q, item);
        if (other == null) return item;
        next.others[q.id] = other;
        return OTHER;
      });
    } else next.values[q.id] = value;
  }
  return next;
}

// 입력 칸 상태를 저장할 답으로 바꾼다.
function answersFromForm() {
  const out = {};
  for (const q of survey.questions) {
    let value = form.values[q.id];
    const other = (form.others[q.id] || '').trim();
    if (q.type === 'single' && value === OTHER) value = other ? OTHER_PREFIX + other : '';
    if (q.type === 'multi' && Array.isArray(value)) {
      value = value.map((item) => (item === OTHER ? (other ? OTHER_PREFIX + other : '') : item)).filter(Boolean);
    }
    if (typeof value === 'string') value = value.trim();
    if (!isEmptyAnswer(value)) out[q.id] = value;
  }
  return out;
}

/* ---------- 화면 조각 ---------- */
function notice(title, body, extra) {
  fill(root, h('section', { class: 'card notice' }, h('h1', null, title), body ? h('p', null, body) : null, extra));
}

function demoBanner() {
  return DEMO ? h('p', { class: 'banner' }, '연습 화면입니다. 여기서 낸 답은 이 브라우저에만 남습니다.') : null;
}

function headCard() {
  return h('header', { class: 'card head' },
    h('h1', null, survey.title),
    survey.intro ? h('p', { class: 'intro' }, survey.intro) : null,
    survey.deadline ? h('p', { class: 'badges' }, deadlineBadge(survey), h('span', { class: 'meta' }, `${fmtDateTime(survey.deadline)}까지`)) : null,
    h('p', { class: 'meta' },
      survey.identity === 'anonymous' ? '이름을 받지 않는 설문입니다. ' : '이름을 적는 설문입니다. ',
      h('span', { class: 'req' }, '*'), ' 표시는 꼭 답해야 하는 문항입니다.'));
}

function textField(label, value, onInput, options = {}) {
  const input = h('input', { type: 'text', value, maxLength: options.max || 50, autocomplete: options.autocomplete || 'off', placeholder: options.placeholder || '' });
  input.addEventListener('input', () => onInput(input.value));
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label, h('span', { class: 'req' }, ' *')), input);
}

function identityCard() {
  if (survey.identity === 'anonymous' && !survey.ask_dept) return null;
  const fields = [];
  if (survey.identity !== 'anonymous') {
    fields.push(textField('이름', form.name, (v) => { form.name = v; saveDraft(); }, { autocomplete: 'name' }));
  }
  if (survey.ask_dept) {
    fields.push(textField('소속', form.dept, (v) => { form.dept = v; saveDraft(); }, { placeholder: '팀 이름', autocomplete: 'organization' }));
  }
  return h('section', { class: 'card q', id: 'q-identity' },
    h('div', { class: 'field-row' }, fields),
    h('p', { class: 'q-error', role: 'alert', hidden: true }));
}

function choiceBody(q) {
  const multi = q.type === 'multi';
  const name = `q-${q.id}`;
  const chosen = () => (multi ? (form.values[q.id] || []) : form.values[q.id]);
  const isOn = (value) => (multi ? chosen().includes(value) : chosen() === value);
  const set = (value, on) => {
    if (multi) {
      const list = (form.values[q.id] || []).filter((item) => item !== value);
      if (on) list.push(value);
      form.values[q.id] = list;
    } else if (on) form.values[q.id] = value;
    saveDraft();
  };
  const item = (value, label, extra) => {
    const input = h('input', { type: multi ? 'checkbox' : 'radio', name, checked: isOn(value) });
    input.addEventListener('change', () => set(value, input.checked));
    return { input, el: h('label', { class: 'choice' }, input, h('span', { class: 'choice-text' }, label), extra) };
  };
  const items = (q.options || []).map((option) => item(option, option).el);
  if (q.other) {
    const text = h('input', { type: 'text', class: 'other-input', maxLength: 200, placeholder: '직접 적기', value: form.others[q.id] || '', 'aria-label': '기타 내용' });
    const other = item(OTHER, '기타', text);
    text.addEventListener('input', () => {
      form.others[q.id] = text.value;
      if (text.value.trim() && !other.input.checked) {
        other.input.checked = true;
        set(OTHER, true);
      }
      saveDraft();
    });
    items.push(other.el);
  }
  return h('div', { class: 'choices', role: multi ? 'group' : 'radiogroup', 'aria-labelledby': `t-${q.id}` }, items);
}

function scaleBody(q) {
  const max = q.max || 5;
  const buttons = Array.from({ length: max }, (_, i) => {
    const n = i + 1;
    const input = h('input', { type: 'radio', name: `q-${q.id}`, checked: form.values[q.id] === n });
    input.addEventListener('change', () => {
      form.values[q.id] = n;
      saveDraft();
    });
    return h('label', { class: 'scale-item' }, input, h('span', null, String(n)));
  });
  return h('div', { class: 'scale', role: 'radiogroup', 'aria-labelledby': `t-${q.id}` },
    h('div', { class: `scale-items n${max}` }, buttons),
    q.minLabel || q.maxLabel ? h('div', { class: 'scale-ends' }, h('span', null, q.minLabel || ''), h('span', null, q.maxLabel || '')) : null);
}

const LONG_MAX = 3000;

function inputBody(q) {
  const value = form.values[q.id] || '';
  const input = q.type === 'long'
    ? h('textarea', { rows: 4, maxLength: LONG_MAX, value, 'aria-labelledby': `t-${q.id}` })
    : h('input', { type: q.type === 'date' ? 'date' : 'text', maxLength: 300, value, 'aria-labelledby': `t-${q.id}` });
  input.addEventListener('input', () => {
    form.values[q.id] = input.value;
    saveDraft();
  });
  if (q.type !== 'long') return input;
  const count = h('p', { class: 'counter', 'aria-hidden': 'true' });
  const update = () => { count.textContent = `${input.value.length.toLocaleString()} / ${LONG_MAX.toLocaleString()}자`; };
  input.addEventListener('input', update);
  update();
  return h('div', { class: 'long' }, input, count);
}

const needDetail = {}; // 공동주택을 골라 동과 호수가 꼭 필요한 문항

function addressBody(q) {
  const parts = splitAddress(form.values[q.id]);
  const note = h('p', { class: 'q-help', role: 'status', hidden: true });
  const field = (key, props) => {
    const input = h('input', { type: 'text', value: parts[key], ...props });
    input.addEventListener('input', () => {
      parts[key] = input.value;
      form.values[q.id] = joinAddress(parts);
      saveDraft();
    });
    return input;
  };
  const zip = field('zip', { maxLength: 5, inputMode: 'numeric', autocomplete: 'postal-code', placeholder: '우편번호', 'aria-label': '우편번호' });
  const base = field('base', { maxLength: 200, autocomplete: 'address-line1', placeholder: '주소', 'aria-label': '주소' });
  const detail = field('detail', { maxLength: 100, autocomplete: 'address-line2', placeholder: '상세주소 (동, 호수까지)', 'aria-label': '상세주소' });
  const find = h('button', { type: 'button', class: 'btn primary' }, '주소 찾기');
  find.addEventListener('click', async () => {
    find.disabled = true;
    note.hidden = true;
    try {
      const data = await findAddress();
      if (data) {
        const picked = fromPostcode(data);
        zip.value = picked.zip;
        base.value = picked.base;
        detail.value = '';
        needDetail[q.id] = data.apartment === 'Y';
        for (const input of [zip, base, detail]) input.dispatchEvent(new Event('input', { bubbles: true }));
        detail.focus();
      }
    } catch {
      note.textContent = '주소 검색을 불러오지 못했습니다. 우편번호와 주소를 직접 적어 주세요.';
      note.hidden = false;
    }
    find.disabled = false;
  });
  return h('div', { class: 'address', role: 'group', 'aria-labelledby': `t-${q.id}` }, h('div', { class: 'address-zip' }, zip, find), note, base, detail);
}

function questionCard(q, index) {
  const body = isChoice(q) ? choiceBody(q) : q.type === 'scale' ? scaleBody(q) : q.type === 'address' ? addressBody(q) : inputBody(q);
  return h('section', { class: 'card q', id: `q-${q.id}` },
    h('h2', { class: 'q-title', id: `t-${q.id}` },
      h('span', { class: 'q-no' }, `${index + 1}`),
      h('span', null, q.title, q.required ? h('span', { class: 'req', title: '꼭 답해야 하는 문항' }, ' *') : null)),
    q.help ? h('p', { class: 'q-help' }, q.help) : null,
    q.type === 'multi' ? h('p', { class: 'q-help' }, '여러 개를 고를 수 있습니다.') : null,
    body,
    h('p', { class: 'q-error', role: 'alert', hidden: true }));
}

function showError(id, message) {
  const card = document.getElementById(`q-${id}`);
  if (!card) return null;
  card.classList.add('has-error');
  const line = card.querySelector('.q-error');
  line.textContent = message;
  line.hidden = false;
  return card;
}

function clearErrors() {
  for (const card of root.querySelectorAll('.has-error')) card.classList.remove('has-error');
  for (const line of root.querySelectorAll('.q-error')) line.hidden = true;
}

function validate(answers) {
  const problems = [];
  if (survey.identity !== 'anonymous' && !form.name.trim()) problems.push(['identity', '이름을 적어 주세요.']);
  else if (survey.ask_dept && !form.dept.trim()) problems.push(['identity', '소속을 적어 주세요.']);
  for (const q of survey.questions) {
    const picked = form.values[q.id];
    const otherPicked = picked === OTHER || (Array.isArray(picked) && picked.includes(OTHER));
    if (otherPicked && !(form.others[q.id] || '').trim()) problems.push([q.id, '기타를 골랐으면 내용을 적어 주세요.']);
    else if (q.type === 'address' && addressProblem(picked, needDetail[q.id])) problems.push([q.id, addressProblem(picked, needDetail[q.id])]);
    else if (q.required && isEmptyAnswer(answers[q.id])) problems.push([q.id, '꼭 답해야 하는 문항입니다.']);
  }
  return problems;
}

const SUBMIT_ERRORS = {
  closed: '설문이 마감되어 제출할 수 없습니다.',
  not_found: '설문을 찾을 수 없습니다. 받은 링크를 다시 확인해 주세요.',
  network: '연결이 되지 않았습니다. 잠시 뒤 다시 눌러 주세요. 적은 내용은 그대로 남아 있습니다.',
  too_long: '답이 너무 깁니다. 줄여서 다시 제출해 주세요.',
  full: '응답이 가득 차 더 받을 수 없습니다. 담당자에게 알려 주세요.',
};

// 위에 붙어 다니는 진행 막대와, 제출 버튼 위의 남은 필수 문항 안내
function progressParts() {
  const total = survey.questions.length;
  const text = h('b', null);
  const fillBar = h('i', null);
  const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': '답한 문항', 'aria-valuemin': '0', 'aria-valuemax': String(total) },
    h('p', null, h('span', null, survey.title), text), h('div', { class: 'progress-track' }, fillBar));
  const left = h('p', { class: 'left' });
  const update = () => {
    const answers = answersFromForm();
    const done = survey.questions.filter((q) => !isEmptyAnswer(answers[q.id])).length;
    const missing = survey.questions.filter((q) => q.required && isEmptyAnswer(answers[q.id]));
    text.textContent = `${done} / ${total} 답함`;
    fillBar.style.width = `${total ? (done / total) * 100 : 0}%`;
    bar.setAttribute('aria-valuenow', String(done));
    bar.setAttribute('aria-valuetext', `${total}문항 가운데 ${done}문항 답함`);
    if (!missing.length) {
      left.hidden = true;
      return;
    }
    const jump = h('button', { type: 'button', class: 'jump' }, '바로 가기');
    jump.addEventListener('click', () => {
      const card = document.getElementById(`q-${missing[0].id}`);
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.querySelector('input, textarea, button').focus({ preventScroll: true });
    });
    left.hidden = false;
    fill(left, `꼭 답할 문항이 ${missing.length}개 남았습니다. `, jump);
  };
  return { bar, left, update };
}

function renderForm(editing) {
  const submitButton = h('button', { type: 'submit', class: 'btn primary big' }, editing ? '고친 답 제출하기' : '제출하기');
  const status = h('p', { class: 'submit-status', role: 'alert', hidden: true });
  const progress = progressParts();
  const formEl = h('form', { novalidate: true },
    progress.bar,
    demoBanner(),
    headCard(),
    editing ? h('p', { class: 'banner' }, '전에 낸 답을 불러왔습니다. 고친 뒤 다시 제출하면 새 답으로 바뀝니다.') : null,
    identityCard(),
    survey.questions.map(questionCard),
    h('div', { class: 'submit-bar' }, status, progress.left, submitButton));
  progress.update();
  formEl.addEventListener('input', progress.update);
  formEl.addEventListener('change', progress.update);

  // 답을 고치면 그 문항의 빨간 안내를 바로 지운다.
  formEl.addEventListener('input', (event) => {
    const card = event.target.closest('.has-error');
    if (!card) return;
    card.classList.remove('has-error');
    card.querySelector('.q-error').hidden = true;
  });

  formEl.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors();
    status.hidden = true;
    const answers = answersFromForm();
    const problems = validate(answers);
    if (problems.length) {
      const cards = problems.map(([id, message]) => showError(id, message)).filter(Boolean);
      status.textContent = `확인할 곳이 ${problems.length}군데 있습니다.`;
      status.hidden = false;
      if (cards[0]) cards[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const release = busy(submitButton, '제출하는 중');
    const result = await call('survey_submit', {
      p_id: surveyId, p_client_key: clientKey(), p_name: form.name.trim(), p_dept: form.dept.trim(), p_answers: answers,
    });
    if (result.ok) {
      clearTimeout(draftTimer);
      write(draftKey, null);
      if (form.name.trim() || form.dept.trim()) write('sv:me', JSON.stringify({ name: form.name.trim(), dept: form.dept.trim() }));
      renderDone(result.submitted_at);
      return;
    }
    release();
    if (result.error === 'required_missing' && result.question) {
      const card = showError(result.question, '꼭 답해야 하는 문항입니다.');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (result.error === 'name_required' || result.error === 'dept_required') showError('identity', '이름과 소속을 적어 주세요.');
    status.textContent = SUBMIT_ERRORS[result.error] || '제출하지 못했습니다. 잠시 뒤 다시 눌러 주세요.';
    status.hidden = false;
  });

  fill(root, formEl);
  window.scrollTo(0, 0);
}

function renderDone(at) {
  const edit = h('button', { type: 'button', class: 'btn' }, '답 고치기');
  edit.addEventListener('click', () => renderForm(true));
  fill(root, 
    demoBanner(),
    h('section', { class: 'card notice done' },
      successCheck(),
      h('h1', null, '제출했습니다'),
      h('p', null, survey.title),
      h('p', { class: 'meta' }, at ? `제출 시각 ${fmtDateTime(at)}` : null),
      h('p', { class: 'meta' }, survey.deadline ? `마감(${fmtDateTime(survey.deadline)}) 전까지는 이 브라우저에서 답을 고칠 수 있습니다.` : '이 브라우저에서 답을 고칠 수 있습니다.'),
      edit));
  window.scrollTo(0, 0);
}

/* ---------- 시작 ---------- */
async function start() {
  if (!surveyId) {
    notice('설문 링크로 들어와 주세요', '이 주소만으로는 설문이 열리지 않습니다. 메일이나 메신저로 받은 링크를 눌러 주세요.');
    return;
  }
  const result = await call('survey_get', { p_id: surveyId, p_client_key: read(`sv:key:${surveyId}`) || null });
  if (!result.ok) {
    if (result.error === 'not_found') notice('설문을 찾을 수 없습니다', '링크가 잘렸거나 지워진 설문입니다. 받은 링크를 다시 확인해 주세요.');
    else {
      const retry = h('button', { type: 'button', class: 'btn' }, '다시 불러오기');
      retry.addEventListener('click', () => location.reload());
      notice('설문을 불러오지 못했습니다', '연결 상태를 확인한 뒤 다시 시도해 주세요.', retry);
    }
    return;
  }
  survey = result.survey;
  document.title = survey.title;
  if (survey.state !== 'open') {
    notice('마감된 설문입니다', survey.title, result.mine ? h('p', { class: 'meta' }, '이 브라우저에서 낸 답은 접수되어 있습니다.') : null);
    return;
  }
  if (result.mine) {
    form = formFromAnswers(result.mine);
    renderDone(result.mine.submitted_at);
    return;
  }
  const draft = readJson(draftKey);
  const me = readJson('sv:me');
  if (draft && draft.values) form = { name: draft.name || '', dept: draft.dept || '', values: draft.values, others: draft.others || {} };
  else if (me) form = { ...form, name: me.name || '', dept: me.dept || '' };
  renderForm(false);
}

start();
