// 실제 저장소 점검.  node tools/smoke.mjs
// 관리 비밀번호가 아직 정해지지 않은 상태에서만 돈다. 임시 비밀번호를 만들어 쓰고 화면에 찍지 않는다.
// 끝난 뒤 임시 비밀번호는 SQL 로 지워야 한다:  delete from app.admin_secret; delete from app.admin_fail;
import { randomBytes } from 'node:crypto';
import { API_URL, API_KEY } from '../js/config.js';

async function rpc(fn, params = {}) {
  const res = await fetch(`${API_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: API_KEY },
    body: JSON.stringify(params),
  });
  if (!res.ok) return { ok: false, error: 'http', status: res.status, body: await res.text() };
  return res.json();
}

let pass = 0;
let failCount = 0;
function ok(name, cond, detail) {
  if (cond) pass += 1;
  else {
    failCount += 1;
    console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail).slice(0, 400));
  }
}

const state = await rpc('admin_state');
if (!state.ok || state.password_set) {
  console.log('관리 비밀번호가 이미 정해져 있어 점검하지 않습니다.');
  process.exit(2);
}
const pw = randomBytes(18).toString('base64url');
const key1 = randomBytes(16).toString('hex');
const key2 = randomBytes(16).toString('hex');

let r = await rpc('admin_set_password', { p_new: 'short' });
ok('짧은 비밀번호 거절', r.error === 'weak_password', r);
r = await rpc('admin_set_password', { p_new: pw });
ok('처음 비밀번호 정하기', r.ok, r);
ok('정해짐 표시', (await rpc('admin_state')).password_set === true);
r = await rpc('admin_set_password', { p_new: `${pw}x` });
ok('지금 비밀번호 없이 바꾸기 거절', r.error === 'bad_password', r);
ok('틀린 비밀번호', (await rpc('admin_login', { p_pw: 'wrong-password' })).error === 'bad_password');
ok('맞는 비밀번호', (await rpc('admin_login', { p_pw: pw })).ok);
ok('틀린 비밀번호로 목록 거절', (await rpc('admin_list', { p_pw: '' })).error === 'bad_password');
ok('틀린 비밀번호로 저장 거절', (await rpc('admin_save', { p_pw: 'nope', p_survey: { title: 'x' } })).error === 'bad_password');
ok('틀린 비밀번호로 결과 거절', (await rpc('admin_detail', { p_pw: 'nope', p_id: 'x' })).error === 'bad_password');

const questions = [
  { id: 'q1', type: 'single', title: '하나 고르기', required: true, options: ['가', '나'], other: true },
  { id: 'q2', type: 'multi', title: '여러 개', required: false, options: ['A', 'B', 'C'], other: false },
  { id: 'q3', type: 'scale', title: '점수', required: true, max: 5 },
  { id: 'q4', type: 'long', title: '의견', required: false },
];
const targets = [{ name: 'zz시험1', dept: '시험팀' }, { name: 'zz시험2', dept: '시험팀' }];
const future = new Date(Date.now() + 86400e3).toISOString();
r = await rpc('admin_save', { p_pw: pw, p_survey: { title: '  zz 점검용 설문  ', intro: '안내', questions, targets, identity: 'named', ask_dept: true, deadline: future, status: 'open' } });
ok('설문 만들기', r.ok && /^[a-z0-9]{10}$/.test(r.id), r);
const id = r.id;

r = await rpc('survey_get', { p_id: id });
ok('응답 화면용 읽기', r.ok && r.survey.state === 'open' && r.survey.title === 'zz 점검용 설문' && r.survey.questions.length === 4 && r.mine === null, r);
ok('응답 화면에 명단을 주지 않음', r.survey.targets === undefined && r.survey.status === undefined);
ok('없는 설문', (await rpc('survey_get', { p_id: 'nosuchid00' })).error === 'not_found');

const good = { q1: '기타: 직접', q2: ['A', 'C'], q3: 4, q4: '의견입니다', zz: '없는 문항' };
ok('이름 없음 거절', (await rpc('survey_submit', { p_id: id, p_client_key: key1, p_name: ' ', p_dept: '시험팀', p_answers: good })).error === 'name_required');
ok('소속 없음 거절', (await rpc('survey_submit', { p_id: id, p_client_key: key1, p_name: 'zz시험1', p_dept: '', p_answers: good })).error === 'dept_required');
r = await rpc('survey_submit', { p_id: id, p_client_key: key1, p_name: 'zz시험1', p_dept: '시험팀', p_answers: { q1: '가' } });
ok('필수 빠짐 거절', r.error === 'required_missing' && r.question === 'q3', r);
ok('짧은 열쇠 거절', (await rpc('survey_submit', { p_id: id, p_client_key: 'short', p_name: 'zz시험1', p_dept: '시험팀', p_answers: good })).error === 'bad_request');
ok('점수에 글 거절', (await rpc('survey_submit', { p_id: id, p_client_key: key1, p_name: 'zz시험1', p_dept: '시험팀', p_answers: { ...good, q3: '4' } })).error === 'bad_request');
ok('여러 개에 글 거절', (await rpc('survey_submit', { p_id: id, p_client_key: key1, p_name: 'zz시험1', p_dept: '시험팀', p_answers: { ...good, q2: 'A' } })).error === 'bad_request');
ok('너무 긴 답 거절', (await rpc('survey_submit', { p_id: id, p_client_key: key1, p_name: 'zz시험1', p_dept: '시험팀', p_answers: { ...good, q4: '가'.repeat(7000) } })).error === 'too_long');
ok('답이 배열이면 거절', (await rpc('survey_submit', { p_id: id, p_client_key: key1, p_name: 'zz시험1', p_dept: '시험팀', p_answers: [1, 2] })).error === 'bad_request');

r = await rpc('survey_submit', { p_id: id, p_client_key: key1, p_name: '  zz시험1 ', p_dept: '시험팀', p_answers: good });
ok('제출', r.ok && Boolean(r.submitted_at), r);
r = await rpc('survey_submit', { p_id: id, p_client_key: key1, p_name: 'zz시험1', p_dept: '시험팀', p_answers: { ...good, q3: 2 } });
ok('같은 열쇠로 다시 제출', r.ok, r);
r = await rpc('survey_submit', { p_id: id, p_client_key: key2, p_name: 'zz명단밖', p_dept: '다른팀', p_answers: { q1: '나', q3: 5 } });
ok('다른 사람 제출', r.ok, r);
r = await rpc('survey_get', { p_id: id, p_client_key: key1 });
ok('내 답 읽기', r.mine && r.mine.name === 'zz시험1' && r.mine.answers.q3 === 2 && r.mine.answers.zz === undefined, r.mine);
r = await rpc('survey_get', { p_id: id, p_client_key: randomBytes(16).toString('hex') });
ok('남의 답은 못 읽음', r.ok && r.mine === null, r.mine);

r = await rpc('admin_detail', { p_pw: pw, p_id: id });
ok('결과 읽기', r.ok && r.responses.length === 2 && r.survey.targets.length === 2 && r.responses[0].answers.q2.join() === 'A,C', r);
ok('응답에 열쇠를 싣지 않음', r.ok && r.responses.every((x) => x.client_key === undefined));
const firstResponse = r.responses[0].id;
r = await rpc('admin_list', { p_pw: pw });
const row = r.ok && r.surveys.find((s) => s.id === id);
ok('목록', row && row.response_count === 2 && row.target_count === 2 && row.question_count === 4 && row.open === true, row);

r = await rpc('admin_save', { p_pw: pw, p_survey: { id, title: 'zz 점검용 설문 2', intro: '', questions, targets, identity: 'named', ask_dept: true, deadline: future, status: 'open' } });
ok('설문 고치기', r.ok && r.id === id, r);
ok('고친 제목', (await rpc('survey_get', { p_id: id })).survey.title === 'zz 점검용 설문 2');
ok('없는 설문 고치기 거절', (await rpc('admin_save', { p_pw: pw, p_survey: { id: 'nosuchid00', title: 'x' } })).error === 'not_found');

ok('마감하기', (await rpc('admin_set_status', { p_pw: pw, p_id: id, p_status: 'closed' })).ok);
ok('마감 뒤 제출 거절', (await rpc('survey_submit', { p_id: id, p_client_key: key2, p_name: 'zz명단밖', p_dept: '다른팀', p_answers: { q1: '나', q3: 1 } })).error === 'closed');
r = await rpc('survey_get', { p_id: id, p_client_key: key1 });
ok('마감 설문은 문항을 주지 않음', r.ok && r.survey.state === 'closed' && r.survey.questions === undefined && r.mine === true, r);
ok('다시 열기', (await rpc('admin_set_status', { p_pw: pw, p_id: id, p_status: 'open' })).ok && (await rpc('survey_get', { p_id: id })).survey.state === 'open');
const past = new Date(Date.now() - 60e3).toISOString();
await rpc('admin_save', { p_pw: pw, p_survey: { id, title: 'zz 점검용 설문 2', questions, targets, identity: 'named', ask_dept: true, deadline: past, status: 'open' } });
ok('마감일이 지나면 닫힘', (await rpc('survey_get', { p_id: id })).survey.state === 'closed');
ok('마감일 지난 뒤 제출 거절', (await rpc('survey_submit', { p_id: id, p_client_key: key2, p_name: 'zz명단밖', p_dept: '다른팀', p_answers: { q1: '나', q3: 1 } })).error === 'closed');

// 익명 설문은 이름과 소속을 받아도 남기지 않는다
r = await rpc('admin_save', { p_pw: pw, p_survey: { title: 'zz 익명 점검', questions: [{ id: 'a', type: 'text', title: '한마디', required: true }], identity: 'anonymous', ask_dept: false } });
const anon = r.id;
await rpc('survey_submit', { p_id: anon, p_client_key: key1, p_name: '적어도 지움', p_dept: '지움', p_answers: { a: '안녕하세요' } });
r = await rpc('admin_detail', { p_pw: pw, p_id: anon });
ok('익명은 이름을 남기지 않음', r.ok && r.responses.length === 1 && r.responses[0].name === '' && r.responses[0].dept === '', r.responses);

// 표를 직접 읽을 수는 없어야 한다
for (const [name, headers] of [['surveys', {}], ['responses', {}], ['responses', { 'Accept-Profile': 'app' }], ['admin_secret', { 'Accept-Profile': 'app' }]]) {
  const res = await fetch(`${API_URL}/rest/v1/${name}?select=*`, { headers: { apikey: API_KEY, ...headers } });
  ok(`표 직접 읽기 막힘: ${name} ${headers['Accept-Profile'] || ''}`, res.status >= 400, res.status);
}
for (const fn of ['admin_gate', 'new_id']) {
  const res = await fetch(`${API_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: API_KEY, 'Content-Profile': 'app' }, body: JSON.stringify(fn === 'admin_gate' ? { p_pw: pw } : {}) });
  ok(`안쪽 함수 직접 부르기 막힘: ${fn}`, res.status >= 400, res.status);
}

ok('응답 지우기', (await rpc('admin_delete_response', { p_pw: pw, p_response_id: firstResponse })).ok);
ok('없는 응답 지우기', (await rpc('admin_delete_response', { p_pw: pw, p_response_id: firstResponse })).error === 'not_found');
ok('설문 지우기', (await rpc('admin_delete_survey', { p_pw: pw, p_id: id })).ok && (await rpc('admin_delete_survey', { p_pw: pw, p_id: anon })).ok);
ok('지운 설문', (await rpc('survey_get', { p_id: id })).error === 'not_found');

r = await rpc('admin_set_password', { p_new: `${pw}-2`, p_old: pw });
ok('비밀번호 바꾸기', r.ok && (await rpc('admin_login', { p_pw: pw })).error === 'bad_password' && (await rpc('admin_login', { p_pw: `${pw}-2` })).ok, r);

console.log(`${pass} 통과, ${failCount} 실패`);
process.exit(failCount ? 1 : 0);
