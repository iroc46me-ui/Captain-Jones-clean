import { test } from "node:test";
import assert from "node:assert/strict";
import { checkHarborMessage, harborBuyerDisplayName } from "../lib/harbor-message-protection.ts";

const blocked = [
  "Pay me directly",
  "Avoid the platform fees",
  "Send me money via PayPal",
  "Buy it from me outside the Harbor",
  "Pay me via Zelle",
  "Pay by Cash App",
  "Let's buy it off-site",
  "Skip the DJJT checkout",
  "Contact me on WhatsApp",
  "DM us on Instagram",
  "Send to buyer@example.com",
  "buyer [at] example [dot] com",
  "buyer at example dot com",
  "BUYER＠EXAMPLE．COM",
  "buyer@exam\u200Bple.com",
  "Call (480) 555-0100",
  "+1 480-555-0100",
  "4805550100",
  "https://paypal.me/example",
  "https://checkout.paypal.com/example",
  "https://buy.stripe.com/example",
  "https://square.link/u/example",
  "cash.app/$example",
  "https://www.instagram.com/example",
  "wa.me/14805550100",
  "https://t.me/example",
];

const allowed = [
  "Can you describe the condition?",
  "Can I collect the item in person after checkout?",
  "I can meet at noon for local pickup after payment.",
  "Does DJJT accept PayPal?",
  "The item is 12.5 inches long and weighs 3.8 pounds.",
  "The reference number is AB4805550100CD.",
  "Tracking number: 9400111899223856929400",
  "Here is the manufacturer's manual: https://example.com/manual",
  "The 480-volt motor has a 555-watt rating.",
  "I can pay through Harbor checkout.",
];

test("blocks previously detected and common direct contact/payment attempts", () => {
  for (const message of blocked) assert.equal(checkHarborMessage(message), true, message);
});

test("preserves normal product questions, pickup coordination and tracking", () => {
  for (const message of allowed) assert.equal(checkHarborMessage(message), false, message);
});

test("buyer display names never fall back to email or obvious contact details", () => {
  for (const name of [null, undefined, "", "  ", "buyer@example.com", "480-555-0100", "buyer [at] example [dot] com", 42]) {
    assert.equal(harborBuyerDisplayName(name), "Harbor Buyer");
  }
  assert.equal(harborBuyerDisplayName("  Davey Jones  "), "Davey Jones");
  assert.equal(harborBuyerDisplayName("Nugget Ned"), "Nugget Ned");
});
