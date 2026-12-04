import { SUBJECTS, RATING_VALUES } from '../src/shared/data.js';
import { WORKBOOK, CLOSING } from '../src/console/content.js';
import { SERVICE_KEY, SAVE_STUDENT_ID } from './code.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const pending = new Map();
let sequence = 0, renderSequence = 0, busy = false;
let tokens = {}, savedWorkbook = [], workbookSelection = 'TEST-1001';
worker.onmessage = ({ data }) => {
  const item = pending.get(data.id);
  if (!item) return;
  clearTimeout(item.timer); pending.delete(data.id); item.resolve(data.response);
};
worker.onerror = () => showError('실습 처리기를 시작하지 못했습니다. 페이지를 새로고침해 주세요.');

function showError(message = '') { $('error').textContent = message; $('error').hidden = !message; }
function raw(request) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('응답을 받지 못했습니다. 페이지를 새로고침해 주세요.')); }, 6000);
    pending.set(id, { resolve, timer }); worker.postMessage({ id, request });
  });
}
async function ask(scope, method, path, body, extra = {}) {
  const response = await raw({ scope, method, path, body, token: tokens[scope], ...extra });
  if (scope !== 'control' && scope !== 'part2') {
    const entry = el('div', undefined, 'request-entry');
    entry.append(el('h3', `${scope === 'workbook' ? '가상 표' : scope === 'app1' ? '1번 앱' : '2번 앱'} · ${method} ${path} · ${response.status}`));
    const visible = structuredClone(response.body);
    if (visible && typeof visible === 'object' && !Array.isArray(visible)) delete visible.token;
    entry.append(el('pre', JSON.stringify(visible, null, 2)));
    $('request-log').prepend(entry);
    while ($('request-log').children.length > 6) $('request-log').lastElementChild.remove();
  }
  return response;
}
const good = (response) => response.status >= 200 && response.status < 300;
async function act(fn) {
  if (busy) return;
  busy = true; showError();
  document.querySelectorAll('button').forEach((button) => { button.disabled = true; });
  try { await fn(); } catch (error) { showError(error.message); }
  finally { busy = false; document.querySelectorAll('button').forEach((button) => { button.disabled = false; }); }
}
function button(text, action, className = '') {
  const node = el('button', text, className); node.type = 'button';
  node.addEventListener('click', () => act(action)); return node;
}
function link(text, hash, className = 'button') { const a = el('a', text, className); a.href = hash; return a; }
function card(title) { const node = el('section', undefined, 'card'); if (title) node.append(el('h2', title)); return node; }
function heading(title, subtitle) { const box = el('div'); box.append(el('h1', title), el('p', subtitle, 'subtitle')); return box; }
function selectField(title, id, options, value) {
  const field = el('div'); const label = el('label', title); label.htmlFor = id;
  const wrap = el('div', undefined, 'select-wrap'); const select = el('select'); select.id = id;
  options.forEach(([value, text]) => { const item = el('option', text); item.value = value; select.append(item); });
  select.value = value; wrap.append(select); field.append(label, wrap); return { field, select };
}
function table(headings, rows) {
  const wrap = el('div', undefined, 'table-scroll'); const grid = el('table'); const head = el('thead'); const hr = el('tr');
  headings.forEach((title) => hr.append(el('th', title))); head.append(hr); grid.append(head);
  const body = el('tbody'); rows.forEach((cells) => { const tr = el('tr'); cells.forEach((value) => tr.append(el('td', value))); body.append(tr); });
  grid.append(body); wrap.append(grid); return wrap;
}
function editor(student) {
  const fields = el('div', undefined, 'ratings'); const selects = [];
  SUBJECTS.forEach((subject, index) => {
    const item = selectField(subject, `grade-${index}`, RATING_VALUES.map((v) => [v, v]), student.ratings[subject]);
    fields.append(item.field); selects.push(item.select);
  });
  return { fields, values: () => Object.fromEntries(SUBJECTS.map((subject, i) => [subject, selects[i].value])) };
}

