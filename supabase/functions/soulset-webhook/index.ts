import Stripe from "npm:stripe@23.4.0";
import {env,stripeClient,json,accountBy,db,patchAccount,refresh} from "../_shared/billing.ts";
const events=new Set(["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.expired","customer.subscription.created","customer.subscription.updated","customer.subscription.deleted","customer.subscription.paused","customer.subscription.resumed","invoice.paid","invoice.payment_failed","charge.dispute.created","charge.refunded","radar.early_fraud_warning.created"]);
const riskEvents=new Set(["charge.dispute.created","charge.refunded","radar.early_fraud_warning.created"]);
const customerId=(v:unknown)=>typeof v==="string"?v:(v&&typeof v==="object"&&"id" in v?String(v.id):null);
Deno.serve(async(req)=>{
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const signature=req.headers.get("Stripe-Signature");
 if(!signature)return json({error:"Signature required"},400);
 let stripe:Stripe,event:Stripe.Event;
 try{stripe=stripeClient();event=await stripe.webhooks.constructEventAsync(await req.text(),signature,env("STRIPE_WEBHOOK_SECRET"),undefined,Stripe.createSubtleCryptoProvider());}
 catch(_){return json({error:"Webhook authentication failed"},400);}
 if(event.livemode)return json({error:"Live events rejected"},400);
 if(!events.has(event.type))return json({received:true});
 try{
   const existing=await db("billing_events?event_id=eq."+encodeURIComponent(event.id));
   if(existing?.length)return json({received:true,duplicate:true});
   const o=event.data.object as unknown as Record<string,unknown>;
   let cid=customerId(o.customer);
   if(!cid&&riskEvents.has(event.type)&&o.charge){
     const charge=await stripe.charges.retrieve(String(customerId(o.charge)));
     cid=customerId(charge.customer);
   }
   if(!cid)return json({received:true,ignored:true});
   const a=await accountBy("stripe_customer_id",cid);
   if(!a)return json({received:true,ignored:true});
   if(riskEvents.has(event.type)&&(event.type!=="charge.refunded"||o.refunded===true))await patchAccount(a.user_id,{risk_review:true});
   if(event.type==="checkout.session.expired"&&a.stripe_session_id===o.id)await patchAccount(a.user_id,{checkout_expires_at:new Date().toISOString()});
   await refresh(stripe,a);
   await db("billing_events?on_conflict=event_id","POST",{event_id:event.id,event_type:event.type,stripe_customer_id:cid},"resolution=ignore-duplicates,return=minimal");
   return json({received:true});
 }catch(_){return json({error:"Event processing failed; retry required"},503);}
});
