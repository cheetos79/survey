// 모든 설문을 엑셀 파일 하나로 묶는다. 첫 시트는 설문 목록, 그 뒤로 설문마다 응답 시트 한 장.
import { makeXlsx } from './xlsx.js';
import { buildSheets } from './export.js';
import { fmtDateTime } from './util.js';

const HEAD = { bold: true, fill: '1F3A5F', color: 'FFFFFF', align: 'center', border: 'thin', wrap: true };
const CELL = { border: 'thin', wrap: true };
const MID = { border: 'thin', align: 'center' };

// 엑셀 시트 이름 규칙: 31자까지, []:*?/\ 는 못 쓰고, 작은따옴표로 시작하거나 끝날 수 없다.
// 앞에 번호를 붙이므로 제목이 같아도 이름이 겹치지 않는다.
export function sheetName(no, title) {
  const clean = String(title || '').replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim();
  return `${no}. ${clean}`.slice(0, 31).replace(/['\s]+$/, '');
}

// items: [{ survey, responses }]  linkOf(id): 응답 링크
export function buildAllSheets(items, linkOf) {
  const head = ['번호', '설문 제목', '상태', '이름 받기', '문항 수', '응답 수', '대상 수', '마감', '만든 때', '응답 링크'];
  const rows = [head.map((v) => ({ v, s: HEAD }))];
  items.forEach(({ survey, responses }, i) => {
    rows.push([
      { v: i + 1, s: MID },
      { v: survey.title, s: CELL },
      { v: survey.open ? '받는 중' : '마감', s: MID },
      { v: survey.identity === 'anonymous' ? '익명' : '실명', s: MID },
      { v: (survey.questions || []).length, s: MID },
      { v: responses.length, s: MID },
      { v: (survey.targets || []).length || '', s: MID },
      { v: fmtDateTime(survey.deadline), s: MID },
      { v: fmtDateTime(survey.created_at), s: MID },
      { v: linkOf(survey.id), s: CELL },
    ]);
  });
  const list = { name: '설문 목록', cols: [6, 40, 9, 10, 9, 9, 9, 17, 17, 52], rows, freeze: { rows: 1 }, filter: true, titles: true };
  return [list, ...items.map(({ survey, responses }, i) => ({ ...buildSheets(survey, responses)[0], name: sheetName(i + 1, survey.title) }))];
}

export function buildAllWorkbook(items, linkOf) {
  return makeXlsx(buildAllSheets(items, linkOf));
}

export function allFileName(now = new Date()) {
  return `설문전체_${fmtDateTime(now).slice(0, 10).replace(/-/g, '')}.xlsx`;
}
