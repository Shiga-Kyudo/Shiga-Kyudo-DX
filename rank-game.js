/* 部内の遊び用ランク戦。成績S/SPとは独立した専用ノードだけを更新する。 */
var rankData={players:{},games:{}},rankBusy=false,rankNotice='',rankSelected={},rankMode='4',rankInputs={},rankRead=0,rankNameDraft=null,rankFix=null,rankResultId='',rankStream=null,rankStreamTimer=null;
var RANK_MODES={'ishizume':'射詰','2':'2本競射','4':'四矢','8':'8射','20':'20射'};
function rankKey(name){return attendanceKey(name);}
function rankCopy(x){return JSON.parse(JSON.stringify(x));}
function rankFail(message){throw Error(message);}
function rankHasProfile(data,name){var p=(data.profiles||{})[rankKey(name)];return !!(p&&typeof p.displayName==='string'&&p.displayName.trim());}
function rankDisplay(name){var p=(rankData.profiles||{})[rankKey(name)];return p&&p.displayName?p.displayName:'未設定';}
function rankPoints(data,name){var p=(data.players||{})[rankKey(name)];return p?p.points:1000;}
function rankOpenGames(data){return Object.values(data.games||{}).filter(function(g){return g.state!=='done'&&g.state!=='cancelled';});}
function rankMine(data,name){return rankOpenGames(data).find(function(g){return g.names.indexOf(name)>=0;});}
/* 2本競射は同中グループごとに追加競射。固定射数は同順位で終了。 */
function rankStanding(game){
  if(game.kind==='team')return rankTeamStanding(game);
  var groups=[game.names.slice()],rounds=game.rounds||[],mode=game.mode;
  for(var ri=0;ri<rounds.length;ri++){
    var round=rounds[ri],next=[];
    groups.forEach(function(group){
      if(group.length===1){next.push(group);return;}
      var values=group.map(function(n){var v=round[rankKey(n)];if(!Number.isInteger(v)||v<0||v>(mode==='ishizume'?1:+mode))rankFail('的中数を確認してください。');return v;});
      var uniq=Array.from(new Set(values)).sort(function(a,b){return b-a;});
      uniq.forEach(function(v){next.push(group.filter(function(n,i){return values[i]===v;}));});
    });
    groups=next;
    if(mode==='ishizume'){
      // 射詰はその時点の最上位グループだけが引き続ける。全員外れも同じグループのまま。
      if(groups[0].length===1&&ri<rounds.length-1)rankFail('決着後の入力があります。');
      for(var j=ri+1;j<rounds.length;j++){
        var top=groups[0],r=rounds[j],hits=top.filter(function(n){var v=r[rankKey(n)];if(v!==0&&v!==1)rankFail('射詰は0か1で入力してください。');return v===1;});
        if(hits.length&&hits.length<top.length){groups.splice(0,1,hits,top.filter(function(n){return hits.indexOf(n)<0;}));}
        if(groups[0].length===1&&j<rounds.length-1)rankFail('決着後の入力があります。');
      }
      break;
    }
    if(mode!=='2'&&rounds.length>1)rankFail('指定射数の試合は1回分で確定します。');
  }
  var finished=rounds.length>0&&(mode==='ishizume'?groups[0].length===1:mode==='2'?groups.every(function(g){return g.length===1;}):true);
  var active=finished?[]:mode==='ishizume'?groups[0]:groups.filter(function(g){return g.length>1;}).flat();
  return {groups:groups,finished:finished,active:active};
}
/* 各組合せをN-1で割る。0下限は各組合せで移転額を制限し、総ポイントを保存する。 */
function rankSettlement(game){
  var standing=rankStanding(game);if(!standing.finished)rankFail('まだ決着していません。');
  var names=game.names,n=names.length,points=game.start,after={};names.forEach(function(name){after[rankKey(name)]=points[rankKey(name)];});
  var place={};standing.groups.forEach(function(group,i){group.forEach(function(name){place[name]=i;});});
  var transfers=[];
  for(var i=0;i<n;i++)for(var j=i+1;j<n;j++){
    var a=names[i],b=names[j],ka=rankKey(a),kb=rankKey(b),pa=points[ka],pb=points[kb],divisor=n-1;
    if(game.kind==='team'){var ta=game.teams.find(function(t){return t.indexOf(a)>=0;}),tb=game.teams.find(function(t){return t.indexOf(b)>=0;});if(ta===tb)continue;pa=ta.reduce(function(s,x){return s+points[rankKey(x)];},0)/ta.length;pb=tb.reduce(function(s,x){return s+points[rankKey(x)];},0)/tb.length;divisor=(game.teams.length-1)*Math.max(ta.length,tb.length);}
    var expected=1/(1+Math.pow(10,(pb-pa)/400));
    var result=place[a]===place[b]?0.5:place[a]<place[b]?1:0,amount=Math.round(80*(result-expected)/divisor);
    if(amount)transfers.push({from:amount>0?kb:ka,to:amount>0?ka:kb,amount:Math.abs(amount)});
  }
  // 下限付近でも、受け取る予定の点に依存せず開始時の残高内で支払えるよう按分。
  names.forEach(function(name){var key=rankKey(name),out=transfers.filter(function(t){return t.from===key;}),total=out.reduce(function(s,t){return s+t.amount;},0),budget=Math.min(points[key],total),used=0;
    out.forEach(function(t,i){var cumulative=out.slice(0,i+1).reduce(function(s,x){return s+x.amount;},0),target=total?Math.floor(budget*cumulative/total):0;t.paid=target-used;used=target;});
  });
  transfers.forEach(function(t){after[t.from]-=t.paid;after[t.to]+=t.paid;});
  return names.map(function(name){var k=rankKey(name);return {name:name,rank:game.kind==='team'?standing.ranks[name]:standing.groups.slice(0,place[name]).reduce(function(s,g){return s+g.length;},1),before:points[k],after:after[k],delta:after[k]-points[k]};});
}
function rankChange(data,actor,id,action,value,roster){
  data=rankCopy(data||{});data.players=data.players||{};data.games=data.games||{};
  if(!actor||roster.indexOf(actor)<0)rankFail('マイページで個人ログインしてください。');
  if(action==='profile'){
    var displayName=typeof value==='string'?value.trim():'';
    if(!displayName||Array.from(displayName).length>20||/[\u0000-\u001f\u007f]/.test(displayName))rankFail('プレイヤーネームは1〜20文字で入力してください。');
    data.profiles=data.profiles||{};data.profiles[rankKey(actor)]={displayName:displayName};return data;
  }
  if(!rankHasProfile(data,actor))rankFail('先にプレイヤーネームを設定してください。');
  var g=data.games[id];
  if(action==='create'){
    if(g)return data;
    var names=value.names;if(!Array.isArray(names)||names.length<2||names.length!==new Set(names).size||names.indexOf(actor)<0||names.some(function(n){return roster.indexOf(n)<0;}))rankFail('自分を含む2人以上を選択してください。');
    if(names.some(function(n){return !rankHasProfile(data,n);}))rankFail('プレイヤーネーム設定済みの人だけを招待できます。');
    if(!(value.kind==='team'?RANK_TEAM_MODES:RANK_MODES)[value.mode])rankFail('モードを選択してください。');
    if(names.some(function(n){return rankMine(data,n);}))rankFail('参加者に進行中・招待中の試合があります。');
    data.games[id]={id:id,names:names,mode:value.mode,state:'inviting',accepted:{},rounds:[],revision:0,createdAt:Date.now(),creator:actor};
    if(value.kind==='team'){if(!rankTeamConfigValid(value.teamSizes,names.length))rankFail('チーム人数の合計と招待人数を合わせてください。');data.games[id].kind='team';data.games[id].teamSizes=value.teamSizes.slice();if(!['total','rate'].includes(value.scoring))rankFail('チームの比較方法を選択してください。');data.games[id].scoring=value.scoring;}
    data.games[id].accepted[rankKey(actor)]=true;return data;
  }
  if(!g||g.names.indexOf(actor)<0)rankFail('この試合の参加者ではありません。');
  if(g.state==='done'||g.state==='cancelled')rankFail('この試合は終了しています。');
  g.rounds=g.rounds||[];g.accepted=g.accepted||{};
  var key=rankKey(actor);
  if(action==='accept'){
    if(g.state!=='inviting')rankFail('試合は既に開始しています。');g.accepted[key]=true;
    if(g.names.every(function(n){return g.accepted[rankKey(n)];})){g.state=g.kind==='team'?'assigning':'playing';g.start={};g.names.forEach(function(n){g.start[rankKey(n)]=rankPoints(data,n);});}
  }else if(action==='teams'){
    if(g.kind!=='team'||g.state!=='assigning'||actor!==g.creator)rankFail('チーム分けは参加同意後にホストが行ってください。');rankTeamStart(g,value);
  }else if(action==='decline'){
    if(g.state!=='inviting')rankFail('開始後は取消に全員の同意が必要です。');g.state='cancelled';g.cancelledAt=Date.now();
  }else if(action==='shot'){
    if(g.state!=='playing'||value.revision!==g.revision)rankFail('試合の入力段階が変わりました。最新の画面を確認してください。');
    var active=rankStanding(g).active,count=g.mode==='ishizume'?1:+g.mode;
    if(!active.some(function(n){return rankKey(n)===value.member;})||!Number.isInteger(value.index)||value.index<0||value.index>=count||![true,false,null].includes(value.value))rankFail('入力するマスを確認してください。');
    g.liveShots=g.liveShots||{};var column=g.liveShots[value.member]=g.liveShots[value.member]||{},old=column[value.index]||{};
    if((old.version||0)!==value.version)rankFail('同じマスが他の端末で更新されました。最新の入力を確認してください。');
    column[value.index]={value:value.value,version:(old.version||0)+1,at:Date.now(),by:actor};g.editVersion=(g.editVersion||0)+1;g.approved={};
  }else if(action==='round'){
    if(g.state!=='playing'||value.revision!==g.revision)rankFail('入力が更新されました。最新の試合を確認してください。');
    if(g.liveShots&&Object.keys(g.liveShots).length){
      if(value.editVersion!==(g.editVersion||0))rankFail('他の端末で的中が更新されました。最新の入力を確認して保存してください。');
      value=Object.assign({},value,{shots:{},hits:{}});var count=g.mode==='ishizume'?1:+g.mode;
      rankStanding(g).active.forEach(function(n){var k=rankKey(n);value.shots[k]=Array.from({length:count},function(_,i){var cell=(g.liveShots[k]||{})[i];return cell&&typeof cell.value==='boolean'?cell.value:null;});value.hits[k]=value.shots[k].every(function(v){return typeof v==='boolean';})?value.shots[k].filter(function(v){return v;}).length:null;});
    }
    var st=rankStanding(g),round={};st.active.forEach(function(n){var v=value.hits[rankKey(n)],max=g.mode==='ishizume'?1:+g.mode;if(!Number.isInteger(v)||v<0||v>max)rankFail('全員の的中数を入力してください。');round[rankKey(n)]=v;});
    if(value.shots){var count=g.mode==='ishizume'?1:+g.mode;st.active.forEach(function(n){var k=rankKey(n),col=value.shots[k];if(!Array.isArray(col)||col.length!==count||col.some(function(v){return typeof v!=='boolean';})||col.filter(function(v){return v;}).length!==round[k])rankFail('全射の○・×を入力してください。');});g.shotRounds=g.shotRounds||{};g.shotRounds[g.rounds.length]=rankCopy(value.shots);}
    g.rounds.push(round);g.liveShots={};g.editVersion=0;g.revision++;g.approved={};g.cancelVotes={};if(rankStanding(g).finished)g.state='confirming';
  }else if(action==='undo'){
    if(value!==g.revision||!g.rounds.length)rankFail('最新の入力を確認してください。');var restored=(g.shotRounds||{})[g.rounds.length-1]||{};g.liveShots={};Object.keys(restored).forEach(function(k){g.liveShots[k]={};restored[k].forEach(function(v,i){g.liveShots[k][i]={value:v,version:1,at:0};});});g.editVersion=0;if(g.shotRounds)delete g.shotRounds[g.rounds.length-1];g.rounds.pop();g.revision++;g.state='playing';g.approved={};g.cancelVotes={};
  }else if(action==='approve'){
    if(g.state!=='confirming'||value!==g.revision)rankFail('最新の結果を確認してください。');g.approved=g.approved||{};g.approved[key]=true;
    if(g.names.every(function(n){return g.approved[rankKey(n)];})){
      g.result=rankSettlement(g);g.result.forEach(function(r){var k=rankKey(r.name),p=data.players[k]||{name:r.name,points:1000,played:0};if(p.points!==r.before)rankFail('ポイントが更新されています。');p.points=r.after;p.played++;data.players[k]=p;});g.state='done';g.finishedAt=Date.now();
    }
  }else if(action==='cancel'){
    g.cancelVotes=g.cancelVotes||{};g.cancelVotes[key]=true;if(g.names.every(function(n){return g.cancelVotes[rankKey(n)];})){g.state='cancelled';g.cancelledAt=Date.now();}
  }else if(action==='cancel-back'){g.cancelVotes=g.cancelVotes||{};delete g.cancelVotes[key];}
  else rankFail('操作を確認してください。');
  return data;
}
async function rankLoad(){var r=await attendanceRequest('rankGame');if(!r.ok)throw Error('ランク戦を取得できませんでした。');var next=await r.json()||{players:{},games:{}},oldGame=myMb&&rankMine(rankData,myMb),newGame=myMb&&rankMine(next,myMb);if(!oldGame||!newGame||oldGame.id!==newGame.id||oldGame.revision!==newGame.revision)rankInputs={};rankData=next;rankRead=Date.now();rankFindResult();}
async function rankAct(id,action,value){
 if(rankBusy)return;var actor=myMb;rankBusy=true;rankNotice='';paint();
 try{for(var i=0;i<5;i++){
  var r=await attendanceRequest('rankGame',{headers:{'X-Firebase-ETag':'true'}});if(!r.ok)throw Error('最新の試合を取得できませんでした。');var data=await r.json(),tag=r.headers.get('ETag');if(!tag)throw Error('同期状態を確認できません。');
  if(myMb!==actor)throw Error('ログイン情報が変わりました。');var next=rankChange(data,actor,id,action,value,M);
  var w=await attendanceRequest('rankGame',{method:'PUT',headers:{'Content-Type':'application/json','if-match':tag},body:JSON.stringify(next)});if(w.status===412)continue;if(!w.ok)throw Error('保存できませんでした。更新して確認してください。');
  rankData=await w.json();if(action==='profile'){rankNameDraft=null;rankNotice='プレイヤーネームを保存しました。';}rankInputs={};rankRead=Date.now();rankFindResult();return;
 }throw Error('他の端末で更新中です。更新してからもう一度お試しください。');}catch(e){rankNotice=e.message;try{await rankLoad();}catch(ignore){}}finally{rankBusy=false;paint();}
}
async function rankRefresh(silent){if(rankBusy)return;rankBusy=true;if(!silent)rankNotice='';try{await rankLoad();}catch(e){rankNotice=e.message;}finally{rankBusy=false;paint();}}
function rankButton(label,action,g,disabled){return '<button class="btn bh" data-rank-action="'+action+'" data-rank-id="'+esc(g.id)+'" data-rank-rev="'+g.revision+'" '+(rankBusy||disabled?'disabled':'')+'>'+label+'</button>';}
function rankTheme(){return `<style>
.rank-arena{--ink:#edf3ff;--sub:#9aacc8;--faint:#7184a4;--ln:#2b3d59;--ln2:#415779;--sf:#142139;--sec:#101b30;--good:#5de0b5;--bad:#ff8c9e;--acc:#66d9ef;color:var(--ink);background:radial-gradient(ellipse at 90% 0,#243563 0,transparent 45%),#0a1222;border:1px solid #33496d;border-radius:20px;padding:18px;margin-top:8px;box-shadow:0 12px 32px #07132630}
.rank-arena .card{background:linear-gradient(140deg,#192943,#101b30);border:1px solid #334764;border-radius:14px;box-shadow:0 5px 18px #0002;margin-top:14px}
.rank-arena h2,.rank-arena h3,.rank-arena h4{letter-spacing:.04em;color:#f0f5ff}.rank-arena .btn{border-radius:10px;border:1px solid #486080;color:#dce8ff;background:#1a2a44;min-height:42px}.rank-arena .btn.prim{background:linear-gradient(110deg,#3a65cc,#7654c5);border-color:#8299ff;color:white;box-shadow:0 4px 14px #526dcd35;font-weight:800}.rank-arena .btn:disabled{opacity:.45}.rank-arena input,.rank-arena select{background:#0c172b;color:#eff5ff;border:1px solid #486080;border-radius:8px;color-scheme:dark}.rank-arena input[type=checkbox]{accent-color:#8c9dff;width:18px;height:18px}.rank-arena input:focus,.rank-arena select:focus,.rank-arena button:focus-visible{outline:2px solid #70e5ed;outline-offset:3px}
.rank-hero{padding:18px 0 14px;border-bottom:1px solid #394b6b;margin-bottom:14px}.rank-eyebrow{font-size:10px;font-weight:800;letter-spacing:.22em;color:#76e2e7}.rank-title{font-size:30px;font-weight:900;letter-spacing:.08em;margin:5px 0}.rank-hero p{margin:8px 0 0;color:#b8c8e0;font-size:12px;line-height:1.7}.rank-stat{display:inline-block;margin-top:12px;padding:7px 12px;border:1px solid #5b5984;background:#a58aff12;border-radius:8px;font-size:12px;color:#d4ccff}.rank-board-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.rank-board-head span{font-size:10px;letter-spacing:.15em;color:#8da5c8}.rank-table-wrap{overflow-x:auto;border:1px solid #334967;border-radius:10px}.rank-table{width:100%;border-collapse:collapse;font-size:13px;white-space:nowrap}.rank-table th{font-size:11px;color:#a8bad5;background:#0d192d;text-align:right;padding:11px 10px;border-bottom:1px solid #3e5272}.rank-table td{padding:13px 10px;text-align:right;border-bottom:1px solid #2a3b55;font-variant-numeric:tabular-nums}.rank-table tr:last-child td{border-bottom:0}.rank-table th:nth-child(2),.rank-table td:nth-child(2){text-align:left}.rank-table tbody th{background:transparent;color:inherit;border-bottom:1px solid #2a3b55;text-align:left}.rank-table tbody tr:last-child th{border-bottom:0}.rank-table .rank-name{font-weight:700;white-space:normal;min-width:80px;overflow-wrap:anywhere}.rank-table .rank-points{font-size:18px;font-weight:900;letter-spacing:.02em;color:#e1eaff}.rank-table .rank-medal{display:inline-grid;place-items:center;min-width:28px;height:28px;border-radius:8px;background:#243650;font-weight:900}.rank-table .rank-top-1 .rank-medal{background:linear-gradient(135deg,#ffe3a1,#c68d37);color:#3b2909;box-shadow:0 0 15px #e7bb4c28}.rank-table .rank-top-2 .rank-medal{background:#bfcede;color:#1b2b42}.rank-table .rank-top-3 .rank-medal{background:#c59778;color:#392217}.rank-table .rank-self{background:#6283de1f}.rank-you{font-size:9px;border:1px solid #678cc5;padding:2px 4px;border-radius:4px;color:#b6d7ff;margin-left:5px}.rank-empty{text-align:center;padding:24px 10px;color:#a9bbd6;font-size:13px}.rank-arena article p{line-height:1.6}.rank-arena label{color:#dce6f8}
@media(max-width:480px){.rank-arena{padding:12px;border-radius:15px}.rank-title{font-size:26px}.rank-table td,.rank-table th{padding:11px 7px}.rank-table .rank-points{font-size:16px}}
.rank-shots th,.rank-shots td{text-align:center!important;min-width:65px}.rank-shots th:first-child{min-width:34px}.rank-shot{width:44px;height:44px;border:1px solid #526b90;border-radius:7px;background:#0b172b;color:#6e83a5;font-size:25px;font-weight:800;cursor:pointer;touch-action:manipulation}.rank-shot.hit{background:#153e3b;color:#7bf0c5;border-color:#4eae92}.rank-shot.miss{background:#3f2636;color:#ff9caf;border-color:#a95e78}.rank-shot-block td,.rank-shot-block th{border-top:2px solid #63799d}.rank-shots td{padding:5px}.rank-shots thead th{white-space:normal;overflow-wrap:anywhere;max-width:140px}
.rank-kind-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:18px}.rank-arena .rank-kind-card{display:flex;flex-direction:column;align-items:flex-start;gap:8px;position:relative;min-height:160px;padding:16px 14px;border:2px solid #526582;border-radius:14px;background:#101d32;color:#eaf0ff;font:inherit;text-align:left;cursor:pointer;touch-action:manipulation}.rank-kind-card strong{font-size:21px;letter-spacing:.06em}.rank-kind-mark{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:#273b5c;color:#b7cafa;font-size:26px}.rank-kind-description{font-size:11px;color:#adbed7;line-height:1.5}.rank-kind-state{font-size:11px;font-weight:800;color:#a8bad8;margin-top:auto;padding-top:6px}.rank-arena .rank-kind-card.selected{border-color:#96b6ff;background:linear-gradient(135deg,#294a83,#3d326d);box-shadow:0 0 0 2px #7f9df52b,0 6px 18px #0003}.rank-kind-card.selected .rank-kind-state{color:#c6ffe8}.rank-kind-card.selected .rank-kind-mark{background:#9fbaff;color:#142441}.rank-kind-card:focus-visible{outline:3px solid #6ce6e6;outline-offset:3px}.rank-kind-card:disabled{opacity:.5;cursor:wait}@media(hover:hover){.rank-kind-card:hover{border-color:#b5caff}}@media(max-width:360px){.rank-kind-options{gap:8px}.rank-arena .rank-kind-card{padding:12px 9px}.rank-kind-card strong{font-size:19px}}
</style>`;}
function rankNameSetup(){return rankTheme()+'<section class="rank-arena">'+feedbackHeading('ランク戦')+'<div class="card"><h3>プレイヤーネームを設定</h3><p>ランク戦を始めるには、最初にプレイヤーネームを保存してください。</p>'+(rankNotice?'<p role="alert">'+esc(rankNotice)+'</p>':'')+'<label for="rank-player-name">プレイヤーネーム（1〜20文字）</label><input id="rank-player-name" type="text" maxlength="40" autocomplete="off" value="'+esc(rankNameDraft===null?'':rankNameDraft)+'" '+(rankBusy?'disabled':'')+'><button id="rank-name-save" class="btn prim" '+(rankBusy?'disabled':'')+'>保存してランク戦へ</button><p style="font-size:12px;color:var(--sub)">設定した名前はあとから変更できます。</p></div><button id="rank-refresh" class="btn bh" '+(rankBusy?'disabled':'')+'>最新の設定を取得</button></section>';}
function tRankGame(){
 if(myMb&&!rankHasProfile(rankData,myMb))return rankNameSetup();
 rankFindResult();var pendingResult=myMb&&rankMine(rankData,myMb);if(pendingResult&&pendingResult.state==='confirming')return tRankResult(pendingResult);if(rankResultId)return tRankResult((rankData.games||{})[rankResultId]);
 var html=rankTheme()+'<section class="rank-arena">'+feedbackHeading('ランク戦')+'<header class="rank-hero"><div class="rank-eyebrow">SHIGA KYUDO · RANK BATTLE</div><p>仲間と挑む、部内のランク戦。初期1,000pt・同格の勝敗は±40が目安。<br>正規練・自主練の成績とは独立したゲームです。</p>'+(myMb?'<div class="rank-stat">'+esc(rankDisplay(myMb))+' ／ <strong>'+rankPoints(rankData,myMb)+' pt</strong></div>':'')+'</header>'+(rankNotice?'<div class="card" role="alert">'+esc(rankNotice)+'</div>':'')+'<button id="rank-refresh" class="btn bh" '+(rankBusy?'disabled':'')+'>最新の試合を取得</button>';
 if(myMb)html+='<div class="card"><h3>プレイヤーネーム</h3><label for="rank-player-name">ランク戦で表示する名前（20文字まで）</label><input id="rank-player-name" type="text" maxlength="40" value="'+esc(rankNameDraft===null?rankDisplay(myMb):rankNameDraft)+'" '+(rankBusy?'disabled':'')+'><button id="rank-name-save" class="btn bh" '+(rankBusy?'disabled':'')+'>名前を保存</button><p style="font-size:11px;color:var(--sub)">変更はランク戦だけに反映されます。ポイントや対戦履歴は引き継がれます。</p></div>';
 var mine=myMb&&rankMine(rankData,myMb);
 if(!myMb)html+='<div class="card">参加するにはマイページで個人ログインしてください。</div>';
 else if(!mine){
  html+='<div class="card"><h3>対戦を作成</h3>'+rankTeamInviteForm();
  if(rankBattleType){
  html+='<p>'+esc(rankDisplay(myMb))+' さんと、その場にいる相手を選択してください。全員の承諾後に開始します。</p>';
  if(rankBattleType==='individual')html+='<label>モード<select id="rank-mode">'+Object.keys(RANK_MODES).map(function(k){return '<option value="'+k+'" '+(rankMode===k?'selected':'')+'>'+RANK_MODES[k]+'</option>';}).join('')+'</select></label>';
  M.filter(function(n){return n!==myMb&&rankHasProfile(rankData,n);}).forEach(function(n){html+='<label style="display:flex;gap:10px;align-items:center"><input type="checkbox" data-rank-member="'+esc(n)+'" '+(rankSelected[n]?'checked':'')+' '+(rankBusy||rankMine(rankData,n)?'disabled':'')+'>'+esc(rankDisplay(n))+(rankMine(rankData,n)?'（対戦中）':'')+'</label>';});
  html+='<button id="rank-create" class="btn prim" '+(rankBusy?'disabled':'')+'>招待を送る</button>';
  }html+='</div>';
 }
 if(mine){var g=mine;html+='<div class="card"><h3>'+esc(rankMatchLabel(g))+' ／ '+({inviting:'参加確認',assigning:'チーム分け',playing:'対戦中',confirming:'結果確認'})[g.state]+'</h3><p>'+g.names.map(function(n){return esc(rankDisplay(n));}).join('・')+'</p>';
  if(g.kind==='team')html+='<p>'+g.teamSizes.length+'チーム ／ 人数 '+g.teamSizes.join('・')+'人 ／ '+(g.scoring==='rate'?'的中率':'合計的中数')+'</p>';
  if(g.state==='inviting'){
   html+='<p>'+g.names.map(function(n){return esc(rankDisplay(n))+(g.accepted[rankKey(n)]?' ✓':' 承諾待ち');}).join(' ／ ')+'</p>'+rankButton('参加に同意', 'accept',g,!!g.accepted[rankKey(myMb)])+rankButton('招待を断る・取り消す','decline',g);
  }else if(g.state==='assigning'){html+=rankTeamAssignment(g);
  }else{
   var st=rankStanding(g);html+=rankTeamSummary(g);html+='<p>開始時ポイント：'+g.names.map(function(n){return esc(rankDisplay(n))+' '+g.start[rankKey(n)]+'pt';}).join(' ／ ')+'</p>';
   if(g.state==='playing'){
    html+='<h4>第'+((g.rounds||[]).length+1)+'回の入力</h4><p style="font-size:12px">'+(g.kind==='team'?'各自の指定射数を入力。全員の入力後にチーム合計または的中率で順位を決めます。':g.mode==='ishizume'?'1射の的中を0・1で入力。残った全員が外れた場合は引き直します。':g.mode==='2'?'各2射の的中数を入力。同中の人は追加競射です。':'指定射数の○・×を入力。同中は同順位で終了します。')+'</p>';
    var shotCount=g.mode==='ishizume'?1:+g.mode;
    html+='<p style="font-size:12px;color:var(--sub)">マスを押すたびに 未入力 → ○ → × → 未入力 と切り替わります。入力は参加者全員に共有されます。3秒後にマスがロックされ、タップで修正メニューを開けます。全射入力後に保存してください。</p><div class="rank-table-wrap"><table class="rank-table rank-shots"><thead><tr><th>射</th>'+st.active.map(function(n){return '<th scope="col">'+esc(rankDisplay(n))+'</th>';}).join('')+'</tr></thead><tbody>';
    for(var si=0;si<shotCount;si++){html+='<tr'+(si%4===0?' class="rank-shot-block"':'')+'><th scope="row">'+(si+1)+'</th>';st.active.forEach(function(n){var k=rankKey(n),v=rankShotValue(g,k,si);html+='<td><button class="rank-shot '+(v===true?'hit':v===false?'miss':'empty')+'" data-rank-shot="'+k+'" data-rank-shot-idx="'+si+'" aria-label="'+esc(rankDisplay(n))+' '+(si+1)+'射目 '+(v===true?'的中':v===false?'外れ':'未入力')+'" '+(rankBusy?'disabled':'')+'>'+(v===true?'○':v===false?'×':'・')+'</button></td>';});html+='</tr>';}
    html+='<tr><th scope="row">合計</th>'+st.active.map(function(n){var col=Array.from({length:shotCount},function(_,i){return rankShotValue(g,rankKey(n),i);}),filled=col.filter(function(v){return v===true||v===false;}).length,hits=col.filter(function(v){return v===true;}).length;return '<td>'+hits+'中<small style="display:block;color:var(--sub)">入力 '+filled+'/'+shotCount+'</small></td>';}).join('')+'</tr></tbody></table></div>';
    html+=rankButton('この回の的中数を保存','round',g);
   }else{
    html+='<h4>結果・ポイント変動</h4>';rankSettlement(g).sort(function(a,b){return a.rank-b.rank;}).forEach(function(r){html+='<p>'+r.rank+'位 '+esc(rankDisplay(r.name))+'：'+r.before+' → '+r.after+'pt（'+(r.delta>0?'+':'')+r.delta+'）</p>';});
    html+='<p>全員が確認するとポイントが確定します。</p>'+rankButton('この結果に同意する','approve',g,!!(g.approved||{})[rankKey(myMb)])+'<p>'+g.names.map(function(n){return esc(rankDisplay(n))+((g.approved||{})[rankKey(n)]?' ✓':' 確認待ち');}).join(' ／ ')+'</p>';
   }
   if((g.rounds||[]).length)html+=rankButton('最後の入力を取り消す','undo',g);
   html+=rankButton((g.cancelVotes||{})[rankKey(myMb)]?'取消への同意を撤回':'試合の取消に同意する',(g.cancelVotes||{})[rankKey(myMb)]?'cancel-back':'cancel',g)+'<p style="font-size:12px">試合の取消は全員の同意で成立します。取消同意 '+Object.keys(g.cancelVotes||{}).length+' / '+g.names.length+'人</p>';
  }
  (g.rounds||[]).forEach(function(r,i){html+='<p style="font-size:12px">第'+(i+1)+'回：'+g.names.filter(function(n){return r[rankKey(n)]!==undefined;}).map(function(n){return esc(rankDisplay(n))+' '+r[rankKey(n)]+'中';}).join(' ／ ')+'</p>';});html+='</div>';
 }
 html+='<div class="card"><div class="rank-board-head"><h3>通算ランキング</h3><span>LEADERBOARD</span></div>';var players=Object.values(rankData.players||{}).filter(function(p){return p.played>0;}).sort(function(a,b){return b.points-a.points;});var position=0;
 if(players.length){html+='<div class="rank-table-wrap"><table class="rank-table"><caption style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">ランク戦の通算順位・名前・ポイント・試合数</caption><thead><tr><th scope="col">順位</th><th scope="col">名前</th><th scope="col">ポイント</th><th scope="col">試合数</th></tr></thead><tbody>';
 players.forEach(function(p,i){if(!i||players[i-1].points!==p.points)position=i+1;html+='<tr class="rank-top-'+position+(p.name===myMb?' rank-self':'')+'"><td><span class="rank-medal">'+position+'</span></td><th scope="row" class="rank-name">'+esc(rankDisplay(p.name))+(p.name===myMb?'<span class="rank-you">自分</span>':'')+'</th><td class="rank-points">'+p.points.toLocaleString('ja-JP')+'</td><td>'+p.played+'</td></tr>';});html+='</tbody></table></div>';
 }else html+='<div class="rank-empty">最初の対戦で、ランキングに名を刻もう。<br><small>全員が結果を確認するとここに表示されます。</small></div>';
 html+='</div><div class="card"><div class="rank-board-head"><h3>対戦履歴</h3><span>BATTLE LOG</span></div>';
 Object.values(rankData.games||{}).filter(function(g){return g.state==='done'||g.state==='cancelled';}).sort(function(a,b){return (b.finishedAt||b.cancelledAt)-(a.finishedAt||a.cancelledAt);}).slice(0,50).forEach(function(g){html+='<article style="border-bottom:1px solid var(--ln);padding:10px 0"><strong>'+esc(rankMatchLabel(g))+'</strong> ／ '+esc(new Date(g.finishedAt||g.cancelledAt).toLocaleString('ja-JP'))+'<p>'+g.names.map(function(n){return esc(rankDisplay(n));}).join('・')+(g.state==='cancelled'?'（取消）':'')+'</p>'+(g.result||[]).map(function(r){return '<p>'+r.rank+'位 '+esc(rankDisplay(r.name))+' '+r.before+' → '+r.after+'pt（'+(r.delta>0?'+':'')+r.delta+'）</p>';}).join('')+'</article>';});
 return html+'</div></section>'+(rankFix?rankFixModal():'');
}
CLICK_ATTR.push(['data-rank-open',function(){feedbackView='rank';rankNotice='';rankNameDraft=null;rankFix=null;rankStartStream();rankRefresh();paint();}]);
function rankShotValue(g,k,i){var cell=((g.liveShots||{})[k]||{})[i];return cell&&typeof cell.value==='boolean'?cell.value:null;}
function rankShotClick(el){
 if(rankHoldConsumed){rankHoldConsumed=false;return;}if(rankBusy)return;var g=myMb&&rankMine(rankData,myMb),key=el.getAttribute('data-rank-shot'),idx=+el.getAttribute('data-rank-shot-idx');if(!g||g.state!=='playing')return;
 var cell=((g.liveShots||{})[key]||{})[idx]||{},v=rankShotValue(g,key,idx),value={revision:g.revision,member:key,index:idx,version:cell.version||0};
 if(v!==null&&Date.now()-(cell.at||0)>=3000){rankFix={id:g.id,value:value};paint();return;}
 value.value=v===true?false:v===false?null:true;rankAct(g.id,'shot',value);
}
CLICK_ATTR.push(['data-rank-shot',rankShotClick]);
CLICK_ATTR.push(['data-rank-fix-value',function(el){if(!rankFix||rankBusy)return;var fix=rankFix;rankFix=null;fix.value.value=el.getAttribute('data-rank-fix-value')==='hit'?true:el.getAttribute('data-rank-fix-value')==='miss'?false:null;rankAct(fix.id,'shot',fix.value);}]);
CLICK_ID['rank-fix-close']=function(){rankFix=null;paint();};
CLICK_ID['rank-refresh']=rankRefresh;
CLICK_ID['rank-create']=function(){var names=[myMb].concat(M.filter(function(n){return n!==myMb&&rankSelected[n]&&rankHasProfile(rankData,n);}));rankAct('g'+Date.now().toString(36)+Math.random().toString(36).slice(2),'create',{names:names,mode:rankBattleType==='team'?rankTeamMode:rankMode,kind:rankBattleType,teamSizes:rankTeamSizes.slice(),scoring:rankTeamScoring});};
INPUT_ID['rank-player-name']=function(el){rankNameDraft=el.value;};
CHANGE_ID['rank-player-name']=INPUT_ID['rank-player-name'];
CLICK_ID['rank-name-save']=function(){var el=document.getElementById('rank-player-name');if(el)rankAct('', 'profile', el.value);};
CHANGE_ID['rank-mode']=function(el){rankMode=el.value;};

