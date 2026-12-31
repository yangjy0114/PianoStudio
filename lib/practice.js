/* USB MIDI input and deterministic, audio-free piano practice. No network, outputs, or SysEx. */
(function(g){
'use strict';
const now=()=>g.performance?.now?.()??Date.now(), clamp=(x,a,b)=>Math.max(a,Math.min(x,b)), finite=Number.isFinite;
const eps=1e-8,validPitch=p=>Number.isInteger(p)&&p>=0&&p<=127;
const ranges=Object.freeze({standard:Object.freeze({onTime:100,match:250}),relaxed:Object.freeze({onTime:200,match:450})});
function lower(a,x,sel){let l=0,h=a.length;while(l<h){const i=(l+h)>>>1;if(sel(a[i])<x)l=i+1;else h=i;}return l;}

// "Held" is the position of physical keys. "Sounding" can additionally include a key
// released under CC64; sustain must never pass a physical key test.
function Midi(o={}){
 if(!(this instanceof Midi))return new Midi(o);
 const clock=o.now||now;
 let access=null,port=null,requested=null,wanted=null,pending=null,auto=true,status='idle',error='',ticket=0;
 const pressed=Array.from({length:16},()=>new Map()), latched=Array.from({length:16},()=>new Set()), pedal=Array(16).fill(false);
 const ports=()=>access?Array.from(access.inputs.values()).filter(p=>p.state!=='disconnected'):[];
 function physical(){
   const held=new Set(),sounding=new Set();
   for(let c=0;c<16;c++){for(const p of pressed[c].keys())held.add(p);for(const p of latched[c])sounding.add(p);}
   for(const p of held)sounding.add(p);
   return {held,sounding,sustain:pedal.some(Boolean)};
 }
 this.snapshot=()=>({status,error,devices:ports().map(p=>({id:p.id,name:p.name||'MIDI 输入',manufacturer:p.manufacturer||'',state:p.state||'connected',connection:p.connection||'closed'})),selected:port?.id??null,requested,...physical()});
 const emitState=()=>o.onState?.(this.snapshot());
 const emit=(e)=>o.onEvent?.({...e,...physical()});
 function clear(reason){
   for(let c=0;c<16;c++){pressed[c].clear();latched[c].clear();pedal[c]=false;}
   emit({type:'reset',reason,timeMs:clock()});
 }
 function time(e){
   const tNow=clock(), stamp=finite(e.receivedTime)?e.receivedTime:e.timeStamp;
   return finite(stamp)&&stamp>=0&&stamp<=tNow+50&&stamp>=tNow-15000?stamp:tNow;
 }
 function message(e){
   if(!port||port.state==='disconnected')return;
   const d=e.data;
   if(!d||d.length<3)return;
   const s=d[0],k=d[1],v=d[2];
   if(!Number.isInteger(s)||s<128||s>=240||!validPitch(k)||!validPitch(v))return;
   const command=s&240,c=s&15,m=pressed[c],hold=latched[c],ts=time(e);
   if(c===9&&!o.includePercussion)return; // General MIDI default percussion channel
   if(command===144&&v>0){
      m.set(k,Math.min(65535,(m.get(k)||0)+1));hold.delete(k);
      emit({type:'on',pitch:k,velocity:v,channel:c,timeMs:ts,deviceId:port.id});return;
   }
   if(command===128||(command===144&&v===0)){
      const count=m.get(k)||0;
      if(count>1)m.set(k,count-1);
      else if(count===1){m.delete(k);if(pedal[c])hold.add(k);else hold.delete(k);}
      emit({type:'off',pitch:k,velocity:v,channel:c,timeMs:ts,deviceId:port.id});return;
   }
   if(command!==176)return;
   if(k===64){
      pedal[c]=v>=64;if(!pedal[c])hold.clear();
      emit({type:'sustain',value:v,down:pedal[c],channel:c,timeMs:ts,deviceId:port.id});
   }else if(k===120||k===123||k===121){
      if(k!==121)m.clear();hold.clear();pedal[c]=false;
      emit({type:'reset',reason:'channel-reset',channel:c,timeMs:ts,deviceId:port.id});
   }
 }
 function detach(){
   const old=port;port=null;
   if(old){old.onmidimessage=null;try{let p=old.close?.();p?.catch?.(()=>{});}catch(_){}}
 }
 const bind=async(next,reason)=>{
   if(port===next&&next&&status==='ready'){emitState();return this.snapshot();}
   const seq=++ticket;
   if(port!==next){const had=!!port;detach();if(had)clear(reason||'device-changed');}
   if(!next){emitState();return this.snapshot();}
   port=next;
   next.onmidimessage=message;
   status='ready';error='';emitState();
   try{await next.open?.();}
   catch(_){
     if(seq===ticket&&port===next){detach();clear('open-failed');status='error';error='打不开这个 MIDI 输入。关闭占用它的音乐软件后再试。';emitState();}
   }
   return this.snapshot();
 };
 function refresh(reason='devices-changed'){
   const available=ports();
   if(port&&(!available.some(x=>x===port)||port.state==='disconnected')){
      detach();clear('device-disconnected');
   }
   const next=wanted!=null?available.find(p=>p.id===wanted):auto&&available.length===1?available[0]:null;
   if(next){wanted=next.id;requested=next.id;return bind(next,reason);}
   if(wanted!=null)status='disconnected';
   else status=available.length?'select-device':'no-device';
   return bind(null,reason);
 }
 this.connect=()=>{
   if(pending)return pending;
   if(access)return refresh('refresh');
   const request=o.requestMIDIAccess??g.navigator?.requestMIDIAccess?.bind(g.navigator);
   if(!request||(!o.requestMIDIAccess&&g.isSecureContext===false)){
      status='unsupported';error='浏览器或当前页面不支持 MIDI。请在新版 Edge 或 Chrome 中使用本地页面。';emitState();return Promise.resolve(this.snapshot());
   }
   auto=true;status='requesting';error='';emitState();
   const seq=++ticket;
   // Call here, not after the first await: Chromium can enforce a user-gesture permission prompt.
   let task;try{task=request({sysex:false});}catch(e){task=Promise.reject(e);}
   const p=Promise.resolve(task).then(a=>{
      if(seq!==ticket)return this.snapshot();
      if(!a?.inputs||typeof a.inputs.values!=='function')throw Error('invalid MIDI access');
      access=a;a.onstatechange=()=>{refresh().catch(()=>{});};
      return refresh('connected');
   }).catch(e=>{
     if(seq===ticket){
        status=(e?.name==='NotAllowedError'||e?.name==='SecurityError'||e?.name==='PermissionDeniedError')?'denied':'error';
        error=status==='denied'?'没获得 MIDI 权限。可在 Edge 或 Chrome 的站点权限中允许后重试。':'连接 MIDI 失败。请检查 USB 连接或系统 MIDI 驱动后再试。';
        emitState();
     }
     return this.snapshot();
   }).finally(()=>{if(pending===p)pending=null;});
   pending=p;return p;
 };
 this.select=id=>{
   auto=false;wanted=id==null||id===''?null:String(id);requested=wanted;
   return access?refresh('device-changed'):Promise.resolve(this.snapshot());
 };
 this.disconnect=()=>{
   ++ticket;pending=null;if(access)access.onstatechange=null;
   detach();access=null;wanted=null;requested=null;status='idle';error='';clear('disconnected');emitState();
 };
 this.clear=()=>clear('manual-reset');
 this.dispose=this.disconnect;
}

function Clock(songOrDuration,o={}){
 if(!(this instanceof Clock))return new Clock(songOrDuration,o);
 const duration=finite(songOrDuration)?songOrDuration:songOrDuration?.duration;
 if(!(duration>0))throw Error('时钟需要有效曲目。');
 const sys=o.now||now;
 let at=sys(), origin=0, rate=1, loop=null, lap=0, generation=0, disposed=false;
 this.playing=false;
 const point=(ms)=>{
    const elapsed=this.playing?Math.max(0,ms-at)/1000*rate:0;
    const raw=origin+elapsed;
    if(loop){
      const width=loop[1]-loop[0], extra=raw>=loop[1]-eps?Math.floor(Math.max(0,raw-loop[0]+eps)/width):0;
      return {time:extra?clamp(raw-width*extra,loop[0],loop[1]):clamp(raw,loop[0],loop[1]),cycle:lap+extra,generation,segmentStart:origin,speed:rate,ended:false};
    }
    return {time:clamp(raw,0,duration),cycle:lap,generation,segmentStart:origin,speed:rate,ended:raw>=duration-eps};
 };
 function remember(p,t){origin=p.time;lap=p.cycle;at=t;}
 this.sampleAt=(ms)=>{
    const t=sys(),current=point(t);
    const p=point(finite(ms)?clamp(ms,at,t):t);
    if(!finite(ms)&&current.ended&&this.playing){remember(current,t);this.playing=false;}
    return p;
 };
 this.timeAt=ms=>this.sampleAt(ms).time;
 this.getTime=()=>this.sampleAt().time;
 this.play=()=>{
    if(disposed||this.playing)return;
    if((loop&&origin>=loop[1]-eps)||(!loop&&origin>=duration-eps)){origin=loop?loop[0]:0;lap=0;generation++;}
    at=sys();this.playing=true;
 };
 this.pause=()=>{const t=sys();remember(point(t),t);this.playing=false;};
 this.seek=(sec)=>{
    if(!finite(sec))return;origin=loop?clamp(sec,loop[0],loop[1]):clamp(sec,0,duration);
    if(loop&&origin>=loop[1]-eps)origin=loop[0];lap=0;generation++;at=sys();
 };
 this.setSpeed=n=>{if(!finite(n)||n<=0)return;const t=sys();remember(point(t),t);rate=clamp(n,.1,4);};
 this.setLoop=(a,b)=>{
    const next=finite(a)&&finite(b)?[clamp(a,0,duration),clamp(b,0,duration)]:null;
    if(next&&next[1]-next[0]<.02)throw Error('循环区间太短。');
    if((!next&&!loop)||(next&&loop&&loop[0]===next[0]&&loop[1]===next[1]))return;
    const t=sys(),p=point(t);loop=next;origin=next&&(p.time<next[0]||p.time>=next[1])?next[0]:p.time;lap=0;generation++;at=t;
 };
 this.dispose=()=>{this.pause();disposed=true;};
}

function Session(song,o={}){
 if(!(this instanceof Session))return new Session(song,o);
 if(!song||!Array.isArray(song.tracks)||!(song.duration>0))throw Error('练习需要有效曲目。');
 const mode=o.mode==='wait'?'wait':'follow',hands=['L','R','B'].includes(o.hands)?o.hands:'B';
 const rhythm=o.rhythm==='relaxed'?'relaxed':'standard',win=ranges[rhythm],waitRollMs=rhythm==='relaxed'?600:500,wall=o.now||now;
 const start=finite(o.start)?clamp(o.start,0,song.duration):0,end=finite(o.end)?clamp(o.end,start,song.duration):song.duration;
 let speed=finite(o.speed)&&o.speed>0?clamp(o.speed,.1,4):1;
 const selected=o.selectedTracks==null?null:new Set(o.selectedTracks);
 const handTag=tr=>{
   if(o.trackRoles){const v=typeof o.trackRoles.get==='function'?o.trackRoles.get(tr.id):o.trackRoles[tr.id];if(v)return v;}
   const role=String(tr.role||'').toUpperCase(),n=String(tr.name||'');
   if(['L','R','G'].includes(role))return role;
   if(/导唱|演唱|vocal|guide/i.test(n))return 'G';
   if(/左手|\bLH\b|left/i.test(n))return 'L';
   if(/右手|\bRH\b|right/i.test(n))return 'R';
   return null;
 };
 const raw=[];
 for(const tr of song.tracks){
   const h=handTag(tr);
   if(selected?!selected.has(tr.id):(h==='G'||(hands!=='B'&&h&&h!==hands)))continue;
   for(const n of tr.notes||[])if(validPitch(n.pitch)&&finite(n.start)&&n.start>=start-eps&&n.start<end-eps)raw.push({pitch:n.pitch,at:n.start});
 }
 raw.sort((a,b)=>a.at-b.at||a.pitch-b.pitch);
 const group=[],targets=[],byPitch=Array.from({length:128},()=>[]);
 for(const note of raw){
   let cur=group[group.length-1];
   if(!cur||note.at-cur.at>.001){cur={at:note.at,notes:[],seen:new Set()};group.push(cur);}
   if(cur.seen.has(note.pitch))continue;
   cur.seen.add(note.pitch);
   const t={id:targets.length,pitch:note.pitch,at:cur.at,grade:null};targets.push(t);byPitch[t.pitch].push(t);cur.notes.push(t);
 }
 let gen=null,cycle=0,lastLap=null,time=start,runStart=start,idx=0,expireIndex=0,done=false,detached=false,last=null,serial=0,advanced=0;
 let counts={},grades=[];
 const held=new Set(),attempted=new Map(),wrongHeld=new Set();
 let lastWaitEventMs=null;
 const copyCounts=()=>({...counts,unplayed:Math.max(0,counts.total-counts.correct-counts.missed),attempted:counts.correct+counts.wrong});
 function eraseHeld(){held.clear();attempted.clear();wrongHeld.clear();lastWaitEventMs=null;}
 function reset(t=start,keepLap=false){
   for(const n of targets)n.grade=null;
   if(!keepLap)lastLap=null;
   time=clamp(t,start,end);runStart=time;idx=lower(group,time-eps,x=>x.at);expireIndex=lower(targets,time-eps,x=>x.at);
   counts={onTime:0,early:0,late:0,missed:0,wrong:0,correct:0,total:targets.length-expireIndex};
   grades=[];last=null;advanced=0;serial++;
   eraseHeld();
   if(mode==='wait'&&idx<group.length)time=group[idx].at;
   done=mode==='wait'?idx>=group.length:time>=end-eps||counts.total===0;
   if(done&&mode==='wait')time=end;
 }
 function record(kind,t,pitch,delta=null,target=null){
   if(target){if(target.grade)return;target.grade=kind;}
   if(kind==='onTime'||kind==='early'||kind==='late')counts.correct++;
   counts[kind]++;
   const row={kind,pitch,time:t,delta,deltaMs:delta,expectedTime:target?.at??null};grades.push(row);
   if(grades.length>512)grades.splice(0,grades.length-512);
   last=row;serial++;
 }
 function report(){
   return {mode,hands,rhythm,windowMs:win.onTime,matchWindowMs:win.match,waitRollMs,counts:copyCounts(),done,time,start:runStart,end,cycle,groups:group.length,advanced};
 }
 function settle(t,force=false){
   // Slight input delivery grace for MIDI events dispatched after a rendering frame.
   const edge=(win.match+24)*speed/1000;
   while(expireIndex<targets.length&&(force||targets[expireIndex].at+edge<t-eps)){
      const n=targets[expireIndex++];
      if(!n.grade)record('missed',n.at,n.pitch,null,n);
   }
 }
 function sample(s){
   if(s&&typeof s==='object'){
      if(finite(s.speed)&&s.speed>0)speed=clamp(s.speed,.1,4);
      const ng=s.generation,nc=finite(s.cycle)?s.cycle:cycle,ts=finite(s.time)?clamp(s.time,start,end):time;
      if(ng!=null&&gen!=null&&ng!==gen){cycle=nc;reset(finite(s.segmentStart)?clamp(s.segmentStart,start,end):ts);}
      else if(nc>cycle){
         settle(end,true);const lap={...report(),time:end,done:true};
         cycle=nc;lastLap=lap;reset(start,true);
      }else if(nc<cycle)return null;
      if(ng!=null)gen=ng;
      return ts;
   }
   return finite(s)?clamp(s,start,end):time;
 }
 function qualifies(p,t){
   if(!attempted.has(p))return false;
   const releasedAt=attempted.get(p);
   return held.has(p)||(releasedAt!=null&&t-releasedAt<=waitRollMs+eps);
 }
 function advance(t){
   const target=group[idx];
   if(!target||wrongHeld.size||target.notes.some(n=>!qualifies(n.pitch,t)))return;
   for(const n of target.notes)record('correct',target.at,n.pitch,null,n);
   attempted.clear();wrongHeld.clear();idx++;advanced++;
   if(idx>=group.length){done=true;time=end;}else time=group[idx].at;
 }
 this.update=s=>{
   if(detached||mode==='wait')return this.snapshot();
   const t=sample(s);if(t==null||done)return this.snapshot();
   if(t+1e-6<time)return this.snapshot();
   time=t;settle(t);
   if(t>=end-eps){settle(end,true);done=true;}
   return this.snapshot();
 };
 this.handle=(e,s)=>{
   if(detached||!e||!e.type)return this.snapshot();
   if(e.type==='reset'){eraseHeld();return this.snapshot();}
   if(e.type!=='on'&&e.type!=='off')return this.snapshot();
   if(!validPitch(e.pitch))return this.snapshot();
   if(mode==='wait'){
      if(done)return this.snapshot();
      const p=e.pitch,ts=Math.max(lastWaitEventMs??-Infinity,finite(e.timeMs)?e.timeMs:wall());
      lastWaitEventMs=ts;
      if(e.held&&typeof e.held[Symbol.iterator]==='function'){
         held.clear();for(const h of e.held)if(validPitch(h))held.add(h);
      }else if(e.type==='on')held.add(p);else held.delete(p);
      // A real attack is required. Keep a physically held attack eligible indefinitely;
      // if released, permit a short roll into the next chord tone before it expires.
      for(const [h,released] of attempted){
         if(!held.has(h)&&released==null)attempted.set(h,ts);
         else if(released!=null&&ts-released>waitRollMs+eps)attempted.delete(h);
      }
      for(const h of wrongHeld)if(!held.has(h))wrongHeld.delete(h);
      if(e.type==='on'){
         if(group[idx].seen.has(p))attempted.set(p,null);
         else{wrongHeld.add(p);record('wrong',time,p);}
      }
      advance(ts);return this.snapshot();
   }
   if(e.type!=='on')return this.snapshot();
   const t=sample(s);if(t==null||done)return this.snapshot();
   time=Math.max(time,t);
   const radius=win.match*speed/1000,a=byPitch[e.pitch];
   let best=null,bestDelta=Infinity;
   for(let i=lower(a,Math.max(runStart-eps,t-radius-eps),n=>n.at);i<a.length&&a[i].at<=t+radius+eps;i++){
      if(a[i].grade)continue;
      const dt=(t-a[i].at)*1000/speed;
      if(Math.abs(dt)<Math.abs(bestDelta)-eps){best=a[i];bestDelta=dt;}
   }
   if(!best)record('wrong',t,e.pitch);
   else record(Math.abs(bestDelta)<=win.onTime+1e-6?'onTime':bestDelta<0?'early':'late',t,e.pitch,bestDelta,best);
   settle(time);return this.snapshot();
 };
 this.getTime=()=>time;
 this.setSpeed=v=>{if(finite(v)&&v>0)speed=clamp(v,.1,4);};
 this.seek=t=>{if(finite(t))reset(t);return this.snapshot();};
 this.reset=()=>{gen=null;cycle=0;reset(start);return this.snapshot();};
 this.finish=()=>{if(mode==='follow'&&!done){settle(end,true);time=end;done=true;}return this.snapshot();};
 this.clearInput=()=>{eraseHeld();return this.snapshot();};
 this.dispose=()=>{detached=true;eraseHeld();};
 this.report=report;
 this.snapshot=()=>{
   let current=null;
   if(!done&&mode==='wait')current=group[idx]??null;
   else if(!done&&group.length){
      let i=lower(group,time-eps,v=>v.at);
      const prev=group[i-1],next=group[i],radius=win.match*speed/1000;
      if(prev&&prev.at>=runStart-eps&&time-prev.at<=radius&&(prev.notes.some(n=>!n.grade)||!next||time-prev.at<=next.at-time))current=prev;
      else current=next??null;
   }
   const expected=new Set(),hits=new Set(),all=new Set();
   if(current)for(const n of current.notes){
      all.add(n.pitch);
      if(mode==='wait'?qualifies(n.pitch,Math.max(lastWaitEventMs??-Infinity,wall())):n.grade&&n.grade!=='missed')hits.add(n.pitch);else expected.add(n.pitch);
   }
   return {...report(),expected,hits,targets:all,last,grades:grades.slice(),groupTime:current?.at??null,groupIndex:current?lower(group,current.at,x=>x.at):null,lastLap,serial};
 };
 reset();
}
g.Practice=Object.freeze({Midi,Clock,Session,windows:ranges});
})(typeof window==='object'?window:globalThis);
