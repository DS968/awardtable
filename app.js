'use strict';
/* ===== 상수 ===== */
const WD = '일월화수목금토';
const LV_ORDER = ['초', '중', '고', '특'];
const LV_COLOR = { 초: '#4f46e5', 중: '#0d9488', 고: '#f59e0b', 특: '#ec4899' };
const LV_NAME = { 초: '초등학교', 중: '중학교', 고: '고등학교', 특: '특수학교' };
const GRADE_OF = { 초: 6, 중: 3, 고: 3 };
const BIRTH_OF = { 초: 2014, 중: 2011, 고: 2008 };
const RANGE = [new Date(Date.UTC(2026, 11, 1)), new Date(Date.UTC(2027, 2, 31))]; // 졸업 시기
const FIELDS = [
  ['region', '지역(시/군)'], ['level', '학교급'], ['school', '학교명'], ['grade', '학년'], ['name', '성명'],
  ['gender', '성별'], ['birth', '생년월일'], ['when', '졸업식 일시'], ['place', '졸업식 장소'], ['merit', '공적개요'],
];
const FIELD_LABEL = Object.fromEntries(FIELDS);
const PLACEHOLDER = /[OoＯ○◯0０Xx×△□ㅇ]{2,}/;

/* ===== 상태 ===== */
let files = [];   // 접수 파일
let rows = [];    // 취합된 행
let seq = 0;

/* ===== 유틸 ===== */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = s => String(s ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
const pad = n => String(n).padStart(2, '0');
const lvOf = lv => !lv ? '' : lv.startsWith('특') ? '특' : lv[0];
const innerLv = lv => { const m = /특\s*\(\s*([초중고])/.exec(lv || ''); return m ? m[1] : lvOf(lv); };

function cellText(cell) {
  let v = cell.value;
  if (v == null) return '';
  if (v instanceof Date) {
    const t = `${v.getUTCFullYear()}.${pad(v.getUTCMonth() + 1)}.${pad(v.getUTCDate())}`;
    return (v.getUTCHours() || v.getUTCMinutes()) ? `${t} ${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}` : t;
  }
  if (typeof v === 'object') {
    if (v.richText) return clean(v.richText.map(r => r.text).join(''));
    if ('result' in v) v = v.result;
    else if ('text' in v) v = v.text;
    else return '';
    if (v instanceof Date) return cellText({ value: v });
  }
  return clean(v);
}

/* ===== 날짜 처리 ===== */
const wdName = (y, m, d) => WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
function validYMD(y, m, d) { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; }

function parseWhen(s) {
  s = clean(s);
  const m = /(\d{4})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})\s*[.일]?/.exec(s);
  if (!m) return { ok: false };
  const y = +m[1], mo = +m[2], d = +m[3];
  let rest = s.slice(m.index + m[0].length);
  let wd = null;
  const w = /[(（\[]\s*([월화수목금토일])(?:요일)?\s*[)）\]]/.exec(rest);
  if (w) { wd = w[1]; rest = rest.replace(w[0], ' '); }
  let hh = null, mi = null;
  let t = /(\d{1,2})\s*:\s*(\d{2})/.exec(rest);
  if (t) { hh = +t[1]; mi = +t[2]; }
  else if ((t = /(오전|오후)?\s*(\d{1,2})\s*시\s*(\d{1,2})?/.exec(rest))) {
    hh = +t[2]; mi = t[3] ? +t[3] : 0; if (t[1] === '오후' && hh < 12) hh += 12;
  }
  return { ok: validYMD(y, mo, d), y, m: mo, d, wd, hh, mi };
}
function formatWhen(p, wd) {
  const w = wd === undefined ? p.wd : wd;
  let s = `${p.y}. ${p.m}. ${p.d}.`;
  if (w) s += `(${w})`;
  if (p.hh != null) s += ` ${pad(p.hh)}:${pad(p.mi || 0)}`;
  return s;
}
function normBirth(s) {
  const m = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(clean(s));
  if (!m) return clean(s);
  return `${m[1]}.${pad(+m[2])}.${pad(+m[3])}`;
}
function normField(k, v) {
  v = clean(v);
  if (k === 'region') return v.length >= 3 ? v.replace(/[군시]$/, '') : v;
  if (k === 'gender') return /^(남|남자|M|male)$/i.test(v) ? '남' : /^(여|여자|F|female)$/i.test(v) ? '여' : v;
  if (k === 'birth') return normBirth(v);
  if (k === 'grade') return v.replace(/학년$/, '');
  if (k === 'when') { const p = parseWhen(v); return p.ok ? formatWhen(p) : v; }
  return v;
}

