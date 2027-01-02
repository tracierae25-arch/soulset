/**
 * Development-only, pure planning and rendering. No mail, database, network, or
 * clock calls. The future worker must supply freshly verified Stripe invoice
 * amounts and dates, not client data. Review timings and content before launch.
 */
export type Renewal = {
 subscriptionId:string; livemode:boolean; state:"trialing"|"active"|"past_due"|"canceled"|"unpaid"|"paused"|"incomplete";
 cadence:"monthly"|"yearly"; dueAt:number; followingDueAt:number;
 amountPence:number; previousAmountPence:number|null; followingAmountPence:number;
 cancelAt:number|null; cancelAtPeriodEnd:boolean; now:number;
};
const DAY=86400;
export type Notice = {key:string; kind:"trial"|"renewal"; sendAt:number; dueAt:number; subject:string; body:string};
export type NoticePlan = {notices:Notice[]; overdue:string[]; blocked:string|null};
const empty=(blocked:string|null=null):NoticePlan=>({notices:[],overdue:[],blocked});
const validTime=(x:number)=>Number.isSafeInteger(x)&&x>0&&x<253402300799;
const validMoney=(x:number)=>Number.isSafeInteger(x)&&x>=0&&x<100000000;
const gbp=(p:number)=>new Intl.NumberFormat("en-GB",{style:"currency",currency:"GBP"}).format(p/100);
const london=(t:number)=>new Intl.DateTimeFormat("en-GB",{dateStyle:"long",timeStyle:"short",timeZone:"Europe/London"}).format(new Date(t*1000))+" UK time";
const difference=(a:number,b:number)=>a===b?"unchanged":a>b?gbp(a-b)+" higher":gbp(b-a)+" lower";

export function planSubscriptionNotices(r:Renewal,sentKeys:ReadonlySet<string>=new Set()):NoticePlan {
 if(r.livemode!==false)return empty("Not a sandbox subscription.");
 if(!/^sub_[A-Za-z0-9_]+$/.test(r.subscriptionId)||!validTime(r.now)||
 !validTime(r.dueAt)||!validTime(r.followingDueAt)||r.followingDueAt<=r.dueAt||
 (r.cadence!=="monthly"&&r.cadence!=="yearly")||
 !validMoney(r.amountPence)||!validMoney(r.followingAmountPence)||
 (r.previousAmountPence!==null&&!validMoney(r.previousAmountPence))||
 (r.cancelAt!==null&&!validTime(r.cancelAt)))return empty("Incomplete or invalid billing facts.");
 if(!["active","trialing"].includes(r.state)||r.cancelAtPeriodEnd||r.cancelAt!==null&&r.cancelAt<=r.dueAt)return empty();
 if(r.cancelAt!==null)return empty("A future cancellation is scheduled; verify the final payment manually.");
 if(r.dueAt<=r.now)return empty("Payment date has passed; reconcile before planning.");
 const kind=r.state==="trialing"?"trial":"renewal";
 // Proposed customer-friendly schedule: monthly reminders every renewal rather
 // than relying on a six-month boundary, annual notices 30 and 7 days before;
 // for a seven-day trial annual conversion, two distinct notices 5 and 2 days.
 const offsets=kind==="trial"?(r.cadence==="yearly"?[5,2]:[4]):r.cadence==="yearly"?[30,7]:[7];
 const result=empty();
 const frequency=r.cadence==="yearly"?"year":"month";
 for(const offset of offsets){
  const key=[r.subscriptionId,kind,r.dueAt,offset].join(":");
  if(sentKeys.has(key))continue;
  const sendAt=r.dueAt-offset*DAY;
  if(sendAt<r.now){result.overdue.push(key);continue;}
  const previous=r.previousAmountPence===null?"There is no previous renewal payment to compare.":`Previous renewal: ${gbp(r.previousAmountPence)}. This payment is ${difference(r.amountPence,r.previousAmountPence)}.`;
  const body=[
   kind==="trial"?"Your Soulset Premium trial is ending.":"Your Soulset Premium subscription is due to renew.",
   `Unless you cancel, your plan will renew automatically and ${gbp(r.amountPence)} will become payable on ${london(r.dueAt)}.`,
   previous,
   `The minimum amount payable for the new billing period is ${gbp(r.amountPence)}. After that, the next estimated payment is ${gbp(r.followingAmountPence)} on ${london(r.followingDueAt)}, ${difference(r.followingAmountPence,r.amountPence)} compared with this payment. Payments recur every ${frequency} unless cancelled.`,
   `To avoid the upcoming charge, cancel before ${london(r.dueAt)}. Open Soulset at https://soulsetapp.co.uk, sign in, choose Me, and open Manage subscription. If you need help, email hello@soulsetapp.co.uk.`,
   "This is a billing notice, not a marketing message."
  ].join("\n\n");
  result.notices.push({key,kind,sendAt,dueAt:r.dueAt,subject:kind==="trial"?"Soulset Premium: upcoming trial conversion":"Soulset Premium: upcoming subscription renewal",body});
 }
 return result;
}
