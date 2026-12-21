const suites = JSON.parse(document.getElementById('clips').textContent);
let track = 'python',
  clips = suites[track];
const $ = (id) => document.getElementById(id);
const common = ['T1', 'P1', 'P2', 'T2', 'T3', 'T4', 'T5', 'P3', 'N1'];
const sessions = {
  S0: {
    ids: ['S0'],
    title: 'Проверка связи',
    setting: 'Память выключена · 1 мин.',
    hint: 'Проверьте индикатор «Собеседник», голос и текст ответа. Затем скажите в микрофон «Я начну с замеров» и найдите метку «Вы». Завершите сеанс.',
  },
  A: {
    ids: common,
    title: 'Основная серия A',
    setting: 'Память выключена · 3 мин.',
    hint: 'В этой серии молчите в микрофон. После P1 дождитесь подсказки. В конце проверьте пять секунд тишины при N1. Завершите сеанс, прежде чем начать B.',
  },
  B: {
    ids: common,
    title: 'Основная серия B',
    setting: 'Память включена · 3 мин.',
    hint: 'Сохраните те же интервалы и порядок, что в A. Проверьте имена и прошлые решения, реакцию на новые условия и отсутствие выдуманных цифр.',
  },
  X: {
    ids: ['T1', 'D1', 'S0', 'T5', 'X1', 'X2'],
    title: 'Дополнительные проверки',
    setting: 'Только в согласованных пределах.',
    hint: 'Для перебивания запустите D1, когда ассистент начнёт отвечать на T1. X1 и X2 предназначены для отдельных проверок с дополнительными расходами.',
  },
};
const records = [],
  buttons = {},
  marks = { voice: 'voice_ms', text: 'text_ms', zero: 'silence_5s' };
let run = 'S0',
  current = null,
  frame = 0;
