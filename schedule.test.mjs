import test from 'node:test';
import assert from 'node:assert/strict';
import {surveyMonth} from './site/schedule.mjs';

test('survey target is next month in Japan, including year rollover',()=>{
 assert.equal(surveyMonth(new Date('2026-12-31T14:59:59Z')),'2027-01');
 assert.equal(surveyMonth(new Date('2026-12-31T15:00:00Z')),'2027-02');
});

test('registration opens the correct forms for this month and next month',async()=>{
 const nodes=new Map();
 const node=()=>({dataset:{},children:[],addEventListener(){},removeAttribute(name){delete this[name];},replaceChildren(){this.children=[];},append(child){this.children.push(child);},remove(){}});
 ['schedule-survey-current','schedule-survey-current-status','schedule-survey','schedule-survey-status'].forEach(id=>nodes.set(id,node()));
 globalThis.window={};

 globalThis.document={getElementById:id=>nodes.get(id),createElement:()=>node(),head:{append(script){
   const url=new URL(script.src),month=url.searchParams.get('month');

   window[url.searchParams.get('callback')]({schemaVersion:1,month,updatedAt:'2026-12-11T08:00:00+09:00',survey:{status:'open',url:'https://docs.google.com/forms/d/e/'+month+'/viewform'},events:[]});
 }}};
 globalThis.localStorage={getItem:()=>null,setItem(){}};
 try{
  const {initSchedule}=await import('./site/schedule.mjs');initSchedule();
  await new Promise(resolve=>setImmediate(resolve));
  const link=nodes.get('schedule-survey'),target=link.href;
  assert.ok(target.includes(surveyMonth()));
  const current=nodes.get('schedule-survey-current');
  assert.equal(link.dataset.available,'true');
  assert.equal(current.dataset.available,'true');
  assert.notEqual(current.href,target);
 }finally{delete globalThis.document;delete globalThis.window;delete globalThis.localStorage;}
});
