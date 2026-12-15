import {scheduleApiUrl} from './schedule-config.mjs';
const $=id=>document.getElementById(id);
const TYPES={tournament:'大会',casual:'交流会',fnm:'FNM'};
const STATES={confirmed:'開催決定',scheduled:'交流会候補',review_required:'人数不足・確認中',forecast:'遭遇予報',cancelled:'中止'};
const WEEKDAYS=['日','月','火','水','木','金','土'];
export function dateLabel(date){const day=new Date(date+'T12:00:00+09:00');return Number(date.slice(5,7))+'月'+Number(date.slice(8,10))+'日（'+WEEKDAYS[day.getUTCDay()]+'）';}
const CACHE='atlantis.schedule.v1.';
let currentMonth='';
export function validSchedule(data,month){
 if(!data||data.schemaVersion!==1||data.month!==month||!Array.isArray(data.events)||!data.survey)return false;
 return data.events.every(e=>Object.keys(e).every(k=>['id','date','type','status','startTime','endTime','venue','capacity','attendance'].includes(k))&&(e.capacity==null||(Number.isInteger(e.capacity)&&e.capacity>0))&&Object.keys(e.attendance||{}).every(k=>['confirmed','tentative'].includes(k))&&/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&e.date.startsWith(month)&&TYPES[e.type]&&STATES[e.status]&&Number.isInteger(e.attendance?.confirmed)&&e.attendance.confirmed>=0&&Number.isInteger(e.attendance?.tentative)&&e.attendance.tentative>=0);
}
function read(month){try{const d=JSON.parse(localStorage.getItem(CACHE+month));return validSchedule(d,month)?d:null;}catch{return null;}}
function save(month,data){try{localStorage.setItem(CACHE+month,JSON.stringify(data));}catch{}}
function jsonp(month){return new Promise((resolve,reject)=>{
 const callback='atlantisScheduleCallback_'+Math.random().toString(36).slice(2),script=document.createElement('script');let done=false;
 const finish=(err,data)=>{if(done)return;done=true;clearTimeout(timer);delete window[callback];script.remove();err?reject(err):resolve(data);};
 const timer=setTimeout(()=>finish(new Error('schedule timeout')),12000);
 window[callback]=data=>finish(null,data);
 script.onerror=()=>finish(new Error('schedule unavailable'));
 const url=new URL(scheduleApiUrl);url.searchParams.set('month',month);url.searchParams.set('callback',callback);script.src=url.toString();document.head.append(script);
 });}
export function groupScheduleWeeks(events){
 const weeks=new Map();
 for(const event of [...events].sort((a,b)=>a.date.localeCompare(b.date)||a.type.localeCompare(b.type))){
  const date=new Date(event.date+'T00:00:00Z');
  const weekday=date.getUTCDay();
  const offset=(weekday+2)%7;
  date.setUTCDate(date.getUTCDate()-offset);
  const friday=date.toISOString().slice(0,10);
  if(!weeks.has(friday))weeks.set(friday,[[],[],[],[]]);
  weeks.get(friday)[Math.min(offset,3)].push(event);
 }
 return [...weeks.values()];
}

