(function(g){
'use strict';
const $=id=>document.getElementById(id), text=(id,s)=>{const e=$(id);if(e&&e.textContent!==s)e.textContent=s;}, press=(id,v)=>$(id)?.setAttribute('aria-pressed',String(v));
const statusLabels={idle:'未连接 MIDI',requesting:'等待浏览器授权…',ready:'电钢琴已连接','no-device':'没找到 MIDI 设备','select-device':'请选择电钢琴',disconnected:'电钢琴已断开',denied:'浏览器未授权 MIDI',unsupported:'此浏览器不支持 Web MIDI',error:'MIDI 连接失败'};
const cfg={mode:'listen',hands:'B',tolerance:'standard',guide:true};
const hint={listen:'听原谱。导唱只控制声音，不影响谱面。',follow:'静音随谱走，接电钢琴才记录判定。',wait:'静音逐组等你：和弦可一起按，也可在很短时间内依次按；新按错的键要先松开。'};
const gradeLabels={onTime:'准时',early:'偏早',late:'偏晚',wrong:'错键',missed:'漏音',correct:'正确'};
let active=null,host=null,midi=null,midiState={status:'idle',devices:[],selected:null},held=new Set(),lastVisual='',lastFeedback='',reported=null,settingsOpen=false,previousStatus='';
function isReady(){return midiState.status==='ready'&&midiState.selected!=null}
function trackList(){return host?.tracks()||[]}
function guideTracks(){return trackList().filter(t=>t.role==='G')}
function choice(){const all=trackList();return (cfg.hands==='B'?all.filter(t=>t.role==='L'||t.role==='R'||t.role==='U'):all.filter(t=>t.role===cfg.hands)).map(t=>t.id);}
function setVisual(){
 const snap=active?.practiceSnapshot();
 const expect=cfg.mode==='listen'||!snap?new Set():snap.expected;const hit=snap?.hits||new Set();
 const sig=[...held].sort().join('.')+'|'+[...expect].sort().join('.')+'|'+[...hit].sort().join('.');
 if(sig!==lastVisual){
  lastVisual=sig;
  document.querySelectorAll('#keyboard .key').forEach(el=>{const pitch=+el.dataset.pitch;el.toggleAttribute('data-held',held.has(pitch));el.toggleAttribute('data-expected',expect.has(pitch));el.toggleAttribute('data-hit',hit.has(pitch));});
 }
 const labels=it=>[...it].sort((a,b)=>a-b).map(n=>host?.note(n)||n).join(' · ');
 text('practiceExpected',expect?.size?'待弹 '+labels(expect):'');
 text('physicalNow',held.size?'实琴 '+labels(held):'');
}
function noteLast(snapshot){
 const result=snapshot?.last;if(!result)return;
 const kind=typeof result==='string'?result:result.kind;
 if(!gradeLabels[kind])return;
 const counts=snapshot.counts||{};const sign=kind+'|'+result.pitch+'|'+result.time+'|'+JSON.stringify(counts);if(sign===lastFeedback)return;lastFeedback=sign;
 const msg=gradeLabels[kind]+(Number.isFinite(result.pitch)?' '+host.note(result.pitch):'')+(Number.isFinite(result.delta)&&['early','late'].includes(kind)?' · '+Math.abs(Math.round(result.deltaMs??result.delta))+' ms':'');
 setFeedback(msg,kind);
}
function setFeedback(s,grade=''){$('practiceFeedback').dataset.grade=grade;text('practiceFeedback',s)}
function refresh(){
 for(const m of ['listen','follow','wait'])press('mode'+m[0].toUpperCase()+m.slice(1),m===cfg.mode);
 press('guideSound',cfg.guide);
 $('guideSound').disabled=cfg.mode!=='listen'||!guideTracks().length;
 text('guideSound',cfg.guide?'导唱开':'导唱关');
 $('practiceSettings').hidden=!settingsOpen;
 press('practiceAdjust',settingsOpen);
 $('practiceFinish').hidden=cfg.mode==='listen';
 $('practiceTolerance').disabled=cfg.mode!=='follow';
 $('practiceHand').disabled=cfg.mode==='listen';
 text('practiceExplain',hint[cfg.mode]+(cfg.mode==='follow'?' “常规”±100 ms，“宽松”±200 ms。':''));
}
function readState(s){
 midiState=s||midiState;
 const sel=$('midiDevice'), devices=midiState.devices||[], selected=typeof midiState.selected==='object'?midiState.selected?.id:midiState.selected;
 const stamp=devices.map(d=>d.id+'='+d.name).join('|');
 if(sel.dataset.stamp!==stamp){sel.dataset.stamp=stamp;sel.replaceChildren(new Option('选 MIDI 设备',''),...devices.map(d=>new Option(d.name||d.manufacturer||'MIDI 输入',d.id)));}
 sel.hidden=!devices.length;sel.value=selected||'';
 $('midiStatus').dataset.status=midiState.status||'error';text('midiStatus',statusLabels[midiState.status]||'MIDI 设备状态未知');
 $('midiStatus').title=midiState.error||'USB MIDI 只在当前窗口读取，不上网。';
 $('midiConnect').disabled=midiState.status==='requesting';
 text('midiConnect',isReady()?'重新连接':'连接电钢琴');
 if(previousStatus==='ready'&&!isReady()&&cfg.mode!=='listen'){
  active?.deviceLost();setFeedback('MIDI 已断开，本段未继续评分。');held.clear();
 }
 if(previousStatus!=='ready'&&isReady()&&active?.mode==='follow'&&active.playing&&!active.session){active.plantSession(active.clock.getTime());setFeedback('已连接电钢琴，从当前位置开始判定。');}
 previousStatus=midiState.status;setVisual();
}
function input(e){
 if(e.held)held=new Set(e.held);
 else if(e.type==='on')held.add(e.pitch);
 else if(e.type==='off')held.delete(e.pitch);
 else if(e.type==='reset')held.clear();
 active?.input(e);
 setVisual();host?.render();
}
async function connect(){
 if(!g.Practice?.Midi){setFeedback('此应用缺少 MIDI 模块，请完整解压后重开。');return;}
 if(!midi)midi=new g.Practice.Midi({onEvent:input,onState:readState});
 try{const out=await midi.connect();if(out)readState(out)}catch(e){readState({status:'error',devices:[],error:e.message})}
}
function showReport(report,reason){
 const dialog=$('practiceReport'), summary=$('practiceReportSummary'), grid=$('practiceReportGrid');grid.replaceChildren();
 if(!report){
  summary.textContent=reason||'这一轮没有 MIDI 判定记录，未生成成绩。';
 }else{
  const c=report.counts||report;if(report.mode==='wait'){
   summary.textContent=reason||'输入等待 · 只统计音高，不作节奏判定。';
   for(const [k,l] of [['correct','正确按键'],['wrong','错键']])cell(l,c[k]||0);
  }else{
   summary.textContent=reason||'静音跟弹 · 仅统计电钢琴发送的 MIDI 音符。';
   for(const [k,l] of [['onTime','准时'],['early','偏早'],['late','偏晚'],['missed','漏音'],['wrong','错键']])cell(l,c[k]||0);
  }
  const pct=(a,b)=>b>0?(100*a/b).toFixed(1)+'%':'—';
  if(report.mode!=='wait'){
   cell('音准（正确 ÷ 已判音符）',pct(c.correct||0,(c.correct||0)+(c.missed||0)));
   cell('节奏（准时 ÷ 已正确匹配）',pct(c.onTime||0,c.correct||0));
  }
  if(Number.isFinite(c.total))cell('本段应弹音数',c.total);
  if(c.unplayed>0)cell('尚未判定',c.unplayed);
 }
 function cell(label,v){const w=document.createElement('div'),a=document.createElement('dt'),b=document.createElement('dd');a.textContent=label;b.textContent=String(v);w.append(a,b);grid.append(w)}
 if(dialog.showModal&&!dialog.open)dialog.showModal();else if(!dialog.showModal)dialog.setAttribute('open','');
}
class Transport {
 constructor(song){
  this.song=song;this.audio=new g.Engine.Transport(song);this.clock=new g.Practice.Clock(song);this.mode=cfg.mode;this.pos=0;this.speed=1;this.loop=null;this.running=false;this.session=null;this.flags=new Map(song.tracks.map(t=>[t.id,true]));this.wrote=false;this.completed=false;this.finishing=false;this.selected=[];active=this;reported=null;lastVisual='';lastFeedback='';refresh();
 }
 get playing(){return this.mode==='listen'?this.audio.playing:this.mode==='follow'?this.clock.playing:this.running}
 get ready(){return this.mode!=='listen'||this.audio.ready}
 get loading(){return this.mode==='listen'&&this.audio.loading}
 syncAudible(){for(const t of trackList()){this.audio.setAudible(t.id,this.flags.get(t.id)!==false&&(t.role!=='G'||cfg.guide));}}
 plantSession(time){
  this.selected=choice();const end=this.loop?this.loop[1]:this.song.duration;
  const lo=this.loop?this.loop[0]:0;
  if(!this.selected.length){this.session=null;return;}
  this.session=new g.Practice.Session(this.song,{mode:this.mode,hands:cfg.hands,rhythm:cfg.tolerance,selectedTracks:this.selected,start:this.loop?lo:Math.max(lo,Math.min(end,time)),end,speed:this.speed});
  if(this.loop&&time>lo+1e-6)this.session.seek(time);
  this.wrote=false;this.completed=false;lastFeedback='';
 }
 async play(){
  this.finishedFlag=false;
  if(this.mode==='listen'){this.syncAudible();await this.audio.play();return}
  if(this.mode==='wait'&&!isReady()){setFeedback('输入等待需要电钢琴。请先点「连接电钢琴」。');settingsOpen=true;refresh();return}
  const wasComplete=this.completed;let time=this.getTime();if(wasComplete||this.completed||time>=this.song.duration-1e-6){time=this.loop?.[0]||0;this.session=null;this.pos=time;this.clock.seek(time);}
  if(!this.session&&isReady())this.plantSession(time);
  if(this.mode==='wait'){
   if(!this.session||this.session.snapshot().done){this.session=null;setFeedback('当前没有所选手的音符。请为轨道分配左右手，或改选双手。');return;}
   this.running=true;this.pos=this.session.getTime();setFeedback('等你按下本组目标键。');setVisual();return
  }
  this.clock.play();setFeedback(isReady()&&this.session?'正在跟弹 · 只判 MIDI 输入':'静音走谱 · 未连接设备或无可判轨，暂不评分');setVisual();
 }
 pause(){if(this.mode==='listen')this.audio.pause();else if(this.mode==='follow')this.clock.pause();else this.running=false}
 getTime(){
  if(this.mode==='listen')return this.audio.getTime();
  if(this.mode==='wait')return this.session&&this.running?this.session.getTime():this.pos;
  const point=this.clock.sampleAt();
  if(this.session&&(this.clock.playing||point.ended)){
   this.session.update(point);const sn=this.session.snapshot();if(sn.lastLap?.counts&&(sn.lastLap.counts.attempted>0||sn.lastLap.counts.missed>0))reported={...sn.lastLap,mode:this.mode};noteLast(sn);setVisual();
   if(sn.done&&!this.loop)this.finish('',true);
  }
  if(!this.loop&&point.time>=this.song.duration-1e-6&&!this.finishing&&(this.session||this.hasStarted)&&!this.finishedFlag){this.finish('',true);}
  return point.time;
 }
 seek(sec){
  this.completed=false;this.finishedFlag=false;this.pos=Number(sec);this.audio.seek(sec);this.clock.seek(sec);
  if(this.session){if(this.mode==='follow'&&this.playing&&isReady())this.plantSession(sec);else if(this.mode==='wait'&&this.running&&isReady()){this.plantSession(sec);if(this.session)this.pos=this.session.getTime();}else{this.session=null;}}
  if(this.mode!=='listen'){reported=null;lastFeedback='';}setVisual();
 }
 setSpeed(n){this.speed=n;this.audio.setSpeed(n);this.clock.setSpeed(n);if(this.session?.setSpeed)this.session.setSpeed(n);else if(this.session&&this.mode==='follow')this.plantSession(this.clock.getTime());}
 setLoop(a,b){this.loop=Number.isFinite(a)&&Number.isFinite(b)?[a,b]:null;this.audio.setLoop(a,b);this.clock.setLoop(a,b);if(this.mode!=='listen'){const t=this.mode==='follow'?this.clock.getTime():this.pos;this.pos=this.loop&&(t<a||t>=b)?a:t;if(this.playing&&isReady())this.plantSession(this.pos);else this.session=null;}}
 setAudible(id,b){this.flags.set(id,!!b);if(guideTracks().some(t=>t.id===id))cfg.guide=guideTracks().some(t=>this.flags.get(t.id)!==false);this.syncAudible();refresh();}
 setVolume(v){this.audio.setVolume(v)}
 dispose(){this.audio.dispose();this.clock.dispose();this.session=null;this.running=false}
 resetMode(mode,resetOnly=false){
  const t=this.mode==='listen'?this.audio.getTime():this.mode==='follow'?this.clock.getTime():this.pos;
  this.pause();this.session=null;this.completed=false;this.finishedFlag=false;this.hasStarted=false;this.mode=mode;this.pos=t;this.audio.seek(t);this.clock.seek(t);this.syncAudible();lastFeedback='';reported=null;
  if(!resetOnly)setFeedback(hint[mode]);else setFeedback('练习设置已更新，重新开始本段。');setVisual();host?.render();
 }
 deviceLost(){const r=this.report();if(r?.counts&&(r.counts.attempted||r.counts.missed))reported=r;if(this.mode==='wait'){this.pos=this.session?.getTime()??this.pos;this.running=false;}else this.clock.pause();this.session=null;this.wrote=false;setVisual()}
 practiceSnapshot(){return this.session?.snapshot()||null}
 input(e){
  if(this.mode==='listen'||!this.session)return;
  if(e.type==='reset'){this.session.handle(e,this.pos);setVisual();return;}
  if(!this.playing||!['on','off'].includes(e.type))return;
  if(e.type==='on')this.wrote=true;
  this.session.handle(e,this.mode==='follow'?this.clock.sampleAt(e.timeMs):this.pos);
  const snap=this.session.snapshot();noteLast(snap);
  if(this.mode==='wait'){
   if(snap.done){if(this.loop){if(this.wrote)reported=this.report();this.pos=this.loop[0];this.plantSession(this.pos);this.pos=this.session?.getTime()??this.pos;setFeedback('一轮完成，循环下一轮。');}else{this.pos=this.session.getTime();this.finish('',true);}}
   else this.pos=this.session.getTime();
  }
 }
 report(){const r=this.session?.report();return r?{...r,mode:this.mode}:null}
 finish(reason,auto=false){
  if(this.finishing||this.mode==='listen'||(auto&&this.finishedFlag))return;
  this.finishing=true;this.finishedFlag=true;this.pause();this.completed=auto||!!this.session?.snapshot()?.done;
  const live=this.report();const report=live?.counts&&(live.counts.attempted>0||live.counts.missed>0)?live:(reported||null);reported=report;this.session=null;
  showReport(report,report?reason:'这一轮没有 MIDI 判定记录，未生成成绩。');setVisual();this.finishing=false;
 }
}
function init(h){
 host=h;
 for(const m of ['listen','follow','wait'])$('mode'+m[0].toUpperCase()+m.slice(1)).onclick=()=>{if(m===cfg.mode)return;cfg.mode=m;active?.resetMode(m);refresh();};
 $('guideSound').onclick=()=>{cfg.guide=!cfg.guide;for(const t of guideTracks()){active?.flags.set(t.id,cfg.guide);t.sound=cfg.guide;if(t.soundEl)t.soundEl.checked=cfg.guide;}active?.syncAudible();refresh()};
 $('midiConnect').onclick=connect;$('midiDevice').onchange=e=>{midi?.select(e.target.value||null)};
 $('practiceAdjust').onclick=()=>{settingsOpen=!settingsOpen;refresh()};
 $('practiceHand').onchange=e=>{cfg.hands=e.target.value;active?.resetMode(cfg.mode,true);refresh()};
 $('practiceTolerance').onchange=e=>{cfg.tolerance=e.target.value;active?.resetMode(cfg.mode,true);refresh()};
 $('practiceFinish').onclick=()=>active?.finish();
 $('scoreFocus').onclick=()=>{const on=document.body.classList.toggle('focusMode');press('scoreFocus',on);text('scoreFocus',on?'返回':'专注');};
 refresh();
}
function onTrackConfig(){active?.syncAudible();if(active&&cfg.mode!=='listen')active.resetMode(cfg.mode,true);refresh();setVisual();}
function onLoaded(){if(active){for(const t of guideTracks()){active.flags.set(t.id,cfg.guide);t.sound=cfg.guide;if(t.soundEl)t.soundEl.checked=cfg.guide;}active.syncAudible();setFeedback(hint[cfg.mode]);}refresh();setVisual();}
function lightTrack(m){return cfg.mode==='listen'||cfg.hands==='B'||m.role===cfg.hands}
g.PracticeDesk={init,Transport,onTrackConfig,onLoaded,lightTrack,mode:()=>cfg.mode,visual:setVisual,started:()=>{if(active)active.hasStarted=true;}};
})(window);
