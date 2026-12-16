// 화면 없이 계산과 연습 저장소, 엑셀 묶기를 점검한다.  node tools/check.mjs [엑셀을 쓸 경로]
import { writeFileSync } from 'node:fs';
import { demoCall, demoReset, DEMO_ID } from '../js/demo.js';
import { parseTargets, targetsToText, matchTargets, duplicateIds, summarize, cleanQuestion, splitOther } from '../js/model.js';
import { joinAddress, splitAddress, addressText, addressProblem, fromPostcode } from '../js/address.js';
import { buildMaterial, maskText, reportBlocks, resolveReport, unknownNumbers } from '../js/report.js';
import { makeDocx } from '../js/docx.js';
import { SAMPLE } from '../js/ai.js';
import { crosstab, deptGroups } from '../js/depts.js';
import { deadlineBadge } from '../js/ui.js';
import { buildAllSheets, buildAllWorkbook, allFileName, sheetName } from '../js/export-all.js';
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
ok('연습 설문 열림', r.ok && r.survey.state === 'open' && r.survey.questions.length === 6, r);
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
ok('설문 지우기', r.ok && (await demoCall('admin_list', {})).surveys.length === 2);

// 주소
const addr = joinAddress({ zip: '04524', base: ' 서울 중구 세종대로 110 ', detail: '3층\n안내' });
ok('주소 저장 모양', addr === '04524\n서울 중구 세종대로 110\n3층 안내', addr);
ok('주소 되돌리기', JSON.stringify(splitAddress(addr)) === JSON.stringify({ zip: '04524', base: '서울 중구 세종대로 110', detail: '3층 안내' }));
ok('쓰다 만 주소 되돌리기', splitAddress('\n서울\n').base === '서울' && splitAddress('045\n\n').zip === '045');
ok('상세주소 없는 저장본', splitAddress('04524\n서울 중구 세종대로 110').base === '서울 중구 세종대로 110');
ok('긴 글로 받은 주소', splitAddress('서울시 중구\n세종대로 110\n3층').base === '서울시 중구 세종대로 110 3층' && splitAddress('서울 중구').zip === '');
ok('한 줄 주소', addressText(addr) === '(04524) 서울 중구 세종대로 110, 3층 안내' && addressText('') === '');
ok('빈 주소는 빈 답', joinAddress({ zip: '', base: ' ', detail: '' }) === '' && addressProblem('') === '');
ok('주소 빠진 곳', addressProblem('\n서울\n') !== '' && addressProblem('04524\n\n3층') !== '' && addressProblem('0452\n서울\n') !== '' && addressProblem(addr) === '');
ok('공동주택은 동호수 필요', addressProblem('04524\n서울\n', true) !== '' && addressProblem('04524\n서울\n', false) === '');
ok('도로명 고름', fromPostcode({ userSelectedType: 'R', zonecode: '1', roadAddress: '가로 1', bname: '나동', buildingName: '다아파트', apartment: 'Y' }).base === '가로 1 (나동, 다아파트)');
ok('지번 고름', fromPostcode({ userSelectedType: 'J', zonecode: '1', jibunAddress: '나동 1', bname: '나동' }).base === '나동 1');

// 엑셀
d = await demoCall('admin_detail', { p_id: DEMO_ID });
const sheets = buildSheets(d.survey, d.responses);
ok('시트 3장', sheets.map((s) => s.name).join() === '응답,집계,미응답자', sheets.map((s) => s.name));
ok('응답 시트 줄 수', sheets[0].rows.length === 11 && sheets[0].rows[0].length === 12, [sheets[0].rows.length, sheets[0].rows[0].length]);
ok('엑셀 주소 세 칸', sheets[0].rows[0].slice(-3).map((c) => c.v.match(/\(([^)]+)\)$/)[1]).join('|') === '우편번호|주소|상세주소' && sheets[0].rows[1].slice(-3).map((c) => c.v)[0] === '04524', sheets[0].rows[0].slice(-3));
const bytes = buildWorkbook(d.survey, d.responses);
ok('엑셀 바이트', bytes instanceof Uint8Array && bytes.length > 2000 && bytes[0] === 0x50 && bytes[1] === 0x4b, bytes.length);
ok('파일 이름', /^설문결과_2027년_상반기_사내_교육_수요_조사_\d{8}\.xlsx$/.test(fileName(d.survey)), fileName(d.survey));
if (process.argv[2]) writeFileSync(process.argv[2], bytes);

