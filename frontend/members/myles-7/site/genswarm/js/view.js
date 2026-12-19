"use strict";
const el = (id) => document.getElementById(id),
  cyan = "#52e4ff",
  green = "#51e1b2",
  amber = "#ffbc65",
  rose = "#ff758f",
  blue = "#70aaff";
const fixed = (x) => x.toFixed(2),
  num = (i) => String(i + 1).padStart(2, "0");
function surface(canvas) {
  const dpr = Math.min(2, window.devicePixelRatio || 1),
    w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (
    canvas.width !== Math.round(w * dpr) ||
    canvas.height !== Math.round(h * dpr)
  ) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const c = canvas.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  return { c, w, h };
}
function scaleOf(w, h) {
  return Math.min((w - 36) / 5.4, (h - 27) / 5.4);
}
function eventPoint(e) {
  const rect = el("world").getBoundingClientRect(),
    s = scaleOf(rect.width, rect.height);
  return [
    (e.clientX - rect.left - rect.width / 2) / s,
    (rect.top + rect.height / 2 - e.clientY) / s,
  ];
}
function draw(w, selected) {
  const { c, w: width, h } = surface(el("world")),
    s = scaleOf(width, h);
  if (s <= 0) return;
  const point = ([x, y]) => [width / 2 + x * s, h / 2 - y * s];
  function line(a, b, color, size = 1, dash = []) {
    c.beginPath();
    c.moveTo(...a);
    c.lineTo(...b);
    c.strokeStyle = color;
    c.lineWidth = size;
    c.setLineDash(dash);
    c.stroke();
    c.setLineDash([]);
  }
  function circle(p, r, stroke, fill, dash = []) {
    c.beginPath();
    c.arc(...p, r, 0, tau);
    c.fillStyle = fill;
    c.fill();
    c.strokeStyle = stroke;
    c.lineWidth = 1.2;
    c.setLineDash(dash);
    c.stroke();
    c.setLineDash([]);
  }
  function arrow(pos, v, color) {
    if (!v || norm(v) < 0.025) return;
    const a = point(pos),
      b = point(plus(pos, limit(mul(v, 0.62), 1.2))),
      angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    line(a, b, color, 2);
    for (const sign of [-1, 1])
      line(b, plus(b, polar(angle + sign * 0.47, -7)), color, 2);
  }
  const bg = c.createRadialGradient(
    width / 2,
    h / 2,
    0,
    width / 2,
    h / 2,
    Math.max(width, h) * 0.7,
  );
  bg.addColorStop(0, "#0c2944");
  bg.addColorStop(1, "#041223");
  c.fillStyle = bg;
  c.fillRect(0, 0, width, h);
  c.font = "11px Consolas,monospace";
  c.fillStyle = "#7695ad";
  c.textAlign = "center";
  for (let i = -5; i <= 5; i++) {
    const [x, y] = point([i / 2, i / 2]),
      color = i === 0 ? "#315774" : i % 2 ? "#112c45" : "#1a3852";
    line([x, 0], [x, h], color);
    line([0, y], [width, y], color);
    if (i % 2 === 0) {
      c.fillText(i / 2, x, h - 5);
      c.fillText(i / 2, 12, y + 4);
    }
  }
  c.strokeStyle = "#27516d";
  c.setLineDash([4, 5]);
  c.strokeRect(...point([-2.5, 2.5]), s * 5, s * 5);
  c.setLineDash([]);
  c.fillText("m", width - 11, h - 5);
  const focus = w.robots[selected];
  if (w.k === "shaping" && !w.recorded) {
    w.robots.forEach((r, i) => {
      if (i || w.p.shape !== 3)
        line(
          point(r.goal),
          point(w.robots[(i + w.robots.length - 1) % w.robots.length].goal),
          cyan + "77",
          1.2,
          [6, 5],
        );
    });
  }
  if (w.k === "flocking") {
    for (const r of w.robots)
      for (const b of r.neighbors)
        line(point(r.pos), point(b.pos), "#52e4ff23");
    if (!w.recorded)
      circle(point(focus.pos), w.p.near * s, cyan + "72", cyan + "08", [5, 6]);
    for (const b of focus.neighbors)
      line(point(focus.pos), point(b.pos), cyan + "99", 1.4);
  }
  if (w.target) {
    const q = point(w.target);
    if (w.p.radius) circle(q, s * w.p.radius, cyan + "bb", cyan + "09", [6, 5]);
    circle(q, 15 + Math.sin(w.t * 4) * 2, rose + "77", rose + "15");
    circle(q, 7, "#ffc0ca", rose);
    line(plus(q, [-11, 0]), plus(q, [11, 0]), "#ffe4ea");
    line(plus(q, [0, -11]), plus(q, [0, 11]), "#ffe4ea");
  }
  for (const o of w.obs) {
    const q = point(o.pos);
    circle(q, o.r * s, "#95a9bc", "#38516a");
    c.save();
    c.clip();
    for (let i = -2 * o.r * s; i < 2 * o.r * s; i += 6)
      line(plus(q, [i - 25, 25]), plus(q, [i + 25, -25]), "#69869f");
    c.restore();
  }
  if (w.k === "crossing" && !w.recorded)
    circle(
      point(focus.pos),
      s * (focus.r + w.p.safe),
      amber + "99",
      amber + "0c",
      [4, 5],
    );
  for (const [i, r] of w.robots.entries()) {
    const q = point(r.pos),
      active = selected === i,
      color = active ? green : cyan;
    if (r.goal) {
      const g = point(r.goal);
      if (active || w.k === "shaping")
        line(q, g, active ? green + "bb" : cyan + "50", 1, [4, 5]);
      if (w.k !== "flocking") circle(g, 4, active ? green : cyan, "#10364c");
    }
    if (el("trails").checked) {
      const trail = r.trail;
      for (let j = 1; j < trail.length; j++) {
        c.globalAlpha = (0.85 * j) / trail.length;
        line(point(trail[j - 1]), point(trail[j]), color, active ? 3 : 2);
      }
      c.globalAlpha = 1;
    }
  }
  if (w.target && w.k === "encircling")
    line(point(focus.pos), point(w.target), rose + "bb", 1.3, [3, 4]);
  arrow(focus.pos, focus.seek, blue);
  arrow(focus.pos, focus.avoid, amber);
  arrow(focus.pos, focus.next, green);
  w.robots.forEach((r, i) => {
    const q = point(r.pos),
      active = i === selected,
      color = active ? green : cyan;
    const radius = clamp(s * r.r, 6.5, 15);
    if (active) circle(q, radius + 6, green, green + "15");
    c.save();
    c.translate(...q);
    c.rotate(Math.atan2(-r.next[1], r.next[0]));
    c.shadowColor = color;
    c.shadowBlur = active ? 12 : 6;
    c.scale(radius, radius);
    c.beginPath();
    c.moveTo(1.2, 0);
    c.lineTo(-0.86, -0.83);
    c.lineTo(-0.5, 0);
    c.lineTo(-0.86, 0.83);
    c.closePath();
    c.fillStyle = color;
    c.fill();
    c.restore();
    c.font = "bold 11px Consolas,monospace";
    c.fillStyle = active ? green : "#c6e4fa";
    c.fillText(num(i), q[0], Math.max(11, q[1] - radius - 8));
  });
}
function plot(history) {
  const { c, w, h } = surface(el("plot"));
  if (!history.length || w < 1) return;
  const times = history.map((v) => v[0]),
    values = history.map((v) => v[1]),
    lo = Math.min(0, ...values),
    hi = Math.max(0.01, ...values);
  const first = times[0],
    last = times.at(-1);
  for (let i = 0; i <= 3; i++) {
    c.fillStyle = "#204059";
    c.fillRect(0, 5 + (i * (h - 10)) / 3, w, 1);
  }
  c.beginPath();
  history.forEach(([t, v]) =>
    c.lineTo(
      ((w - 3) * (t - first)) / Math.max(0.001, last - first),
      5 + ((hi - v) * (h - 10)) / (hi - lo),
    ),
  );
  c.lineWidth = 2;
  c.strokeStyle = cyan;
  c.stroke();
  c.lineTo(history.length > 1 ? w : 0, h);
  c.lineTo(0, h);
  c.closePath();
  const gradient = c.createLinearGradient(0, 0, 0, h);
  gradient.addColorStop(0, "#46d9f845");
  gradient.addColorStop(1, "#46d9f802");
  c.fillStyle = gradient;
  c.fill();
  el("start").textContent = first.toFixed(1) + " s";
  el("end").textContent = last.toFixed(1) + " s";
}
function stats(rows) {
  return rows
    .map(
      ([label, v]) =>
        '<div class="row stat"><span>' +
        label +
        "</span><b>" +
        v +
        "</b></div>",
    )
    .join("");
}
function describe(w, i, history) {
  const r = w.robots[i],
    v = norm(r.next),
    m = (n) => fixed(n) + " m";
  let label, explain, title, formula, rows;
  if (w.k === "encircling") {
    const d = distance(r.pos, w.target),
      gap = d - w.p.radius;
    label =
      Math.abs(gap) < 0.05
        ? "接近期望圆周"
        : gap > 0
          ? "位于包围圈外"
          : "位于包围圈内";
    explain =
      "当前距离" +
      (gap >= 0 ? "超过" : "低于") +
      "期望半径 " +
      m(Math.abs(gap)) +
      "。" +
      (w.recorded ? "" : "机器人追踪圆周上的移动分配点。");
    title = "径向误差";
    formula =
      "e = | ‖p − pₜ‖ − R |<br>| " +
      fixed(d) +
      " − " +
      fixed(w.p.radius) +
      " | = " +
      fixed(Math.abs(gap));
    rows = [
      ["目标距离", m(d)],
      ["期望半径", m(w.p.radius)],
      ["径向误差", m(Math.abs(gap))],
    ];
  } else if (w.k === "shaping" && !w.recorded) {
    label = r.error < 0.05 ? "已到达编队位置" : "向分配点靠拢";
    explain = "虚线连接机器人与分配点。位置偏差越小，趋近速度越低。";
    title = "目标趋近速度";
    formula =
      "v = min(v<sub>max</sub>, 3 ‖p* − p‖)<br>min(" +
      fixed(w.p.speed) +
      ", 3 × " +
      fixed(r.error) +
      ") ≈ " +
      fixed(norm(r.seek));
    rows = [
      ["位置偏差", m(r.error)],
      ["趋近速度", fixed(norm(r.seek)) + " m/s"],
      ["避障修正", fixed(norm(r.avoid)) + " m/s"],
    ];
  } else if (w.k === "flocking" && !w.recorded) {
    label = r.neighbors.length ? "与邻居协调速度" : "独立跟随目标";
    explain =
      "圆内有 " +
      r.neighbors.length +
      " 台邻居。" +
      (r.neighbors.length
        ? "根据邻居平均速度调整当前速度。"
        : "邻域内暂无其他机器人，对齐修正为零。");
    const delta = r.neighbors.length ? distance(r.align, r.v) : 0;
    title = "速度对齐修正";
    formula =
      "‖Δv‖ = k ‖v̄ − v‖<br>" +
      fixed(w.p.align) +
      " × " +
      fixed(delta) +
      " ≈ " +
      fixed(w.p.align * delta);
    rows = [
      ["邻域半径", m(w.p.near)],
      ["最近邻距离", m(r.min)],
      ["目标距离", m(r.error)],
    ];
  } else if (w.k === "crossing") {
    label =
      r.gap < 0
        ? "存在重叠"
        : r.avoid && norm(r.avoid) > 0.01
          ? "避障修正中"
          : "向对侧目标移动";
    explain =
      "净间距为中心距离减去双方半径。" +
      (w.recorded ? "虚线指向记录的终点。" : "橙色虚线圈显示避障触发范围。");
    const near = w.robots
      .concat(w.obs)
      .filter((b) => b !== r)
      .sort(
        (a, b) => distance(a.pos, r.pos) - a.r - distance(b.pos, r.pos) + b.r,
      )[0];
    title = "最小净间距";
    formula =
      "g = d − rᵢ − rⱼ<br>" +
      fixed(distance(r.pos, near.pos)) +
      " − " +
      fixed(r.r) +
      " − " +
      fixed(near.r) +
      " ≈ " +
      fixed(r.gap);
    rows = [
      ["剩余距离", m(r.error)],
      ["最小净间距", m(r.gap)],
      ["最近邻距离", m(r.min)],
    ];
  } else {
    label = "实验轨迹分析";
    explain =
      w.k === "shaping"
        ? "以所有机器人的平均位置为质心，观察队形展开程度。"
        : "连线表示相距 1 m 以内的机器人，观察局部聚集程度。";
    const center = average(w.robots.map((b) => b.pos)),
      a = diff(r.pos, center);
    title = "到集群质心的距离";
    formula =
      "d = ‖p − p̄‖<br>√(" +
      fixed(Math.abs(a[0])) +
      "² + " +
      fixed(Math.abs(a[1])) +
      "²) ≈ " +
      fixed(norm(a));
    rows = [
      ["质心距离", m(norm(a))],
      ["最近邻距离", m(r.min)],
      ["最小净间距", m(r.gap)],
    ];
  }
  rows.push([
    w.recorded ? "速度（差分估算）" : "限速后指令",
    w.recorded && !w.index ? "—" : fixed(v) + " m/s",
  ]);
  el("behavior").textContent = label;
  el("explain").textContent = explain;
  el("law").textContent = title;
  if (el("formula").dataset.content !== formula) {
    el("formula").innerHTML = formula;
    el("formula").dataset.content = formula;
  }
  const values = el("values");
  if (
    values.children.length !== rows.length ||
    rows.some(
      ([label], i) =>
        values.children[i].firstElementChild.textContent !== label,
    )
  )
    values.innerHTML = stats(rows);
  else
    rows.forEach(([, value], i) => {
      const cell = values.children[i].lastElementChild;
      if (cell.textContent !== value) cell.textContent = value;
    });
  const [name, value] = metric(w);
  el("indicator").textContent = name;
  el("reading").textContent = m(value);
  plot(history);
  el("clock").textContent =
    fixed(w.t) +
    " s" +
    (w.recorded ? " / " + fixed(records[w.k].frames.at(-1)[0]) + " s" : "");
}
