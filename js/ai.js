// AI 분석 서버 기능(supabase/functions/survey-report) 부르기. 연습 화면에서는 미리 써 둔 견본을 돌려준다.
import { API_URL, API_KEY } from './config.js';
import { DEMO } from './api.js';

async function post(body, limit) {
  try {
    const res = await fetch(`${API_URL}/functions/v1/survey-report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: API_KEY },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(limit),
    });
    if (!res.ok) return { ok: false, error: res.status === 504 || res.status === 546 ? 'ai_timeout' : 'server' };
    return await res.json();
  } catch (error) {
    return { ok: false, error: error && error.name === 'TimeoutError' ? 'ai_timeout' : 'network' };
  }
}

export async function aiStatus() {
  if (DEMO) return { ok: true, ready: true };
  return post({ action: 'status' }, 20000);
}

export async function aiAnalyze({ pw, surveyId, material, focus }) {
  if (DEMO) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return { ok: true, report: SAMPLE, model: '견본' };
  }
  return post({ action: 'analyze', pw, survey_id: surveyId, material, focus }, 160000);
}

// 연습 설문(demo.js)의 처음 응답 9건에 맞춰 사람이 써 둔 견본
export const SAMPLE = {
  headline: '사내 교육은 대체로 만족스럽게 받아들여졌고, 다음 교육은 AI와 디지털 분야를 먼저 찾는 응답이 가장 많았음.',
  key_points: [
    'AI·디지털을 고른 사람이 3명(33.3%)으로 가장 많고, 직무 전문과 리더십이 각각 2명(22.2%)으로 뒤를 이음.',
    '참석 가능 요일은 화요일과 목요일이 각각 4명(44.4%)으로 가장 많음.',
    '올해 교육 만족도는 평균 3.78점으로 보통보다 높음.',
  ],
  findings: [
    { title: '교육 분야는 AI와 디지털이 1순위', detail: 'AI·디지털 3명(33.3%), 직무 전문 2명(22.2%), 리더십 2명(22.2%), 외국어 1명(11.1%) 순임.', question_numbers: [1] },
    { title: '화요일과 목요일이 참석하기 좋음', detail: '화요일과 목요일은 각각 4명(44.4%), 나머지 요일은 각각 3명(33.3%)이라 차이는 크지 않음.', question_numbers: [2] },
    { title: '만족도는 양호하나 낮은 점수도 있음', detail: '4점이 4명(44.4%)으로 가장 많고, 2점을 준 사람도 1명(11.1%) 있음.', question_numbers: [3] },
  ],
  themes: [
    { question_number: 5, title: '교육 운영 방식 개선', summary: '실습 시간을 늘리고, 오전이나 온라인으로도 들을 수 있게 해 달라는 요청임.', answer_ids: [2, 3, 5] },
    { question_number: 5, title: '직무와 맞는 과정 확대', summary: '지금 과정이 실제 맡은 일과 잘 맞지 않는다는 의견임.', answer_ids: [4] },
    { question_number: 1, title: '발표와 문서 작성', summary: '선택지에 없는 분야로 발표와 문서 작성을 원함.', answer_ids: [1] },
  ],
  group_notes: [],
  actions: [
    { title: 'AI와 디지털 과정을 상반기 첫 과정으로 편성', reason: '가장 많은 사람이 고른 분야임.', priority: '높음' },
    { title: '교육 요일을 화요일이나 목요일로 정함', reason: '참석할 수 있다는 응답이 가장 많음.', priority: '보통' },
    { title: '과정마다 실습 시간을 따로 배정', reason: '실습이 부족하다는 의견이 있고, 만족도를 높이는 데 도움이 될 것으로 보임 [추정].', priority: '보통' },
  ],
  limits: ['응답자가 9명으로 적어 한두 명 차이로 순위가 바뀔 수 있음.'],
};