// AI 보고서
demoReset();
d = await demoCall('admin_detail', { p_id: DEMO_ID });
let mat = buildMaterial(d.survey, d.responses);
ok('AI 자료에 이름이 없음', mat.usable && !d.responses.some((x) => mat.text.includes(x.name)) && !d.survey.targets.some((x) => mat.text.includes(x.name)), mat.text);
ok('AI 자료에 주소가 없음', !mat.text.includes('세종대로') && !mat.text.includes('04524'));
ok('AI 자료 숫자', mat.text.includes('응답: 9명 (대상 12명, 응답률 66.7%)') && mat.text.includes('AI·디지털: 3명 (33.3%)') && mat.text.includes('평균 3.78점'), mat.text);
ok('글 답 번호', mat.texts.size === 5 && mat.texts.get(1).q === 1 && mat.texts.get(2).q === 5, [...mat.texts]);
ok('작은 소속은 싣지 않음', !mat.text.includes('소속별\n') && !mat.text.includes('개발팀'));
ok('연락처 가림', maskText('김하늘 010-1234-5678, a.b@ds.co.kr 900101-1234567 110-123-456789 2027-01-12', ['김하늘']) === '[이름] [전화번호], [이메일] [주민번호] [번호] 2027-01-12', maskText('김하늘 010-1234-5678, a.b@ds.co.kr 900101-1234567 110-123-456789 2027-01-12', ['김하늘']));
const many = Array.from({ length: 900 }, (_, i) => ({ id: i, name: '', dept: i % 3 ? '가팀' : '나팀', answers: { a: `의견 ${i}`, b: (i % 5) + 1 } }));
const big = buildMaterial({ title: 't', identity: 'anonymous', ask_dept: true, questions: [{ id: 'a', type: 'long', title: '의견' }, { id: 'b', type: 'scale', title: '점수', max: 5 }] }, many);
ok('글 답이 많으면 고르게 줄이고 알림', big.texts.size === 400 && big.notes.some((n) => n.includes('900건')) && [...big.texts.values()].some((x) => x.text === '의견 897'), big.notes);
ok('소속별 집계', big.text.includes('가팀 600명: 평균 3점') && big.text.includes('나팀 300명: 평균 3점'));
ok('주소만 받는 설문은 분석 안 함', buildMaterial({ title: 't', identity: 'named', questions: [{ id: 'a', type: 'address', title: '주소' }] }, [{ id: 1, name: '가나다', dept: '', answers: { a: addr } }]).usable === false);
const rep = resolveReport(SAMPLE, d.survey, mat, '');
ok('견본 숫자는 모두 자료에 있음', rep.unknown.length === 0, rep.unknown);
ok('주제 건수와 인용은 실제 답에서', rep.themes.length === 3 && rep.themes.find((t) => t.title === '교육 운영 방식 개선').count === 3 && rep.themes[1].quotes[0].includes('실습 시간'), rep.themes);
ok('없는 숫자 찾기', unknownNumbers(['70%가 찬성, 9명 응답, 1,200건'], mat.text).join() === '70%,1,200건', unknownNumbers(['70%가 찬성, 9명 응답, 1,200건'], mat.text));
const twin = { texts: new Map([[1, { q: 1, text: '가' }], [2, { q: 1, text: '가' }], [3, { q: 1, text: '나' }]]), stats: [{ no: 1 }], notes: [], text: '' };
const same2 = resolveReport({ themes: [{ question_number: 1, title: 't', summary: '', answer_ids: [1, 2, 3, 3] }] }, d.survey, twin).themes[0];
ok('같은 문장은 한 번만 인용하고 건수는 그대로', same2.count === 3 && same2.quotes.join() === '가,나', same2);
const odd = resolveReport({ headline: 5, key_points: 'x', themes: [{ question_number: 1, title: 'a', answer_ids: [2, 999] }], findings: [null, { title: 't', detail: '', question_numbers: [1, 77] }], actions: [{ title: 'z', reason: '', priority: '?' }] }, d.survey, mat);
ok('엉뚱한 AI 답도 버팀', odd.themes.length === 0 && odd.findings.length === 1 && odd.findings[0].questions.join() === '1' && odd.actions[0].priority === '보통', odd);
const blocks = reportBlocks(rep, '2026-12-16 11:00');
ok('문서 조각', blocks.filter((b) => b.t === 'h').map((b) => `${b.no}${b.text}`).join('|') === '1.조사 개요|2.결론|3.주요 결과|4.글로 받은 의견|5.제안|6.유의할 점|붙임.문항별 집계', blocks.filter((b) => b.t === 'h'));
const docx = makeDocx(blocks, blocks[0].text);
ok('워드 바이트', docx[0] === 0x50 && docx[1] === 0x4b && docx.length > 5000);
if (process.argv[3]) writeFileSync(process.argv[3], docx);

