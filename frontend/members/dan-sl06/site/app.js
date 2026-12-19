/* Fast-Capture 论文图复现交互演示：纯前端、无依赖。
   场景依据 paper_figure.rviz 布置：白底网格、灰色多边形障碍、4 架无人机自左侧出发围捕右侧目标。
   五个核心参数（无人机速度/目标速度/感知半径/围捕半径/安全距离）真实参与仿真计算。 */

'use strict';

const WORLD = { min: 0, max: 12, height: 6.8 };
const DT = 0.02;
// 论文图配色：蓝/红/绿/黄 四条轨迹
const UAV_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#ea580c', '#7c3aed', '#0891b2'];
const TARGET_COLOR = '#dc2626';
const CYAN = '#2563eb';

// paper_figure.rviz 中的障碍物布局（多边形）
// shape: rect | circle | hex | pentagon ; r 为碰撞半径
const PAPER_OBSTACLES = [
  // 左侧走廊：三个矩形/圆
  { x: 2.15, y: 5.00, r: 0.30, shape: 'rect', w: 0.55, h: 0.55 },
  { x: 3.35, y: 5.15, r: 0.32, shape: 'rect', w: 0.60, h: 0.60 },
  { x: 4.90, y: 4.55, r: 0.42, shape: 'circle' },
  // 左下：三个六边形
  { x: 2.30, y: 1.40, r: 0.44, shape: 'hex' },
  { x: 3.70, y: 1.85, r: 0.44, shape: 'hex' },
  { x: 5.35, y: 1.42, r: 0.44, shape: 'hex' },
  // 右上/右中：六边形、矩形、大圆、五边形
  { x: 7.35, y: 5.35, r: 0.44, shape: 'hex' },
  { x: 8.50, y: 4.95, r: 0.32, shape: 'rect', w: 0.58, h: 0.58 },
  { x: 9.55, y: 4.55, r: 0.72, shape: 'circle' },
  { x: 10.45, y: 4.90, r: 0.44, shape: 'pentagon' },
  // 右下：三个六边形
  { x: 7.40, y: 2.45, r: 0.44, shape: 'hex' },
  { x: 8.15, y: 1.35, r: 0.44, shape: 'hex' },
  { x: 10.15, y: 2.45, r: 0.44, shape: 'hex' }
];

const TARGET_START = { x: 8.60, y: 3.15 };
const UAV_START_X = 1.55;

const DEFAULT_PARAMS = Object.freeze({
  seed: 14,
  uavSpeed: 2.6,
  targetSpeed: 0.95,
  senseRadius: 1.15,
  captureRadius: 0.62,
  safetyDistance: 0.20,
  obstacles: 13,
  uavs: 4,
  noise: 0.02,
  slack: 0.06,
  horizon: 500,
  speed: 15
});

let params = { ...DEFAULT_PARAMS };
let sim = null;
let rafId = null;
let lastFrameTime = 0;
let stepAccumulator = 0;
let autoRunTimer = null;
let runHistory = [];

const $ = (id) => document.getElementById(id);

const els = {
  seedInput: $('seedInput'),
  uavSpeedInput: $('uavSpeedInput'), uavSpeedOut: $('uavSpeedOut'),
  targetSpeedInput: $('targetSpeedInput'), targetSpeedOut: $('targetSpeedOut'),
  senseRadiusInput: $('senseRadiusInput'), senseRadiusOut: $('senseRadiusOut'),
  captureRadiusInput: $('captureRadiusInput'), captureRadiusOut: $('captureRadiusOut'),
  safetyDistanceInput: $('safetyDistanceInput'), safetyDistanceOut: $('safetyDistanceOut'),
  obstaclesInput: $('obstaclesInput'), obstaclesOut: $('obstaclesOut'),
  uavsInput: $('uavsInput'), uavsOut: $('uavsOut'),
  noiseInput: $('noiseInput'), noiseOut: $('noiseOut'),
  slackInput: $('slackInput'), slackOut: $('slackOut'),
  horizonInput: $('horizonInput'), horizonOut: $('horizonOut'),
  speedInput: $('speedInput'), speedOut: $('speedOut'),
  autoRunInput: $('autoRunInput'),
  runBtn: $('runBtn'),
  defaultBtn: $('defaultBtn'),
  pauseBtn: $('pauseBtn'),
  stepBtn: $('stepBtn'),
  stopBtn: $('stopBtn'),
  expandBtn: $('expandBtn'),
  closeExpandBtn: $('closeExpandBtn'),
  exportBtn: $('exportBtn'),
  switchDemoBtn: $('switchDemoBtn'),
  openAloneBtn: $('openAloneBtn'),
  helpBtn: $('helpBtn'),
  closeHelpBtn: $('closeHelpBtn'),
  helpModal: $('helpModal'),
  globalStatus: $('globalStatus'),
  stageTitle: $('stageTitle'),
  stageSubtitle: $('stageSubtitle'),
  paramReadout: $('paramReadout'),
  captureChip: $('captureChip'),
  overlayStep: $('overlayStep'),
  progressText: $('progressText'),
  progressFill: $('progressFill'),
  metricRunTag: $('metricRunTag'),
  metricSteps: $('metricSteps'),
  metricStepCost: $('metricStepCost'),
  metricTotalCost: $('metricTotalCost'),
  metricCbfCount: $('metricCbfCount'),
  metricViolations: $('metricViolations'),
  metricCollisions: $('metricCollisions'),
  costNow: $('costNow'),
  rewardNow: $('rewardNow'),
  eventLog: $('eventLog'),
  trajectoryCanvas: $('trajectoryCanvas'),
  costChart: $('costChart'),
  rewardChart: $('rewardChart'),
  costChartBig: $('costChartBig'),
  cbfChart: $('cbfChart'),
  clearanceChart: $('clearanceChart'),
  rewardChartBig: $('rewardChartBig'),
  bigCostNow: $('bigCostNow'),
  bigCbfNow: $('bigCbfNow'),
  bigClearanceNow: $('bigClearanceNow'),
  bigRewardNow: $('bigRewardNow'),
  historyCount: $('historyCount'),
  runTableBody: $('runTableBody')
};

