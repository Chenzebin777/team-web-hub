const defaults = {seed: 14, delta: .06, obstacle_speed: .02, obstacles: 7, horizon: 400, fps: 15};
const keys = Object.keys(defaults);
const recent = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const example = {
  ...replayRecord,
  config: replayRecord.config || {
    ...defaults,
    seed: replayRecord.seed,
    fps: replayRecord.fps,
    horizon: replayRecord.series.at(-1).step,
  },
};
let latest = example;
let state = resultView(latest);
let comparison = null;
let mapTransform = null;
let replay = null;
let activeRun = null;
let ready = false;
let modelLabel = '本机模型检查点';
let starting = false;
let autoRunTimer;

function config() {
  return Object.fromEntries(keys.map(key => [key, $(key).valueAsNumber]));
}

function resultView(record) {
  return {
    status: record.status,
    message: record.status === 'success' ? '本轮达到围捕条件' : '本轮达到时限',
    config: record.config,
    frame: record.frames.at(-1),
    series: record.series,
  };
}

function labels() {
  for (const key of keys.filter(key => key !== 'seed')) {
    const value = $(key).valueAsNumber;
    $(key + 'Value').textContent = key === 'delta' ? value.toFixed(2)
      : key === 'obstacle_speed' ? value.toFixed(3) : value;
  }
}

function refreshControls() {
  for (const key of keys) $(key).disabled = !ready;
  $('run').disabled = !ready || starting;
  $('reset').disabled = !ready;
  $('auto').disabled = !ready;
  $('pause').disabled = !activeRun || state.status !== 'running';
  $('resume').disabled = !activeRun || state.status !== 'paused';
  $('stop').disabled = !activeRun;
  $('sensors').disabled = !(replay ? replayView() : state).frame;
}

function renderState() {
  refreshControls();
  if (replay) return;
  renderLiveHeader(state);
  renderFrame(state, {smooth: state.status === 'running'});
  $('modelSource').textContent = activeRun || latest !== example
    ? modelLabel + ' · 二维仿真' : '第 10001 回合模型 · 示例记录';
  $('downloadRun').disabled = !['success', 'timeout'].includes(state.status);
}

async function api(path, body) {
  const options = {cache: 'no-store', signal: AbortSignal.timeout(8000)};
  if (body !== undefined) {
    options.method = 'POST';
    options.headers = {'Content-Type': 'application/json', 'X-Scope-Request': '1'};
    options.body = JSON.stringify(body);
  }
  const response = await fetch('/api/scope' + path, options);
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('仿真后端暂不可用。');
  }
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || '仿真请求失败。');
  return payload;
}

async function connect() {
  if (location.protocol !== 'file:') {
    try {
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const health = await api('/health');
        ready = health.ready;
        modelLabel = health.model || modelLabel;
        if (ready) {
          $('connection').textContent = '';
          refreshControls();
          return;
        }
        $('connection').textContent = '正在加载仿真模型…';
        await wait(1000);
      }
    } catch {
      // The static host can still display the bundled example.
    }
  }
  $('connection').textContent = '示例回放已就绪。连接仿真服务后可调参运行新回合。';
}

async function run() {
  clearTimeout(autoRunTimer);
  if (!ready || starting || !$('seed').reportValidity()) return;
  starting = true;
  $('toast').textContent = '';
  refreshControls();
  const selectedConfig = config();
  try {
    const {id} = await api('/runs', {...selectedConfig, replace: activeRun});
    activeRun = id;
    state = {status: 'queued', message: '正在准备本轮仿真…', frame: null, series: [], config: selectedConfig};
    comparison = resultView(latest);
    leaveReplay();
    void poll(id);
  } catch (error) {
    $('toast').textContent = error.message;
  } finally {
    starting = false;
    refreshControls();
  }
}

async function poll(id) {
  const messages = {
    queued: '正在准备本轮仿真…',
    running: '真实模型推理中',
    paused: '推理已暂停',
  };
  const path = '/runs/' + encodeURIComponent(id);
  const series = [];
  let after = -1;
  let frame = null;
  while (activeRun === id) {
    try {
      const result = await api(path + '?after=' + after);
      if (activeRun !== id) return;
      $('connection').textContent = '';
      if (result.status === 'complete') {
        activeRun = null;
        latest = result.record;
        recent.unshift(latest);
        if (recent.length > 8) recent.pop();
        updateHistory();
        state = resultView(latest);
        renderState();
        return;
      }
      if (result.status === 'stopped' || result.status === 'error') {
        activeRun = null;
        state = {...state, status: result.status, message: result.error || '已停止本轮仿真。'};
        renderState();
        return;
      }
      const rows = result.series.filter(row => row.step > after);
      if (rows.length || result.status !== state.status) {
        series.push(...rows);
        after = series.at(-1)?.step ?? -1;
        frame = result.frame || frame;
        state = {...result, frame, series, message: messages[result.status]};
        renderState();
      }
    } catch (error) {
      if (activeRun === id) $('connection').textContent = '仿真结果连接失败，正在重试。' + error.message;
    }
    await wait(state.status === 'paused' ? 600 : 180);
  }
}

