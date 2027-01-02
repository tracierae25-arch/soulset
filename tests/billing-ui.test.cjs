const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1].replace(/boot\(\);\s*$/,'');
function harness(){
 const nodes=new Map(),store=new Map(),calls=[],navigations=[];
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){}},addEventListener(){}});return nodes.get(id)};
 const context=vm.createContext({console,URL,location:{origin:'http://localhost:8000',assign:url=>navigations.push(url)},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},document:{getElementById:node},navigator:{},setTimeout(){},clearTimeout(){},calls,fetch:async()=>({ok:true,json:async()=>({premium:false,status:'none'})})});
 vm.runInContext(source,context);
 vm.runInContext(`billingRerender=()=>{};toast=()=>{};closeSheet=()=>{};billingClient={auth:{
 signUp:async(o)=>{calls.push(['signup',o]);return {data:{session:null},error:null}},
 signInWithPassword:async(o)=>{calls.push(['signin',o]);return {data:{session:{}},error:null}},
 resetPasswordForEmail:async(e,o)=>{calls.push(['reset',e,o]);return {data:{},error:null}},
 updateUser:async(o)=>{calls.push(['recover',o]);return {data:{},error:null}},
 signOut:async()=>({error:null}),
 getSession:async()=>({data:{session:{access_token:'dummy-token'}},error:null})
 }};`,context);
 return {node,calls,store,navigations,context,run:s=>vm.runInContext(s,context)};
}
test('sandbox signup and password reset use the exact local callback; password recovery updates account',async()=>{
 const h=harness();h.node('billingEmail').value='synthetic@example.com';h.node('billingPassword').value='not-a-real-password';
 for(const mode of ['signup','reset','signin','recovery'])await h.run("submitAccount({preventDefault(){}},'"+mode+"')");
 assert.equal(h.calls[0][1].options.emailRedirectTo,'http://localhost:8000/');
 assert.equal(h.calls[1][2].redirectTo,'http://localhost:8000/');
 assert.equal(h.calls[2][0],'signin');assert.equal(h.calls[3][0],'recover');
 assert.equal(h.node('billingSubmit').disabled,false);
});
test('local flags cannot unlock sandbox Premium; verified membership, cancellation and error update access',async()=>{
 const h=harness();h.run('S.premium=true;save();billingUser={id:"synthetic"}');assert.equal(h.run('hasPremium()'),false);
 h.run('billingRequest=async()=>({premium:true,status:"trialing"})');await h.run('refreshMembership(false)');assert.equal(h.run('hasPremium()'),true);
 h.run('billingRequest=async()=>({premium:false,status:"canceled"})');await h.run('refreshMembership(false)');assert.equal(h.run('hasPremium()'),false);
 h.run('billingRequest=async()=>({premium:"true",status:"trialing"})');await h.run('refreshMembership(false)');assert.equal(h.run('hasPremium()'),false);
 h.run('billingRequest=async()=>{throw Error("offline")}');await h.run('refreshMembership(false)');assert.equal(h.run('hasPremium()'),false);assert.equal(h.run('membership.status'),'unavailable');
});
test('late membership response cannot restore Premium after sign-out',async()=>{
 const h=harness();h.run('billingUser={id:"synthetic"};billingRequest=()=>new Promise(r=>{globalThis.finish=r})');
 const pending=h.run('refreshMembership(false)');await h.run('signOutBilling()');h.run('finish({premium:true,status:"active"})');await pending;
 assert.equal(h.run('hasPremium()'),false);assert.equal(h.run('billingUser'),null);
});
test('checkout rejects unexpected destinations; accepts HTTPS Stripe sandbox checkout URL',async()=>{
 const h=harness();h.run('billingUser={id:"synthetic"};billingRequest=async()=>({url:"https://example.com/"})');
 await h.run('billingAction("checkout","yearly")');assert.equal(h.navigations.length,0);
 h.run('billingRequest=async()=>({url:"https://checkout.stripe.com/c/pay/cs_test_dummy"})');
 await h.run('billingAction("checkout","yearly")');assert.equal(h.navigations.length,1);
});


test('checkout rejects live sessions, wrong action hosts, credentials and stale account redirects',async()=>{
 const h=harness();h.run('billingUser={id:"synthetic"}');
 for(const url of ["https://checkout.stripe.com/c/pay/cs_live_dummy","https://billing.stripe.com/p/session/test_dummy","https://user@checkout.stripe.com/c/pay/cs_test_dummy","https://checkout.stripe.com:8443/c/pay/cs_test_dummy"]){
  h.context.testUrl=url;h.run('billingRequest=async()=>({url:testUrl})');
  await h.run('billingAction("checkout","yearly")');
 }
 assert.equal(h.navigations.length,0);
 h.run('billingRequest=()=>new Promise(r=>{globalThis.finish=r})');
 const pending=h.run('billingAction("checkout","yearly")');await h.run('signOutBilling()');
 h.run('finish({url:"https://checkout.stripe.com/c/pay/cs_test_dummy"})');await pending;
 assert.equal(h.navigations.length,0);
});

test('actual Stripe hosted checkout and sandbox portal URL shapes are accepted; live portal is rejected',async()=>{
 const h=harness();h.run('billingUser={id:"synthetic"}');
 for(const [action,url,accepted] of [
 ["checkout","https://checkout.stripe.com/g/pay/cs_test_dummy#fixture",true],
 ["portal","https://billing.stripe.com/p/session?secret=test_fixture",true],
 ["portal","https://billing.stripe.com/p/session?secret=live_fixture",false],
 ["portal","https://billing.stripe.com/p/session",false],
 ["checkout","https://checkout.stripe.com/g/pay/cs_live_dummy",false]]){
  const before=h.navigations.length;h.context.testUrl=url;h.run('billingRequest=async()=>({url:testUrl})');await h.run('billingAction("'+action+'","yearly")');assert.equal(h.navigations.length-before,Number(accepted));
 }
});
test('scheduled cancellation displays the end date for verified Premium only',()=>{
 const h=harness();h.run('membership={premium:true,status:"active",accessEndsAt:Date.now()/1000+86400}');assert.match(h.run('billingCard()'),/Cancellation scheduled. Premium access ends on/);
 h.run('membership.premium=false');assert.doesNotMatch(h.run('billingCard()'),/Cancellation scheduled/);
});

test('premium cannot remain unlocked beyond the verified cancellation deadline',()=>{
 const h=harness();h.run('membership={premium:true,status:"active",accessEndsAt:Date.now()/1000-1}');
 assert.equal(h.run('hasPremium()'),false);assert.doesNotMatch(h.run('billingCard()'),/Cancellation scheduled/);
 h.run('membership.accessEndsAt="invalid"');assert.equal(h.run('hasPremium()'),false);
 h.run('membership.accessEndsAt=Date.now()/1000+86400');assert.equal(h.run('hasPremium()'),true);
});
