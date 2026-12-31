const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1].replace(/boot\(\);\s*$/,'');
function harness(){
 const nodes=new Map(),store=new Map();
 const c=vm.createContext({console,localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},document:{getElementById:id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:'',style:{},addEventListener(){}});return nodes.get(id)}},navigator:{},setTimeout(){},clearTimeout(){}});
 vm.runInContext(source,c);return x=>vm.runInContext(x,c);
}
test('expanded content has at least 20 affirmations per style and 30 original reflection options',()=>{
 const r=harness();
 assert.equal(r('Object.values(AFFIRMATIONS).every(a=>a.length>=20 && new Set(a).size===a.length)'),true);
 assert.equal(r('PROMPTS.length>=30 && new Set(PROMPTS).size===PROMPTS.length'),true);
});
test('30-day review includes mood zero and habit-only days, excludes older data and empty entries',()=>{
 const r=harness();
 r(`S.days={};S.habits=[{log:{"2026-12-02":true,"2026-12-01":true,"2026-12-31":true}}];
 S.days["2026-12-31"]={gratitude:["tea"," ","book"],reflection:"a thought",affirmDone:true,mood:0};
 S.days["2026-12-30"]={gratitude:[""],reflection:" ",affirmDone:false,mood:null};
 S.days["2026-12-01"]={gratitude:["outside window"],reflection:"old",affirmDone:true,mood:4};`);
 const result=JSON.parse(r('JSON.stringify(monthReview(new Date(2026,11,31,12)))'));
 assert.deepEqual(result,{days:2,checkins:1,gratitudes:2,reflections:1,affirmations:1,habits:2});
});
test('calendar reminder uses local time, starts tomorrow if time passed, repeats daily and requests alarm',()=>{
 const r=harness();
 const event=r("calendarReminder('20:00',new Date(2026,11,31,21))");
 assert.match(event,/DTSTART:20270101T200000\r\n/);
 assert.match(event,/RRULE:FREQ=DAILY\r\n/);
 assert.match(event,/BEGIN:VALARM\r\n/);
 assert.match(event,/TRIGGER:PT0M\r\n/);
 assert.match(r("calendarReminder('20:00',new Date(2026,11,31,19))"),/DTSTART:20261231T200000/);
 assert.throws(()=>r("calendarReminder('25:00')"),/valid time/);
 assert.throws(()=>r("calendarReminder('12:00\\r\\nSUMMARY:Injected')"),/valid time/);
});
