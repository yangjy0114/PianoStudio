/* Key Practice. Offline MuseScore 3/4 parser, browser JS. */
(function(root){'use strict';
const K=(n,k)=>Array.from(n?.children||[]).filter(x=>x.localName===k),C=(n,k)=>K(n,k)[0],T=(n,k,d='')=>(C(n,k)?.textContent??d).trim(),A=(n,k,d='')=>n?.getAttribute(k)??d,
fail=m=>{throw new Error(m)},unsupported=(s,b)=>fail('暂不支持：'+s+(b?'（第 '+b+' 小节）':'')+'。未载入，以免音画错位。'),EPS=.000001,
N=(s,l)=>{if(s===''||!Number.isFinite(+s))fail('无效的'+l);return +s},
Q=s=>{let [a,b='1',c]=s.split('/');if(c!=null||!Number.isFinite(+a)||!Number.isFinite(+b)||!+b)fail('无效的时值');return 4*a/b},
esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c])),dec=b=>new TextDecoder('utf-8',{fatal:true}).decode(b),
xml=s=>{if(/<!\s*(DOCTYPE|ENTITY)\b/i.test(s))fail('不支持含 DTD 的乐谱');let d=new DOMParser().parseFromString(s,'application/xml');if(d.getElementsByTagName('parsererror').length)fail('乐谱 XML 无效');return d};
const crcTab=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0});
function crc(b){let v=0xffffffff;for(const n of b)v=(v>>>8)^crcTab[(v^n)&255];return(v^0xffffffff)>>>0}
async function unpack(buf){
 let v=new DataView(buf.buffer,buf.byteOffset,buf.byteLength),u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true),p=buf.length-22,lo=Math.max(0,buf.length-65557);
 for(;p>=lo;p--)if(u32(p)===0x06054b50&&p+22+u16(p+20)===buf.length)break;
 if(p<lo||u16(p+4)||u16(p+6)||u16(p+8)!==u16(p+10)||u16(p+10)>4096)fail('MSCZ 压缩目录无效');
 let n=u16(p+10),pos=u32(p+16),limit=pos+u32(p+12),ents=[];
 if(limit>p)fail('MSCZ 压缩目录越界');
 for(let k=0;k<n;k++){if(pos+46>limit||u32(pos)!==0x02014b50)fail('MSCZ 目录损坏');let l=u16(pos+28),nx=pos+46+l+u16(pos+30)+u16(pos+32);if(nx>limit)fail('文件目录不完整');
 let name=new TextDecoder().decode(buf.subarray(pos+46,pos+46+l));ents.push({name,fl:u16(pos+8),method:u16(pos+10),crc:u32(pos+16),pack:u32(pos+20),size:u32(pos+24),off:u32(pos+42)});pos=nx}
 async function read(e,cap=16*1024*1024){if(e.size>cap||!e.size||e.fl&1)fail('乐谱 XML 过大、为空或受密码保护');const h=e.off;if(h+30>buf.length||u32(h)!==0x04034b50)fail('MSCZ 文件头无效');let s=h+30+u16(h+26)+u16(h+28);if(s+e.pack>buf.length)fail('MSCZ 损坏');
 let raw=buf.subarray(s,s+e.pack),out;if(!e.method)out=raw;else if(e.method===8){let ds;try{ds=new DecompressionStream('deflate-raw')}catch{fail('请使用近期版 Edge/Chrome 解压 MSCZ，或直接打开 MSCX。')}
 const rd=new Blob([raw]).stream().pipeThrough(ds).getReader();let used=0;out=new Uint8Array(e.size);
 try{for(;;){let {done,value}=await rd.read();if(done)break;if(used+value.length>e.size){await rd.cancel();fail('压缩数据与目录不符')}out.set(value,used);used+=value.length}}finally{rd.releaseLock()}if(used!==e.size)fail('解压不完整')
 }else fail('不支持此压缩方式');if(out.length!==e.size||crc(out)!==e.crc)fail('MSCZ 校验失败');return dec(out)}
 let files=ents.filter(e=>/\.mscx$/i.test(e.name)&&!/(^|\/)(Excerpts|Parts)\//i.test(e.name)),main=files.filter(e=>!e.name.includes('/'));
 if(main.length===1)return read(main[0]);let man=ents.find(e=>e.name==='META-INF/container.xml');if(man){let d=xml(await read(man,262144)),decl=Array.from(d.getElementsByTagName('rootfile')).map(e=>A(e,'full-path'));files=files.filter(e=>decl.includes(e.name))}if(files.length!==1)fail('无法唯一确定总谱文件');return read(files[0])
}
const types={long:16,longa:16,breve:8,whole:4,half:2,quarter:1,eighth:.5,'16th':.25,'32nd':.125,'64th':.0625,'128th':.03125,'256th':.015625,'512th':1/128,'1024th':1/256},natural={C:0,D:2,E:4,F:5,G:7,A:9,B:11},fifths=['F','C','G','D','A','E','B'],mod=(i,n)=>(i%n+n)%n;
function spell(tpc,midi){let step,alter;if(tpc!==''&&Number.isInteger(+tpc)){let v=+tpc-13;step=fifths[mod(v,7)];alter=Math.floor(v/7);if(Math.abs(alter)>3)fail('无效音名')}else{const pcs=['C','C','D','D','E','F','F','G','G','A','A','B'];step=pcs[mod(midi,12)];alter=mod(midi,12)-natural[step]}let octave=midi==null?null:(midi-natural[step]-alter)/12-1;if(midi!=null&&!Number.isInteger(octave))fail('音名与音高不符');return{step,alter,octave}}
const clefs={G:['G',2,0],G8va:['G',2,1],G15ma:['G',2,2],G8vb:['G',2,-1],G15mb:['G',2,-2],G1:['G',1,0],F:['F',4,0],F8va:['F',4,1],F15ma:['F',4,2],F8vb:['F',4,-1],F15mb:['F',4,-2],F3:['F',3,0],F5:['F',5,0],C1:['C',1,0],C2:['C',2,0],C3:['C',3,0],C4:['C',4,0],C5:['C',5,0]};
const velMap={pppp:25,ppp:35,pp:45,p:55,mp:65,mf:80,f:94,ff:108,fff:120,ffff:126};