/* ===== 파일 읽기 ===== */
function schoolFromFileName(n) {
  const m = /\(첨부\)\s*([^)]+)\)/.exec(n);
  return m ? clean(m[1]) : '';
}
const schoolStem = s => s.replace(/(초등학교|중학교|고등학교|특수학교|학교|초|중|고)$/, '');

function sheetMeta(ws) {
  const title = cellText(ws.getCell('A1'));
  const m = /\(\s*(교육감|교육장)\s*[_\s-]*([^)]*)\)/.exec(title);
  const word = (m ? m[2] : '') + ' ' + ws.name;
  let lv = /특수/.test(word) ? '특' : /초/.test(word) ? '초' : /중/.test(word) ? '중' : /고/.test(word) ? '고' : '';
  return { title, kind: m ? m[1] : (/교육장/.test(ws.name) ? '교육장' : '교육감'), lv };
}
function mapColumns(ws) {
  const maxR = Math.min(ws.rowCount, 10);
  for (let r = 1; r <= maxR; r++) {
    const row = ws.getRow(r);
    let found = false;
    for (let c = 1; c <= 20; c++) if (clean(cellText(row.getCell(c))).replace(/\s/g, '') === '연번') found = true;
    if (!found) continue;
    const col = {};
    for (let c = 1; c <= 20; c++) {
      const t = cellText(row.getCell(c)).replace(/\s/g, '');
      if (!t) continue;
      if (t.startsWith('지역') && !col.region) col.region = c;
      else if (t === '학교급' && !col.level) col.level = c;
      else if (t === '학교명' && !col.school) col.school = c;
      else if (t === '학년' && !col.grade) col.grade = c;
      else if (t === '성명' && !col.name) col.name = c;
      else if (t === '성별' && !col.gender) col.gender = c;
      else if (t === '생년월일' && !col.birth) col.birth = c;
      else if (t.startsWith('졸업식') && !col.when) col.when = c;
      else if (t.startsWith('공적') && !col.merit) col.merit = c;
    }
    const sub = ws.getRow(r + 1);
    for (let c = 1; c <= 20; c++) {
      const t = cellText(sub.getCell(c)).replace(/\s/g, '');
      if (t === '일시') col.when = c; else if (t === '장소') col.place = c;
    }
    if (col.when && !col.place) col.place = col.when + 1;
    const need = ['region', 'level', 'school', 'grade', 'name', 'gender', 'birth', 'when', 'place', 'merit'];
    const missing = need.filter(k => !col[k]);
    return { col, missing, start: r + 2 };
  }
  return null;
}

