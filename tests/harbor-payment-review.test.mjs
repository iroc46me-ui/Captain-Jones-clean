import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const state = {};
globalThis.__paymentReviewTest = state;
const stubs = new Map([
  ["next/server","export const NextResponse={json:(value,init)=>Response.json(value,init)};"],
  ["@clerk/nextjs/server","export async function auth(){return {userId:globalThis.__paymentReviewTest.userId}}"],
  ["@neondatabase/serverless",`export function neon(){const query=async(sql,values)=>{
    const s=globalThis.__paymentReviewTest;s.queries.push({sql,values});
    if(!s.results.length)throw Error("Unexpected SQL");
    const r=s.results.shift();if(r instanceof Error)throw r;return r;
  };const tag=(strings,...values)=>query(strings.join("?"),values);tag.query=query;return tag;}`],
  ["stripe",`export default class Stripe{constructor(key,options){const s=globalThis.__paymentReviewTest;s.options=options;return s.stripe;}}`],
]);
const hooks=registerHooks({resolve(specifier,context,next){
  if(stubs.has(specifier))return {url:"data:text/javascript,"+encodeURIComponent(stubs.get(specifier)),shortCircuit:true};
  if(specifier.startsWith("../../../../lib/")||specifier.startsWith("../../../lib/")||specifier==="./harbor-shipping-quotes")return next(specifier+".ts",context);
  return next(specifier,context);
}});
const {GET,POST}=await import("../app/api/admin/payment-review/route.ts");
const {POST:webhook}=await import("../app/api/stripe-webhook/route.ts");
const {testReviewActionsEnabled,testReviewIngestionEnabled,parseRiskEvent,refundMatchesAttempt}=await import("../lib/harbor-payment-review.ts");
hooks.deregister();
const env={ENABLE_TEST_PAYMENT_REVIEW:"true",ENABLE_MARKETPLACE_PAYMENTS:"true",STRIPE_EXPECTED_MODE:"test",
  STRIPE_SECRET_KEY:"sk_test_sim",STRIPE_WEBHOOK_SECRET:"whsec_mock",NODE_ENV:"test",DATABASE_URL:"mock",
  HARBOR_ADMIN_CLERK_USER_IDS:"admin"};
const order={id:"order-1",sellerId:"seller-1",listingId:"listing-1",buyerUserId:null,
  stripeCheckoutSessionId:"cs_test_mock",stripePaymentIntentId:"pi_mock",amountCents:10000,harborFeeInCents:1000,
  sellerAmountCents:9000,reportVersion:"2026-12-27 00:00:00",buyerProblemDetails:"Item was not as described."};
const group="DJ-listing-1-123";
const meta={listingId:order.listingId,sellerId:order.sellerId,checkoutType:"guest",harborFeeInCents:"1000",sellerAmountInCents:"9000",transferGroup:group,sellerStripeAccountId:"acct_mock"};
const attempt={orderId:order.id,attemptId:"attempt-1",stripePaymentIntentId:"pi_mock",sourceChargeId:"ch_mock",amountCents:10000};
const refund={id:"re_mock",charge:"ch_mock",payment_intent:"pi_mock",amount:10000,currency:"usd",status:"succeeded",
  metadata:{djjtOrderId:order.id,djjtRefundAttemptId:attempt.attemptId}};
