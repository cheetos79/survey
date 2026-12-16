// 연습 화면(?demo)용 가짜 저장소. 실제 저장소 함수(db/schema.sql)와 같은 이름, 같은 모양으로 답한다.
// 자료는 이 브라우저에만 남고, 이름은 모두 지어낸 것이다.

import { matchTargets } from './model.js';

const KEY = 'sv:demo:v1';
export const DEMO_ID = 'demo000001';

function sampleQuestions() {
  return [
    { id: 'q1', type: 'single', title: '가장 듣고 싶은 교육 분야를 골라 주세요.', help: '', required: true, options: ['직무 전문', '리더십', 'AI·디지털', '외국어'], other: true },
    { id: 'q2', type: 'multi', title: '참석할 수 있는 요일을 모두 골라 주세요.', help: '교육은 오후 2시부터 2시간입니다.', required: true, options: ['월', '화', '수', '목', '금'], other: false },
    { id: 'q3', type: 'scale', title: '올해 사내 교육에 얼마나 만족하셨나요?', help: '', required: true, max: 5, minLabel: '매우 불만족', maxLabel: '매우 만족' },
    { id: 'q4', type: 'date', title: '가장 빨리 참석할 수 있는 날짜는 언제인가요?', help: '', required: false },
    { id: 'q5', type: 'long', title: '교육과 관련해 바라는 점을 적어 주세요.', help: '', required: false },
    { id: 'q6', type: 'address', title: '교재를 받을 주소를 적어 주세요.', help: '', required: false },
  ];
}

function seed() {
  const now = Date.now();
  const people = [
    ['김하늘', '경영지원팀', '직무 전문', ['화', '목'], 4, '2027-01-12', '실습 시간이 더 길면 좋겠습니다.'],
    ['이도윤', '경영지원팀', 'AI·디지털', ['월', '수', '금'], 5, '2027-01-11', ''],
    ['박서연', '인사팀', '리더십', ['수'], 3, '', '점심 직후보다 오전이 좋습니다.'],
    ['최민준', '인사팀', 'AI·디지털', ['화', '수', '목'], 4, '2027-01-13', ''],
    ['정유진', '개발팀', '기타: 발표와 문서 작성', ['금'], 2, '', '직무와 맞는 과정이 적었습니다.'],
    ['강지호', '개발팀', 'AI·디지털', ['월', '화'], 4, '2027-01-18', ''],
    ['조은서', '마케팅팀', '외국어', ['목', '금'], 5, '2027-01-14', '온라인으로도 들을 수 있으면 좋겠습니다.'],
    ['윤태현', '마케팅팀', '직무 전문', ['화'], 3, '', ''],
    ['한지우', '고객지원팀', '리더십', ['월', '목'], 4, '2027-01-19', ''],
  ];
  const responses = people.map(([name, dept, q1, q2, q3, q4, q5], i) => {
    const at = new Date(now - (people.length - i) * 3.1 * 3600e3).toISOString();
    const answers = { q1, q2, q3 };
    if (q4) answers.q4 = q4;
    if (q5) answers.q5 = q5;
    if (i < 2) answers.q6 = `04524\n서울 중구 세종대로 110 (태평로1가)\n${i + 1}층 안내 데스크`;
    return { id: i + 1, survey_id: DEMO_ID, client_key: `demo-key-${String(i).padStart(12, '0')}`, name, dept, answers, submitted_at: at, updated_at: at };
  });
  const targets = [
    ['김하늘', '경영지원팀'], ['이도윤', '경영지원팀'], ['박서연', '인사팀'], ['최민준', '인사팀'],
    ['정유진', '개발팀'], ['강지호', '개발팀'], ['조은서', '마케팅팀'], ['윤태현', '마케팅팀'],
    ['임수아', '개발팀'], ['오준서', '마케팅팀'], ['서예린', '경영지원팀'], ['문현우', '인사팀'],
  ].map(([name, dept]) => ({ name, dept }));
  const created = new Date(now - 3 * 86400e3).toISOString();
  // 마감된 익명 설문
  const past = new Date(now - 20 * 86400e3).toISOString();
  const office = [['경영지원팀', 4, '적당함'], ['경영지원팀', 5, '적당함'], ['개발팀', 3, '추움'], ['개발팀', 2, '추움'], ['개발팀', 3, '추움'], ['마케팅팀', 4, '적당함'], ['마케팅팀', 4, '더움']];
  office.forEach(([dept, a, b], i) => {
    const at = new Date(now - (19 * 24 - i) * 3600e3).toISOString();
    responses.push({ id: responses.length + 1, survey_id: 'demo000002', client_key: `demo-off-${String(i).padStart(12, '0')}`, name: '', dept, answers: { a, b }, submitted_at: at, updated_at: at });
  });
  return {
    nextResponseId: responses.length + 1,
    surveys: [{
      id: DEMO_ID,
      title: '2027년 상반기 사내 교육 수요 조사',
      intro: '내년 상반기 교육 과정을 정하기 위한 조사입니다.\n3분이면 끝납니다. 제출한 뒤에도 마감 전까지는 고칠 수 있습니다.',
      questions: sampleQuestions(),
      identity: 'named',
      ask_dept: true,
      deadline: new Date(now + 5 * 86400e3).toISOString(),
      status: 'open',
      targets,
      created_at: created,
      updated_at: created,
    }, {
      id: 'demo000002',
      title: '사무실 환경 만족도 조사',
      intro: '',
      questions: [
        { id: 'a', type: 'scale', title: '사무실 환경에 얼마나 만족하시나요?', help: '', required: true, max: 5, minLabel: '매우 불만족', maxLabel: '매우 만족' },
        { id: 'b', type: 'single', title: '요즘 사무실 온도는 어떤가요?', help: '', required: true, options: ['추움', '적당함', '더움'], other: false },
      ],
      identity: 'anonymous',
      ask_dept: true,
      deadline: null,
      status: 'closed',
      targets: [],
      created_at: past,
      updated_at: past,
    }],
    responses,
  };
}

