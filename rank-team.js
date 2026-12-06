/* 団体戦の部屋作成・ホストによるチーム分け。 */
var rankBattleType='',rankTeamSizes=[2,2],rankTeamMode='4',rankTeamDraft={},rankTeamScoring='total';
var RANK_TEAM_MODES={'2':'1人2射','4':'1人4射','8':'1人8射','12':'1人12射','20':'1人20射'};
function rankTeamConfigValid(sizes,total){return Array.isArray(sizes)&&sizes.length>=2&&sizes.length<=10&&sizes.every(function(n){return Number.isInteger(n)&&n>=1&&n<=20;})&&sizes.reduce(function(a,b){return a+b;},0)===total;}
function rankMatchLabel(g){return g.kind==='team'?'団体戦・'+RANK_TEAM_MODES[g.mode]+(g.mode==='20'?' リーグ戦':''):RANK_MODES[g.mode];}
function rankTeamStart(g,assignment){
 if(!assignment||!Array.isArray(assignment)||assignment.length!==g.teamSizes.length)rankFail('チームを確認してください。');
 var all=[];assignment.forEach(function(team,i){if(!Array.isArray(team)||team.length!==g.teamSizes[i])rankFail('各チームの人数を設定どおりに割り振ってください。');team.forEach(function(n){if(g.names.indexOf(n)<0||all.indexOf(n)>=0)rankFail('参加者の重複・未割当を確認してください。');all.push(n);});});
 if(all.length!==g.names.length)rankFail('全員をチームに割り振ってください。');g.teams=rankCopy(assignment);g.state='playing';g.revision++;
}
function rankTeamInviteForm(){
 var html='<p style="margin:0 0 10px;color:var(--sub);font-size:12px">対戦形式を選択</p><div class="rank-kind-options" role="group" aria-label="対戦形式">';
 [['individual','個人戦','1人ずつポイントを競う','◎'],['team','団体戦','チームで的中を競う','⋈']].forEach(function(item){var selected=rankBattleType===item[0];html+='<button type="button" class="rank-kind-card'+(selected?' selected':'')+'" data-rank-kind="'+item[0]+'" aria-pressed="'+selected+'" '+(rankBusy?'disabled':'')+'><span class="rank-kind-mark" aria-hidden="true">'+item[3]+'</span><strong>'+item[1]+'</strong><span class="rank-kind-description">'+item[2]+'</span><span class="rank-kind-state" aria-hidden="true">'+(selected?'✓ 選択中':'選択する →')+'</span></button>';});html+='</div>';

 if(rankBattleType==='team'){
 html+='<label>チーム数<input id="rank-team-count" type="number" min="2" max="10" step="1" value="'+rankTeamSizes.length+'"></label>';
 rankTeamSizes.forEach(function(n,i){html+='<label>チーム'+(i+1)+'の人数<input type="number" min="1" max="20" step="1" data-rank-team-size="'+i+'" value="'+n+'"></label>';});
 html+='<p id="rank-team-total">必要な参加人数：'+rankTeamSizes.reduce(function(a,b){return a+b;},0)+'人（自分を含む）</p><label>モード<select id="rank-team-mode">'+Object.keys(RANK_TEAM_MODES).map(function(k){return '<option value="'+k+'" '+(rankTeamMode===k?'selected':'')+'>'+RANK_TEAM_MODES[k]+(k==='20'?' リーグ戦':'')+'</option>';}).join('')+'</select></label>';
 html+='<label>勝敗の比較<select id="rank-team-scoring"><option value="total" '+(rankTeamScoring==='total'?'selected':'')+'>合計的中数</option><option value="rate" '+(rankTeamScoring==='rate'?'selected':'')+'>的中率</option></select></label><p>全員が指定射数を引き、チーム単位で順位を決めます。合計的中数では人数の多いチームが有利になります。</p>'; }return html;
}
function rankTeamAssignment(g){
 var html='<h4>チーム分け</h4><p>全員が参加に同意しました。ホストがチームを割り振ってから開始します。</p>';
 if(g.creator===myMb){g.names.forEach(function(n){html+='<label>'+esc(rankDisplay(n))+'<select data-rank-team-member="'+rankKey(n)+'"><option value="">未割当</option>'+g.teamSizes.map(function(size,i){return '<option value="'+i+'" '+(rankTeamDraft[rankKey(n)]===String(i)?'selected':'')+'>チーム'+(i+1)+'（'+size+'人）</option>';}).join('')+'</select></label>';});html+=rankButton('このチーム分けで開始','teams',g);
 }else html+='<p>ホスト：'+esc(rankDisplay(g.creator))+' ／ チーム分け待ち</p>';
 return html+rankButton('試合の取消に同意する','cancel',g);
}
CLICK_ATTR.push(['data-rank-kind',function(el){if(rankBusy)return;rankBattleType=el.getAttribute('data-rank-kind');rankSelected={};paint();}]);
CHANGE_ID['rank-team-count']=function(el){var n=+el.value;if(!Number.isInteger(n)||n<2||n>10){fl('チーム数は2〜10で入力してください',true);return;}while(rankTeamSizes.length<n)rankTeamSizes.push(2);rankTeamSizes.length=n;paint();};
CHANGE_ID['rank-team-mode']=function(el){rankTeamMode=el.value;};
document.addEventListener('change',function(ev){var el=ev.target;if(el.hasAttribute('data-rank-team-size')){var n=+el.value;if(!Number.isInteger(n)||n<1||n>20){fl('人数は1〜20で入力してください',true);return;}rankTeamSizes[+el.getAttribute('data-rank-team-size')]=n;paint();}if(el.hasAttribute('data-rank-team-member'))rankTeamDraft[el.getAttribute('data-rank-team-member')]=el.value;});

