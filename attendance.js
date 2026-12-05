/* 日付別の出欠申告。従来の週単位Aを残し、新しい分附には日付キーを使用する。 */
var attendanceData={assignments:{},reports:{}},attendanceLoaded=false,attendanceBusy=false,attendanceLoading=false;
var attendanceDate='',attendanceView='form',attendanceForm=null,attendanceNotice='',attendanceFormDirty=false,attendanceLastRead=0;
var attendanceCapacity=0;
var ATTENDANCE_SEED=[
  [2,3,['鈴木','濱野','久田','藤本','松本']],[2,4,['服部','藤田','柳澤','油谷','平井','藤井','松野']],
  [1,3,['荒川','岡田','川北','長谷川','東','山本','米虫','高島','徳久','豊岡','若井']],
  [1,4,['今村','祐成','佐野','美藤','上村','川畑','近藤','舟橋']]
];
var ATTENDANCE_STATUS={present:'参加（通常・追加参加）',absent:'欠席',late:'遅刻',early:'早退',late_early:'遅刻・早退',moved:'別日に振替'};
function attendanceKey(name){return 'm'+Array.from(new TextEncoder().encode(name)).map(function(x){return x.toString(16).padStart(2,'0');}).join('');}
function attendanceValidDate(date){if(!/^\d{4}-\d{2}-\d{2}$/.test(date||''))return false;var d=new Date(date+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===date;}
function attendanceSchedule(date){if(!attendanceValidDate(date))return null;var day=new Date(date+'T00:00:00Z').getUTCDay();return day===3||day===4?{day:day,start:'16:15',end:'19:15'}:day===6?{day:day,start:'09:00',end:'12:00'}:null;}
function attendanceArray(value){if(Array.isArray(value))return value.filter(function(x){return x!=null;});return value&&typeof value==='object'?Object.keys(value).sort(function(a,b){return +a-+b;}).map(function(k){return value[k];}).filter(function(x){return x!=null;}):[];}
function attendanceSeedDays(name,names,meta){
  var days=[];ATTENDANCE_SEED.forEach(function(row){row[2].forEach(function(surname){
    var matches=names.filter(function(n){return n===surname;});
    if(!matches.length){matches=names.filter(function(n){return n.replace(/\s/g,'').indexOf(surname)===0&&+(meta[n]||{}).year===row[0];});}
    if(matches.length===1&&matches[0]===name&&days.indexOf(row[1])<0)days.push(row[1]);
  });});return days;
}
function attendanceDays(name,data,names,meta){var saved=(data.assignments||{})[attendanceKey(name)];return saved&&saved.name===name?attendanceArray(saved.days):attendanceSeedDays(name,names,meta);}
function attendanceReport(data,date,name){return ((data.reports||{})[date]||{})[attendanceKey(name)]||null;}
function attendanceRoster(data,date,names,meta){
  var schedule=attendanceSchedule(date);return names.map(function(name){
    var assigned=!!schedule&&((schedule.day===6?+(meta[name]||{}).year!==3:attendanceDays(name,data,names,meta).indexOf(schedule.day)>=0));
    var report=attendanceReport(data,date,name),status=report?report.status:assigned?'present':'unscheduled';
    var attending=['present','early','late','late_early'].indexOf(status)>=0;
    var waiting=(status==='late'||status==='late_early')&&!(report&&report.arrivedAt);
    var departed=!!(report&&report.departedAt);
    return {name:name,assigned:assigned,report:report,status:status,planned:attending,ready:attending&&!waiting&&!departed,waiting:waiting,departed:departed,extra:attending&&!assigned};
  });
}
function attendanceGroups(count,capacity){
  if(!Number.isInteger(capacity)||capacity<1||capacity>10)throw Error('1立の上限人数は1〜10人で設定してください。');
  if(count<1)throw Error('参加できる出席者がいません。');
  var groups=Math.ceil(count/capacity),base=Math.floor(count/groups),extra=count%groups;
  return Array.from({length:groups},function(_,i){return base+(i<extra?1:0);});
}
function attendanceFail(message){throw Error(message);}
function attendanceTimeValid(time,schedule){return /^([01]\d|2[0-3]):[0-5]\d$/.test(time||'')&&time>=schedule.start&&time<=schedule.end;}
function attendanceSavePlan(root,name,date,form,cancel){
  if(!name||attendanceArray(root.M).indexOf(name)<0)attendanceFail('マイページで本人としてログインしてください。');
  var schedule=attendanceSchedule(date);if(!schedule)attendanceFail('水・木・土の正規練の日付を選択してください。');
  var data=root.dailyAttendance=root.dailyAttendance||{assignments:{},reports:{}},reports=data.reports=data.reports||{},key=attendanceKey(name);
  var old=attendanceReport(data,date,name),target=form.toDate,linkedSource=old&&old.fromDate&&attendanceReport(data,old.fromDate,name);
  if(!cancel){
    if(!Object.prototype.hasOwnProperty.call(ATTENDANCE_STATUS,form.status))attendanceFail('報告の種類を選択してください。');
    if((form.reason||'').length>500)attendanceFail('理由は500文字以内で入力してください。');
    if(form.status==='late'||form.status==='late_early')if(!attendanceTimeValid(form.arrival,schedule)||form.arrival>=schedule.end)attendanceFail('到着予定時刻を練習時間内で入力してください。');
    if(form.status==='early'||form.status==='late_early')if(!attendanceTimeValid(form.departure,schedule)||form.departure<=schedule.start)attendanceFail('退出予定時刻を練習時間内で入力してください。');
    if(form.status==='late_early'&&form.arrival>=form.departure)attendanceFail('退出予定は到着予定より後にしてください。');
    if(form.status==='moved'){
      if(old&&old.fromDate)attendanceFail('振替先を変更する場合は、振替元の日付から申告してください。');
      if(target===date||!attendanceSchedule(target))attendanceFail('振替先には別の水・木・土を選択してください。');
      var previousTarget=attendanceReport(data,target,name);
      if(previousTarget&&!(old&&previousTarget.fromDate===date&&previousTarget.linkId===old.linkId))attendanceFail('振替先には別の申告があります。先に内容を確認してください。');
      var targetSchedule=attendanceSchedule(target);
      if(form.arrival&&(!attendanceTimeValid(form.arrival,targetSchedule)||form.arrival>=targetSchedule.end))attendanceFail('振替先の到着予定を練習時間内で入力してください。');
      if(form.departure&&(!attendanceTimeValid(form.departure,targetSchedule)||form.departure<=targetSchedule.start))attendanceFail('振替先の退出予定を練習時間内で入力してください。');
      if(form.arrival&&form.departure&&form.arrival>=form.departure)attendanceFail('退出予定は到着予定より後にしてください。');
    }
  }
  function erase(d){if(reports[d])delete reports[d][key];}
  if(old&&old.toDate){var counterpart=attendanceReport(data,old.toDate,name);if(counterpart&&counterpart.fromDate===date&&counterpart.linkId===old.linkId)erase(old.toDate);}
  if(cancel){if(linkedSource&&linkedSource.toDate===date&&linkedSource.linkId===old.linkId)erase(old.fromDate);erase(date);return root;}
  var record={name:name,status:form.status,reason:(form.reason||'').trim(),updatedAt:Date.now()};
  if(old&&old.fromDate&&linkedSource&&linkedSource.linkId===old.linkId){record.fromDate=old.fromDate;record.linkId=old.linkId;}
  if(form.status==='late'||form.status==='late_early')record.arrival=form.arrival;
  if(form.status==='early'||form.status==='late_early')record.departure=form.departure;
  if(old&&old.arrivedAt&&['late','late_early'].indexOf(record.status)>=0)record.arrivedAt=old.arrivedAt;
  if(old&&old.departedAt)record.departedAt=old.departedAt;
  if(form.status==='moved'){
    record.toDate=target;record.linkId='move-'+Date.now()+'-'+Math.random().toString(36).slice(2);
    var status=form.arrival?(form.departure?'late_early':'late'):form.departure?'early':'present';
    var destination={name:name,status:status,reason:record.reason,fromDate:date,linkId:record.linkId,updatedAt:record.updatedAt};
    if(form.arrival)destination.arrival=form.arrival;if(form.departure)destination.departure=form.departure;
    (reports[target]=reports[target]||{})[key]=destination;
  }
  (reports[date]=reports[date]||{})[key]=record;return root;
}
function attendanceRequest(path,options){
  options=options||{};var controller=new AbortController(),timer=setTimeout(function(){controller.abort();},25000);
  return dbFetch(DB+(path?'/'+path:''),Object.assign({},options,{signal:controller.signal})).finally(function(){clearTimeout(timer);});
}
async function attendanceTransaction(change){
  for(var attempt=0;attempt<5;attempt++){
    var r=await attendanceRequest('dailyAttendance',{headers:{'X-Firebase-ETag':'true'}});if(!r.ok)throw Error('最新データを取得できませんでした。');
    var data=await r.json(),tag=r.headers.get('ETag');if(!tag)throw Error('同期状態を確認できません。');
    var root=change({M:M.slice(),dailyAttendance:data||{assignments:{},reports:{}}});
    var result=await attendanceRequest('dailyAttendance',{method:'PUT',headers:{'Content-Type':'application/json','if-match':tag},body:JSON.stringify(root.dailyAttendance)});
    if(result.status===412)continue;if(!result.ok)throw Error('保存できませんでした。更新して申告内容を確認してください。');
    attendanceData=await result.json()||{assignments:{},reports:{}};attendanceLoaded=true;attendanceLastRead=Date.now();return;
  }throw Error('他の端末で更新中です。少し待ってからもう一度お試しください。');
}
function attendanceSetForm(){var report=attendanceReport(attendanceData,attendanceDate,myMb)||{};attendanceForm={status:report.status||'present',arrival:report.arrival||'',departure:report.departure||'',toDate:report.toDate||'',reason:report.reason||''};attendanceFormDirty=false;}
async function attendanceLoad(){
  if(attendanceLoading)return false;attendanceLoading=true;
  try{var r=await attendanceRequest('dailyAttendance');if(!r.ok)throw Error('出欠データを取得できませんでした。');attendanceData=await r.json()||{assignments:{},reports:{}};attendanceLoaded=true;attendanceLastRead=Date.now();return true;}
  catch(e){attendanceLoaded=false;attendanceNotice=e.name==='AbortError'?'通信がタイムアウトしました。更新してください。':e.message;return false;}finally{attendanceLoading=false;}
}
async function attendanceOpen(){if(attendanceBusy)return;attendanceDate=attendanceDate||todayStr();attendanceView='form';attendanceForm=null;attendanceNotice='';feedbackView='attendance';paint();await attendanceLoad();attendanceSetForm();if(tab==='other')paint();}
async function attendanceRefresh(){if(attendanceBusy||attendanceLoading)return;attendanceNotice='';await attendanceLoad();if(!attendanceFormDirty)attendanceSetForm();if(tab==='other')paint();}
async function attendanceSave(cancel){
  if(attendanceBusy||!attendanceForm)return;var name=myMb,date=attendanceDate,form=Object.assign({},attendanceForm);
  if(cancel&&!confirm('この申告を取り消し、基本の参加予定に戻しますか？ 振替の申告は元の日と先の日の両方を取り消します。'))return;
  attendanceBusy=true;attendanceNotice='';paint();
  try{await attendanceTransaction(function(root){if(myMb!==name)attendanceFail('ログイン情報が変わりました。');return attendanceSavePlan(root,name,date,form,cancel);});attendanceSetForm();attendanceNotice=cancel?'申告を取り消しました。':'申告を保存しました。出席予定と立の候補に反映しました。';}
  catch(e){attendanceNotice=e.name==='AbortError'?'保存の応答を確認できません。更新して申告内容を確認してください。':e.message;}finally{attendanceBusy=false;paint();}
}
function attendanceApplyBun(date,mode){
  if(!attendanceLoaded)attendanceFail('出欠データを更新してから立を組んでください。');
  if(!attendanceSchedule(date))attendanceFail('水・木・土の正規練の日付を選択してください。');
  if(hasBunDraft()||bunStep==='input')attendanceFail('進行中の分附があります。記録または終了してから新しい立を組んでください。');
  var names=attendanceRoster(attendanceData,date,M,Meta).filter(function(row){return row.ready;}).map(function(row){return row.name;});
  var capacity=+(document.getElementById('attendance-capacity')||{}).value||attendanceCapacity||bunPerTate||4,groups=attendanceGroups(names.length,capacity);
  bunDate=date;bunD=date.slice(0,7);bunMode=mode||'normal';
  A[date]=names;bunOrder=getBunDefaultOrder().filter(function(name){return names.indexOf(name)>=0;});
  bunTateList=groups;bunTate=groups.length;bunPerTate=capacity;svA();
}
async function attendanceBuild(){
  if(attendanceBusy||attendanceLoading)return;attendanceBusy=true;attendanceNotice='';
  try{if(!await attendanceLoad())throw Error(attendanceNotice);attendanceApplyBun(attendanceDate);tab='input';bunStep='config';overlay='';}
  catch(e){attendanceNotice=e.message;}finally{attendanceBusy=false;paint();}
}
async function attendanceSaveAssignment(){
  if(!adminMode||attendanceBusy)return;var changes={};
  document.querySelectorAll('[data-attendance-assignment]').forEach(function(el){var name=el.getAttribute('data-attendance-assignment'),v=el.value;changes[attendanceKey(name)]={name:name,days:v==='both'?[3,4]:v==='3'?[3]:v==='4'?[4]:[]};});
  attendanceBusy=true;attendanceNotice='';paint();
  try{await attendanceTransaction(function(root){if(!adminMode)throw Error('管理者モードで操作してください。');var data=root.dailyAttendance=root.dailyAttendance||{};data.assignments=data.assignments||{};Object.keys(changes).forEach(function(k){if(attendanceArray(root.M).indexOf(changes[k].name)>=0)data.assignments[k]=changes[k];});return root;});attendanceNotice='基本の曜日割当を保存しました。';}
  catch(e){attendanceNotice=e.message;}finally{attendanceBusy=false;paint();}
}
function attendanceLabel(row){if(row.departed)return '退出済み';if(row.waiting)return '遅刻・到着待ち';if(row.report&&row.report.fromDate)return '振替参加';if(row.extra)return '追加参加';return row.status==='unscheduled'?'参加予定なし':row.status==='moved'?'別日に振替':ATTENDANCE_STATUS[row.status]||row.status;}
function tAttendance(){
  attendanceDate=attendanceDate||todayStr();var schedule=attendanceSchedule(attendanceDate),disabled=attendanceBusy||attendanceLoading;
  var roster=attendanceRoster(attendanceData,attendanceDate,membersSorted(),Meta),planned=roster.filter(function(x){return x.planned&&!x.departed;}),ready=roster.filter(function(x){return x.ready;}),waiting=roster.filter(function(x){return x.waiting&&!x.departed;});
  var html=feedbackHeading('出欠・参加申告')+'<div class="tb seg"><button class="t'+(attendanceView==='form'?' on':'')+'" data-attendance-view="form">自分の申告</button><button class="t'+(attendanceView==='roster'?' on':'')+'" data-attendance-view="roster">出席予定・立</button>'+(adminMode?'<button class="t'+(attendanceView==='settings'?' on':'')+'" data-attendance-view="settings">基本割当</button>':'')+'</div>';
  html+='<label for="attendance-date">対象日</label><input id="attendance-date" type="date" value="'+esc(attendanceDate)+'" '+(disabled?'disabled':'')+'><p style="font-size:12px;color:var(--sub)">'+(schedule?['日','月','火','水','木','金','土'][schedule.day]+'曜 '+schedule.start+'〜'+schedule.end:'正規練は水・木・土です。')+'</p>';
  if(attendanceNotice)html+='<p role="status" class="card" style="white-space:pre-wrap">'+esc(attendanceNotice)+'</p>';
  if(!attendanceLoaded)return html+'<div class="card">'+(attendanceLoading?'読み込み中…':'出欠情報を取得できません。接続を確認してください。')+'<button class="btn bh" id="attendance-refresh" '+(disabled?'disabled':'')+'>更新</button></div>';
  if(attendanceView==='settings'&&adminMode){
    html+='<div class="card"><h3 style="margin-top:0">基本の曜日割当</h3><p style="font-size:12px;color:var(--sub)">土曜は3回生を除いて出席予定です。3回生も参加申告をすれば立の候補に入ります。水・木は写真の割当を初期値にしています。名簿と一意に照合できない人は未設定なので確認してください。単発の別曜日参加は「自分の申告」で登録します。</p>';
    membersSorted().forEach(function(name){var days=attendanceDays(name,attendanceData,M,Meta),v=days.length===2?'both':days.length?''+days[0]:'';html+='<label>'+esc(name)+yb(name)+'<select data-attendance-assignment="'+esc(name)+'" '+(disabled?'disabled':'')+'>'+[['','未設定（土曜は3回生以外）'],['3','水曜'],['4','木曜'],['both','水曜・木曜']].map(function(o){return '<option value="'+o[0]+'"'+(v===o[0]?' selected':'')+'>'+o[1]+'</option>';}).join('')+'</select></label>';});
    return html+'<button class="btn prim" id="attendance-assignment-save" '+(disabled?'disabled':'')+'>割当を保存</button></div>';
  }
  if(attendanceView==='form'){
    if(!myMb)return html+'<div class="card">マイページで本人としてログインしてください。<button class="btn bh" data-tab="self">マイページへ</button></div>';
    if(!attendanceForm)return html+'<div class="emp">読み込み中…</div>';
    var form=attendanceForm,report=attendanceReport(attendanceData,attendanceDate,myMb),row=roster.find(function(x){return x.name===myMb;});
    html+='<div class="card"><strong>'+esc(myMb)+' さん</strong><p style="font-size:12px;color:var(--sub)">基本予定：'+(row&&row.assigned?'出席予定':'参加予定なし')+'。割当外の日も、参加を申告するとその日の立の候補に入ります。</p>';
    if(report&&report.fromDate)html+='<p>振替元：'+esc(report.fromDate)+'</p>';
    html+='<label for="attendance-status">報告の種類</label><select id="attendance-status" '+(disabled?'disabled':'')+'>'+Object.keys(ATTENDANCE_STATUS).map(function(k){return '<option value="'+k+'"'+(form.status===k?' selected':'')+'>'+ATTENDANCE_STATUS[k]+'</option>';}).join('')+'</select>';
    if(form.status==='moved')html+='<label for="attendance-to">振替先の日付</label><input id="attendance-to" type="date" value="'+esc(form.toDate)+'" '+(disabled?'disabled':'')+'><p style="font-size:11px;color:var(--sub)">元の日は不参加、先の日は参加として同時に登録します。以下の時刻は振替先の予定です（任意）。</p>';
    if(['late','late_early','moved'].indexOf(form.status)>=0)html+='<label for="attendance-arrival">到着予定'+(form.status==='moved'?'（遅刻する場合のみ）':'')+'</label><input id="attendance-arrival" type="time" value="'+esc(form.arrival)+'" '+(disabled?'disabled':'')+'>';
    if(['early','late_early','moved'].indexOf(form.status)>=0)html+='<label for="attendance-departure">退出予定'+(form.status==='moved'?'（早退する場合のみ）':'')+'</label><input id="attendance-departure" type="time" value="'+esc(form.departure)+'" '+(disabled?'disabled':'')+'>';
    html+='<label for="attendance-reason">理由・連絡事項（任意・500文字まで）</label><textarea id="attendance-reason" class="feedback-text" style="min-height:110px" maxlength="500" '+(disabled?'disabled':'')+'>'+esc(form.reason)+'</textarea><p style="font-size:11px;color:var(--sub)">申告内容は部員が出席予定一覧で確認できます。</p><button class="btn prim" id="attendance-save" '+(!schedule||disabled?'disabled':'')+'>申告を保存</button>';
    if(report)html+='<button class="btn bh" id="attendance-cancel" style="margin-top:10px" '+(disabled?'disabled':'')+'>申告を取り消す</button>';
    if(row&&row.waiting)html+='<p style="font-size:12px">到着後は「途中加入申請」で進行中の分附に参加してください。</p><button class="btn bh" data-late-join-open="1">途中加入申請へ</button>';
    return html+'</div>';
  }
  html+='<div class="card"><strong>出席予定 '+planned.length+'名</strong> ／ 開始時の立 '+ready.length+'名 ／ 遅刻待ち '+waiting.length+'名<p style="font-size:11px;color:var(--sub)">立順は前週の合計的中率が高い人から1の立、2の立…の順に編成します。未申告者は割当日・土曜の出席予定として集計します（土曜の3回生は除外）。遅刻者は到着後に途中加入します。進行中の分附は申告だけで並べ替えません。</p><label for="attendance-capacity">1立の上限人数</label><select id="attendance-capacity">'+Array.from({length:10},function(_,i){var n=i+1;return '<option value="'+n+'"'+(n===(attendanceCapacity||bunPerTate||4)?' selected':'')+'>'+n+'人</option>';}).join('')+'</select><button class="btn prim" id="attendance-build" '+(!schedule||disabled?'disabled':'')+'>出席予定から立を自動編成</button><button class="btn bh" id="attendance-refresh" style="margin-top:10px" '+(disabled?'disabled':'')+'>最新の申告を取得</button></div>';
  roster.forEach(function(row){var r=row.report||{},color=row.ready?'var(--good)':row.waiting?'var(--warn)':'var(--sub)';html+='<article class="card mb10" style="margin-top:8px"><div class="row"><strong class="grow">'+esc(row.name)+yb(row.name)+'</strong><span style="font-size:12px;color:'+color+'">'+esc(attendanceLabel(row))+'</span></div><div style="font-size:12px;color:var(--sub)">'+(r.arrival?'到着 '+esc(r.arrival)+'　':'')+(r.departure?'退出 '+esc(r.departure)+'　':'')+(r.fromDate?'振替元 '+esc(r.fromDate):'')+(r.toDate?'振替先 '+esc(r.toDate):'')+'</div>'+(r.reason?'<div style="font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:6px">'+esc(r.reason)+'</div>':'')+'</article>';});return html;
}
CLICK_ID['attendance-refresh']=attendanceRefresh;CLICK_ID['attendance-save']=function(){attendanceSave(false);};CLICK_ID['attendance-cancel']=function(){attendanceSave(true);};CLICK_ID['attendance-build']=attendanceBuild;CLICK_ID['attendance-assignment-save']=attendanceSaveAssignment;
CLICK_ATTR.push(['data-attendance-open',attendanceOpen]);
CLICK_ATTR.push(['data-attendance-view',function(el){if(attendanceBusy||attendanceLoading)return;attendanceView=el.getAttribute('data-attendance-view');paint();}]);
CHANGE_ID['attendance-date']=async function(el){if(attendanceBusy)return;attendanceDate=el.value;attendanceForm=null;attendanceNotice='';paint();await attendanceLoad();attendanceSetForm();paint();};
CHANGE_ID['attendance-status']=function(el){if(!attendanceForm)return;attendanceForm.status=el.value;attendanceFormDirty=true;paint();};
CHANGE_ID['attendance-capacity']=function(el){attendanceCapacity=+el.value;};
[['attendance-to','toDate'],['attendance-arrival','arrival'],['attendance-departure','departure'],['attendance-reason','reason']].forEach(function(pair){var handler=function(el){if(attendanceForm){attendanceForm[pair[1]]=el.value;attendanceFormDirty=true;}};INPUT_ID[pair[0]]=handler;CHANGE_ID[pair[0]]=handler;});
var attendanceOldNext=CLICK_ID['btn-bun-next-att'];
CLICK_ID['btn-bun-next-att']=async function(){
  if(!bunDate||!bunMode)return;if(isLeagueMode(bunMode)||!attendanceSchedule(bunDate)){attendanceOldNext();return;}
  if(attendanceBusy||attendanceLoading)return;attendanceBusy=true;
  try{if(!await attendanceLoad())throw Error(attendanceNotice);attendanceApplyBun(bunDate,bunMode);bunStep='att';}
  catch(e){fl(e.message,true);}finally{attendanceBusy=false;paint();}
};
CLICK_ID['btn-bun-next-cfg']=function(){
  try{var n=getBunMembers().length;bunTateList=attendanceGroups(n,bunPerTate||4);bunTate=bunTateList.length;bunStep='config';paint();}catch(e){fl(e.message,true);}
};
CLICK_ID['attendance-regroup']=function(){try{bunTateList=attendanceGroups(getBunMembers().length,bunPerTate||4);bunTate=bunTateList.length;paint();}catch(e){fl(e.message,true);}};
setInterval(function(){if(tab==='other'&&feedbackView==='attendance'&&attendanceView==='roster'&&!attendanceBusy&&!attendanceLoading)attendanceRefresh();},30000);