/* ---------------- 工具函数 ---------------- */

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function format(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : '0.00';
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function canvasContext(canvas) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  return { ctx, width: rect.width, height: rect.height };
}

function hexToRgba(hex, alpha) {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/* ---------------- 参数 UI ---------------- */

function updateRangeFill(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  const value = Number(input.value);
  const percent = ((value - min) / (max - min)) * 100;
  input.style.setProperty('--fill', `${clamp(percent, 0, 100)}%`);
}

function syncParamOutputs() {
  els.uavSpeedOut.textContent = `${format(Number(els.uavSpeedInput.value), 2)} m/s`;
  els.targetSpeedOut.textContent = `${format(Number(els.targetSpeedInput.value), 2)} m/s`;
  els.senseRadiusOut.textContent = `${format(Number(els.senseRadiusInput.value), 2)} m`;
  els.captureRadiusOut.textContent = `${format(Number(els.captureRadiusInput.value), 2)} m`;
  els.safetyDistanceOut.textContent = `${format(Number(els.safetyDistanceInput.value), 2)} m`;
  els.obstaclesOut.textContent = els.obstaclesInput.value;
  els.uavsOut.textContent = els.uavsInput.value;
  els.noiseOut.textContent = format(Number(els.noiseInput.value), 3);
  els.slackOut.textContent = format(Number(els.slackInput.value), 3);
  els.horizonOut.textContent = els.horizonInput.value;
  els.speedOut.textContent = els.speedInput.value;
  [
    els.uavSpeedInput, els.targetSpeedInput, els.senseRadiusInput, els.captureRadiusInput,
    els.safetyDistanceInput, els.obstaclesInput, els.uavsInput, els.noiseInput,
    els.slackInput, els.horizonInput, els.speedInput
  ].forEach(updateRangeFill);
}

function readParams() {
  return {
    seed: clamp(Math.round(Number(els.seedInput.value) || DEFAULT_PARAMS.seed), 1, 9999),
    uavSpeed: Number(els.uavSpeedInput.value),
    targetSpeed: Number(els.targetSpeedInput.value),
    senseRadius: Number(els.senseRadiusInput.value),
    captureRadius: Number(els.captureRadiusInput.value),
    safetyDistance: Number(els.safetyDistanceInput.value),
    obstacles: Number(els.obstaclesInput.value),
    uavs: Number(els.uavsInput.value),
    noise: Number(els.noiseInput.value),
    slack: Number(els.slackInput.value),
    horizon: Number(els.horizonInput.value),
    speed: Number(els.speedInput.value)
  };
}

function writeParams(next) {
  params = { ...next };
  els.seedInput.value = params.seed;
  els.uavSpeedInput.value = params.uavSpeed;
  els.targetSpeedInput.value = params.targetSpeed;
  els.senseRadiusInput.value = params.senseRadius;
  els.captureRadiusInput.value = params.captureRadius;
  els.safetyDistanceInput.value = params.safetyDistance;
  els.obstaclesInput.value = params.obstacles;
  els.uavsInput.value = params.uavs;
  els.noiseInput.value = params.noise;
  els.slackInput.value = params.slack;
  els.horizonInput.value = params.horizon;
  els.speedInput.value = params.speed;
  syncParamOutputs();
}

/* ---------------- 仿真核心 ---------------- */

function createSimulation(config) {
  const rng = mulberry32(config.seed);
  // 障碍物采用论文图固定布局，取前 N 个
  const obstacles = PAPER_OBSTACLES.slice(0, config.obstacles).map((o) => ({ ...o }));

  const uavs = [];
  for (let i = 0; i < config.uavs; i += 1) {
    // 左侧出发，纵向大致均匀分布在走廊内（对应论文图起始轨迹簇）
    const spread = (i - (config.uavs - 1) / 2) * 0.42;
    const jitter = (rng() - 0.5) * 0.10;
    uavs.push({
      id: i + 1,
      color: UAV_COLORS[i],
      x: UAV_START_X + jitter,
      y: clamp(3.25 + spread + jitter, 0.4, WORLD.height - 0.4),
      vx: 0,
      vy: 0,
      inCbf: false,
      collided: new Set(),
      sensed: false,
      lastSeen: { x: TARGET_START.x, y: TARGET_START.y },
      history: []
    });
  }

  const target = {
    x: TARGET_START.x,
    y: TARGET_START.y,
    vx: 0,
    vy: 0,
    phase: rng() * Math.PI * 2,
    angle: 0,
    history: []
  };

  const state = {
    params: { ...config },
    rng,
    obstacles,
    uavs,
    target,
    estimate: { x: target.x, y: target.y },
    step: 0,
    time: 0,
    running: false,
    finished: false,
    captured: false,
    captureStep: null,
    metrics: {
      stepCost: 0,
      totalCost: 0,
      cbfCount: 0,
      violations: 0,
      collisions: 0
    },
    costHistory: [],
    cbfHistory: [],
    clearanceHistory: [],
    rewardHistory: [0],
    records: [],
    logs: [],
    recorded: false
  };

  uavs.forEach((u) => {
    u.lastSeen = { x: target.x, y: target.y };
    u.history.push({ x: u.x, y: u.y });
  });
  target.history.push({ x: target.x, y: target.y });
  pushLog(state, `回合已创建：${config.uavs} 架无人机，${config.obstacles} 个障碍物`);
  pushLog(state, `速度 ${config.uavSpeed}/${config.targetSpeed} m/s，感知 ${config.senseRadius} m`);
  return state;
}

function pushLog(state, message) {
  state.logs.unshift({ step: state.step, message });
  state.logs = state.logs.slice(0, 6);
}

function recordRun(state) {
  if (state.recorded) return;
  state.recorded = true;
  const result = state.captured ? '成功' : '超时';
  runHistory.unshift({
    params: { ...state.params },
    result,
    resultClass: state.captured ? 'success' : 'timeout',
    steps: state.step,
    perUavCost: state.metrics.totalCost / state.uavs,
    records: state.records.slice()
  });
  runHistory = runHistory.slice(0, 12);
  renderRunTable();
}

function renderRunTable() {
  els.historyCount.textContent = `${runHistory.length} 条记录`;
  if (runHistory.length === 0) {
    els.runTableBody.innerHTML = '<tr><td colspan="8" class="empty-row">暂无记录，运行一局后自动出现。</td></tr>';
    return;
  }
  els.runTableBody.innerHTML = runHistory.map((entry, index) => `
    <tr>
      <td>${format(entry.params.uavSpeed, 2)}</td>
      <td>${format(entry.params.targetSpeed, 2)}</td>
      <td>${format(entry.params.senseRadius, 2)}</td>
      <td>${format(entry.params.captureRadius, 2)}</td>
      <td>${format(entry.params.safetyDistance, 2)}</td>
      <td><span class="result-tag ${entry.resultClass}">${entry.result}</span></td>
      <td>${entry.steps}</td>
      <td>
        <div class="table-actions">
          <button type="button" data-action="json" data-index="${index}">JSON</button>
          <button type="button" data-action="replay" data-index="${index}">回放</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function downloadRunJson(entry) {
  const payload = {
    params: entry.params,
    result: entry.result,
    steps: entry.steps,
    per_uav_cost: entry.perUavCost,
    records: entry.records
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `fast-capture-run-${entry.params.seed}-${entry.steps}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function stepSimulation() {
  const s = sim;
  if (!s || s.finished) return;

  const p = s.params;
  s.step += 1;
  s.time = s.step * DT;

  // 由参数派生的每步位移上限
  const maxTargetStep = p.targetSpeed * DT;
  const maxUavStep = p.uavSpeed * DT;

  // 目标：在右侧区域沿椭圆巡逻，角速度由 targetSpeed 决定。
  // 目标速度越大，巡逻越快、越难被围捕；轨迹始终有界，贴近论文图区域。
  const prevX = s.target.x;
  const prevY = s.target.y;
  s.target.angle += maxTargetStep * 0.9;
  const a = s.target.angle + s.target.phase;
  let nx = TARGET_START.x + Math.cos(a) * 0.85;
  let ny = TARGET_START.y + Math.sin(a) * 0.55;
  nx = clamp(nx, 7.0, 11.2);
  ny = clamp(ny, 1.7, 4.9);
  s.target.x = nx;
  s.target.y = ny;
  s.target.vx = nx - prevX;
  s.target.vy = ny - prevY;

  let stepCost = 0;
  let minClearance = Infinity;
  let cbfActiveCount = 0;
  let sensedCount = 0;
  const safeMargin = p.safetyDistance + p.slack * 1.2;
  const collisionGap = p.safetyDistance * 0.175;

  s.uavs.forEach((u, index) => {
    // 感知半径：进入感知范围才更新目标估计，否则沿用上次观测
    const distToTarget = distance(u, s.target);
    if (distToTarget <= p.senseRadius) {
      u.sensed = true;
      u.lastSeen.x = clamp(s.target.x + gaussian(s.rng) * p.noise, WORLD.min, WORLD.max);
      u.lastSeen.y = clamp(s.target.y + gaussian(s.rng) * p.noise, 0, WORLD.height);
    } else {
      u.sensed = false;
    }
    if (u.sensed) sensedCount += 1;

    // 围捕阵型：围绕自身观测目标点的圆周站位，缓慢旋转
    const orbitAngle = (index / s.uavs.length) * Math.PI * 2 + s.time * 0.30;
    const orbitRadius = p.captureRadius * 0.52 + 0.06 * Math.sin(s.time * 0.55 + index);
    const goal = {
      x: u.lastSeen.x + Math.cos(orbitAngle) * orbitRadius,
      y: u.lastSeen.y + Math.sin(orbitAngle) * orbitRadius
    };
    const gx = goal.x - u.x;
    const gy = goal.y - u.y;
    const gdist = Math.max(Math.hypot(gx, gy), 0.0001);
    const cruise = Math.min(maxUavStep * 0.70, gdist * 0.12);
    let vx = (gx / gdist) * cruise;
    let vy = (gy / gdist) * cruise;

    // 简化 CBF：障碍物安全缓冲
    let cbfActive = false;
    let collidedThisStep = false;
    s.obstacles.forEach((obs, obsIndex) => {
      const rx = u.x - obs.x;
      const ry = u.y - obs.y;
      const d = Math.max(Math.hypot(rx, ry), 0.0001);
      const clearance = Math.max(0, d - obs.r);
      if (clearance < minClearance) minClearance = clearance;
      const safe = obs.r + safeMargin;
      const influence = safe * 1.55;
      if (d < influence) {
        const strength = (influence - d) / influence;
        vx += (rx / d) * strength * 0.075;
        vy += (ry / d) * strength * 0.075;
        if (d < safe) cbfActive = true;
      }
      if (d < obs.r + collisionGap) collidedThisStep = true;
      const key = `${index}-${obsIndex}`;
      if (d < obs.r + collisionGap && !u.collided.has(key)) {
        u.collided.add(key);
        s.metrics.collisions += 1;
        pushLog(s, `无人机 ${u.id} 与障碍物近距离接触`);
      }
    });

    // 机间避碰与边界约束
    s.uavs.forEach((other, otherIndex) => {
      if (otherIndex === index) return;
      const dx = u.x - other.x;
      const dy = u.y - other.y;
      const d = Math.max(Math.hypot(dx, dy), 0.0001);
      if (d < 0.24) {
        vx += (dx / d) * (0.24 - d) * 0.36;
        vy += (dy / d) * (0.24 - d) * 0.36;
      }
    });
    if (u.x < 0.25) vx += (0.25 - u.x) * 0.25;
    if (u.x > WORLD.max - 0.25) vx -= (u.x - (WORLD.max - 0.25)) * 0.25;
    if (u.y < 0.25) vy += (0.25 - u.y) * 0.25;
    if (u.y > WORLD.height - 0.25) vy -= (u.y - (WORLD.height - 0.25)) * 0.25;

    const speedNow = Math.hypot(vx, vy);
    if (speedNow > maxUavStep) {
      vx = (vx / speedNow) * maxUavStep;
      vy = (vy / speedNow) * maxUavStep;
    }
    u.vx = vx;
    u.vy = vy;
    u.x = clamp(u.x + vx, 0.08, WORLD.max - 0.08);
    u.y = clamp(u.y + vy, 0.08, WORLD.height - 0.08);

    // 若进入障碍实体内部，向外投影
    s.obstacles.forEach((obs) => {
      const rx = u.x - obs.x;
      const ry = u.y - obs.y;
      const d = Math.max(Math.hypot(rx, ry), 0.0001);
      if (d < obs.r + 0.02) {
        u.x = clamp(obs.x + (rx / d) * (obs.r + 0.021), 0.08, WORLD.max - 0.08);
        u.y = clamp(obs.y + (ry / d) * (obs.r + 0.021), 0.08, WORLD.height - 0.08);
      }
    });

    if (cbfActive && !u.inCbf) s.metrics.cbfCount += 1;
    if (cbfActive) cbfActiveCount += 1;
    u.inCbf = cbfActive;
    if (collidedThisStep) s.metrics.violations += 1;

    u.history.push({ x: u.x, y: u.y });
    if (u.history.length > 700) u.history.shift();

    const effort = Math.hypot(vx, vy) / 0.034;
    stepCost += 0.42 * effort * effort + 0.12 + (cbfActive ? 0.18 : 0);

    s.records.push({
      step: s.step,
      uav: u.id,
      x: u.x,
      y: u.y,
      target_x: s.target.x,
      target_y: s.target.y,
      step_cost: stepCost,
      cbf_active: cbfActive ? 1 : 0,
      sensed: u.sensed ? 1 : 0,
      uav_speed: p.uavSpeed,
      target_speed: p.targetSpeed,
      sense_radius: p.senseRadius,
      capture_radius: p.captureRadius,
      safety_distance: p.safetyDistance
    });
  });

  s.target.history.push({ x: s.target.x, y: s.target.y });
  if (s.target.history.length > 700) s.target.history.shift();

  // 集体估计 = 各无人机观测均值
  const sensedUavs = s.uavs.filter((u) => u.sensed);
  if (sensedUavs.length) {
    s.estimate.x = sensedUavs.reduce((sum, u) => sum + u.lastSeen.x, 0) / sensedUavs.length;
    s.estimate.y = sensedUavs.reduce((sum, u) => sum + u.lastSeen.y, 0) / sensedUavs.length;
  }

  // 围捕判定由 captureRadius 决定
  const closeCount = s.uavs.filter((u) => distance(u, s.target) < p.captureRadius).length;
  const avgDistance = s.uavs.reduce((sum, u) => sum + distance(u, s.target), 0) / s.uavs.length;
  if (!s.captured && closeCount >= Math.min(3, s.uavs.length) && avgDistance < p.captureRadius * 1.16) {
    s.captured = true;
    s.captureStep = s.step;
    pushLog(s, `第 ${s.step} 步达到围捕条件（半径 ${format(p.captureRadius, 2)} m）`);
  }

  if (!Number.isFinite(minClearance)) minClearance = 3.0;

  s.metrics.stepCost = stepCost;
  s.metrics.totalCost += stepCost;
  s.costHistory.push(stepCost);
  if (s.costHistory.length > 160) s.costHistory.shift();
  s.cbfHistory.push(cbfActiveCount);
  if (s.cbfHistory.length > 160) s.cbfHistory.shift();
  s.clearanceHistory.push(minClearance);
  if (s.clearanceHistory.length > 160) s.clearanceHistory.shift();
  s.rewardHistory.push(s.metrics.totalCost);
  if (s.rewardHistory.length > 900) s.rewardHistory.shift();

  if (s.step >= p.horizon) {
    s.finished = true;
    s.running = false;
    pushLog(s, `回合结束：共 ${s.step} 步`);
    recordRun(s);
  }
}

/* ---------------- 绘制 ---------------- */

function drawTrajectory() {
  const prepared = canvasContext(els.trajectoryCanvas);
  if (!prepared || !sim) return;
  const { ctx, width, height } = prepared;
  const s = sim;
  const p = s.params;

  // 世界 12 x 6.8，等比映射到画布并居中
  const pad = 34;
  const availW = Math.max(width - pad * 2, 120);
  const availH = Math.max(height - pad * 2, 100);
  const worldW = WORLD.max - WORLD.min;
  const worldH = WORLD.height;
  const scale = Math.min(availW / worldW, availH / worldH);
  const pxW = worldW * scale;
  const pxH = worldH * scale;
  const ox = (width - pxW) / 2;
  const oy = (height - pxH) / 2;
  const toX = (x) => ox + (x - WORLD.min) * scale;
  const toY = (y) => oy + pxH - y * scale;

  // 白底
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(ox, oy, pxW, pxH);

  // 网格（浅蓝灰，对应 RViz 的 Grid）
  ctx.lineWidth = 1;
  for (let gx = 0; gx <= worldW; gx += 0.5) {
    const pos = toX(gx);
    ctx.beginPath();
    ctx.moveTo(pos, oy);
    ctx.lineTo(pos, oy + pxH);
    ctx.strokeStyle = Number.isInteger(gx)
      ? (gx % 2 === 0 ? 'rgba(120, 150, 185, 0.30)' : 'rgba(120, 150, 185, 0.16)')
      : 'rgba(140, 170, 200, 0.08)';
    ctx.stroke();
  }
  for (let gy = 0; gy <= worldH; gy += 0.5) {
    const pos = toY(gy);
    ctx.beginPath();
    ctx.moveTo(ox, pos);
    ctx.lineTo(ox + pxW, pos);
    ctx.strokeStyle = Number.isInteger(gy)
      ? (gy % 2 === 0 ? 'rgba(120, 150, 185, 0.30)' : 'rgba(120, 150, 185, 0.16)')
      : 'rgba(140, 170, 200, 0.08)';
    ctx.stroke();
  }

  // 坐标轴刻度
  ctx.font = '10px Consolas, monospace';
  ctx.fillStyle = '#6b7f96';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let gx = 0; gx <= worldW; gx += 2) ctx.fillText(String(gx), toX(gx), oy + pxH + 5);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let gy = 0; gy <= worldH; gy += 2) ctx.fillText(String(gy), ox - 6, toY(gy));

  // 障碍物（多边形，灰色）—— 对应 RViz 的 Obstacles
  s.obstacles.forEach((obs) => {
    const cx = toX(obs.x);
    const cy = toY(obs.y);
    const r = obs.r * scale;
    // 安全距离缓冲圈（虚线）
    ctx.beginPath();
    ctx.arc(cx, cy, (obs.r + p.safetyDistance) * scale, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(234, 160, 20, 0.35)';
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
    // 实体
    drawPolygon(ctx, obs, cx, cy, r);
    ctx.fillStyle = '#aab7c6';
    ctx.fill();
    ctx.strokeStyle = '#7f92a8';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  });

  // 感知范围（浅蓝半透明圆）—— 对应论文图中目标周围的浅蓝区域
  s.uavs.forEach((u) => {
    ctx.beginPath();
    ctx.arc(toX(u.x), toY(u.y), p.senseRadius * scale, 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(u.color, u.sensed ? 0.07 : 0.035);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(u.color, u.sensed ? 0.34 : 0.16);
    ctx.setLineDash([2, 5]);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
  });

  // 围捕半径（目标周围粉色虚线圈）
  const tx = toX(s.target.x);
  const ty = toY(s.target.y);
  ctx.beginPath();
  ctx.arc(tx, ty, p.captureRadius * scale, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.55)';
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.setLineDash([]);

  // 轨迹（UAV Path）—— 彩色实线
  s.uavs.forEach((u) => drawPath(ctx, u.history, toX, toY, hexToRgba(u.color, 0.9), 2.0, []));
  // 目标轨迹（虚线）
  drawPath(ctx, s.target.history, toX, toY, 'rgba(220, 38, 38, 0.55)', 1.4, [4, 3]);

  // 目标（红色圆点）
  drawGlowDot(ctx, tx, ty, 6, TARGET_COLOR, '#ffffff');
  ctx.fillStyle = '#b91c1c';
  ctx.font = '600 10px Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('TARGET', tx + 9, ty - 8);

  // 无人机（彩色圆点 + 速度方向箭头）
  s.uavs.forEach((u) => {
    const x = toX(u.x);
    const y = toY(u.y);
    drawGlowDot(ctx, x, y, 5, u.color, '#ffffff');
    ctx.fillStyle = u.color;
    ctx.font = '600 10px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`U${u.id}${u.sensed ? '' : '*'}`, x + 8, y - 6);
    const arrowScale = scale * 9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + u.vx * arrowScale, y - u.vy * arrowScale);
    ctx.strokeStyle = hexToRgba(u.color, 0.6);
    ctx.lineWidth = 1;
    ctx.stroke();
  });
}

function drawPolygon(ctx, obs, cx, cy, r) {
  ctx.beginPath();
  if (obs.shape === 'circle') {
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    return;
  }
  if (obs.shape === 'rect') {
    const w = obs.w * (r / obs.r);
    const h = obs.h * (r / obs.r);
    ctx.rect(cx - w / 2, cy - h / 2, w, h);
    return;
  }
  const sides = obs.shape === 'pentagon' ? 5 : 6;
  const start = -Math.PI / 2;
  for (let i = 0; i < sides; i += 1) {
    const a = start + (i / sides) * Math.PI * 2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawPath(ctx, points, toX, toY, color, lineWidth, dash) {
  if (!points || points.length < 2) return;
  ctx.beginPath();
  ctx.setLineDash(dash);
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = color;
  ctx.moveTo(toX(points[0].x), toY(points[0].y));
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(toX(points[i].x), toY(points[i].y));
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawGlowDot(ctx, x, y, radius, stroke, fill) {
  ctx.save();
  ctx.shadowColor = stroke;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}

function drawLineChart(canvas, values, color, labelPrefix) {
  const prepared = canvasContext(canvas);
  if (!prepared) return;
  const { ctx, width, height } = prepared;
  const pad = { left: 34, right: 10, top: 10, bottom: 18 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  const data = values && values.length ? values : [0];

  const maxValue = Math.max(...data, 0.001) * 1.12;
  const toX = (i) => pad.left + (i / Math.max(data.length - 1, 1)) * chartW;
  const toY = (v) => pad.top + chartH - (v / maxValue) * chartH;

  ctx.font = '9px Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 3; i += 1) {
    const y = pad.top + (i / 3) * chartH;
    const value = maxValue * (1 - i / 3);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.strokeStyle = 'rgba(120, 150, 185, 0.20)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#78899d';
    ctx.fillText(value >= 100 ? value.toFixed(0) : value.toFixed(1), pad.left - 5, y);
  }

  ctx.beginPath();
  data.forEach((value, index) => {
    const x = toX(index);
    const y = toY(value);
    if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.lineTo(toX(data.length - 1), pad.top + chartH);
  ctx.lineTo(toX(0), pad.top + chartH);
  ctx.closePath();
  const gradient = ctx.createLinearGradient(0, pad.top, 0, pad.top + chartH);
  gradient.addColorStop(0, hexToRgba(color, 0.22));
  gradient.addColorStop(1, hexToRgba(color, 0));
  ctx.fillStyle = gradient;
  ctx.fill();

  const lastX = toX(data.length - 1);
  const lastY = toY(data[data.length - 1]);
  ctx.beginPath();
  ctx.arc(lastX, lastY, 2.6, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = '#78899d';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(labelPrefix, pad.left, height - 3);
}

/* ---------------- UI 更新 ---------------- */

function updateStatusUI() {
  const badge = els.globalStatus;
  const runTag = els.metricRunTag;
  badge.className = 'status-badge';

  if (!sim) {
    badge.innerHTML = '<i></i> 就绪';
    runTag.textContent = '未开始';
    els.pauseBtn.textContent = '暂停';
    return;
  }
  if (sim.running) {
    badge.classList.add('running');
    badge.innerHTML = '<i></i> 运行中';
    runTag.textContent = '实时';
    els.pauseBtn.textContent = '暂停';
  } else if (sim.finished) {
    badge.classList.add('done');
    badge.innerHTML = '<i></i> 回合完成';
    runTag.textContent = '已完成';
    els.pauseBtn.textContent = '暂停';
  } else {
    badge.classList.add('paused');
    badge.innerHTML = '<i></i> 已暂停';
    runTag.textContent = sim.step > 0 ? '已暂停' : '待运行';
    els.pauseBtn.textContent = sim.step > 0 ? '继续' : '暂停';
  }
}

function updateMetricsUI() {
  if (!sim) return;
  const s = sim;
  const p = s.params;
  const horizon = p.horizon;

  els.stageSubtitle.textContent = `论文图布局 · ${p.uavs} 架无人机自左侧穿越障碍围捕右侧目标`;
  els.paramReadout.innerHTML =
    `当前参数：无人机 <b>${format(p.uavSpeed, 2)} m/s</b> · 目标 <b>${format(p.targetSpeed, 2)} m/s</b> · ` +
    `感知 <b>${format(p.senseRadius, 2)} m</b> · 围捕 <b>${format(p.captureRadius, 2)} m</b> · ` +
    `安全 <b>${format(p.safetyDistance, 2)} m</b>`;
  els.metricSteps.innerHTML = `${s.step} <small>/ ${horizon}</small>`;
  els.metricStepCost.textContent = format(s.metrics.stepCost);
  els.metricTotalCost.textContent = format(s.metrics.totalCost);
  els.metricCbfCount.textContent = String(s.metrics.cbfCount);
  els.metricViolations.textContent = String(s.metrics.violations);
  els.metricCollisions.textContent = String(s.metrics.collisions);
  els.costNow.textContent = format(s.metrics.stepCost);
  els.rewardNow.textContent = format(s.metrics.totalCost);
  els.overlayStep.textContent = `步数 ${s.step} / ${horizon}`;
  els.progressText.textContent = `${s.step} / ${horizon}`;
  els.progressFill.style.width = `${clamp((s.step / horizon) * 100, 0, 100)}%`;

  els.captureChip.className = 'chip';
  if (s.captured) {
    els.captureChip.classList.add('success');
    els.captureChip.textContent = `第 ${s.captureStep} 步完成围捕`;
    els.stageTitle.textContent = '围捕条件已满足';
  } else if (s.finished) {
    els.captureChip.classList.add('warning');
    els.captureChip.textContent = '回合结束，未围捕';
    els.stageTitle.textContent = '本轮未达到围捕条件';
  } else {
    els.captureChip.textContent = '等待围捕';
    els.stageTitle.textContent = '本轮达到围捕条件';
  }

  els.eventLog.innerHTML = s.logs.slice(0, 4).map((item) => `<li>[${item.step}] ${item.message}</li>`).join('');
  document.querySelectorAll('#legend [data-uav]').forEach((span, index) => {
    span.style.display = index < p.uavs ? '' : 'none';
  });
  updateStatusUI();
}

function renderAll() {
  drawTrajectory();
  if (sim) {
    drawLineChart(els.costChart, sim.costHistory, '#ea580c', '最近 160 步');
    drawLineChart(els.rewardChart, sim.rewardHistory, CYAN, '累计值');
    drawLineChart(els.costChartBig, sim.costHistory, '#ea580c', '时间 / s');
    drawLineChart(els.cbfChart, sim.cbfHistory, '#7c3aed', '时间 / s');
    drawLineChart(els.clearanceChart, sim.clearanceHistory, '#16a34a', '时间 / s');
    drawLineChart(els.rewardChartBig, sim.rewardHistory, CYAN, '时间 / s');
    els.bigCostNow.textContent = format(sim.metrics.stepCost);
    els.bigCbfNow.textContent = String(sim.cbfHistory.length ? sim.cbfHistory[sim.cbfHistory.length - 1] : 0);
    els.bigClearanceNow.textContent = `${format(sim.clearanceHistory.length ? sim.clearanceHistory[sim.clearanceHistory.length - 1] : 0)} m`;
    els.bigRewardNow.textContent = format(sim.metrics.totalCost);
    updateMetricsUI();
  }
}

/* ---------------- 运行控制 ---------------- */

function cancelLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function startLoop() {
  if (!sim || sim.finished) return;
  cancelLoop();
  sim.running = true;
  lastFrameTime = performance.now();
  stepAccumulator = 0;
  updateStatusUI();
  rafId = requestAnimationFrame(animationLoop);
}

function animationLoop(now) {
  if (!sim || !sim.running) return;
  const delta = Math.min(0.25, (now - lastFrameTime) / 1000);
  lastFrameTime = now;
  const speed = clamp(Number(els.speedInput.value) || params.speed, 1, 40);
  stepAccumulator += delta * speed;

  let iterations = 0;
  while (stepAccumulator >= 1 && iterations < 160) {
    stepSimulation();
    stepAccumulator -= 1;
    iterations += 1;
    if (!sim.running || sim.finished) break;
  }

  renderAll();
  if (sim.running && !sim.finished) {
    rafId = requestAnimationFrame(animationLoop);
  } else {
    cancelLoop();
    updateStatusUI();
  }
}

function applyParamsAndRun() {
  cancelLoop();
  params = readParams();
  sim = createSimulation(params);
  renderAll();
  startLoop();
}

function resetSimulation() {
  cancelLoop();
  sim = createSimulation(params);
  renderAll();
}

function togglePause() {
  if (!sim || sim.finished) return;
  if (sim.running) {
    sim.running = false;
    cancelLoop();
    pushLog(sim, '仿真已暂停');
    renderAll();
  } else {
    pushLog(sim, '仿真继续');
    startLoop();
  }
}

function singleStep() {
  if (!sim) sim = createSimulation(params);
  if (sim.running) {
    sim.running = false;
    cancelLoop();
  }
  if (!sim.finished) stepSimulation();
  renderAll();
}

function stopSimulation() {
  cancelLoop();
  sim = createSimulation(params);
  renderAll();
  pushLog(sim, '仿真已停止并重置');
  renderAll();
}

function exportCsv() {
  if (!sim || sim.records.length === 0) {
    window.alert('请先运行仿真，再导出数据。');
    return;
  }
  const headers = [
    'step', 'uav', 'x', 'y', 'target_x', 'target_y', 'step_cost', 'cbf_active', 'sensed',
    'uav_speed', 'target_speed', 'sense_radius', 'capture_radius', 'safety_distance'
  ];
  const lines = [headers.join(',')];
  sim.records.forEach((record) => {
    lines.push(headers.map((key) => record[key]).join(','));
  });
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `fast-capture-seed-${sim.params.seed}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/* ---------------- 事件绑定 ---------------- */

function bindEvents() {
  const rangeInputs = [
    els.uavSpeedInput, els.targetSpeedInput, els.senseRadiusInput, els.captureRadiusInput,
    els.safetyDistanceInput, els.obstaclesInput, els.uavsInput, els.noiseInput,
    els.slackInput, els.horizonInput, els.speedInput
  ];

  rangeInputs.forEach((input) => {
    input.addEventListener('input', () => {
      syncParamOutputs();
      if (input === els.speedInput) {
        params.speed = Number(input.value);
        return;
      }
      if (els.autoRunInput.checked) {
        clearTimeout(autoRunTimer);
        autoRunTimer = setTimeout(applyParamsAndRun, 320);
      }
    });
  });

  els.seedInput.addEventListener('change', () => {
    if (els.autoRunInput.checked) applyParamsAndRun();
  });

  els.runBtn.addEventListener('click', applyParamsAndRun);
  els.defaultBtn.addEventListener('click', () => {
    clearTimeout(autoRunTimer);
    writeParams(DEFAULT_PARAMS);
    applyParamsAndRun();
  });
  els.pauseBtn.addEventListener('click', togglePause);
  els.stepBtn.addEventListener('click', singleStep);
  els.stopBtn.addEventListener('click', stopSimulation);
  els.exportBtn.addEventListener('click', exportCsv);
  els.switchDemoBtn.addEventListener('click', () => { els.helpModal.hidden = false; });
  els.openAloneBtn.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  });

  els.runTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const entry = runHistory[Number(button.dataset.index)];
    if (!entry) return;
    if (button.dataset.action === 'json') {
      downloadRunJson(entry);
    } else {
      writeParams(entry.params);
      applyParamsAndRun();
    }
  });

  els.expandBtn.addEventListener('click', () => {
    document.body.classList.add('stage-expanded');
    els.closeExpandBtn.hidden = false;
    requestAnimationFrame(renderAll);
  });
  els.closeExpandBtn.addEventListener('click', () => {
    document.body.classList.remove('stage-expanded');
    els.closeExpandBtn.hidden = true;
    requestAnimationFrame(renderAll);
  });

  els.helpBtn.addEventListener('click', () => { els.helpModal.hidden = false; });
  els.closeHelpBtn.addEventListener('click', () => { els.helpModal.hidden = true; });
  els.helpModal.addEventListener('click', (event) => {
    if (event.target === els.helpModal) els.helpModal.hidden = true;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      els.helpModal.hidden = true;
      document.body.classList.remove('stage-expanded');
      els.closeExpandBtn.hidden = true;
      renderAll();
    }
  });

  const resizeObserver = new ResizeObserver(() => renderAll());
  resizeObserver.observe(els.trajectoryCanvas.parentElement);
  resizeObserver.observe(els.costChart.parentElement);
  resizeObserver.observe(els.rewardChart.parentElement);
  resizeObserver.observe(els.costChartBig.parentElement);
  resizeObserver.observe(els.cbfChart.parentElement);
  resizeObserver.observe(els.clearanceChart.parentElement);
  resizeObserver.observe(els.rewardChartBig.parentElement);
}

/* ---------------- 启动 ---------------- */

function init() {
  writeParams(DEFAULT_PARAMS);
  bindEvents();
  resetSimulation();
  renderAll();
  applyParamsAndRun();
}

init();
