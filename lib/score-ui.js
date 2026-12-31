/* The score surface is tied to the same seconds clock as the keyboard. */
(function(g){
'use strict';
let renderedFont='';
const $=id=>document.getElementById(id), SVG='http://www.w3.org/2000/svg', boxes=new Map();
let tk=null,song=null,hooks=null,attached=0,page=0,total=0,currentT=0,currentBar=0,follow=true,groups=[],nodes=[],hot=[],mask=null,cursor=null,barPages=[],marks=new Map(),resizeQueued=false;
const root=()=>$('notationPaper'), viewport=()=>$('notationViewport');
const topRef=()=>root().querySelector(':scope > svg');
function txt(id,s){const e=$(id);if(e.textContent!==s)e.textContent=s}
function empty(title,sub){
 const div=document.createElement('div'),head=document.createElement('strong');
 div.className='notationEmpty';head.textContent=title;div.append(head,document.createTextNode(sub));root().replaceChildren(div);groups=[];nodes=[];hot=[];mask=null;cursor=null;page=0;total=0;refreshButtons();
}
function options(){
 return {breaks:'auto',scale:62,adjustPageHeight:true,pageWidth:1980,pageHeight:2800,pageMarginTop:23,pageMarginBottom:22,pageMarginLeft:33,pageMarginRight:30,systemMaxPerPage:1,header:'none',footer:'none',spacingStaff:10,svgViewBox:true,svgHtml5:false,svgAdditionalAttribute:['measure@n','staff@n']};
}
async function getToolkit(){
 if(tk)return tk;
 const v=g.verovio;if(!v?.module)throw Error('没有找到随包附带的本地五线谱渲染器。');
 // The bundled build no longer requires a network fetch for its WebAssembly.
 let deadline=Date.now()+10000;
 for(;;){try{tk=new v.toolkit();break}catch(e){if(Date.now()>=deadline)throw e;await new Promise(r=>setTimeout(r,40))}}
 if(v.enableLog&&Number.isFinite(v.LOG_ERROR))v.enableLog(v.LOG_ERROR);
 tk.setOptions(options());return tk;
}
function regenMaps(){
 boxes.clear();marks=new Map();barPages=[];
 const bars=song.bars||song.measures||[];const rep=new Map();
 for(const m of song.notation||[]){
  const bar=Number(m.measure)-1;
  if(!Number.isFinite(bar)||!bars[bar]||!Number.isFinite(m.start))continue;
  const staff=m.staff;
  const ids=[m.id,...(m.notes||[]).map(n=>n.id)].filter(Boolean);
  for(const id of new Set(ids)){marks.set(id,{start:m.start,end:m.end,bar,staff,rest:m.rest});if(!rep.has(bar))rep.set(bar,id);}
 }
 for(let i=0;i<bars.length;i++){let pg=rep.has(i)?tk.getPageWithElement(rep.get(i)):0;if(!(pg>0))pg=i?barPages[i-1]:1;barPages[i]=pg;}
}
async function attach(next, callbacks){
 const task=++attached;song=next;hooks=callbacks;currentT=0;currentBar=0;follow=true;refreshButtons();
 if(!song.musicXML){empty('MIDI 仅显示琴键','MIDI 没有原始五线谱和歌词；打开 .mscz 可跟着原谱练习。');txt('scoreMode','MIDI 模式 · 原始谱面不可用');return;}
 empty('正在排版乐谱','读入谱表、歌词和小节位置。');
 try{
  const tool=await getToolkit();if(task!==attached)return;
  if(!tool.loadData(song.musicXML))throw Error('此文件无法转换为五线谱。');
  total=tool.getPageCount();if(!total)throw Error('没有检测到可排版的五线谱。');
  regenMaps();show(follow?(barPages[currentBar]||1):1);txt('scoreMode','五线谱实时跟随 · 歌词以源文件为准');
 }catch(err){if(task!==attached)return;empty('谱面暂时无法显示',err.message||'请尝试另一份 .mscz。');txt('scoreMode','谱面未显示 · 键盘练习仍可用');}
}
function sanitize(raw){
 const doc=new DOMParser().parseFromString(raw,'image/svg+xml'),svg=doc.documentElement;
 if(svg.localName!=='svg'||svg.namespaceURI!==SVG||doc.querySelector('parsererror'))throw Error('渲染器返回的谱面格式无法识别。');
 // Restore only the engraver's bundled music-glyph font. Never keep arbitrary SVG CSS.
 const musicFont=[...svg.querySelectorAll('style')].map(e=>e.textContent).join('').match(/url\(data:application\/font-woff2;charset=utf-8;base64,(d09GMg[A-Za-z0-9+/=]{12,220000})\)/);
 if(musicFont&&musicFont[1]!==renderedFont){let css=$('engraverFont');if(!css){css=document.createElement('style');css.id='engraverFont';document.head.append(css);}renderedFont=musicFont[1];css.textContent="@font-face{font-family:Leipzig;src:url(data:application/font-woff2;charset=utf-8;base64,"+renderedFont+") format('woff2');font-weight:normal;font-style:normal;font-display:block}";}
 for(const el of [...svg.querySelectorAll('*')]){
  if(!['svg','defs','g','symbol','use','path','ellipse','circle','line','polyline','polygon','rect','text','tspan','title','desc','clipPath'].includes(el.localName)||el.namespaceURI!==SVG){el.remove();continue}
  for(const a of [...el.attributes]){
   const n=a.localName.toLowerCase(),v=a.value;
   const href=n==='href';
   if(n.startsWith('on')||n==='style'||n==='src'||((href||v.includes('url('))&&!(href?/^#[\w.:-]+$/.test(v):/^url\(#[\w.:-]+\)$/.test(v))))el.removeAttributeNode(a);
  }
 }
 for(const a of [...svg.attributes])if(!['viewBox','xmlns','xmlns:xlink','color','id','version','overflow','width','height'].includes(a.name))svg.removeAttributeNode(a);
 return document.importNode(svg,true);
}
let lineCount=2, lastLine=0, renderedLineCount=0;
function show(wanted){
 if(!tk||!total)return;wanted=Math.max(1,Math.min(total,wanted));
 if(page===wanted&&lineCount===renderedLineCount&&topRef()){geometry(currentT,currentBar);refreshButtons();return}
 const systems=[];
 for(let i=wanted;i<=Math.min(total,wanted+lineCount-1);i++){const next=sanitize(tk.renderToSVG(i));next.dataset.system=String(i);systems.push(next);}
 const svg=systems[0], dims=(svg.getAttribute('viewBox')||'').trim().split(/\s+/).map(Number);
 if(dims[2]>0&&dims[3]>0)root().style.setProperty('--score-ratio',String(dims[2]/dims[3]));else root().style.removeProperty('--score-ratio');
 for(const label of systems.flatMap(x=>[...x.querySelectorAll('g.label text,g.labelAbbr text')])){
  const full=label.textContent.trim();if(full.includes('演唱提示（钢琴音色）')){const token=[...label.querySelectorAll('tspan')].find(z=>z.textContent.trim()===full&&z.childElementCount===0);if(token)token.textContent='演唱提示';}
  else if(full.length>9){label.setAttribute('textLength',String(Math.max(420,(+label.getAttribute('x')||1000)-90)));label.setAttribute('lengthAdjust','spacingAndGlyphs');}
 }
 page=wanted;lastLine=page+systems.length-1;renderedLineCount=lineCount;mask=document.createElement('div');mask.className='phraseMarker';mask.hidden=true;cursor=document.createElement('div');cursor.className='beatMarker';cursor.hidden=true;
 root().replaceChildren(mask,...systems,cursor);viewport().scrollTop=0;hot=[];groups=[];nodes=[];boxes.clear();
 for(const sheet of systems){
 const byPageBar=(song.bars||song.measures||[]).map((b,i)=>({b,i})).filter(({i})=>barPages[i]===+sheet.dataset.system);
 const measureEls=[...sheet.querySelectorAll('g.measure')];
 for(let i=0;i<measureEls.length;i++){
  const elem=measureEls[i], model=elem.querySelector('[id^="kp-m"]'), number=Number(elem.getAttribute('data-n'));
  const items=[...elem.querySelectorAll('g.note[id],g.rest[id],g.mRest[id]')];
  const child=items.map(e=>marks.get(e.id)).find(Boolean);
  const ix=child?.bar??(elem.id&&marks.get(elem.id)?.bar)??(Number.isInteger(number)&&number>0&&(song.bars||song.measures||[])[number-1]?number-1:byPageBar[i]?.i);
  if(ix==null)continue;
  elem.dataset.barIndex=ix;groups.push({elem,ix,line:elem.querySelector('g.staff > path[stroke-width]')});
  for(const e of items){const info=marks.get(e.id);if(!info)continue;e.dataset.sec=String(info.start);e.dataset.role=hooks.roleForStaff(info.staff);nodes.push({e,...info})}
 }
 }
 nodes.sort((a,b)=>a.start-b.start||a.bar-b.bar);
 fit();refreshButtons();geometry(currentT,currentBar);
}
function refreshButtons(){
 $('prevPage').disabled=page<=1;$('nextPage').disabled=page>=total||!total;
 $('follow').disabled=!total;$('follow').setAttribute('aria-pressed',String(follow));txt('scorePage',total?(lastLine===page?page:page+'–'+lastLine)+' / '+total:'—');
}
function rectangle(el){
 if(boxes.has(el))return boxes.get(el);
 const a=el.getBoundingClientRect(),p=root().getBoundingClientRect();const out={x:a.left-p.left,y:a.top-p.top,w:a.width,h:a.height};boxes.set(el,out);return out;
}
function move(el,left,top,width,height){
 el.style.left=left+'px';el.style.top=top+'px';if(width!=null)el.style.width=width+'px';el.style.height=height+'px';el.hidden=false;
}
function setHot(t){
 const now=new Set();for(const n of nodes){if(n.start>t+1e-7)break;if(n.rest||!(n.end>t+1e-7))continue;now.add(n.e);const role=hooks.roleForStaff(n.staff);if(n.e.dataset.role!==role){n.e.classList.remove('score-hot-'+n.e.dataset.role);n.e.dataset.role=role;}if(!n.e.classList.contains('score-hot-'+role))n.e.classList.add('score-hot','score-hot-'+role);}
 for(const old of hot)if(!now.has(old))old.classList.remove('score-hot','score-hot-'+old.dataset.role);hot=now;
}
function geometry(t,i){
 if(!mask||!cursor)return;
 setHot(t);
 const group=groups.find(x=>x.ix===i);if(!group){mask.hidden=true;cursor.hidden=true;return;}
 const all=rectangle(group.elem),line=group.line&&rectangle(group.line),b=line?.w>1?{x:line.x,y:all.y,w:line.w,h:all.h}:all,bar=(song.bars||song.measures)[i];
 if(!bar||b.w<1||b.h<1){mask.hidden=true;cursor.hidden=true;return}
 move(mask,b.x-3,b.y-5,b.w+6,b.h+10);
 // Interpolate between engraved attacks, not between visually uneven measure boundaries.
 const anchors=new Map([[bar.start,b.x],[bar.end,b.x+b.w]]);
 for(const n of nodes){if(n.bar!==i||n.start>=bar.end||n.start<bar.start-.000001)continue;const rect=rectangle(n.e);if(rect.w>0){const x=rect.x+(n.rest?0:Math.min(3,rect.w*.2));const sec=Math.max(bar.start,n.start);if(anchors.has(sec)&&sec!==bar.start)anchors.set(sec,Math.min(anchors.get(sec),x));else if(sec!==bar.start||anchors.get(sec)===b.x)anchors.set(sec,x);}}
 const at=[...anchors].sort((a,b)=>a[0]-b[0]);let x=b.x;
 for(let j=1;j<at.length;j++){const a=at[j-1],c=at[j];if(t<=c[0]+1e-8||j===at.length-1){const f=Math.min(1,Math.max(0,(t-a[0])/Math.max(.000001,c[0]-a[0])));x=a[1]+f*(c[1]-a[1]);break}}
 move(cursor,x,b.y-6,null,b.h+12);
 if(follow){
  const view=viewport(),safe=view.clientWidth-36;
  const bottom=b.y+b.h+10;if(b.y<view.scrollTop||bottom>view.scrollTop+view.clientHeight-7)view.scrollTop=Math.max(0,b.y-14);
  if(x<viewport().scrollLeft+10||x>viewport().scrollLeft+safe)viewport().scrollLeft=Math.max(0,Math.min(x-safe*.33,root().scrollWidth-safe));
 }
}
function update(t,i){
 currentT=t;currentBar=i;txt('scorePos','第 '+(i+1)+' 小节');
 if(!total)return;
 const p=barPages[i];if(follow&&p&&(p<page||p>lastLine))show(p);else geometry(t,i);
}
function locate(evt){
 if(!total)return;
 const a=evt.target.closest('g.note[id],g.rest[id],g.mRest[id],g.chord[id],g.syl');
 const n=a?.closest('[data-sec]')||a?.querySelector('[data-sec]')||a?.closest('g.note,[data-sec]');
 if(n?.dataset.sec){hooks.seek(+n.dataset.sec);return}
 const x=evt.clientX-root().getBoundingClientRect().left,y=evt.clientY-root().getBoundingClientRect().top;
 const nearest=nodes.map(note=>{const b=rectangle(note.e);return {note,d:Math.hypot(Math.max(0,b.x-x,x-b.x-b.w),Math.max(0,b.y-y,y-b.y-b.h))};}).filter(a=>a.d<7).sort((a,b)=>a.d-b.d)[0];
 if(nearest){hooks.seek(nearest.note.start);return;}
 const m=evt.target.closest('[data-bar-index]');
 if(m?.dataset.barIndex){hooks.seek((song.bars||song.measures)[+m.dataset.barIndex].start);return}
 const best=groups.find(({elem})=>{const b=rectangle(elem),line=elem.querySelector('g.staff > path[stroke-width]'),c=line&&rectangle(line),x0=c?.w>1?c.x:b.x,w=c?.w>1?c.w:b.w;return x>=x0-2&&x<=x0+w+2&&y>=b.y-10&&y<=b.y+b.h+10;});
 if(best)hooks.seek((song.bars||song.measures)[best.ix].start);
}
function navigate(diff){if(!total)return;follow=false;show(page+diff);}
function fit(){
 const view=viewport(), rect=view.getBoundingClientRect(), deck=view.closest('.scoreDeck');
 const stage=document.querySelector('.stage');
 const after=(deck?.querySelector('.deckFoot')?.offsetHeight||25)+(stage?.offsetHeight||110)+18;
 const avail=Math.max(145,Math.floor(window.innerHeight-(rect.top+window.scrollY)-after));
 const current=avail+'px';if(view.style.getPropertyValue('--available-score')!==current)view.style.setProperty('--available-score',current);
 const svg=[...root().querySelectorAll(':scope > svg')];
 const ratio=svg.reduce((a,b)=>{const d=b.viewBox.baseVal;return a+(d.width?d.height/d.width:0);},0);
 if(ratio>0){const w=Math.floor((avail-13)/ratio)+'px';if(root().style.getPropertyValue('--score-fit-width')!==w)root().style.setProperty('--score-fit-width',w);}
}
function bufferResize(){if(resizeQueued)return;resizeQueued=true;requestAnimationFrame(()=>{resizeQueued=false;fit();boxes.clear();geometry(currentT,currentBar);});}
function start(){
 root().dataset.zoom=$('scoreZoom').value;g.addEventListener('resize',bufferResize);if(g.ResizeObserver){const obs=new ResizeObserver(bufferResize);for(const x of document.querySelectorAll('.intro,.practiceDock,.practicePanel,.transport,.deckHead,.deckFoot,.stage'))obs.observe(x);}  root().addEventListener('click',locate);
 $('prevPage').onclick=()=>navigate(-1);$('nextPage').onclick=()=>navigate(1);
 $('scoreLines').onchange=e=>{lineCount=+e.target.value;if(total)show(follow?(barPages[currentBar]||1):Math.max(1,page));};
 $('scoreZoom').onchange=e=>{root().dataset.zoom=e.target.value;bufferResize();};
 $('follow').onclick=()=>{follow=!follow;if(follow)show(barPages[currentBar]||1);refreshButtons();};
 if(g.ResizeObserver)new ResizeObserver(bufferResize).observe(root());else g.addEventListener('resize',bufferResize);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
g.ScoreDesk={attach,update,empty};
})(window);