async function ingest(file) {
  const rec = { id: ++seq, name: file.name, size: file.size, school: schoolFromFileName(file.name), sheets: [], taken: 0, excluded: 0, status: 'ok', note: '' };
  let wb;
  try {
    wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
  } catch (e) { rec.status = 'bad'; rec.note = '엑셀 파일을 열 수 없습니다'; return rec; }

  for (const ws of wb.worksheets) {
    if (ws.state && ws.state !== 'visible') continue;
    const meta = sheetMeta(ws);
    const mc = mapColumns(ws);
    const sh = { name: ws.name, kind: meta.kind, lv: meta.lv, taken: 0, excluded: 0, note: '' };
    rec.sheets.push(sh);
    if (!mc) { sh.note = '양식 인식 불가'; continue; }
    if (mc.missing.length) sh.note = '누락된 열: ' + mc.missing.map(k => FIELD_LABEL[k]).join(', ');
    const isExSheet = /예시/.test(ws.name) || /예시/.test(meta.title);
    const last = Math.min(ws.rowCount, 3000);
    for (let r = mc.start; r <= last; r++) {
      const row = ws.getRow(r);
      const f = {};
      for (const [k] of FIELDS) f[k] = mc.col[k] ? cellText(row.getCell(mc.col[k])) : '';
      if (!Object.values(f).some(v => v)) continue;
      if (isExSheet || PLACEHOLDER.test(f.school)) { sh.excluded++; rec.excluded++; continue; }
      const raw = { ...f };
      for (const [k] of FIELDS) f[k] = normField(k, f[k]);
      rows.push({ id: ++seq, fileId: rec.id, file: rec.name, fileSchool: rec.school, sheet: ws.name, sheetLv: meta.lv, kind: meta.kind, f, raw, issues: [] });
      sh.taken++; rec.taken++;
    }
  }
  if (rec.sheets.every(s => s.note === '양식 인식 불가')) { rec.status = 'bad'; rec.note = '취합 양식을 찾지 못했습니다'; }
  return rec;
}