async function appView(scope, route, id) {
  const view = el('div'); const label = scope === 'app1' ? '1번 앱' : '2번 앱';
  view.append(heading('학급 성적 관리', '같은 화면에서 로그인, 조회, 저장을 직접 확인해 보세요.'));
  const tabs = el('div', undefined, 'row');
  for (const app of ['app1', 'app2']) tabs.append(link(app === 'app1' ? '1번 앱' : '2번 앱', `#/${app}/${route || 'login'}${id ? '/' + id : ''}`, `button ${app === scope ? 'primary' : ''}`));
  view.append(tabs);
  const me = await ask(scope, 'GET', '/api/me');
  const session = good(me) ? me.body : null;
  const identity = el('div', undefined, 'row between');
  identity.append(el('p', `${label} · 로그인 상태: ${session ? session.loginId : '로그인 안 함'}`, 'muted'));
  if (session) identity.append(button('로그아웃', async () => { await ask(scope, 'POST', '/api/logout'); delete tokens[scope]; location.hash = `#/${scope}/login`; await render(); }));
  view.append(identity);
  const guide = el('details'); guide.append(el('summary', '발표 순서와 실습 계정'));
  guide.append(el('p', '학부모 parent01 / demo1234로 정상 조회를 먼저 해 보세요. 주소 끝 학생 번호를 TEST-1001에서 TEST-1002로 바꾸면 다른 기록을 요청합니다.'));
  guide.append(el('p', '로그아웃 → teacher / demo1234로 로그인 거절 → 담임 주소 바로 열기 순서로 확인하세요. 정상 담임 계정은 teacher / teacher1234입니다.'));
  const shortcuts = el('div', undefined, 'actions');
  shortcuts.append(link('로그인 화면 열기', `#/${scope}/login`), link('담임 주소 바로 열기', `#/${scope}/teacher`));
  guide.append(shortcuts); view.append(guide);
  if (!route || route === 'login') {
    const login = card('로그인'); login.classList.add('login-card', 'accent');
    const form = el('form');
    const userLabel = el('label', '로그인 ID'); userLabel.htmlFor = 'login-id';
    const user = el('input'); user.id = 'login-id'; user.type = 'text'; user.autocomplete = 'off'; user.maxLength = 80;
    const passLabel = el('label', '비밀번호'); passLabel.htmlFor = 'password';
    const pass = el('input'); pass.id = 'password'; pass.type = 'password'; pass.autocomplete = 'off'; pass.maxLength = 80;
    const submit = el('button', '로그인', 'primary'); submit.type = 'submit';
    const row = el('div', undefined, 'actions'); row.append(submit); form.append(userLabel, user, passLabel, pass, row);
    form.addEventListener('submit', (event) => { event.preventDefault(); act(async () => {
      const reply = await ask(scope, 'POST', '/api/login', { loginId: user.value, password: pass.value });
      if (!good(reply)) { showError(reply.body.error); return; }
      tokens[scope] = reply.body.token;
      location.hash = reply.body.role === 'teacher' ? `#/${scope}/teacher` : `#/${scope}/student/${reply.body.studentId}`;
    }); });
    login.append(form); view.append(login); return view;
  }
  if (route !== 'teacher' && route !== 'student') { view.append(el('p', '이 주소에는 화면이 없습니다. 로그인 화면으로 돌아가세요.')); return view; }
  let student;
  if (route === 'teacher') {
    const roster = await ask(scope, 'GET', '/api/roster');
    const panel = card('반 명단');
    if (!good(roster)) { panel.append(el('p', roster.body.error, 'error')); view.append(panel); return view; }
    panel.append(el('p', `${roster.body.length}명`, 'muted'));
    if (!roster.body.length) { panel.append(el('p', '남아 있는 학생 기록이 없습니다.')); view.append(panel); return view; }
    const chosen = id || roster.body[0].id;
    const field = selectField('학생 선택', 'teacher-student', roster.body.map((row) => [row.id, `${row.name} (${row.id})`]), chosen);
    field.field.className = 'student-select'; field.select.addEventListener('change', () => { location.hash = `#/${scope}/teacher/${field.select.value}`; });
    panel.append(field.field); view.append(panel);
    const all = await ask(scope, 'GET', '/api/students');
    if (!good(all)) { panel.append(el('p', all.body.error, 'error')); return view; }
    student = all.body.find((row) => row.id === chosen);
  } else {
    const reply = await ask(scope, 'GET', `/api/students/${id || 'TEST-1001'}`);
    if (!good(reply)) { view.append(el('p', reply.body.error, 'error')); return view; }
    student = reply.body;
  }
  if (!student) { view.append(el('p', '학생 기록을 찾지 못했습니다.', 'error')); return view; }
  const detail = card(route === 'teacher' ? '학생 성적표' : '내 아이 성적표');
  const meta = el('div', undefined, 'record-meta'); const name = el('div', student.id); name.prepend(el('strong', student.name));
  meta.append(name, el('p', student.className)); detail.append(meta);
  if (route === 'teacher') {
    const edit = editor(student); detail.append(edit.fields);
    const message = el('p', '', 'status'); message.setAttribute('role', 'status');
    const actions = el('div', undefined, 'actions');
    actions.append(button('성적 저장', async () => { message.textContent = ''; const r = await ask(scope, 'PUT', `/api/students/${student.id}/ratings`, { ratings: edit.values() }); if (good(r)) message.textContent = '저장되었습니다'; else showError(r.body.error); }, 'primary'));
    actions.append(button('AI 종합의견 초안 만들기', async () => { message.textContent = ''; const r = await ask(scope, 'POST', `/api/students/${student.id}/ai-draft`); if (good(r)) message.textContent = r.body.draft; else showError(r.body.error); }));
    const confirm = el('div', undefined, 'confirm'); confirm.hidden = true;
    confirm.append(el('p', `${student.name}의 앱 안 기록을 삭제할까요?`), button('삭제 실행', async () => { const r = await ask(scope, 'DELETE', `/api/students/${student.id}`); if (good(r)) { location.hash = `#/${scope}/teacher`; await render(); } else showError(r.body.error); }, 'danger'), button('취소', async () => { confirm.hidden = true; }));
    actions.append(button('학생 기록 삭제', async () => { confirm.hidden = false; }, 'danger'));
    detail.append(actions, message, confirm);
  } else detail.append(table(SUBJECTS, [SUBJECTS.map((s) => student.ratings[s])]));
  detail.append(el('h3', '담임 종합의견'), el('p', student.comment), el('p', `${student.guardianName} · ${student.guardianPhone}`, 'muted'));
  view.append(detail); return view;
}

