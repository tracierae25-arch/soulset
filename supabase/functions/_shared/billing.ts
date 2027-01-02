import Stripe from "npm:stripe@23.4.0";
export const PRICES={monthly:"price_1UsUmmGTXtI7ZG9kGjNM4jqh",yearly:"price_1UsUmvGTXtI7ZG9k2Kid8K04"} as const;
export const PORTAL="bpc_1UsUn2GTXtI7ZG9k3eXufouP";
export const env=(k:string)=>{const v=Deno.env.get(k);if(!v)throw new Error("missing configuration");return v;};
export const stripeClient=()=>{const key=env("STRIPE_TEST_RESTRICTED_KEY");if(!key.startsWith("rk_test_"))throw new Error("sandbox restricted key required");return new Stripe(key,{apiVersion:"2026-12-16.endive",httpClient:Stripe.createFetchHttpClient()});};
export const json=(obj:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(obj),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store",...headers}});
export function origin(){
 const u=new URL(env("SOULSET_DEV_ORIGIN"));
 if(u.hostname==="soulsetapp.co.uk"||u.hostname==="www.soulsetapp.co.uk"||u.pathname!=="/"||u.search||u.hash||u.username||u.password||(!["http:","https:"].includes(u.protocol))||(u.protocol==="http:"&&!["localhost","127.0.0.1"].includes(u.hostname)))throw new Error("invalid dev origin");
 return u.origin;
}
export async function db(path:string,method="GET",data?:unknown,prefer?:string){
 const key=env("SUPABASE_SERVICE_ROLE_KEY");
 const r=await fetch(env("SUPABASE_URL")+"/rest/v1/"+path,{method,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(prefer?{Prefer:prefer}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});
 if(!r.ok)throw new Error("database request failed");return r.status===204?null:await r.json().catch(()=>null);
}
export async function user(req:Request){
 const token=req.headers.get("Authorization");if(!token?.startsWith("Bearer "))return null;
 const r=await fetch(env("SUPABASE_URL")+"/auth/v1/user",{headers:{apikey:env("SUPABASE_ANON_KEY"),Authorization:token}});
 if(!r.ok)return null;const u=await r.json();return u.id&&u.email_confirmed_at?u:null;
}
export const filter=(field:string,id:string)=>field+"=eq."+encodeURIComponent(id);
export async function accountBy(field:string,id:string){return (await db("billing_accounts?"+filter(field,id)))[0]||null;}
export async function patchAccount(id:string,data:unknown){await db("billing_accounts?"+filter("user_id",id),"PATCH",data,"return=minimal");}
export async function ensureAccount(stripe:Stripe,u:{id:string}){
 let a=await accountBy("user_id",u.id);if(a?.stripe_customer_id)return a;
 await db("billing_accounts?on_conflict=user_id","POST",{user_id:u.id},"resolution=ignore-duplicates,return=minimal");
 const c=await stripe.customers.create({metadata:{app:"soulset",environment:"development",user_id:u.id}},{idempotencyKey:"soulset-dev-customer-"+u.id});
 if(c.livemode)throw new Error("unexpected live customer");
 await patchAccount(u.id,{stripe_customer_id:c.id});
 a=await accountBy("user_id",u.id);if(!a?.stripe_customer_id)throw new Error("customer mapping missing");return a;
}
export async function subscriptions(stripe:Stripe,cid:string){
 const subs=[];
 for await(const s of stripe.subscriptions.list({customer:cid,status:"all",limit:100})){
   if(s.livemode!==false)throw new Error("unexpected live subscription");
   if(s.items.data.some(i=>Object.values(PRICES).includes(i.price.id as typeof PRICES[keyof typeof PRICES])))subs.push(s);
 }
 return subs;
}
export function classify(subs:Stripe.Subscription[],risk:boolean){
 const active=subs.find(s=>s.status==="active"||s.status==="trialing");
 return {premium:Boolean(active)&&!risk,status:risk?"review":active?.status||subs[0]?.status||"none",everSubscribed:subs.length>0,hasOpen:subs.some(s=>["active","trialing","past_due","unpaid","incomplete","paused"].includes(s.status))};
}
export async function refresh(stripe:Stripe,a:{user_id:string;stripe_customer_id:string;risk_review:boolean}){
 const subs=await subscriptions(stripe,a.stripe_customer_id);
 const eligible=[];
 for(const s of subs){
   if(s.cancel_at&&s.cancel_at<=Date.now()/1000)continue;
   if(s.status==="trialing"){
     if(s.trial_end&&s.trial_end>Date.now()/1000)eligible.push(s);
   }else if(s.status==="active"){
     const id=typeof s.latest_invoice==="string"?s.latest_invoice:s.latest_invoice?.id;
     if(id){
       const invoice=await stripe.invoices.retrieve(id);
       const customer=typeof invoice.customer==="string"?invoice.customer:invoice.customer?.id;
       if(invoice.livemode!==false||customer!==a.stripe_customer_id)throw new Error("invoice ownership or mode mismatch");
       if(invoice.status==="paid")eligible.push(s);
     }
   }
 }
 // Recheck ownership and refund/dispute flags after slow Stripe requests.
 const latest=await accountBy("user_id",a.user_id);
 if(!latest||latest.stripe_customer_id!==a.stripe_customer_id||typeof latest.risk_review!=="boolean")throw new Error("billing mapping changed");
 const result=classify(subs,latest.risk_review);result.premium=eligible.length>0&&!latest.risk_review;if(result.status==="active"&&!result.premium)result.status="payment_pending";
 await patchAccount(a.user_id,{last_status:result.status,last_checked_at:new Date().toISOString()});
 const ends=eligible.map(s=>s.cancel_at ?? null);
 const accessEndsAt=result.premium&&ends.length>0&&ends.every(e=>typeof e==="number"&&Number.isFinite(e))?Math.max(...ends as number[]):null;
 return {...result,accessEndsAt};
}

