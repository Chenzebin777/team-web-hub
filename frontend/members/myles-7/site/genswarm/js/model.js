"use strict";
const scenes = {
  shaping: "几何编队",
  flocking: "集群跟随",
  encircling: "动态围捕",
  crossing: "避障对穿",
};
const fields = {
  count: ["机器人数量", 4, 16, 1, 8, " 台"],
  speed: ["最大速度", 0.2, 2, 0.1, 1, " m/s"],
  obstacles: ["障碍物数量", 0, 8, 1, 2, " 个"],
  gain: ["避障权重", 0, 3, 0.1, 1.2, ""],
  spin: ["旋转速度", 0, 0.6, 0.05, 0.2, " rad/s"],
  shape: ["队形", ["正多边形", "三角形", "方形", "直线"]],
  size: ["队形半径", 0.65, 1.9, 0.05, 1.35, " m"],
  pace: ["目标速度", 0, 1.2, 0.05, 0.35, " m/s"],
  near: ["邻域半径", 0.4, 2.4, 0.1, 1.25, " m"],
  align: ["对齐权重", 0, 2, 0.1, 0.7, ""],
  radius: ["围捕半径", 0.5, 1.65, 0.05, 1, " m"],
  ways: ["通行方向数", 2, 4, 1, 3, ""],
  safe: ["避障触发距离", 0.12, 0.65, 0.01, 0.35, " m"],
};
const extra = {
  shaping: ["shape", "size", "spin"],
  flocking: ["pace", "near", "align"],
  encircling: ["radius", "pace"],
  crossing: ["ways", "safe"],
};
const keysFor = (k) => ["count", "speed", ...extra[k], "obstacles", "gain"];
function defaults(k) {
  const p = Object.fromEntries(
    keysFor(k).map((id) => [id, fields[id][4] ?? 0]),
  );
  if (k === "shaping") p.obstacles = 0;
  if (k === "crossing") {
    p.count = 9;
    p.obstacles = 4;
  }
  return p;
}
const tau = Math.PI * 2,
  step = 1 / 60;
const plus = ([x, y], [a, b]) => [x + a, y + b],
  diff = ([x, y], [a, b]) => [x - a, y - b],
  mul = ([x, y], s) => [s * x, s * y];
const norm = (v) => Math.hypot(...v),
  distance = (a, b) => norm(diff(a, b)),
  polar = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
  limit = (v, m) => mul(v, Math.min(1, m / Math.max(1e-8, norm(v))));
const bound = (p, r) => p.map((x) => clamp(x, -r, r));
const average = (vs) =>
  mul(vs.reduce(plus, [0, 0]), 1 / Math.max(1, vs.length));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
