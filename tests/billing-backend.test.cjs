const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const root=path.join(__dirname,'..','supabase','functions');
function source(file){return stripTypeScriptTypes(fs.readFileSync(path.join(root,file),'utf8').replace(/^import .*;\s*$/gm,'').replace(/^export /gm,''),{mode:'strip'});}
const ids={monthly:'price_1UsUmmGTXtI7ZG9kGjNM4jqh',yearly:'price_1UsUmvGTXtI7ZG9k2Kid8K04'};
const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers});
function makeHandler(file,env){
 const c=vm.createContext({Request,Response,URL,console,Date,JSON,encodeURIComponent,Math,...env,Deno:{serve:fn=>{env.handler=fn;}}});
 vm.runInContext(source(file),c);
 return env.handler;
}
function request(action,plan,origin='http://localhost:8000'){
 return new Request('http://function.test/',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action,plan})});
}
function billingHarness(overrides={}){
 const calls=[],a={user_id:'fake-user',stripe_customer_id:'fake-customer'};
 const stripe={checkout:{sessions:{create:async(p,o)=>{calls.push({p,o});return{id:'cs_test_fake',url:'https://checkout.stripe.com/c/pay/cs_test_fake',livemode:false};},retrieve:async()=>({livemode:false,status:'open',url:'https://checkout.stripe.com/c/pay/cs_test_fake'})}}};
 const env={PRICES:ids,PORTAL:'fake-portal',json,origin:()=> 'http://localhost:8000',stripeClient:()=>stripe,user:async()=>({id:'fake-user'}),accountBy:async()=>a,ensureAccount:async()=>a,refresh:async()=>({hasOpen:false,everSubscribed:false,status:'none'}),db:async()=>({checkout_attempt:'fake-reservation',checkout_plan:'yearly',checkout_expires_at:new Date(Date.now()+2700000).toISOString()}),patchAccount:async(id,p)=>calls.push({id,p}),...overrides};
 return {handler:makeHandler('soulset-billing/index.ts',env),calls};
}
test('annual checkout selects annual price and eligible seven-day trial, uses stable idempotency and test-only origin',async()=>{
 const {handler,calls}=billingHarness();
 const r=await handler(request('checkout','yearly'));assert.equal(r.status,200);
 const {p,o}=calls[0];assert.equal(p.line_items[0].price,ids.yearly);assert.equal(p.subscription_data.trial_period_days,7);assert.equal(p.success_url,'http://localhost:8000/?billing=returned');assert.equal(p.mode,'subscription');assert.equal(o.idempotencyKey,'soulset-dev-checkout-fake-reservation');
 assert.equal(calls[1].p.stripe_session_id,'cs_test_fake');
});
test('previous subscriber does not receive duplicate trial; repeat request reuses existing checkout',async()=>{
 let h=billingHarness({refresh:async()=>({hasOpen:false,everSubscribed:true,status:'canceled'})});
 assert.equal((await h.handler(request('checkout','yearly'))).status,200);assert.equal(h.calls[0].p.subscription_data,undefined);
 h=billingHarness({db:async()=>({checkout_attempt:'reserved',checkout_plan:'yearly',stripe_session_id:'cs_test_existing'})});
 const r=await h.handler(request('checkout','monthly'));assert.equal(r.status,200);assert.equal((await r.json()).plan,'yearly');assert.equal(h.calls.length,0);
});
test('anonymous, production origin, invalid plan, active or review-state checkout are denied',async()=>{
 const checks=[
 [billingHarness({user:async()=>null}),request('checkout','yearly'),401],
 [billingHarness(),request('checkout','yearly','https://soulsetapp.co.uk'),403],
 [billingHarness(),request('checkout','other'),400],
 [billingHarness({refresh:async()=>({hasOpen:true,status:'active'})}),request('checkout','yearly'),409],
 [billingHarness({refresh:async()=>({hasOpen:false,status:'review'})}),request('checkout','yearly'),409],
 ];
 for(const [h,r,status] of checks){assert.equal((await h.handler(r)).status,status);assert.equal(h.calls.length,0);}
});
function webhookHarness(event,{badSignature=false,duplicate=false,refreshFails=false}={}){
 const calls=[];
 const env={Stripe:{createSubtleCryptoProvider:()=>({})},json,env:()=> 'fake-signing-secret',stripeClient:()=>({webhooks:{constructEventAsync:async()=>{if(badSignature)throw Error('signature');return event;}},charges:{retrieve:async()=>({customer:'fake-customer'})}}),accountBy:async()=>({user_id:'fake-user',stripe_session_id:'cs_test_fake'}),db:async(p,method)=>{if(method==='POST')calls.push('recorded');return duplicate?[{event_id:'fake-event'}]:[]},patchAccount:async(id,p)=>calls.push(p),refresh:async()=>{calls.push('refreshed');if(refreshFails)throw Error('offline');}};
 return {handler:makeHandler('soulset-webhook/index.ts',env),calls};
}
const event=(type,extra={})=>({id:'fake-event',type,livemode:false,data:{object:{customer:'fake-customer',...extra}}});
const hookRequest=(signature=true)=>new Request('http://function.test/',{method:'POST',headers:signature?{'Stripe-Signature':'fake'}:{},body:'{}'});
test('webhooks reject unsigned, invalid-signature and live events; duplicate event does not mutate state',async()=>{
 for(const [h,req,status] of [[webhookHarness(event('invoice.paid')),hookRequest(false),400],[webhookHarness(event('invoice.paid'),{badSignature:true}),hookRequest(),400],[webhookHarness({...event('invoice.paid'),livemode:true}),hookRequest(),400],[webhookHarness(event('invoice.paid'),{duplicate:true}),hookRequest(),200]]){
  assert.equal((await h.handler(req)).status,status);assert.equal(h.calls.length,0);
 }
});
test('invoice failure and cancellation reconcile state; full refund flags review, retry does not record failed event',async()=>{
 for(const type of ['invoice.payment_failed','customer.subscription.deleted','invoice.paid']){
  const h=webhookHarness(event(type));assert.equal((await h.handler(hookRequest())).status,200);assert.deepEqual(h.calls,['refreshed','recorded']);
 }
 const h=webhookHarness(event('charge.refunded',{refunded:true}));assert.equal((await h.handler(hookRequest())).status,200);assert.equal(h.calls[0].risk_review,true);
 const f=webhookHarness(event('invoice.paid'),{refreshFails:true});assert.equal((await f.handler(hookRequest())).status,503);assert.deepEqual(f.calls,['refreshed']);
});
test('server membership refresh grants only unexpired trials and paid active invoices, rejects failed/refunded/cancelled states',async()=>{
 const c=vm.createContext({Date,URL,Response,console});
 vm.runInContext(source('_shared/billing.ts'),c);
 const run=async(status,{paid=true,risk=false,trialEnd=Date.now()/1000+1000,cancelAt=null,invoiceMode=false,invoiceCustomer="fake",mapping=true,accountCustomer="fake"}={})=>{
  c.sub={status,cancel_at:cancelAt,trial_end:trialEnd,latest_invoice:'fake-invoice',livemode:false,items:{data:[{price:{id:ids.yearly}}]}};
  c.risk=risk;c.paid=paid;c.invoiceMode=invoiceMode;c.invoiceCustomer=invoiceCustomer;c.mapping=mapping;c.accountCustomer=accountCustomer;
  return vm.runInContext(`accountBy=async()=>mapping?({risk_review:risk,stripe_customer_id:accountCustomer}):null;patchAccount=async()=>{};refresh({subscriptions:{list:async function*(){yield sub;}},invoices:{retrieve:async()=>({status:paid?"paid":"open",livemode:invoiceMode,customer:invoiceCustomer})}},{user_id:"fake",stripe_customer_id:"fake",risk_review:false})`,c);
 };
 assert.equal((await run('active')).premium,true);
 assert.equal((await run('active',{paid:false})).premium,false);
 assert.equal((await run('trialing')).premium,true);
 assert.equal((await run('trialing',{trialEnd:Date.now()/1000-1000})).premium,false);
 for(const s of ['past_due','unpaid','incomplete','paused','canceled'])assert.equal((await run(s)).premium,false);
 assert.equal((await run('active',{risk:true})).premium,false);
 const end=Math.floor(Date.now()/1000)+86400;
 const scheduled=await run('active',{cancelAt:end});assert.equal(scheduled.premium,true);assert.equal(scheduled.accessEndsAt,end);
 assert.equal((await run('active',{cancelAt:end-172800})).premium,false);
 assert.equal((await run('active')).accessEndsAt,null);
 for(const variant of [{invoiceMode:true},{invoiceCustomer:'other'},{mapping:false},{accountCustomer:'other'}])await assert.rejects(run('active',variant),/mismatch|mapping changed/);

});
