'use strict';
const eq=require('node:assert/strict');
require('../../lib/practice.js');
const {Midi,Session,Clock}=global.Practice;
const vals=s=>Array.from(s).sort((a,b)=>a-b),n=(pitch,start,end=start+.4)=>({pitch,start,end,velocity:80});
const fixture={duration:6,tracks:[
 {id:1,name:'左手',notes:[n(48,1),n(50,2),n(52,3),n(53,4),n(53,5)]},
 {id:2,name:'右手',notes:[n(60,1),n(64,1.0000002),n(60,2),n(61,3),n(65,3),n(70,4),n(73,5)]},
 {id:9,name:'演唱提示（钢琴音色）',notes:[n(85,1),n(90,2)]},
]};
const on=(p,held)=>({type:'on',pitch:p,held}),off=(p,held)=>({type:'off',pitch:p,held});
const snap=(s,a)=>Object.fromEntries(a.map(x=>[x,s.snapshot().counts[x]]));
(async()=>{
 let midiNow=1000,state=[],events=[],answers=[];
 const a={id:'piano',name:'Test piano',manufacturer:'Fixture',state:'connected',connection:'closed',
  opens:0,closes:0,open(){this.opens++;return Promise.resolve(this);},close(){this.closes++;return Promise.resolve(this);}};
 const other={id:'other',name:'Test II',state:'connected'};
 const fake={inputs:new Map([['piano',a],['other',other]])};
 const midi=Midi({now:()=>midiNow,requestMIDIAccess:opts=>{answers.push(opts);return fake;},onEvent:x=>events.push(x),onState:x=>state.push(x.status)});
 eq.equal((await midi.connect()).status,'select-device');
 eq.deepEqual(answers,[{sysex:false}]);eq.equal(a.onmidimessage,undefined);
 eq.equal((await midi.select('piano')).status,'ready');
 eq.equal(a.opens,1);
 const send=(raw,ts=midiNow-2,receivedTime)=>a.onmidimessage({data:Uint8Array.from(raw),timeStamp:ts,receivedTime});
 send([0x99,60,100]);eq.equal(events.length,0);
 send([0x90,60,89],997,996);
 eq.equal(events.at(-1).timeMs,996);eq.equal(events.at(-1).velocity,89);
 send([0x91,60,75]);send([0x90,60,65]);eq.deepEqual(vals(midi.snapshot().held),[60]);
 send([0x80,60,0]);eq.deepEqual(vals(midi.snapshot().held),[60]);
 send([0xb0,64,127]);send([0x90,60,0]);eq.deepEqual(vals(midi.snapshot().held),[60]);eq.deepEqual(vals(midi.snapshot().sounding),[60]);
 send([0x91,60,0]);eq.deepEqual(vals(midi.snapshot().held),[]);eq.deepEqual(vals(midi.snapshot().sounding),[60]);
 send([0xb0,64,0]);eq.deepEqual(vals(midi.snapshot().sounding),[]);eq.equal(midi.snapshot().sustain,false);
 send([0x90,62,70],Date.now());
 eq.equal(events.at(-1).timeMs,midiNow);eq.deepEqual(vals(midi.snapshot().held),[62]);
 send([0xb0,123,0]);eq.deepEqual(vals(midi.snapshot().held),[]);eq.equal(events.at(-1).reason,'channel-reset');
 send([0x90,50,80]);
 a.state='disconnected';fake.inputs.delete('piano');fake.onstatechange({port:a});
 eq.equal(midi.snapshot().status,'disconnected');eq.equal(a.onmidimessage,null);eq.deepEqual(vals(midi.snapshot().held),[]);eq.equal(events.at(-1).reason,'device-disconnected');
 a.state='connected';fake.inputs.set('piano',a);fake.onstatechange({port:a});
 eq.equal(midi.snapshot().selected,'piano');eq.equal(a.opens,2);
 await midi.select('other');eq.equal(a.onmidimessage,null);eq.equal(midi.snapshot().selected,'other');
 midi.disconnect();eq.equal(fake.onstatechange,null);eq.equal(midi.snapshot().status,'idle');
 const blocked=Midi({requestMIDIAccess:()=>Promise.reject(Object.assign(Error('rejected'),{name:'NotAllowedError'}))});
 eq.equal((await blocked.connect()).status,'denied');
 eq.equal((await Midi({requestMIDIAccess:()=>({inputs:new Map()})}).connect()).status,'no-device');

 const f=Session(fixture,{mode:'follow',hands:'B'});
 f.handle(on(48),.86);f.handle(on(60),1.07);f.handle(on(64),1.16);f.handle(on(85),1.0);
 f.update(2.28);
 eq.deepEqual(snap(f,['early','onTime','late','wrong','missed','total']),{early:1,onTime:1,late:1,wrong:1,missed:2,total:12});
 eq.equal(f.report().counts.correct,3);
 f.seek(3);
 eq.deepEqual(snap(f,['early','onTime','late','wrong','missed','total']),{early:0,onTime:0,late:0,wrong:0,missed:0,total:7});
 f.handle(on(52),3);f.update(6);eq.equal(f.snapshot().done,true);eq.equal(f.snapshot().counts.missed,6);
 const relaxed=Session(fixture,{mode:'follow',hands:'R',rhythm:'relaxed',speed:.5});
 relaxed.handle(on(60),1.08); // 160 ms in wall time
 relaxed.handle(on(64),1.13); // 260 ms in wall time
 relaxed.handle(on(48),1.14); // wrong, LH not requested
 eq.deepEqual(snap(relaxed,['onTime','late','wrong','total']),{onTime:1,late:1,wrong:1,total:7});
 eq.equal(relaxed.snapshot().windowMs,200);
 const lateDelivery=Session(fixture,{mode:'follow',selectedTracks:[1],start:1,end:2});
 lateDelivery.update(1.26);lateDelivery.handle(on(48),1.245);
 eq.equal(lateDelivery.snapshot().counts.late,1);
 
 let wms=0;const w=Session(fixture,{mode:'wait',selectedTracks:[2],now:()=>wms});
 eq.equal(w.getTime(),1);eq.deepEqual(vals(w.snapshot().expected),[60,64]);
 w.handle(on(60));w.handle(off(60));wms=550;w.handle(on(64));
 eq.equal(w.getTime(),1);eq.deepEqual(vals(w.snapshot().hits),[64]);
 w.handle(on(79));w.handle(on(60));eq.equal(w.getTime(),1);
 w.handle(off(79));eq.equal(w.getTime(),2);
 eq.deepEqual(snap(w,['onTime','correct','wrong']),{onTime:0,correct:2,wrong:1});
 w.handle({type:'sustain'});eq.equal(w.getTime(),2);
 w.handle(off(60));w.handle(on(60));eq.equal(w.getTime(),3);
 w.handle(on(61));w.handle({type:'reset'});w.handle(on(65));eq.equal(w.getTime(),3);
 w.handle(on(61));eq.equal(w.getTime(),4);
 w.handle(on(70));w.handle(on(73));
 eq.equal(w.snapshot().done,true);eq.equal(w.snapshot().counts.correct,7);
 eq.equal(w.snapshot().counts.onTime,0);eq.equal(w.snapshot().counts.missed,0);
 w.seek(3.5);eq.equal(w.getTime(),4);eq.equal(w.snapshot().counts.correct,0);
 const roll=Session(fixture,{mode:'wait',selectedTracks:[2],now:()=>wms});
 wms=1000;roll.handle(on(60));wms=1150;roll.handle(off(60));wms=1550;roll.handle(on(64));
 eq.equal(roll.getTime(),2);eq.equal(roll.snapshot().counts.correct,2);
 const hold=Session(fixture,{mode:'wait',selectedTracks:[2],now:()=>wms});
 hold.handle(on(60));wms+=6000;hold.handle(on(64));eq.equal(hold.getTime(),2);

 let ms=0;const c=Clock(6,{now:()=>ms});c.setLoop(1,2);
 const loop=Session(fixture,{mode:'follow',selectedTracks:[1],start:1,end:2});
 c.play();loop.update(c.sampleAt());loop.handle(on(48),c.sampleAt(0));eq.equal(loop.snapshot().counts.onTime,1);
 ms=1000;const cycle1=c.sampleAt();eq.equal(cycle1.cycle,1);eq.equal(cycle1.time,1);
 loop.update(cycle1);eq.equal(loop.snapshot().lastLap.counts.correct,1);eq.equal(loop.snapshot().counts.correct,0);
 ms=1100;eq.ok(Math.abs(c.timeAt(1050)-1.05)<1e-7);
 c.setSpeed(.5);ms=1300;eq.ok(Math.abs(c.getTime()-1.2)<1e-7);
 c.pause();ms=4300;eq.ok(Math.abs(c.getTime()-1.2)<1e-7);
 c.seek(1.5);loop.update(c.sampleAt());eq.equal(loop.snapshot().counts.missed,0);eq.equal(loop.snapshot().counts.total,0);
 c.setLoop(null,null);c.seek(5.5);c.play();ms=5300;eq.equal(c.getTime(),6);eq.equal(c.playing,false);
 console.log('PASS: 2-device routing/deny/hotplug, sysex:false, note-on/off+velocity zero, duplicate and cross-channel holds, CC64, CC123, event timestamps, follow rhythm grades at two speeds, guide exclusion, wait overlap+extras+reset, clock seek/pause/loop and lap-safe stats');
})().catch(e=>{console.error(e);process.exitCode=1;});