async function control(action) {
  if (!activeRun) return;
  try {
    await api('/runs/' + encodeURIComponent(activeRun) + '/' + action, {});
  } catch (error) {
    $('toast').textContent = error.message;
  }
}

function replayView() {
  const {record, index} = replay;
  return {frame: record.frames[index], series: record.series.slice(0, index + 1), config: record.config};
}

function renderReplay() {
  const {record, index, timer} = replay;
  const timeline = $('replayTimeline');
  timeline.max = record.frames.length - 1;
  timeline.value = index;
  timeline.setAttribute('aria-valuetext', '第 ' + record.frames[index].step + ' 步');
  $('replayFrame').textContent = index + ' / ' + timeline.max + ' 步';
  $('replayToggle').textContent = timer === null ? '播放' : '暂停回放';
  $('stepBackward').disabled = index === 0;
  $('stepForward').disabled = index === Number(timeline.max);
  $('badge').textContent = '回放';
  $('message').textContent = '回放已保存的仿真画面';
  $('modelSource').textContent = record === example ? '第 10001 回合模型 · 示例记录' : '本次网页仿真记录';
  $('downloadRun').disabled = false;
  renderFrame(replayView(), {playing: timer !== null});
}

function pauseReplay() {
  if (!replay) return;
  clearInterval(replay.timer);
  replay.timer = null;
}

function seekReplay(index) {
  if (!replay) return;
  pauseReplay();
  replay.index = Math.max(0, Math.min(replay.record.frames.length - 1, index));
  renderReplay();
}

function playReplay() {
  const last = replay.record.frames.length - 1;
  if (replay.index === last) replay.index = 0;
  replay.timer = setInterval(() => {
    replay.index += 1;
    if (replay.index >= last) pauseReplay();
    renderReplay();
  }, 1000 / replay.record.fps);
  renderReplay();
}

function openReplay(record, fromEnd = false) {
  pauseReplay();
  replay = {record, index: fromEnd ? Math.max(0, record.frames.length - 2) : 0, timer: null};
  $('replayControls').hidden = false;
  $('compare').disabled = true;
  if (fromEnd) renderReplay();
  else playReplay();
}

function leaveReplay() {
  pauseReplay();
  replay = null;
  $('replayControls').hidden = true;
  $('compare').disabled = false;
  renderState();
}

function downloadRecord(record) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record)], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'scope-seed-' + record.seed + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function updateHistory() {
  const history = $('history');
  history.replaceChildren();
  for (const record of recent) {
    const row = history.insertRow();
    const {seed, delta, obstacles, obstacle_speed} = record.config;
    const last = record.series.at(-1);
    const values = [seed, delta, obstacles, obstacle_speed, record.status === 'success' ? '成功' : '超时', last.step, last.cost.toFixed(3)];
    for (const value of values) row.insertCell().textContent = value;
    const actions = row.insertCell();
    for (const [label, action] of [['JSON', downloadRecord], ['回放', openReplay]]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => action(record));
      actions.append(button, ' ');
    }
  }
}

for (const key of keys) {
  $(key).addEventListener('input', () => {
    labels();
    clearTimeout(autoRunTimer);
    if ($('auto').checked) autoRunTimer = setTimeout(run, 650);
    else $('toast').textContent = '参数已修改，点击“应用并运行”生效。';
  });
}
$('auto').onchange = () => clearTimeout(autoRunTimer);
$('run').onclick = run;
$('reset').onclick = () => {
  for (const key of keys) $(key).value = defaults[key];
  labels();
  void run();
};
for (const action of ['pause', 'resume', 'stop']) $(action).onclick = () => control(action);
$('sensors').onchange = () => presentWorld(replay ? replayView() : state, false);
$('compare').onchange = () => drawCharts(state);
$('downloadRun').onclick = event => {
  event.preventDefault();
  if (replay || !activeRun) downloadRecord(replay?.record || latest);
};
$('replayLatest').onclick = () => openReplay(latest);
$('previousFrame').onclick = () => replay ? seekReplay(replay.index - 1) : openReplay(latest, true);
$('stepBackward').onclick = () => seekReplay(replay.index - 1);
$('stepForward').onclick = () => seekReplay(replay.index + 1);
$('replayTimeline').oninput = event => seekReplay(event.currentTarget.valueAsNumber);
$('replayToggle').onclick = () => {
  if (replay.timer === null) playReplay();
  else { pauseReplay(); renderReplay(); }
};
$('exitReplay').onclick = leaveReplay;

$('seed').required = true;
$('replayLatest').disabled = false;
$('previousFrame').disabled = false;
trajectoryLegend();
labels();
renderState();
void connect();
