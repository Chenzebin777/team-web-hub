const $ = id => document.getElementById(id);
const themeStyle = getComputedStyle(document.documentElement);
const paletteKeys = [
  'plot-grid', 'plot-axis', 'plot-muted', 'obstacle-fill', 'obstacle-edge',
  'track-1', 'track-2', 'track-3', 'track-4', 'target', 'marker-outline',
];
const palette = Object.fromEntries(paletteKeys.map(key => [key, themeStyle.getPropertyValue('--' + key).trim()]));
const tracks = [
  {label: '围捕机 1', color: palette['track-1'], dash: [], shape: 'circle'},
  {label: '围捕机 2', color: palette['track-2'], dash: [12, 7], shape: 'square'},
  {label: '围捕机 3', color: palette['track-3'], dash: [14, 5, 3, 5], shape: 'triangle'},
  {label: '围捕机 4', color: palette['track-4'], dash: [2, 6], shape: 'diamond'},
];

function drawMarker(ctx, x, y, shape, color, radius, outline = false) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = palette['marker-outline'];
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  if (shape === 'circle') {
    ctx.arc(x, y, radius, 0, Math.PI * 2);
  } else if (shape === 'square') {
    ctx.rect(x - radius, y - radius, radius * 2, radius * 2);
  } else if (shape === 'triangle') {
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y + radius);
    ctx.lineTo(x - radius, y + radius);
    ctx.closePath();
  } else {
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y);
    ctx.lineTo(x, y + radius);
    ctx.lineTo(x - radius, y);
    ctx.closePath();
  }
  ctx.fill();
  if (outline) ctx.stroke();
  ctx.restore();
}

function strokeTrack(ctx, points, color, dash, width) {
  if (points.length < 2) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.stroke();
  ctx.restore();
}

function drawTrack(ctx, points, track, width, markerSize) {
  strokeTrack(ctx, points, track.color, track.dash, width);
  const stride = Math.max(4, Math.ceil(points.length / 18));
  for (let index = 0; index < points.length; index += stride) {
    drawMarker(ctx, ...points[index], track.shape, track.color, markerSize);
  }
  if (points.length) drawMarker(ctx, ...points[points.length - 1], track.shape, track.color, markerSize + 1, true);
}