function shapePoint(i, p) {
  const u = i / p.count;
  if (p.shape === 3) return [((2 * i) / (p.count - 1) - 1) * p.size, 0];
  if (!p.shape) return polar(tau * u + Math.PI / 2, p.size);
  const n = p.shape + 2,
    side = Math.floor(u * n),
    f = u * n - side;
  const corner = (j) =>
    polar((tau * j) / n + (n === 3 ? Math.PI / 2 : Math.PI / 4), p.size);
  return plus(mul(corner(side), 1 - f), mul(corner(side + 1), f));
}
function resizeObstacles(w) {
  const spots = [
    [1.47, 0.75],
    [-1.42, -0.72],
    [-0.54, 1.36],
    [0.54, -1.36],
    [1.66, -0.85],
    [-1.66, 0.85],
    [0.2, 0.4],
    [-0.3, -0.36],
  ];
  w.obs.length = Math.min(w.obs.length, w.p.obstacles);
  for (const pos of spots) {
    if (w.obs.length >= w.p.obstacles) break;
    if (w.obs.every((o) => distance(o.pos, pos) > 0.38))
      w.obs.push({ pos, r: 0.18 });
  }
}
function createWorld(k, p) {
  const w = {
    k,
    p,
    t: 0,
    rotation: 0,
    phase: 0,
    robots: [],
    obs: [],
    target: ["flocking", "encircling"].includes(k) ? [0, 0] : null,
  };
  resizeObstacles(w);
  for (let i = 0; i < p.count; i++) {
    const a = (tau * i) / p.count;
    let pos = polar(a + 0.48, 1.96 + 0.25 * Math.sin(3 * a)),
      goal = null;
    if (k === "flocking") {
      pos = plus([-1.14, -0.2], polar(a, 0.74 + 0.12 * Math.sin(i)));
      w.target = [0, -1.08];
    }
    if (k === "crossing") {
      const j = i % p.ways,
        lane =
          Math.floor(i / p.ways) - (Math.ceil((p.count - j) / p.ways) - 1) / 2;
      const theta = (tau * j) / p.ways + Math.PI / 2;
      const start = polar(theta, 2.06),
        offset = polar(theta + Math.PI / 2, lane * 0.32);
      pos = plus(start, offset);
      goal = diff(offset, start);
    }
    w.robots.push({ pos, goal, r: 0.078, v: [0, 0], trail: [] });
  }
  compute(w);
  return w;
}
function compute(w) {
  const { k, p, robots, target } = w;
  for (const [i, r] of robots.entries()) {
    const others = robots.filter((b) => b !== r);
    r.neighbors = others.filter((b) => distance(r.pos, b.pos) < (p.near ?? 1));
    r.min = Math.min(...others.map((b) => distance(r.pos, b.pos)));
    r.gap = Math.min(
      ...others.concat(w.obs).map((b) => distance(r.pos, b.pos) - r.r - b.r),
    );
    if (k === "shaping") {
      const [x, y] = shapePoint(i, p);
      r.goal = plus(polar(w.rotation, x), polar(w.rotation + Math.PI / 2, y));
    }
    if (k === "encircling")
      r.goal = plus(target, polar((tau * i) / p.count + w.t * 0.45, p.radius));
    if (k === "flocking") r.goal = target;
    const delta = diff(r.goal, r.pos);
    r.error = norm(delta);
    r.align = average(r.neighbors.map((b) => b.v));
    let seek = mul(
      delta,
      k === "shaping"
        ? 3
        : k === "encircling"
          ? 2.8
          : k === "flocking"
            ? 1.45
            : 2,
    );
    if (k === "flocking")
      seek = plus(
        seek,
        mul(diff(r.align, r.v), r.neighbors.length ? p.align : 0),
      );
    r.seek = limit(seek, p.speed);
    let avoid = [0, 0];
    for (const obj of others.concat(w.obs)) {
      const offset = diff(r.pos, obj.pos),
        d = norm(offset),
        gap = d - r.r - obj.r;
      const range = p.safe ?? (obj.goal && k === "flocking" ? 0.54 : 0.22);
      const unit = d > 1e-7 ? mul(offset, 1 / d) : polar(i * 2.4, 1);
      if (gap < range) {
        const f = (range - gap) / range;
        const side = dot(unit, r.seek) < 0 ? 0.65 : 0;
        avoid = plus(
          avoid,
          mul(
            plus(unit, mul([-unit[1], unit[0]], side)),
            f * f * p.gain * p.speed * 1.65,
          ),
        );
      }
    }
    r.avoid = avoid;
    r.next = limit(plus(r.seek, avoid), p.speed);
  }
}
function advance(w) {
  w.t += step;
  if (w.k === "shaping") w.rotation += step * w.p.spin;
  if (w.target && !w.drag) {
    w.phase += step * w.p.pace;
    w.target = plus(
      w.target,
      polar(w.phase * (w.k === "flocking" ? 0.86 : 1.6), w.p.pace * step),
    );
    w.target = bound(w.target, w.k === "encircling" ? 2.36 - w.p.radius : 2.15);
  }
  for (const r of w.robots) {
    r.v = r.next;
    r.pos = bound(plus(r.pos, mul(r.v, step)), 2.41);
  }
  if (
    w.k === "crossing" &&
    w.robots.every((r) => distance(r.pos, r.goal) < 0.12)
  )
    for (const r of w.robots) r.goal = mul(r.goal, -1);
  compute(w);
}
function recorded(k, index) {
  const { frames, entities, radius } = records[k],
    frame = frames[index],
    prev = frames[Math.max(0, index - 1)];
  const w = {
    k,
    t: frame[0],
    index,
    recorded: true,
    p: { radius },
    robots: [],
    obs: [],
    target: null,
  };
  entities.forEach(([type, r, goal], i) => {
    const pos = frame[i + 1];
    if (type === "Prey") {
      w.target = pos;
      return;
    }
    if (type === "Obstacle") {
      w.obs.push({ pos, r });
      return;
    }
    const v = index
      ? mul(diff(pos, prev[i + 1]), 1 / (frame[0] - prev[0]))
      : [0, 0];
    const trail = frames
      .slice(Math.max(0, index - 42), index + 1)
      .map((f) => f[i + 1]);
    w.robots.push({
      pos,
      r,
      goal,
      v,
      next: v,
      trail,
      error: goal ? distance(pos, goal) : 0,
    });
  });
  for (const r of w.robots) {
    const others = w.robots.filter((b) => b !== r);
    r.min = Math.min(...others.map((b) => distance(b.pos, r.pos)));
    r.gap = Math.min(
      ...others.concat(w.obs).map((b) => distance(b.pos, r.pos) - r.r - b.r),
    );
    r.neighbors = others.filter((b) => distance(b.pos, r.pos) < 1);
  }
  return w;
}
function metric(w) {
  const list = w.robots;
  if (w.k === "crossing")
    return ["最小净间距", Math.min(...list.map((r) => r.gap))];
  if (w.k === "flocking")
    return [
      "平均最近邻距离",
      list.reduce((v, r) => v + r.min, 0) / list.length,
    ];
  if (w.k === "encircling")
    return [
      "平均径向误差",
      list.reduce(
        (v, r) => v + Math.abs(distance(r.pos, w.target) - w.p.radius),
        0,
      ) / list.length,
    ];
  if (!w.recorded)
    return [
      "平均位置误差",
      list.reduce((v, r) => v + r.error, 0) / list.length,
    ];
  const center = average(list.map((r) => r.pos));
  return [
    "平均质心距离",
    list.reduce((v, r) => v + distance(r.pos, center), 0) / list.length,
  ];
}
