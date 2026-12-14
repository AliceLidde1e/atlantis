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
 ctx.objects_=()=>[{date:'2027-01-09',category:'DAY',enabled:'TRUE'}];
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

function mockGrid(title,rows,id){return {getTitle:()=>title,getId:()=>id,asGridItem:()=>({getRows:()=>rows})};}
function mockAnswer(item,values){return {getItem:()=>item,getResponse:()=>values};}
test('optional grid expands shared day and casual answers and treats cleared rows as unavailable',()=>{
 const ctx=sandbox();ctx.FormApp={ItemType:{GRID:'GRID'}};
 const day=mockGrid('大会・交流会',['1月2日（土）','1月3日（日）','1月9日（土）'],1);
 const fnm=mockGrid('FNM',['1月8日（金）'],2);
 const form={getItems:()=>[day,fnm]};
 const response={getItemResponses:()=>[mockAnswer(day,['○ 参加可能',null,'△ 調整中'])]};
 const result=ctx.normalizedAnswers_(form,response,'2027-01');
 assert.equal(result.get('2027-01-02-day'),'○');
 assert.equal(result.get('2027-01-02-casual'),'○');
 assert.equal(result.get('2027-01-03-day'),'×');
 assert.equal(result.get('2027-01-09-casual'),'△');
 assert.equal(result.get('2027-01-08-fnm'),'×');
 assert.equal(result.size,7);
});
test('legacy single-date responses remain readable without adding casual votes',()=>{
 const ctx=sandbox();ctx.FormApp={ItemType:{GRID:'GRID'}};
 const item={getTitle:()=> '2027-01-02-day'};
 const result=ctx.normalizedAnswers_({getItems:()=>[]},{getItemResponses:()=>[mockAnswer(item,'○ 出たい')]},'2027-01');
 assert.equal(result.get('2027-01-02-day'),'○');assert.equal(result.size,1);
});
test('newest monthly response wins across legacy and replacement forms without double counting',()=>{
 const ctx=sandbox();ctx.FormApp={ItemType:{GRID:'GRID'},openById:id=>forms[id]};
 const grid=mockGrid('大会・交流会',['1月2日（土）'],1);
 const legacy={getItems:()=>[],getResponses:()=>[{getRespondentEmail:()=> 'a@example.com',getTimestamp:()=>new Date('2026-12-01'),getItemResponses:()=>[mockAnswer({getTitle:()=> '2027-01-02-day'},'○')]}]};
 const current={getItems:()=>[grid],getResponses:()=>[{getRespondentEmail:()=> 'a@example.com',getTimestamp:()=>new Date('2026-12-02'),getItemResponses:()=>[mockAnswer(grid,['△'])]}]};
 const forms={old:legacy,new:current};
 const db={FORMS:[{month:'2027-01',form_id:'old',status:'superseded'},{month:'2027-01',form_id:'new',status:'open'}],MEMBERS:[{member_id:'member-1',email:'a@example.com'}],RESPONSES:[{month:'2027-01',member_id:'member-1',slot_id:'2027-01-02-day',answer:'○'}]};
 ctx.objects_=name=>db[name];ctx.write_=(name,rows)=>{db[name]=rows;};ctx.aggregateCandidates_=()=>{};ctx.now_=()=> 'now';
 ctx.syncResponses_();assert.equal(db.RESPONSES.length,2);assert.ok(db.RESPONSES.every(r=>r.answer==='△'));
 current.getResponses=()=>[];ctx.syncResponses_();assert.equal(db.RESPONSES.length,1);assert.equal(db.RESPONSES[0].answer,'○');
});

test('unsupported closed-form message does not interrupt migration or final sync',()=>{
 const ctx=sandbox(),forms=[{month:'2027-01',form_id:'old',form_url:'old-url',status:'open'}];let syncs=0,closed=false;
 ctx.locked_=fn=>fn();ctx.targetMonth_=()=> '2027-01';ctx.objects_=()=>forms;ctx.write_=()=>{};ctx.syncResponses_=()=>syncs++;ctx.log_=()=>{};
 ctx.FormApp={ItemType:{GRID:'GRID'},openById:()=>({getItems:()=>[],setAcceptingResponses(value){closed=!value;},setCustomClosedFormMessage(){throw Error('Unsupported update');}})};
 ctx.createMonthlySurvey_=()=> 'new-url';
 const result=ctx.upgradeCurrentSurvey();assert.equal(result.url,'new-url');assert.equal(result.updated,true);assert.equal(forms[0].status,'superseded');assert.equal(closed,true);assert.equal(syncs,2);
});
test('rerunning a completed migration performs sync without making another form',()=>{
 const ctx=sandbox();let syncs=0;
 ctx.locked_=fn=>fn();ctx.targetMonth_=()=> '2027-01';ctx.objects_=()=>[{month:'2027-01',status:'open',form_id:'new',form_url:'new-url'}];ctx.syncResponses_=()=>syncs++;
 ctx.FormApp={ItemType:{GRID:'GRID'},openById:()=>({getItems:()=>[{getTitle:()=> '大会・交流会'}]})};
 const result=ctx.upgradeCurrentSurvey();assert.equal(result.updated,false);assert.equal(result.url,'new-url');assert.equal(syncs,1);
});

