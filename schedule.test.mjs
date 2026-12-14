import test from 'node:test';
import assert from 'node:assert/strict';
import {validSchedule,dateLabel,surveyMonth} from './site/schedule.mjs';

test('public schedule accepts counts but rejects malformed and private data',()=>{
 const good={schemaVersion:1,month:'2027-01',survey:{status:'open',url:'https://docs.google.com/forms/example'},events:[{date:'2027-01-23',type:'tournament',status:'confirmed',attendance:{confirmed:8,tentative:2}}]};
 assert.equal(validSchedule(good,'2027-01'),true);
 assert.equal(validSchedule({...good,month:'2027-02'},'2027-01'),false);
 assert.equal(validSchedule({...good,events:[{...good.events[0],attendance:{confirmed:-1,tentative:0}}]},'2027-01'),false);
 assert.equal(validSchedule({...good,events:[{...good.events[0],email:'private@example.com'}]},'2027-01'),false);
});
test('public dates show Japanese weekdays',()=>{
 assert.equal(dateLabel('2027-01-02'),'1月2日（土）');
 assert.equal(dateLabel('2027-01-08'),'1月8日（金）');
});


test('survey target is next month in Japan, including year rollover',()=>{
 assert.equal(surveyMonth(new Date('2026-12-31T14:59:59Z')),'2027-01');
 assert.equal(surveyMonth(new Date('2026-12-31T15:00:00Z')),'2027-02');
});

test('month navigation and failed schedule loads keep registration links unchanged',async()=>{
 const nodes=new Map();
 const node=()=>({dataset:{},children:[],addEventListener(){},removeAttribute(name){delete this[name];},replaceChildren(){this.children=[];},append(child){this.children.push(child);},remove(){}});
 ['schedule-status','schedule-list','schedule-month','schedule-prev','schedule-next','schedule-survey','schedule-survey-status'].forEach(id=>nodes.set(id,node()));
 globalThis.window={};
 let fail=false;
 globalThis.document={getElementById:id=>nodes.get(id),createElement:()=>node(),head:{append(script){
   const url=new URL(script.src),month=url.searchParams.get('month');
   if(fail){script.onerror();return;}
   window[url.searchParams.get('callback')]({schemaVersion:1,month,updatedAt:'2026-12-11T08:00:00+09:00',survey:{status:'open',url:'https://docs.google.com/forms/d/e/'+month+'/viewform'},events:[]});
 }}};
 globalThis.localStorage={getItem:()=>null,setItem(){}};
 try{
  const {initSchedule,loadSchedule}=await import('./site/schedule.mjs');initSchedule();
  await new Promise(resolve=>setImmediate(resolve));
  const link=nodes.get('schedule-survey'),target=link.href;
  assert.ok(target.includes(surveyMonth()));
  await loadSchedule('2028-06');assert.equal(link.href,target);assert.equal(link.dataset.available,'true');
  fail=true;await loadSchedule('2028-07');assert.equal(link.href,target);
 }finally{delete globalThis.document;delete globalThis.window;delete globalThis.localStorage;}
});

test('confirmed meetup allows only positive integer capacity separately from attendance',()=>{
 const event={date:'2027-01-23',type:'casual',status:'confirmed',capacity:8,attendance:{confirmed:2,tentative:0}};
 const data={schemaVersion:1,month:'2027-01',survey:{status:'open'},events:[event]};
 assert.equal(dateLabel(event.date),'1月23日（土）');assert.equal(validSchedule(data,'2027-01'),true);
 for(const capacity of [0,-1,8.5,'8'])assert.equal(validSchedule({...data,events:[{...event,capacity}]},'2027-01'),false);
});
