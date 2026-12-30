import {PRICES,PORTAL,json,origin,stripeClient,user,db,accountBy,ensureAccount,refresh,patchAccount} from "../_shared/billing.ts";
Deno.serve(async(req)=>{
 let cors:Record<string,string>={};
 try{
   const permitted=origin(),caller=req.headers.get("Origin");
   if(caller&&caller!==permitted)return json({error:"Origin not permitted"},403);
   cors={"Access-Control-Allow-Origin":permitted,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Vary":"Origin"};
   if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
   if(req.method!=="POST")return json({error:"Method not allowed"},405,cors);
   const u=await user(req);
   if(!u)return json({error:"Sign in with a verified email first."},401,cors);
   const body=await req.json().catch(()=>null);
   if(!body||!["status","checkout","portal"].includes(body.action))return json({error:"Invalid request"},400,cors);
   let a=await accountBy("user_id",u.id);
   if(body.action==="status"&&!a?.stripe_customer_id)return json({premium:false,status:"none"},200,cors);
   const stripe=stripeClient();
   if(body.action==="status")return json(await refresh(stripe,a),200,cors);
   if(body.action==="portal"){
     if(!a?.stripe_customer_id)return json({error:"No subscription account"},404,cors);
     const s=await stripe.billingPortal.sessions.create({customer:a.stripe_customer_id,configuration:PORTAL,return_url:permitted+"/"});
     return json({url:s.url},200,cors);
   }
   if(!["monthly","yearly"].includes(body.plan))return json({error:"Invalid plan"},400,cors);
   a=await ensureAccount(stripe,u);
   const status=await refresh(stripe,a);
   if(status.hasOpen||status.status==="review")return json({error:"Manage your existing membership first."},409,cors);
   const reservedRaw=await db("rpc/reserve_billing_checkout","POST",{p_user_id:u.id,p_plan:body.plan});
   const reserved=Array.isArray(reservedRaw)?reservedRaw[0]:reservedRaw;
   if(!reserved?.checkout_attempt||!reserved.checkout_plan)throw new Error("reservation missing");
   if(reserved.stripe_session_id){
      const s=await stripe.checkout.sessions.retrieve(reserved.stripe_session_id);
      if(s.livemode)throw new Error("unexpected live session");
      if(s.status==="open"&&s.url)return json({url:s.url,plan:reserved.checkout_plan},200,cors);
      return json({error:"Previous checkout is no longer open. Refresh membership or wait before starting again."},409,cors);
   }
   const until=Math.floor(new Date(reserved.checkout_expires_at).getTime()/1000);
   if(until-Date.now()/1000<1800)return json({error:"Please wait for the previous checkout reservation to expire."},409,cors);
   const params={customer:a.stripe_customer_id,mode:"subscription",line_items:[{price:PRICES[reserved.checkout_plan as keyof typeof PRICES],quantity:1}],success_url:permitted+"/?billing=returned",cancel_url:permitted+"/?billing=cancelled",expires_at:until,integration_identifier:"soulset-dev-kqrmztfa",payment_method_collection:"always",...(!status.everSubscribed?{subscription_data:{trial_period_days:7,trial_settings:{end_behavior:{missing_payment_method:"cancel"}}}}:{})};
   const s=await stripe.checkout.sessions.create(params as Parameters<typeof stripe.checkout.sessions.create>[0],{idempotencyKey:"soulset-dev-checkout-"+reserved.checkout_attempt});
   if(s.livemode||!s.url)throw new Error("invalid sandbox checkout");
   await patchAccount(u.id,{stripe_session_id:s.id});
   return json({url:s.url,plan:reserved.checkout_plan},200,cors);
 }catch(_){return json({error:"Development billing is not available. No paid access has been granted."},503,cors);}
});
