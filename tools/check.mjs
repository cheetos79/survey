// 화면 없이 계산과 연습 저장소, 엑셀 묶기를 점검한다.  node tools/check.mjs [엑셀을 쓸 경로]
import { writeFileSync } from 'node:fs';
import { demoCall, demoReset, DEMO_ID } from '../js/demo.js';
import { parseTargets, targetsToText, matchTargets, duplicateIds, summarize, cleanQuestion, splitOther } from '../js/model.js';
import { buildSheets, buildWorkbook, fileName } from '../js/export.js';

let pass = 0;
let failCount = 0;
function ok(name, cond, detail) {
  if (cond) pass += 1;
  else {
    failCount += 1;
    console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail));
  }
}

demoReset();
const key = 'k'.repeat(20);
let r = await demoCall('survey_get', { p_id: DEMO_ID });
ok('연습 설문 열림', r.ok && r.survey.state === 'open' && r.survey.questions.length === 5, r);
ok('없는 설문', (await demoCall('survey_get', { p_id: 'zzz' })).error === 'not_found');

r = await demoCall('survey_submit', { p_id: DEMO_ID, p_client_key: key, p_name: '', p_dept: 'A', p_answers: {} });
ok('이름 없으면 거절', r.error === 'name_required', r);
r = await demoCall('survey_submit', { p_id: DEMO_ID, p_client_key: key, p_name: '시험', p_dept: 'A팀', p_answers: { q1: '리더십' } });
ok('필수 빠지면 거절', r.error === 'required_missing' && r.question === 'q2', r);
const answers = { q1: '기타: 글쓰기', q2: ['월', '금'], q3: 5, q5: '좋습니다', zz: '없는 문항' };
r = await demoCall('survey_submit', { p_id: DEMO_ID, p_client_key: key, p_name: ' 시험 ', p_dept: 'A팀', p_answers: answers });
ok('제출', r.ok, r);
r = await demoCall('survey_submit', { p_id: DEMO_ID, p_client_key: key, p_name: '시험', p_dept: 'A팀', p_answers: { ...answers, q3: 2 } });
ok('다시 제출', r.ok, r);
r = await demoCall('survey_get', { p_id: DEMO_ID, p_client_key: key });
ok('내 답 돌려줌', r.mine && r.mine.answers.q3 === 2 && r.mine.answers.zz === undefined && r.mine.name === '시험', r.mine);

let d = await demoCall('admin_detail', { p_id: DEMO_ID });
ok('응답 10건(다시 낸 것은 한 건)', d.responses.length === 10, d.responses.length);
const survey = d.survey;
const q1 = summarize(survey.questions[0], d.responses);
ok('선택 집계', q1.kind === 'choice' && q1.answered === 10 && q1.rows.find((x) => x.label === 'AI·디지털').count === 3 && q1.rows.find((x) => x.label === '기타').count === 2, q1);
const q2 = summarize(survey.questions[1], d.responses);
ok('복수 선택 집계', q2.rows.find((x) => x.label === '화').count === 4 && q2.rows.find((x) => x.label === '월').count === 4, q2.rows);
const q3 = summarize(survey.questions[2], d.responses);
ok('점수 평균', q3.kind === 'scale' && q3.answered === 10 && Math.abs(q3.average - 3.6) < 1e-9, q3);
const q5 = summarize(survey.questions[4], d.responses);
ok('글 답 모음', q5.kind === 'text' && q5.answered === 5, q5.answered);

const m = matchTargets(survey.targets, d.responses);
ok('미응답 4명', m.missing.length === 4 && m.missing.map((t) => t.name).join() === '임수아,오준서,서예린,문현우', m.missing);
ok('명단 밖 응답 2건', m.extra.length === 2 && m.matched === 8, m.extra.map((x) => x.name));