document.addEventListener('change',function(ev){var el=ev.target;if(el.hasAttribute('data-rank-member'))rankSelected[el.getAttribute('data-rank-member')]=el.checked;});
document.addEventListener('input',function(ev){var el=ev.target;});
CLICK_ATTR.push(['data-rank-action',function(el){
 var id=el.getAttribute('data-rank-id'),action=el.getAttribute('data-rank-action'),revision=+el.getAttribute('data-rank-rev'),g=(rankData.games||{})[id];if(!g||rankBusy)return;
 var value=revision;
 if(action==='teams'){value=g.teamSizes.map(function(){return [];});g.names.forEach(function(n){var t=rankTeamDraft[rankKey(n)];if(t!==undefined&&t!==''&&value[+t])value[+t].push(n);});}
 if(action==='round'){value={revision:revision,editVersion:g.editVersion||0,hits:{},shots:{}};}
 if((action==='undo'||action==='decline'||action==='cancel')&&!confirm(action==='undo'?'最後の入力を取り消しますか？ 結果への同意も解除されます。':action==='decline'?'この招待を取り消しますか？':'試合の取消に同意しますか？ 全員が同意するとポイント変動なしで終了します。'))return;
 rankAct(id,action,value);
}]);
// Firebase SSEで更新を通知し専用ノードを再取得。切断中は3秒ごとに再取得。
setInterval(function(){if(tab!=='other'||feedbackView!=='rank'){rankStopStream();return;}if(!rankBusy&&!rankFix&&!(document.activeElement&&(document.activeElement.tagName==='INPUT'||document.activeElement.tagName==='SELECT')))rankRefresh(true);},3000);