// 소속별 비교
const people2 = [['인사팀', 5, ['월']], ['인사 팀', 4, ['월', '화']], ['인사팀', 3, []], ['개발팀', 1, ['화']], ['개발팀', 2, ['화']], ['개발팀', 2, ['월']], ['영업팀', 1, ['월']]]
  .map(([dept, s, m], i) => ({ id: i, dept, answers: { s, m } }));
const gs = deptGroups(people2);
ok('소속 묶기(띄어쓰기 무시)', gs.map((g) => `${g.label}${g.responses.length}`).join() === '개발팀3,인사팀3,영업팀1', gs.map((g) => g.label));
const ct = crosstab({ id: 's', type: 'scale', max: 5 }, gs, people2);
ok('소속별 평균과 가장 낮은 곳', ct.rows[1].average === 4 && ct.lowest === '개발팀' && ct.columns.length === 5, ct);
const cm = crosstab({ id: 'm', type: 'multi', options: ['월', '화'] }, gs, people2);
ok('소속별 비율은 답한 사람 기준', cm.rows[1].n === 2 && cm.rows[1].cells.join() === '100,50' && cm.total.n === 6 && cm.lowest === null, cm);
const list3 = (await demoCall('admin_list', {})).surveys.find((s) => s.id === DEMO_ID);
ok('목록의 명단 응답 수가 결과 화면과 같음', list3.matched_count === 8 && list3.response_count === 9, list3);

// 전체 내보내기
ok('시트 이름 규칙', sheetName(1, "a/b[c]:d*e?f\\g") === '1. a b c d e f g' && sheetName(12, '가'.repeat(50)).length === 31 && sheetName(3, "끝이 따옴표'") === '3. 끝이 따옴표' && sheetName(4, '') === '4.', [sheetName(1, "a/b[c]:d*e?f\\g"), sheetName(4, '')]);
await demoCall('admin_save', { p_survey: { title: '추석 선물 / 주소 [확인]', ask_dept: false, questions: [cleanQuestion({ id: 'a', type: 'address', title: '주소', required: true })] } });
const all = [];
for (const s of (await demoCall('admin_list', {})).surveys) {
  const one = await demoCall('admin_detail', { p_id: s.id });
  all.push({ survey: one.survey, responses: one.responses });
}
const allSheets = buildAllSheets(all, (id) => `https://example.test/?s=${id}`);
ok('전체 시트 구성', allSheets.length === 4 && allSheets[0].name === '설문 목록' && new Set(allSheets.map((s) => s.name)).size === 4 && allSheets[0].rows.length === 4, allSheets.map((s) => s.name));
const demoSheet = allSheets.find((s) => s.name.includes('교육 수요'));
ok('전체에도 응답이 모두 들어감', demoSheet.rows.length === 10 && allSheets[0].rows.some((r) => r[5].v === 9), demoSheet.rows.length);
ok('전체 파일 이름', /^설문전체_\d{8}\.xlsx$/.test(allFileName()), allFileName());
if (process.argv[4]) writeFileSync(process.argv[4], buildAllWorkbook(all, (id) => `https://example.test/?s=${id}`));

console.log(`${pass} 통과, ${failCount} 실패`);
process.exit(failCount ? 1 : 0);