ok('명단 글 읽기', JSON.stringify(parseTargets('김하늘, 경영지원팀\n\n 이도윤\t인사팀 \n박서연')) === JSON.stringify([{ name: '김하늘', dept: '경영지원팀' }, { name: '이도윤', dept: '인사팀' }, { name: '박서연', dept: '' }]));
ok('명단 글 쓰기', targetsToText([{ name: 'A', dept: 'B' }, { name: 'C', dept: '' }]) === 'A, B\nC');
const same = [{ id: 1, name: '홍 길동', dept: '가' }, { id: 2, name: '홍길동', dept: '나' }, { id: 3, name: '김철수', dept: '' }];
ok('같은 이름 찾기', [...duplicateIds(same)].join() === '1,2');
const mt = matchTargets([{ name: '홍길동', dept: '나' }, { name: '홍길동', dept: '가' }], same);
ok('같은 이름은 소속으로 맞춤', mt.missing.length === 0 && mt.extra.length === 1 && mt.extra[0].id === 3, mt);
ok('문항 다듬기', JSON.stringify(cleanQuestion({ id: 'a', type: 'single', title: ' 가 ', options: ['x', ' x ', '', 'y'], other: 1 }).options) === '["x","y"]');
ok('모르는 방식은 짧은 글로', cleanQuestion({ id: 'a', type: 'zzz', title: 't' }).type === 'text');
ok('기타 가르기', splitOther({ options: ['가'], other: true }, '기타: 나') === '나' && splitOther({ options: ['기타: 나'], other: true }, '기타: 나') === null);

// 관리 기능
r = await demoCall('admin_save', { p_survey: { title: '', questions: [] } });
ok('제목 없으면 거절', r.error === 'title_required');
r = await demoCall('admin_save', { p_survey: { title: '익명 설문', identity: 'anonymous', ask_dept: false, questions: [cleanQuestion({ id: 'a', type: 'text', title: '한마디', required: true })], targets: [] } });
ok('새 설문', r.ok && r.id.length === 10, r);
const anonId = r.id;
r = await demoCall('survey_submit', { p_id: anonId, p_client_key: key, p_name: '적어도 지움', p_dept: '지움', p_answers: { a: '안녕하세요' } });
d = await demoCall('admin_detail', { p_id: anonId });
ok('익명은 이름을 남기지 않음', r.ok && d.responses[0].name === '' && d.responses[0].dept === '', d.responses[0]);
await demoCall('admin_set_status', { p_id: anonId, p_status: 'closed' });
r = await demoCall('survey_submit', { p_id: anonId, p_client_key: 'x'.repeat(20), p_name: '', p_dept: '', p_answers: { a: '늦음' } });
ok('마감 뒤 거절', r.error === 'closed', r);
r = await demoCall('survey_get', { p_id: anonId });
ok('마감 설문은 문항을 주지 않음', r.ok && r.survey.state === 'closed' && r.survey.questions === undefined, r);
r = await demoCall('admin_delete_response', { p_response_id: d.responses[0].id });
ok('응답 지우기', r.ok);
r = await demoCall('admin_delete_survey', { p_id: anonId });
ok('설문 지우기', r.ok && (await demoCall('admin_list', {})).surveys.length === 1);

// 엑셀
d = await demoCall('admin_detail', { p_id: DEMO_ID });
const sheets = buildSheets(d.survey, d.responses);
ok('시트 3장', sheets.map((s) => s.name).join() === '응답,집계,미응답자', sheets.map((s) => s.name));
ok('응답 시트 줄 수', sheets[0].rows.length === 11 && sheets[0].rows[0].length === 9, [sheets[0].rows.length, sheets[0].rows[0].length]);
const bytes = buildWorkbook(d.survey, d.responses);
ok('엑셀 바이트', bytes instanceof Uint8Array && bytes.length > 2000 && bytes[0] === 0x50 && bytes[1] === 0x4b, bytes.length);
ok('파일 이름', /^설문결과_2027년_상반기_사내_교육_수요_조사_\d{8}\.xlsx$/.test(fileName(d.survey)), fileName(d.survey));
if (process.argv[2]) writeFileSync(process.argv[2], bytes);

console.log(`${pass} 통과, ${failCount} 실패`);
process.exit(failCount ? 1 : 0);
