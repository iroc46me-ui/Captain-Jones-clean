import {test} from "node:test";
import assert from "node:assert/strict";
import {getHarborFeePercent, FOUNDING_PROMOTION_MONTHS, FOUNDING_ENROLLMENT_DAYS} from "../lib/harbor-fees.ts";
import {validateSellerApplication,isHarborAdmin} from "../lib/seller-application.ts";

const seller = {foundingCrewJoinedAt:"2027-01-01T00:00:00Z",foundingFeeStartsAt:"2027-02-01T00:00:00Z",foundingFeeEndsAt:"2027-05-01T00:00:00Z"};
test("three calendar months, ninety-day enrollment, exclusive fee expiry", () => {
  assert.equal(FOUNDING_PROMOTION_MONTHS,3);
  assert.equal(FOUNDING_ENROLLMENT_DAYS,90);
  for(const [instant, expected] of [["2027-01-31T23:59:59.999Z",5],["2027-02-01T00:00:00Z",3],["2027-04-30T23:59:59.999Z",3],["2027-05-01T00:00:00Z",5]]) assert.equal(getHarborFeePercent(seller,new Date(instant)),expected);
});
test("prelaunch, incomplete, malformed and invalid chronology fail to standard fee", () => {
  for (const data of [{...seller,foundingFeeStartsAt:null,foundingFeeEndsAt:null},{...seller,foundingFeeEndsAt:"invalid"},{...seller,foundingCrewJoinedAt:"2027-03-01"}]) assert.equal(getHarborFeePercent(data,new Date("2027-03-10")),5);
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
