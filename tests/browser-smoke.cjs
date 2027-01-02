/* Real Chromium rendering and UI exercise, with all external payment/auth calls mocked.
 * Run only in an isolated development checkout. No real credentials, cards or API writes. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const allowedFiles=new Set(['index.html','manifest.webmanifest','icon-192.png','icon-512.png','icon-512-maskable.png','terms.html','privacy.html']);
const mime={'.html':'text/html; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png'};
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
 if(req.method!=='GET'||!allowedFiles.has(name)){res.writeHead(404);res.end();return;}
 fs.readFile(path.join(root,name),(e,bytes)=>{if(e){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Type':mime[path.extname(name)],'Cache-Control':'no-store'});res.end(bytes);});
});
const mockSdk=`
export function createClient(){
 const key="soulset-ci-fake-session";
 const session={access_token:"test-fixture-only",user:{id:"synthetic-browser-test",email:"synthetic@example.invalid"}};
 let callback=()=>{};
 const current=()=>localStorage.getItem(key)?session:null;
 return {auth:{
  onAuthStateChange(fn){callback=fn;setTimeout(()=>fn("INITIAL_SESSION",current()),0);return {data:{subscription:{unsubscribe(){}}}};},
  async getSession(){return {data:{session:current()},error:null};},
  async signInWithPassword(){localStorage.setItem(key,"1");callback("SIGNED_IN",session);return {data:{session},error:null};},
  async signUp(){return {data:{session:null},error:null};},
  async resetPasswordForEmail(){return {data:{},error:null};},
  async updateUser(){return {data:{user:session.user},error:null};},
  async signOut(){localStorage.removeItem(key);callback("SIGNED_OUT",null);return {error:null};}
 }};
}
`;
const home='http://localhost:8000';
const demo='http://localhost:8001';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info'};
const json=(route,obj,status=200)=>route.fulfill({status,headers:cors,contentType:'application/json',body:JSON.stringify(obj)});
async function prepare(context,billing){
 const errors=[];
 context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin===home||u.origin===demo)return route.continue();
  if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('@supabase/supabase-js@'))return route.fulfill({status:200,headers:cors,contentType:'text/javascript',body:mockSdk});
  if(u.hostname==='nyeuidnbhrgxjylaanfk.supabase.co'&&u.pathname==='/functions/v1/soulset-billing'){
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
   assert.equal(req.method(),'POST');assert.equal(req.headers().authorization,'Bearer test-fixture-only');
   const data=req.postDataJSON();billing.calls.push(data);
   if(data.action==='status')return json(route,billing.state);
   if(data.action==='checkout')return json(route,{url:'https://checkout.stripe.com/g/pay/cs_test_browserfixture',plan:data.plan});
   if(data.action==='portal')return json(route,{url:'https://billing.stripe.com/p/session?secret=test_browserfixture'});
   return json(route,{error:'fixture'},400);
  }
  if(u.hostname==='checkout.stripe.com'&&u.pathname==='/g/pay/cs_test_browserfixture'){
   assert.equal(billing.calls.at(-1).action,'checkout');
   return route.fulfill({status:200,contentType:'text/html',body:'<html><head><title>FAKE checkout (no card)</title></head><body><h1>Simulated checkout only</h1><a href="'+home+'/?billing=returned">Return to Soulset</a></body></html>'});
  }
  if(u.hostname==='billing.stripe.com'&&u.pathname==='/p/session'&&u.searchParams.get('secret')==='test_browserfixture'){
   return route.fulfill({status:200,contentType:'text/html',body:'<html><body><h1>Simulated billing portal only</h1><a href="'+home+'/?billing=returned">Return to Soulset</a></body></html>'});
  }
  // Fonts and any other external resource are blocked, not contacted.
  return route.abort();
 });
 return errors;
}
async function onboard(page,origin){
 await page.goto(origin,{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'Begin ✦'}).click();
 await page.getByRole('button',{name:'Beautiful ✦'}).click();
 await page.getByPlaceholder('Your name').fill('Browser test');
 await page.getByRole('button',{name:'Enter Soulset ✦'}).click();
 await page.locator('#s-today').waitFor({state:'visible'});
}
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const nav=(page,name)=>page.locator('#nav').getByRole('button',{name,exact:true});
async function checkNoOverflow(page){
 const dimensions=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,page:document.documentElement.scrollWidth,scroll:document.getElementById('scroll').scrollWidth,client:document.getElementById('scroll').clientWidth}));
 assert.ok(dimensions.page<=dimensions.viewport+1,JSON.stringify(dimensions));
 assert.ok(dimensions.scroll<=dimensions.client+1,JSON.stringify(dimensions));
}
async function demoTest(browser,viewport){
 const fixture={calls:[],state:{premium:false,status:'none'}};
 const context=await browser.newContext({viewport,reducedMotion:'reduce',acceptDownloads:true,serviceWorkers:'block'});
 const errors=await prepare(context,fixture),page=await context.newPage();
 try{
  await onboard(page,demo);
  await button(page,'I affirm this ✦').click();
  await button(page,'Very low').click();
  await page.getByLabel('Daily reflection',{exact:true}).fill('A fictional reflection');
  await nav(page,'Gratitude').click();
  await page.getByLabel('Gratitude 1',{exact:true}).fill('A fictional cup of tea');
  await button(page,"Save today's gratitude ✦").click();
  await nav(page,'Home').click();
  assert.match(await page.locator('#ritualProgress').innerText(),/4 of 4/);
  await nav(page,'Me').click();
  await page.getByRole('heading',{name:'Your last 30 days'}).waitFor({state:'visible'});
  await page.getByLabel('Daily reminder time').fill('19:30');
  const [download]=await Promise.all([page.waitForEvent('download'),button(page,'Add to my calendar').click()]);
  assert.equal(download.suggestedFilename(),'soulset-daily-reminder.ics');
  const ics=fs.readFileSync(await download.path(),'utf8');assert.match(ics,/RRULE:FREQ=DAILY/);assert.match(ics,/DTSTART:\d{8}T193000/);
  await checkNoOverflow(page);
  await nav(page,'Vision').click();await button(page,'Unlock with Premium ✦').click();
  assert.match(await page.locator('#sheet').innerText(),/No payment details/);
  const dialog=page.getByRole('dialog');await dialog.waitFor({state:'visible'});
  assert.ok(await dialog.getAttribute('aria-labelledby'));
  await page.keyboard.press('Tab');
  assert.equal(await dialog.evaluate(el=>el.contains(document.activeElement)),true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await dialog.evaluate(el=>el.contains(document.activeElement)),true);
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.equal(await button(page,'Unlock with Premium ✦').evaluate(el=>el===document.activeElement),true);
  await button(page,'Unlock with Premium ✦').click();
  await button(page,'Unlock test preview ✦').click();
  await page.locator('#s-vision .lockcard').waitFor({state:'hidden'});
  await checkNoOverflow(page);
  assert.equal(fixture.calls.length,0,'demo must not call any payment endpoint');
  assert.deepEqual(errors,[]);
  console.log('PASS demo '+viewport.width+'x'+viewport.height+': onboarding, journal, mood, review, calendar download, Premium demo navigation, overflow and JS checks');
 }finally{await context.close();}
}
async function sandboxTest(browser){
 const fixture={calls:[],state:{premium:false,status:'none',hasOpen:false}};
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
 const errors=await prepare(context,fixture),page=await context.newPage();
 try{
  await onboard(page,home);await nav(page,'Me').click();
  await button(page,'Sign in or create account').click();
  await page.getByLabel('Email address').fill('synthetic@example.invalid');
  await page.getByLabel('Password',{exact:true}).fill('fake-fixture-password');
  await button(page,'Sign in').click();
  await button(page,'Test membership').waitFor({state:'visible'});
  await button(page,'Test membership').click();
  await button(page,'Test annual checkout').click();
  await page.getByRole('heading',{name:'Simulated checkout only'}).waitFor({state:'visible'});
  assert.equal(fixture.calls.find(x=>x.action==='checkout').plan,'yearly');
  fixture.state={premium:true,status:'trialing',hasOpen:true};
  await page.getByRole('link',{name:'Return to Soulset'}).click();
  await nav(page,'Me').click();await page.getByText('Test Premium access is verified.',{exact:true}).waitFor({state:'visible'});
  await nav(page,'Vision').click();await page.locator('#s-vision .lockcard').waitFor({state:'hidden'});
  await nav(page,'Me').click();await button(page,'Test membership').click();await button(page,'Manage test subscription').click();
  await page.getByRole('heading',{name:'Simulated billing portal only'}).waitFor({state:'visible'});
  fixture.state={premium:false,status:'canceled',hasOpen:false};
  await page.getByRole('link',{name:'Return to Soulset'}).click();
  await nav(page,'Me').click();await page.getByText('No verified Premium access.',{exact:true}).waitFor({state:'visible'});
  await nav(page,'Vision').click();await button(page,'Unlock with Premium ✦').waitFor({state:'visible'});
  await nav(page,'Me').click();await button(page,'Sign out').click();await button(page,'Sign in or create account').waitFor({state:'visible'});
  await checkNoOverflow(page);assert.deepEqual(errors,[]);
  console.log('PASS sandbox UI with mocked endpoints only: sign-in, annual checkout redirect, trial entitlement, portal cancellation, Premium revocation and sign-out');
 }finally{await context.close();}
}
(async()=>{
 const demoServer=http.createServer(server.listeners('request')[0]);
 let browser;
 try{
  await Promise.all([new Promise((resolve,reject)=>server.once('error',reject).listen(8000,resolve)),new Promise((resolve,reject)=>demoServer.once('error',reject).listen(8001,resolve))]);
  browser=await chromium.launch({headless:true});
  for(const viewport of [{width:360,height:740},{width:390,height:844},{width:768,height:1024},{width:1440,height:900}])await demoTest(browser,viewport);
  await sandboxTest(browser);
 }finally{await browser?.close();server.close();demoServer.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