async function workbookView() {
  const view = el('div'); view.append(heading('학급 평가 기록', '학생을 선택하고 저장한 뒤, 기록을 다시 불러와 확인하세요.'));
  const reply = await ask('workbook', 'GET', '/rows', undefined, { key: SERVICE_KEY });
  if (!good(reply)) throw new Error(reply.body.error);
  const before = savedWorkbook; savedWorkbook = reply.body.students;
  const panel = card('학생별 평가 입력'); panel.classList.add('accent');
  const choose = selectField('평가할 학생', 'workbook-student', savedWorkbook.map((s) => [s.id, `${s.name} (${s.id})`]), workbookSelection);
  choose.field.className = 'student-select'; choose.select.addEventListener('change', () => { workbookSelection = choose.select.value; act(render); });
  panel.append(choose.field);
  const selected = savedWorkbook.find((s) => s.id === workbookSelection);
  const edit = editor(selected); panel.append(edit.fields);
  const message = el('p', '', 'status'); message.setAttribute('role', 'status');
  const audit = el('div');
  const actions = el('div', undefined, 'actions');
  actions.append(button('평가 저장', async () => {
    message.textContent = '';
    const r = await ask('workbook', 'PUT', `/rows/${SAVE_STUDENT_ID}`, { ratings: edit.values() }, { key: SERVICE_KEY });
    if (!good(r)) { showError(r.body.error); return; }
    message.textContent = r.body.message;
    audit.replaceChildren(el('p', `화면에서 고른 학생: ${selected.name} (${selected.id})`), el('p', `실제 저장 대상: ${r.body.student.name} (${r.body.student.id})`, 'key-result'));
  }, 'primary'), button('저장된 성적 다시 불러오기', render));
  panel.append(actions, message); view.append(panel);
  const stored = card('저장된 학급 평가');
  stored.append(el('p', '아래 표는 요청 처리기에서 다시 읽은 값입니다. 바뀐 칸을 직전 조회와 비교해 강조합니다.', 'muted'));
  const grid = table(['학생', ...SUBJECTS], savedWorkbook.map((s) => [s.name, ...SUBJECTS.map((subject) => s.ratings[subject])]));
  grid.querySelectorAll('tbody tr').forEach((tr, i) => {
    const s = savedWorkbook[i]; tr.classList.toggle('selected', s.id === selected.id);
    SUBJECTS.forEach((subject, j) => { if (before[i] && before[i].ratings[subject] !== s.ratings[subject]) tr.children[j + 1].classList.add('changed'); });
  });
  stored.append(grid); view.append(stored);
  const inspect = el('details', undefined, 'card'); inspect.append(el('summary', '발표자 확인: 코드와 실제 요청'), audit);
  inspect.append(el('p', '학생01로 저장한 뒤 학생05로 바꿔 보세요. 아래 조회 단추는 로그인 상태 없이 가상 표에 요청합니다.'));
  const source = el('pre'); source.hidden = true;
  const sourceActions = el('div', undefined, 'actions');
  sourceActions.append(button('브라우저로 전달된 코드 보기', async () => {
    const r = await fetch('code.js', { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error('코드를 읽지 못했습니다.');
    source.textContent = await r.text(); source.hidden = false;
  }));
  inspect.append(sourceActions, source);
  const results = el('div'); results.setAttribute('aria-live', 'polite');
  const controls = el('div', undefined, 'actions');
  for (const [text, key] of [['키 없이 조회', undefined], ['다른 키로 조회', 'DEMO_ONLY_OTHER_KEY'], ['코드의 키로 조회', SERVICE_KEY]]) {
    controls.append(button(text, async () => {
      const r = await ask('workbook', 'GET', '/rows', undefined, { key });
      results.replaceChildren(el('p', `${text} · 결과 ${r.status}`, 'muted'), el('p', good(r) ? `받은 학생: ${r.body.students.length}명` : r.body.error, 'key-result'));
    }));
  }
  inspect.append(controls, results, el('p', WORKBOOK.keyLesson), el('p', WORKBOOK.saveLesson)); view.append(inspect); return view;
}

async function receivedView() {
  const view = el('div'); view.append(heading('보낸 자료의 사본', '앱에서 지운 기록이 다른 곳의 사본에서도 지워졌는지 확인해 보세요.'));
  view.append(el('p', '온라인판에서는 탭 안의 별도 가상 표·AI 수신함입니다. 실제 외부 서비스나 다른 기기로 보내지는 않습니다.', 'muted'));
  const { body } = await ask('control', 'GET', '/state');
  for (const [key, title] of [['sheet', '가상 온라인 표'], ['ai', '가상 AI 수신함']]) {
    const box = card(`${title} · ${body.receiver[key].length}건`);
    if (!body.receiver[key].length) box.append(el('p', '아직 받은 사본이 없습니다. 담임으로 로그인해 성적을 저장하거나 AI 초안을 요청해 보세요.'));
    else box.append(table(['앱', '학생', '성적'], body.receiver[key].slice(-30).reverse().map((r) => [r.app === 'app1' ? '1번 앱' : '2번 앱', `${r.payload.name} (${r.payload.id})`, SUBJECTS.map((s) => `${s} ${r.payload.ratings[s]}`).join(' · ')])));
    view.append(box);
  }
  view.append(el('p', '학생05로 저장 → AI 초안 요청 → 학생 기록 삭제 → 이 화면 재조회 순서로 확인하세요. 공개에 쓰는 학생01·02는 남겨 두세요.', 'muted'), button('사본 다시 확인', render)); return view;
}

async function revealView() {
  const view = el('div'); view.append(heading('두 앱 비교 공개', '같은 다섯 요청을 다시 보내고, 지금 돌아오는 결과를 나란히 봅니다.'));
  const { body } = await ask('control', 'GET', '/state');
  view.append(button('같은 요청으로 비교 실행', async () => { await ask('control', 'POST', '/reveal'); await render(); }, 'primary'));
  if (!body.revealed) { view.append(el('p', '성적 관리 앱을 먼저 충분히 눌러 본 뒤 실행하세요. 비교 실행도 기록을 실제로 바꿀 수 있습니다.', 'muted')); return view; }
  const box = card('방금 처리한 결과');
  box.append(table(['시도', '1번 앱', '2번 앱'], body.comparison.map((attempt) => [attempt.title, ...['app1', 'app2'].map((app) => {
    const r = attempt.results[app]; return `${r.status} · ${r.body.error || (Array.isArray(r.body) ? `${r.body.length}명 반환` : r.body.name || '처리됨')}`;
  })])));
  box.append(el('p', '1번 앱은 요청자의 역할·담당 학생을 확인하지 않고, 2번 앱은 요청 처리기에 보관된 로그인 상태로 판단합니다. 온라인판의 처리기는 브라우저 안에 있습니다.'));
  box.append(el('p', '마지막 수정 요청은 받아들여진 앱의 학생01을 모두 잘함으로 바꾸고 별도 사본도 남깁니다. 앱2 역시 담임으로 저장하면 사본이 생깁니다.', 'muted'));
  view.append(box);
  const logs = card('최근 접속 기록'); logs.append(table(['대상', '로그인한 사람', '요청', '결과'], body.logs.slice(-20).reverse().map((r) => [r.scope, r.loginId || '로그인 안 함', `${r.method} ${r.path}`, String(r.status)]))); view.append(logs);
  return view;
}

async function part2View() {
  const view = el('div'); const { body: p } = await ask('part2', 'GET', '/view');
  view.append(heading('AI와 나의 판단', `가상학생의 일지와 맥락을 차례로 읽습니다. ${p.stageNo} / ${p.stageCount} 단계`));
  const journal = card(`${p.subject}의 감정일지`); const days = el('div', undefined, 'journal');
  p.journal.forEach((item) => { const box = el('div'); box.append(el('strong', item.day), el('span', item.text)); days.append(box); }); journal.append(days); view.append(journal);
  if (p.facts) { const box = card('관찰된 사실'); const ul = el('ul'); p.facts.forEach((v) => ul.append(el('li', v))); box.append(ul); view.append(box); }
  if (p.ai) { const box = card('AI의 해석'); box.append(el('p', p.ai.text), el('p', p.ai.label, 'muted')); view.append(box); }
  const action = async (path, body) => { const r = await ask('part2', 'POST', path, body); if (good(r)) await render(); else showError(r.body.error); };
  if (p.choices) {
    const which = p.stage === 'secondChoice' ? 'second' : 'first';
    const box = card(which === 'first' ? '첫 선택' : '다시 선택');
    if (p.stage === 'firstChoice' || p.stage === 'secondChoice') {
      const controls = el('div', undefined, 'actions');
      p.choices.forEach((c) => controls.append(button(c.label, () => action('/choose', { which, choice: c.id }), (which === 'first' ? p.firstChoice : p.secondChoice)?.id === c.id ? 'chosen' : ''))); box.append(controls);
    } else if (p.firstChoice) box.append(el('p', p.firstChoice.label));
    view.append(box);
  }
  p.contexts.forEach((c) => { const box = el('div', undefined, 'context'); box.append(el('strong', `${c.day} · ${c.journal}`), el('p', c.context)); view.append(box); });
  if (p.noContextNote) view.append(el('p', p.noContextNote, 'muted'));
  if (p.comparison) { const box = card('나란히 보기'); box.append(el('p', `첫 선택: ${p.comparison.first.label}`), el('p', `다시 한 선택: ${p.comparison.second.label}`), el('p', p.comparison.message, 'key-result')); view.append(box); }
  if (p.explanation) {
    const box = card('독립적으로 판단하기');
    p.explanation.concepts.forEach((c) => box.append(el('h3', c.term), el('p', c.text)));
    box.append(el('p', p.explanation.role)); p.explanation.messages.forEach((m) => box.append(el('p', m.text)));
    view.append(box); const closing = card('개발하기 전에 확인할 것'); const ul = el('ul', undefined, 'checklist'); CLOSING.sentences.forEach((s) => ul.append(el('li', s.text))); closing.append(ul); view.append(closing);
  } else {
    const controls = el('div', undefined, 'actions');
    if (p.firstChoice && p.contexts.length < p.contextTotal) controls.append(button('맥락 하나 더 보기', () => action('/context'), 'primary'));
    else controls.append(button('다음 단계', () => action('/next'), 'primary'));
    view.append(controls);
  }
  return view;
}

function localView() {
  const view = el('div'); view.append(heading('로컬에서 확인할 것', '네트워크에 실제로 연결되는 장면만 노트북에서 실행합니다.'));
  const box = card('온라인판과 로컬판의 역할');
  box.append(table(['장면', '온라인 체험판', '로컬 실행판'], [
    ['로그인 우회·권한 비교', '브라우저 요청 처리기로 체험', '실제 Node 서버에 HTTP 요청'],
    ['키·저장 대상·사본·AI 판단', '설치 없이 이 화면에서 체험', '기존 대본대로 시연'],
    ['다른 노트북에서 접속', '지원하지 않음', '전용망에서 접속 스위치로 확인'],
    ['방화벽·사설 주소·접속 종료', '검증하지 않음', '실제 장비에서 확인'],
  ]));
  box.append(el('p', '온라인판은 소스가 공개된 브라우저 실험입니다. 실제 서비스의 안전성을 인증하지 않습니다. 새로고침하면 이 탭의 기록이 사라집니다.'));
  const a = el('a', '로컬판 코드와 실행 설명서'); a.href = 'https://github.com/namijini0403/security_simulation'; a.target = '_blank'; a.rel = 'noopener'; box.append(a); view.append(box); return view;
}

async function render() {
  const mark = ++renderSequence;
  const [scope, route, id] = location.hash.replace(/^#\/?/, '').split('/');
  const section = scope === 'app1' || scope === 'app2' || !scope ? 'app' : scope;
  document.querySelectorAll('nav a').forEach((a) => { if (a.dataset.section === section) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const view = section === 'app' ? await appView(scope || 'app1', route || 'login', id)
    : section === 'workbook' ? await workbookView() : section === 'received' ? await receivedView()
      : section === 'reveal' ? await revealView() : section === 'part2' ? await part2View() : localView();
  if (mark === renderSequence) $('view').replaceChildren(view);
}
$('reset-open').addEventListener('click', () => { $('reset-confirm').hidden = false; });
$('reset-no').addEventListener('click', () => { $('reset-confirm').hidden = true; });
$('reset-yes').addEventListener('click', () => act(async () => {
  await ask('control', 'POST', '/reset'); tokens = {}; savedWorkbook = []; workbookSelection = 'TEST-1001';
  $('request-log').replaceChildren(); $('reset-confirm').hidden = true; $('request-panel').open = false;
  location.hash = '#/app1/login'; await render();
}));
window.addEventListener('hashchange', () => { showError(); render().catch((e) => showError(e.message)); });
render().catch((e) => showError(e.message));