/* ===== 검증 ===== */
function validateRow(r) {
  const f = r.f, out = [];
  const add = (sev, field, msg, fixes = []) => out.push({ sev, field, msg, fixes });
  for (const [k, l] of FIELDS) if (!f[k]) add('error', k, `${l} 누락`);

  if (f.gender && !['남', '여'].includes(f.gender)) add('error', 'gender', `성별 '${f.gender}' 확인 필요 (남/여)`);

  const lv = lvOf(f.level), inner = innerLv(f.level);
  if (f.level && !/^(초|중|고|특(\s*\((초|중|고)\))?)$/.test(f.level)) add('warn', 'level', `학교급 '${f.level}' 표기 확인 (초/중/고/특)`);
  if (f.school) {
    const s = f.school;
    const impl = /특수/.test(s) ? '특' : /(초등학교|초)$/.test(s) ? '초' : /(중학교|중)$/.test(s) ? '중' : /(고등학교|고)$/.test(s) ? '고' : '';
    if (impl && lv && impl !== lv) add('warn', 'level', `학교급(${f.level})과 학교명(${s})이 맞지 않습니다`);
    if (!/학교$/.test(s)) {
      const full = r.fileSchool && /학교$/.test(r.fileSchool) && r.fileSchool.startsWith(schoolStem(s)) && schoolStem(s).length >= 2 ? r.fileSchool : '';
      add('warn', 'school', `학교명 '${s}'이(가) 정식 명칭이 아닙니다` + (full ? ` → '${full}'` : ''), full ? [{ label: `'${full}'(으)로 수정`, field: 'school', value: full }] : []);
    } else if (r.fileSchool && /학교$/.test(r.fileSchool) && s !== r.fileSchool) {
      add('warn', 'school', `학교명이 제출 파일의 학교(${r.fileSchool})와 다릅니다`, [{ label: `'${r.fileSchool}'(으)로 수정`, field: 'school', value: r.fileSchool }]);
    }
  }
  if (lv && r.sheetLv && lv !== r.sheetLv) add('warn', 'level', `‘${r.sheet}’ 시트에 학교급 ‘${f.level}’ 자료가 입력되어 있습니다`);

  if (f.grade) {
    const exp = GRADE_OF[inner];
    if (!/^\d+$/.test(f.grade)) add('warn', 'grade', `학년 '${f.grade}' 숫자로 입력`);
    else if (exp && +f.grade !== exp) add('warn', 'grade', `졸업 학년은 ${exp}학년인데 ${f.grade}학년으로 기재`);
  }

  if (f.birth) {
    const m = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(f.birth);
    if (!m || !validYMD(+m[1], +m[2], +m[3])) add('error', 'birth', `생년월일 '${f.birth}' 형식·날짜 확인`);
    else if (BIRTH_OF[inner] && +m[1] !== BIRTH_OF[inner]) add('warn', 'birth', `${f.level}(${f.grade}학년) 졸업생은 통상 ${BIRTH_OF[inner]}년생입니다`);
  }

  if (f.when) {
    const p = parseWhen(f.when);
    if (!p.ok) add('error', 'when', `졸업식 일시 '${f.when}'을(를) 날짜로 읽을 수 없습니다`);
    else {
      const real = wdName(p.y, p.m, p.d);
      const fixes = [];
      if (p.wd == null) add('warn', 'when', `요일이 없습니다 (${p.y}. ${p.m}. ${p.d}.은 ${real}요일)`, [{ label: `(${real}) 추가`, field: 'when', value: formatWhen(p, real), kind: 'wd' }]);
      else if (p.wd !== real) {
        fixes.push({ label: `요일을 (${real})로 수정`, field: 'when', value: formatWhen(p, real), kind: 'wd' });
        let hint = '';
        for (const dy of [1, -1]) {
          const y2 = p.y + dy;
          if (validYMD(y2, p.m, p.d) && wdName(y2, p.m, p.d) === p.wd) {
            const dt = new Date(Date.UTC(y2, p.m - 1, p.d));
            if (dt >= RANGE[0] && dt <= RANGE[1]) {
              hint = ` / ${y2}년이면 ${p.wd}요일 → 연도 오기 가능성`;
              fixes.push({ label: `연도를 ${y2}년으로 수정`, field: 'when', value: formatWhen({ ...p, y: y2 }) });
            }
          }
        }
        add('error', 'when', `요일 불일치: ${p.y}. ${p.m}. ${p.d}.은 ${real}요일인데 (${p.wd})로 기재${hint}`, fixes);
      }
      if (p.hh == null) add('warn', 'when', '졸업식 시간이 없습니다');
      const dt = new Date(Date.UTC(p.y, p.m - 1, p.d));
      if (dt < RANGE[0] || dt > RANGE[1]) add('warn', 'when', `졸업식 날짜가 통상 졸업 시기(2026.12~2027.3)를 벗어났습니다 (${p.y}. ${p.m}. ${p.d}.)`);
      else if ([0, 6].includes(dt.getUTCDay())) add('warn', 'when', `졸업식이 ${real}요일입니다`);
    }
  }

  if (f.merit) {
    const n = [...f.merit].length;
    if (n < 50 || n > 100) add('warn', 'merit', `공적개요 ${n}자 (권장 50~100자)`);
  }
  return out;
}
function revalidate() {
  const seen = new Map();
  for (const r of rows) {
    r.issues = validateRow(r);
    const key = [r.f.school, r.f.name, r.f.birth].join('|');
    if (r.f.name && seen.has(key)) r.issues.push({ sev: 'error', field: 'name', msg: `중복 추천 (${seen.get(key)}과(와) 동일 인물)`, fixes: [] });
    else if (r.f.name) seen.set(key, r.file.replace(/^\(.*?\)\s*/, '').slice(0, 20));
  }
  for (const fl of files) {
    const mine = rows.filter(r => r.fileId === fl.id);
    fl.err = mine.filter(r => r.issues.some(i => i.sev === 'error')).length;
    fl.warn = mine.filter(r => !r.issues.some(i => i.sev === 'error') && r.issues.some(i => i.sev === 'warn')).length;
    if (fl.status === 'bad') continue;
    fl.status = fl.err ? 'err' : fl.warn ? 'warn' : fl.taken ? 'ok' : 'empty';
  }
}

