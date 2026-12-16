// 소속별로 나누고 견주는 계산. 화면이 없어도 돌아가므로 Node 에서 시험할 수 있다.
import { isChoice, summarize, percent } from './model.js';

const norm = (text) => String(text || '').replace(/\s+/g, '').toLowerCase();

// 응답을 소속으로 묶는다. "인사팀"과 "인사 팀"은 같은 곳으로 보고, 먼저 나온 표기를 이름으로 쓴다.
export function deptGroups(responses) {
  const map = new Map();
  for (const r of responses) {
    const key = norm(r.dept);
    if (!map.has(key)) map.set(key, { key, label: String(r.dept || '').trim() || '소속 없음', responses: [] });
    map.get(key).responses.push(r);
  }
  return [...map.values()].sort((a, b) => b.responses.length - a.responses.length || a.label.localeCompare(b.label, 'ko'));
}

export const FEW = 3; // 이보다 적은 소속은 한 사람의 답에 크게 흔들려 흐리게 보여 준다

export const comparable = (q) => isChoice(q) || q.type === 'scale';

// 문항 하나를 소속마다 견준 표.
//   choice: 칸은 그 소속에서 고른 사람의 비율(%)   scale: 칸은 점수마다의 비율, average 는 평균
export function crosstab(q, groups, responses) {
  const all = summarize(q, responses);
  const columns = all.rows.map((row) => row.label);
  const line = (label, key, list) => {
    const s = summarize(q, list);
    const counts = new Map(s.rows.map((row) => [row.label, row.count]));
    return { key, label, n: s.answered, average: s.average ?? null, cells: columns.map((name) => percent(counts.get(name) || 0, s.answered)) };
  };
  const rows = groups.map((g) => line(g.label, g.key, g.responses));
  let lowest = null;
  if (q.type === 'scale') {
    const fair = rows.filter((row) => row.n >= FEW && row.average != null).sort((a, b) => a.average - b.average);
    if (fair.length > 1 && fair[0].average < fair[1].average) lowest = fair[0].key;
  }
  return { columns, total: line('전체', null, responses), rows, lowest };
}
