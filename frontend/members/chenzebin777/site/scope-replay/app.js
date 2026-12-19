const $ = id => document.getElementById(id);
const themeStyle = getComputedStyle(document.documentElement);

const paletteKeys = [

  'plot-grid', 'plot-axis', 'plot-muted', 'obstacle-fill', 'obstacle-edge',

  'track-1', 'track-2', 'track-3', 'track-4', 'target', 'marker-outline',

  'previous-plot', 'cyan', 'warning'

];

const palette = Object.fromEntries(paletteKeys.map(key => [key, themeStyle.getPropertyValue('--' + key).trim()]));

const tracks = [
  {label: '围捕机 1', color: palette['track-1'], dash: [], shape: 'circle'},
  {label: '围捕机 2', color: palette['track-2'], dash: [12, 7], shape: 'square'},
  {label: '围捕机 3', color: palette['track-3'], dash: [14, 5, 3, 5], shape: 'triangle'},
  {label: '围捕机 4', color: palette['track-4'], dash: [2, 6], shape: 'diamond'},
];

const statusText={loading:'加载模型',idle:'准备就绪',queued:'准备运行',running:'运行中',paused:'已暂停',success:'围捕成功',timeout:'达到时限',stopped:'已停止',error:'运行错误'};

function refreshZoom() {
  if (!$('trajectoryDialog').open) return;
  const canvas = $('zoomCanvas');
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage($('world'), 0, 0);
}

$('zoomTrajectory').onclick = () => {
  $('trajectoryDialog').showModal();
  refreshZoom();
};

$('jumpToPlots').onclick = () => {
  const plots = $('agentPlots');
  plots.focus({preventScroll: true});
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  plots.scrollIntoView({behavior, block: 'start'});
};

$('copyParameters').onclick = async () => {
  const parameters = JSON.stringify(config(), null, 2);
  try {
    await navigator.clipboard.writeText(parameters);
    $('demoToolStatus').textContent = '已复制当前参数';
  } catch {
    const field = $('parameterText');
    field.value = parameters;
    $('parameterDialog').showModal();
    field.focus();
    field.select();
  }
};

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
    mapTransform = null;
    ctx.fillStyle = palette['plot-muted'];
    ctx.font = '24px Microsoft YaHei';
    ctx.textAlign = 'center';
    ctx.fillText('点击“应用并运行”开始', w / 2, h / 2);
    refreshZoom();
    return;
  }
  const margin = 84;
  const scale = Math.min((w - 2 * margin) / f.width, (h - 2 * margin) / f.height);
  const x = p => margin + p[0] * scale;
  const y = p => h - margin - p[1] * scale;
  const point = p => [x(p), y(p)];
  mapTransform = {scale, margin, x, y};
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
    if ($('sensors').checked && Number.isFinite(agent.sensor) && Number.isFinite(agent.radius)) {
      ring(agent.pos, agent.sensor, track.color + '65', [4, 6]);
      ring(agent.pos, agent.radius, track.color);
    }
    drawTrack(ctx, rows.map(row => point(row.hunters[index])), track, 3, 3.6);
    drawMarker(ctx, ...point(agent.pos), track.shape, track.color, 8, true);
  });
  const target = f.targets[0];
  if (target) {
    strokeTrack(ctx, rows.map(row => point(row.targets[0])), palette['target'], [], 3.1);
    ring(target.pos, f.jamming_radius, palette['target'] + '95', [6, 5]);
    drawMarker(ctx, ...point(target.pos), 'circle', palette['target'], 7, true);
  }
  refreshZoom();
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
    const values = rows.flatMap(row => row[plot.key]);
    if (Number.isFinite(reference)) values.push(reference);
    const low = Math.min(0, ...values);
    const maximum = Math.max(0, ...values);
    const high = maximum + (maximum - low || 1) * .10;
    const endTime = Math.max(5, Math.ceil((rows[rows.length - 1]?.time || 0) / 5) * 5);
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
      ctx.fillText(replay ? '这份记录没有逐步指标' : '等待仿真数据', (left + right) / 2, (top + bottom) / 2);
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
function chart(id, key, color, view) {
  const canvas = $(id);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const rows = view.series || [];
  const previous = !replay && $('compare').checked && comparison ? comparison.series : [];
  const values = [...rows, ...previous].map(row => row[key]);
  if (!values.length) return;
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const span = high - low || 1;
  const left = 70, right = canvas.width - 15, top = 22, bottom = canvas.height - 38;
  const horizon = Math.max(1, view.config.horizon, previous.length ? comparison.config.horizon : 1);
  const x = step => left + step / horizon * (right - left);
  const y = value => bottom - (value - low) / span * (bottom - top);
  ctx.font = '19px Microsoft YaHei';
  ctx.fillStyle = palette['plot-muted'];
  ctx.textAlign = 'right';
  for (let i = 0; i < 3; i += 1) {
    const value = low + i * span / 2;
    strokeTrack(ctx, [[left, y(value)], [right, y(value)]], palette['plot-grid'], [], 1);
    ctx.fillText(value.toFixed(1), left - 7, y(value) + 6);
  }
  ctx.textAlign = 'center';
  ctx.fillText('0', left, canvas.height - 10);
  ctx.fillText(String(horizon), right - 8, canvas.height - 10);
  const points = samples => samples.map(row => [x(row.step), y(row[key])]);
  strokeTrack(ctx, points(previous), palette['previous-plot'], [7, 6], 3);
  strokeTrack(ctx, points(rows), color, [], 3);
}