function parse(s,filename='乐谱'){
 const doc=xml(s),mr=doc.documentElement;if(mr.localName!=='museScore'||!/^([34])(\.|$)/.test(A(mr,'version')))fail('仅支持 MuseScore 3/4 原生 MSCX / MSCZ');const sc=C(mr,'Score');if(!sc)fail('未找到总谱');
 let ss=K(sc,'Staff'),pp=K(sc,'Part'),spec=[],parts=[],nms=ss.map(st=>K(st,'Measure')),meta=Object.fromEntries(K(sc,'metaTag').map(e=>[A(e,'name'),e.textContent])),div=N(T(sc,'Division','480'),'时钟分辨率');
 if(!ss.length||ss.length>64||!nms[0].length||nms[0].length>10000||nms.some(ms=>ms.length!==nms[0].length))fail('谱表数量或各谱表小节数不受支持');
 let warnings=new Set();for(const p of pp){const ins=C(p,'Instrument'),sts=K(p,'Staff'),name=T(p,'trackName',T(ins,'longName','钢琴')),part={id:parts.length,name,shortName:T(ins,'shortName',name),staves:[]};parts.push(part);
 if(+T(ins,'transposeChromatic','0')||+T(ins,'transposeDiatonic','0'))unsupported('移调乐器');for(let j=0;j<sts.length;j++){let st=sts[j],group=A(C(st,'StaffType'),'group','pitched');if(group!=='pitched'||T(ins,'useDrumset')==='1')unsupported('打击乐或六线谱');
 let name2=name+(sts.length===2?(j===0?' · 右手':' · 左手'):sts.length>1?' · '+(j+1):''),ic=K(ins,'clef').find(el=>+A(el,'staff','1')===j+1),clef=T(st,'defaultClef',T(st,'defaultConcertClef',ic?.textContent||'G'));
 spec.push({id:spec.length,name:name2,part:part.id,local:j+1,clef});part.staves.push(spec.length-1)}}
 if(!spec.length){for(let i=0;i<ss.length;i++){let name='谱表 '+(i+1);parts.push({id:i,name,shortName:name,staves:[i]});spec.push({id:i,name,part:i,local:1,clef:'G'})}}
 if(spec.length!==ss.length)fail('声部与谱表数量不一致');let bars=[],tempo=[],marks=[],tx=[],tq=0,nn=4,dd=4,keys=ss.map(()=>0),clefState=spec.map(st=>st.clef),vol=ss.map(()=>80);
 for(let b=0;b<nms[0].length;b++){let bm=nms.map(ms=>ms[b]),num=b+1,mlen=bm.map(m=>A(m,'len')).filter(Boolean);
 if(new Set(mlen).size>1)unsupported('谱表间不同小节长度',num);
 let ts=bm.flatMap(m=>K(m,'voice').flatMap(v=>K(v,'TimeSig')));if(ts.length){let pairs=ts.map(t=>[N(T(t,'sigN'),'拍号'),N(T(t,'sigD'),'拍号')]);if(new Set(pairs.map(p=>p.join('/'))).size!==1||ts.some(t=>Q(T(t,'stretch','1/1'))!==4))unsupported('复合或局部拍号',num);[nn,dd]=pairs[0];if(!Number.isInteger(nn)||!Number.isInteger(dd)||nn<=0||dd<=0)fail('无效拍号')}
 let len=mlen.length?Q(mlen[0]):4*nn/dd;if(len<=0||len>256)fail('无效的小节长度');const bar={number:num,startQ:tq,endQ:tq+len,numerator:nn,denominator:dd,staffStates:[]};bars.push(bar);
 for(let si=0;si<ss.length;si++){const m=bm[si],vs=K(m,'voice');if(!vs.length&&K(m,'Chord').length)unsupported('旧式无声部记录',num);
 if(Array.from(m.children).some(x=>['startRepeat','endRepeat','measureRepeatCount','multiMeasureRest','Jump','Marker','Volta','MeasureRepeat'].includes(x.localName))||m.querySelector('Spanner[type="Volta"],Spanner[type="Ottava"],Spanner[type="GradualTempoChange"],Jump,InstrumentChange'))unsupported('反复、跳转、八度线、渐变速或乐器变更',num);
 let state={clef:clefState[si],key:keys[si]};bar.staffStates.push(state);
 for(let vi=0;vi<vs.length;vi++){let pos=tq,ci=0;
 for(const e of vs[vi].children){const tag=e.localName;
 if(['TimeSig','KeySig','Clef'].includes(tag)){if(Math.abs(pos-tq)>EPS)unsupported('小节中途换谱号、调号或拍号',num);if(tag==='KeySig'){let k=+T(e,'concertKey',T(e,'accidental','0'));if(!Number.isInteger(k)||Math.abs(k)>7||C(e,'custom')||C(e,'KeySym'))unsupported('自定义调号',num);keys[si]=state.key=k}else if(tag==='Clef')clefState[si]=state.clef=T(e,'concertClefType',T(e,'subtype','G'));continue}
 if(tag==='location'){if(Array.from(e.children).some(c=>c.localName!=='fractions'))unsupported('跨段定位',num);pos+=Q(T(e,'fractions','0/1'));if(pos<tq-EPS||pos>tq+len+EPS)unsupported('跨小节定位',num);continue}
 if(tag==='tick'){pos=N(e.textContent,'tick')/div;if(pos<tq-EPS||pos>tq+len+EPS)unsupported('越界 tick',num);continue}
 if(tag==='Tempo'){let qps=N(T(e,'tempo'),'速度');if(!(qps>0&&qps<=30))fail('无效的速度');let txt=C(e,'text'),syms=K(txt,'sym').map(el=>el.textContent),sy=syms.find(y=>/^metNote/.test(y)),units={metNoteQuarterUp:'quarter',metNoteHalfUp:'half',metNote8thUp:'eighth',metNoteWhole:'whole'},unit=units[sy],dot=syms.includes('metAugmentationDot'),amount=Number((txt?.textContent||'').match(/=\s*(\d+(?:\.\d+)?)\s*$/)?.[1]),display=unit&&amount>0&&Math.abs((types[unit]*(dot?1.5:1)*amount)-qps*60)<.05?{unit,dot,amount}:null;tempo.push({q:pos,bpm:qps*60,display});continue}
 if(tag==='Dynamic'){let x=+T(e,'velocity','0')||velMap[T(e,'subtype')];if(x>0)vol[si]=Math.min(127,x);else warnings.add('部分表情力度按普通力度播放。');continue}
 if(tag==='Harmony'){let h=C(e,'harmonyInfo')||e,rt=T(h,'root'),bass=T(h,'base');if(rt!==''){let sp=spell(rt,null),ex=T(h,'name'),bs=bass===''?null:spell(bass,null);tx.push({kind:'harmony',measure:num,staff:si,q:pos,sp,ex,bs})}else warnings.add('部分文字和弦标记已省略。');continue}
 if(['RehearsalMark','StaffText','SystemText'].includes(tag)){let t=T(e,'text');if(t)tx.push({kind:tag==='RehearsalMark'?'rehearsal':'words',measure:num,staff:si,q:pos,text:t});continue}
 if(tag==='BarLine'){if(/repeat/i.test(T(e,'subtype')))unsupported('反复跳转',num);continue}
 if(tag==='Spanner'){let k=A(e,'type');if(['Volta','Ottava','GradualTempoChange'].includes(k))unsupported(k,num);warnings.add('装饰、踏板或乐句线等表情简化处理。');continue}
 if(['Beam','LayoutBreak','endSpanner','eid','Segment','Ambitus','Breath','Symbol','FretDiagram','StaffState'].includes(tag)){if(!['Beam','eid','Segment','LayoutBreak'].includes(tag))warnings.add('部分附加记号未显示。');continue}
 if(!['Chord','Rest'].includes(tag))unsupported(tag,num);
 if(Array.from(e.children).some(x=>/^(grace|acciaccatura|appoggiatura)|^(Tuplet|staffMove|Tremolo|Arpeggio)$/i.test(x.localName)))unsupported('倚音、连音组、移谱表或特殊和弦',num);
 if(C(e,'Articulation')||C(e,'Spanner'))warnings.add('表情、演奏法及乐句线简化处理。');
 const rest=tag==='Rest',type=T(e,'durationType'),dots=+T(e,'dots','0');if(!Number.isInteger(dots)||dots<0||dots>4)unsupported('附点',num);
 let dur=type==='measure'&&rest?len:(types[type]||0)*(2-2**(-dots));if(!dur||pos+dur>tq+len+EPS)unsupported('越界时值或未知时值 '+type,num);
 if(C(e,'duration')&&Math.abs(Q(T(e,'duration'))-dur)>EPS)unsupported('非标准时值',num);
 let stem='kp-m'+num+'-s'+(si+1)+'-v'+(vi+1)+'-c'+(++ci),ls=K(e,'Lyrics').map(l=>({text:T(l,'text'),verse:1+(+T(l,'no','0')),syllabic:T(l,'syllabic','single'),extend:Q(T(l,'ticks_f','0/1'))||(+T(l,'ticks','0')/div)}));
 let ns=K(e,'Note').map((n,j)=>{let p=N(T(n,'pitch'),'音高');if(!Number.isInteger(p)||p<0||p>127)fail('无效音高');const ties=K(n,'Spanner').filter(x=>A(x,'type')==='Tie');
 if(K(n,'Spanner').some(x=>A(x,'type')!=='Tie')||C(n,'Events')||C(n,'tuning'))warnings.add('部分滑音、微分音或自定义演奏事件按普通琴音处理。');
 let vel=vol[si];if(C(n,'velocity')){let vv=+T(n,'velocity');vel=T(n,'veloType','offset')==='user'?vv:vel*(1+vv/100)}vel=Math.max(1,Math.min(127,Math.round(vel)));
 return {midi:p,...spell(T(n,'tpc',T(n,'tpc1')),p),id:stem+'-n'+(j+1),tieStart:ties.some(x=>C(x,'next')||C(x,'Tie'))||!!C(n,'Tie'),tieStop:ties.some(x=>C(x,'prev'))||!!C(n,'endSpanner'),velocity:vel,play:T(n,'play','1')!=='0',accidental:T(C(n,'Accidental'),'subtype')}});
 if(!rest&&!ns.length)fail('空和弦');marks.push({id:ns[0]?.id||stem+'-r',measure:num,staff:si,voice:vi+1,instrument:spec[si].part,startQ:pos,endQ:pos+dur,type,dots,rest,notes:ns,lyrics:ls,clef:state.clef,key:state.key});pos+=dur;if(marks.length>100000)fail('谱面过大')
 }}if(!clefs[state.clef])unsupported('谱号 '+state.clef,num)}tq+=len}
 if(!marks.some(m=>!m.rest))fail('此谱没有可弹奏的音符');
 tempo.sort((a,b)=>a.q-b.q);let tm=[{q:0,bpm:120,start:0}];for(const t of tempo){const last=tm[tm.length-1];if(Math.abs(last.q-t.q)<EPS)Object.assign(last,t);else tm.push({...t,start:last.start+(t.q-last.q)*60/last.bpm})}
 const sec=q=>{let l=0,h=tm.length;while(l+1<h){let k=(l+h)>>1;if(tm[k].q<=q)l=k;else h=k}return tm[l].start+(q-tm[l].q)*60/tm[l].bpm};
 let tracks=spec.map(st=>({id:st.id,name:st.name,notes:[]})),open=new Map();
 for(const m of marks.slice().sort((a,b)=>a.startQ-b.startQ)){m.start=sec(m.startQ);m.end=sec(m.endQ);for(const n of m.notes){let key=m.staff+':'+m.voice+':'+n.midi,held=open.get(key),event;
 if(n.tieStop){if(!held||Math.abs(held.endQ-m.startQ)>EPS)unsupported('无法配对的延音线',m.measure);event=held;event.end=m.end;event.endQ=m.endQ;event.notationIds.push(n.id);open.delete(key)}
 else{if(held)unsupported('重叠延音线',m.measure);event={pitch:n.midi,start:m.start,end:m.end,startQ:m.startQ,endQ:m.endQ,velocity:n.velocity,notationIds:[n.id]};if(n.play)tracks[m.staff].notes.push(event)}if(n.tieStart)open.set(key,event)}}
 if(open.size)unsupported('未闭合的延音线');for(const b of bars){b.start=sec(b.startQ);b.end=sec(b.endQ)}
 const song={title:meta.workTitle||meta.movementTitle||filename.replace(/\.(mscz|mscx)$/i,''),composer:meta.composer||'',tracks,bars,measures:bars,tempoMap:tm,notation:marks,staves:spec,parts,annotations:tx,duration:sec(tq),warnings:[...warnings],sourceType:'musescore'};
 song.musicXML=makeXML(song);return song
}
function makeXML(song){
 const D=15360,ticks=q=>{const t=q*D;if(Math.abs(t-Math.round(t))>.001)unsupported('不兼容的节奏分辨率');return Math.round(t)},accNames={'-3':'triple-flat','-2':'flat-flat','-1':'flat','0':'natural','1':'sharp','2':'double-sharp','3':'triple-sharp'},museAcc={flat:'flat',sharp:'sharp',natural:'natural',flat2:'flat-flat',sharp2:'double-sharp'};
 const grouped=new Map(),anno=new Map();for(const m of song.notation){let k=m.measure+':'+m.staff;if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(m)}for(const a of song.annotations){let k=a.measure+':'+a.staff;if(!anno.has(k))anno.set(k,[]);anno.get(k).push(a)}
 let x='<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>'+esc(song.title)+'</work-title></work><identification><creator type="composer">'+esc(song.composer)+'</creator></identification><part-list>';
 for(const p of song.parts)x+='<score-part id="P'+(p.id+1)+'"><part-name>'+esc(p.name)+'</part-name><part-abbreviation>'+esc(p.shortName)+'</part-abbreviation></score-part>';x+='</part-list>';
 for(const p of song.parts){x+='<part id="P'+(p.id+1)+'">';let last=null;
 for(const b of song.bars){const count=p.staves.length,ln=ticks(b.endQ-b.startQ),irreg=Math.abs(b.endQ-b.startQ-4*b.numerator/b.denominator)>EPS;
 x+='<measure number="'+b.number+'" id="kp-p'+(p.id+1)+'-m'+b.number+'"'+(irreg?' implicit="yes"':'')+'>';
 let attr='';if(!last)attr+='<divisions>'+D+'</divisions>';
 let sameKey=p.staves.every(si=>b.staffStates[si].key===b.staffStates[p.staves[0]].key);
 if(!last||p.staves.some(si=>last.staffStates[si].key!==b.staffStates[si].key)){
 for(const [j,si] of p.staves.entries()){if(sameKey&&j>0)break;attr+='<key'+(sameKey?'':' number="'+(j+1)+'"')+'><fifths>'+b.staffStates[si].key+'</fifths></key>'}}
 if(!last||last.numerator!==b.numerator||last.denominator!==b.denominator)attr+='<time><beats>'+b.numerator+'</beats><beat-type>'+b.denominator+'</beat-type></time>';
 if(count>1&&!last)attr+='<staves>'+count+'</staves>';
 for(const [j,si] of p.staves.entries()){const st=b.staffStates[si];if(last&&last.staffStates[si].clef===st.clef)continue;const [sign,line,oct]=clefs[st.clef];attr+='<clef'+(count>1?' number="'+(j+1)+'"':'')+'><sign>'+sign+'</sign><line>'+line+'</line>'+(oct?'<clef-octave-change>'+oct+'</clef-octave-change>':'')+'</clef>'}
 if(attr)x+='<attributes>'+attr+'</attributes>';
 if(!p.id){for(const t of song.tempoMap){if(t.q>=b.endQ-EPS)break;if(t.q<b.startQ-EPS)continue;let off=ticks(t.q-b.startQ),view=t.display||{unit:'quarter',dot:false,amount:t.bpm};x+='<direction placement="above"><direction-type><metronome><beat-unit>'+view.unit+'</beat-unit>'+(view.dot?'<beat-unit-dot/>':'')+'<per-minute>'+Number(view.amount.toFixed(4))+'</per-minute></metronome></direction-type>'+(off?'<offset>'+off+'</offset>':'')+'<sound tempo="'+Number(t.bpm.toFixed(4))+'"/></direction>'}}
 let cursor=0;for(const [j,si] of p.staves.entries()){let st='<staff>'+(j+1)+'</staff>',k=b.number+':'+si;
 const offsetTo=(v)=>{if(v>cursor)x+='<forward><duration>'+(v-cursor)+'</duration></forward>';else if(v<cursor)x+='<backup><duration>'+(cursor-v)+'</duration></backup>';cursor=v};offsetTo(0);
 for(const a of anno.get(k)||[]){const off=ticks(a.q-b.startQ),o=off?'<offset>'+off+'</offset>':'';
 if(a.kind==='harmony'){let ks={'':'major',m:'minor','7':'dominant',m7:'minor-seventh',maj7:'major-seventh',dim:'diminished',aug:'augmented',sus2:'suspended-second',sus4:'suspended-fourth'},kind=ks[a.ex]||'other';x+='<harmony><root><root-step>'+a.sp.step+'</root-step>'+(a.sp.alter?'<root-alter>'+a.sp.alter+'</root-alter>':'')+'</root><kind'+(a.ex?' text="'+esc(a.ex)+'"':'')+'>'+kind+'</kind>'+(a.bs?'<bass><bass-step>'+a.bs.step+'</bass-step>'+(a.bs.alter?'<bass-alter>'+a.bs.alter+'</bass-alter>':'')+'</bass>':'')+o+st+'</harmony>'}
 else x+='<direction placement="above"><direction-type><'+a.kind+'>'+esc(a.text)+'</'+a.kind+'></direction-type>'+o+st+'</direction>'}
 let list=grouped.get(k)||[],key=b.staffStates[si].key,base={};for(const stp of (key>0?'FCGDAEB':'BEADGCF').slice(0,Math.abs(key)))base[stp]=Math.sign(key);
 let accs=new Map();for(const m of list.slice().sort((a,c)=>a.startQ-c.startQ||a.voice-c.voice))for(const n of m.notes){const ak=n.step+n.octave,prior=accs.get(ak)??base[n.step]??0;n.displayAccidental=museAcc[n.accidental]||(!n.tieStop&&prior!==n.alter?accNames[n.alter]:'');accs.set(ak,n.alter)}
 if(!list.length){x+='<note><rest measure="yes"/><duration>'+ln+'</duration><voice>'+(j*4+1)+'</voice>'+st+'</note>';cursor=ln;continue}
 for(const m of list){offsetTo(ticks(m.startQ-b.startQ));let duration=ticks(m.endQ-m.startQ),typ=m.type==='measure'?'':m.type==='longa'?'long':m.type;
 let vv=j*4+m.voice;
 const nm=m.rest?[null]:m.notes;for(const [ni,n] of nm.entries()){x+='<note id="'+(n?n.id:m.id)+'">'+(ni?'<chord/>':'');
 if(!n)x+='<rest'+(m.type==='measure'?' measure="yes"':'')+'/>';else{x+='<pitch><step>'+n.step+'</step>'+(n.alter?'<alter>'+n.alter+'</alter>':'')+'<octave>'+n.octave+'</octave></pitch>'}
 x+='<duration>'+duration+'</duration>';if(n?.tieStop)x+='<tie type="stop"/>';if(n?.tieStart)x+='<tie type="start"/>';x+='<voice>'+vv+'</voice>'+(typ?'<type>'+typ+'</type>':'')+'<dot/>'.repeat(m.dots)+(n?.displayAccidental?'<accidental>'+n.displayAccidental+'</accidental>':'')+st;
 if(n?.tieStart||n?.tieStop)x+='<notations>'+(n.tieStop?'<tied type="stop"/>':'')+(n.tieStart?'<tied type="start"/>':'')+'</notations>';
 if(!ni)for(const l of m.lyrics){x+='<lyric number="'+l.verse+'"><syllabic>'+(['single','begin','middle','end'].includes(l.syllabic)?l.syllabic:'single')+'</syllabic><text>'+esc(l.text)+'</text>'+(l.extend>0?'<extend/>':'')+'</lyric>'}x+='</note>'}cursor+=duration}
 }if(b.number===song.bars.length)x+='<barline location="right"><bar-style>light-heavy</bar-style></barline>';x+='</measure>';last=b
 }x+='</part>'}return x+'</score-partwise>'
}
async function load(input,filename){let name=filename||input?.name||'乐谱',b;if(input instanceof Blob){if(input.size>32*1024*1024)fail('文件过大（上限 32 MiB）');b=new Uint8Array(await input.arrayBuffer())}else if(input instanceof Uint8Array)b=input;else if(input instanceof ArrayBuffer)b=new Uint8Array(input);else fail('乐谱输入类型错误');if(b.length>32*1024*1024||!b.length)fail('文件过大或为空');let sx;if(b[0]===80&&b[1]===75)sx=await unpack(b);else{if(b.length>16*1024*1024)fail('乐谱 XML 过大');sx=dec(b)}return parse(sx,name)}
root.MSCZParser={load,parse,version:'2.0'};
})(globalThis);
