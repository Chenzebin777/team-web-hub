import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";
const source=readFileSync(new URL("./site/genswarm/js/model.js",import.meta.url),"utf8")
const {advance,createWorld,defaults,norm,dot,step}=vm.runInNewContext(source+";({advance,createWorld,defaults,norm,dot,step})",{Math,Object,Array,Infinity});
function run(k,opts,seconds){
const w=createWorld(k,{...defaults(k),...opts});let min=w.minGap,reverse=0;
assert(min>=0);
for(let i=0;i<seconds/step;i++){
 const vs=w.robots.map(r=>r.next);advance(w);
 min=Math.min(min,w.minGap);
 for(const [j,r] of w.robots.entries()){
 assert(r.pos.every(Number.isFinite)&&norm(r.next)<=w.p.speed+1e-7);
 if(i>=seconds/step/2&&dot(vs[j],r.next)<0)reverse++
 }
}
assert(min>=-1e-6,k+" min gap "+min);
return {rounds:w.rounds,min,reverse:reverse/(seconds/step/2*w.p.count)}
}
let cases=[];
for(let ways=2;ways<=4;ways++)for(let count=4;count<=16;count++){
const value=run("crossing",{ways,count},60);assert(value.rounds>=2);cases.push(value)
}
console.log("crossing",cases.length,"min rounds",Math.min(...cases.map(x=>x.rounds)),"min gap",Math.min(...cases.map(x=>x.min)));
for(const align of [.2,.7,1,2]){const stats=run("flocking",{align,obstacles:0},30);console.log("align",align,stats.reverse);assert(stats.reverse<.01)}
for(let shape=0;shape<6;shape++)run("shaping",{shape,count:16,size:.65},10);
for(const k of ["shaping","flocking","encircling","crossing"]){
console.log(k,run(k,{},600))
}