/* ===== 렌더링 ===== */
const STATUS = {
  ok: ['ok', '이상 없음'], warn: ['warn', '확인 필요'], err: ['err', '오류 있음'],
  empty: ['mute', '제출 내용 없음'], bad: ['err', '양식 오류'],
};
const sevLabel = { error: '오류', warn: '주의', info: '참고' };
const sevClass = { error: 'err', warn: 'warn', info: 'info' };
const sortRows = () => rows.sort((a, b) =>
  LV_ORDER.indexOf(lvOf(a.f.level)) - LV_ORDER.indexOf(lvOf(b.f.level)) ||
  a.f.region.localeCompare(b.f.region, 'ko') || a.f.school.localeCompare(b.f.school, 'ko') || a.f.name.localeCompare(b.f.name, 'ko'));
const allIssues = () => rows.flatMap(r => r.issues.map(i => ({ ...i, r })));

function render() {
  sortRows(); revalidate();
  const iss = allIssues();
  const nErr = iss.filter(i => i.sev === 'error').length, nWarn = iss.filter(i => i.sev === 'warn').length;
  const exTotal = files.reduce((a, f) => a + f.excluded, 0);
  $('#results').classList.add('on');
  $('#tbSub').textContent = `파일 ${files.length}개 · 취합 ${rows.length}명 · 예시 ${exTotal}건 제외`;

  $('#stats').innerHTML = [
    ['업로드 파일', files.length, '개', ''],
    ['취합된 추천자', rows.length, '명', 'g'],
    ['제외한 예시', exTotal, '건', ''],
    ['오류', nErr, '건', nErr ? 'e' : ''],
    ['주의', nWarn, '건', nWarn ? 'w' : ''],
  ].map(([k, v, u, c]) => `<div class="card stat ${c}"><div class="k">${k}</div><div class="v">${v}<span style="font-size:15px;font-weight:600;color:var(--ink3);margin-left:3px">${u}</span></div></div>`).join('');

  const cnt = Object.fromEntries(LV_ORDER.map(l => [l, rows.filter(r => lvOf(r.f.level) === l).length]));
  const tot = rows.length || 1;
  $('#dist').innerHTML = `<h4>학교급별 추천자 분포</h4><div class="bar">${LV_ORDER.map(l => `<span style="width:${cnt[l] / tot * 100}%;background:${LV_COLOR[l]}"></span>`).join('')}</div>
    <div class="legend">${LV_ORDER.map(l => `<span><i style="background:${LV_COLOR[l]}"></i>${LV_NAME[l]} <b>${cnt[l]}</b>명</span>`).join('')}</div>`;

  $('#n1').textContent = files.length; $('#n2').textContent = nErr + nWarn; $('#n3').textContent = rows.length;
  $('#n2').className = nErr ? 'red' : '';
  $('#btnFixWd').hidden = !iss.some(i => i.fixes.some(x => x.kind === 'wd'));
  renderFiles(); renderIssues(); renderRows();
}