function render(month,data,stale=false,loading=false){
 const status=$('schedule-status'),list=$('schedule-list');
 if(!data){status.textContent=loading?'遭遇予報を読み込んでいます。':scheduleApiUrl?'遭遇予報を読み込めませんでした。':'遭遇予報は準備中です。';list.replaceChildren();return;}
 const updated=String(data.updatedAt||'').replace('T',' ').slice(0,16);
 status.textContent=(stale?'前回取得した情報です。 ':'')+(updated?'最終更新 '+updated+'（日本時間）':'');
 list.replaceChildren();
 if(!data.events.length){const p=document.createElement('p');p.textContent='この月の遭遇情報はまだありません。';list.append(p);return;}
 const header=document.createElement('div');
 header.className='schedule-week schedule-week-header';
 for(const label of ['金','土','日','祝日・その他']){
  const heading=document.createElement('span');heading.textContent=label;header.append(heading);
 }
 list.append(header);
 for(const week of groupScheduleWeeks(data.events)){
  const row=document.createElement('div');row.className='schedule-week';
  for(const [index,events] of week.entries()){
   const column=document.createElement('div');column.className='schedule-day';
   if(index===3){
    column.classList.add('schedule-day-other');
    if(events.length){
     const label=document.createElement('div');label.className='schedule-other-label';
     label.textContent='祝日・その他';column.append(label);
    }
   }
   for(const event of events)column.append(renderScheduleCard(event));
   row.append(column);
  }
  list.append(row);
 }
}
function renderScheduleCard(e){
  const card=document.createElement('article');card.className='schedule-card';
  const heading=document.createElement('h3');
  const date=document.createElement('time');date.dateTime=e.date;
  const label=dateLabel(e.date);
  const weekdayStart=label.indexOf('（');
  date.textContent=label.slice(0,weekdayStart);
  const weekday=document.createElement('span');weekday.className='schedule-card-weekday';weekday.textContent=label.slice(weekdayStart);
  date.append(weekday);
  const type=document.createElement('span');type.className='schedule-card-type';type.textContent=TYPES[e.type];
  heading.append(date,' ',type);card.append(heading);
  const state=document.createElement('p');state.className='schedule-state';const count=e.attendance.confirmed;
  state.textContent=e.status==='forecast'
   ? (count===0?'気配なし':count===1?'目撃情報あり':count<4?'遭遇の可能性あり':count<8?'遭遇注意報':'遭遇警報')
   : STATES[e.status];card.append(state);
  if(e.capacity){const capacity=document.createElement('p');capacity.textContent='定員 '+e.capacity+'人';card.append(capacity);}
  const attendance=document.createElement('p');attendance.className='schedule-attendance';
  for(const [label,total] of [['やる気',count],['行けたら',e.attendance.tentative]]){
   const entry=document.createElement('span');
   const number=document.createElement('strong');number.textContent=total+'人';
   entry.append(label+' ',number);attendance.append(entry);
  }
  card.append(attendance);
  const time=document.createElement('p');time.className='schedule-card-detail';
  time.textContent=e.startTime||e.endTime?(e.startTime||'')+'〜'+(e.endTime||''):'時間未定';
  card.append(time);
  if(e.venue){const venue=document.createElement('p');venue.className='schedule-card-detail';venue.textContent=e.venue;card.append(venue);}
 return card;
}
export function surveyMonth(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit'}).formatToParts(now);
 const year=Number(parts.find(p=>p.type==='year').value),month=Number(parts.find(p=>p.type==='month').value);
 return new Date(Date.UTC(year,month,1)).toISOString().slice(0,7);
}
function renderSurvey(id,month,data,stale=false){
 const link=$(id),status=$(id+'-status'),survey=data?.survey;
 if(!link||!status)return;
 const open=!stale&&survey?.status==='open'&&/^https:\/\/docs\.google\.com\/forms\//.test(survey.url);
 link.href=open?survey.url:'#'+id+'-status';
 if(open){link.target='_blank';link.rel='noopener noreferrer';}else{link.removeAttribute('target');link.removeAttribute('rel');}
 link.dataset.available=String(open);
 const label=month.slice(0,4)+'年'+Number(month.slice(5))+'月分';
 status.textContent=label+(open?'の回答を受付中です。':stale?'の受付状況を確認できません。':survey?.status==='closed'?'の回答受付は終了しました。':'の回答フォームは準備中です。');
}
async function loadSurvey(id,month){
 if(!scheduleApiUrl){renderSurvey(id,month,null);return;}
 try{const data=await jsonp(month);if(!validSchedule(data,month))throw Error('Invalid survey');save(month,data);renderSurvey(id,month,data);}catch{renderSurvey(id,month,null,true);}
}
export async function loadSchedule(month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return;
 currentMonth=month;$('schedule-month').textContent=month.replace('-',' / ');const cached=scheduleApiUrl?read(month):null;render(month,cached,!!cached,!!scheduleApiUrl);
 if(!scheduleApiUrl)return;
 try{const data=await jsonp(month);if(!validSchedule(data,month))throw Error('Invalid schedule');save(month,data);if(currentMonth===month)render(month,data);}catch{if(currentMonth===month)render(month,cached,!!cached);}
}
export function initSchedule(){
 const now=new Date(),tokyo=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit'}).format(now).slice(0,7);
 let month=tokyo;
 const move=step=>{const [y,m]=month.split('-').map(Number),d=new Date(Date.UTC(y,m-1+step,1));month=d.toISOString().slice(0,7);loadSchedule(month);};
 for(const [id,surveyTarget] of [['schedule-survey-current',tokyo],['schedule-survey',surveyMonth(now)]]){
  $(id)?.addEventListener('click',event=>{if($(id).dataset.available!=='true'){event.preventDefault();loadSurvey(id,surveyTarget);}});
  if($(id))loadSurvey(id,surveyTarget);
 }
 $('schedule-prev').addEventListener('click',()=>move(-1));$('schedule-next').addEventListener('click',()=>move(1));loadSchedule(month);
}

