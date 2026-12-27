import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

const state = {};
globalThis.__sellerTransferTest = state;
const stubs = new Map([
  ["next/server", "export const NextResponse = { json: (value, init) => Response.json(value, init) };"],
  ["@clerk/nextjs/server", "export async function auth() { return { userId: globalThis.__sellerTransferTest.userId }; }"],
  ["@neondatabase/serverless", `export function neon() { return { query: async (sql, values) => {
    const s = globalThis.__sellerTransferTest; s.queries.push({sql,values});
    if (!s.results.length) throw Error("Unexpected SQL");
    const result = s.results.shift(); if (result instanceof Error) throw result; return result;
  } }; }`],
  ["stripe", `export default class Stripe { constructor(key,opts) {
    const s = globalThis.__sellerTransferTest; s.options = opts; return s.stripe;
  } }`],
]);
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (stubs.has(specifier)) return { url: "data:text/javascript," + encodeURIComponent(stubs.get(specifier)), shortCircuit: true };
  if (specifier.startsWith("../../../../lib/")) return nextResolve(specifier + ".ts", context);
  return nextResolve(specifier, context);
} });
const { GET, POST } = await import("../app/api/admin/seller-transfers/route.ts");
const { testSellerTransfersEnabled, verifyTransferPayment, transferMatchesAttempt } = await import("../lib/harbor-seller-transfer.ts");
hooks.deregister();

const url = "https://test.invalid/api/admin/seller-transfers";
const env = { ENABLE_TEST_SELLER_TRANSFERS: "true", ENABLE_MARKETPLACE_PAYMENTS: "true",
  STRIPE_EXPECTED_MODE: "test", STRIPE_SECRET_KEY: "sk_test_simulated", NODE_ENV: "test",
  DATABASE_URL: "offline-only", HARBOR_ADMIN_CLERK_USER_IDS: "admin" };
const order = { id: "order-1", sellerId: "seller-1", listingId: "listing-1", buyerUserId: null,
  stripeCheckoutSessionId: "cs_test_fake", stripePaymentIntentId: "pi_fake", stripeAccountId: "acct_fake",
  amountCents: 10000, harborFeeInCents: 1000, sellerAmountCents: 9000, shippingQuoteId: null,
  itemAmountCents: null, shippingAmountCents: null, shippingTerms: "Free Shipping" };
const attempt = { orderId: order.id, attemptId: "attempt-1", stripeAccountId: order.stripeAccountId,
  sourceChargeId: "ch_fake", transferGroup: "DJ-listing-1-123", amountCents: 9000 };
const transfer = { id: "tr_fake", livemode: false, amount: 9000, currency: "usd", destination: "acct_fake",
  source_transaction: "ch_fake", transfer_group: attempt.transferGroup,
  metadata: { djjtOrderId: order.id, djjtAttemptId: attempt.attemptId }, created: 1234567890,
  reversed: false, amount_reversed: 0 };
const metadata = { listingId: order.listingId, sellerId: order.sellerId, sellerStripeAccountId: order.stripeAccountId,
  checkoutType:"guest", harborFeeInCents:"1000", sellerAmountInCents:"9000", transferGroup:attempt.transferGroup,
  shippingTerms:"Free Shipping" };