function renderFiles() {
  $('#p1').innerHTML = `<div class="tablewrap"><table><thead><tr><th>제출 학교</th><th>파일</th><th>시트</th><th class="num">취합</th><th class="num">예시 제외</th><th class="num">오류</th><th class="num">주의</th><th>상태</th></tr></thead><tbody>${
    files.map(f => {
      const [c, t] = STATUS[f.status];
      const lvs = [...new Set(rows.filter(r => r.fileId === f.id).map(r => lvOf(r.f.level)))].map(l => `<span class="lv" style="background:${LV_COLOR[l] || '#94a3b8'}">${l || '?'}</span>`).join(' ');
      const sheetsTxt = f.sheets.filter(s => s.taken).map(s => `${esc(s.name)} ${s.taken}명`).join(', ') || (f.note || '작성된 시트 없음');
      return `<tr><td class="nw"><div class="fname">${esc(f.school || '(학교명 미확인)')}</div><div>${lvs}</div></td>
      <td><div class="fsub">${esc(f.name)}</div></td><td style="min-width:150px;color:var(--ink2);font-size:13px">${sheetsTxt}${f.sheets.some(s => s.note) ? `<div class="msg-warn" style="font-size:12px">${esc(f.sheets.filter(s => s.note).map(s => s.name + ': ' + s.note).join(' / '))}</div>` : ''}</td>
      <td class="num"><b>${f.taken}</b></td><td class="num">${f.excluded || '-'}</td>
      <td class="num">${f.err ? `<span class="msg-err">${f.err}</span>` : '-'}</td><td class="num">${f.warn ? `<span class="msg-warn">${f.warn}</span>` : '-'}</td>
      <td><span class="badge ${c}">${t}</span>${f.status === 'empty' && f.excluded ? `<div class="fsub">예시 자료만 있음</div>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

let issFilter = 'all';
function renderIssues() {
  const iss = allIssues().filter(i => i.sev !== 'info' || true);
  const c = s => iss.filter(i => i.sev === s).length;
  const list = iss.filter(i => issFilter === 'all' || i.sev === issFilter).sort((a, b) => (a.sev === 'error' ? 0 : 1) - (b.sev === 'error' ? 0 : 1));
  const chip = (k, l, n) => `<button class="chip ${issFilter === k ? 'on' : ''}" data-f="${k}">${l} ${n}</button>`;
  $('#p2').innerHTML = `<div class="chips">${chip('all', '전체', iss.length)}${chip('error', '오류', c('error'))}${chip('warn', '주의', c('warn'))}</div>
  <div class="hint">‘수정’ 버튼을 누르면 해당 값이 즉시 고쳐지며, 최종 엑셀에도 반영됩니다. 직접 고치려면 ‘취합 명단’ 탭에서 셀을 클릭해 수정하세요.</div>
  ${list.length ? `<div class="tablewrap"><table><thead><tr><th>구분</th><th>학교</th><th>성명</th><th>항목</th><th>내용</th><th>빠른 수정</th></tr></thead><tbody>${list.map(i => `<tr>
    <td><span class="badge ${sevClass[i.sev]}">${sevLabel[i.sev]}</span></td><td class="nw">${esc(i.r.f.school)}</td><td class="nw">${esc(i.r.f.name)}</td>
    <td class="nw">${esc(FIELD_LABEL[i.field] || '')}</td><td>${esc(i.msg)}</td>
    <td><div class="fixes">${i.fixes.map((x, k) => `<button class="btn sm fix" data-r="${i.r.id}" data-f="${x.field}" data-v="${esc(x.value)}">${esc(x.label)}</button>`).join('')}</div></td></tr>`).join('')}</tbody></table></div>`
    : `<div class="empty">🎉 표시할 검증 항목이 없습니다</div>`}`;
}

function renderRows() {
  const cols = [['region', 'nw'], ['level', 'nw'], ['school', 'nw'], ['grade', 'nw'], ['name', 'nw'], ['gender', 'nw'], ['birth', 'nw'], ['when', 'nw'], ['place', 'nw'], ['merit', 'merit']];
  $('#p3').innerHTML = `<div class="hint">셀을 클릭하면 직접 수정할 수 있으며, 수정 즉시 다시 검증됩니다. <span class="badge err">빨강</span> 오류 · <span class="badge warn">노랑</span> 주의</div>
  <div class="tablewrap"><table><thead><tr><th class="num">연번</th><th>구분</th>${cols.map(([k]) => `<th>${FIELD_LABEL[k]}</th>`).join('')}<th>출처</th></tr></thead><tbody>${
    rows.map((r, n) => `<tr data-r="${r.id}"><td class="num">${n + 1}</td><td class="nw">${r.kind}</td>${cols.map(([k, cls]) => {
      const is = r.issues.filter(i => i.field === k);
      const sev = is.some(i => i.sev === 'error') ? 'c-err' : is.length ? 'c-warn' : '';
      return `<td class="${cls} ${sev}" contenteditable="plaintext-only" spellcheck="false" data-k="${k}" ${is.length ? `title="${esc(is.map(i => i.msg).join('\n'))}"` : ''}>${esc(r.f[k])}</td>`;
    }).join('')}<td class="fsub">${esc(r.file.replace(/^\(([^)]*?\s)?/, '(').slice(0, 40))}</td></tr>`).join('')}</tbody></table></div>`;
}

/* ===== 이벤트 ===== */
const drop = $('#drop'), input = $('#file');
drop.addEventListener('click', () => input.click());
['dragenter', 'dragover'].forEach(e => drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(e => drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', ev => handle([...ev.dataTransfer.files]));
input.addEventListener('change', () => { handle([...input.files]); input.value = ''; });

async function handle(list) {
  list = list.filter(f => /\.xls[xm]$/i.test(f.name) && !f.name.startsWith('~$'));
  if (!list.length) { alert('.xlsx 엑셀 파일만 올릴 수 있습니다.'); return; }
  $('#busy').classList.add('on');
  for (const f of list) {
    if (files.some(x => x.name === f.name && x.size === f.size)) continue;
    const rec = await ingest(f);
    files.push(rec);
  }
  files.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  $('#busy').classList.remove('on');
  render();
  $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
window.__handle = handle;

$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('.tab'); if (!b) return;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t === b));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === b.dataset.p));
});
$('#p2').addEventListener('click', e => {
  const c = e.target.closest('.chip');
  if (c) { issFilter = c.dataset.f; renderIssues(); return; }
  const b = e.target.closest('.fix');
  if (b) applyFix(+b.dataset.r, b.dataset.f, b.dataset.v);
});
$('#p3').addEventListener('focusout', e => {
  const td = e.target.closest('td[data-k]'); if (!td) return;
  const id = +td.parentElement.dataset.r, k = td.dataset.k, r = rows.find(x => x.id === id);
  const v = normField(k, td.textContent);
  if (!r || v === r.f[k]) { if (r) td.textContent = r.f[k]; return; }
  r.f[k] = v; render();
});
$('#p3').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('td[data-k]')) { e.preventDefault(); e.target.blur(); } });
function applyFix(id, field, value) {
  const r = rows.find(x => x.id === id); if (!r) return;
  r.f[field] = value; render();
}
$('#btnFixWd').addEventListener('click', () => {
  let n = 0;
  for (const r of rows) {
    const fx = r.issues.flatMap(i => i.fixes).find(x => x.kind === 'wd');
    if (fx) { r.f[fx.field] = fx.value; n++; }
  }
  render();
});
$('#btnReset').addEventListener('click', () => {
  if (!confirm('업로드한 내용을 모두 지우고 처음부터 다시 시작할까요?')) return;
  files = []; rows = []; $('#results').classList.remove('on'); window.scrollTo({ top: 0, behavior: 'smooth' });
});

/* ===== 엑셀 내보내기 ===== */
const FILL = { error: 'FFFDE2E2', warn: 'FFFFF1C9' };
const thin = { style: 'thin', color: { argb: 'FFD9DCE8' } };
const BORDER = { top: thin, left: thin, bottom: thin, right: thin };
function styleHeader(ws, row) {
  ws.getRow(row).eachCell(c => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: '맑은 고딕' };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3730A3' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = BORDER;
  });
  ws.getRow(row).height = 26;
}
async function download() {
  revalidate();
  const wb = new ExcelJS.Workbook();
  wb.creator = '졸업생 표창 대상자 취합기'; wb.created = new Date();
  const base = { font: { name: '맑은 고딕', size: 10 }, border: BORDER, alignment: { vertical: 'middle', wrapText: true } };

  const ws = wb.addWorksheet('취합명단', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    ['연번', 6], ['표창구분', 9], ['지역(시/군)', 11], ['학교급', 8], ['학교명', 20], ['학년', 6], ['성명', 12], ['성별', 6], ['생년월일', 12],
    ['졸업식 일시', 24], ['졸업식 장소', 18], ['공적개요', 70], ['출처 파일', 36], ['검증 결과', 46],
  ].map(([header, width]) => ({ header, width }));
  styleHeader(ws, 1);
  const keys = ['region', 'level', 'school', 'grade', 'name', 'gender', 'birth', 'when', 'place', 'merit'];
  const colOf = { region: 3, level: 4, school: 5, grade: 6, name: 7, gender: 8, birth: 9, when: 10, place: 11, merit: 12 };
  rows.forEach((r, i) => {
    const probs = r.issues.filter(x => x.sev !== 'info');
    const row = ws.addRow([i + 1, r.kind, ...keys.map(k => k === 'grade' && /^\d+$/.test(r.f[k]) ? +r.f[k] : r.f[k]), r.file, probs.map(x => `[${sevLabel[x.sev]}] ${x.msg}`).join('\n')]);
    row.eachCell(c => Object.assign(c, base));
    row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    for (const k of ['region', 'level', 'grade', 'gender', 'birth']) row.getCell(colOf[k]).alignment = { horizontal: 'center', vertical: 'middle' };
    for (const x of r.issues) {
      if (x.sev === 'info' || !colOf[x.field]) continue;
      const c = row.getCell(colOf[x.field]);
      if (!c.fill || c.fill.fgColor?.argb !== FILL.error) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[x.sev] } };
    }
    if (probs.length) row.getCell(14).font = { name: '맑은 고딕', size: 9, color: { argb: probs.some(x => x.sev === 'error') ? 'FFB91C1C' : 'FF92400E' } };
  });
  ws.autoFilter = { from: 'A1', to: 'N1' };

  const w2 = wb.addWorksheet('접수현황', { views: [{ state: 'frozen', ySplit: 1 }] });
  w2.columns = [['제출 학교', 24], ['파일명', 60], ['취합 인원', 10], ['예시 제외', 10], ['오류 인원', 10], ['주의 인원', 10], ['상태', 14]].map(([header, width]) => ({ header, width }));
  styleHeader(w2, 1);
  for (const f of files) {
    const row = w2.addRow([f.school, f.name, f.taken, f.excluded, f.err || 0, f.warn || 0, STATUS[f.status][1]]);
    row.eachCell(c => Object.assign(c, base));
    if (f.err) row.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL.error } };
    else if (f.warn) row.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL.warn } };
  }
  const tr = w2.addRow(['합계', '', files.reduce((a, f) => a + f.taken, 0), files.reduce((a, f) => a + f.excluded, 0), files.reduce((a, f) => a + (f.err || 0), 0), files.reduce((a, f) => a + (f.warn || 0), 0), '']);
  tr.eachCell(c => { Object.assign(c, base); c.font = { bold: true, name: '맑은 고딕', size: 10 }; });

  const w3 = wb.addWorksheet('검증결과', { views: [{ state: 'frozen', ySplit: 1 }] });
  w3.columns = [['구분', 8], ['학교명', 22], ['성명', 12], ['항목', 14], ['내용', 80], ['출처 파일', 40]].map(([header, width]) => ({ header, width }));
  styleHeader(w3, 1);
  for (const i of allIssues().filter(x => x.sev !== 'info').sort((a, b) => (a.sev === 'error' ? 0 : 1) - (b.sev === 'error' ? 0 : 1))) {
    const row = w3.addRow([sevLabel[i.sev], i.r.f.school, i.r.f.name, FIELD_LABEL[i.field] || '', i.msg, i.r.file]);
    row.eachCell(c => Object.assign(c, base));
    row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[i.sev] } };
  }

  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = `2026학년도 졸업생 표창 대상자 추천 명단(취합).xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
$('#btnDl').addEventListener('click', download);
