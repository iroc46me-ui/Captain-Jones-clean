import {test} from "node:test";
import assert from "node:assert/strict";
import {getHarborSaleBreakdown, getHarborFeePercent, FOUNDING_ENROLLMENT_DAYS} from "../lib/harbor-fees.ts";
import {validateSellerApplication,isHarborAdmin} from "../lib/seller-application.ts";

const seller = {foundingCrewJoinedAt:"2027-01-01T00:00:00Z",foundingFeeStartsAt:"2027-02-01T00:00:00Z",foundingFeeEndsAt:"2027-05-01T00:00:00Z"};
test("ninety-day enrollment and permanent founding commission", () => {
  assert.equal(FOUNDING_ENROLLMENT_DAYS,90);
  for(const [instant, expected] of [["2027-01-31T23:59:59.999Z",10],["2027-02-01T00:00:00Z",8],["2027-04-30T23:59:59.999Z",8],["2027-05-01T00:00:00Z",8],["2047-05-01T00:00:00Z",8]]) assert.equal(getHarborFeePercent(seller,new Date(instant)),expected);
});
test("prelaunch, incomplete, malformed and invalid chronology fail to standard fee", () => {
  for (const data of [{...seller,foundingFeeStartsAt:null,foundingFeeEndsAt:null},{...seller,foundingCrewJoinedAt:"invalid"},{...seller,foundingCrewJoinedAt:null},{...seller,foundingFeeStartsAt:"invalid"},{...seller,foundingCrewJoinedAt:"2027-03-01"}]) assert.equal(getHarborFeePercent(data,new Date("2027-03-10")),10);
});
test("permanent founding commission ignores legacy expiry", () => {
  for (const ends of [null, "invalid", "2027-05-01T00:00:00Z"]) {
    assert.equal(getHarborFeePercent(
      {...seller, foundingFeeEndsAt: ends},
      new Date("2047-01-01T00:00:00Z")
    ), 8);
  }
});

test("applications trim content and enforce bounded fields", () => {
  const valid={sellerName:"  Shop  ",primaryItems:"Tools",story:"My story"};
  assert.deepEqual(validateSellerApplication({...valid, status:"APPROVED", userId:"other"}),{sellerName:"Shop",primaryItems:"Tools",story:"My story",website:""});
  for (const input of [null,{}, {...valid,sellerName:" "},{...valid,story:"x".repeat(2001)},{...valid,website:123}]) assert.throws(()=>validateSellerApplication(input));
});
test("admin access fails closed and uses exact authenticated IDs",()=>{
  assert.equal(isHarborAdmin("user_1",undefined),false);
  assert.equal(isHarborAdmin(null,"user_1"),false);
  assert.equal(isHarborAdmin("user_1","user_11"),false);
  assert.equal(isHarborAdmin("user_1"," user_1, user_2 "),true);
});

test("tax stays outside the commission base and seller proceeds, including buyer-paid shipping", () => {
  for (const [rate, expectedFee, proceeds] of [[8,880,10120],[10,1100,9900]]) {
    const noTax = getHarborSaleBreakdown(10000,1000,0,rate);
    const taxed = getHarborSaleBreakdown(10000,1000,800,rate);
    assert.equal(taxed.harborFeeCents, expectedFee);
    assert.equal(taxed.sellerProceedsCents, proceeds);
    assert.equal(taxed.buyerTotalCents,11800);
    assert.equal(taxed.harborFeeCents,noTax.harborFeeCents);
    assert.equal(taxed.sellerProceedsCents,noTax.sellerProceedsCents);
    assert.equal(taxed.buyerTotalCents,taxed.harborFeeCents+taxed.sellerProceedsCents+taxed.taxCents);
  }
  assert.equal(getHarborSaleBreakdown(1999,0,0,10).harborFeeCents,200);
  assert.equal(getHarborSaleBreakdown(1_000_000,0,0,10).harborFeeCents,100_000);
  for(const values of [[-1,0,0,10],[100,0,-1,10],[100,0,0,101],[100,0,0,NaN],[100,0,0,3.5],[0,0,0,10],[100,0.5,0,10],[2147483647,1,0,10]]) {
    assert.throws(()=>getHarborSaleBreakdown(...values));
  }
});