const empty = { data: [], has_more: false };
function reset(results = [], userId = "admin") {
  Object.assign(state, { userId, results: [...results], queries: [], creates: [], calls: [],
    session: { id: order.stripeCheckoutSessionId, livemode:false, mode:"payment", status:"complete",
      payment_status:"paid", currency:"usd", amount_total:10000, payment_intent:"pi_fake", metadata:{...metadata} },
    pi: { id:"pi_fake", livemode:false, status:"succeeded", currency:"usd", amount:10000, amount_received:10000,
      transfer_group:attempt.transferGroup, metadata:{...metadata}, latest_charge:"ch_fake" },
    charge: { id:"ch_fake", livemode:false, status:"succeeded", paid:true, captured:true, currency:"usd",
      amount:10000, amount_captured:10000, payment_intent:"pi_fake", transfer_group:attempt.transferGroup,
      refunded:false, amount_refunded:0, disputed:false, review:null, payment_method_details:{type:"card"},
      balance_transaction:"txn_fake" },
    account: { id:"acct_fake", livemode:false, requirements:{entries:[]}, configuration:{recipient:{capabilities:{stripe_balance:{stripe_transfers:{status:"active"}}}}} },
    refunds: structuredClone(empty), disputes: structuredClone(empty), transfers: structuredClone(empty),
    txn:{id:"txn_fake",source:"ch_fake",currency:"usd",amount:10000,status:"available",net:9680},
    balance:{livemode:false,available:[{currency:"usd",amount:10000}]}, failCreate:false, mismatchCreate:false,
    changeAfterClaim:false, retrieves:0 });
  const get = key => async () => { state.calls.push(key); return state[key]; };
  state.stripe = {
    checkout: { sessions: { retrieve: async () => { state.retrieves++; if (state.changeAfterClaim && state.retrieves > 1) return {...state.session, livemode:true}; return state.session; } } },
    paymentIntents:{retrieve:get("pi")}, charges:{retrieve:get("charge")}, refunds:{list:get("refunds")},
    disputes:{list:get("disputes")}, balance:{retrieve:get("balance")}, balanceTransactions:{retrieve:get("txn")},
    transfers:{list:get("transfers"), create:async (params, opts) => {
      state.creates.push({params,opts});
      if (state.failCreate) throw Error("Simulated lost response");
      return {...transfer, metadata:params.metadata, ...(state.mismatchCreate ? {amount:1} : {})};
    }}
  };
}
function post(overrides={}, origin="https://test.invalid", contentType="application/json") {
  return POST(new Request(url,{method:"POST",headers:{origin,"content-type":contentType},body:JSON.stringify({
    action:"release",orderId:order.id,expectedAmountCents:9000,confirmTest:true,...overrides})}));
}
const claimRow = [{id:order.id}];
test("DJJT-35 test seller transfer controls (no real services)", async t => {
  const original = {...process.env};
  const oldFetch = globalThis.fetch;
  Object.assign(process.env, env);
  delete process.env.VERCEL; delete process.env.VERCEL_ENV; delete process.env.PAYMENT_MAINTENANCE_MODE;
  globalThis.fetch = async (input) => {
    assert.equal(new URL(input).hostname,"api.stripe.com");
    return Response.json(state.account);
  };
  try {
    await t.test("test-only gates reject live keys, deployment and maintenance", async () => {
      assert.equal(testSellerTransfersEnabled(env),true);
      for (const changes of [{STRIPE_SECRET_KEY:"sk_live_fake"},{STRIPE_EXPECTED_MODE:"live"},{NODE_ENV:"production"},
        {VERCEL_ENV:"preview"},{VERCEL:"1"},{PAYMENT_MAINTENANCE_MODE:"true"},{ENABLE_TEST_SELLER_TRANSFERS:"false"},
        {ENABLE_MARKETPLACE_PAYMENTS:"false"}]) assert.equal(testSellerTransfersEnabled({...env,...changes}),false);
      reset(); process.env.ENABLE_TEST_SELLER_TRANSFERS="false";
      assert.equal((await post()).status,503); assert.equal(state.queries.length,0);
      process.env.ENABLE_TEST_SELLER_TRANSFERS="true";
    });
    await t.test("only allowlisted admin, same-origin JSON and explicit amount",async()=>{
      for(const user of [null,"seller","admin2"]) { reset([],user); assert.equal((await post()).status,403); assert.equal((await GET(new Request(url))).status,403); }
      reset(); assert.equal((await post({},"https://bad.invalid")).status,403);
      assert.equal((await post({},"https://test.invalid","text/plain")).status,415);
      assert.equal((await post({confirmTest:false})).status,400);
      assert.equal((await post({expectedAmountCents:1.5})).status,400);
      assert.equal(state.queries.length,0);
    });
    await t.test("queue is bounded, private, test-only and uses DB clock and evidence",async()=>{
      reset([[]]); const response=await GET(new Request(url+"?orderId=order-1"));
      assert.equal(response.status,200); assert.equal(response.headers.get("cache-control"),"private, no-store");
      const q=state.queries[0]; assert.deepEqual(q.values,["order-1"]);
      for(const v of ["cs_test_","'PAID'","'DELIVERED'","72 hours","statement_timestamp","buyerReportedProblemAt","deliveryDestinationEvidence","15 minutes","LIMIT 100"]) assert.ok(q.sql.includes(v));
      assert.doesNotMatch(q.sql.split('FROM "Order"')[0],/buyerEmail|shippingDestination" AS|stripeAccountId" AS/);
    });
    await t.test("ineligible or mismatched amount cannot reach Stripe",async()=>{
      reset([[]]); assert.equal((await post()).status,409); assert.equal(state.retrieves,0);
      reset([[order]]); assert.equal((await post({expectedAmountCents:8999})).status,409); assert.equal(state.retrieves,0);
    });
    await t.test("payment mismatch, refunds, disputes, review, existing transfer, unavailable funds and account fail closed",async()=>{
      for (const [key,changes] of [
        ["session",{livemode:true}],["session",{amount_total:9999}],["session",{metadata:{...metadata,sellerStripeAccountId:"acct_other"}}],
        ["pi",{transfer_data:{destination:"acct_fake"}}],["pi",{amount_received:9999}],
        ["charge",{review:"prv_fake"}],["charge",{disputed:true}],["charge",{amount_refunded:1}],
        ["charge",{payment_method_details:{type:"us_bank_account"}}],["refunds",{data:[{}]}],
        ["disputes",{data:[{}]}],["transfers",{data:[{}]}],["txn",{net:8999}],["txn",{status:"pending"}],
        ["balance",{available:[{currency:"usd",amount:1}]}],["account",{livemode:true}],["account",{requirements:{entries:[{}]}}]
      ]) { reset([[order]]); Object.assign(state[key],changes);
        assert.equal((await post()).status,409,key); assert.equal(state.creates.length,0); assert.equal(state.queries.length,1); }
    });
    await t.test("quote amounts must agree with paid metadata and stored split",async()=>{
      const q={...order,buyerUserId:"buyer",shippingTerms:"Buyer Pays Shipping",shippingQuoteId:"quote",
        itemAmountCents:8000,shippingAmountCents:2000};
      reset();
      await assert.rejects(verifyTransferPayment(state.stripe,env.STRIPE_SECRET_KEY,q));
      Object.assign(state.session.metadata,{checkoutType:"registered",buyerUserId:"buyer",shippingTerms:q.shippingTerms,
        shippingQuoteId:"quote",itemAmountCents:"8000",shippingAmountCents:"2000"});
      state.pi.metadata={...state.session.metadata};
      assert.deepEqual(await verifyTransferPayment(state.stripe,env.STRIPE_SECRET_KEY,q),
        {sourceChargeId:attempt.sourceChargeId,transferGroup:attempt.transferGroup});
      await assert.rejects(verifyTransferPayment(state.stripe,env.STRIPE_SECRET_KEY,{...q,shippingAmountCents:1999}));
    });
    await t.test("lost claim or stale dispatch cannot create a transfer",async()=>{
      reset([[order],[]]); assert.equal((await post()).status,409); assert.equal(state.creates.length,0);
      reset([[order],claimRow,[],[]]); assert.equal((await post()).status,409); assert.equal(state.creates.length,0);
      assert.match(state.queries[3].sql,/TRANSFER_REVIEW/);
    });
    await t.test("fresh payment check after claim can block dispatch",async()=>{
      reset([[order],claimRow,[]]); state.changeAfterClaim=true;
      assert.equal((await post()).status,409); assert.equal(state.retrieves,2); assert.equal(state.creates.length,0);
      assert.match(state.queries[2].sql,/TRANSFER_REVIEW/);
    });
    await t.test("one successful transfer uses original source charge and unique attempt key",async()=>{
      reset([[order],claimRow,claimRow,claimRow]);
      assert.equal((await post()).status,200);
      assert.equal(state.creates.length,1); assert.equal(state.options.maxNetworkRetries,0);
      const {params,opts}=state.creates[0]; assert.equal(params.amount,9000); assert.equal(params.source_transaction,"ch_fake");
      assert.equal(params.destination,"acct_fake"); assert.equal(params.transfer_group,attempt.transferGroup);
      assert.equal(opts.idempotencyKey,"djjt-test-transfer-"+params.metadata.djjtAttemptId);
      assert.ok(state.queries[1].sql.includes("NOT EXISTS")); assert.ok(state.queries[2].sql.includes('"dispatchStartedAt" IS NULL'));
      assert.ok(state.queries[3].sql.includes("'TRANSFERRED'"));
    });
    await t.test("lost create response, wrong response and DB failure remain held with no retry",async()=>{
      for(const mode of ["failCreate","mismatchCreate","db"]) {
        reset([[order],claimRow,claimRow,...(mode==="db"?[new Error("DB down")]:[]),[]]);
        if(mode!=="db") state[mode]=true;
        assert.equal((await post()).status,409); assert.equal(state.creates.length,1);
        assert.match(state.queries.at(-1).sql,/TRANSFER_REVIEW/);
        assert.doesNotMatch(state.queries.at(-1).sql,/SET "sellerTransferStatus" = 'PENDING'/);
      }
    });
    await t.test("reconciliation is read-only at Stripe; requires one exactly matching unreversed transfer",async()=>{
      reset([[]]); assert.equal((await post({action:"reconcile"})).status,409); assert.equal(state.creates.length,0);
      reset([[attempt],claimRow]); state.transfers={data:[transfer],has_more:false};
      assert.equal((await post({action:"reconcile"})).status,200); assert.equal(state.creates.length,0);
      for(const page of [{data:[],has_more:false},{data:[transfer,transfer],has_more:false},{data:[transfer],has_more:true},
        {data:[{...transfer,reversed:true}],has_more:false},{data:[{...transfer,amount:1}],has_more:false}]) {
        reset([[attempt],[]]); state.transfers=page;
        assert.equal((await post({action:"reconcile"})).status,409); assert.equal(state.creates.length,0);
      }
      assert.equal(transferMatchesAttempt({...transfer,livemode:true},attempt),false);
    });
  } finally {
    globalThis.fetch=oldFetch;
    for(const key of Object.keys(process.env)) if(!(key in original)) delete process.env[key];
    Object.assign(process.env,original);
  }
});
