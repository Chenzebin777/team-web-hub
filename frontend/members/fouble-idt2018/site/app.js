"use strict";

const byId = id => document.getElementById(id);
const percent = (numerator, denominator) => denominator ? (100 * numerator / denominator).toFixed(1) + "%" : "—";
const number = new Intl.NumberFormat("zh-CN");
const colors = ["#f1ba70", "#78b5f4", "#55cba1"];
const modes = {recorded: "Python 记录回放", live: "浏览器新运行"};
const histories = [];
let timer = null;
let current;
let cursor = 0;
let state = "idle";
let saved = false;

function randomGenerator(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function createTeachingRecords(observations, total, seed) {
  const random = randomGenerator(seed);
  return Array.from({length: total}, (_, index) => {
    const present = Number(index % 2 === 0);
    const readings = Array.from({length: observations}, () => Number(random() < (present ? .8 : .2)));
    const decision = Number(readings.reduce((sum, value) => sum + value, 0) > observations / 2);
    return [present, readings, decision, Number(decision === present)];
  });
}

function makePrefix(rows) {
  const result = [{tp:0, fp:0, tn:0, fn:0}];
  for (const [present, , decision] of rows) {
    const count = {...result[result.length-1]};
    if (present) {
      count[decision ? "tp" : "fn"]++;
    } else {
      count[decision ? "fp" : "tn"]++;
    }
    result.push(count);
  }
  return result;
}

function makeRun(mode, observations, seed, total) {
  const rows = mode === "recorded" ? window.IDT_DATA.records[observations] : createTeachingRecords(observations, total, seed);
  return {mode, observations, seed: mode === "recorded" ? 2026 : seed, rows, prefix: makePrefix(rows)};
}

function setState(value) {
  state = value;
  byId("status").textContent = {
    idle: "就绪", running: "运行中", paused: "已暂停", stopped: "已停止", complete: "已完成"
  }[value];
  byId("pause").disabled = value !== "running";
  byId("resume").disabled = !["paused", "stopped"].includes(value) || cursor >= current.rows.length;
  byId("stop").disabled = !["running", "paused"].includes(value);
}

function stopClock() {
  if (timer !== null) clearInterval(timer);
  timer = null;
}

function startClock() {
  stopClock();
  setState("running");
  const interval = 100;
  let budget = 0;
  timer = setInterval(() => {
    budget += Number(byId("speed").value) * interval / 1000;
    const step = Math.floor(budget);
    budget -= step;
    cursor = Math.min(current.rows.length, cursor + step);
    renderRun();
    if (cursor === current.rows.length) {
      stopClock();
      setState("complete");
      rememberRun("完成");
    }
  }, interval);
}

function configure(next, autoPlay = false) {
  stopClock();
  current = next;
  cursor = 0;
  saved = false;
  byId("progress").max = next.rows.length;
  byId("source").textContent = modes[next.mode];
  setState("idle");
  renderRun();
  if (autoPlay) startClock();
}

function svgText(x,y,label,anchor="start",fill="#91b0c7",size=12) {
  return '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" fill="'+fill+'" font-size="'+size+'">'+label+'</text>';
}

function plotMetric(svg, prefix, count, key, color, total) {
  const left=42, right=405, top=12, bottom=145;
  let markup="";
  for(let i=0;i<=4;i++) {
    const y=bottom-(bottom-top)*i/4;
    markup += '<path d="M'+left+' '+y+' H'+right+'" stroke="#264258" stroke-dasharray="2 4"/>'+svgText(left-7,y+4,i*25+"%","end");
  }
  [0,.5,1].forEach(part=>markup+=svgText(left+(right-left)*part,163,number.format(Math.round(total*part)),"middle"));
  if (count > 0) {
    const step=Math.max(1,Math.ceil(count/200));
    const positions=[];
    let last=0;
    for(let i=1;i<=count;i+=step) {
      positions.push(i);
      last=i;
    }
    if(last!==count) positions.push(count);
    const points=positions.flatMap(i=>{
      const s=prefix[i], denominator=key==="accuracy" ? i : s.fp+s.tn;
      if (!denominator) return [];
      const value=key==="accuracy" ? (s.tp+s.tn)/denominator : s.fp/denominator;
      return [(left+(right-left)*i/total)+","+(bottom-(bottom-top)*value)];
    });
    if(points.length>0) {
      markup+='<polyline points="'+points.join(" ")+'" fill="none" stroke="'+color+'" stroke-width="2.4" stroke-linejoin="round"/>';
      const [x,y]=points[points.length-1].split(",");
      markup+='<circle cx="'+x+'" cy="'+y+'" r="3" fill="'+color+'"/>';
    }
  }
  markup+=svgText(224,177,"实验次数","middle");
  svg.innerHTML=markup;
}

function renderRun() {
  const count=current.prefix[cursor], total=current.rows.length;
  const [present, readings, decision, correct] = cursor ? current.rows[cursor-1] : [null, [], null, null];
  byId("candidate").textContent = present===null ? "?" : present ? "包" : "空";
  byId("truth").textContent=present===null ? "等待开始" : present ? "真值：存在失物" : "真值：不存在";
  byId("sensors").innerHTML=Array.from({length:current.observations},(_,i)=>{
    if(i>=readings.length) return '<span class="sensor" title="待观测">·</span>';
    return '<span class="sensor '+(readings[i]?"yes":"no")+'" title="第 '+(i+1)+' 次观测">'+(readings[i]?"✓":"−")+'</span>';
  }).join("");
  byId("vote").textContent=cursor ? readings.reduce((sum,value)=>sum+value,0)+" / "+current.observations+" 次阳性观测" : "观测结果待显示";
  byId("decision").className="decision"+(correct===null?"":correct?" good":" bad");
  byId("decisionIcon").textContent=decision===null?"…":decision?"✓":"−";
  byId("decisionText").textContent=decision===null?"等待判定":decision?"判定存在":"判定不存在";
  byId("verdict").textContent=correct===null?"等待观测结果":correct?"与真值一致":"与真值不一致";
  byId("progress").value=cursor;
  byId("progressLabel").textContent=number.format(cursor)+" / "+number.format(total);
  byId("processed").textContent=byId("progressLabel").textContent;
  byId("accuracy").textContent=percent(count.tp+count.tn,cursor);
  byId("tpr").textContent=percent(count.tp,count.tp+count.fn);
  byId("fpr").textContent=percent(count.fp,count.fp+count.tn);
  byId("correct").textContent=number.format(count.tp+count.tn);
  byId("incorrect").textContent=number.format(count.fp+count.fn);
  for(const name of ["tp","fp","tn","fn"]) byId(name).textContent=number.format(count[name]);
  byId("progressBar").style.width=(cursor/total*100)+"%";
  byId("csv").disabled=cursor===0;
  byId("json").disabled=cursor===0;
  plotMetric(byId("accuracyChart"),current.prefix,cursor,"accuracy",colors[2],total);
  plotMetric(byId("falseChart"),current.prefix,cursor,"fpr",colors[0],total);
}

function readSettings() {
  const mode=byId("mode").value, observations=Number(byId("observations").value);
  const seedInput=byId("seed"), countInput=byId("trials");
  if(mode==="live" && (!seedInput.reportValidity() || !countInput.reportValidity())) return null;
  return makeRun(mode,observations,Number(seedInput.value),Number(countInput.value));
}

function currentSnapshot() {
  return {mode:current.mode,seed:current.seed,observations:current.observations,
    count:cursor,total:current.rows.length,summary:{...current.prefix[cursor]},rows:current.rows.slice(0,cursor)};
}

function rememberRun(status) {
  if (saved || cursor===0) return;
  saved=true;
  histories.unshift({...currentSnapshot(),status});
  renderHistory();
}

function renderHistory() {
  const body=byId("history");
  if(!histories.length) {
    body.innerHTML='<tr><td class="empty" colspan="8">开始一次实验，完成或停止后将在此保存。</td></tr>';
    return;
  }
  body.innerHTML=histories.map((entry,index)=>{
    const s=entry.summary;
    return "<tr><td>"+modes[entry.mode]+"</td><td>"+entry.seed+"</td><td>"+entry.observations+
      "</td><td>"+entry.count+" / "+entry.total+"</td><td>"+percent(s.tp+s.tn,entry.count)+
      "</td><td>"+percent(s.fp,s.fp+s.tn)+"</td><td>"+entry.status+
      '</td><td><button type="button" data-replay="'+index+'">回放</button><button type="button" data-export="'+index+'">CSV</button></td></tr>';
  }).join("");
}

function saveFile(name,content,type) {
  const url=URL.createObjectURL(new Blob([content],{type}));
  const link=document.createElement("a");
  link.href=url;
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function exportRun(snapshot) {
  const rows=["数据来源,种子,观测次数,试验编号,是否存在失物,观测结果,确认结果,是否正确"];
  for (const [index,[present,readings,decision,correct]] of snapshot.rows.entries()) {
    rows.push([modes[snapshot.mode],snapshot.seed,snapshot.observations,index,present,readings.join(";"),decision,correct].join(","));
  }
  saveFile("IDT2018-教学实验-"+snapshot.observations+"次观测.csv","\ufeff"+rows.join("\n"),"text/csv;charset=utf-8");
}

byId("mode").addEventListener("change",()=>{
  byId("runSettings").hidden=byId("mode").value!=="live";
});
byId("speed").addEventListener("input",()=>byId("speedLabel").textContent=byId("speed").value+" 条/秒");
byId("start").addEventListener("click",()=>{
  const next=readSettings();
  if(!next) return;
  if(cursor>0&&state!=="complete") rememberRun("停止");
  configure(next,true);
});
byId("pause").addEventListener("click",()=>{stopClock();setState("paused");});
byId("resume").addEventListener("click",()=>{
  if(cursor<current.rows.length) {
    if(state==="stopped") saved=false;
    startClock();
  }
});
byId("stop").addEventListener("click",()=>{
  stopClock();setState("stopped");rememberRun("停止");
});
byId("resetRun").addEventListener("click",()=>{
  if(cursor>0&&state!=="complete") rememberRun("停止");
  const next=readSettings();
  if(next) configure(next);
});
byId("progress").addEventListener("input",()=>{
  stopClock();
  cursor=Number(byId("progress").value);
  renderRun();
  setState(cursor===current.rows.length?"complete":"paused");
  if(cursor===current.rows.length) rememberRun("完成");
});
byId("csv").addEventListener("click",()=>exportRun(currentSnapshot()));
byId("json").addEventListener("click",()=>saveFile("IDT2018-教学实验.json",JSON.stringify(currentSnapshot(),null,2),"application/json"));
byId("history").addEventListener("click",event=>{
  const button=event.target.closest("button");
  if(!button) return;
  if(button.dataset.export!==undefined) exportRun(histories[Number(button.dataset.export)]);
  if(button.dataset.replay!==undefined) {
    const entry=histories[Number(button.dataset.replay)];
    if(cursor>0&&state!=="complete") rememberRun("停止");
    byId("mode").value=entry.mode;
    byId("observations").value=entry.observations;
    byId("seed").value=entry.seed;
    byId("trials").value=entry.total;
    byId("runSettings").hidden=entry.mode!=="live";
    configure({mode:entry.mode,observations:entry.observations,seed:entry.seed,rows:entry.rows,prefix:makePrefix(entry.rows)},true);
    saved=true;
  }
});

function renderPaper() {
  const scene=byId("scene").value, red=Number(byId("redundancy").value), strategy=byId("strategy").value;
  const records=window.IDT_DATA.paper.filter(r=>r.scene===scene);
  const selected=records.find(r=>r.red===red&&r.strategy===strategy);
  const upper=Math.ceil(Math.max(...records.map(r=>r.mean+r.ci))/500)*500;
  const x=r=>100+[1,3,5].indexOf(r)*255;
  const y=v=>266-v/upper*218;
  byId("mean").textContent=number.format(selected.mean);
  byId("ci").textContent="± "+number.format(selected.ci);
  byId("paperSubtitle").textContent=scene+" · "+strategy+" · 观测冗余 "+red;
  let markup="";
  for(let i=0;i<=5;i++) {
    const value=upper*i/5;
    markup+='<path d="M70 '+y(value)+' H650" stroke="#254058" stroke-dasharray="3 4"/>'+svgText(65,y(value)+5,Math.round(value),"end");
  }
  [1,3,5].forEach(r=>markup+=svgText(x(r),286,r,"middle"));
  ["R","S","S+F"].forEach((st,i)=>{
    const group=records.filter(r=>r.strategy===st).sort((a,b)=>a.red-b.red);
    const color=colors[i];
    markup+='<polyline points="'+group.map(r=>x(r.red)+","+y(r.mean)).join(" ")+'" stroke="'+color+'" stroke-width="2.8" fill="none"/>';
    group.forEach(r=>{
      const a=y(r.mean+r.ci), b=y(r.mean-r.ci), pos=x(r.red);
      markup+='<path d="M'+pos+' '+a+' V'+b+' M'+(pos-5)+' '+a+' h10 M'+(pos-5)+' '+b+' h10" stroke="'+color+'" stroke-width="1.5"/>';
      markup+='<circle cx="'+pos+'" cy="'+y(r.mean)+'" r="'+(r===selected?7:4)+'" fill="'+color+'"/>';
    });
    markup+=svgText(180+i*160,24,st,"middle",color);
  });
  markup+=svgText(355,310,"观测冗余","middle");
  byId("paperChart").innerHTML=markup;
  byId("paperRows").innerHTML=records.map(r=>"<tr><td>"+r.scene+"</td><td>"+r.strategy+"</td><td>"+r.red+
    "</td><td>"+number.format(r.mean)+"</td><td>± "+number.format(r.ci)+"</td><td>论文表 2</td></tr>").join("");
  byId("paperCount").textContent=records.length+" / "+window.IDT_DATA.paper.length+" 组";
}

for(const id of ["scene","redundancy","strategy"]) byId(id).addEventListener("change",renderPaper);
byId("downloadPaper").addEventListener("click",()=>{
  const scene=byId("scene").value;
  const rows=["场景,策略,观测冗余,平均完成时间,95% CI半宽,数据来源",
    ...window.IDT_DATA.paper.filter(r=>r.scene===scene).map(r=>[r.scene,r.strategy,r.red,r.mean,r.ci,"论文表 2"].join(","))];
  saveFile("IDT2018-"+scene+".csv","\ufeff"+rows.join("\n"),"text/csv;charset=utf-8");
});
configure(makeRun("recorded",3,2026,2000));
renderHistory();
renderPaper();

