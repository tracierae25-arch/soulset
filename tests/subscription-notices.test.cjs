const test=require('node:test'),assert=require('node:assert/strict');
const {planSubscriptionNotices}=require('../supabase/functions/_shared/subscription-notices.ts');
const day=86400, due=Date.parse('2027-07-01T12:00:00Z')/1000;
const base={subscriptionId:'sub_fixture',livemode:false,state:'active',cadence:'yearly',dueAt:due,followingDueAt:due+365*day,amountPence:3599,previousAmountPence:3499,followingAmountPence:3599,cancelAt:null,cancelAtPeriodEnd:false,now:due-40*day};
test('annual notices are distinct, early, include price comparison, due date and online cancellation',()=>{
 const p=planSubscriptionNotices(base);assert.deepEqual(p.notices.map(n=>(due-n.sendAt)/day),[30,7]);assert.equal(new Set(p.notices.map(n=>n.key)).size,2);
 assert.match(p.notices[0].body,/£35\.99/);assert.match(p.notices[0].body,/£34\.99/);assert.match(p.notices[0].body,/£1\.00 higher/);assert.match(p.notices[0].body,/1 July 2027/);assert.match(p.notices[0].body,/https:\/\/soulsetapp\.co\.uk/);assert.match(p.notices[0].body,/13:00 UK time/);
});
test('monthly and trial reminders use the proposed timing and avoid repeat trial assumptions',()=>{
 let p=planSubscriptionNotices({...base,cadence:'monthly',amountPence:499});assert.equal(p.notices.length,1);assert.equal(p.notices[0].sendAt,due-7*day);
 p=planSubscriptionNotices({...base,state:'trialing',now:due-7*day,previousAmountPence:null});assert.deepEqual(p.notices.map(n=>(due-n.sendAt)/day),[5,2]);assert.match(p.notices[0].body,/trial is ending/);assert.match(p.notices[0].body,/no previous renewal/);
 p=planSubscriptionNotices({...base,state:'trialing',cadence:'monthly',now:due-7*day});assert.equal(p.notices[0].sendAt,due-4*day);
});
test('already sent, missed or canceled notices are not silently duplicated or sent late',()=>{
 let p=planSubscriptionNotices(base);const first=p.notices[0].key;
 p=planSubscriptionNotices(base,new Set([first]));assert.equal(p.notices.length,1);assert.notEqual(p.notices[0].key,first);
 p=planSubscriptionNotices({...base,now:due-10*day});assert.equal(p.overdue.length,1);assert.equal(p.notices.length,1);
 for(const variant of [{cancelAt:due},{cancelAtPeriodEnd:true},{state:'canceled'},{state:'past_due'}])assert.equal(planSubscriptionNotices({...base,...variant}).notices.length,0);
});
test('blocks live, invalid and already-due payment details',()=>{
 for(const variant of [{livemode:true},{followingDueAt:due},{amountPence:NaN},{now:due},{subscriptionId:'fake'},{previousAmountPence:-1},{cancelAt:NaN},{cancelAt:due+day}]){const p=planSubscriptionNotices({...base,...variant});assert.ok(p.blocked);assert.equal(p.notices.length,0);}
});
