"use strict";
let key = "shaping",
  world = createWorld(key, defaults(key)),
  selected = 0,
  playing = true,
  elapsed = 0,
  drag = null,
  ticks = 0,
  dirty = true;
const nav = document.querySelector("nav");
function play(on) {
  playing = on;
  if (!on && el("paper").open) showPrinciple(world, selected);
  el("hold").textContent =
    el("freeze").textContent =
    el("play").textContent =
      on ? "暂停" : "播放";
  dirty = true;
}
let lastInfo = -1;
function paint() {
  if (camera.follow) camera.center = world.robots[selected].pos;
  if (!el("paper").open) draw(world, selected, skill);
  if (dirty || !playing || world.t - lastInfo >= 0.083) {
    showPrinciple(world, selected);
    lastInfo = world.t;
  }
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
  el("paperAgent").innerHTML = el("agent").innerHTML;
  el("paperAgent").value = el("chartAgent").value = selected;
}
function updateField(id) {
  const input = el(id),
    val = world.p[id],
    [, , , stepSize, , unit] = fields[id];
  input.value = val;
  if (!Array.isArray(fields[id][1]))
    el(id + "Val").textContent =
      val.toFixed(stepSize === 1 ? 0 : stepSize === 0.1 ? 1 : 2) + unit;
}
function buildField(id) {
  const [label, min, max, inc] = fields[id],
    div = document.createElement("div");
  div.className = "field";
  if (Array.isArray(min)) {
    div.innerHTML =
      "<label>" +
      label +
      '<select id="' +
      id +
      '">' +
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
      resetLive(true);
    };
    return;
  }
  input.oninput = () => {
    const old = world.p[id];
    world.p[id] = +input.value;
    markChange(label, old, world.p[id]);
    updateField(id);
    if (id === "shape" || id === "size") {
      world.center = bound(world.center, 2.4 - world.p.size);
      assignFormation(world);
    }
    if (id === "obstacles") resizeObstacles(world);
    if (id === "radius")
      world.target = bound(world.target, 2.36 - world.p.radius);
    compute(world);
    dirty = true;
  };
}
function resetLive(resize = false) {
  const previous = world;
  world = createWorld(key, previous.p, previous.obs);
  world.moving = previous.moving;
  if (resize && key !== "crossing") {
    world.target = previous.target;
    world.center = previous.center;
    world.rotation = previous.rotation;
    world.obs = previous.obs;
    for (
      let i = 0;
      i < Math.min(previous.robots.length, world.robots.length);
      i++
    )
      world.robots[i].pos = previous.robots[i].pos;
    for (let i = previous.robots.length; i < world.robots.length; i++) {
      const b = world.robots[i];
      b.pos = freePoint(
        { ...world, robots: world.robots.slice(0, i) },
        b.pos,
        b.r,
      );
    }
    if (key === "shaping") assignFormation(world);
    compute(world);
  }
  resetCharts(world);
  ticks = 0;
  elapsed = 0;
  refreshAgent();
  dirty = true;
}
function changeScene() {
  skill = {
    shaping: "seek",
    crossing: "avoid",
    encircling: "orbit",
    flocking: "align",
  }[key];
  el("guides").checked = false;
  resetCamera();
  selected = 0;
  drag = null;
  panel(false);
  world = createWorld(key, defaults(key));
  elapsed = 0;
  ticks = 0;
  resetCharts(world);
  for (const btn of nav.children)
    btn.setAttribute("aria-pressed", btn.dataset.key === key);
  el("scene").textContent = scenes[key] + " · 实时仿真";
  el("inputs").replaceChildren();
  keysFor(key).forEach(buildField);
  initGraph(world);
  el("note").textContent =
    (world.target
      ? "拖动红色目标。"
      : key === "shaping"
        ? "拖动队形中心或外沿。"
        : "") + "点击空白处添加障碍，拖动移动，单击移除。";
  el("special").innerHTML =
    '<label><input type="checkbox" id="moving">移动障碍</label>';
  el("moving").onchange = (e) => {
    world.moving = e.target.checked;
    for (const o of world.obs) o.home = o.pos;
    markChange("移动障碍", +!world.moving, +world.moving);
  };
  el("legend").textContent = "滚轮缩放 · 空格拖动 · 双击恢复";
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
el("paperAgent").onchange =
  el("agent").onchange =
  el("chartAgent").onchange =
    (e) => {
      selected = +e.target.value;
      el("paperAgent").value =
        el("agent").value =
        el("chartAgent").value =
          selected;
      dirty = true;
    };
el("defaults").onclick = changeScene;
el("restart").onclick = () => {
  resetCamera();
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
connectPrinciple();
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
let space = false;
function zoomTo(z, center) {
  camera.z = clamp(z, 0.7, 4);
  camera.center = bound(center, 2.5);
  camera.follow = false;
  el("follow").setAttribute("aria-pressed", false);
  put("zoom", Math.round(camera.z * 100) + "%");
  dirty = true;
}
function resetCamera() {
  zoomTo(1, [0, 0]);
}
el("fit").onclick = () => {
  const pos = world.robots.map((r) => r.pos),
    radius = Math.max(0.6, ...pos.map((p) => distance(p, world.centroid)));
  zoomTo(2.25 / radius, world.centroid);
};
el("minus").onclick = () => zoomTo(camera.z / 1.25, camera.center);
el("plus").onclick = () => zoomTo(camera.z * 1.25, camera.center);
el("zoom").onclick = canvas.ondblclick = resetCamera;
el("follow").onclick = () => {
  camera.follow = !camera.follow;
  el("follow").setAttribute("aria-pressed", camera.follow);
  dirty = true;
};
el("guides").onchange = () => (dirty = true);
el("collapse").onclick = () => {
  const folded = document.querySelector("main").classList.toggle("folded");
  el("collapse").title = folded ? "展开参数" : "收起参数";
  el("collapse").setAttribute("aria-label", el("collapse").title);
};
for (const [id, prop] of [
  ["leftGrip", "--left"],
  ["rightGrip", "--right"],
]) {
  const bar = document.createElement("div");
  bar.id = id;
  bar.className = "grip";
  el("stage").append(bar);
  bar.onpointerdown = (e) => bar.setPointerCapture(e.pointerId);
  bar.onpointermove = (e) => {
    if (!bar.hasPointerCapture(e.pointerId)) return;
    const w = id === "leftGrip" ? e.clientX - 25 : innerWidth - e.clientX - 25;
    document
      .querySelector("main")
      .style.setProperty(
        prop,
        clamp(
          w,
          prop === "--left" ? 220 : 268,
          Math.min(innerWidth * 0.265, 375),
        ) + "px",
      );
  };
  bar.ondblclick = () =>
    document.querySelector("main").style.removeProperty(prop);
}
window.addEventListener("keydown", (e) => {
  if (
    e.code === "Space" &&
    (e.target === document.body || canvas.matches(":hover"))
  ) {
    space = true;
    e.preventDefault();
  }
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space") space = false;
});
window.addEventListener("blur", () => (space = false));
canvas.onwheel = (e) => {
  e.preventDefault();
  const p = eventPoint(e),
    z = clamp(camera.z * Math.exp(-e.deltaY * 0.001), 0.7, 4);
  zoomTo(z, plus(p, mul(diff(camera.center, p), camera.z / z)));
};
canvas.onpointerdown = (e) => {
  if (e.button !== 0) return;
  const pos = eventPoint(e),
    pick = Math.max(
      0.12,
      10 / scaleOf(canvas.clientWidth, canvas.clientHeight),
    );
  const robot = world.robots.findIndex((b) => distance(pos, b.pos) < pick),
    obs = world.obs.find((o) => distance(o.pos, pos) < o.r);
  let type = "add";
  if (space) type = "pan";
  else if (world.target && distance(world.target, pos) < 0.19) type = "target";
  else if (robot >= 0) {
    el("agent").value = robot;
    el("agent").dispatchEvent(new Event("change"));
    return;
  } else if (obs) type = "obstacle";
  else if (key === "shaping" && distance(pos, world.center) < 0.17)
    type = "center";
  else if (
    key === "shaping" &&
    (world.points.some((p) => distance(p, pos) < 0.14) ||
      Math.abs(distance(pos, world.center) - world.p.size) < 0.08)
  )
    type = "resize";
  drag = { type, id: e.pointerId, pos, obs, moved: false };
  world.drag = type === "target";
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const pos = eventPoint(e);
  if (distance(pos, drag.pos) > 0.035) drag.moved = true;
  if (drag.type === "pan")
    zoomTo(camera.z, plus(camera.center, diff(drag.pos, pos)));
  if (drag.type === "target")
    world.target = bound(
      pos,
      key === "encircling" ? 2.4 - world.p.radius : 2.15,
    );
  if (drag.type === "center") world.center = bound(pos, 2.4 - world.p.size);
  if (drag.type === "resize") {
    el("size").value = distance(pos, world.center);
    el("size").dispatchEvent(new Event("input"));
  }
  if (drag.type === "obstacle" && allowed(world, pos, 0.18, drag.obs))
    drag.obs.home = drag.obs.pos = pos;
  compute(world);
  dirty = true;
};
canvas.onpointerup = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const old = world.obs.length,
    pos = drag.pos;
  if (!drag.moved && drag.type === "obstacle")
    world.obs = world.obs.filter((o) => o !== drag.obs);
  if (
    !drag.moved &&
    drag.type === "add" &&
    old < 8 &&
    allowed(world, pos, 0.18)
  )
    world.obs.push({ pos, home: pos, r: 0.18 });
  if (old !== world.obs.length) {
    world.p.obstacles = world.obs.length;
    updateField("obstacles");
    markChange("障碍物", old, world.obs.length);
  }
  compute(world);
  dirty = true;
};
canvas.onlostpointercapture = () => {
  drag = null;
  world.drag = false;
};
new ResizeObserver(() => (dirty = true)).observe(canvas);
let last = performance.now();
function tick() {
  advance(world);
  ticks++;
  if (ticks % 3 === 0)
    for (const r of world.robots) {
      r.trail.push(r.pos);
      if (r.trail.length > 28) r.trail.shift();
    }
  if (ticks % 6 === 0) sampleCharts(world);
}
el("oneStep").onclick = () => {
  play(false);
  tick();
  paint();
};
function animate(now) {
  const dt = clamp((now - last) / 1000, 0, 0.1) * parseFloat(el("rate").value);
  last = now;
  let advanced = false;
  if (playing) {
    elapsed += dt;
    while (elapsed >= step) {
      tick();
      advanced = true;
      elapsed -= step;
    }
  }
  if (dirty || advanced) paint();
  requestAnimationFrame(animate);
}
connectCharts();
changeScene();
requestAnimationFrame(animate);
