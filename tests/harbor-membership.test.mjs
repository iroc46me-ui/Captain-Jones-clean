import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import {
  membershipTestConfig, validMembershipPrice, membershipHostedUrl,
  HARBOR_MEMBERSHIP_PURPOSE, HARBOR_MEMBERSHIP_MONTHLY_CENTS,
} from "../lib/harbor-membership.ts";

const site = "https://sandbox.example.invalid";
const env = {
  ENABLE_HARBOR_MEMBERSHIP_TEST_CHECKOUT: "true",
  VERCEL_ENV: "preview", NODE_ENV: "production",
  STRIPE_EXPECTED_MODE: "test", STRIPE_SECRET_KEY: "sk_test_marketplace",
  HARBOR_MEMBERSHIP_TEST_STRIPE_KEY: "sk_test_membership",
  HARBOR_MEMBERSHIP_TEST_PRICE_ID: "price_testMembership", HARBOR_MEMBERSHIP_TEST_PORTAL_ID: "bpc_testMembership",
  MARKETPLACE_SITE_URL: site, DATABASE_URL: "simulation-only",
};
const price = {
  id: env.HARBOR_MEMBERSHIP_TEST_PRICE_ID, active: true, livemode: false,
  currency: "usd", unit_amount: 300, type: "recurring",
  recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
};
test("membership is $3 USD monthly, development-only and independent from marketplace payment credentials", () => {
  assert.equal(HARBOR_MEMBERSHIP_MONTHLY_CENTS, 300);
  assert.equal(membershipTestConfig(env).key, env.HARBOR_MEMBERSHIP_TEST_STRIPE_KEY);
  for (const patch of [
    { ENABLE_HARBOR_MEMBERSHIP_TEST_CHECKOUT: undefined },
    { VERCEL_ENV: "production" },
    { VERCEL_ENV: undefined, NODE_ENV: "production" },
    { STRIPE_EXPECTED_MODE: "live" },
    { HARBOR_MEMBERSHIP_TEST_STRIPE_KEY: "sk_live_example" },
    { HARBOR_MEMBERSHIP_TEST_STRIPE_KEY: env.STRIPE_SECRET_KEY },
    { HARBOR_MEMBERSHIP_TEST_PRICE_ID: "wrong" },
    { HARBOR_MEMBERSHIP_TEST_PORTAL_ID: undefined },
    { MARKETPLACE_SITE_URL: "https://sandbox.example.invalid/anything" },
    { MARKETPLACE_SITE_URL: "http://sandbox.example.invalid" },
  ]) assert.equal(membershipTestConfig({ ...env, ...patch }), null);
  assert.ok(validMembershipPrice(price, price.id));
  for (const patch of [
    { unit_amount: 250 }, { currency: "eur" }, { livemode: true }, { active: false },
    { recurring: { ...price.recurring, interval: "year" } },
    { recurring: { ...price.recurring, interval_count: 3 } },
    { recurring: { ...price.recurring, usage_type: "metered" } },
    { recurring: null },
  ]) assert.equal(validMembershipPrice({ ...price, ...patch }, price.id), false);
  assert.equal(membershipHostedUrl("https://checkout.stripe.com.evil.invalid", "checkout.stripe.com"), null);
  assert.equal(membershipHostedUrl("https://checkout.stripe.com:81", "checkout.stripe.com"), null);
});
const s = {
  row: null, user: "user-1", authCalls: 0, calls: [], queries: [], price, sessions: new Map(),
  byKey: new Map(), loseLink: false, portalLive: false,
};
globalThis.__membershipTest = s;
const stubs = new Map([
  ["next/server", `export const NextResponse={json:(v,i)=>Response.json(v,i)}`],
  ["../../../lib/ensure-user", `export async function ensureUser(){const s=globalThis.__membershipTest; s.authCalls++; if(!s.user)throw new Error("Unauthorized."); return {id:s.user}}`],
  ["@neondatabase/serverless", `export function neon(){return async(strings,...values)=>{
    const s=globalThis.__membershipTest, sql=strings.join("?"); s.queries.push({sql,values});
    if(sql.includes('INSERT INTO "HarborMembership"')){
      if(!s.row)s.row={userId:values[0],attemptId:values[1],priceId:values[2],origin:values[3],attemptStartedMs:Date.now(),stripeCheckoutSessionId:null};
      return [{...s.row}];
    }
    if(sql.includes('SELECT *')) return s.row && s.row.userId===values[0]?[{...s.row}]:[];
    if(sql.includes('SET "attemptId"')){
      if(s.row.userId!==values[1]||s.row.attemptId!==values[2]||s.row.stripeCheckoutSessionId!==values[3])return [];
      Object.assign(s.row,{attemptId:values[0],attemptStartedMs:Date.now(),stripeCheckoutSessionId:null});return [{...s.row}];
    }
    if(sql.includes('SET "stripeCheckoutSessionId"')){
      if(s.loseLink)return [];
      if(s.row.userId!==values[1]||s.row.attemptId!==values[2]||(s.row.stripeCheckoutSessionId&&s.row.stripeCheckoutSessionId!==values[0]))return [];
      s.row.stripeCheckoutSessionId=values[0];return [{userId:values[1]}];
    }
    throw Error("Unexpected SQL");
  }}`],
  ["stripe", `export default class Stripe {
    constructor(key){globalThis.__membershipTest.calls.push(["key",key])}
    prices={retrieve:async(id)=>{const s=globalThis.__membershipTest;s.calls.push(["price",id]);return s.price}}
    checkout={sessions:{
      create:async(p,o)=>{const s=globalThis.__membershipTest;s.calls.push(["create",p,o]);if(s.byKey.has(o.idempotencyKey))return s.byKey.get(o.idempotencyKey);
        const id="cs_test_"+(s.sessions.size+1);const v={...p,id,livemode:false,status:"open",payment_status:"unpaid",url:"https://checkout.stripe.com/test/"+id};
        s.byKey.set(o.idempotencyKey,v);s.sessions.set(id,v);return v;
      },
      retrieve:async(id)=>{const s=globalThis.__membershipTest;s.calls.push(["retrieve",id]);return s.sessions.get(id)}
    }}
    billingPortal={sessions:{create:async(p)=>{const s=globalThis.__membershipTest;s.calls.push(["portal",p]);return {url:"https://billing.stripe.com/p/session",livemode:s.portalLive}}}}
  }`],
]);
const h = registerHooks({resolve(specifier,context,next){
  if(stubs.has(specifier))return {url:"data:text/javascript,"+encodeURIComponent(stubs.get(specifier)),shortCircuit:true};
  if(specifier==="../../../lib/harbor-membership")return next(specifier+".ts",context);
  return next(specifier,context);
}});
const { POST, GET } = await import("../app/api/harbor-membership/route.ts");
h.deregister();

