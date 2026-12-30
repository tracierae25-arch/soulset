const vm = require('node:vm');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1].replace(/boot\(\);\s*$/,'');
const storage=new Map(), nodes=new Map();
const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){}},addEventListener(){}});return nodes.get(id)};
let exported;
function newContext(){
 const c=vm.createContext({console,Blob,URL:{createObjectURL:b=>{exported=b;return 'blob:test';},revokeObjectURL(){}},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},document:{getElementById:node,createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}},navigator:{},setTimeout(){},clearTimeout(){}});
 vm.runInContext(src,c);
 vm.runInContext('stars=()=>{};showOnb=()=>{globalThis.onboardShown=true};startApp=()=>{globalThis.appStarted=true;save()};render=()=>{};updatePremChip=()=>{};toast=()=>{};closeSheet=()=>{};',c);
 return c;
}
async function main(){
 let c=newContext();vm.runInContext('boot()',c);assert.equal(c.onboardShown,true);
 vm.runInContext('finishOnb()',c);assert.equal(c.appStarted,true);
 assert.equal(JSON.parse(storage.get('soulset:development:v1')).onboarded,true);
 c=newContext();vm.runInContext('boot()',c);assert.equal(c.appStarted,true);assert.equal(c.onboardShown,undefined);
 assert.match(vm.runInContext('ritualProgressMarkup()',c),/0 of 4/);
 vm.runInContext('day().affirmDone=true;day().mood=0;saveReflectionDraft("A quiet moment");saveGratitudeDraft(0,"A cup of tea")',c);
 assert.match(vm.runInContext('ritualProgressMarkup()',c),/4 of 4/);
 assert.match(vm.runInContext('moodWeekMarkup()',c),/Very low/);
 c=newContext();assert.match(vm.runInContext('ritualProgressMarkup()',c),/4 of 4/);
 vm.runInContext('openPaywall()',c);assert.ok(node('sheet').innerHTML.includes('No payment details'));
 vm.runInContext('previewPlan="monthly";demoUnlock()',c);
 assert.equal(JSON.parse(storage.get('soulset:development:v1')).previewPlan,'monthly');
 assert.equal(JSON.parse(storage.get('soulset:development:v1')).premium,true);
 vm.runInContext('S.visions=[{id:"example",type:"photo"}];idbGet=async()=> "data:image/jpeg;base64,AAAA";',c);
 await vm.runInContext('exportData()',c);
 const backup=JSON.parse(await exported.text());
 assert.equal(backup.images.example,'data:image/jpeg;base64,AAAA');
 assert.equal(backup.data.premium,undefined);assert.equal(backup.missingImages.length,0);
 vm.runInContext('manageSub()',c);assert.equal(JSON.parse(storage.get('soulset:development:v1')).premium,false);
 assert.ok(!src.includes('buy.stripe.com'));assert.ok(!src.includes('handleReturn'));assert.equal(storage.has('soulset:v1'),false);
 console.log('PASS: guest onboarding, paywall, preview unlock/revoke, photo backup, daily ritual progress, mood history, draft persistence, isolated storage and no live checkout.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