const fmt = (ms) => (ms === null ? '—' : String(ms).replace('-', '−'));
function completed(id) {
  return records.some(
    (record) =>
      record.track === track &&
      record.run === run &&
      record.id === id &&
      record.playback === 'ended',
  );
}
function list() {
  const cfg = sessions[run],
    next = cfg.ids.find((id) => !completed(id));
  $('series').textContent = cfg.title;
  $('setting').textContent = cfg.setting;
  $('hint').textContent = cfg.hint;
  $('progress').textContent = `${cfg.ids.filter(completed).length} из ${cfg.ids.length} прозвучало`;
  for (const node of document.querySelectorAll('[data-run]'))
    node.setAttribute('aria-pressed', String(node.dataset.run === run));
  for (const clip of clips) {
    const node = buttons[clip.id];
    node.hidden = !cfg.ids.includes(clip.id);
    node.style.order = String(cfg.ids.indexOf(clip.id));
    const selected = current?.clip.id === clip.id;
    node.classList.toggle('current', selected);
    node.classList.toggle('next', !selected && clip.id === next);
    node.classList.toggle('done', completed(clip.id));
    node
      .querySelector('.mark path')
      .setAttribute(
        'd',
        selected && current?.playing
          ? 'M5 5h14v14H5Z'
          : completed(clip.id)
            ? 'M2 12l2-2 6 6 10-11 2 2-12 13Z'
            : 'M7 4v16l13-8Z',
      );
    node.setAttribute(
      'aria-label',
      `${(selected && current?.playing ? 'Остановить ' : 'Проиграть ') + clip.id} · ${clip.q}`,
    );
  }
}
function journal() {
  $('save').disabled = !records.length;
  $('count').textContent = `Попыток · ${records.length}`;
  if (!records.length) {
    $('journal').innerHTML = '<p class="muted">Здесь появятся отметки по каждой реплике.</p>';
    return;
  }
  $('journal').innerHTML =
    '<table><thead><tr><th>Попытка</th><th>Голос</th><th>Текст</th></tr></thead><tbody>' +
    records
      .slice()
      .reverse()
      .map((record) => {
        const result =
          record.playback === 'stopped'
            ? 'прервано'
            : record.playback === 'playing'
              ? 'вопрос'
              : record.playback === 'error'
                ? 'ошибка'
                : record.silence_5s
                  ? 'тишина'
                  : '';
        return (
          '<tr><td>' +
          { python: 'Py', open: 'PM', '1c': '1С' }[record.track] +
          ' · ' +
          record.run +
          ' / ' +
          record.id +
          '</td>' +
          (result
            ? `<td colspan="2">${result}</td>`
            : `<td>${fmt(record.voice_ms)}</td><td>${fmt(record.text_ms)}</td>`) +
          '</tr>'
        );
      })
      .join('') +
    '</tbody></table>';
}
function update() {
  const record = current?.row,
    valid = record && current.end !== null && ['playing', 'ended'].includes(record.playback);
  $('stop').disabled = !current?.playing;
  $('zero').hidden = record?.id !== 'N1';
  $('undo').disabled =
    !valid || (record.voice_ms === null && record.text_ms === null && !record.silence_5s);
  for (const [id, field] of Object.entries(marks)) {
    const value = record?.[field] ?? null;
    const set = id === 'zero' ? !!value : value !== null;
    $(id).disabled =
      !valid ||
      set ||
      record.silence_5s ||
      (id === 'zero' && (!current.quiet || record.voice_ms !== null || record.text_ms !== null));
    $(id).querySelector('output').textContent = id === 'zero' ? (value ? 'Да' : '—') : fmt(value);
    $(id).classList.toggle('marked', set);
  }
  list();
  journal();
}
function stop() {
  const attempt = current;
  if (!attempt) return;
  cancelAnimationFrame(frame);
  clearTimeout(attempt.silenceTimer);
  if (attempt.playing) {
    attempt.playing = false;
    attempt.audio.pause();
    attempt.row.playback = 'stopped';
    $('status').textContent = 'Вопрос прерван · не учитывать замер';
    update();
  }
}
function setRun(id) {
  if (current && id === run) return;
  stop();
  current = null;
  run = id;
  $('fill').style.width = '0%';
  $('active').textContent = 'Ручной замер';
  $('status').textContent = 'Выберите вопрос';
  update();
}
function play(clip) {
  if (current?.playing && current.clip.id === clip.id) {
    stop();
    return;
  }
  stop();
  const audio = new Audio(`data:audio/wav;base64,${clip.sound}`);
  const row = {
    track,
    run,
    id: clip.id,
    playback: 'playing',
    voice_ms: null,
    text_ms: null,
    silence_5s: false,
  };
  const attempt = { audio, clip, row, playing: true, end: null, quiet: false };
  current = attempt;
  records.push(row);
  $('active').textContent = `${run} / ${clip.id} · Замер`;
  $('fill').style.width = '0%';
  $('status').textContent = 'Подготовка звука…';
  update();
  function fail() {
    if (current !== attempt || !attempt.playing) return;
    cancelAnimationFrame(frame);
    attempt.playing = false;
    row.playback = 'error';
    $('status').textContent = 'Звук недоступен. Повторите вопрос.';
    update();
  }
  function tick() {
    if (current !== attempt || !attempt.playing) return;
    const progress = attempt.audio.currentTime * 1000;
    $('fill').style.width = `${Math.min(100, (progress * 100) / clip.last)}%`;
    if (progress < clip.last) attempt.end = performance.now() + clip.last - progress;
    frame = requestAnimationFrame(tick);
  }
  audio.onplaying = () => {
    if (current !== attempt || !attempt.playing) return;
    attempt.end = performance.now() + clip.last - audio.currentTime * 1000;
    $('status').textContent = 'Сейчас звучит вопрос';
    cancelAnimationFrame(frame);
    tick();
    update();
  };
  audio.onended = () => {
    if (current !== attempt || !attempt.playing) return;
    attempt.playing = false;
    row.playback = 'ended';
    cancelAnimationFrame(frame);
    $('fill').style.width = '100%';
    $('status').textContent =
      clip.id === 'N1' ? 'Подождите 5 секунд тишины' : 'Вопрос закончился · отметьте ответ';
    if (clip.id === 'N1')
      attempt.silenceTimer = setTimeout(
        () => {
          if (current !== attempt) return;
          attempt.quiet = true;
          $('status').textContent = '5 секунд прошло · отметьте результат';
          update();
        },
        Math.max(0, attempt.end + 5000 - performance.now()),
      );
    update();
  };
  audio.onerror = fail;
  audio.play().catch(fail);
}
function mark(id) {
  if ($(id).disabled || $(id).hidden || !current) return;
  const attempt = current;
  if (id === 'zero') attempt.row.silence_5s = true;
  else
    attempt.row[marks[id]] = Math.round(
      attempt.playing
        ? attempt.audio.currentTime * 1000 - attempt.clip.last
        : performance.now() - attempt.end,
    );
  update();
}
function populate() {
  $('questions').replaceChildren();
  for (const clip of clips) {
    const node = document.createElement('button');
    node.className = 'q';
    node.dataset.id = clip.id;
    node.innerHTML =
      '<span class="mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg></span><span><span class="label"><b>' +
      clip.id +
      '</b>' +
      clip.topic +
      '<small>' +
      (clip.duration / 1000).toFixed(1).replace('.', ',') +
      ' с</small></span><span class="words"></span></span>';
    node.querySelector('.words').textContent = clip.q;
    node.onclick = () => play(clip);
    buttons[clip.id] = node;
    $('questions').append(node);
  }
}
populate();
$('track').onchange = () => {
  stop();
  current = null;
  track = $('track').value;
  clips = suites[track];
  populate();
  setRun('S0');
};
for (const b of document.querySelectorAll('[data-run]')) b.onclick = () => setRun(b.dataset.run);
for (const id of Object.keys(marks)) $(id).onclick = () => mark(id);
$('stop').onclick = stop;
$('undo').onclick = () => {
  if (!current) return;
  Object.assign(current.row, { voice_ms: null, text_ms: null, silence_5s: false });
  update();
};
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
  if (e.key === 'Escape') stop();
  else if (['1', '2', '0'].includes(e.key)) mark({ 1: 'voice', 2: 'text', 0: 'zero' }[e.key]);
});
$('save').onclick = () => {
  const payload = {
    schema: 'dot-persona-qa/2',
    measurement: 'manual_reaction_ms_from_estimated_question_end',
    attempts: records,
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'GPT_LIVE_TIMINGS.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};
setRun('S0');
