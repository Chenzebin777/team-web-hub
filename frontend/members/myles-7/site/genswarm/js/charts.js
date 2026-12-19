"use strict";
const measures = {
  shaping: [
    ["编队位置偏差", " m"],
    ["实际速度", " m/s"],
    ["到达比例", "%", true],
  ],
  flocking: [
    ["方向一致性", "%", true],
    ["邻居数量", " 台"],
    ["最近邻距离", " m"],
  ],
  encircling: [
    ["围捕径向误差", " m"],
    ["最大角度间隙", "°", true],
    ["圆周覆盖率", "%", true],
  ],
  crossing: [
    ["到达比例", "%", true],
    ["避障修正", " m/s"],
    ["最小净间距", " m"],
  ],
};
let reference = null,
  edits = [];
function markChange(label, old, v) {
  if (label === fields.shape[0] || label === fields.motion[0]) {
    const names = fields[label === fields.shape[0] ? "shape" : "motion"][1];
    old = names[old];
    v = names[v];
  }
  const t = world.t,
    prev = edits.at(-1);
  if (prev && prev.label === label && t - prev.time < 0.45) {
    prev.time = t;
    prev.value = v;
  } else edits.push({ label, old, value: v, time: t });
  if (edits.length > 80) edits.shift();
  changed = true;
}
el("compare").onclick = () => {
  reference = reference
    ? null
    : samples.map((s) => [s.time, ...s.team.slice(1)]);
  el("compare").setAttribute("aria-pressed", !!reference);
  put("compare", reference ? "清除对比" : "保留本轮对比");
  changed = true;
  dirty = true;
};
const charts = ["paths", "task", "speedPlot", "clearance"].map((id) => {
  const card = document.createElement("article");
  card.innerHTML =
    '<div class="row"><h3></h3><output></output></div><canvas id="' +
    id +
    '"></canvas><div class="row caption"><span></span><span></span></div>';
  el("charts").append(card);
  return {
    canvas: card.querySelector("canvas"),
    name: card.querySelector("h3"),
    value: card.querySelector("output"),
    labels: card.querySelectorAll("span"),
  };
});
let samples = [],
  hover = null,
  visible = false,
  lastDraw = -1,
  previousAgent = -1,
  changed = true;