function request(body={action:"start",acceptMonthlyCharge:true},origin=site) {
  return new Request(site+"/api/harbor-membership",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)});
}
function clear() { Object.assign(s,{row:null,user:"user-1",authCalls:0,calls:[],queries:[],price,sessions:new Map(),byKey:new Map(),loseLink:false,portalLive:false}); }
test("separate authenticated test billing lifecycle", async t=>{
  const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]])); Object.assign(process.env,env);
  const originalFetch=globalThis.fetch; globalThis.fetch=async()=>{throw Error("Unexpected external fetch")};
  try {
    await t.test("disabled or production rejects before identity, database or Stripe",async()=>{
      clear(); process.env.VERCEL_ENV="production";
      assert.equal((await POST(request())).status,503);
      assert.equal((await (await GET()).json()).testCheckoutAvailable,false);
      assert.equal(s.authCalls,0);assert.equal(s.calls.length,0);assert.equal(s.queries.length,0);
      process.env.VERCEL_ENV="preview";
    });
    await t.test("cross-site, missing consent, and anonymous requests cannot initiate billing",async()=>{
      clear();assert.equal((await POST(request(undefined,"https://other.invalid"))).status,403);
      assert.equal((await POST(request({action:"start",acceptMonthlyCharge:false}))).status,400);
      assert.equal((await POST(request({action:["start"],acceptMonthlyCharge:false}))).status,400);
      s.user=null;assert.equal((await POST(request())).status,401);assert.equal(s.calls.length,0);
    });
    await t.test("wrong recurring price cannot create a checkout",async()=>{
      clear();s.price={...price,unit_amount:250};assert.equal((await POST(request())).status,503);assert.ok(!s.calls.some(v=>v[0]==="create"));
    });
    await t.test("client cannot override price, customer or quantity; open checkout reuses previous attempt",async()=>{
      clear();
      const res=await POST(request({action:"start",acceptMonthlyCharge:true,price:"price_evil",customer:"cus_someoneelse",quantity:60}));
      assert.equal(res.status,200);assert.equal(res.headers.get("cache-control"),"private, no-store");
      const created=s.calls.find(c=>c[0]==="create");
      assert.deepEqual(created[1].line_items,[{price:price.id,quantity:1}]);
      assert.equal(created[1].customer,undefined);assert.equal(created[1].metadata.userId,"user-1");
      assert.equal(created[1].metadata.purpose,HARBOR_MEMBERSHIP_PURPOSE);
      assert.equal(created[1].mode,"subscription");assert.equal(s.row.stripeCheckoutSessionId,"cs_test_1");
      assert.equal((await POST(request())).status,200);
      assert.equal(s.calls.filter(c=>c[0]==="create").length,1);
    });
    await t.test("lost link never returns a payment URL; retry recovers same Stripe checkout",async()=>{
      clear();s.loseLink=true;
      const failed=await POST(request());assert.equal(failed.status,409);assert.equal((await failed.json()).url,undefined);
      s.loseLink=false;assert.equal((await POST(request())).status,200);
      const creates=s.calls.filter(c=>c[0]==="create");
      assert.equal(creates.length,2);assert.deepEqual(creates[0][2],creates[1][2]);assert.equal(s.sessions.size,1);
    });
    await t.test("uncertain old attempt is not rotated or sent to Stripe",async()=>{
      clear();s.row={userId:s.user,attemptId:"old-attempt",origin:site,priceId:price.id,attemptStartedMs:Date.now()-24*3600*1000,stripeCheckoutSessionId:null};
      assert.equal((await POST(request())).status,409);assert.ok(!s.calls.some(c=>c[0]==="create"));assert.equal(s.row.attemptId,"old-attempt");
    });
    await t.test("only confirmed unpaid expiry starts a new attempt",async()=>{
      clear();assert.equal((await POST(request())).status,200);
      const first=s.row.attemptId; s.sessions.get("cs_test_1").status="expired";
      assert.equal((await POST(request())).status,200);assert.notEqual(s.row.attemptId,first);assert.equal(s.sessions.size,2);
    });
    await t.test("completed session prevents duplicates; another account cannot manage it",async()=>{
      clear();assert.equal((await POST(request())).status,200);
      const session=s.sessions.get("cs_test_1");Object.assign(session,{status:"complete",payment_status:"paid",customer:"cus_owned",subscription:"sub_test"});
      assert.equal((await POST(request())).status,409);
      const managed=await POST(request({action:"manage",customer:"cus_bad"}));assert.equal(managed.status,200);
      assert.equal(s.calls.find(c=>c[0]==="portal")[1].customer,"cus_owned");
      session.metadata.userId="someone-else";
      assert.equal((await POST(request({action:"manage"}))).status,409);
      assert.equal(s.calls.filter(c=>c[0]==="portal").length,1);
      assert.equal(s.sessions.size,1);
    });
  } finally { globalThis.fetch=originalFetch; for(const [k,v] of Object.entries(old)) { if(v===undefined)delete process.env[k];else process.env[k]=v; } }
});