function drawWorld(s) {
  const canvas = $('world');
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const f = s.frame;
  if (!f) {
    ctx.fillStyle = palette['plot-muted'];
    ctx.font = '24px Microsoft YaHei';
    ctx.textAlign = 'center';
    ctx.fillText('点击“应用并运行”开始', w / 2, h / 2);
    return;
  }
  const margin = 84;
  const scale = Math.min((w - 2 * margin) / f.width, (h - 2 * margin) / f.height);
  const x = p => margin + p[0] * scale;
  const y = p => h - margin - p[1] * scale;
  const point = p => [x(p), y(p)];
  ctx.font = '19px Microsoft YaHei';
  ctx.fillStyle = palette['plot-muted'];
  ctx.textAlign = 'center';
  for (let tick = 0; tick <= f.width; tick += .5) {
    strokeTrack(ctx, [point([tick, 0]), point([tick, f.height])], palette['plot-grid'], [3, 4], 1);
    ctx.fillText(tick.toFixed(1), x([tick, 0]), h - margin + 27);
  }
  ctx.textAlign = 'right';
  for (let tick = 0; tick <= f.height; tick += .5) {
    strokeTrack(ctx, [point([0, tick]), point([f.width, tick])], palette['plot-grid'], [3, 4], 1);
    ctx.fillText(tick.toFixed(1), margin - 12, y([0, tick]) + 7);
  }
  ctx.strokeStyle = palette['plot-axis'];
  ctx.lineWidth = 1.5;
  ctx.strokeRect(margin, h - margin - f.height * scale, f.width * scale, f.height * scale);
  ctx.textAlign = 'center';
  ctx.fillText('横向位置 / m', w / 2, h - 17);
  ctx.save();
  ctx.translate(23, h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('纵向位置 / m', 0, 0);
  ctx.restore();

  function ring(position, radius, color, dash = []) {
    ctx.save();
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.arc(x(position), y(position), radius * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const obstacle of f.obstacles) {
    const [ox, oy] = point(obstacle.pos);
    const radius = obstacle.radius * scale;
    ctx.save();
    ctx.beginPath();
    ctx.arc(ox, oy, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = palette['obstacle-fill'];
    ctx.fillRect(ox - radius, oy - radius, 2 * radius, 2 * radius);
    for (let offset = -2 * radius; offset <= 2 * radius; offset += 9) {
      strokeTrack(ctx, [[ox + offset - radius, oy + radius], [ox + offset + radius, oy - radius]], palette['obstacle-edge'], [], 1.7);
    }
    ctx.restore();
    ring(obstacle.pos, obstacle.radius, palette['obstacle-edge']);
  }

  const rows = s.series || [];
  tracks.forEach((track, index) => {
    const agent = f.hunters[index];
    if (!agent) return;
    drawTrack(ctx, rows.map(row => point(row.hunters[index])), track, 3, 3.6);
    drawMarker(ctx, ...point(agent.pos), track.shape, track.color, 8, true);
  });
  const target = f.targets[0];
  if (target) {
    strokeTrack(ctx, rows.map(row => point(row.targets[0])), palette['target'], [], 3.1);
    ring(target.pos, f.jamming_radius, palette['target'] + '95', [6, 5]);
    drawMarker(ctx, ...point(target.pos), 'circle', palette['target'], 7, true);
  }
}

function trajectoryLegend() {
  const entries = [
    ...tracks,
    {label: '目标机', color: palette['target'], dash: [], shape: 'circle'},
    {label: '围捕半径', color: palette['target'], dash: [6, 5]},
  ];
  for (const entry of entries) {
    const item = document.createElement('span');
    const swatch = document.createElement('canvas');
    swatch.width = 76;
    swatch.height = 24;
    swatch.setAttribute('aria-hidden', 'true');
    const ctx = swatch.getContext('2d');
    strokeTrack(ctx, [[2, 12], [74, 12]], entry.color, entry.dash, 3);
    if (entry.shape) drawMarker(ctx, 38, 12, entry.shape, entry.color, 5);
    item.append(swatch, entry.label);
    $('trajectoryLegend').append(item);
  }
}

const agentPlots = [
  {id: 'distancePlot', key: 'target_distance', unit: '距离 / m', reference: s => s.frame?.jamming_radius},
  {id: 'speedPlot', key: 'speed', unit: '速度 / (m/s)'},
  {id: 'clearancePlot', key: 'obstacle_clearance', unit: '净间距 / m', reference: () => 0},
  {id: 'agentRewardPlot', key: 'agent_reward', unit: '奖励'},
];

function drawAgentCharts(s) {
  for (const plot of agentPlots) {
    const canvas = $(plot.id);
    const hint = $(plot.id + 'Hint');
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const left = 76, top = 30, right = w - 29, bottom = h - 62;
    const rows = (s.series || []).filter(row => Number.isFinite(row.time) && Array.isArray(row[plot.key]));
    const reference = plot.reference?.(s);
    const values = currentRecord.series.flatMap(row => row[plot.key]);
    if (Number.isFinite(reference)) values.push(reference);
    const low = Math.min(0, ...values);
    const maximum = Math.max(0, ...values);
    const high = maximum + (maximum - low || 1) * .10;
    const lastTime = currentRecord.series.at(-1).time;
    const endTime = Math.max(5, Math.ceil(lastTime / 5) * 5);
    const x = time => left + time / endTime * (right - left);
    const y = value => bottom - (value - low) / (high - low) * (bottom - top);
    ctx.clearRect(0, 0, w, h);
    ctx.font = '21px Microsoft YaHei';
    ctx.fillStyle = palette['plot-muted'];
    for (let i = 0; i <= 4; i++) {
      const value = low + (high - low) * i / 4;
      const time = endTime * i / 4;
      strokeTrack(ctx, [[left, y(value)], [right, y(value)]], palette['plot-grid'], [3, 4], 1);
      strokeTrack(ctx, [[x(time), top], [x(time), bottom]], palette['plot-grid'], [3, 4], 1);
      ctx.textAlign = 'right';
      ctx.fillText(Number(value.toFixed(2)), left - 9, y(value) + 6);
      ctx.textAlign = 'center';
      ctx.fillText(Number(time.toFixed(1)), x(time), bottom + 26);
    }
    ctx.textAlign = 'left';
    ctx.fillText(plot.unit, left, 22);
    ctx.textAlign = 'center';
    ctx.fillText('时间 / s', (left + right) / 2, h - 5);
    strokeTrack(ctx, [[left, top], [left, bottom], [right, bottom]], palette['plot-axis'], [], 1.2);
    if (Number.isFinite(reference)) {
      strokeTrack(ctx, [[left, y(reference)], [right, y(reference)]], palette['target'] + 'a0', [7, 5], 1.7);
    }
    tracks.forEach((track, index) => {
      drawTrack(ctx, rows.map(row => [x(row.time), y(row[plot.key][index])]), track, 2.8, 3.2);
    });
    if (!rows.length) {
      ctx.fillText('等待回放数据', (left + right) / 2, (top + bottom) / 2);
    }
    canvas.onpointermove = event => {
      if (!rows.length) return;
      const rect = canvas.getBoundingClientRect();
      const pixel = (event.clientX - rect.left) * w / rect.width;
      const time = (pixel - left) / (right - left) * endTime;
      const sampleIndex = rows.findIndex(row => row.time >= time);
      const row = rows[sampleIndex < 0 ? rows.length - 1 : sampleIndex];
      hint.textContent = row.time.toFixed(1) + ' s  ' + row[plot.key].map((value, i) => 'H' + (i + 1) + ' ' + value.toFixed(2)).join('  ');
    };
    canvas.onpointerleave = () => { hint.textContent = ''; };
  }
}

const timeline = $('timeline');
let currentRecord = replayRecord;
let lastIndex = currentRecord.frames.length - 1;
let frameIndex = lastIndex;
let playbackTimer = null;

function drawReplay() {
  const sample = currentRecord.series[frameIndex];
  const frame = currentRecord.frames[frameIndex];
  timeline.value = frameIndex;
  timeline.setAttribute('aria-valuetext', '第 ' + sample.step + ' 步');
  $('stepLabel').textContent = sample.step + ' / ' + currentRecord.series[lastIndex].step + ' 步';
  $('timeValue').textContent = sample.time.toFixed(1) + ' s';
  $('rewardValue').textContent = sample.reward.toFixed(2);
  $('costValue').textContent = sample.cost.toFixed(3);
  $('previousStep').disabled = frameIndex === 0;
  $('nextStep').disabled = frameIndex === lastIndex;
  $('playbackToggle').textContent = playbackTimer === null ? '播放' : '暂停';
  const snapshot = {frame, series: currentRecord.series.slice(0, frameIndex + 1)};
  drawWorld(snapshot);
  drawAgentCharts(snapshot);
}

function pause() {
  if (playbackTimer !== null) clearInterval(playbackTimer);
  playbackTimer = null;
}

function seek(index) {
  pause();
  frameIndex = Math.max(0, Math.min(lastIndex, index));
  drawReplay();
}

function togglePlayback() {
  if (playbackTimer !== null) {
    pause();
  } else {
    if (frameIndex === lastIndex) frameIndex = 0;
    playbackTimer = setInterval(() => {
      frameIndex += 1;
      if (frameIndex >= lastIndex) pause();
      drawReplay();
    }, 1000 / currentRecord.fps);
  }
  drawReplay();
}

function showRecord(record, play = false) {
  pause();
  currentRecord = record;
  lastIndex = record.frames.length - 1;
  timeline.max = lastIndex;
  frameIndex = play ? 0 : lastIndex;
  $('seedValue').textContent = String(record.seed);
  $('recordStatus').textContent = record.status === 'success' ? '本轮达到围捕条件' : '本轮达到时限';
  $('recordSource').textContent = record === replayRecord ? '第 10001 回合模型 · 示例记录' : '刚运行的仿真回合';
  $('restoreExample').hidden = record === replayRecord;
  if (play) togglePlayback();
  else drawReplay();
}

$('playbackToggle').addEventListener('click', togglePlayback);
$('previousStep').addEventListener('click', () => seek(frameIndex - 1));
$('nextStep').addEventListener('click', () => seek(frameIndex + 1));
$('restoreExample').addEventListener('click', () => showRecord(replayRecord));
timeline.addEventListener('input', () => seek(Number(timeline.value)));

const experimentForm = $('experimentForm');
const experimentFields = $('experimentFields');
const simulationStatus = $('simulationStatus');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function scopeRequest(path, options) {
  const response = await fetch('/api/scope' + path, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
    ...options,
  });
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('仿真后端暂不可用。');
  }
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || '仿真请求失败。');
  return payload;
}