function drawCharts(view) {
  chart('costChart', 'cost', palette['warning'], view);
  chart('rewardChart', 'reward', palette['cyan'], view);
}

let agentPlotView;
let agentPlotsVisible = false;
const agentPlotObserver = new IntersectionObserver(([entry]) => {
  agentPlotsVisible = entry.isIntersecting;
  if (agentPlotsVisible && agentPlotView) drawAgentCharts(agentPlotView);
}, {rootMargin: '100px'});
agentPlotObserver.observe($('agentPlots'));

$('world').onclick = event => {
  const frame = replay ? replay.record.frames[replay.index] : state?.frame;
  if (!frame || !mapTransform) return;
  const canvas = event.currentTarget;
  const rect = canvas.getBoundingClientRect();
  const pixelX = (event.clientX - rect.left) * canvas.width / rect.width;
  const pixelY = (event.clientY - rect.top) * canvas.height / rect.height;
  const {x, y, scale} = mapTransform;
  const index = frame.obstacles.findIndex(item =>
    Math.hypot(pixelX - x(item.pos), pixelY - y(item.pos)) <= item.radius * scale);
  if (index < 0) {
    $('detail').textContent = '斜线圆形表示障碍物，彩色标记表示围捕机，红色标记表示目标机。';
    return;
  }
  const obstacle = frame.obstacles[index];
  const position = obstacle.pos.map(value => value.toFixed(2)).join(', ');
  const speed = obstacle.vel ? Math.hypot(...obstacle.vel).toFixed(3) : '—';
  $('detail').textContent = `障碍物 ${index + 1}，位置 (${position})，半径 ${obstacle.radius.toFixed(3)}，速度 ${speed}。`;
};

function renderFrame(s) {
  if (!s?.frame) return;
  const f = s.frame;
  const target = f.targets[0];
  const print = (num, precision = 0) => Number.isFinite(num) ? num.toFixed(precision) : '—';
  $('steps').textContent = f.step + ' / ' + s.config.horizon;
  $('cost').textContent = print(f.cost_per_agent ?? s.series.at(-1)?.cost, 3);
  $('reward').textContent = print(f.reward_sum ?? s.series.at(-1)?.reward, 2);
  $('strict').textContent = print(f.strict_calls);
  $('qp').textContent = print(f.qp_failures);
  $('collision').textContent = print(f.global_collision_counter);
  const showInterference = Number.isFinite(target?.interference) && target.threshold > 0;
  $('interference').textContent = showInterference ? print(target.interference) + ' / ' + target.threshold : '—';
  $('jam').style.width = showInterference ? Math.min(100, 100 * target.interference / target.threshold) + '%' : '0%';
  $('current').textContent = '当前运行参数：seed=' + s.config.seed + '，δ=' + s.config.delta +
    '，障碍物' + s.config.obstacles + '个，速度' + s.config.obstacle_speed + '。';
  drawWorld(s);
  drawCharts(s);
  agentPlotView = s;
  if (agentPlotsVisible) drawAgentCharts(s);
}

function renderLiveHeader(s) {
  $('badge').textContent = statusText[s.status] || s.status;
  $('message').textContent = s.status === 'paused' ? '推理已暂停；点击“继续”恢复' : s.message;
}
