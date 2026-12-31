/* Offline transport for Salamander Grand Piano V3 recordings. No network or synthetic oscillators. */
(function (global) {
  'use strict';
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  const fail=m=>{throw new Error(m);};
  const lower=(arr,x,field)=>{let l=0,h=arr.length;while(l<h){const i=(l+h)>>>1;if(arr[i][field]<x)l=i+1;else h=i;}return l;};
  function lastAt(arr,x){let l=0,h=arr.length;while(l<h){const i=(l+h)>>>1;if(arr[i].tick<=x)l=i+1;else h=i;}return arr[l-1];}
  function parse(input){
    const b=input instanceof Uint8Array?input:input instanceof ArrayBuffer?new Uint8Array(input):null;
    if(!b||b.length<14)fail('不是完整的标准 MIDI 文件。');
    if(b.length>16*1024*1024)fail('文件太大：支持 16 MB 以内的 MIDI。');
    const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
    let p=0;
    const tag=k=>String.fromCharCode(...b.subarray(k,k+4));
    if(tag(0)!=='MThd')fail('未找到 MIDI 文件头。请导入 .mid 或 .midi 文件。');
    const hlen=v.getUint32(4), format=v.getUint16(8), ntracks=v.getUint16(10), div=v.getUint16(12);
    if(hlen<6||8+hlen>b.length)fail('MIDI 文件头不完整。');
    if(format>1)fail('仅支持标准 MIDI 0 型和 1 型文件。');
    if(!ntracks||ntracks>512||(format===0&&ntracks!==1))fail('MIDI 轨道数不受支持。');
    if(!div||(div&0x8000))fail('此 MIDI 未使用节拍计时（PPQ），不能划分小节。');
    p=8+hlen;
    const tempos=[{tick:0,us:500000}], meters=[{tick:0,num:4,den:4,bb:8}];
    const raw=[];
    let songTick=0, noteTick=0, events=0, noteCount=0, droppedDrums=0, ti=0;
    const decodeText=bytes=>{
      for(const enc of ['utf-8','gb18030','windows-1252']){
        try{return new TextDecoder(enc,{fatal:true}).decode(bytes).replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,100);}catch(_){}
      }
      return '';
    };
    while(ti<ntracks){
      if(p+8>b.length)fail('MIDI 缺少轨道或轨道已截断。');
      const id=tag(p), size=v.getUint32(p+4), end=p+8+size;
      if(end>b.length)fail('MIDI 轨道长度超过文件末尾。');p+=8;
      if(id!=='MTrk'){p=end;continue;}
      let tick=0,status=0,name='';
      const channels=new Map(), pending=new Map();
      function read(){if(p>=end)fail('MIDI 事件已截断。');return b[p++];}
      function vlq(){let x=0;for(let i=0;i<4;i++){const c=read();x=x*128+(c&127);if(c<128)return x;}fail('MIDI 可变长数值无效。');}
      function finish(q,t){if(t>q.a){channels.get(q.c).push({pitch:q.k,a:q.a,z:t,velocity:q.v});noteTick=Math.max(noteTick,t);}}
      function resetChannel(c){for(const [key,queue] of pending){if((key>>7)===c){for(let i=queue.head;i<queue.a.length;i++)finish(queue.a[i],tick);pending.delete(key);}}}
      while(p<end){
        if(++events>850000)fail('MIDI 事件太多，无法在此播放器中安全打开。');
        tick+=vlq();if(tick>0x7fffffff)fail('MIDI 时间线过长。');
        let s=read();
        if(s<128){if(!status)fail('MIDI 缺少通道状态字节。');p--;s=status;}
        if(s===255){status=0;const type=read(),n=vlq(),a=p;if(p+n>end)fail('MIDI 元数据已截断。');p+=n;
          if(type===0x03&&!name&&n)name=decodeText(b.subarray(a,a+Math.min(n,400)));
          else if(type===0x51&&n===3){const us=b[a]*65536+b[a+1]*256+b[a+2];if(us>0)tempos.push({tick,us});}
          else if(type===0x58&&n===4){const num=b[a],pow=b[a+1],bb=b[a+3]||8;if(num>0&&pow<=7)meters.push({tick,num,den:2**pow,bb});}
          else if(type===0x2f){p=end;break;}
          continue;
        }
        if(s===0xf0||s===0xf7){status=0;const n=vlq();if(p+n>end)fail('系统消息长度无效。');p+=n;continue;}
        if(s>=0xf0)fail('此 MIDI 中包含不受支持的系统事件。');
        status=s;const cmd=s>>4,c=s&15,k=read(),u=(cmd===12||cmd===13)?0:read();
        if(k>=128||u>=128)fail('MIDI 音符或力度超出有效范围。');
        if(cmd===9&&u){
          if(++noteCount>180000)fail('MIDI 音符太多；请先导出要练习的声部。');
          if(c===9){droppedDrums++;continue;}
          if(!channels.has(c))channels.set(c,[]);
          const key=c*128+k;
          let queue=pending.get(key);if(!queue){queue={a:[],head:0};pending.set(key,queue);}
          queue.a.push({c,k,v:u,a:tick});
        }else if(cmd===8||(cmd===9&&!u)){
          const key=c*128+k,queue=pending.get(key);if(!queue)continue;
          finish(queue.a[queue.head++],tick);
          if(queue.head===queue.a.length)pending.delete(key);
        }else if(cmd===11&&(k===120||k===123)){resetChannel(c);}
      }
      for(const queue of pending.values())for(let i=queue.head;i<queue.a.length;i++)finish(queue.a[i],tick);
      for(const [channel,notes] of channels)if(notes.length)raw.push({name:(name||('音轨 '+(ti+1)))+(channels.size>1?' · Ch '+(channel+1):''),channel,sourceTrack:ti,notes});
      songTick=Math.max(songTick,tick);ti++;p=end;
    }
    if(!raw.length)fail(droppedDrums?'这个 MIDI 只有打击乐，没有可练习的钢琴音符。':'这个 MIDI 没有带时长的音符。');
    function compact(arr){arr.sort((a,b)=>a.tick-b.tick);const out=[];for(const a of arr){if(out.length&&out[out.length-1].tick===a.tick)out[out.length-1]=a;else out.push(a);}return out;}
    const tempo=compact(tempos);tempo[0].sec=0;
    for(let i=1;i<tempo.length;i++){const a=tempo[i-1],z=tempo[i];z.sec=a.sec+(z.tick-a.tick)*a.us/(div*1e6);}
    const toSec=t=>{const a=lastAt(tempo,t);return a.sec+(t-a.tick)*a.us/(div*1e6);};
    const duration=toSec(songTick);
    if(!Number.isFinite(duration)||duration>86400)fail('MIDI 时长超过 24 小时。');
    const tracks=raw.map((r,id)=>({id,name:r.name,channel:r.channel,sourceTrack:r.sourceTrack,notes:r.notes.map(n=>({pitch:n.pitch,start:toSec(n.a),end:toSec(n.z),velocity:n.velocity})).sort((a,b)=>a.start-b.start||a.pitch-b.pitch)}));
    // Repeated identical meter markings should not restart the bar.
    const sig=compact(meters).filter((a,i,v)=>!i||a.num!==v[i-1].num||a.den!==v[i-1].den||a.bb!==v[i-1].bb);
    const bars=[];let t=0,si=0;
    while(t<songTick-1e-7){
      while(si+1<sig.length&&sig[si+1].tick<=t+1e-7)si++;
      const s=sig[si],next=Math.min(songTick, t+div*32*s.num/(s.bb*s.den),si+1<sig.length?sig[si+1].tick:Infinity);
      if(next<=t||bars.length>=40000)fail('MIDI 小节数量超出上限。');
      // Many sequencers append a single end-of-track tick after the final whole bar.
      if(bars.length&&songTick-t<=1&&noteTick<=t)break;
      bars.push({number:bars.length+1,start:toSec(t),end:toSec(next),numerator:s.num,denominator:s.den});t=next;
    }
    if(bars.length)bars[bars.length-1].end=duration;
    const tempoMap=tempo.map(({sec,us})=>({start:sec,bpm:60000000/us}));
    return {tracks,bars,duration,droppedDrums,format,ppq:div,tempoMap};
  }

  function bank(){
    const b=global.PianoBank;
    if(!b||b.version!==2||!Array.isArray(b.rows)||b.rows.length<24)fail('缺少离线钢琴录音包，请完整解压后再打开。');
    return b.rows;
  }
  const noteVelocity=n=>Number.isFinite(n.velocity)&&n.velocity>0?clamp(n.velocity,1,127):77;
  const sampleRow=(rows,n)=>{
    const p=clamp(n.pitch,21,108),vel=noteVelocity(n);
    let best=null,bestD=Infinity;
    // First prefer the closest recorded key, then the closest of its three strikes.
    for(const row of rows){const d=Math.abs(row[0]-p)*256+Math.abs(row[1]-vel);if(d<bestD){bestD=d;best=row;}}
    return best;
  };
  async function loadSamples(ctx,events,progress){
    const rows=bank(),needed=new Set();
    const mapping=new Map();
    for(const e of events){
      const n=e.n,key=n.pitch+'@'+noteVelocity(n);
      let row=mapping.get(key);if(!row){row=sampleRow(rows,n);mapping.set(key,row);}
      e.row=row;needed.add(row);
    }
    const list=Array.from(needed),decoded=new Map();let next=0,done=0;
    async function worker(){
      while(next<list.length){
        const row=list[next++],str=global.atob(row[3]),bytes=new Uint8Array(str.length);
        for(let i=0;i<str.length;i++)bytes[i]=str.charCodeAt(i);
        let audio;
        try{audio=await ctx.decodeAudioData(bytes.buffer);}
        catch(_){fail('无法解码本地钢琴录音；请换用较新的浏览器。');}
        if(!audio||audio.duration<.15||audio.numberOfChannels!==2)fail('本地钢琴录音数据不完整。');
        decoded.set(row,audio);done++;
        if(progress)progress(done,list.length);
      }
    }
    const threads=Math.min(6,list.length);await Promise.all(Array.from({length:threads},worker));
    return decoded;
  }
  function mixer(ctx){
    const mix=ctx.createGain(),lim=ctx.createDynamicsCompressor(),output=ctx.createGain();
    mix.gain.value=.68;lim.threshold.value=-12;lim.knee.value=10;lim.ratio.value=12;lim.attack.value=.003;lim.release.value=.14;
    output.gain.value=.86;mix.connect(lim);lim.connect(output);output.connect(ctx.destination);
    return {mix,output};
  }
  function playRecorded(ctx,bus,decoded,e,when,length,age,limit){
    if(length<.001)return null;
    const row=e.row,buffer=decoded.get(row),n=e.n;
    const rate=2**((clamp(n.pitch,0,127)-row[0])/12),offset=Math.max(0,age)*rate;
    if(offset>=buffer.duration-.001)return null;
    const src=ctx.createBufferSource(),g=ctx.createGain();
    src.buffer=buffer;src.playbackRate.value=rate;
    const gain=clamp(row[2]*(noteVelocity(n)/row[1])**1.35,.015,4.8);
    const available=(buffer.duration-offset)/rate,hold=Math.min(length,available),off=when+hold;
    const attack=Math.min(age>.001?.014:.003,hold*.38);
    const rel=clamp(Math.min(.17+.08*clamp((67-n.pitch)/45,0,1),available-hold,limit-off),0,.25);
    g.gain.setValueAtTime(.00001,when);g.gain.linearRampToValueAtTime(gain,when+attack);
    // At a loop boundary or final stop, taper before the boundary; never spill a previous chord.
    if(rel>.006){g.gain.setValueAtTime(gain,off);g.gain.exponentialRampToValueAtTime(.00001,off+rel);}
    else if(hold-attack>.004){g.gain.setValueAtTime(gain,off-.003);g.gain.linearRampToValueAtTime(0,off);}
    else{g.gain.linearRampToValueAtTime(0,off);}
    src.connect(g);g.connect(bus);src.start(when,offset);src.stop(off+rel+.001);
    return {src,g,when};
  }
  async function renderAudio(song,options={}){
    const AC=global.OfflineAudioContext||global.webkitOfflineAudioContext;
    if(!AC)fail('浏览器不支持离线录音试听。');
    const a=clamp(Number.isFinite(options.start)?options.start:0,0,song.duration);
    const b=clamp(Number.isFinite(options.end)?options.end:Math.min(song.duration,a+20),a,song.duration);
    if(b-a<.02||b-a>35)fail('离线试听区间需在 0.02 到 35 秒之间。');
    const sr=44100,lead=.035,tail=.30;
    const ctx=new AC(2,Math.ceil((b-a+lead+tail)*sr),sr),{mix}=mixer(ctx);
    const events=[];
    for(const t of song.tracks){
      const level=options.trackLevels?.[t.id]??1;
      if(!(level>0))continue;
      const node=ctx.createGain();node.gain.value=clamp(level,0,1);node.connect(mix);
      for(const n of t.notes){if(n.end>a&&n.start<b)events.push({n,node,start:n.start,end:n.end});}
    }
    const decoded=await loadSamples(ctx,events);
    for(const e of events){
      const start=Math.max(e.start,a);const end=Math.min(e.end,b);
      playRecorded(ctx,e.node,decoded,e,start-a+lead,end-start,start-e.start,b-a+lead+tail);
    }
    return ctx.startRendering();
  }

  function Transport(song){
    if(!(this instanceof Transport))return new Transport(song);
    if(!song||!Array.isArray(song.tracks)||!(song.duration>0))fail('没有可播放的曲目。');
    this.song=song; this.playing=false;this.loading=false;this.ready=false;this.progress=0;
    let ctx=null,mix=null,output=null,bus=new Map(),dead=false,want=false,token=0,readyWork=null,decoded=null,volume=.86;
    let speed=1,loop=null,position=0,anchor=0,origin=0,queued=0,first=true,timer=null;
    const enabled=new Map(song.tracks.map(t=>[t.id,true])), voices=new Set();
    const score=[];
    for(const tr of song.tracks){for(const n of tr.notes)score.push({n,track:tr.id,start:n.start,end:n.end});}
    score.sort((a,b)=>a.start-b.start||a.n.pitch-b.n.pitch);
    const maxes=[];let mx=-Infinity;for(const n of score){mx=Math.max(mx,n.end);maxes.push(mx);}
    const pointAt=(wall)=>{
      const unfolded=origin+Math.max(0,wall-anchor)*speed;
      if(loop&&unfolded>=loop[1]){
        const width=loop[1]-loop[0],k=Math.floor((unfolded-loop[0])/width);
        return {t:loop[0]+(unfolded-loop[0]-k*width),turn:k};
      }
      return {t:Math.min(song.duration,unfolded),turn:0};
    };
    this.getTime=()=>this.playing?pointAt(ctx.currentTime).t:position;
    function audio(){
      if(ctx)return;
      const AC=global.AudioContext||global.webkitAudioContext;if(!AC)fail('这个浏览器不支持 Web Audio。请使用较新的 Chrome、Edge、Firefox 或 Safari。');
      ctx=new AC({latencyHint:'interactive'});
      ({mix,output}=mixer(ctx));output.gain.value=volume;
      for(const id of enabled.keys()){const g=ctx.createGain();g.gain.value=enabled.get(id)?1:0;g.connect(mix);bus.set(id,g);}
    }
    this.prepare=()=>{
      if(dead)return Promise.reject(new Error('播放器已关闭。'));
      audio();
      if(!readyWork){
        this.loading=true;
        readyWork=loadSamples(ctx,score,(done,total)=>{this.progress=done/total;})
          .then(buffers=>{if(!dead){decoded=buffers;this.ready=true;this.progress=1;}})
          .catch(e=>{readyWork=null;throw e;})
          .finally(()=>{this.loading=false;});
      }
      return readyWork;
    };
    function disconnect(v){voices.delete(v);try{v.src.disconnect();v.g.disconnect();}catch(_){}}
    function stopSources(){
      if(timer!==null){clearInterval(timer);timer=null;}
      if(!ctx)return;
      const now=ctx.currentTime;
      for(const v of Array.from(voices)){
        // Stop scheduled starts as well as sounding voices, leaving a short de-click fade.
        const p=v.g.gain;
        try{if(v.when<=now&&p.cancelAndHoldAtTime){p.cancelAndHoldAtTime(now);p.linearRampToValueAtTime(0,now+.008);v.src.stop(now+.009);}
          else{p.cancelScheduledValues(now);p.setValueAtTime(0,now);v.src.stop(now);}}
        catch(_){disconnect(v);}
        voices.delete(v);
      }
    }
    function sound(e,when,length,age,limit){
      if(voices.size>=192)return;
      const v=playRecorded(ctx,bus.get(e.track),decoded,e,when,length,age,limit);
      if(v){voices.add(v);v.src.onended=()=>disconnect(v);}
    }
    function putSegment(t,z,w,hardEnd,chase){
      if(z<=t)return;let i=lower(score,t-1e-8,'start'),count=0;
      const emit=(e,at,age)=>{
        const clipped=Math.min(e.end,loop?loop[1]:song.duration);
        sound(e,at,(clipped-Math.max(t,e.start))/speed,age/speed,hardEnd);};
      if(chase&&t>0&&i>0){
        for(let j=i-1;j>=0&&maxes[j]>t&&i-j<=8192&&count<160;j--){
          const e=score[j];if(e.start<t-1e-8&&e.end>t+.001){emit(e,w,t-e.start);count++;}
        }
      }
      while(i<score.length&&score[i].start<z-1e-8&&count<4096){
        const e=score[i++];emit(e,w+Math.max(0,e.start-t)/speed,0);count++;
      }
    }
    const pump=()=>{
      if(!this.playing||!ctx)return;
      const now=ctx.currentTime;
      if(!loop&&origin+(now-anchor)*speed>=song.duration){
        position=song.duration;want=false;this.playing=false;stopSources();return;
      }
      const horizon=now+.125;
      if(queued<now-.004){queued=now;first=true;}
      let w=queued,guard=0;
      while(w<horizon-1e-7&&guard++<32){
        const info=pointAt(w),t=info.t,hard=loop?loop[1]:song.duration;
        if(t>=hard-1e-9){if(!loop)break;w+=1e-7;first=true;continue;}
        const until=w+(hard-t)/speed, ew=Math.min(until,horizon);
        putSegment(t,Math.min(hard,t+(ew-w)*speed),w,until,first);
        first=(ew>=until-1e-9);w=ew;
        if(!loop&&first)break;
        if(first&&loop)w+=1e-10;
      }
      queued=w;
    };
    const arm=()=>{
      stopSources();origin=position;anchor=ctx.currentTime+.012;queued=anchor;first=true;this.playing=true;pump();timer=setInterval(pump,25);
    };
    this.play=async()=>{
      if(dead)fail('播放器已关闭。');if(this.playing)return;
      want=true;const seq=++token;
      try{
        audio();
        // Resume is invoked directly in the gesture, before waiting on the preloaded sample bank.
        const resumed=ctx.state==='running'?Promise.resolve():ctx.resume();
        await Promise.all([resumed,this.prepare()]);
      }catch(e){if(seq===token)want=false;throw e;}
      if(dead||!want||seq!==token)return;
      if(loop&&(position<loop[0]||position>=loop[1]-1e-7))position=loop[0];else if(position>=song.duration-1e-7)position=0;
      arm();
    };
    this.pause=()=>{
      if(this.playing)position=this.getTime();
      want=false;token++;this.playing=false;stopSources();
    };
    this.seek=(sec)=>{
      if(!Number.isFinite(sec))return;
      position=loop?clamp(sec,loop[0],loop[1]):clamp(sec,0,song.duration);
      if(this.playing){if(loop&&position>=loop[1]-1e-7)position=loop[0];arm();}
    };
    this.setSpeed=(n)=>{
      if(!Number.isFinite(n)||n<=0)return;
      const v=clamp(n,.1,4);if(v===speed)return;
      position=this.getTime();speed=v;if(this.playing)arm();
    };
    this.setLoop=(a,b)=>{
      let next=null;
      if(Number.isFinite(a)&&Number.isFinite(b)){
        a=clamp(a,0,song.duration);b=clamp(b,0,song.duration);
        if(b-a<.02)fail('循环区间太短。');next=[a,b];
      }
      if((!next&&!loop)||(next&&loop&&a===loop[0]&&b===loop[1]))return;
      position=this.getTime();loop=next;
      if(loop&&(position<loop[0]||position>=loop[1]))position=loop[0];
      if(this.playing)arm();
    };
    this.setAudible=(id,val)=>{
      if(!enabled.has(id))return;enabled.set(id,!!val);
      if(ctx){const p=bus.get(id).gain;const at=ctx.currentTime;p.cancelScheduledValues(at);p.setTargetAtTime(val?1:0,at,.002);}
    };
    this.setVolume=(v)=>{if(Number.isFinite(v)){volume=clamp(v,0,1);if(output)output.gain.setTargetAtTime(volume,ctx.currentTime,.01);}};
    this.dispose=()=>{if(dead)return;dead=true;this.pause();decoded=null;this.ready=false;if(ctx){try{const c=ctx.close();if(c&&c.catch)c.catch(()=>{});}catch(_){}}};
  }
  global.Engine=Object.freeze({parse,Transport,renderAudio});
})(typeof window!=='undefined'?window:globalThis);