async function connectSimulator() {
  if (location.protocol === 'file:') {
    simulationStatus.textContent = '当前为静态回放，运行仿真需要连接团队后端。';
    return;
  }
  try {
    for (let attempt = 0; attempt < 30; attempt++) {
      const { ready } = await scopeRequest('/health');
      if (ready) {
        experimentFields.disabled = false;
        simulationStatus.textContent = '可以调整参数并运行一轮二维仿真。';
        return;
      }
      simulationStatus.textContent = '仿真模型正在初始化…';
      await wait(1000);
    }
    simulationStatus.textContent = '仿真模型暂未就绪，请稍后刷新页面。';
  } catch {
    simulationStatus.textContent = '当前为静态回放，运行仿真需要连接团队后端。';
  }
}

experimentForm.addEventListener('submit', async event => {
  event.preventDefault();
  const values = Object.fromEntries(
    [...new FormData(experimentForm)].map(([key, value]) => [key, Number(value)]),
  );
  experimentFields.disabled = true;
  simulationStatus.textContent = '正在提交仿真…';
  try {
    const { id } = await scopeRequest('/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    const deadline = Date.now() + 5 * 60 * 1000;
    while (Date.now() < deadline) {
      const state = await scopeRequest('/runs/' + encodeURIComponent(id));
      if (state.status === 'complete') {
        simulationStatus.textContent = '本轮仿真完成，已加载新轨迹。';
        showRecord(state.record, true);
        return;
      }
      if (state.status === 'error') throw new Error(state.error);
      simulationStatus.textContent = state.status === 'queued'
        ? '正在准备本轮仿真…'
        : '仿真运行中（' + state.step + ' / ' + state.horizon + ' 步）';
      await wait(600);
    }
    throw new Error('等待仿真结果超时，请稍后重试。');
  } catch (error) {
    simulationStatus.textContent = error.name === 'TimeoutError' || error instanceof TypeError
      ? '仿真连接中断，请稍后重试。'
      : error.message;
  } finally {
    experimentFields.disabled = false;
  }
});

trajectoryLegend();
showRecord(replayRecord);
connectSimulator();
