// 보고서 조각(report.js 의 reportBlocks)을 워드 파일(.docx)로 만든다. 바깥 라이브러리를 쓰지 않는다.
import { zip } from './zip.js';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const FONT = '맑은 고딕';
const TEXT_WIDTH = 11906 - 1134 * 2; // A4 너비에서 양쪽 여백을 뺀 값(1/20 포인트)

function esc(text) {
  let out = '';
  for (const ch of String(text ?? '')) {
    const n = ch.codePointAt(0);
    if (n < 32 || n === 0xfffe || n === 0xffff) continue;
    out += { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] || ch;
  }
  return out;
}

function run(text, { bold, size, color } = {}) {
  const props = `${bold ? '<w:b/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}${size ? `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` : ''}`;
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

function para(runs, { before = 0, after = 60, left = 0, hanging = 0, align, keep, pageBreak } = {}) {
  return '<w:p><w:pPr>'
    + (keep ? '<w:keepNext/>' : '')
    + (pageBreak ? '<w:pageBreakBefore/>' : '')
    + (hanging ? `<w:tabs><w:tab w:val="left" w:pos="${left}"/></w:tabs>` : '')
    + `<w:spacing w:before="${before}" w:after="${after}"/>`
    + (left || hanging ? `<w:ind w:left="${left}" w:hanging="${hanging}"/>` : '')
    + (align ? `<w:jc w:val="${align}"/>` : '')
    + `</w:pPr>${runs}</w:p>`;
}

// 번호 뒤에 탭을 넣어 둘째 줄이 글 시작 자리에 맞게 한다.
const numbered = (no, text, left, hanging, look = {}, more = {}) =>
  para(`${run(no, look)}<w:r><w:tab/></w:r>${run(text, look)}`, { left, hanging, ...more });

function table(block) {
  const total = block.widths.reduce((sum, w) => sum + w, 0);
  const widths = block.widths.map((w) => Math.round((TEXT_WIDTH * w) / total));
  const cell = (text, c, { head, keep }) => '<w:tc><w:tcPr>'
    + `<w:tcW w:w="${widths[c]}" w:type="dxa"/>`
    + (head ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : '')
    + '<w:vAlign w:val="center"/></w:tcPr>'
    + para(run(text, { bold: head, size: 19 }), { after: 0, align: head || (block.center || []).includes(c) ? 'center' : undefined, keep })
    + '</w:tc>';
  const row = (cells, look) => `<w:tr><w:trPr><w:cantSplit/>${look.head ? '<w:tblHeader/>' : ''}</w:trPr>${cells.map((text, c) => cell(text, c, look)).join('')}</w:tr>`;
  const line = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>`;
  return '<w:tbl><w:tblPr>'
    + `<w:tblW w:w="${widths.reduce((sum, w) => sum + w, 0)}" w:type="dxa"/>`
    + `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(line).join('')}</w:tblBorders>`
    + '<w:tblLayout w:type="fixed"/>'
    + '<w:tblCellMar><w:top w:w="50" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:bottom w:w="50" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar>'
    + `</w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
    + row(block.head, { head: true, keep: true })
    + block.rows.map((cells, i) => row(cells, { keep: i < block.rows.length - 1 && block.rows.length <= 12 })).join('')
    + `</w:tbl>${para('', { after: 80 })}`;
}

function blockXml(block) {
  switch (block.t) {
    case 'title': return para(run(block.text, { bold: true, size: 32 }), { after: 240, align: 'center', keep: true });
    case 'h': return numbered(block.no, block.text, block.appendix ? 700 : 400, block.appendix ? 700 : 400, { bold: true, size: 24 }, { before: block.appendix ? 0 : 240, after: 80, keep: true, pageBreak: block.appendix });
    case 'lead': return para(run(block.text, { bold: true }), { left: 400, after: 80 });
    case 'p': return block.level === 2
      ? numbered(block.no, block.text, 1200, 400)
      : numbered(block.no, block.text, 800, 400, { bold: block.bold }, { keep: block.bold });
    case 'caption': return para(run(block.text, { bold: true, size: 20 }), { before: 100, after: 60, keep: true });
    case 'table': return table(block);
    case 'note': return para(run(block.text, { size: 18, color: '595959' }), { before: 160 });
    default: return '';
  }
}

export function makeDocx(blocks, title) {
  const field = (code) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('1', { size: 17 })}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
  const document = `${XML}<w:document xmlns:w="${W}" xmlns:r="${REL}"><w:body>${blocks.map(blockXml).join('')}`
    + '<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/>'
    + '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>';
  const footer = `${XML}<w:ftr xmlns:w="${W}">${para(`${run(`${title}  `, { size: 17, color: '595959' })}${field('PAGE')}${run(' / ', { size: 17 })}${field('NUMPAGES')}`, { after: 0, align: 'center' })}</w:ftr>`;
  const styles = `${XML}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr>`
    + `<w:rFonts w:ascii="${FONT}" w:eastAsia="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR"/>`
    + '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>';

  return zip([
    {
      name: '[Content_Types].xml',
      text: `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
        + `<Override PartName="/word/document.xml" ContentType="${TYPE}.document.main+xml"/>`
        + `<Override PartName="/word/styles.xml" ContentType="${TYPE}.styles+xml"/>`
        + `<Override PartName="/word/footer1.xml" ContentType="${TYPE}.footer+xml"/></Types>`,
    },
    { name: '_rels/.rels', text: `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: 'word/document.xml', text: document },
    { name: 'word/_rels/document.xml.rels', text: `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/footer" Target="footer1.xml"/></Relationships>` },
    { name: 'word/styles.xml', text: styles },
    { name: 'word/footer1.xml', text: footer },
  ]);
}