const dispute={id:"dp_mock",livemode:false,charge:"ch_mock",payment_intent:"pi_mock",object:"dispute",amount:10000,status:"lost"};
const event={id:"evt_mock",type:"charge.dispute.created",livemode:false,created:1234567890,data:{object:{...dispute,status:"needs_response"}}};
const empty={data:[],has_more:false};
function reset(results=[],userId="admin"){
  Object.assign(state,{userId,results:[...results],queries:[],creates:[],reads:0,failCreate:false,changeAfterClaim:false,
    session:{id:order.stripeCheckoutSessionId,livemode:false,mode:"payment",status:"complete",payment_status:"paid",currency:"usd",amount_total:10000,payment_intent:"pi_mock",metadata:{...meta}},
    pi:{id:"pi_mock",livemode:false,status:"succeeded",currency:"usd",amount:10000,amount_received:10000,transfer_group:group,metadata:{...meta},latest_charge:"ch_mock"},
    charge:{id:"ch_mock",livemode:false,status:"succeeded",paid:true,captured:true,currency:"usd",amount:10000,amount_captured:10000,payment_intent:"pi_mock",
      transfer_group:group,payment_method_details:{type:"card"},amount_refunded:0,refunded:false,disputed:false},
    refunds:structuredClone(empty),disputes:structuredClone(empty),transfers:structuredClone(empty),event:structuredClone(event),
    balance:{livemode:false,available:[{currency:"usd",amount:10000}]},refundStatus:"succeeded",badRefund:false});
  const get=k=>async()=>state[k];
  state.stripe={
    checkout:{sessions:{retrieve:async()=>{state.reads++;return state.changeAfterClaim&&state.reads>1?{...state.session,livemode:true}:state.session;}}},
    paymentIntents:{retrieve:get("pi")},charges:{retrieve:get("charge")},disputes:{list:get("disputes")},
    transfers:{list:get("transfers")},balance:{retrieve:get("balance")},refunds:{list:get("refunds"),create:async(p,o)=>{
      state.creates.push({p,o});if(state.failCreate)throw Error("lost response");
      return {...refund,metadata:p.metadata,status:state.refundStatus,...(state.badRefund?{amount:1}:{})};
    }},
    webhooks:{constructEvent:(_body,signature)=>{if(signature!=="valid")throw Error("bad signature");return state.event;}},
  };
}
const url="https://test.invalid/api/admin/payment-review";
function post(p={},origin="https://test.invalid",contentType="application/json"){
  return POST(new Request(url,{method:"POST",headers:{origin,"content-type":contentType},body:JSON.stringify({orderId:order.id,
    expectedAmountCents:10000,action:"refund",confirmTest:true,reason:"Documented test review reason",...p})}));
}
function hook(signature="valid"){return webhook(new Request("https://test.invalid/api/stripe-webhook",{method:"POST",body:"mock",headers:{"stripe-signature":signature}}));}
const ok=[{id:"order-1"}];
test("DJJT-36 isolated test refunds, disputes and hold controls",async t=>{
  const prior={...process.env};const oldFetch=globalThis.fetch;
  Object.assign(process.env,env);delete process.env.VERCEL;delete process.env.VERCEL_ENV;delete process.env.PAYMENT_MAINTENANCE_MODE;
  globalThis.fetch=async()=>{throw Error("Unexpected network call")};
  try{
    await t.test("local test gates, maintenance and admin access",async()=>{
      assert.equal(testReviewActionsEnabled(env),true);
      for(const change of [{STRIPE_SECRET_KEY:"sk_live_no"},{STRIPE_EXPECTED_MODE:"live"},{NODE_ENV:"production"},{VERCEL:"1"},{VERCEL_ENV:"preview"},
        {ENABLE_TEST_PAYMENT_REVIEW:"false"},{ENABLE_MARKETPLACE_PAYMENTS:"false"},{PAYMENT_MAINTENANCE_MODE:"true"}])
        assert.equal(testReviewActionsEnabled({...env,...change}),false);
      assert.equal(testReviewIngestionEnabled({...env,PAYMENT_MAINTENANCE_MODE:"true"}),true);
      for(const user of [null,"seller","admin2"]){reset([],user);assert.equal((await post()).status,403);assert.equal((await GET(new Request(url))).status,403);}
      reset();assert.equal((await post({},"https://other.invalid")).status,403);assert.equal((await post({},"https://test.invalid","text/plain")).status,415);
      for(const p of [{confirmTest:false},{expectedAmountCents:0},{reason:"short"},{action:"reverse"}])assert.equal((await post(p)).status,400);
      assert.equal(state.queries.length,0);
      process.env.ENABLE_TEST_PAYMENT_REVIEW="false";assert.equal((await post()).status,503);process.env.ENABLE_TEST_PAYMENT_REVIEW="true";
    });
    await t.test("review queue checks risk/refund/transfer predicates and protects personal details",async()=>{
      reset([[],[{count:2}]]);const r=await GET(new Request(url+"?orderId=order-1"));
      assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"private, no-store");
      assert.equal((await r.json()).unmatchedCount,2);
      const q=state.queries[0];assert.deepEqual(q.values,["order-1"]);
      for(const v of ["PaymentRiskEvent","OrderRefundAttempt","SellerTransferAttempt","buyerProblemDetails","15 minutes","LIMIT 100"])
        assert.ok(q.sql.includes(v),v);
      assert.doesNotMatch(q.sql,/buyerEmail|guestOrderTokenHash|stripeAccountId/);
    });
    await t.test("risk event signature, mode and platform scope are mandatory",async()=>{
      reset();assert.equal((await hook("bad")).status,400);assert.equal(state.queries.length,0);
      reset();
      state.event = {...state.event, livemode:true};
      assert.equal((await hook()).status,400);
      assert.equal(state.queries.length,0);

      reset();
      state.event = {...state.event, account:"acct_other", livemode:true};
      assert.equal((await hook()).status,400);
      assert.equal(state.queries.length,0);

      reset();
      await assert.rejects(
        parseRiskEvent(state.stripe,{...state.event,account:"acct_other"})
      );
      assert.equal(state.queries.length,0);
      reset([]);state.charge.livemode=true;assert.notEqual((await hook()).status,200);assert.equal(state.queries.length,0);
    });
    await t.test("risk events are append-only, duplicate-safe and can precede order creation",async()=>{
      for(const e of [event,{...event,type:"charge.dispute.closed",data:{object:dispute}}]){
        reset([[],[]]);state.event=e;
        assert.equal((await hook()).status,200);assert.equal((await hook()).status,200);
        for(const q of state.queries){assert.match(q.sql,/ON CONFLICT \("eventId"\) DO NOTHING/);assert.match(q.sql,/CASE WHEN o."sellerTransferStatus" = 'PENDING' THEN 'ON_HOLD'/);assert.match(q.sql,/cs_test_/);assert.ok(q.values.includes("pi_mock"));}
      }
      reset([[]]);state.event={...event,type:"refund.updated",data:{object:{...refund,object:"refund",payment_intent:null,status:"pending"}}};
      assert.equal((await hook()).status,200);
      assert.ok(state.queries[0].values.includes("pi_mock"));
      reset();state.event={...event,data:{object:{...dispute,payment_intent:"pi_wrong"}}};
      await assert.rejects(parseRiskEvent(state.stripe,state.event));
    });
    await t.test("all existing settlement and shipping guards include payment risk and refund attempts",()=>{
      for(const file of ["app/api/admin/seller-transfers/route.ts","app/api/seller-orders/route.ts"]){
        const s=readFileSync(new URL("../"+file,import.meta.url),"utf8");
        for(const name of ["PaymentRiskEvent","OrderRefundAttempt","DISPUTE_OBSERVED"])assert.ok(s.includes(name),file+name);
      }
      const s=readFileSync(new URL("../app/api/stripe-webhook/route.ts",import.meta.url),"utf8");
      assert.match(s,/CASE WHEN \$\{event\.account \?\? null\}::text IS NULL AND EXISTS \(SELECT 1 FROM "PaymentRiskEvent"/);
    });
    await t.test("ineligible orders, stale amount, prior transfer/risk or insufficient balance fail closed",async()=>{
      reset([[]]);assert.equal((await post()).status,409);assert.equal(state.reads,0);
      reset([[order]]);assert.equal((await post({expectedAmountCents:9999})).status,409);assert.equal(state.reads,0);
      for(const [key,change] of [["session",{livemode:true}],["session",{metadata:{...meta,sellerId:"wrong"}}],["pi",{transfer_data:{destination:"acct_mock"}}],
        ["charge",{disputed:true}],["charge",{amount_refunded:1}],["charge",{payment_method_details:{type:"us_bank_account"}}],
        ["refunds",{data:[refund]}],["disputes",{data:[dispute]}],["transfers",{data:[{}]}],["balance",{available:[{currency:"usd",amount:9999}]}]]){
        reset([[order]]);Object.assign(state[key],change);assert.equal((await post()).status,409,key);assert.equal(state.creates.length,0);assert.equal(state.queries.length,1);}
    });
    await t.test("atomic claim and dispatch protect against stale and duplicate action",async()=>{
      reset([[order],[]]);assert.equal((await post()).status,409);assert.equal(state.creates.length,0);
      reset([[order],ok,[],[]]);assert.equal((await post()).status,409);assert.equal(state.creates.length,0);
      assert.match(state.queries[1].sql,/INSERT INTO "OrderRefundAttempt"/);assert.match(state.queries[2].sql,/"dispatchStartedAt" IS NULL/);
      reset([[order],ok,[]]);state.changeAfterClaim=true;assert.equal((await post()).status,409);assert.equal(state.reads,2);assert.equal(state.creates.length,0);
    });
    await t.test("full test refund uses original charge, exact amount and one idempotency key",async()=>{
      reset([[order],ok,ok,ok]);const r=await post();assert.equal(r.status,200);assert.equal((await r.json()).status,"SUCCEEDED");
      assert.equal(state.creates.length,1);assert.equal(state.options.maxNetworkRetries,0);const {p,o}=state.creates[0];
      assert.equal(p.charge,"ch_mock");assert.equal(p.amount,10000);assert.equal(o.idempotencyKey,"djjt-test-refund-"+p.metadata.djjtRefundAttemptId);
      assert.equal("reverse_transfer" in p,false);assert.match(state.queries[3].sql,/"paymentStatus" = CASE WHEN/);
      assert.equal(state.queries[3].values[3],true);
    });
    await t.test("pending/failed/canceled or uncertain refund cannot become successful or retry",async()=>{
      for(const status of ["pending","failed","canceled","requires_action"]){reset([[order],ok,ok,ok]);state.refundStatus=status;
        const r=await post();assert.equal(r.status,200);assert.equal((await r.json()).status,"REVIEW");assert.equal(state.queries[3].values[3],false);}
      for(const code of ["failCreate","badRefund","db"]){reset([[order],ok,ok,...(code==="db"?[new Error("db loss")]:[]),[]]);if(code!=="db")state[code]=true;
        assert.equal((await post()).status,409);assert.equal(state.creates.length,1);assert.match(state.queries.at(-1).sql,/"refundStatus" = 'REVIEW'/);}
    });
    await t.test("refund reconciliation reads only; exact identity, no duplicate or wrong amount",async()=>{
      reset([[]]);assert.equal((await post({action:"reconcile"})).status,409);
      reset([[attempt],ok]);state.refunds={data:[refund],has_more:false};
      assert.equal((await post({action:"reconcile"})).status,200);assert.equal(state.creates.length,0);
      assert.match(state.queries[0].sql,/15 minutes/);
      for(const page of [{data:[],has_more:false},{data:[refund,refund],has_more:false},{data:[refund],has_more:true},{data:[{...refund,amount:1}],has_more:false}]){
        reset([[attempt],[]]);state.refunds=page;assert.equal((await post({action:"reconcile"})).status,409);assert.equal(state.creates.length,0);}
      assert.equal(refundMatchesAttempt({...refund,source_transfer_reversal:"trr_mock"},attempt),false);
    });
    await t.test("only exact verified buyer hold is archived and cleared, no money moved",async()=>{
      reset([[order]]);assert.equal((await post({action:"clear_buyer_hold",reportVersion:"old"})).status,409);assert.equal(state.reads,0);
      reset([[order],ok]);const r=await post({action:"clear_buyer_hold",reportVersion:order.reportVersion});
      assert.equal(r.status,200);assert.equal((await r.json()).status,"HOLD_CLEARED_NOT_TRANSFERRED");
      assert.equal(state.creates.length,0);const q=state.queries[1];
      for(const v of ["priorProblemAt","priorProblemDetails","BUYER_HOLD_CLEARED","'PENDING'","72 hours","PaymentRiskEvent","OrderRefundAttempt","SellerTransferAttempt"])
        assert.ok(q.sql.includes(v),v);assert.ok(q.values.includes(order.buyerProblemDetails));
      reset([[order],[]]);assert.equal((await post({action:"clear_buyer_hold",reportVersion:order.reportVersion})).status,409);
    });
    await t.test("only final Stripe dispute outcome is audited; no release, refund or reversal",async()=>{
      reset([[order],ok]);state.disputes={data:[dispute],has_more:false};
      const r=await post({action:"record_dispute"});assert.equal(r.status,200);assert.equal((await r.json()).status,"DISPUTE_RECORDED_HOLD_REMAINS");
      assert.equal(state.creates.length,0);assert.match(state.queries[1].sql,/DISPUTE_OBSERVED/);
      assert.match(state.queries[1].sql,/THEN 'ON_HOLD'/);assert.ok(state.queries[1].values.includes("lost"));
      for(const d of [{...dispute,status:"needs_response"},{...dispute,charge:"ch_other"},{...dispute,livemode:true}]){
        reset([[order]]);state.disputes={data:[d],has_more:false};assert.equal((await post({action:"record_dispute"})).status,409);assert.equal(state.creates.length,0);}
    });
  } finally{globalThis.fetch=oldFetch;for(const k of Object.keys(process.env))if(!(k in prior))delete process.env[k];Object.assign(process.env,prior);}
});
