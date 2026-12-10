import {scheduleApiUrl} from './schedule-config.mjs';
const $=id=>document.getElementById(id);
const TYPES={tournament:'大会',casual:'交流会',fnm:'FNM参加見込み'};
const STATES={confirmed:'開催確定',scheduled:'開催予定',review_required:'人数不足・確認中',forecast:'参加見込み',cancelled:'中止'};
const CACHE='atlantis.schedule.v1.';
let currentMonth='';
export function validSchedule(data,month){
 if(!data||data.schemaVersion!==1||data.month!==month||!Array.isArray(data.events)||!data.survey)return false;
 return data.events.every(e=>Object.keys(e).every(k=>['id','date','type','status','startTime','endTime','venue','attendance'].includes(k))&&Object.keys(e.attendance||{}).every(k=>['confirmed','tentative'].includes(k))&&/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&e.date.startsWith(month)&&TYPES[e.type]&&STATES[e.status]&&Number.isInteger(e.attendance?.confirmed)&&e.attendance.confirmed>=0&&Number.isInteger(e.attendance?.tentative)&&e.attendance.tentative>=0);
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
function render(month,data,stale=false){
 const status=$('schedule-status'),list=$('schedule-list'),form=$('schedule-survey');
 if(!data){status.textContent=scheduleApiUrl?'開催予定を読み込めませんでした。':'参加予定システムは準備中です。';list.replaceChildren();form.hidden=true;return;}
 const updated=String(data.updatedAt||'').replace('T',' ').slice(0,16);
 status.textContent=(stale?'前回取得した情報です。 ':'')+(updated?'最終更新 '+updated+'（日本時間）':'');
 form.hidden=!(data.survey.status==='open'&&/^https:\/\/docs\.google\.com\/forms\//.test(data.survey.url));if(!form.hidden)form.href=data.survey.url;
 list.replaceChildren();
 if(!data.events.length){const p=document.createElement('p');p.textContent='公開された開催予定はまだありません。';list.append(p);return;}
 data.events.sort((a,b)=>a.date.localeCompare(b.date)||a.type.localeCompare(b.type)).forEach(e=>{
  const card=document.createElement('article');card.className='schedule-card';
  const heading=document.createElement('h3');heading.textContent=e.date+' '+TYPES[e.type];card.append(heading);
  const state=document.createElement('p');state.className='schedule-state';state.textContent=STATES[e.status];card.append(state);
  const count=document.createElement('p');count.textContent='参加可能 '+e.attendance.confirmed+'名 ／ 調整中 '+e.attendance.tentative+'名';card.append(count);
  if(e.startTime||e.endTime){const time=document.createElement('p');time.textContent='時間 '+(e.startTime||'未定')+'〜'+(e.endTime||'未定');card.append(time);}
  if(e.venue){const venue=document.createElement('p');venue.textContent='会場 '+e.venue;card.append(venue);}list.append(card);
 });
}
export async function loadSchedule(month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return;
 currentMonth=month;$('schedule-month').textContent=month.replace('-',' / ');const cached=scheduleApiUrl?read(month):null;render(month,cached,!!cached);
 if(!scheduleApiUrl)return;
 try{const data=await jsonp(month);if(!validSchedule(data,month))throw Error('Invalid schedule');save(month,data);if(currentMonth===month)render(month,data);}catch{if(currentMonth===month)render(month,cached,!!cached);}
}
export function initSchedule(){
 const now=new Date(),tokyo=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit'}).format(now).slice(0,7);
 let month=tokyo;
 const move=step=>{const [y,m]=month.split('-').map(Number),d=new Date(Date.UTC(y,m-1+step,1));month=d.toISOString().slice(0,7);loadSchedule(month);};
 $('schedule-prev').addEventListener('click',()=>move(-1));$('schedule-next').addEventListener('click',()=>move(1));loadSchedule(month);
}
