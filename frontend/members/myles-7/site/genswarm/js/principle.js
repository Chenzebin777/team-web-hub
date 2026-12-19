"use strict";
let skillIndex = 1;
const skillsByScene = {
  shaping: {
    signatures: [
      "assign_targets_to_robots(target_formation_points, robot_ids, robot_initial_positions, distance_metric)",
      "compute_goal_velocity(current_position, target_position, max_speed, k, epsilon)",
      "compute_avoidance_velocity(self_position, self_radius, surrounding_environment_info, max_speed, distance_threshold, k_repulsion, w_relative_velocity, w_tangential, inflation_power)",
      "combine_and_clamp_velocity(v_goal, v_avoid, w_goal, w_avoid, max_speed)",
    ],
    stages: [3, 3, 2, 2],
    names: ["分配点位", "趋近", "避障", "限速"],
    setup: "goal = rotate(shapePoint(i), angle)",
    control: "seek = limit(3 × (goal − pos), maxSpeed)",
    scope: "全局分配队形点位，局部控制机器人趋近与避障。",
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
    scope: "仿真按通道分配对侧终点，原实验根据最远机器人分配。",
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
function mission(w) {
  const p = w.p;
  switch (w.k) {
    case "shaping":
      return (
        p.count +
        " 台机器人组成" +
        fields.shape[1][p.shape] +
        "，" +
        (p.spin ? "以 " + fixed(p.spin) + " rad/s 旋转。" : "保持队形。")
      );
    case "encircling":
      return (
        p.count + " 台机器人均匀围住目标，保持 " + fixed(p.radius) + " m 半径。"
      );
    case "flocking":
      return (
        p.count +
        " 台机器人跟随目标，与 " +
        fixed(p.near) +
        " m 内的邻居协调速度。"
      );
    case "crossing":
      return (
        p.count + " 台机器人从 " + p.ways + " 个方向交叉通行，避开沿途障碍。"
      );
  }
}
function limitsFor(w) {
  const p = w.p;
  const specific =
    w.k === "shaping"
      ? ["队形尺寸", fixed(p.size) + " m"]
      : w.k === "encircling"
        ? ["角度间隔", (360 / p.count).toFixed(1) + "°"]
        : w.k === "crossing"
          ? ["触发距离", fixed(p.safe) + " m"]
          : ["对齐权重", fixed(p.align)];
  return [
    specific,
    ["限速", fixed(p.speed) + " m/s"],
    ["避障权重", fixed(p.gain)],
    ["障碍物", w.obs.length + " 个"],
  ];
}
function skillData(w, i, index) {
  const config = skillsByScene[w.k],
    r = w.robots[i],
    p = w.p;
  const vector = (v) => "(" + v.map(fixed).join(", ") + ")";
  if (index === 0) {
    if (w.k === "flocking")
      return {
        title: "邻域感知",
        formula: "Nᵢ = { j ≠ i : dᵢⱼ &lt; R }<br>R = " + fixed(p.near) + " m",
        explain:
          "当前感知到 " +
          r.neighbors.length +
          " 台邻居，最近邻相距 " +
          fixed(r.min) +
          " m。",
        code: config.setup,
      };
    if (w.k === "encircling")
      return {
        title: "初始角度分配",
        formula:
          "θ₀ = 2π i / N<br>2π × " +
          i +
          " / " +
          p.count +
          " ≈ " +
          fixed((tau * i) / p.count) +
          " rad",
        explain:
          "按编号从零开始分配角度，相邻间隔为 " +
          (360 / p.count).toFixed(1) +
          "°。",
        code: config.setup,
      };
    return {
      title: w.k === "shaping" ? "队形点分配" : "对侧终点",
      formula:
        "p* = " + vector(r.goal) + " m<br>‖p* − p‖ ≈ " + fixed(r.error) + " m",
      explain:
        w.k === "shaping"
          ? "分配点随队形旋转，连线表示当前偏差。"
          : "全体接近终点后切换到对侧，开始下一轮。",
      code: config.setup,
    };
  }
  if (index === 1) {
    if (w.k === "crossing")
      return {
        title: "向终点移动",
        formula:
          "v = min(v<sub>max</sub>, 2 ‖p* − p‖)<br>min(" +
          fixed(p.speed) +
          ", 2 × " +
          fixed(r.error) +
          ") ≈ " +
          fixed(norm(r.seek)),
        explain: "当前还需移动 " + fixed(r.error) + " m 才能到达分配点。",
        code: config.control,
      };
    return { ...taskDetail(w, i), code: config.control };
  }
  if (index === 2) {
    const data = clearanceDetail(w, i);
    return {
      ...data,
      explain:
        r.gap < 0
          ? "检测到重叠，净间距为负。"
          : norm(r.avoid) > 0.001
            ? "当前避障速度修正量为 " + fixed(norm(r.avoid)) + " m/s。"
            : "当前避障修正量接近零。",
      code: "gap = distance − rᵢ − rⱼ\nif gap < range:\n    avoid += repulsion + lateralCorrection",
    };
  }
  const combined = norm(plus(r.seek, r.avoid));
  return {
    title: "速度合成与限幅",
    formula:
      "v = min(v<sub>max</sub>, ‖v₁ + v₂‖)<br>min(" +
      fixed(p.speed) +
      ", " +
      fixed(combined) +
      ") ≈ " +
      fixed(norm(r.next)),
    explain:
      combined > p.speed
        ? "合成速度超过上限，按原方向缩短向量。"
        : "合成速度在上限内，保留当前方向与大小。",
    code: "combined = seek + avoid\ncommand = limit(combined, maxSpeed)",
  };
}
function connectPrinciple() {
  for (const id of ["miniGraph", "bigGraph"]) {
    const graph = el(id);
    graph.innerHTML =
      '<svg aria-hidden="true" viewBox="0 0 300 100" preserveAspectRatio="none"><defs><marker id="' +
      id +
      'Head" markerWidth="5" markerHeight="5" refX="4.5" refY="2.5" orient="auto"><path d="M0 0 L5 2.5 L0 5Z" fill="currentColor"/></marker></defs><g stroke="currentColor" fill="none" stroke-width="1.6" marker-end="url(#' +
      id +
      'Head)"><path d="M72 50 H87 V21 H109"/><path d="M150 39 V60"/><path d="M191 21 H210 V50 H222"/><path d="M191 79 H210 V50 H222"/></g></svg>';
    for (let i = 0; i < 4; i++) {
      const button = document.createElement("button");
      button.innerHTML = "<span></span><small></small>";
      button.onclick = () => {
        skillIndex = i;
        dirty = true;
      };
      graph.append(button);
    }
  }
  el("method").onclick = el("detail").onclick = () => {
    el("paperAgent").value = selected;
    el("paper").showModal();
    el("paper").scrollTop = 0;
    dirty = true;
  };
  el("dismiss").onclick = () => el("paper").close();
  el("hold").onclick = () => play(!playing);
  el("paper").onclose = () => (dirty = true);
  new ResizeObserver(() => (dirty = true)).observe(el("sequence"));
}
function graphState(id, w, i) {
  const r = w.robots[i],
    names = skillsByScene[w.k].names;
  const values = [
    w.k === "flocking"
      ? r.neighbors.length + " 台"
      : w.k === "encircling"
        ? ((360 * i) / w.p.count).toFixed(1) + "°"
        : "#" + num(i),
    ...[r.seek, r.avoid, r.next].map((v) => fixed(norm(v))),
  ];
  el(id)
    .querySelectorAll("button")
    .forEach((button, j) => {
      const label = button.firstElementChild;
      if (label.textContent !== names[j]) label.textContent = names[j];
      if (button.lastElementChild.textContent !== values[j])
        button.lastElementChild.textContent = values[j];
      if (button.getAttribute("aria-pressed") !== String(j === skillIndex))
        button.setAttribute("aria-pressed", j === skillIndex);
      button.classList.toggle("acting", j === 2 && norm(r.avoid) > 0.001);
    });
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
function showPrinciple(w, i) {
  const r = w.robots[i],
    config = skillsByScene[w.k],
    cmd = mission(w),
    limits = limitsFor(w),
    data = skillData(w, i, skillIndex);
  put("clock", fixed(w.t) + " s");
  put("brief", cmd);
  const pills = limits
    .slice(0, 2)
    .map(([k, v]) => "<span>" + k + " " + v + "</span>")
    .join("");
  equation("limits", pills);
  graphState("miniGraph", w, i);
  put("law", data.title);
  equation("formula", data.formula);
  put("explain", data.explain);
  const [name, value] = metric(w);
  put("indicator", name);
  put("reading", fixed(value) + " m");
  const gap = Math.min(...w.robots.map((b) => b.gap));
  const status =
    gap < 0 ? "存在重叠" : norm(r.avoid) > 0.001 ? "正在避障" : "无重叠";
  put("signal", status);
  el("signal").classList.toggle("risk", gap < 0);
  sequence(el("film"), w, i, 3);
  if (!el("paper").open) return;
  put("paperScene", scenes[w.k] + " · " + w.robots.length + " 台机器人");
  put("context", scenes[w.k] + " / " + fixed(w.t) + " s");
  put("command", cmd + " 在移动过程中避开其他机器人和障碍物。");
  equation(
    "pool",
    limits
      .map(([k, v]) => "<div><span>" + k + "</span><b>" + v + "</b></div>")
      .join(""),
  );
  graphState("bigGraph", w, i);
  put("scope", config.scope);
  put("fn", config.signatures[skillIndex]);
  put(
    "reviews",
    ["定义", "编写", "自审", "语法检查"]
      .map((item, j) => item + " × " + config.stages[j])
      .join("  →  "),
  );
  equation(
    "algorithm",
    data.code
      .replaceAll("<", "&lt;")
      .replace(
        /(goal|command|avoid|seek|align|neighbors|combined)(?= [+=])/g,
        "<b>$1</b>",
      )
      .replace(
        /(limit|filter|rotate|shapePoint|cos|sin)(?=[ (])/g,
        "<em>$1</em>",
      ),
  );
  put("currentLaw", "机器人 " + num(i) + " · " + data.title);
  equation("equation", data.formula);
  put("reason", data.explain);
  put(
    "speedCheck",
    "指令 " + fixed(norm(r.next)) + " / " + fixed(w.p.speed) + " m/s",
  );
  put("gapCheck", "净间距 " + fixed(r.gap) + " m");
  el("gapCheck").classList.toggle("risk", r.gap < 0);
  put("avoidCheck", "避障修正 " + fixed(norm(r.avoid)) + " m/s");
  put(
    "stamp",
    "最近 " + Math.min(w.t, 4.5).toFixed(1) + " s · 绿色为选中机器人",
  );
  sequence(el("sequence"), w, i, 4);
  put("outcome", name + "  " + fixed(value) + " m");
  put(
    "assessment",
    "集群最小净间距 " +
      fixed(gap) +
      " m。" +
      (gap < 0
        ? "出现重叠，可提高避障权重或减少机器人数量。"
        : "机器人 " + num(i) + " " + taskDetail(w, i).label + "。"),
  );
}