CHANGE_ID['rank-team-scoring']=function(el){rankTeamScoring=el.value;};

function rankTeamStanding(g){
 var teams=g.teams||[],rounds=g.rounds||[],finished=rounds.length===1;
 if(rounds.length>1)rankFail('団体戦は指定射数の合計で終了します。');
 var scores=teams.map(function(team,i){var hits=0;team.forEach(function(n){if(finished){var h=rounds[0][rankKey(n)];if(!Number.isInteger(h)||h<0||h>+g.mode)rankFail('的中数を確認してください。');hits+=h;}});return {team:i,hits:hits,shots:team.length*(+g.mode),points:team.reduce(function(s,n){return s+(g.start||{})[rankKey(n)];},0)/team.length};});
 scores.sort(function(a,b){return g.scoring==='rate'?b.hits*a.shots-a.hits*b.shots:b.hits-a.hits;});
 var groups=[],ranks={},rank=1,last=null; scores.forEach(function(row,index){var same=last&&(g.scoring==='rate'?row.hits*last.shots===last.hits*row.shots:row.hits===last.hits);if(!same){rank=index+1;groups.push([]);}teams[row.team].forEach(function(n){groups[groups.length-1].push(n);ranks[n]=rank;});last=row;});
 return {groups:finished?groups:[g.names.slice()],finished:finished,active:finished?[]:g.names.slice(),ranks:ranks,scores:scores};
}
function rankTeamSummary(g){if(g.kind!=='team'||!g.teams)return '';var st=rankTeamStanding(g);return '<div class="card"><h4>チーム ／ '+(g.scoring==='rate'?'的中率':'合計的中数')+'</h4>'+st.scores.slice().sort(function(a,b){return a.team-b.team;}).map(function(row){var team=g.teams[row.team];return '<p><strong>チーム'+(row.team+1)+'</strong>：'+team.map(function(n){return esc(rankDisplay(n));}).join('・')+(st.finished?' ／ '+row.hits+'中 / '+row.shots+'射（'+(row.hits/row.shots*100).toFixed(1)+'%）':'')+'</p>';}).join('')+'</div>';}

document.addEventListener('input',function(ev){var el=ev.target;if(el.hasAttribute('data-rank-team-size')){var n=+el.value;if(Number.isInteger(n)&&n>=1&&n<=20)rankTeamSizes[+el.getAttribute('data-rank-team-size')]=n;var total=document.getElementById('rank-team-total');if(total)total.textContent='必要な参加人数：'+rankTeamSizes.reduce(function(a,b){return a+b;},0)+'人（自分を含む）';}});