let memory = null;

function load() {
  if (memory) return memory;
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) memory = JSON.parse(saved);
  } catch {
    memory = null;
  }
  if (!memory || !Array.isArray(memory.surveys)) memory = seed();
  return memory;
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // 저장이 막힌 브라우저에서는 창을 닫을 때까지만 남는다.
  }
}

export function demoReset() {
  memory = seed();
  save();
}

const fail = (error, more) => ({ ok: false, error, ...more });
const isOpen = (s) => s.status === 'open' && (!s.deadline || new Date(s.deadline) > new Date());
const copy = (value) => JSON.parse(JSON.stringify(value));

function randomId() {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
}

function emptyAnswer(v) {
  return v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
}

const handlers = {
  survey_get({ p_id, p_client_key }) {
    const db = load();
    const s = db.surveys.find((x) => x.id === p_id);
    if (!s) return fail('not_found');
    const mine = p_client_key ? db.responses.find((r) => r.survey_id === s.id && r.client_key === p_client_key) : null;
    if (!isOpen(s)) return { ok: true, survey: { id: s.id, title: s.title, state: 'closed', deadline: s.deadline }, mine: Boolean(mine) };
    return {
      ok: true,
      survey: { id: s.id, title: s.title, intro: s.intro, questions: copy(s.questions), identity: s.identity, ask_dept: s.ask_dept, deadline: s.deadline, state: 'open' },
      mine: mine ? { name: mine.name, dept: mine.dept, answers: copy(mine.answers), submitted_at: mine.updated_at } : null,
    };
  },

  survey_submit({ p_id, p_client_key, p_name, p_dept, p_answers }) {
    const db = load();
    const s = db.surveys.find((x) => x.id === p_id);
    if (!s) return fail('not_found');
    if (!isOpen(s)) return fail('closed');
    if (!p_client_key || p_client_key.length < 16 || !p_answers || typeof p_answers !== 'object') return fail('bad_request');
    let name = String(p_name || '').trim().slice(0, 50);
    let dept = String(p_dept || '').trim().slice(0, 50);
    if (s.identity === 'anonymous') name = '';
    else if (!name) return fail('name_required');
    if (!s.ask_dept) dept = '';
    else if (!dept) return fail('dept_required');
    const clean = {};
    for (const q of s.questions) {
      const v = p_answers[q.id];
      if (emptyAnswer(v)) {
        if (q.required) return fail('required_missing', { question: q.id });
        continue;
      }
      clean[q.id] = v;
    }
    const at = new Date().toISOString();
    const old = db.responses.find((r) => r.survey_id === s.id && r.client_key === p_client_key);
    if (old) Object.assign(old, { name, dept, answers: clean, updated_at: at });
    else db.responses.push({ id: db.nextResponseId++, survey_id: s.id, client_key: p_client_key, name, dept, answers: clean, submitted_at: at, updated_at: at });
    save();
    return { ok: true, submitted_at: at };
  },

  admin_state() {
    return { ok: true, password_set: true };
  },

  admin_login() {
    return { ok: true };
  },

  admin_set_password() {
    return { ok: true };
  },

  admin_list() {
    const db = load();
    const surveys = db.surveys.map((s) => {
      const mine = db.responses.filter((r) => r.survey_id === s.id);
      return {
        id: s.id, title: s.title, status: s.status, open: isOpen(s), deadline: s.deadline, identity: s.identity,
        question_count: s.questions.length, target_count: s.targets.length, response_count: mine.length,
        matched_count: matchTargets(s.targets, mine).matched,
        last_response_at: mine.reduce((max, r) => (max && max > r.updated_at ? max : r.updated_at), null),
        created_at: s.created_at, updated_at: s.updated_at,
      };
    }).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    return { ok: true, surveys };
  },

  admin_save({ p_survey }) {
    const db = load();
    const title = String(p_survey.title || '').trim().slice(0, 200);
    if (!title) return fail('title_required');
    const now = new Date().toISOString();
    const fields = {
      title,
      intro: String(p_survey.intro || '').slice(0, 5000),
      questions: copy(p_survey.questions || []),
      identity: p_survey.identity === 'anonymous' ? 'anonymous' : 'named',
      ask_dept: p_survey.ask_dept !== false,
      deadline: p_survey.deadline || null,
      status: p_survey.status === 'closed' ? 'closed' : 'open',
      targets: copy(p_survey.targets || []),
      updated_at: now,
    };
    let id = p_survey.id;
    if (!id) {
      id = randomId();
      db.surveys.push({ id, ...fields, created_at: now });
    } else {
      const s = db.surveys.find((x) => x.id === id);
      if (!s) return fail('not_found');
      Object.assign(s, fields);
    }
    save();
    return { ok: true, id };
  },

  admin_detail({ p_id }) {
    const db = load();
    const s = db.surveys.find((x) => x.id === p_id);
    if (!s) return fail('not_found');
    const responses = db.responses.filter((r) => r.survey_id === s.id)
      .sort((a, b) => (a.submitted_at < b.submitted_at ? -1 : 1))
      .map((r) => ({ id: r.id, name: r.name, dept: r.dept, answers: copy(r.answers), submitted_at: r.submitted_at, updated_at: r.updated_at }));
    return { ok: true, survey: { ...copy(s), open: isOpen(s) }, responses };
  },

  admin_set_status({ p_id, p_status }) {
    const db = load();
    const s = db.surveys.find((x) => x.id === p_id);
    if (!s) return fail('not_found');
    s.status = p_status === 'closed' ? 'closed' : 'open';
    s.updated_at = new Date().toISOString();
    save();
    return { ok: true };
  },

  admin_reports({ p_id }) {
    const db = load();
    return { ok: true, reports: (db.reports || []).filter((r) => r.survey_id === p_id) };
  },

  admin_report_save({ p_id, p_model, p_content }) {
    const db = load();
    const at = new Date().toISOString();
    const id = (db.nextReportId || 1);
    db.nextReportId = id + 1;
    db.reports = [{ id, survey_id: p_id, model: p_model, content: copy(p_content), created_at: at }, ...(db.reports || [])];
    save();
    return { ok: true, id, created_at: at };
  },

  admin_report_delete({ p_report_id }) {
    const db = load();
    db.reports = (db.reports || []).filter((r) => r.id !== p_report_id);
    save();
    return { ok: true };
  },

  admin_delete_response({ p_response_id }) {
    const db = load();
    const before = db.responses.length;
    db.responses = db.responses.filter((r) => r.id !== p_response_id);
    if (db.responses.length === before) return fail('not_found');
    save();
    return { ok: true };
  },

  admin_delete_survey({ p_id }) {
    const db = load();
    const before = db.surveys.length;
    db.surveys = db.surveys.filter((s) => s.id !== p_id);
    if (db.surveys.length === before) return fail('not_found');
    db.responses = db.responses.filter((r) => r.survey_id !== p_id);
    save();
    return { ok: true };
  },
};

export async function demoCall(fn, params) {
  const handler = handlers[fn];
  if (!handler) return fail('server');
  await new Promise((resolve) => setTimeout(resolve, 120));
  return copy(handler(params || {}));
}
