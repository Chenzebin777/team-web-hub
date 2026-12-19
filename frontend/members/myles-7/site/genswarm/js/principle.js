"use strict";

const skillsByScene = {
  shaping: {
    signatures: [
      "assign_targets_to_robots(target_formation_points, robot_ids, robot_initial_positions, distance_metric)",
      "compute_goal_velocity(current_position, target_position, max_speed, k, epsilon)",
      "compute_avoidance_velocity(self_position, self_radius, surrounding_environment_info, max_speed, distance_threshold, k_repulsion, w_relative_velocity, w_tangential, inflation_power)",
      "combine_and_clamp_velocity(v_goal, v_avoid, w_goal, w_avoid, max_speed)",
    ],
    stages: [3, 3, 2, 2],

    setup: "goal = rotate(shapePoint(i), angle)",
    control: "seek = limit(3 × (goal − pos), maxSpeed)",
    scope: "按总距离最短分配点位，局部控制机器人趋近与避障。",
  },
  encircling: {
    signatures: [
      "allocate_encirclement_angles(robot_ids, robot_positions, prey_position, radius, angle_offset)",
      "compute_dynamic_goal_point(assigned_angle, encircle_radius, prey_position)",
      "compute_collision_avoidance_velocity(self_position, self_radius, avoidance_margin, distance_threshold, max_speed, weight_epsilon)",
      "blend_and_apply_velocity(v_goal, v_avoid, w_goal, w_avoid, max_speed, eps)",
    ],
    stages: [2, 2, 2, 1],
    names: ["分配角度", "围捕", "避障", "限速"],
    setup: "θ₀ = 2π × i / count",
    control:
      "θ = θ₀ + 0.45 × time\ngoal = target + radius × [cos θ, sin θ]\nseek = limit(2.8 × (goal − pos), maxSpeed)",
    scope: "全局分配初始角度，局部跟踪移动圆周上的点。",
  },
  flocking: {
    signatures: [
      "perceive_and_partition(perception_range)",
      "compute_alignment_vector(neighbors, self_vel, max_speed)",
      "compute_separation_vector(self_pos, self_radius, robots, obstacles, distance_threshold, max_speed, eps)",
      "compose_and_apply_velocity(cohesion_vec, alignment_vec, separation_vec, obstacle_vec, boundary_vec, weights, max_speed)",
    ],
    stages: [2, 2, 1, 1],
    names: ["感知邻居", "对齐", "分离", "限速"],
    setup: "neighbors = filter(distance < radius)",
    control:
      "align = k × (meanVelocity − velocity)\nseek = limit(1.45 × (target − pos) + align, maxSpeed)",
    scope: "局部感知与协同，无需全局分配。无邻居时对齐项取零。",
  },
  crossing: {
    signatures: [
      "compute_farthest_robot_goals(ids, initial_positions)",
      "compute_goal_directed_velocity(goal, max_speed, proportional_gain, position_resolution, epsilon)",
      "compute_repulsive_velocity(clearance, margin, max_repulsive_speed, safety_scale)",
      "combine_and_apply_velocity(attractive_velocity, repulsive_velocity, attractive_weight, repulsive_weight, max_speed)",
    ],
    stages: [2, 2, 2, 1],
    names: ["分配终点", "趋近", "避障", "限速"],
    setup: "goal = laneOffset − startDirection × 2.06",
    control: "seek = limit(2 × (goal − pos), maxSpeed)",
    scope: "仿真按圆弧分配对侧终点，原实验根据最远机器人分配。",
  },
};
function put(id, value) {
  const e = el(id);
  if (e.textContent !== value) e.textContent = value;
}
function equation(id, source) {
  const e = el(id);
  if (e.dataset.source === source) return;
  e.innerHTML = source;
  e.dataset.source = source;
}
function sequence(canvas, w, i, count) {
  const { c, w: width, h } = surface(canvas);
  if (width < 1 || h < 1) return;
  const block = width / count,
    pad = block > 100 ? 13 : 7;
  const latest = snapshot(w),
    start = Math.max(0, w.t - 4.5);
  for (let j = 0; j < count; j++) {
    const t = start + ((w.t - start) * j) / (count - 1);
    const frame =
      j === count - 1
        ? latest
        : samples[
            clamp(Math.round((t - samples[0].time) * 10), 0, samples.length - 1)
          ];
    const x = j * block + pad / 2,
      y = 0,
      b = block - pad;
    const scale = Math.min(b, h - 14) / 5.45;
    c.fillStyle = "#0b2037";
    c.beginPath();
    c.roundRect(x, y, b, h, 5);
    c.fill();
    c.save();
    c.translate(x + b / 2, (h - 13) / 2);
    c.fillStyle = "#203a55";
    for (let g = -2; g <= 2; g++) {
      c.fillRect(-b / 2, g * scale, b, 0.6);
      c.fillRect(g * scale, -(h - 13) / 2, 0.6, h - 13);
    }
    function dotAt([a, d], radius, color) {
      c.beginPath();
      c.arc(a * scale, -d * scale, radius, 0, tau);
      c.fillStyle = color;
      c.fill();
    }
    frame.obstacles.forEach((p) =>
      dotAt(p, Math.max(1.6, 0.18 * scale), "#73869c"),
    );
    if (frame.target) dotAt(frame.target, Math.max(2.3, 0.15 * scale), rose);
    frame.agents.forEach(([p], k) => {
      if (k !== i) dotAt(p, Math.max(1.45, 0.11 * scale), cyan);
    });
    c.shadowColor = green;
    c.shadowBlur = 5;
    dotAt(frame.agents[i][0], Math.max(2.4, 0.16 * scale), green);
    c.restore();
    c.fillStyle = "#c2d8e9";
    c.textAlign = "center";
    c.font = "11px Consolas,monospace";
    c.fillText(frame.time.toFixed(1) + " s", x + b / 2, h - 3);
    if (j < count - 1) {
      c.fillStyle = canvas.id === "film" ? "#a5d6d4" : "#42675f";
      c.fillText("›", x + b + pad / 2, h / 2 + 3);
    }
  }
}
let skill = "seek";
const paths = {
  shaping: [["assign"], ["seek", "avoid"], ["sum", "limit"], ["arrive"]],
  flocking: [
    ["assign"],
    ["cohesion", "align"],
    ["separate", "avoid"],
    ["sum", "limit"],
  ],
  encircling: [["assign"], ["orbit"], ["seek", "avoid"], ["sum", "limit"]],
  crossing: [["assign"], ["seek", "avoid"], ["sum", "limit"], ["arrive"]],
};
function vectorList(r, s) {
  const items = {
    seek: ["趋近", r.seek, blue],
    cohesion: ["聚合", r.cohesion, blue],
    align: ["对齐", r.alignment, blue],
    separate: ["分离", r.separation, amber],
    avoid: ["避障", world.k === "flocking" ? r.obstacle : r.avoid, amber],
    sum: ["合成", r.sum, green],
    limit: ["指令", r.next, green],
  };
  if (s === "sum" || s === "limit") {
    const a = plus(r.seek, plus(r.cohesion, r.alignment)),
      b = plus(r.avoid, r.bypass);
    return [
      ["引导", a, blue],
      ["避让", b, amber],
      items.sum,
      ...(s === "limit" ? [items.limit] : []),
    ];
  }
  return items[s] ? [items[s]] : [];
}
function mission(w) {
  const p = w.p;
  if (w.k === "shaping")
    return (
      p.count +
      " 台机器人组成" +
      fields.shape[1][p.shape] +
      (p.spin ? "，以 " + fixed(p.spin) + " rad/s 旋转。" : "，保持静止。")
    );
  if (w.k === "flocking")
    return (
      p.count +
      " 台机器人跟随目标，与 " +
      fixed(p.near) +
      " m 内的邻居协调运动。"
    );
  if (w.k === "encircling")
    return p.count + " 台机器人围住目标，保持 " + fixed(p.radius) + " m 半径。";
  return p.count + " 台机器人沿 " + p.ways + " 个方向对穿，全部到达后折返。";
}
function limitsFor(w) {
  const p = w.p;
  const first =
    w.k === "shaping"
      ? "尺寸 " + fixed(p.size) + " m"
      : w.k === "flocking"
        ? "对齐 " + fixed(p.align)
        : w.k === "encircling"
          ? "间隔 " + (360 / p.count).toFixed(1) + "°"
          : "避障 " + fixed(p.safe) + " m";
  return [
    first,
    "上限 " + fixed(p.speed) + " m/s",
    "避障权重 " + fixed(p.gain),
    w.obs.length + " 个障碍物",
  ];
}
function skillData(w, i, s) {
  const r = w.robots[i],
    p = w.p,
    cfg = skillsByScene[w.k],
    speed = (v) => fixed(norm(v)) + " m/s",
    vec = (v) => "(" + v.map(fixed).join(", ") + ")";
  const info = (name, value, formula, reason, code, ref) => ({
    name,
    value,
    formula,
    reason,
    code,
    fn: typeof ref === "number" ? cfg.signatures[ref] : ref,
  });
  switch (s) {
    case "assign":
      if (w.k === "flocking")
        return info(
          "感知邻居",
          r.neighbors.length + " 台",
          "Nᵢ = {j ≠ i | dᵢⱼ < " + fixed(p.near) + " m}",
          "最近邻相距 " +
            fixed(r.min) +
            " m，只对感知范围内的机器人计算聚合与对齐。",
          cfg.setup,
          0,
        );
      if (w.k === "encircling")
        return info(
          "分配角度",
          ((360 * i) / p.count).toFixed(1) + "°",
          "θ₀ = 2π × " + i + " / " + p.count,
          "机器人编号从 01 开始，角度索引从 0 开始。",
          cfg.setup,
          0,
        );
      return info(
        w.k === "shaping" ? "点位分配" : "对侧终点",
        "#" + num(r.slot),
        "p* = " + vec(r.goal) + " m",
        w.k === "shaping"
          ? "按总移动距离最小分配目标点，转动时保留分配关系。"
          : "各组沿圆弧错开出发，目标位于对侧。",
        "goal = " +
          (w.k === "shaping"
            ? "rotate(points[assignment[i]]) + center"
            : "round % 2 ? home : −home"),
        0,
      );
    case "orbit": {
      const d = distance(r.pos, w.target),
        gap = d - p.radius;
      return info(
        "径向误差",
        fixed(Math.abs(gap)) + " m",
        "| " +
          fixed(d) +
          " − " +
          fixed(p.radius) +
          " | ≈ " +
          fixed(Math.abs(gap)) +
          " m",
        "机器人在期望圆" + (gap > 0 ? "外" : "内") + "，阴影标出最大角度缺口。",
        cfg.control,
        1,
      );
    }
    case "seek": {
      const gain = { shaping: 3, encircling: 2.8, crossing: 2.6 }[w.k];
      return info(
        "目标趋近",
        speed(r.seek),
        "min(" +
          fixed(p.speed) +
          ", " +
          gain +
          " × " +
          fixed(r.error) +
          ") ≈ " +
          fixed(norm(r.seek)),
        "目标点相距 " + fixed(r.error) + " m。蓝色箭头指向分配点。",
        "seek = limit(" + gain + " × (goal − pos), maxSpeed)",
        w.k === "encircling"
          ? "compute_goal_seeking_velocity(current_position, goal_position, max_speed, position_resolution, velocity_gain)"
          : 1,
      );
    }
    case "cohesion":
      return info(
        "聚合",
        speed(r.cohesion),
        "v聚 = 0.48 (p̄邻 − p)",
        "向邻居质心靠近。没有邻居时聚合速度为零。",
        "cohesion = 0.48 × (meanPosition − pos)",
        "compute_cohesion_vector(self_pos, neighbors, max_speed)",
      );
    case "align":
      return info(
        "对齐",
        speed(r.alignment),
        "Δv = " + fixed(p.align) + " (v̄邻 − v)",
        "根据邻居平均速度修正运动方向。无邻居时修正为零。",
        "align = k × (meanVelocity − velocity)",
        1,
      );
    case "separate":
      return info(
        "分离",
        speed(r.separation),
        "最近邻 " + fixed(r.min) + " m",
        "近距离机器人产生分离速度，减轻局部拥挤。",
        "separation = sum(robotRepulsion)",
        2,
      );
    case "avoid": {
      const flock = w.k === "flocking",
        v = flock ? r.obstacle : r.avoid;
      const gap = flock
        ? Math.min(...w.obs.map((o) => distance(r.pos, o.pos) - r.r - o.r))
        : r.gap;
      return info(
        flock ? "绕障" : "避障",
        speed(v),
        Number.isFinite(gap)
          ? "g = d − rᵢ − rⱼ ≈ " + fixed(gap) + " m"
          : "场内无障碍物",
        norm(v) > 0.001
          ? "橙色箭头是当前避障修正，包含排斥和侧向绕行。"
          : "当前未产生明显的避障修正。",
        "if gap < range:\n  avoid += gain × (normal + tangent)",
        flock
          ? "compute_obstacle_avoidance_vector(self_pos, self_radius, obstacles, distance_threshold, max_speed)"
          : 2,
      );
    }
    case "sum":
      return info(
        "速度合成",
        speed(r.sum),
        "v合 = v引导 + v避让",
        "蓝色表示引导，橙色表示避让，绿色为两者的向量和。",
        "sum = seek + cohesion + align\n    + separation + obstacle + bypass",
        3,
      );
    case "limit":
      return info(
        "限速",
        speed(r.next),
        "‖v限‖ = min(" + fixed(norm(r.sum)) + ", " + fixed(p.speed) + ")",
        "先限制速度，再平滑调整指令。绿色箭头表示下一步指令。",
        "bounded = limit(sum, maxSpeed)\nnext = limit(v + smooth(bounded − v), maxSpeed)",
        3,
      );
    case "arrive":
      return info(
        "到达检测",
        r.arrived ? "已到达" : "移动中",
        "距离 " +
          fixed(r.error) +
          " m · 容差 " +
          (w.k === "crossing" ? "0.12" : "0.10") +
          " m",
        "当前 " +
          w.arrived +
          " / " +
          p.count +
          " 台处于容差内。" +
          (w.k === "crossing" ? "全体到达后折返。" : "旋转时持续跟踪。"),
        "arrived = distance(pos, goal) < tolerance",
        w.k === "shaping"
          ? "check_goal_reached(current_position, target_position, position_resolution)"
          : "check_arrival_and_stop(goal, position_resolution)",
      );
  }
}
function initGraph(w) {
  for (const id of ["miniGraph", "bigGraph"]) {
    const graph = el(id);
    graph.replaceChildren();
    for (const names of paths[w.k]) {
      const row = document.createElement("div");
      for (const s of names) {
        const btn = document.createElement("button");
        btn.dataset.skill = s;
        btn.innerHTML = "<span></span><b></b>";
        btn.onclick = () => {
          skill = s;
          el("guides").checked = true;
          dirty = true;
        };
        row.append(btn);
      }
      graph.append(row);
    }
  }
}
function connectPrinciple() {
  el("detail").onclick = () => {
    el("paperAgent").value = selected;
    el("paper").showModal();
    el("paper").scrollTop = 0;
    dirty = true;
  };
  el("dismiss").onclick = () => el("paper").close();
  el("paper").onclose = () => (dirty = true);
  el("hold").onclick = () => play(!playing);
  new ResizeObserver(() => (dirty = true)).observe(el("diagram"));
}
function drawDiagram(w, i, s) {
  const { c, w: width, h } = surface(el("diagram")),
    r = w.robots[i],
    vectors = vectorList(r, s);
  const mid = [width / 2, h / 2];
  for (let n = -3; n <= 3; n++) {
    stroke(
      c,
      [0, h / 2 + n * 26],
      [width, h / 2 + n * 26],
      n ? "#182c40" : "#34495e",
    );
    stroke(
      c,
      [width / 2 + n * 42, 0],
      [width / 2 + n * 42, h],
      n ? "#182c40" : "#34495e",
    );
  }
  if (vectors.length && vectors.every(([, v]) => norm(v) < 0.001)) {
    c.fillStyle = "#aec8dc";
    c.font = "14px system-ui";
    c.textAlign = "center";
    c.fillText("当前修正量为零", width / 2, h / 2 - 12);
    c.fillText("最近净间距 " + fixed(r.gap) + " m", width / 2, h / 2 + 20);
    put("vectorKey", "当前未触发该控制分量");
    return;
  }
  if (!vectors.length) {
    const scale = (h - 18) / 5,
      pt = (p) => plus(mid, mul([p[0], -p[1]], scale));
    if (w.ring) {
      disk(c, pt(w.target), w.p.radius * scale, "#668da3", "#0d293c");
      c.beginPath();
      c.moveTo(...pt(w.target));
      c.arc(
        ...pt(w.target),
        w.p.radius * scale,
        -w.ring.start - w.ring.gap,
        -w.ring.start,
      );
      c.fillStyle = "#e4b16033";
      c.fill();
    }
    if (w.k === "flocking")
      disk(c, pt(r.pos), w.p.near * scale, "#668da3", "#0d293c");
    w.robots.forEach((b) => {
      if (w.k !== "flocking") disk(c, pt(b.goal), 3, "#87abc6", "#142138");
      disk(c, pt(b.pos), 3.2, cyan, cyan);
    });
    if (w.target) disk(c, pt(w.target), 4, rose, rose);
    stroke(c, pt(r.pos), pt(r.goal), green, 2, [4, 3]);
    disk(c, pt(r.pos), 5, green, green);
    put("vectorKey", "绿色为选中机器人 · 虚线连接当前目标点");
    return;
  }
  const max = Math.max(0.1, ...vectors.map((v) => norm(v[1]))),
    unit = (Math.min(h, width) / 2 - 13) / max;
  const to = (v) => plus(mid, mul([v[0], -v[1]], unit));
  if (vectors.length >= 3) {
    const a = to(vectors[0][1]),
      b = to(vectors[1][1]),
      q = to(r.sum);
    stroke(c, a, q, amber + "aa", 1, [4, 4]);
    stroke(c, b, q, blue + "aa", 1, [4, 4]);
  }
  vectors.forEach(([, v, color], idx) => {
    if (idx === 2 && s === "limit") stroke(c, mid, to(v), rose, 2, [4, 3]);
    else arrow(c, mid, to(v), color, idx >= 2 ? 3 : 2);
  });
  disk(c, mid, 3, "white", "white");
  equation(
    "vectorKey",
    vectors
      .map(
        ([name, v, color], idx) =>
          '<span style="color:' +
          (idx === 2 && s === "limit" ? rose : color) +
          '">' +
          name +
          " " +
          fixed(norm(v)) +
          "</span>",
      )
      .join("") + " m/s",
  );
}
function showPrinciple(w, i) {
  const expanded = el("paper").open,
    r = w.robots[i],
    data = skillData(w, i, skill),
    cmd = mission(w),
    limits = limitsFor(w),
    cfg = skillsByScene[w.k];
  const [name, value, unit] = metric(w),
    summary = unit === "m" ? fixed(value) + " m" : Math.round(value) + unit;
  put("clock", fixed(w.t) + " s");
  put("brief", cmd);
  put("limits", limits.slice(0, 2).join("   ·   "));
  put("law", data.name);
  put("formula", data.formula);
  put("explain", data.reason);
  put("indicator", name);
  put("reading", summary);
  const state =
    w.minGap < 0
      ? "出现重叠"
      : w.robots.some((b) => b.stuck > 0.45)
        ? "绕行中"
        : norm(r.avoid) > 0.01
          ? "正在避障"
          : "运动中";
  put("signal", playing ? state : "已暂停");
  const extra = w.ring
    ? "最大缺口 " +
      Math.round((w.ring.gap * 360) / tau) +
      "° · " +
      (w.ring.inside ? "已包围" : "未包围")
    : w.k === "crossing"
      ? "完成 " + w.rounds + " 轮"
      : w.k === "shaping"
        ? "到达 " + w.arrived + " / " + w.p.count
        : "邻居 " + r.neighbors.length + " 台";
  put("extraMetric", extra);
  put("badge", playing ? "运行中" : "暂停");
  put(
    "overlay",
    el("stage").classList.contains("large")
      ? data.name + " · " + data.value + "  " + data.formula
      : "",
  );
  put(
    "notice",
    w.minSize > w.p.size
      ? "目标过密，建议尺寸 ≥ " +
          (Math.ceil(w.minSize * 100) / 100).toFixed(2) +
          " m"
      : w.k === "crossing" && w.t - w.leg > 15
        ? "本轮未完成，请检查目标点附近的障碍物。"
        : w.minGap < 0
          ? "出现重叠，请调整障碍物。"
          : "",
  );
  for (const btn of document.querySelectorAll(
    expanded ? ".network button" : "#miniGraph button",
  )) {
    const s = btn.dataset.skill,
      item = skillData(w, i, s);
    if (btn.firstChild.textContent !== item.name)
      btn.firstChild.textContent = item.name;
    if (btn.lastChild.textContent !== item.value)
      btn.lastChild.textContent = item.value;
    btn.setAttribute("aria-pressed", s === skill);
    btn.classList.toggle(
      "acting",
      (s === "avoid" &&
        norm(w.k === "flocking" ? r.obstacle : r.avoid) > 0.01) ||
        (s === "limit" && norm(r.sum) > w.p.speed) ||
        (s === "separate" && norm(r.separation) > 0.01),
    );
  }
  if (!expanded) return;
  put("context", scenes[w.k] + " · " + fixed(w.t) + " s");
  put("command", cmd);
  put("pool", limits.join("  ·  "));
  put("scope", cfg.scope);
  put("fn", data.fn);
  put("algorithm", data.code);
  put(
    "reviews",
    "本地复现记录　" +
      ["定义", "编写", "自审", "语法检查"]
        .map((item, j) => item + " × " + cfg.stages[j])
        .join("  →  "),
  );
  put("currentLaw", "机器人 " + num(i) + " · " + data.name);
  put("magnitude", data.value);
  put("equation", data.formula);
  put("reason", data.reason);
  drawDiagram(w, i, skill);
  put("stamp", "最近 " + Math.min(w.t, 4.5).toFixed(1) + " s");
  sequence(el("sequence"), w, i, 4);
  put("outcome", name + "  " + summary);
  put("assessment", extra + " · 最小净间距 " + fixed(w.minGap) + " m");
}
