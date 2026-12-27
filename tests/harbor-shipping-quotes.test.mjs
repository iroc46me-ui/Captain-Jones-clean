import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { parseShippingCents, validShippingZip, validQuoteId, SHIPPING_QUOTE_HOURS, QUOTED_SHIPPING } from "../lib/harbor-shipping-quotes.ts";

test("shipping quotes use exact cents and a US ZIP, not arbitrary contact details", () => {
  for (const [input, cents] of [["0",0],["12.5",1250],["12.05",1205],["999999.99",99999999]]) assert.equal(parseShippingCents(input),cents);
  for (const input of ["-1","1.234","1e3","$1","1,000",100,"1000000","",null," 2 "]) assert.equal(parseShippingCents(input),null);
  assert.equal(validShippingZip("02001"),true);
  for(const zip of ["1234","12345-6789","12345 abc",12345]) assert.equal(validShippingZip(zip),false);
  assert.equal(SHIPPING_QUOTE_HOURS,24);
});
const state = { user: "seller-1", results: [], queries: [], failure: null };
globalThis.__shippingQuoteTest = state;
const stubs = new Map([
  ["next/server",`export const NextResponse={json:(v,i)=>Response.json(v,i)}`],
  ["../../../lib/ensure-user",`export async function ensureUser(){const s=globalThis.__shippingQuoteTest;if(!s.user)throw Error("Unauthorized.");return {id:s.user}}`],
  ["@neondatabase/serverless",`export function neon(){return async(strings,...values)=>{const s=globalThis.__shippingQuoteTest;s.queries.push({sql:strings.join("?"),values});if(s.failure)throw Object.assign(new Error("simulation"),{code:s.failure});if(!s.results.length)throw Error("Unexpected SQL");return s.results.shift()}}`],
]);
const hook=registerHooks({resolve(specifier,context,next){
  if(stubs.has(specifier))return {url:"data:text/javascript,"+encodeURIComponent(stubs.get(specifier)),shortCircuit:true};
  if(specifier==="../../../lib/harbor-shipping-quotes")return next(specifier+".ts",context);
  return next(specifier,context);
}});
const { GET, POST }=await import("../app/api/harbor-shipping-quotes/route.ts");
hook.deregister();
const site="https://harbor.invalid", url=site+"/api/harbor-shipping-quotes";
const quoteId="a9f92ea0-f591-4d3e-b48e-adaf53cc104a";
assert.ok(validQuoteId(quoteId));
function reset(user="seller-1",results=[],failure=null){Object.assign(state,{user,results:[...results],queries:[],failure})}
function post(body, origin=site){return new Request(url,{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)})}
const offer={action:"offer",inquiryId:"inquiry-1",amount:"12.50",destinationZip:"85001"};
const accept={action:"accept",inquiryId:"inquiry-1",quoteId};
test("authenticated shipping quote workflow is isolated from payment and has atomic ownership/availability predicates",async t=>{
 const previous=process.env.DATABASE_URL;process.env.DATABASE_URL="simulation-only";
 try{
  await t.test("cross-origin, anonymous and invalid input do not mutate storage",async()=>{
    reset();assert.equal((await POST(post(offer,"https://outside.invalid"))).status,403);
    assert.equal((await POST(post({...offer,amount:"12.555"}))).status,400);
    assert.equal((await POST(post({...accept,quoteId:"fake"}))).status,400);
    reset(null);assert.equal((await POST(post(offer))).status,401);
    assert.equal(state.queries.length,0);
  });
  await t.test("only inquiry participants can fetch quote; no private buyer email or street address",async()=>{
    reset("stranger",[[]]);assert.equal((await GET(new Request(url+"?inquiryId=inquiry-1"))).status,404);
    const q=state.queries[0];assert.match(q.sql,/i\."buyerUserId" = \? OR s\."userId" = \?/);assert.doesNotMatch(q.sql,/buyerEmail|shippingDestination"/);
    reset("buyer-1",[[{role:"BUYER",eligible:true,quote:{id:quoteId,itemCents:5000,shippingCents:1250,destinationZip:"85001",state:"OFFERED"}}]]);
    const res=await GET(new Request(url+"?inquiryId=inquiry-1"));assert.equal(res.status,200);assert.equal(res.headers.get("cache-control"),"private, no-store");
    assert.equal((await res.json()).shipping.quote.id,quoteId);
  });
  await t.test("checkout details available only to buyer for current accepted exact quote",async()=>{
    reset("stranger",[[]]);assert.equal((await GET(new Request(url+"?quoteId="+quoteId))).status,404);
    const q=state.queries[0];assert.match(q.sql,/q\."id" = \? AND i\."buyerUserId" = \?/);
    assert.match(q.sql,/q\."acceptedAt" IS NOT NULL/);assert.match(q.sql,/q\."expiresAt" >/);
    assert.match(q.sql,/l\."reservedShippingQuoteId" IS NULL/);
    reset("buyer-1",[[{id:quoteId,itemCents:5000,shippingCents:1250,destinationZip:"85001"}]]);
    const res=await GET(new Request(url+"?quoteId="+quoteId));assert.equal(res.status,200);
    assert.equal((await res.json()).quote.shippingCents,1250);
  });
  await t.test("seller offer snapshots current listing revision and price; no client item price",async()=>{
    reset("seller-1",[[{id:quoteId}]]);const res=await POST(post({...offer,itemCents:1,feePercent:0,sellerId:"arbitrary"}));
    assert.equal(res.status,201);
    const q=state.queries[0];
    assert.match(q.sql,/s\."userId" = \?/);assert.match(q.sql,/i\."buyerUserId" IS DISTINCT FROM s\."userId"/);
    assert.match(q.sql,/FOR UPDATE OF l, i/);assert.match(q.sql,/l\."reservationId" IS NULL/);
    assert.match(q.sql,/e\."shippingRevision", e\."priceCents"/);
    assert.match(q.sql,/q\."acceptedAt" IS NULL OR q\."expiresAt"/);
    assert.match(q.sql,/INSERT INTO "InquiryMessage"/);
    assert.ok(q.values.includes(1250));assert.ok(q.values.includes(QUOTED_SHIPPING));assert.ok(!q.values.includes("arbitrary"));assert.ok(!q.values.includes(1));
    assert.equal(state.queries.length,1);
  });
  await t.test("buyer accepts exact, current, unexpired quote matching seller listing revision",async()=>{
    reset("buyer-1",[[{id:quoteId}]]);assert.equal((await POST(post({...accept,amount:"0"}))).status,200);
    const q=state.queries[0];assert.match(q.sql,/i\."buyerUserId" = \?/);
    assert.match(q.sql,/q\."id" = \?/);assert.match(q.sql,/q\."supersededAt" IS NULL AND q\."acceptedAt" IS NULL/);
    assert.match(q.sql,/q\."listingRevision" = e\."shippingRevision"/);assert.match(q.sql,/q\."expiresAt" >/);
    assert.ok(q.values.includes(quoteId));assert.ok(!q.values.includes("0"));
    assert.match(q.sql,/INSERT INTO "InquiryMessage"/);
    assert.equal(state.queries.length,1);
  });
  await t.test("stale, invalid role, reserved, repeat and concurrent quote conflict return 409",async()=>{
    for (const body of [offer,accept]){
      reset("wrong-role",[[]]);assert.equal((await POST(post(body))).status,409);
      reset("seller-1",[],"23505");assert.equal((await POST(post(body))).status,409);
    }
  });
 }finally{if(previous===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previous;}
});
