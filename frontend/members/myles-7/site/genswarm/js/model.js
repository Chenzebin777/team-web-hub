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
  shape: ["队形", ["正多边形", "三角形", "方形", "直线", "五角星", "箭头"]],
  size: ["队形尺寸", 0.65, 1.9, 0.05, 1.35, " m"],
  pace: ["目标速度", 0, 1.2, 0.05, 0.35, " m/s"],
  near: ["邻域半径", 0.4, 2.4, 0.1, 1.25, " m"],
  align: ["对齐权重", 0, 2, 0.1, 0.7, ""],
  radius: ["围捕半径", 0.5, 1.65, 0.05, 1, " m"],
  motion: ["目标运动", ["环形", "折返", "变速", "手动"]],
  ways: ["通行方向数", 2, 4, 1, 3, ""],
  safe: ["避障触发距离", 0.12, 0.65, 0.01, 0.35, " m"],
};
const extra = {
  shaping: ["shape", "size", "spin"],
  flocking: ["pace", "near", "align"],
  encircling: ["radius", "pace", "motion"],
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
const robotRadius = 0.078,
  arrival = 0.12;
function shapePoint(i, p) {
  const u = i / p.count;
  if (p.shape === 3) return [((2 * i) / (p.count - 1) - 1) * p.size, 0];
  if (!p.shape) return polar(tau * u + Math.PI / 2, p.size);
  const arrow = [
    [0, 1],
    [0.95, 0.05],
    [0.34, 0.05],
    [0.34, -0.92],
    [-0.34, -0.92],
    [-0.34, 0.05],
    [-0.95, 0.05],
  ];
  const n = p.shape === 5 ? 7 : p.shape === 4 ? 10 : p.shape + 2;
  const vertex = (j) =>
    p.shape === 5
      ? arrow[j % n]
      : polar(
          (tau * j) / n + (n === 4 ? Math.PI / 4 : Math.PI / 2),
          p.shape === 4 && j % 2 ? 0.44 : 1,
        );
  const side = Math.floor(u * n),
    f = u * n - side;
  return mul(plus(mul(vertex(side), 1 - f), mul(vertex(side + 1), f)), p.size);
}
function rotated(v, angle) {
  return plus(polar(angle, v[0]), polar(angle + Math.PI / 2, v[1]));
}
function formation(w) {
  return w.robots.map((_, i) =>
    plus(w.center, rotated(shapePoint(i, w.p), w.rotation)),
  );
}
function assignFormation(w) {
  const points = formation(w),
    n = points.length;
  const cost = w.robots.map((r) => points.map((p) => distance(r.pos, p)));
  const zeros = () => Array(n + 1).fill(0);
  const u = zeros(),
    v = zeros(),
    match = zeros(),
    prev = zeros();
  for (let i = 1; i <= n; i++) {
    match[0] = i;
    const used = zeros(),
      best = zeros().fill(Infinity);
    let j = 0;
    do {
      used[j] = 1;
      let next = 0,
        delta = Infinity;
      for (let t = 1; t <= n; t++)
        if (!used[t]) {
          const d = cost[match[j] - 1][t - 1] - u[match[j]] - v[t];
          if (d < best[t]) {
            best[t] = d;
            prev[t] = j;
          }
          if (best[t] < delta) {
            delta = best[t];
            next = t;
          }
        }
      for (let t = 0; t <= n; t++)
        if (used[t]) {
          u[match[t]] += delta;
          v[t] -= delta;
        } else best[t] -= delta;
      j = next;
    } while (match[j]);
    do {
      const k = prev[j];
      match[j] = match[k];
      j = k;
    } while (j);
  }
  for (let j = 1; j <= n; j++) w.robots[match[j] - 1].slot = j - 1;
  const spacing = Math.min(
    ...points.flatMap((a, i) => points.slice(i + 1).map((b) => distance(a, b))),
  );
  w.minSize = (2 * robotRadius * w.p.size) / spacing;
}
function allowed(w, pos, r, except) {
  return (
    pos.every((x) => Math.abs(x) <= 2.5 - r) &&
    [...w.robots, ...w.obs].every(
      (o) => o === except || distance(o.pos, pos) >= r + o.r + 0.018,
    )
  );
}
function freePoint(w, preferred, r) {
  if (allowed(w, preferred, r)) return preferred;
  for (let j = 1; j <= 500; j++) {
    const candidate = bound(
      plus(preferred, polar(2.4 * j, 0.13 * Math.sqrt(j))),
      2.45 - r,
    );
    if (allowed(w, candidate, r)) return candidate;
  }
  throw Error("没有可用的初始位置");
}
function resizeObstacles(w) {
  const spots = [
    [1.35, 0.65],
    [-1.25, -0.72],
    [-0.54, 1.32],
    [0.54, -1.32],
    [1.43, -0.78],
    [-1.43, 0.78],
    [0.2, 0.4],
    [-0.3, -0.36],
  ];
  w.obs.length = Math.min(w.obs.length, w.p.obstacles);
  while (w.obs.length < w.p.obstacles) {
    const pos = freePoint(w, spots[w.obs.length], 0.18);
    w.obs.push({ pos, r: 0.18, home: pos });
  }
}
function createWorld(k, p, layout = null) {
  const w = {
    k,
    p,
    t: 0,
    rotation: 0,
    phase: 0,
    center: [0, 0],
    robots: [],
    obs: [],
    rounds: 0,
    leg: 0,
    drag: false,
    moving: false,
    target:
      k === "encircling" ? [0, -0.48] : k === "flocking" ? [0, -1.08] : null,
  };
  if (layout)
    w.obs = layout.map((o) => ({ pos: o.home, home: o.home, r: o.r }));
  for (let i = 0; i < p.count; i++) {
    const a = (tau * i) / p.count;
    let pos = polar(a + 0.42, 1.96 + 0.24 * Math.sin(3 * a)),
      goal = null;
    if (k === "flocking")
      pos = plus([-1.1, -0.28], polar(a, 0.72 + 0.12 * Math.sin(i)));
    if (k === "crossing") {
      const j = i % p.ways,
        lane =
          Math.floor(i / p.ways) - (Math.ceil((p.count - j) / p.ways) - 1) / 2;
      pos = polar((tau * j) / p.ways + Math.PI / 2 + lane * 0.207, 2.25);
      goal = mul(pos, -1);
    }
    w.robots.push({
      pos: freePoint(w, pos, robotRadius),
      home: pos,
      goal,
      slot: i,
      r: robotRadius,
      v: [0, 0],
      trail: [],
      stuck: 0,
      arrived: false,
    });
  }
  resizeObstacles(w);
  if (k === "shaping") assignFormation(w);
  compute(w);
  return w;
}
function ringStats(w) {
  const ordered = w.robots
    .map((r, i) => {
      const [x, y] = diff(r.pos, w.target);
      return { angle: Math.atan2(y, x), i };
    })
    .sort((a, b) => a.angle - b.angle);
  const gaps = ordered.map(
    (a, j) =>
      (j + 1 === ordered.length
        ? ordered[0].angle + tau
        : ordered[j + 1].angle) - a.angle,
  );
  const largest = Math.max(...gaps),
    index = gaps.indexOf(largest);
  w.ring = {
    start: ordered[index].angle,
    gap: largest,
    inside: largest < Math.PI,
    coverage:
      (100 * gaps.reduce((v, d) => v + Math.min(d, tau / gaps.length), 0)) /
      tau,
  };
  for (const [j, a] of ordered.entries()) w.robots[a.i].angularGap = gaps[j];
}
function compute(w) {
  const { k, p, robots, target } = w;
  if (k === "encircling") ringStats(w);
  if (k === "shaping") w.points = formation(w);
  w.centroid = average(robots.map((r) => r.pos));
  w.meanVelocity = average(robots.map((r) => r.v));
  for (const [i, r] of robots.entries()) {
    const others = robots.filter((b) => b !== r);
    const near = others.filter((b) => distance(r.pos, b.pos) < (p.near ?? 1));
    r.neighbors = near;
    if (k === "shaping") r.goal = w.points[r.slot];
    if (k === "encircling")
      r.goal = plus(target, polar((tau * i) / p.count + w.t * 0.45, p.radius));
    if (k === "flocking") r.goal = target;
    r.error = distance(r.goal, r.pos);
    r.align = average(near.map((b) => b.v));
    r.alignment =
      k === "flocking" && near.length
        ? mul(diff(r.align, r.v), p.align)
        : [0, 0];
    r.cohesion =
      k === "flocking" && near.length
        ? mul(diff(average(near.map((b) => b.pos)), r.pos), 0.48)
        : [0, 0];
    const factor = {
      shaping: 3,
      flocking: 1.45,
      encircling: 2.8,
      crossing: 2.6,
    }[k];
    r.seek = limit(mul(diff(r.goal, r.pos), factor), p.speed);
    r.separation = [0, 0];
    r.obstacle = [0, 0];
    r.min = Infinity;
    r.gap = Infinity;
    for (const obj of others.concat(w.obs)) {
      const robot = !!obj.v,
        offset = diff(r.pos, obj.pos),
        d = norm(offset),
        gap = d - r.r - obj.r;
      if (robot) r.min = Math.min(r.min, d);
      if (gap < r.gap) {
        r.gap = gap;
        r.closest = obj;
      }
      let range = p.safe ?? (k === "flocking" && robot ? 0.5 : 0.21);
      if (k === "crossing" && robot)
        range = Math.min(range, 0.185 + 0.5 * r.error);
      if (gap >= range) continue;
      const radial = d > 1e-7 ? mul(offset, 1 / d) : polar(i * 2.4, 1);
      const lateral = [-radial[1], radial[0]];
      const side = dot(radial, r.seek) < -0.01 ? (robot ? 0.75 : 1.25) : 0;
      const gain = ((range - gap) / range) ** 2 * p.gain * p.speed * 1.8;
      const key = robot ? "separation" : "obstacle";
      r[key] = plus(r[key], mul(plus(radial, mul(lateral, side)), gain));
    }
    r.avoid = plus(r.obstacle, r.separation);
    r.bypass = r.stuck > 0.45 ? mul([-r.seek[1], r.seek[0]], 1.3) : [0, 0];
    r.sum = [r.seek, r.cohesion, r.alignment, r.avoid, r.bypass].reduce(plus);
    r.capped = limit(r.sum, p.speed);
    const dv = diff(r.capped, r.v);
    r.next = limit(
      plus(r.v, limit(mul(dv, k === "flocking" ? 0.075 : 0.28), step * 6)),
      p.speed,
    );
    r.arrived = r.error < (k === "crossing" ? arrival : 0.1);
  }
  w.minGap = Math.min(...robots.map((r) => r.gap));
  w.arrived = robots.filter((r) => r.arrived).length;
  w.polarization = norm(
    average(robots.map((r) => mul(r.v, 1 / Math.max(0.001, norm(r.v))))),
  );
}
function moveTarget(w) {
  if (!w.target || w.drag || w.p.motion === 3) return;
  const p = w.p;
  w.phase += step * p.pace;
  let heading = w.phase * (w.k === "flocking" ? 0.86 : 1.6),
    speed = p.pace;
  if (p.motion === 1)
    heading = Math.floor((w.phase + 1.4) / 2.8) % 2 ? Math.PI : 0;
  if (p.motion === 2) speed *= 0.65 + 0.35 * Math.sin(w.phase * 3);
  w.targetVelocity = polar(heading, speed);
  w.target = bound(
    plus(w.target, mul(w.targetVelocity, step)),
    w.k === "encircling" ? 2.4 - p.radius : 2.15,
  );
}
function integrate(w) {
  for (const r of w.robots) {
    r.previous = r.pos;
    r.pos = bound(plus(r.pos, mul(r.next, step)), 2.42);
  }
  for (let pass = 0; pass < 4; pass++) {
    let modified = false;
    for (let i = 0; i < w.robots.length; i++) {
      const a = w.robots[i];
      for (let j = i + 1; j < w.robots.length + w.obs.length; j++) {
        const b =
          j < w.robots.length ? w.robots[j] : w.obs[j - w.robots.length];
        const dx = a.pos[0] - b.pos[0],
          dy = a.pos[1] - b.pos[1],
          min = a.r + b.r + 0.001;
        if (dx * dx + dy * dy >= min * min) continue;
        const d = Math.hypot(dx, dy),
          shift = mul(
            [dx, dy],
            (min - d) / (Math.max(1e-9, d) * (b.v ? 2 : 1)),
          );
        a.pos = bound(plus(a.pos, shift), 2.42);
        if (b.v) b.pos = bound(diff(b.pos, shift), 2.42);
        modified = true;
      }
    }
    if (!modified) break;
  }
  for (const r of w.robots) {
    r.v = mul(diff(r.pos, r.previous), 1 / step);
    if (w.k === "crossing") {
      const progress = r.error - distance(r.goal, r.pos);
      r.stuck = !r.arrived && progress < 0.00012 ? r.stuck + step : 0;
      if (r.stuck > 1.5) r.stuck = 0;
    }
  }
}
function advance(w) {
  w.t += step;
  if (w.k === "shaping") w.rotation += step * w.p.spin;
  moveTarget(w);
  if (w.moving)
    for (const [i, o] of w.obs.entries()) {
      const candidate = plus(o.home, [0.24 * Math.sin(w.t * 0.8 + i), 0]);
      const pos = plus(o.pos, limit(diff(candidate, o.pos), step * 0.22));
      if (allowed(w, pos, o.r, o)) o.pos = pos;
    }
  integrate(w);
  if (
    w.k === "crossing" &&
    w.robots.every((r) => distance(r.pos, r.goal) < arrival)
  ) {
    w.rounds++;
    w.leg = w.t;
    for (const r of w.robots) {
      r.goal = w.rounds % 2 ? r.home : mul(r.home, -1);
      r.stuck = 0;
    }
  }
  compute(w);
}
function metric(w) {
  const mean = (fn) =>
    w.robots.reduce((v, r) => v + fn(r), 0) / w.robots.length;
  switch (w.k) {
    case "shaping":
      return ["平均位置误差", mean((r) => r.error), "m"];
    case "flocking":
      return ["方向一致性", 100 * w.polarization, "%"];
    case "encircling":
      return [
        "平均径向误差",
        mean((r) => Math.abs(distance(r.pos, w.target) - w.p.radius)),
        "m",
      ];
    case "crossing":
      return ["本轮已到达", w.arrived, " / " + w.p.count];
  }
}
