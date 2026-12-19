(() => {
  "use strict";

  const element = id => document.getElementById(id);
  const colors = ["#64d8e6", "#f1ba70", "#55cba1", "#c4a7ed", "#83a9f5"];
  const valueLabel = value => Number(value.toFixed(2)).toString();
  const escape = value => String(value).replace(/[&<>"']/g, c=>({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[c]);
  let records, frame, timer;

  function exampleRows() {
    const routes = [
      {id:"A",points:[[1,2],[2,2.4],[3,2.8],[4,3.1],[5,3.2],[6,3.1],[7,2.8],[8,2.4],[9,2]]},
      {id:"B",points:[[1,5],[2,5.4],[3,5.7],[4,5.9],[5,6],[6,5.9],[7,5.7],[8,5.4],[9,5]]},
      {id:"C",points:[[1,8],[2,7.9],[3,7.8],[4,7.7],[5,7.6],[6,7.7],[7,7.8],[8,7.9],[9,8]]}
    ];
    return routes.flatMap(({id,points})=>points.map(([x,y],time)=>({time,id,x,y})));
  }

  function parseCSV(text) {
    const lines=text.replace(/^\uFEFF/,"").trim().split(/\r?\n/);
    if (lines.length<2 || lines.length>20001) throw new Error("请提供 1 至 20,000 行坐标记录。");
    const header=lines.shift().split(",").map(s=>s.trim().toLowerCase());
    if (header.join(",")!=="time,id,x,y") throw new Error("CSV 表头应为 time,id,x,y。");
    return lines.filter(s=>s.trim()).map((line,index)=>{
      const columns=line.split(",").map(s=>s.trim());
      if(columns.length!==4 || columns.some(s=>!s)) throw new Error("第 "+(index+2)+" 行缺少字段。");
      const [t,id,a,b]=columns;
      if(id.length>40 || !/^[^,"]+$/.test(id)) throw new Error("ID 请使用长度不超过 40 的普通文本。");
      const time=Number(t), x=Number(a), y=Number(b);
      if(![time,x,y].every(Number.isFinite)) throw new Error("第 "+(index+2)+" 行坐标或时间无效。");
      return {time,id,x,y};
    });
  }

  function prepare(rows) {
    if (!rows.length) throw new Error("没有可用记录。");
    const series=new Map();
    const times=new Set();
    let xmin=Infinity, xmax=-Infinity, ymin=Infinity, ymax=-Infinity;
    for (const row of rows) {
      if(!series.has(row.id)) series.set(row.id,[]);
      series.get(row.id).push(row);
      times.add(row.time);
      xmin=Math.min(xmin,row.x); xmax=Math.max(xmax,row.x);
      ymin=Math.min(ymin,row.y); ymax=Math.max(ymax,row.y);
    }
    if(series.size>100) throw new Error("轨迹数量最多支持 100 条。");
    for(const points of series.values()) {
      points.sort((a,b)=>a.time-b.time);
      if(points.some((point,index)=>index>0&&point.time===points[index-1].time))
        throw new Error("相同轨迹 ID 在同一时间存在重复坐标。");
    }
    const width=xmax-xmin, height=ymax-ymin;
    const span=Math.max(width,height,1)*1.18;
    if(!Number.isFinite(span)) throw new Error("坐标范围过大。");
    return {series,times:[...times].sort((a,b)=>a-b),xmin,xmax,ymin,ymax,span};
  }

  function stop(status) {
    if(timer!==undefined) clearInterval(timer);
    timer=undefined;
    element("trajectoryStatus").textContent=status;
    element("trajectoryPlay").disabled=false;
    element("trajectoryPause").disabled=true;
  }

  function load(rows,label,message) {
    const next=prepare(rows);
    stop("就绪");
    records=next;
    frame=0;
    element("trajectoryProgress").max=records.times.length-1;
    element("trajectoryProgress").value=0;
    element("trajectorySource").textContent=label;
    element("trajectoryMessage").textContent=message;
    render();
  }

  function latestIndex(points,time) {
    let low=0, high=points.length;
    while(low<high) {
      const mid=(low+high)>>>1;
      if(points[mid].time<=time) low=mid+1;
      else high=mid;
    }
    return low-1;
  }

  function render() {
    const time=records.times[frame];
    const left=80, right=560, top=22, bottom=370;
    const cx=records.xmin/2+records.xmax/2, cy=records.ymin/2+records.ymax/2;
    const scale=Math.min(right-left,bottom-top)/records.span;
    const viewX=(right-left)/scale, viewY=(bottom-top)/scale;
    const minX=cx-viewX/2, minY=cy-viewY/2;
    const projectX=x=>left+(x-minX)*scale, projectY=y=>bottom-(y-minY)*scale;
    const label=(x,y,s,anchor="middle",fill="#97b2c7")=>'<text x="'+x+'" y="'+y+'" font-size="12" fill="'+fill+'" text-anchor="'+anchor+'">'+escape(s)+'</text>';
    let markup='<rect x="'+left+'" y="'+top+'" width="'+(right-left)+'" height="'+(bottom-top)+'" fill="#091b2a" stroke="#365a70"/>';
    for(let i=0;i<=4;i++) {
      const x=left+(right-left)*i/4, y=bottom-(bottom-top)*i/4;
      markup+='<path d="M'+x+' '+top+' V'+bottom+' M'+left+' '+y+' H'+right+'" stroke="#29495d" stroke-dasharray="3 4"/>';
      markup+=label(x,bottom+20,valueLabel(minX+viewX*i/4))+label(left-8,y+4,valueLabel(minY+viewY*i/4),"end");
    }
    markup+=label((left+right)/2,410,"X 坐标 · 原记录单位")+label(25,15,"Y 坐标","start");
    let positions="", index=0;
    for(const [id,points] of records.series) {
      const color=colors[index++%colors.length], last=latestIndex(points,time);
      if(last<0) continue;
      const visible=points.slice(0,last+1);
      const path=visible.map(p=>projectX(p.x)+","+projectY(p.y)).join(" ");
      const p=visible[visible.length-1], x=projectX(p.x), y=projectY(p.y);
      markup+='<polyline points="'+path+'" fill="none" stroke="'+color+'" stroke-width="2.5" stroke-linejoin="round"/>';
      markup+='<circle cx="'+x+'" cy="'+y+'" r="5" fill="'+color+'" stroke="#e5f2fa" stroke-width="1.2"/>'+label(x+9,y-9,id,"start",color);
      positions+='<tr><td>'+escape(id)+'</td><td>'+valueLabel(p.x)+'</td><td>'+valueLabel(p.y)+'</td><td>'+valueLabel(p.time)+'</td></tr>';
    }
    element("trajectoryPlot").innerHTML=markup;
    element("trajectoryPositions").innerHTML=positions;
    element("trajectoryTime").textContent=valueLabel(time);
    element("trajectoryCount").textContent=records.series.size;
    const progress=(frame+1)+" / "+records.times.length;
    element("trajectoryFrame").textContent=progress;
    element("trajectoryProgressLabel").textContent=progress;
    element("trajectoryProgress").value=frame;
  }

  function play() {
    if(timer!==undefined) clearInterval(timer);
    if(frame===records.times.length-1) frame=0;
    element("trajectoryStatus").textContent="播放中";
    element("trajectoryPlay").disabled=true;
    element("trajectoryPause").disabled=false;
    render();
    timer=setInterval(()=>{
      if(frame<records.times.length-1) frame++;
      render();
      if(frame===records.times.length-1) stop("已完成");
    },1000/Number(element("trajectorySpeed").value));
  }

  function loadExample() {
    load(exampleRows(),"固定路线示例","当前数据为预设路线点，仅用于演示坐标回放。");
  }

  element("trajectoryFile").addEventListener("change",async event=>{
    const file=event.target.files[0];
    if(!file) return;
    try{
      if(file.size>2_000_000) throw new Error("文件需小于 2 MB。");
      const rows=parseCSV(await file.text());
      load(rows,"导入记录","已载入 "+file.name+"，共 "+rows.length+" 条坐标记录。");
    }catch(error){
      element("trajectoryMessage").textContent=error.message;
    }finally{
      event.target.value="";
    }
  });
  element("trajectoryExample").addEventListener("click",loadExample);
  element("trajectoryPlay").addEventListener("click",play);
  element("trajectoryPause").addEventListener("click",()=>stop("已暂停"));
  element("trajectoryReset").addEventListener("click",()=>{stop("就绪");frame=0;render()});
  element("trajectoryProgress").addEventListener("input",()=>{stop("已暂停");frame=Number(element("trajectoryProgress").value);render()});
  element("trajectorySpeed").addEventListener("input",()=>{
    element("trajectorySpeedLabel").textContent=element("trajectorySpeed").value+" 帧/秒";
    if(timer!==undefined) play();
  });
  loadExample();
})();
