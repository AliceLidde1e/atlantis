import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function sandbox(){
 const context=vm.createContext({Date,JSON,Set,Number,String,Object,Error,Math,Utilities:{formatDate:(date,zone,format)=>{
  const d=new Date(date.getTime()+9*3600000);
  const iso=d.toISOString();
  if(format==='yyyy-MM-dd')return iso.slice(0,10);
  if(format==='yyyy-MM')return iso.slice(0,7);
  return iso;
 }}});
 vm.runInContext(fs.readFileSync(new URL('./Code.gs',import.meta.url),'utf8'),context);
 return context;
}
test('January includes Friday holiday in both day and FNM slots, with exclusions',()=>{
 const ctx=sandbox();
 ctx.holidaySet_=()=>new Set(['2027-01-01','2027-01-11']);
 ctx.excluded_=(date,category)=>date==='2027-01-09'&&category==='DAY';
 const slots=vm.runInContext("candidateSlots_('2027-01')",ctx);
 assert.equal(slots.filter(x=>x.category==='DAY').length,11);
 assert.equal(slots.filter(x=>x.category==='CASUAL').length,11);
 assert.equal(slots.filter(x=>x.category==='FNM').length,5);
 assert.ok(slots.some(x=>x.slot_id==='2027-01-01-day'));
 assert.ok(slots.some(x=>x.slot_id==='2027-01-01-fnm'));
 assert.ok(!slots.some(x=>x.slot_id==='2027-01-09-day'));
});

test('survey questions show weekdays and keep old response IDs readable',()=>{
 const ctx=sandbox();
 const holidays=new Set(['2027-01-01','2027-01-11']);
 ctx.holidaySet_=()=>holidays;
 assert.equal(vm.runInContext("dateLabel_('2027-01-11',holidaySet_())",ctx),'1月11日（月・祝）');
 const question=vm.runInContext("surveyQuestion_({date:'2027-01-02',category:'DAY'},holidaySet_())",ctx);
 assert.equal(question,'1月2日（土）に大会が開かれたら出たいですか？');
 assert.equal(ctx.slotFromQuestion_(question,'2027-01'),'2027-01-02-day');
 assert.equal(ctx.slotFromQuestion_('2027-01-02-day','2027-01'),'2027-01-02-day');
 assert.equal(ctx.slotFromQuestion_('1月2日（土）に交流会が開かれたら参加したいですか？','2027-01'),'2027-01-02-casual');
});
test('tournament ranking prioritizes confirmed attendance, then tentative count',()=>{
 const ctx=sandbox();
 ctx.previousWeekday_=()=>-1;
 ctx.objects_=()=>[
  {slot_id:'a',month:'2027-01',date:'2027-01-02',category:'DAY',yes_count:8,maybe_count:2},
  {slot_id:'b',month:'2027-01',date:'2027-01-03',category:'DAY',yes_count:9,maybe_count:0},
  {slot_id:'c',month:'2027-01',date:'2027-01-09',category:'DAY',yes_count:8,maybe_count:4}
 ];
 assert.equal(vm.runInContext("ranked_('2027-01').map(x=>x.slot_id).join(',')",ctx),'b,c,a');
});
test('test mode exposes no participant or schedule data and blocks LINE',()=>{
 const ctx=sandbox();
 ctx.config_=()=>({TEST_MODE:'TRUE'});
 const data=vm.runInContext("publicData_('2027-01')",ctx);
 assert.equal(data.events.length,0);
 assert.equal(data.survey.url,'');
 assert.equal(vm.runInContext('checkLineQuota().allowed',ctx),false);
});

test('production exposes approved dates without requiring times or private member data',()=>{
 const ctx=sandbox();
 ctx.config_=()=>({TEST_MODE:'FALSE',VENUE_NAME:'コミかる高崎店'});
 ctx.now_=()=> '2026-12-10T21:00:00+09:00';
 ctx.objects_=name=>name==='FORMS'?[{month:'2027-01',status:'open',form_url:'https://docs.google.com/forms/test'}]:name==='EVENTS'?[{event_id:'2027-01-02-tournament',date:'2027-01-02',type:'tournament',status:'confirmed',start_time:'',end_time:'',venue:'コミかる高崎店',yes_count:8,maybe_count:1,email:'private@example.com'}]:[];
 const data=vm.runInContext("publicData_('2027-01')",ctx);
 assert.equal(data.events.length,1);
 assert.equal(data.events[0].startTime,'');
 assert.equal(data.survey.status,'open');
 assert.equal(JSON.stringify(data).includes('private@example.com'),false);
});

test('event times survive hourly regeneration without global time settings',()=>{
 const ctx=sandbox();
 ctx.config_=()=>({TOURNAMENT_START_TIME:'',TOURNAMENT_END_TIME:'',VENUE_NAME:'コミかる高崎店'});
 ctx.now_=()=> '2026-12-10T21:00:00+09:00';
 ctx.objects_=name=>name==='EVENTS'?[{event_id:'2027-01-02-tournament',start_time:'13:30',end_time:'18:00',calendar_id:'event-1'}]:[];
 const row=vm.runInContext("eventRow_({date:'2027-01-02',yes_count:8,maybe_count:0},'tournament','confirmed')",ctx);
 assert.equal(row.start_time,'13:30');
 assert.equal(row.end_time,'18:00');
 assert.equal(vm.runInContext('productionReady_(config_())',ctx),true);
});

