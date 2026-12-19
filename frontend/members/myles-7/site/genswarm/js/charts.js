"use strict";
const taskNames = {
  shaping: "编队位置偏差",
  flocking: "最近邻距离",
  encircling: "围捕径向误差",
  crossing: "距终点距离",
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
    const task =
      w.k === "encircling"
        ? Math.abs(distance(r.pos, w.target) - w.p.radius)
        : w.k === "flocking"
          ? r.min
          : r.error;
    return [r.pos, task, norm(r.next), r.gap];
  });
  const averageOf = (j) =>
    agents.reduce((sum, a) => sum + a[j], 0) / agents.length;
  return {
    time: w.t,
    obstacles: w.obs.map((o) => o.pos),
    agents,
    team: [
      null,
      averageOf(1),
      averageOf(2),
      Math.min(...agents.map((a) => a[3])),
    ],
    target: w.target,
  };
}
function sampleCharts(w) {
  samples.push(snapshot(w));
  if (samples.length > 601) samples.shift();
}
function resetCharts(w) {
  samples = [];
  hover = null;
  changed = true;
  sampleCharts(w);
  const names = ["平面轨迹", taskNames[w.k], "速度指令", "最小净间距"];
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
      for (const o of w.obs) {
        marker(point(o.pos), "#47627c", o.r * scale);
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
        ? "红色为目标 · 灰色为当前障碍"
        : "青色为其他机器人";
      return;
    }
    const series = data.flatMap((d) => [d.agents[id][index], d.team[index]]);
    const lo = Math.min(0, ...series),
      hi = Math.max(0.05, ...series),
      span = (hi - lo) * 1.08;
    const x = (t) => 46 + ((width - 62) * (t - start)) / (end - start),
      y = (v) => height - 28 - ((height - 46) * (v - lo)) / span;
    const color = [null, green, cyan, amber][index],
      unit = index === 2 ? " m/s" : " m";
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
      "机器人 " + num(id) + " · " + fixed(frame.time) + " s";
    labels[1].textContent =
      (index === 3 ? "集群最小 " : "集群平均 ") +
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