function snapshot(w) {
  const agents = w.robots.map((r) => {
    const q =
      w.k === "shaping"
        ? [r.error, norm(r.v), (100 * w.arrived) / w.p.count]
        : w.k === "flocking"
          ? [100 * w.polarization, r.neighbors.length, r.min]
          : w.k === "encircling"
            ? [
                Math.abs(distance(r.pos, w.target) - w.p.radius),
                (w.ring.gap * 360) / tau,
                w.ring.coverage,
              ]
            : [(100 * w.arrived) / w.p.count, norm(r.avoid), r.gap];
    return [r.pos, ...q];
  });
  const mean = (j) => agents.reduce((sum, a) => sum + a[j], 0) / agents.length;
  return {
    time: w.t,
    agents,
    team: [null, mean(1), mean(2), w.k === "crossing" ? w.minGap : mean(3)],
    target: w.target,
    obstacles: w.obs.map((o) => o.pos),
  };
}
function sampleCharts(w) {
  samples.push(snapshot(w));
  if (samples.length > 601) samples.shift();
}
function resetCharts(w) {
  if (el("charts").dataset.scene !== w.k) {
    reference = null;
    put("compare", "保留本轮对比");
    el("compare").setAttribute("aria-pressed", false);
  }
  el("charts").dataset.scene = w.k;
  edits = [];
  put("changes", "");
  put(
    "hint",
    "实线为选中机器人或集群指标，虚线为集群" +
      (w.k === "crossing" ? "平均修正量与最小净间距" : "平均值") +
      "。保留本轮后重置，可用紫色虚线对照同一仿真时间。" +
      (w.ring
        ? " 圆周覆盖率按每段角间隙与理想间隔的较小值求和，再除以 360°。"
        : ""),
  );
  samples = [];
  hover = null;
  changed = true;
  sampleCharts(w);
  const names = ["平面轨迹", ...measures[w.k].map((m) => m[0])];
  charts.forEach(({ canvas, name }, i) => {
    name.textContent = names[i];
    canvas.setAttribute("aria-label", names[i]);
  });
}
function updateCharts(w, id) {
  if (!visible) return;
  if (!changed && id === previousAgent && playing && w.t - lastDraw < 0.099)
    return;
  changed = false;
  previousAgent = id;
  lastDraw = w.t;
  const start = Math.max(0, w.t - Number(el("windowSize").value));
  const data = samples.filter(
    (s) => s.time >= start - 1e-8 && s.time < w.t - 1e-8,
  );
  data.push(snapshot(w));
  const end = Math.max(w.t, 1);
  const frame =
    hover === null
      ? data.at(-1)
      : data.reduce((a, b) =>
          Math.abs(a.time - hover) < Math.abs(b.time - hover) ? a : b,
        );
  const editsInView = edits.filter((e) => e.time >= start);
  const event =
    hover === null
      ? editsInView.at(-1)
      : editsInView.reduce(
          (a, e) =>
            !a || Math.abs(e.time - hover) < Math.abs(a.time - hover) ? e : a,
          null,
        );
  const baseline = (reference || []).filter(
    (s) => s[0] >= start && s[0] <= end,
  );
  let message = "";
  if (event) {
    const avg = (group) =>
      group.length
        ? fixed(group.reduce((a, b) => a + b.team[1], 0) / group.length)
        : "—";
    message =
      event.time.toFixed(1) +
      " s　" +
      event.label +
      " " +
      event.old +
      " → " +
      event.value +
      "　" +
      measures[w.k][0][0] +
      "（前后各 3 秒均值） " +
      avg(data.filter((d) => d.time < event.time && d.time >= event.time - 3)) +
      " → " +
      avg(
        data.filter((d) => d.time >= event.time && d.time <= event.time + 3),
      ) +
      measures[w.k][0][1];
  }
  put("changes", message);
  charts.forEach((chart, index) => {
    const { canvas, labels, value } = chart;
    const { c, w: width, h: height } = surface(canvas);
    const axis = (x1, y1, x2, y2, color) => {
      c.strokeStyle = color;
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
    };
    function trace(points, color, size, dashed = false) {
      c.beginPath();
      for (const [x, y] of points) c.lineTo(x, y);
      c.strokeStyle = color;
      c.lineWidth = size;
      c.setLineDash(dashed ? [5, 4] : []);
      c.stroke();
      c.setLineDash([]);
    }
    function marker([x, y], color, r) {
      c.fillStyle = color;
      c.beginPath();
      c.arc(x, y, r, 0, tau);
      c.fill();
    }
    const grid = "#193853",
      muted = "#9abbd5";
    c.font = "12px Consolas, monospace";
    c.fillStyle = muted;
    const active = frame.agents[id];
    if (!index) {
      const scale = Math.min((height - 34) / 5, (width - 68) / 5);
      const point = ([x, y]) => [width / 2 + x * scale, height / 2 - y * scale];
      c.textAlign = "center";
      const extent = Math.floor((width - 48) / scale);
      for (let n = -extent; n <= extent; n++) {
        const [x, y] = point([n / 2, n / 2]),
          color = n === 0 ? "#426583" : grid;
        axis(x, 10, x, height - 13, color);
        if (Math.abs(n) <= 5) axis(24, y, width - 16, y, color);
        if (n % 2 === 0) {
          c.fillText(n / 2, x, height - 3);
          if (Math.abs(n) <= 5) c.fillText(n / 2, 14, y + 4);
        }
      }
      c.fillText("x/m", width - 23, height / 2 - 8);
      c.fillText("y/m", width / 2 + 22, 14);
      for (const pos of frame.obstacles) {
        marker(point(pos), "#47627c", 0.18 * scale);
      }
      for (const i of [...w.robots.keys()].filter((i) => i !== id).concat(id)) {
        const color = i === id ? green : cyan + "88";
        trace(
          data.map((d) => point(d.agents[i][0])),
          color,
          i === id ? 2.4 : 1.2,
        );
        marker(point(frame.agents[i][0]), color, i === id ? 4.5 : 2.7);
      }
      if (frame.target) {
        trace(
          data.map((d) => point(d.target)),
          rose,
          1.5,
          true,
        );
        marker(point(frame.target), rose, 4);
      }
      value.textContent = "(" + active[0].map(fixed).join(", ") + ") m";
      labels[0].textContent =
        "机器人 " + num(id) + " · " + fixed(frame.time) + " s";
      labels[1].textContent = w.target
        ? "红色为目标 · 灰色为该时刻障碍"
        : "青色为其他机器人";
      return;
    }
    const [, unit, collective] = measures[w.k][index - 1];
    const series = data
      .flatMap((d) => [d.agents[id][index], d.team[index]])
      .concat(baseline.map((s) => s[index]));
    const lo = Math.min(0, ...series),
      hi = Math.max(0.05, ...series),
      span = (hi - lo) * 1.08;
    const x = (t) => 46 + ((width - 62) * (t - start)) / (end - start),
      y = (v) => height - 28 - ((height - 46) * (v - lo)) / span;
    const color = [null, green, cyan, amber][index];
    canvas.range = [start, end];
    for (let j = 0; j <= 4; j++) {
      const t = start + ((end - start) * j) / 4,
        v = lo + (span * j) / 4;
      axis(x(t), 14, x(t), height - 28, grid);
      axis(46, y(v), width - 16, y(v), grid);
      c.textAlign = "center";
      c.fillText(
        t.toFixed(1) + (j === 4 ? " s" : ""),
        x(t) - (j === 4 ? 7 : 0),
        height - 9,
      );
      c.textAlign = "right";
      c.fillText(fixed(v), 40, y(v) + 4);
    }
    if (lo < 0) axis(46, y(0), width - 16, y(0), rose);
    for (const e of editsInView)
      axis(x(e.time), 14, x(e.time), height - 28, "#efb5628a");
    if (baseline.length)
      trace(
        baseline.map((b) => [x(b[0]), y(b[index])]),
        "#b9a0eb",
        2,
        true,
      );
    if (!collective)
      trace(
        data.map((d) => [x(d.time), y(d.team[index])]),
        "#a3b6d0",
        1.6,
        true,
      );
    trace(
      data.map((d) => [x(d.time), y(d.agents[id][index])]),
      color,
      2.1,
    );
    const px = x(frame.time);
    if (hover !== null) axis(px, 14, px, height - 28, "#d7edff99");
    marker([px, y(frame.team[index])], "#a3b6d0", 3);
    marker([px, y(active[index])], color, 4);
    value.style.color = color;
    value.textContent = fixed(active[index]) + unit;
    labels[0].textContent =
      (collective ? "集群" : "机器人 " + num(id)) +
      " · " +
      fixed(frame.time) +
      " s";
    labels[1].textContent = collective
      ? baseline.length
        ? "紫线为对比轮次"
        : "集群指标"
      : (index === 3 && w.k === "crossing" ? "集群最小 " : "集群平均 ") +
        fixed(frame.team[index]) +
        unit;
  });
}
function redrawCharts() {
  changed = true;
  dirty = true;
}
function connectCharts() {
  el("windowSize").onchange = () => {
    hover = null;
    redrawCharts();
  };
  for (const { canvas } of charts.slice(1)) {
    canvas.onpointermove = canvas.onpointerdown = (e) => {
      if (!canvas.range) return;
      const [start, end] = canvas.range;
      hover =
        start +
        clamp((e.offsetX - 46) / (canvas.clientWidth - 62), 0, 1) *
          (end - start);
      redrawCharts();
    };
    canvas.onpointerleave = () => {
      hover = null;
      redrawCharts();
    };
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    redrawCharts();
  }).observe(el("charts"));
  new ResizeObserver(redrawCharts).observe(el("charts"));
}
