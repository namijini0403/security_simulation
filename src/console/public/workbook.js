(function () {
  'use strict';

  const SERVICE_KEY = 'DEMO_ONLY_WORKBOOK_KEY_2026';
  const SAVE_STUDENT_ID = 'TEST-1001';

  const $ = (id) => document.getElementById(id);
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  let meta;
  let rows = [];
  let previous = [];
  let busy = false;

  function error(message) {
    $('error').textContent = message || '';
    $('error').hidden = !message;
  }

  async function ask(method, path, key, body) {
    const headers = {};
    if (key) headers['X-Workbook-Key'] = key;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      const response = await fetch(path, {
        method, headers, credentials: 'omit', redirect: 'error',
        signal: AbortSignal.timeout(5000),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const payload = await response.json();
      return { ok: response.ok, status: response.status, payload };
    } catch {
      return { ok: false, status: null, payload: { error: meta ? meta.text.noResponse : '연결하지 못했습니다.' } };
    }
  }

  function record(method, path, result, label, selected) {
    const card = el('div');
    card.className = 'response';
    if (label) card.append(el('h3', label));
    if (Array.isArray(result.payload.students)) {
      card.append(el('p', `${meta.text.receivedCount}: ${result.payload.students.length}명`));
    }
    if (selected) card.append(el('p', `${meta.text.selectedTarget}: ${selected}`));
    if (result.payload.student) {
      card.append(el('p', `${meta.text.actualTarget}: ${result.payload.student.name} (${result.payload.student.id})`));
    }
    card.append(el('p', `${method} ${path} · ${result.status === null ? meta.text.noResponse : result.status}`));
    card.append(el('pre', JSON.stringify(result.payload, null, 2)));
    $('responses').prepend(card);
    while ($('responses').children.length > 6) $('responses').lastElementChild.remove();
  }

  function drawEditor() {
    const row = rows.find((item) => item.id === $('student').value);
    $('ratings').replaceChildren();
    $('editing-id').textContent = row ? row.id : '';
    if (!row) return;
    meta.subjects.forEach((subject, index) => {
      const field = el('div');
      const label = el('label', subject);
      label.htmlFor = `rating-${index}`;
      const select = el('select');
      select.id = label.htmlFor;
      meta.values.forEach((value) => {
        const option = el('option', value);
        option.value = value;
        select.append(option);
      });
      select.value = row.ratings[subject];
      select.addEventListener('change', () => { $('message').textContent = ''; });
      field.append(label, select);
      $('ratings').append(field);
    });
  }

  function drawTable() {
    $('table-head').replaceChildren();
    const head = el('tr');
    [meta.text.name, ...meta.subjects].forEach((name) => head.append(el('th', name)));
    $('table-head').append(head);
    $('table-body').replaceChildren();
    rows.forEach((row) => {
      const tr = el('tr');
      tr.classList.toggle('selected', row.id === $('student').value);
      const name = el('td', row.name);
      name.append(el('small', row.id));
      tr.append(name);
      const before = previous.find((item) => item.id === row.id);
      meta.subjects.forEach((subject) => {
        const td = el('td', row.ratings[subject]);
        td.classList.toggle('changed', Boolean(before && before.ratings[subject] !== row.ratings[subject]));
        tr.append(td);
      });
      $('table-body').append(tr);
    });
    $('row-count').textContent = `${rows.length}명`;
  }

  async function loadRows(announce) {
    const result = await ask('GET', '/api/workbook/rows', SERVICE_KEY);
    if (announce) record('GET', '/api/workbook/rows', result);
    if (!result.ok) { error(result.payload.error); return; }
    previous = rows;
    rows = result.payload.students;
    const selected = $('student').value;
    $('student').replaceChildren();
    rows.forEach((row) => {
      const option = el('option', `${row.name} (${row.id})`);
      option.value = row.id;
      $('student').append(option);
    });
    if (rows.some((row) => row.id === selected)) $('student').value = selected;
    drawEditor();
    drawTable();
    if (announce) $('message').textContent = meta.text.loaded;
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    error('');
    $('message').textContent = '';
    document.querySelectorAll('button, select').forEach((node) => { node.disabled = true; });
    try { await action(); }
    catch { error(meta.text.noResponse); }
    finally {
      busy = false;
      document.querySelectorAll('button, select').forEach((node) => { node.disabled = false; });
    }
  }

  async function init() {
    const result = await ask('GET', '/api/workbook/meta');
    const copy = result.payload.text || {};
    document.querySelectorAll('[data-copy]').forEach((node) => {
      if (Object.hasOwn(copy, node.dataset.copy)) node.textContent = copy[node.dataset.copy];
    });
    if (!result.ok) { error(result.payload.error); return; }
    meta = result.payload;
    $('workspace').hidden = false;
    $('student').addEventListener('change', () => {
      $('message').textContent = '';
      drawEditor();
      drawTable();
    });
    $('save').addEventListener('click', () => run(async () => {
      const ratings = {};
      meta.subjects.forEach((subject, index) => { ratings[subject] = $(`rating-${index}`).value; });
      // 처음 시험할 때 쓴 저장 대상이 그대로 남아 있다.
      const path = `/api/workbook/rows/${SAVE_STUDENT_ID}`;
      const saved = await ask('PUT', path, SERVICE_KEY, { ratings });
      record('PUT', path, saved, meta.text.save, $('student').selectedOptions[0].textContent);
      $('message').textContent = saved.ok ? saved.payload.message : '';
      if (!saved.ok) error(saved.payload.error);
    }));
    $('reload').addEventListener('click', () => run(() => loadRows(true)));
    [['no-key', null], ['wrong-key', 'DEMO_ONLY_OTHER_KEY'], ['copied-key', SERVICE_KEY]].forEach(([id, key]) => {
      $(id).addEventListener('click', () => run(async () => {
        const got = await ask('GET', '/api/workbook/rows', key);
        record('GET', '/api/workbook/rows', got, $(id).textContent);
      }));
    });
    $('source').addEventListener('click', () => run(async () => {
      const response = await fetch('workbook.js', { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error();
      const source = await response.text();
      $('source-code').textContent = (source.match(/^  const (SERVICE_KEY|SAVE_STUDENT_ID) = .+;$/gm) || []).join('\n');
      $('source-code').hidden = false;
    }));
    await run(() => loadRows(false));
  }
  init();
})();
