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
const camera = { z: 1, center: [0, 0], follow: false };
const teamColors = ["#6ccadd", "#d1b184", "#a89fe4", "#82c6ae"];
function scaleOf(w, h) {
  return (Math.min(w - 18, h - 18) / 5.35) * camera.z;
}
function eventPoint(e) {
  const b = el("world").getBoundingClientRect(),
    s = scaleOf(b.width, b.height);
  return plus(camera.center, [
    (e.clientX - b.left - b.width / 2) / s,
    (b.top + b.height / 2 - e.clientY) / s,
  ]);
}
function stroke(c, a, b, color, width = 1, dash = []) {
  c.beginPath();
  c.moveTo(...a);
  c.lineTo(...b);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.setLineDash(dash);
  c.stroke();
  c.setLineDash([]);
}
function disk(c, p, r, color, fill, width = 1) {
  c.beginPath();
  c.arc(...p, r, 0, tau);
  c.fillStyle = fill;
  c.fill();
  c.lineWidth = width;
  c.strokeStyle = color;
  c.stroke();
}
function arrow(c, a, b, color, width) {
  const length = distance(a, b);
  if (length < 2) return;
  const u = mul(diff(b, a), 1 / length),
    p = diff(b, mul(u, Math.min(8, length * 0.45))),
    side = mul([-u[1], u[0]], 3.8);
  stroke(c, a, p, color, width);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(...b);
  c.lineTo(...plus(p, side));
  c.lineTo(...diff(p, side));
  c.fill();
}
function draw(w, id, skill) {
  const { c, w: width, h } = surface(el("world")),
    scale = scaleOf(width, h);
  if (scale <= 0) return;
  const focus = w.robots[id],
    guides = el("guides").checked,
    point = ([x, y]) => [
      width / 2 + (x - camera.center[0]) * scale,
      h / 2 - (y - camera.center[1]) * scale,
    ];
  const active = guides ? skill : "";
  c.fillStyle = "#091726";
  c.fillRect(0, 0, width, h);
  const delta = camera.z > 1.7 ? 0.25 : 0.5;
  c.fillStyle = "#233547";
  for (let i = -2.5; i <= 2.51; i += delta)
    for (let j = -2.5; j <= 2.51; j += delta)
      c.fillRect(...point([i, j]), 1.5, 1.5);
  c.strokeStyle = "#1d3043";
  c.lineWidth = 1;
  c.strokeRect(...point([-2.5, 2.5]), scale * 5, scale * 5);
  if (w.k === "shaping") {
    c.beginPath();
    for (const g of w.points) c.lineTo(...point(g));
    if (w.p.shape !== 3) c.closePath();
    c.setLineDash([4, 6]);
    c.strokeStyle = "#658aa28a";
    c.stroke();
    c.setLineDash([]);
    if (guides)
      for (const r of w.robots) {
        disk(c, point(r.goal), 3, "#7396ac", "#162c40");
        stroke(c, point(r.pos), point(r.goal), "#80a7b165", 1, [3, 5]);
      }
  }
  if (w.k === "crossing") {
    for (const r of w.robots)
      disk(
        c,
        point(r.goal),
        scale * arrival,
        teamColors[r.slot % w.p.ways] + "64",
        teamColors[r.slot % w.p.ways] + "0e",
      );
  }
  if (w.k === "flocking" && guides) {
    disk(c, point(focus.pos), w.p.near * scale, "#4e879f88", "#64bac308");
    for (const b of focus.neighbors)
      stroke(c, point(focus.pos), point(b.pos), "#6298b17a", 1, [4, 5]);
    const q = point(w.centroid);
    disk(c, q, 4, green, "#0b1c28");
    arrow(c, q, point(plus(w.centroid, w.meanVelocity)), green, 2);
  }
  if (w.target) {
    const q = point(w.target);
    if (w.ring) {
      c.beginPath();
      c.arc(...q, w.p.radius * scale, 0, tau);
      c.setLineDash([6, 6]);
      c.strokeStyle = "#5999ae";
      c.stroke();
      c.setLineDash([]);
      if (guides) {
        const { start, gap } = w.ring;
        c.beginPath();
        c.moveTo(...q);
        c.arc(...q, w.p.radius * scale, -start - gap, -start);
        c.closePath();
        c.fillStyle = "#ecb66b24";
        c.fill();
        for (const r of w.robots) {
          const a = ((r.slot + 0.5) * tau) / w.p.count + w.t * 0.45;
          stroke(
            c,
            q,
            point(plus(w.target, polar(a, w.p.radius))),
            "#587d954a",
            1,
          );
        }
        stroke(c, q, point(focus.pos), "#eec98e", 1.3, [4, 4]);
        if (w.targetVelocity && w.p.motion !== 3 && !w.drag)
          arrow(
            c,
            q,
            point(plus(w.target, mul(w.targetVelocity, 0.6))),
            rose,
            1.5,
          );
      }
    }
    disk(c, q, 12, rose + "66", rose + "13");
    disk(c, q, 5.5, "#ffd6dd", "#fa8495");
  }
  for (const o of w.obs) {
    const p = point(o.pos),
      near = focus.closest === o && norm(focus.obstacle) > 0.001;
    disk(
      c,
      p,
      o.r * scale,
      near ? amber : "#62778a",
      near ? "#58453b" : "#304358",
    );
    if (guides && near)
      disk(
        c,
        p,
        (o.r + (w.p.safe ?? 0.22)) * scale,
        amber + "66",
        amber + "0a",
      );
  }
  if (el("trails").checked)
    for (const [i, r] of w.robots.entries()) {
      const color =
        w.k === "crossing"
          ? teamColors[i % w.p.ways]
          : i === id
            ? green
            : "#65c7dd";
      const trail = r.trail;
      for (let j = 1; j < trail.length; j++) {
        c.globalAlpha = ((i === id ? 0.55 : 0.28) * j) / trail.length;
        stroke(
          c,
          point(trail[j - 1]),
          point(trail[j]),
          color,
          i === id ? 2.1 : 1.45,
        );
      }
      c.globalAlpha = 1;
    }
  const pos = point(focus.pos);
  if (guides) {
    if (active === "avoid" || active === "separate") {
      const nearest = focus.closest;
      stroke(c, pos, point(nearest.pos), amber, 1.4, [4, 4]);
      disk(
        c,
        pos,
        (focus.r +
          (w.p.safe ?? (nearest.v && w.k === "flocking" ? 0.54 : 0.21))) *
          scale,
        amber + "66",
        amber + "0a",
      );
    } else if (!["sum", "limit", "align", "cohesion"].includes(active)) {
      stroke(c, pos, point(focus.goal), green + "aa", 1.2, [4, 4]);
      disk(c, point(focus.goal), 5, green, "#152d38");
    }
    const vectors = vectorList(focus, active);
    for (const [, v, color] of vectors)
      arrow(
        c,
        pos,
        point(plus(focus.pos, limit(mul(v, 0.83), 1.25))),
        color,
        2,
      );
  }
  const occupied = [];
  for (const i of [id, ...w.robots.map((_, j) => j).filter((j) => j !== id)]) {
    const r = w.robots[i],
      q = point(r.pos),
      color =
        r.gap < 0
          ? rose
          : i === id
            ? green
            : w.k === "crossing"
              ? teamColors[i % w.p.ways]
              : "#74cbe0";
    const rad = Math.max(5, scale * r.r);
    if (i === id) disk(c, q, rad + 5, green + "b3", green + "10", 1.3);
    disk(c, q, rad, color, "#122c40", 1.6);
    c.save();
    c.translate(...q);
    c.rotate(Math.atan2(-r.next[1], r.next[0]));
    c.scale(rad * 0.64, rad * 0.64);
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(1, 0);
    c.lineTo(-0.75, -0.7);
    c.lineTo(-0.45, 0);
    c.lineTo(-0.75, 0.7);
    c.closePath();
    c.fill();
    c.restore();
    if (i === id || guides) {
      c.font = "12px Consolas,monospace";
      c.textAlign = "center";
      c.fillStyle = i === id ? green : "#a8c1d2";
      for (const offset of [
        [0, -rad - 10],
        [rad + 15, 4],
        [-rad - 15, 4],
        [0, rad + 19],
      ]) {
        const label = plus(q, offset);
        if (
          label[1] < 13 ||
          label[1] > h - 4 ||
          label[0] < 10 ||
          label[0] > width - 10 ||
          occupied.some((l) => distance(l, label) < 20) ||
          w.robots.some((o) => distance(point(o.pos), label) < rad + 6)
        )
          continue;
        c.fillText(num(i), ...label);
        occupied.push(label);
        break;
      }
    }
  }
  const unit = scale > 155 ? 0.25 : 0.5;
  stroke(c, [17, h - 27], [17 + unit * scale, h - 27], "#7993a8", 1.5);
  c.textAlign = "left";
  c.font = "11px Consolas,monospace";
  c.fillStyle = "#95adbf";
  c.fillText(unit + " m", 17, h - 11);
}