test('manual meetup approval survives ranking and repeated publication below automatic minimum',()=>{
 const ctx=sandbox(),db={APPROVALS:[{month:'2027-01',approved_date:'2027-01-23',status:'casual_confirmed'}],EVENTS:[{event_id:'2027-01-23-casual',date:'2027-01-23',type:'casual',status:'confirmed',start_time:'14:00',end_time:'',capacity:'8',calendar_id:''}],CANDIDATES:[{date:'2027-01-23',month:'2027-01',category:'DAY',yes_count:2,maybe_count:0},{date:'2027-01-23',month:'2027-01',category:'CASUAL',yes_count:1,maybe_count:0}]};
 ctx.objects_=n=>db[n]||[];ctx.write_=(n,rows)=>db[n]=rows;ctx.now_=()=> 'now';ctx.config_=()=>({CASUAL_MIN:4});ctx.syncCalendar_=()=>{};ctx.syncConfirmedSurvey_=()=>{};
 assert.equal(ctx.selectTournamentDate_('2027-01').status,'casual_confirmed');
 for(let i=0;i<2;i++)assert.equal(ctx.publishMonthlyEvents_('2027-01'),true);
 assert.equal(db.EVENTS.length,1);const event=db.EVENTS[0];
 assert.equal(event.status,'confirmed');assert.equal(event.type,'casual');assert.equal(event.start_time,'14:00');assert.equal(event.capacity,'8');assert.equal(event.yes_count,1);
});
test('confirmed meetup API and announcement distinguish capacity from attendance',()=>{
 const ctx=sandbox();ctx.config_=()=>({TEST_MODE:'FALSE',VENUE_NAME:'コミかる高崎店',SITE_URL:'https://example.com/'});ctx.now_=()=> 'now';
 ctx.objects_=n=>n==='EVENTS'?[{date:'2027-01-23',type:'casual',status:'confirmed',start_time:'14:00',venue:'コミかる高崎店',capacity:'8',yes_count:2,maybe_count:0,email:'private@example.com'}]:[];
 const data=ctx.publicData_('2027-01');assert.equal(data.events[0].capacity,8);assert.equal(data.events[0].attendance.confirmed,2);assert.ok(!JSON.stringify(data).includes('private@example.com'));
 const text=ctx.eventAnnouncementText_('2027-01');assert.ok(text.includes('1月23日（土） 14:00〜 旧枠モダン交流会'));assert.ok(text.includes('定員：8人'));assert.ok(!text.includes('大会の開催日'));
});
test('survey stays open until the end of its target month',()=>{
 const ctx=sandbox();let closed=0,now='2026-12-16T03:00:00Z';ctx.config_=()=>({SURVEY_CLOSE_DAY:14});ctx.Date=class extends Date{constructor(...args){super(...(args.length?args:[now]));}};
 const forms=[{month:'2027-01',form_id:'current',status:'open'}];let events=[{date:'2027-01-23',status:'confirmed'}];
 ctx.objects_=n=>n==='EVENTS'?events:forms;ctx.write_=()=>{};ctx.FormApp={openById:()=>({setAcceptingResponses:()=>closed++})};
 ctx.closeExpiredForms_();assert.equal(closed,0);assert.equal(forms[0].status,'open');
 now='2027-02-01T03:00:00Z';ctx.closeExpiredForms_();assert.equal(closed,1);assert.equal(forms[0].status,'closed');
});

test('public encounter forecasts show low attendance before any event is approved',()=>{
 const ctx=sandbox();
 ctx.config_=()=>({TEST_MODE:'FALSE',VENUE_NAME:'会場',FNM_START_TIME:'20:00'});
 const existing={event_id:'2027-01-23-casual',date:'2027-01-23',type:'casual',status:'confirmed',start_time:'14:00',capacity:'8'};
 const candidates=[
  {slot_id:'2027-01-22-fnm',month:'2027-01',date:'2027-01-22',category:'FNM',yes_count:0,maybe_count:1},
  {slot_id:'2027-01-23-casual',month:'2027-01',date:'2027-01-23',category:'CASUAL',yes_count:1,maybe_count:0},
  {slot_id:'2027-01-24-casual',month:'2027-01',date:'2027-01-24',category:'CASUAL',yes_count:2,maybe_count:1}
 ];
 ctx.objects_=name=>({EVENTS:[existing],CANDIDATES:candidates,FORMS:[]}[name]);
 const events=ctx.publicData_('2027-01').events;
 assert.equal(events.length,3);
 assert.equal(events[0].status,'confirmed');
 assert.equal(events[0].capacity,8);
 assert.equal(events[0].attendance.confirmed,1);
 assert.equal(events.find(e=>e.date==='2027-01-22').startTime,'20:00');
 assert.equal(events.find(e=>e.date==='2027-01-24').status,'forecast');
});
