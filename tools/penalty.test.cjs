const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function setup(){const c={penForm:{kind:'reduce',wtype:1,mb:'架空部員',date:'2026-12-09',targetCount:1},P:[],WTYPES:[{n:1,pts:1},{n:2,pts:2},{n:99,pts:0}],PTYPES:[],canEditP:()=>true,svP(){},paint(){},messages:[],fl(s){c.messages.push(s);}};vm.createContext(c);vm.runInContext(html.slice(html.indexOf('function doSavePenalty(){'),html.indexOf('function delPenalty(')),c);return c;}
test('ビニ的貼りは枚数×1点を保存し枚数も履歴に残す',()=>{const c=setup();c.penForm.targetCount='7';c.doSavePenalty();assert.equal(c.P[0].pts,7);assert.equal(c.P[0].targetCount,7);assert.equal(c.penForm.targetCount,1);});
test('空・0・負数・小数・非数・安全範囲外は保存しない',()=>{for(const n of ['',0,-1,1.5,'abc',Infinity,Number.MAX_SAFE_INTEGER+1]){const c=setup();c.penForm.targetCount=n;c.doSavePenalty();assert.equal(c.P.length,0);assert.match(c.messages[0],/整数/);}});
test('他の消化方法と既存記録の点数は変更しない',()=>{const c=setup();c.P.push({wtype:1,pts:1});c.penForm.wtype=2;c.penForm.targetCount=7;c.doSavePenalty();assert.equal(c.P[0].pts,1);assert.equal(c.P[1].pts,2);assert.equal(c.P[1].targetCount,undefined);});
test('編集権限のない利用者は記録できない',()=>{const c=setup();c.canEditP=()=>false;c.doSavePenalty();assert.equal(c.P.length,0);});
