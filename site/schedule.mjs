import {scheduleApiUrl} from './schedule-config.mjs';
const $=id=>document.getElementById(id);
export function validSurvey(data,month){
 return data?.schemaVersion===1&&data.month===month&&['open','closed','unavailable'].includes(data.survey?.status)&&typeof data.survey.url==='string';
}

function jsonp(month){return new Promise((resolve,reject)=>{
 const callback='atlantisScheduleCallback_'+Math.random().toString(36).slice(2),script=document.createElement('script');let done=false;
 const finish=(err,data)=>{if(done)return;done=true;clearTimeout(timer);delete window[callback];script.remove();err?reject(err):resolve(data);};
 const timer=setTimeout(()=>finish(new Error('schedule timeout')),12000);
 window[callback]=data=>finish(null,data);
 script.onerror=()=>finish(new Error('schedule unavailable'));
 const url=new URL(scheduleApiUrl);url.searchParams.set('month',month);url.searchParams.set('callback',callback);script.src=url.toString();document.head.append(script);
 });}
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
 try{const data=await jsonp(month);if(!validSurvey(data,month))throw Error('Invalid survey');renderSurvey(id,month,data);}catch{renderSurvey(id,month,null,true);}
}
export function initSchedule(){
 const now=new Date(),tokyo=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit'}).format(now).slice(0,7);
 for(const [id,surveyTarget] of [['schedule-survey-current',tokyo],['schedule-survey',surveyMonth(now)]]){
  $(id)?.addEventListener('click',event=>{if($(id).dataset.available!=='true'){event.preventDefault();loadSurvey(id,surveyTarget);}});
  if($(id))loadSurvey(id,surveyTarget);
 }
}

