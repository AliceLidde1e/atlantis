/* ATLANTIS v1.0. Install in a standalone Apps Script project. TEST_MODE is true by default. */
const TABLES = {
  CONFIG:['key','value'], MEMBERS:['member_id','email','player_name','created_at','updated_at'],
  FORMS:['month','form_id','form_url','status','created_at'],
  RESPONSES:['month','member_id','slot_id','answer','updated_at'],
  CANDIDATES:['slot_id','month','date','category','yes_count','maybe_count','no_count','eligible','rank'],
  EVENTS:['event_id','date','type','status','start_time','end_time','venue','yes_count','maybe_count','calendar_id','updated_at','capacity'],
  EXCLUSIONS:['date','category','reason','enabled'],
  APPROVALS:['month','proposed_date','approved_date','status','approved_at','notes'],
  DELIVERY_LOG:['delivery_id','month','purpose','status','retry_key','sent_at','quota_used','error'],
  SYSTEM_LOG:['timestamp','level','function','message']
};
const DEFAULTS = {
  TIMEZONE:'Asia/Tokyo', TARGET_MONTH_OFFSET:'1', SURVEY_OPEN_DAY:'1', SURVEY_CLOSE_DAY:'14',
  AGGREGATION_DAY:'15', ANNOUNCEMENT_DAY:'16', TOURNAMENT_MIN:'8', CASUAL_MIN:'4',
  TOURNAMENT_START_TIME:'',TOURNAMENT_END_TIME:'',CASUAL_START_TIME:'',CASUAL_END_TIME:'',
  FNM_START_TIME:'',FNM_END_TIME:'',VENUE_NAME:'コミかる高崎店',VENUE_ADDRESS:'',
  LINE_BROADCAST_LIMIT:'2', INCLUDE_HOLIDAYS:'TRUE', REQUIRE_APPROVAL:'TRUE',
  AUTO_PUBLISH_CASUAL:'TRUE',PUBLIC_MEMBER_NAMES:'FALSE',SYNC_INTERVAL_MINUTES:'60',
  RETENTION_MONTHS:'1',TEST_MODE:'TRUE',SITE_URL:'https://alicelidde1e.github.io/atlantis/#events'
};
const TZ='Asia/Tokyo';
function props_(){return PropertiesService.getScriptProperties();}
function db_(){const id=props_().getProperty('SPREADSHEET_ID');if(!id)throw Error('SPREADSHEET_ID is missing');return SpreadsheetApp.openById(id);}
function sheet_(name){const s=db_().getSheetByName(name);if(!s)throw Error('Missing sheet '+name);return s;}
function rows_(name){const s=sheet_(name),v=s.getDataRange().getDisplayValues();return v.slice(1).filter(r=>r.some(x=>x!==''));}
function objects_(name){return rows_(name).map(r=>Object.fromEntries(TABLES[name].map((h,i)=>[h,r[i]])));}
function write_(name,rows){const s=sheet_(name),cols=TABLES[name].length,old=s.getLastRow();if(old>1)s.getRange(2,1,old-1,cols).clearContent();if(rows.length)s.getRange(2,1,rows.length,cols).setValues(rows.map(r=>TABLES[name].map(k=>r[k]??'')));}
function append_(name,row){sheet_(name).appendRow(TABLES[name].map(k=>row[k]??''));}
function config_(){return Object.assign({},DEFAULTS,Object.fromEntries(objects_('CONFIG').map(r=>[String(r.key),String(r.value)])));}
function productionReady_(cfg){return Boolean(cfg.VENUE_NAME);}
function day_(d){return Utilities.formatDate(d,TZ,'yyyy-MM-dd');}
function month_(d){return Utilities.formatDate(d,TZ,'yyyy-MM');}
function at_(s){return new Date(s+'T12:00:00+09:00');}
function nextMonth_(d){return month_(new Date(Number(month_(d).slice(0,4)),Number(month_(d).slice(5)),1));}
function targetMonth_(){return nextMonth_(new Date());}
function now_(){return Utilities.formatDate(new Date(),TZ,"yyyy-MM-dd'T'HH:mm:ssXXX");}
function log_(level,fn,msg){append_('SYSTEM_LOG',{timestamp:now_(),level,function:fn,message:String(msg).slice(0,300)});}
function locked_(fn){const lock=LockService.getScriptLock();if(!lock.tryLock(30000))throw Error('Another job is running');try{return fn();}finally{lock.releaseLock();}}
function assertMonth_(m){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(m))throw Error('Invalid month');return m;}
function initializeSystem(){
  const p=props_();let id=p.getProperty('SPREADSHEET_ID');let ss=id?SpreadsheetApp.openById(id):SpreadsheetApp.create('ATLANTIS 大会運営');
  if(!id)p.setProperty('SPREADSHEET_ID',ss.getId());
  Object.keys(TABLES).forEach(name=>{let s=ss.getSheetByName(name)||ss.insertSheet(name);s.getRange(1,1,s.getMaxRows(),TABLES[name].length).setNumberFormat('@');s.getRange(1,1,1,TABLES[name].length).setValues([TABLES[name]]);s.setFrozenRows(1);});
  const cfg=ss.getSheetByName('CONFIG'),existing=new Set(cfg.getLastRow()>1?cfg.getRange(2,1,cfg.getLastRow()-1,1).getValues().flat():[]);
  Object.entries(DEFAULTS).forEach(([k,v])=>{if(!existing.has(k))cfg.appendRow([k,v]);});
  if(!p.getProperty('ADMIN_EMAIL'))p.setProperty('ADMIN_EMAIL',Session.getEffectiveUser().getEmail());
  if(!p.getProperty('CALENDAR_ID')){const cal=CalendarApp.createCalendar('ATLANTIS 旧枠モダン');p.setProperty('CALENDAR_ID',cal.getId());}
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='runScheduledJobs').forEach(t=>ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('runScheduledJobs').timeBased().everyHours(1).create();
  log_('INFO','initializeSystem','Initialized in test mode');return {spreadsheetUrl:ss.getUrl(),calendarId:p.getProperty('CALENDAR_ID')};
}
function onOpen(){SpreadsheetApp.getUi().createMenu('ATLANTIS Manager').addItem('翌月フォームと候補日を作成','createMonthlySurvey').addItem('翌月フォームをグリッドへ移行','upgradeCurrentSurvey').addItem('回答を同期','syncResponses').addItem('大会候補を集計','selectTournamentDate').addItem('承認行を反映','approveTournament').addItem('公開処理を実行','publishMonthlyEvents').addItem('総合テスト','runAllTests').addToUi();}
function cleanDate_(value){return String(value||'').replaceAll('/','-').slice(0,10);}
function excluded_(date,category){return objects_('EXCLUSIONS').some(r=>cleanDate_(r.date)===date&&String(r.enabled).toUpperCase()!=='FALSE'&&(!r.category||String(r.category).toUpperCase()==='ALL'||String(r.category).toUpperCase()===category));}
function holidaySet_(month){
  if(config_().INCLUDE_HOLIDAYS!=='TRUE')return new Set();
  const cal=CalendarApp.getCalendarById('ja.japanese#holiday@group.v.calendar.google.com');
  if(!cal)throw Error('Japanese holiday calendar unavailable');
  const start=at_(month+'-01'),end=new Date(start.getFullYear(),start.getMonth()+1,1);
  return new Set(cal.getEvents(start,end).map(e=>day_(e.getStartTime())));
}
function candidateSlots_(month){
  assertMonth_(month);const holidays=holidaySet_(month),out=[],exclusions=objects_('EXCLUSIONS');
  const excluded=(date,category)=>exclusions.some(r=>cleanDate_(r.date)===date&&String(r.enabled).toUpperCase()!=='FALSE'&&(!r.category||String(r.category).toUpperCase()==='ALL'||String(r.category).toUpperCase()===category));
  for(let d=1;d<=31;d++){let date=month+'-'+String(d).padStart(2,'0');if(month_(at_(date))!==month)break;let wd=at_(date).getDay();
    if((wd===0||wd===6||holidays.has(date))&&!excluded(date,'DAY')){out.push({slot_id:date+'-day',month,date,category:'DAY'});if(!excluded(date,'CASUAL'))out.push({slot_id:date+'-casual',month,date,category:'CASUAL'});}
    if(wd===5&&!excluded(date,'FNM'))out.push({slot_id:date+'-fnm',month,date,category:'FNM'});
  }return out;
}
function createMonthlySurvey(month){return locked_(()=>createMonthlySurvey_(month||targetMonth_()));}
function requireVerifiedEmail_(form){
  if(typeof form.setEmailCollectionType!=='function'||!FormApp.EmailCollectionType?.VERIFIED)throw Error('Verified email collection is unavailable');
  form.setEmailCollectionType(FormApp.EmailCollectionType.VERIFIED);
}
function dateLabel_(date,holidays){const d=at_(date),weekday=['日','月','火','水','木','金','土'][d.getDay()];return Number(date.slice(5,7))+'月'+Number(date.slice(8,10))+'日（'+weekday+(holidays.has(date)?'・祝':'')+'）';}
function surveyTitle_(month){return Number(month.slice(0,4))+'年'+Number(month.slice(5,7))+'月｜旧枠モダン「大会があれば出たい日」調査';}
function surveyQuestion_(slot,holidays){const kind={DAY:'大会',CASUAL:'交流会',FNM:'FNM'}[slot.category];return dateLabel_(slot.date,holidays)+'に'+kind+'が開かれたら'+(slot.category==='DAY'?'出たい':'参加したい')+'ですか？';}
function slotFromQuestion_(title,month){if(/^\d{4}-\d{2}-\d{2}-(day|casual|fnm)$/.test(title))return title;const match=String(title).match(/^(\d{1,2})月(\d{1,2})日（[日月火水木金土](?:・祝)?）に(大会|交流会|FNM)が開かれたら/);if(!match||Number(match[1])!==Number(month.slice(5,7)))return '';const date=month+'-'+match[2].padStart(2,'0'),type={大会:'day',交流会:'casual',FNM:'fnm'}[match[3]];return date+'-'+type;}
function createMonthlySurvey_(month){
  assertMonth_(month);let old=objects_('FORMS').find(r=>r.month===month&&r.status!=='superseded');if(old)return old.form_url;
  const slots=candidateSlots_(month),holidays=holidaySet_(month),form=FormApp.create(surveyTitle_(month));
  form.setDescription('大会の開催日を決めるための調査です。回答は参加申込や開催決定を意味しません。大会・交流会は13:00〜14:00ごろ開始、FNMは20:00以降を予定しています。終了時刻は未定です。');
  form.setCollectEmail(true).setLimitOneResponsePerUser(true).setAllowResponseEdits(true).setPublishingSummary(false).setConfirmationMessage('回答ありがとうございます。後から回答を変更できます。');
  requireVerifiedEmail_(form);
  form.addTextItem().setTitle('プレイヤー名').setRequired(true);
  addSurveyGrids_(form,slots,holidays);
  form.addParagraphTextItem().setTitle('備考');
  append_('FORMS',{month,form_id:form.getId(),form_url:form.getPublishedUrl(),status:'open',created_at:now_()});
  const existing=objects_('CANDIDATES').filter(r=>r.month!==month);write_('CANDIDATES',existing.concat(slots.map(s=>({...s,yes_count:0,maybe_count:0,no_count:0,eligible:false,rank:''}))));
  ScriptApp.newTrigger('onSurveySubmit').forForm(form).onFormSubmit().create();
  return form.getPublishedUrl();
}
function addSurveyGrids_(form,slots,holidays){
  [{title:'大会・交流会',category:'DAY'},{title:'FNM',category:'FNM'}].forEach(group=>{
    const rows=slots.filter(s=>s.category===group.category).map(s=>dateLabel_(s.date,holidays));
    if(rows.length)form.addGridItem().setTitle(group.title).setRows(rows).setColumns(['○ 参加可能','△ 調整中','× 参加不可']).setRequired(false).setHelpText('各日付の○△×を選択してください。未回答の日は参加不可として集計します。');
  });
}
// Keep the original form and responses intact. A new form replaces its public link.
function upgradeCurrentSurvey(){return locked_(()=>{
  const month=targetMonth_(),forms=objects_('FORMS'),old=forms.find(f=>f.month===month&&f.status==='open');
  if(!old)throw Error('Open survey unavailable');
  const oldForm=FormApp.openById(old.form_id);
  if(oldForm.getItems(FormApp.ItemType.GRID).some(i=>i.getTitle()==='大会・交流会')){syncResponses_();return {updated:false,url:old.form_url};}
  syncResponses_();
  // Create first, then switch metadata. Do not delete questions or submitted answers.
  old.status='superseded';write_('FORMS',forms);
  let url;
  try{url=createMonthlySurvey_(month);}catch(error){old.status='open';write_('FORMS',forms);throw error;}
  oldForm.setAcceptingResponses(false);
  try{oldForm.setCustomClosedFormMessage('回答フォームを更新しました。ATLANTISの「参加希望日の回答・変更」から新しいフォームをご利用ください。既存回答は保持しています。');}catch(error){log_('WARN','upgradeCurrentSurvey','Closed form message could not be updated');}
  syncResponses_();
  return {updated:true,url,previousFormId:old.form_id};
});}
function gridDate_(label,month){
  const match=String(label).match(/^(\d{1,2})月(\d{1,2})日（[日月火水木金土](?:・祝)?）$/);
  if(!match||Number(match[1])!==Number(month.slice(5,7)))return '';
  const date=month+'-'+match[2].padStart(2,'0');return day_(at_(date))===date?date:'';
}
function normalizedAnswers_(form,response,month){
  const out=new Map(),items=response.getItemResponses();
  items.forEach(x=>{
    const item=x.getItem(),slot=slotFromQuestion_(item.getTitle(),month),answer=String(x.getResponse()||'').charAt(0);
    if(slot&&['○','△','×'].includes(answer))out.set(slot,answer);
  });
  // Read all grid rows, even when the entire optional question was skipped.
  form.getItems(FormApp.ItemType.GRID).forEach(item=>{
    if(!['大会・交流会','FNM'].includes(item.getTitle()))return;
    const answer=items.find(x=>x.getItem().getId()===item.getId()),values=answer?.getResponse()||[];
    item.asGridItem().getRows().forEach((label,index)=>{
      const date=gridDate_(label,month);if(!date)return;
      const value=String(values[index]||'').charAt(0),mark=['○','△','×'].includes(value)?value:'×';
      (item.getTitle()==='FNM'?['fnm']:['day','casual']).forEach(kind=>out.set(date+'-'+kind,mark));
    });
  });
  return out;
}
function onSurveySubmit(){runScheduledJobs();}
function syncResponses(){return locked_(()=>syncResponses_());}
function syncResponses_(){
  const forms=objects_('FORMS'),members=objects_('MEMBERS'),responses=objects_('RESPONSES');
  const months=new Set(forms.filter(f=>f.status==='open').map(f=>String(f.month)));
  months.forEach(month=>{
    const latest=new Map();
    forms.filter(f=>f.month===month&&['open','superseded'].includes(f.status)).forEach(f=>{
      const form=FormApp.openById(f.form_id);
      form.getResponses().forEach(response=>{
        const email=String(response.getRespondentEmail()||'').trim().toLowerCase();if(!email)return;
        const previous=latest.get(email);
        if(!previous||response.getTimestamp()>previous.response.getTimestamp())latest.set(email,{form,response});
      });
    });
    const monthMembers=new Set();
    latest.forEach(({form,response},email)=>{
      let member=members.find(x=>String(x.email).toLowerCase()===email);
      if(!member){member={member_id:Utilities.getUuid(),email,player_name:'',created_at:now_(),updated_at:now_()};members.push(member);}
      monthMembers.add(member.member_id);
      const name=response.getItemResponses().find(x=>x.getItem().getTitle()==='プレイヤー名');
      member.player_name=name?String(name.getResponse()):member.player_name;member.updated_at=now_();
      // Replace this member's complete monthly answer so cleared grid rows cannot retain old votes.
      for(let i=responses.length-1;i>=0;i--)if(responses[i].month===month&&responses[i].member_id===member.member_id)responses.splice(i,1);
      normalizedAnswers_(form,response,month).forEach((answer,slot_id)=>responses.push({month,member_id:member.member_id,slot_id,answer,updated_at:now_()}));
    });
    for(let i=responses.length-1;i>=0;i--)if(responses[i].month===month&&!monthMembers.has(responses[i].member_id))responses.splice(i,1);
  });
  write_('MEMBERS',members);write_('RESPONSES',responses);aggregateCandidates_();
  return responses.length;
}
function aggregateCandidates(){return locked_(()=>aggregateCandidates_());}
function aggregateCandidates_(){const cfg=config_(),responses=objects_('RESPONSES'),candidates=objects_('CANDIDATES');candidates.forEach(c=>{let a=responses.filter(r=>r.month===c.month&&r.slot_id===c.slot_id);c.yes_count=a.filter(r=>r.answer==='○').length;c.maybe_count=a.filter(r=>r.answer==='△').length;c.no_count=a.filter(r=>r.answer==='×').length;c.eligible=c.category==='DAY'&&c.yes_count>=Number(cfg.TOURNAMENT_MIN);});write_('CANDIDATES',candidates);return candidates.length;}
function previousWeekday_(month){const events=objects_('EVENTS').filter(e=>e.type==='tournament'&&e.date<month+'-01'&&e.status==='confirmed').sort((a,b)=>String(b.date).localeCompare(String(a.date)));return events.length?at_(events[0].date).getDay():-1;}
function ranked_(month){const prev=previousWeekday_(month);return objects_('CANDIDATES').filter(c=>c.month===month&&c.category==='DAY').sort((a,b)=>Number(b.yes_count)-Number(a.yes_count)||Number(b.maybe_count)-Number(a.maybe_count)||Number(at_(a.date).getDay()===prev)-Number(at_(b.date).getDay()===prev)||String(a.date).localeCompare(String(b.date)));}
function selectTournamentDate(month){return locked_(()=>{syncResponses_();return selectTournamentDate_(month||targetMonth_());});}
function selectTournamentDate_(month){assertMonth_(month);let approvals=objects_('APPROVALS'),existing=approvals.find(a=>a.month===month);if(existing&&['approved','cancelled','casual_confirmed'].includes(existing.status))return existing;
  const ranked=ranked_(month),winner=ranked.find(c=>Number(c.yes_count)>=Number(config_().TOURNAMENT_MIN));let row=existing||{month,proposed_date:'',approved_date:'',status:'pending',approved_at:'',notes:''};row.proposed_date=winner?winner.date:'';if(!existing)approvals.push(row);write_('APPROVALS',approvals);let candidates=objects_('CANDIDATES');candidates.forEach(c=>{if(c.month===month&&c.category==='DAY')c.rank=ranked.findIndex(x=>x.slot_id===c.slot_id)+1;});write_('CANDIDATES',candidates);
  const admin=props_().getProperty('ADMIN_EMAIL');if(admin&&!existing)MailApp.sendEmail(admin,'ATLANTIS '+month+' 大会日程の承認依頼',winner?'候補日: '+winner.date+'。スプレッドシートの APPROVALS で承認してください。':'8名以上の候補がありません。APPROVALS で判断してください。');return row;
}
function approveTournament(month){return locked_(()=>approveTournament_(month||targetMonth_()));}
function approveTournament_(month){const approvals=objects_('APPROVALS'),a=approvals.find(r=>r.month===month);if(!a)throw Error('No proposal');if(String(a.status)!=='approved')return false;
  const date=cleanDate_(a.approved_date||a.proposed_date),candidate=objects_('CANDIDATES').find(c=>c.month===month&&c.category==='DAY'&&cleanDate_(c.date)===date);if(!candidate)throw Error('Approved date must be an eligible, non-excluded candidate');
  if(Number(candidate.yes_count)<Number(config_().TOURNAMENT_MIN)&&!String(a.notes).includes('人数未満を承認'))throw Error('Below minimum: write 人数未満を承認 in notes');
  const events=objects_('EVENTS'),confirmed=events.find(e=>e.type==='tournament'&&String(e.date).startsWith(month)&&e.status==='confirmed');if(confirmed&&confirmed.date!==date)throw Error('Confirmed tournament date is immutable');
  a.approved_date=date;if(!a.approved_at)a.approved_at=now_();write_('APPROVALS',approvals);return true;
}
function eventRow_(c,type,status){const cfg=config_(),prefix=type.toUpperCase(),old=objects_('EVENTS').find(e=>e.event_id===c.date+'-'+type);return {event_id:c.date+'-'+type,date:c.date,type,status,start_time:old?.start_time||cfg[prefix+'_START_TIME']||'',end_time:old?.end_time||cfg[prefix+'_END_TIME']||'',venue:cfg.VENUE_NAME,yes_count:Number(c.yes_count),maybe_count:Number(c.maybe_count),calendar_id:old?.calendar_id||'',updated_at:now_(),capacity:old?.capacity||''};}
function publishMonthlyEvents(month){return locked_(()=>publishMonthlyEvents_(month||targetMonth_()));}
function publishMonthlyEvents_(month){const manual=objects_('APPROVALS').find(a=>a.month===month&&a.status==='casual_confirmed');if(!manual&&!approveTournament_(month))return false;const cfg=config_(),a=objects_('APPROVALS').find(x=>x.month===month),candidates=objects_('CANDIDATES').filter(c=>c.month===month),events=objects_('EVENTS');
  const upsert=e=>{let i=events.findIndex(x=>x.event_id===e.event_id);if(i<0)events.push(e);else events[i]={...e,calendar_id:events[i].calendar_id};};
  if(!manual){const chosen=candidates.find(c=>c.date===a.approved_date&&c.category==='DAY');upsert(eventRow_(chosen,'tournament','confirmed'));}
  // Explicitly confirmed meetups retain the administrator's decision and capacity.
  events.filter(e=>String(e.date).startsWith(month)&&e.type==='casual'&&e.status==='confirmed').forEach(e=>{const c=candidates.find(c=>c.date===e.date&&c.category==='CASUAL');if(c){e.yes_count=Number(c.yes_count);e.maybe_count=Number(c.maybe_count);e.updated_at=now_();}});
  candidates.filter(c=>c.category==='FNM').forEach(c=>upsert(eventRow_(c,'fnm','forecast')));
  candidates.filter(c=>c.category==='CASUAL'&&c.date!==a.approved_date).forEach(c=>{let old=events.find(e=>e.event_id===c.date+'-casual');if(['cancelled','confirmed'].includes(old?.status))return;if(Number(c.yes_count)>=Number(cfg.CASUAL_MIN))upsert(eventRow_(c,'casual','scheduled'));else if(old){old.yes_count=Number(c.yes_count);old.maybe_count=Number(c.maybe_count);old.updated_at=now_();if(old.status==='scheduled'){old.status='review_required';notifyLow_(old);}}});
  write_('EVENTS',events);syncConfirmedSurvey_(month);syncCalendar_();return true;
}
function notifyLow_(e){const p=props_(),key='LOW_'+e.event_id;if(p.getProperty(key))return;const admin=p.getProperty('ADMIN_EMAIL');if(admin)MailApp.sendEmail(admin,'ATLANTIS 交流会の人数不足',e.date+' の参加可能人数が4名未満です。EVENTS シートで開催判断してください。');p.setProperty(key,now_());}
function updateCasualEvents(){return locked_(()=>{syncResponses_();return objects_('APPROVALS').filter(a=>['approved','casual_confirmed'].includes(a.status)).map(a=>publishMonthlyEvents_(a.month));});}
function syncCalendar(){return locked_(()=>syncCalendar_());}
function syncCalendar_(){const cfg=config_();if(cfg.TEST_MODE==='TRUE'||!productionReady_(cfg))return 'skipped: settings incomplete or test mode';const id=props_().getProperty('CALENDAR_ID'),cal=id&&CalendarApp.getCalendarById(id);if(!cal)throw Error('Calendar unavailable');let events=objects_('EVENTS');events.forEach(e=>{if(!['confirmed','scheduled','review_required','forecast','cancelled'].includes(e.status))return;let old=e.calendar_id?cal.getEventById(e.calendar_id):null;if(!e.start_time||!e.end_time)return;let start=new Date(e.date+'T'+e.start_time+':00+09:00'),end=new Date(e.date+'T'+e.end_time+':00+09:00');if(!(end>start))throw Error('Invalid event times');let title='旧枠モダン '+({tournament:'大会',casual:'交流会',fnm:'FNM参加見込み'}[e.type]||e.type)+(e.status==='cancelled'?'（中止）':'');if(old){old.setTitle(title).setTime(start,end).setLocation(cfg.VENUE_NAME);}else{old=cal.createEvent(title,start,end,{location:cfg.VENUE_NAME,description:cfg.SITE_URL});e.calendar_id=old.getId();}});write_('EVENTS',events);return events.length;}
function checkLineQuota(){const cfg=config_();if(cfg.TEST_MODE==='TRUE')return {allowed:false,reason:'test mode'};if(!productionReady_(cfg))return {allowed:false,reason:'event settings incomplete'};const token=props_().getProperty('LINE_CHANNEL_ACCESS_TOKEN');if(!token)return {allowed:false,reason:'token missing'};
  const get=path=>{const r=UrlFetchApp.fetch('https://api.line.me/v2/bot/message/'+path,{headers:{Authorization:'Bearer '+token},muteHttpExceptions:true});if(r.getResponseCode()!==200)throw Error('LINE quota unavailable');return JSON.parse(r.getContentText());};
  try{const quota=get('quota'),consumption=get('quota/consumption'),followers=UrlFetchApp.fetch('https://api.line.me/v2/bot/insight/followers?date='+Utilities.formatDate(new Date(Date.now()-86400000),TZ,'yyyyMMdd'),{headers:{Authorization:'Bearer '+token},muteHttpExceptions:true});if(followers.getResponseCode()!==200)return {allowed:false,reason:'recipient count unavailable'};const count=Number(JSON.parse(followers.getContentText()).followers);const limit=Number(quota.value),used=Number(consumption.totalUsage);if(quota.type!=='limited'||!Number.isFinite(count)||!Number.isFinite(limit)||!Number.isFinite(used))return {allowed:false,reason:'quota unknown'};return {allowed:used+count<=limit,count,limit,used};}catch{return {allowed:false,reason:'quota check failed'};}
}
function sendLine_(month,purpose,text){const cfg=config_();if(cfg.TEST_MODE==='TRUE')return 'skipped: test mode';const log=objects_('DELIVERY_LOG');if(log.some(x=>x.month===month&&x.purpose===purpose))return 'already attempted';const sent=log.filter(x=>x.month===month&&x.status==='sent').length;if(sent>=Number(cfg.LINE_BROADCAST_LIMIT))return 'monthly limit';const q=checkLineQuota();if(!q.allowed){log_('WARN','sendLine_',q.reason);return q.reason;}
  const key=Utilities.getUuid(),id=Utilities.getUuid();append_('DELIVERY_LOG',{delivery_id:id,month,purpose,status:'attempted',retry_key:key,sent_at:now_(),quota_used:q.used,error:''});
  let status='failed',error='';try{const token=props_().getProperty('LINE_CHANNEL_ACCESS_TOKEN');const r=UrlFetchApp.fetch('https://api.line.me/v2/bot/message/broadcast',{method:'post',contentType:'application/json',headers:{Authorization:'Bearer '+token,'X-Line-Retry-Key':key},payload:JSON.stringify({messages:[{type:'text',text}],limit:{upToRemainingQuota:true,forbidPartialDelivery:true}}),muteHttpExceptions:true});status=r.getResponseCode()===200?'sent':'failed';if(status==='failed')error='HTTP '+r.getResponseCode();}catch{error='transport error';}
  const rows=objects_('DELIVERY_LOG'),entry=rows.find(x=>x.delivery_id===id);entry.status=status;entry.error=error;write_('DELIVERY_LOG',rows);if(status==='failed'){const admin=props_().getProperty('ADMIN_EMAIL');if(admin)MailApp.sendEmail(admin,'ATLANTIS LINE配信失敗',purpose+' の配信が失敗しました。DELIVERY_LOGを確認してください。');}return status;
}
function sendSurveyAnnouncement(month){month=month||targetMonth_();const f=objects_('FORMS').find(x=>x.month===month&&x.status!=='superseded');if(!f)throw Error('Survey unavailable');const deadline=new Date(Number(month.slice(0,4)),Number(month.slice(5,7))-2,Number(config_().SURVEY_CLOSE_DAY));return sendLine_(month,'survey',month+'の旧枠モダン大会を開く日を決めるため、「その日に大会があれば出たいか」を教えてください。\n\nこれは参加申込ではありません。回答は後から変更できます。\n回答期限：'+Utilities.formatDate(deadline,TZ,'yyyy年M月d日')+'\n'+f.form_url);}
function eventAnnouncementText_(month){
  const events=objects_('EVENTS').filter(e=>String(e.date).startsWith(month)&&e.status==='confirmed');
  if(!events.length)return '';
  const lines=events.map(e=>dateLabel_(e.date,new Set())+' '+(e.start_time||'開始時刻未定')+'〜 旧枠モダン'+(e.type==='casual'?'交流会':'大会')+'\n会場：'+e.venue+(Number(e.capacity)>0?'\n定員：'+Number(e.capacity)+'人':''));
  return month+'の開催案内\n\n'+lines.join('\n\n')+'\n\n参加希望日の回答は参加申込ではありません。参加方法などの詳細はATLANTISでご確認ください。\n'+config_().SITE_URL;
}
function sendEventAnnouncement(month){month=month||targetMonth_();const text=eventAnnouncementText_(month);return text?sendLine_(month,'events',text):'not approved';}
function previewEventAnnouncement(){const text=eventAnnouncementText_(targetMonth_());console.log(text);return text;}
function syncConfirmedSurvey_(month){
  const events=objects_('EVENTS').filter(e=>String(e.date).startsWith(month)&&e.status==='confirmed');
  if(!events.length)return;
  const f=objects_('FORMS').find(f=>f.month===month&&f.status==='open');if(!f)return;
  const info=events.map(e=>dateLabel_(e.date,new Set())+' '+(e.start_time||'開始時刻未定')+'〜／'+(e.type==='casual'?'交流会':'大会')+(Number(e.capacity)>0?'／定員'+Number(e.capacity)+'人':'')).join('\n');
  const text='【開催決定】\n'+info+'\n会場：'+config_().VENUE_NAME+'\n\n参加可能な日付の回答・変更にご利用ください。このフォームは参加申込ではありません。回答人数が定員に達しても、ここでの回答で参加枠が確保されるものではありません。FNMは20:00以降を予定。終了時刻は未定です。';
  const form=FormApp.openById(f.form_id);if(form.getDescription()!==text)form.setDescription(text);
}
function runScheduledJobs(){return locked_(()=>{const today=day_(new Date()),day=Number(today.slice(8)),month=targetMonth_(),cfg=config_();try{
  if(day>=Number(cfg.SURVEY_OPEN_DAY)){createMonthlySurvey_(month);if(day<15)sendSurveyAnnouncement(month);}
  syncResponses_();
  if(day>=Number(cfg.AGGREGATION_DAY))selectTournamentDate_(month);
  if(day>=Number(cfg.ANNOUNCEMENT_DAY)&&publishMonthlyEvents_(month))sendEventAnnouncement(month);
  objects_('APPROVALS').filter(a=>['approved','casual_confirmed'].includes(a.status)&&a.month!==month).forEach(a=>publishMonthlyEvents_(a.month));
  closeExpiredForms_();purgeOldResponses_();
}catch(e){log_('ERROR','runScheduledJobs',e.message);throw e;}});}
function closeExpiredForms_(){let forms=objects_('FORMS'),changed=false;forms.forEach(f=>{const close=new Date(Number(f.month.slice(0,4)),Number(f.month.slice(5))-2,Number(config_().SURVEY_CLOSE_DAY));if(day_(new Date())>day_(close)&&f.status==='open'&&!objects_('EVENTS').some(e=>e.status==='confirmed'&&String(e.date).startsWith(f.month)&&e.date>=day_(new Date()))){FormApp.openById(f.form_id).setAcceptingResponses(false);f.status='closed';changed=true;}});if(changed)write_('FORMS',forms);}
function purgeOldResponses_(){const months=Number(config_().RETENTION_MONTHS);if(!Number.isInteger(months)||months<1)return;const now=new Date(),cutoff=month_(new Date(now.getFullYear(),now.getMonth()-months,1));objects_('FORMS').filter(f=>f.month<cutoff).forEach(f=>{const form=FormApp.openById(f.form_id);if(form.getResponses().length)form.deleteAllResponses();});const kept=objects_('RESPONSES').filter(r=>r.month>=cutoff);write_('RESPONSES',kept);const used=new Set(kept.map(r=>r.member_id));write_('MEMBERS',objects_('MEMBERS').filter(m=>used.has(m.member_id)));}
function publicData_(month){assertMonth_(month);const cfg=config_();if(cfg.TEST_MODE==='TRUE'||!productionReady_(cfg))return {schemaVersion:1,month,updatedAt:now_(),survey:{status:'unavailable',url:''},events:[]};const form=objects_('FORMS').find(f=>f.month===month&&f.status!=='superseded');const events=objects_('EVENTS').filter(e=>String(e.date).startsWith(month)&&['confirmed','scheduled','review_required','forecast','cancelled'].includes(e.status)).map(e=>({id:String(e.event_id),date:String(e.date),type:String(e.type),status:String(e.status),startTime:String(e.start_time||''),endTime:String(e.end_time||''),venue:String(e.venue||''),capacity:Number(e.capacity)>0?Number(e.capacity):null,attendance:{confirmed:Number(e.yes_count)||0,tentative:Number(e.maybe_count)||0}}));return {schemaVersion:1,month,updatedAt:now_(),survey:{status:form?.status||'unavailable',url:form?.form_url||''},events};}
function doGet(e){let month=String(e?.parameter?.month||targetMonth_());try{const json=JSON.stringify(publicData_(month));const cb=String(e?.parameter?.callback||'');if(cb&&!/^atlantisScheduleCallback_[A-Za-z0-9_]+$/.test(cb))throw Error('Invalid callback');return ContentService.createTextOutput(cb?cb+'('+json+');':json).setMimeType(cb?ContentService.MimeType.JAVASCRIPT:ContentService.MimeType.JSON);}catch{return ContentService.createTextOutput(JSON.stringify({schemaVersion:1,error:'Invalid request'})).setMimeType(ContentService.MimeType.JSON);}}
function runAllTests(){const cfg=config_();if(cfg.TEST_MODE!=='TRUE')throw Error('Enable TEST_MODE before tests');const month='2027-01',slots=candidateSlots_(month),days=slots.filter(s=>s.category==='DAY'),fnm=slots.filter(s=>s.category==='FNM');if(!days.length||!fnm.length)throw Error('Candidate generation failed');if(checkLineQuota().allowed)throw Error('Test mode quota guard failed');const data=publicData_(month);if(data.events.length||data.survey.url)throw Error('Test mode public guard failed');return {passed:true,dayCandidates:days.length,fnmCandidates:fnm.length,delivery:'blocked',publicData:'blocked'};}