function rankFixModal(){return '<div class="modal-ov"><div class="modal-bx" role="dialog" aria-modal="true" aria-label="的中の修正"><h3>入力済みの的中を修正</h3><p>変更は参加者全員に共有されます。</p><button class="btn bh" data-rank-fix-value="hit">○ 的中</button> <button class="btn bh" data-rank-fix-value="miss">× 外れ</button> <button class="btn bh" data-rank-fix-value="empty">未入力に戻す</button><button id="rank-fix-close" class="btn bh">戻る</button></div></div>';}
function rankFindResult(){
 if(!myMb){rankResultId='';return;}
 var games=Object.values(rankData.games||{}).filter(function(g){return g.state==='done'&&g.names.indexOf(myMb)>=0;}).sort(function(a,b){return b.finishedAt-a.finishedAt;});
 var latest=games[0];if(!latest){rankResultId='';return;}
 try{rankResultId=localStorage.getItem('kyudo_rank_result_'+rankKey(myMb))===latest.id?'':latest.id;}catch(e){rankResultId=rankDismissed[rankKey(myMb)]===latest.id?'':latest.id;}
}
var rankDismissed={};
function tRankResult(g){
 var results=g.state==='done'?g.result:rankSettlement(g),confirmed=g.state==='done';
 var own=(results||[]).find(function(r){return r.name===myMb;});if(!own)return '';
 var top=results.filter(function(r){return r.rank===1;}),ownTeam=g.kind==='team'?g.teams.find(function(t){return t.indexOf(myMb)>=0;}):null,draw=own.rank===1&&top.length>(ownTeam?ownTeam.length:1),label=own.rank!==1?'敗北':draw?'引き分け':'勝利',en=own.rank!==1?'DEFEAT':draw?'DRAW':'VICTORY',color=own.rank!==1?'#ffa0b2':draw?'#9bd9ff':'#ffe1a0';
 return rankTheme()+'<section class="rank-arena">'+(rankNotice?'<p role="alert">'+esc(rankNotice)+'</p>':'')+'<div class="rank-result" style="text-align:center;padding:36px 10px"><div class="rank-eyebrow">MATCH RESULT</div><h2 style="font-size:48px;margin:20px 0 0;color:'+color+'">'+label+'</h2><p style="letter-spacing:.3em;color:'+color+'">'+en+'</p><p>'+esc(rankMatchLabel(g))+' ／ '+own.rank+'位</p><h3>'+esc(rankDisplay(myMb))+'</h3>'+rankTeamSummary(g)+'<div class="card" style="padding:24px 12px"><div style="color:var(--sub);font-size:12px">ポイント推移（'+(confirmed?'確定':'全員の同意で確定')+'）</div><div style="font-size:30px;font-weight:900;margin:14px 0">'+own.before.toLocaleString('ja-JP')+' → '+own.after.toLocaleString('ja-JP')+'</div><strong style="font-size:25px;color:'+(own.delta>=0?'var(--good)':'var(--bad)')+'">'+(own.delta>0?'+':'')+own.delta+' pt</strong></div><div class="card" style="padding:12px">'+results.slice().sort(function(a,b){return a.rank-b.rank;}).map(function(r){return '<p>'+r.rank+'位 '+esc(rankDisplay(r.name))+' ／ '+(r.delta>0?'+':'')+r.delta+' pt</p>';}).join('')+'</div>'+(confirmed?'<button class="btn prim" id="rank-result-next" style="width:100%;margin-top:20px">ランク戦トップへ</button>':'<p>全員が確認するとポイントが確定します。</p>'+rankButton('この結果に同意する','approve',g,!!(g.approved||{})[rankKey(myMb)])+'<p>'+g.names.map(function(n){return esc(rankDisplay(n))+((g.approved||{})[rankKey(n)]?' ✓':' 確認待ち');}).join(' ／ ')+'</p>'+rankButton('最後の入力を取り消して修正','undo',g)+rankButton((g.cancelVotes||{})[rankKey(myMb)]?'取消への同意を撤回':'試合の取消に同意する',(g.cancelVotes||{})[rankKey(myMb)]?'cancel-back':'cancel',g)+'<p>取消同意 '+Object.keys(g.cancelVotes||{}).length+' / '+g.names.length+'人</p>')+'</div></section>';
}
CLICK_ID['rank-result-next']=function(){if(!rankResultId||!myMb)return;rankDismissed[rankKey(myMb)]=rankResultId;try{localStorage.setItem('kyudo_rank_result_'+rankKey(myMb),rankResultId);}catch(e){}rankResultId='';rankFix=null;paint();};
function rankStopStream(){if(rankStream){rankStream.close();rankStream=null;}if(rankStreamTimer){clearTimeout(rankStreamTimer);rankStreamTimer=null;}}
function rankSignal(){if(rankStreamTimer)return;rankStreamTimer=setTimeout(function(){rankStreamTimer=null;if(tab==='other'&&feedbackView==='rank'&&!rankBusy&&!rankFix)rankRefresh(true);},100);}
async function rankStartStream(){
 rankStopStream();if(typeof EventSource==='undefined'||typeof authToken!=='function')return;
 // プレビューは仮想DB。ネットワーク接続せずstorageイベントで端末切替を再現。
 if(typeof location!=='undefined'&&location.hostname==='127.0.0.1')return;
 try{var token=await authToken();if(tab!=='other'||feedbackView!=='rank')return;var stream=new EventSource(dbUrl(DB+'/rankGame',token));rankStream=stream;stream.addEventListener('put',rankSignal);stream.addEventListener('patch',rankSignal);function reconnect(){if(rankStream!==stream)return;rankStopStream();if(tab==='other'&&feedbackView==='rank')setTimeout(function(){rankStartStream();},3000);}stream.addEventListener('auth_revoked',function(){authToken(true).then(reconnect);});stream.addEventListener('cancel',reconnect);stream.onerror=function(){if(stream.readyState===2)reconnect();};}catch(e){}
}
if(typeof window!=='undefined')window.addEventListener('storage',rankSignal);

// モバイルでは長押しでもロック済みマスの修正メニューを開ける。
var rankHoldTimer=null,rankHoldConsumed=false;
document.addEventListener('pointerdown',function(ev){var el=ev.target.closest&&ev.target.closest('[data-rank-shot]');if(!el||rankBusy)return;rankHoldConsumed=false;var g=myMb&&rankMine(rankData,myMb),key=el.getAttribute('data-rank-shot'),index=+el.getAttribute('data-rank-shot-idx'),cell=g&&((g.liveShots||{})[key]||{})[index];if(!g||!cell||typeof cell.value!=='boolean'||Date.now()-(cell.at||0)<3000)return;rankHoldTimer=setTimeout(function(){rankHoldTimer=null;if(rankBusy)return;rankFix={id:g.id,value:{revision:g.revision,member:key,index:index,version:cell.version||0}};rankHoldConsumed=true;paint();},500);});
['pointerup','pointercancel','pointermove'].forEach(function(type){document.addEventListener(type,function(){if(rankHoldTimer){clearTimeout(rankHoldTimer);rankHoldTimer=null;}});});
