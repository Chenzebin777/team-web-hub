"use strict";
let key = "shaping",
  live = createWorld(key, defaults(key)),
  world = live,
  selected = 0,
  playing = true,
  historyLive = [],
  historyReplay = [],
  elapsed = 0,
  drag = null,
  ticks = 0,
  dirty = true;
const nav = document.querySelector("nav"),
  seek = el("seek");

function play(on) {
  playing = on;
  el("play").textContent = on ? "暂停" : "播放";
  dirty = true;
}
function paint() {
  draw(world, selected);
  const history = world.recorded
    ? historyReplay.slice(0, world.index + 1)
    : historyLive.slice(-150);
  if (!history.length || history.at(-1)[0] !== world.t)
    history.push([world.t, metric(world)[1]]);
  else history[history.length - 1] = [world.t, metric(world)[1]];
  describe(world, selected, history);
  dirty = false;
}
function refreshAgent() {
  selected = Math.min(world.robots.length - 1, selected);
  el("agent").innerHTML = world.robots
    .map((_, i) => '<option value="' + i + '">机器人 ' + num(i) + "</option>")
    .join("");
  el("agent").value = selected;
}
function updateField(id) {
  const input = el(id),
    val = world.p[id],
    [, , , stepSize, , unit] = fields[id];
  input.value = val;
  if (id !== "shape")
    el(id + "Val").textContent =
      val.toFixed(stepSize === 1 ? 0 : stepSize === 0.1 ? 1 : 2) + unit;
}
function buildField(id) {
  const [label, min, max, inc] = fields[id],
    div = document.createElement("div");
  div.className = "field";
  if (id === "shape") {
    div.innerHTML =
      "<label>" +
      label +
      '<select id="shape">' +
      min
        .map((v, i) => '<option value="' + i + '">' + v + "</option>")
        .join("") +
      "</select></label>";
  } else {
    div.innerHTML =
      '<label for="' +
      id +
      '">' +
      label +
      '<output id="' +
      id +
      'Val"></output></label><input type="range" id="' +
      id +
      '" min="' +
      min +
      '" max="' +
      max +
      '" step="' +
      inc +
      '">';
  }
  el("inputs").append(div);
  updateField(id);
  const input = el(id);
  if (id === "count" || id === "ways") {
    input.oninput = () => {
      el(id + "Val").textContent = input.value + fields[id][5];
    };
    input.onchange = () => {
      world.p[id] = +input.value;
      updateField(id);
      resetLive();
    };
    return;
  }
  input.oninput = () => {
    world.p[id] = +input.value;
    updateField(id);
    if (id === "obstacles") resizeObstacles(world);
    if (id === "radius")
      world.target = bound(world.target, 2.36 - world.p.radius);
    compute(world);
    dirty = true;
  };
}
function resetLive() {
  live = world = createWorld(key, live.p);
  ticks = 0;
  historyLive = [];
  elapsed = 0;
  refreshAgent();
  dirty = true;
}
function jump(index) {
  world = recorded(key, index);
  seek.value = index;
  elapsed = world.t;
  dirty = true;
}
function changeMode(replay) {
  selected = 0;
  elapsed = 0;
  drag = null;
  live.drag = false;
  panel(false);
  el("quick").hidden = replay;
  const data = records[key];
  seek.hidden = !replay;
  el("defaults").hidden = replay;
  el("live").setAttribute("aria-pressed", !replay);
  el("replay").setAttribute("aria-pressed", replay);
  for (const btn of nav.children)
    btn.setAttribute("aria-pressed", btn.dataset.key === key);
  el("scene").textContent =
    scenes[key] + (replay ? " · 原始实验" : " · 简化仿真");
  el("controlTitle").textContent = replay ? "实验记录" : "实验参数";
  el("inputs").replaceChildren();
  if (replay) {
    seek.max = data.frames.length - 1;
    historyReplay = data.frames.map(([t], i) => [
      t,
      metric(recorded(key, i))[1],
    ]);
    jump(0);
    el("inputs").innerHTML = stats([
      ["数据来源", "GenSwarm 复现"],
      ["实验任务", key],
      ["机器人数量", world.robots.length],
      ["障碍物数量", world.obs.length],
      ["采样帧数", data.frames.length],
      ["记录时长", fixed(data.frames.at(-1)[0]) + " s"],
    ]);
    el("note").textContent =
      "原始轨迹按采样时间播放。拖动进度条逐帧查看，点击机器人切换分析对象。速度由相邻采样点估算。";
  } else {
    world = live;
    keysFor(key).forEach(buildField);
    el("note").textContent =
      (world.target ? "拖动红色目标。" : "") +
      "点击机器人查看原理，点击空白处添加障碍，点击障碍移除。修改机器人数量" +
      (key === "crossing" ? "或方向数" : "") +
      "将重置轨迹。";
  }
  const legend = [
    [cyan, "机器人"],
    [green, replay ? "估算速度" : "选中 / 指令"],
    ...(world.target ? [[rose, "目标"]] : []),
    ...(replay
      ? []
      : [
          [blue, "趋近"],
          [amber, "避障"],
        ]),
  ];
  el("legend").innerHTML = legend
    .map(
      ([color, text]) =>
        '<span><i style="background:' + color + '"></i>' + text + "</span>",
    )
    .join("");
  refreshAgent();
  play(true);
  paint();
}
Object.entries(scenes).forEach(([k, name], i) => {
  const b = document.createElement("button");
  b.dataset.key = k;
  b.innerHTML = "<span>" + num(i) + "</span>" + name;
  b.onclick = () => {
    if (k === key) return;
    key = k;
    live = createWorld(k, defaults(k));
    historyLive = [];
    ticks = 0;
    changeMode(!!world.recorded);
  };
  nav.append(b);
});
el("agent").onchange = (e) => {
  selected = +e.target.value;
  dirty = true;
};
el("live").onclick = () => {
  if (world.recorded) changeMode(false);
};
el("replay").onclick = () => {
  if (!world.recorded) changeMode(true);
};
el("defaults").onclick = () => {
  live = createWorld(key, defaults(key));
  historyLive = [];
  ticks = 0;
  changeMode(false);
};
el("restart").onclick = () => {
  if (world.recorded) jump(0);
  else resetLive();
  play(true);
};
el("play").onclick = () => {
  if (world.recorded && world.index === +seek.max) jump(0);
  play(!playing);
};
seek.oninput = () => {
  play(false);
  jump(+seek.value);
};
el("trails").onchange = () => (dirty = true);
el("method").onclick = () => {
  play(false);
  document.querySelector("dialog").showModal();
};
function panel(open) {
  el("controls").classList.toggle("open", open);
  el("quick").setAttribute("aria-expanded", open);
}
el("quick").onclick = () => panel(!el("controls").classList.contains("open"));
el("closePanel").onclick = () => panel(false);
function expand() {
  panel(false);
  const large = el("stage").classList.toggle("large");
  el("expand").textContent = large ? "还原" : "放大";
  dirty = true;
}
el("expand").onclick = expand;
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") panel(false);
  if (e.key === "Escape" && el("stage").classList.contains("large")) expand();
});
const canvas = el("world");
canvas.onpointerdown = (e) => {
  if (e.button !== 0) return;
  const pos = eventPoint(e),
    pick = Math.max(
      0.14,
      10 / scaleOf(canvas.clientWidth, canvas.clientHeight),
    );
  const index = world.robots.findIndex(
    (b) => distance(b.pos, pos) < Math.max(pick, b.r),
  );
  if (
    !world.recorded &&
    world.target &&
    distance(pos, world.target) < Math.max(0.22, pick)
  ) {
    drag = e.pointerId;
    world.drag = true;
    canvas.setPointerCapture(drag);
    return;
  }
  if (index >= 0) {
    selected = index;
    el("agent").value = index;
    dirty = true;
    return;
  }
  if (world.recorded) return;
  const obstacle = world.obs.findIndex((o) => distance(o.pos, pos) <= o.r);
  if (obstacle >= 0) world.obs.splice(obstacle, 1);
  else if (world.obs.length < 8 && norm(diff(pos, bound(pos, 2.32))) < 0.001)
    world.obs.push({ pos, r: 0.18 });
  world.p.obstacles = world.obs.length;
  updateField("obstacles");
  compute(world);
  dirty = true;
};
canvas.onpointermove = (e) => {
  if (drag !== e.pointerId) return;
  world.target = bound(
    eventPoint(e),
    key === "encircling" ? 2.36 - world.p.radius : 2.15,
  );
  compute(world);
  dirty = true;
};
canvas.onlostpointercapture = () => {
  drag = null;
  live.drag = false;
};
new ResizeObserver(() => (dirty = true)).observe(canvas);
let last = performance.now();
function animate(now) {
  const dt = clamp((now - last) / 1000, 0, 0.1) * parseFloat(el("rate").value);
  last = now;
  if (playing) {
    elapsed += dt;
    if (world.recorded) {
      const frames = records[key].frames;
      let i = world.index;
      while (i + 1 < frames.length && frames[i + 1][0] <= elapsed) i++;
      if (i !== world.index) {
        world = recorded(key, i);
        seek.value = i;
        dirty = true;
      }
      if (i === frames.length - 1) play(false);
    } else {
      while (elapsed >= step) {
        advance(world);
        ticks++;
        elapsed -= step;
        dirty = true;
        if (ticks % 3 === 0)
          for (const r of world.robots) {
            r.trail.push(r.pos);
            if (r.trail.length > 48) r.trail.shift();
          }
        if (ticks % 6 === 0) {
          historyLive.push([world.t, metric(world)[1]]);
          if (historyLive.length > 150) historyLive.shift();
        }
      }
    }
  }
  if (dirty) paint();
  requestAnimationFrame(animate);
}
changeMode(false);
requestAnimationFrame(animate);
