"use strict";
let key = "shaping",
  world = createWorld(key, defaults(key)),
  selected = 0,
  playing = true,
  historyLive = [],
  elapsed = 0,
  drag = null,
  ticks = 0,
  dirty = true;
const nav = document.querySelector("nav");
function play(on) {
  playing = on;
  el("freeze").textContent = el("play").textContent = on ? "暂停" : "播放";
  dirty = true;
}
function paint() {
  draw(world, selected);
  const history = historyLive.slice(-150);
  if (!history.length || history.at(-1)[0] !== world.t)
    history.push([world.t, metric(world)[1]]);
  else history[history.length - 1] = [world.t, metric(world)[1]];
  describe(world, selected, history);
  updateCharts(world, selected);
  dirty = false;
}
function refreshAgent() {
  selected = Math.min(world.robots.length - 1, selected);
  el("agent").innerHTML = world.robots
    .map((_, i) => '<option value="' + i + '">机器人 ' + num(i) + "</option>")
    .join("");
  el("agent").value = selected;
  el("chartAgent").innerHTML = el("agent").innerHTML;
  el("chartAgent").value = selected;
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
  world = createWorld(key, world.p);
  resetCharts(world);
  ticks = 0;
  historyLive = [];
  elapsed = 0;
  refreshAgent();
  dirty = true;
}
function changeScene() {
  selected = 0;
  drag = null;
  panel(false);
  world = createWorld(key, defaults(key));
  elapsed = 0;
  ticks = 0;
  historyLive = [];
  resetCharts(world);
  for (const btn of nav.children)
    btn.setAttribute("aria-pressed", btn.dataset.key === key);
  el("scene").textContent = scenes[key] + " · 实时仿真";
  el("inputs").replaceChildren();
  keysFor(key).forEach(buildField);
  el("note").textContent =
    (world.target ? "拖动红色目标。" : "") +
    "点击机器人查看原理，点击空白处添加障碍，点击障碍移除。修改机器人数量" +
    (key === "crossing" ? "或方向数" : "") +
    "将重置轨迹。";
  const legend = [
    [cyan, "机器人"],
    [green, "选中 / 指令"],
    ...(world.target ? [[rose, "目标"]] : []),
    [blue, "趋近"],
    [amber, "避障"],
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
    changeScene();
  };
  nav.append(b);
});
el("agent").onchange = el("chartAgent").onchange = (e) => {
  selected = +e.target.value;
  el("agent").value = el("chartAgent").value = selected;
  dirty = true;
};
el("defaults").onclick = changeScene;
el("restart").onclick = () => {
  resetLive();
  play(true);
};
el("play").onclick = el("freeze").onclick = () => play(!playing);
el("jump").onclick = () => {
  el("analysis").focus({ preventScroll: true });
  el("analysis").scrollIntoView();
};
el("back").onclick = () => {
  window.scrollTo(0, 0);
  el("jump").focus({ preventScroll: true });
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
  if (world.target && distance(pos, world.target) < Math.max(0.22, pick)) {
    drag = e.pointerId;
    world.drag = true;
    canvas.setPointerCapture(drag);
    return;
  }
  if (index >= 0) {
    selected = index;
    el("chartAgent").value = el("agent").value = index;
    dirty = true;
    return;
  }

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
  world.drag = false;
};
new ResizeObserver(() => (dirty = true)).observe(canvas);
let last = performance.now();
function animate(now) {
  const dt = clamp((now - last) / 1000, 0, 0.1) * parseFloat(el("rate").value);
  last = now;
  if (playing) {
    elapsed += dt;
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
        sampleCharts(world);
        historyLive.push([world.t, metric(world)[1]]);
        if (historyLive.length > 150) historyLive.shift();
      }
    }
  }
  if (dirty) paint();
  requestAnimationFrame(animate);
}
connectCharts();
changeScene();
requestAnimationFrame(animate);
