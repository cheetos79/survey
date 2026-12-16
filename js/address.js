// 주소 답을 다루는 계산. 저장소에는 "우편번호\n주소\n상세주소" 한 덩어리 글로 남긴다.

const line = (text) => String(text || '').replace(/\s+/g, ' ').trim();

export function joinAddress({ zip, base, detail }) {
  const parts = [line(zip), line(base), line(detail)];
  return parts.some(Boolean) ? parts.join('\n') : '';
}

// 긴 글로 받던 문항을 주소로 바꾼 경우처럼 모양이 다른 글은 모두 주소 칸에 넣는다.
export function splitAddress(value) {
  const text = typeof value === 'string' ? value : '';
  const lines = text.split('\n');
  if (lines.length > 1 && /^\d{0,5}$/.test(lines[0].trim())) {
    return { zip: lines[0].trim(), base: line(lines[1]), detail: line(lines.slice(2).join(' ')) };
  }
  return { zip: '', base: line(text), detail: '' };
}

// 화면과 표에 보이는 한 줄
export function addressText(value) {
  const { zip, base, detail } = splitAddress(value);
  return [zip ? `(${zip})` : '', [base, detail].filter(Boolean).join(', ')].filter(Boolean).join(' ');
}

// 빠진 곳이 있으면 안내 글, 없으면 빈 글. 한 칸도 적지 않았으면 빈 답으로 보고 넘어간다.
export function addressProblem(value, needDetail = false) {
  const { zip, base, detail } = splitAddress(value);
  if (!zip && !base && !detail) return '';
  if (!/^\d{5}$/.test(zip) || !base) return '우편번호 다섯 자리와 주소를 모두 넣어 주세요. "주소 찾기"를 누르면 한 번에 들어갑니다.';
  if (needDetail && !detail) return '공동주택입니다. 상세주소에 동과 호수를 적어 주세요.';
  return '';
}

// 우편번호 검색이 돌려준 값에서 쓸 주소를 고른다. 도로명이면 동 이름과 건물 이름을 괄호로 붙인다.
export function fromPostcode(data) {
  if (data.userSelectedType === 'J') return { zip: data.zonecode, base: data.jibunAddress || data.autoJibunAddress || data.address };
  const extra = [];
  if (data.bname && /[동로가]$/.test(data.bname)) extra.push(data.bname);
  if (data.buildingName && data.apartment === 'Y') extra.push(data.buildingName);
  const road = data.roadAddress || data.autoRoadAddress || data.address;
  return { zip: data.zonecode, base: road + (extra.length ? ` (${extra.join(', ')})` : '') };
}
