import { test } from "node:test";
import assert from "node:assert/strict";

import {
  validateAccountingAmount,
  sumAccountingAmounts,
  subtractAccountingAmounts
} from "../lib/harbor-accounting.ts";

test("known zero remains zero", () => {
  assert.equal(validateAccountingAmount(0), 0);
});

test("unknown amount remains unknown", () => {
  assert.equal(validateAccountingAmount(null), null);
});

test("integer cents are accepted", () => {
  assert.equal(validateAccountingAmount(300), 300);
});

test("invalid monetary amounts are rejected", () => {
  for (const value of [
    -1, 1.5, NaN, Infinity, undefined,
    "300", Number.MAX_SAFE_INTEGER + 1
  ]) {
    assert.throws(() => validateAccountingAmount(value));
  }
});

test("known amounts are summed exactly", () => {
  assert.equal(sumAccountingAmounts([300, 800, 1000]), 2100);
});

test("unknown amounts prevent a verified total", () => {
  assert.equal(sumAccountingAmounts([300, null]), null);
});

test("unknown amounts cannot conceal invalid values", () => {
  assert.throws(() => sumAccountingAmounts([null, -1]));
});

test("unsafe accounting totals are rejected", () => {
  assert.throws(() =>
    sumAccountingAmounts([Number.MAX_SAFE_INTEGER, 1])
  );
});

test("known revenue minus known expenses", () => {
  assert.equal(subtractAccountingAmounts(1000, 320), 680);
});

test("negative earnings are preserved as losses", () => {
  assert.equal(subtractAccountingAmounts(300, 500), -200);
});

test("unknown expenses prevent verified earnings", () => {
  assert.equal(subtractAccountingAmounts(1000, null), null);
});

test("unknown revenue prevents verified earnings", () => {
  assert.equal(subtractAccountingAmounts(null, 320), null);
});

test("verified zero expenses remain valid", () => {
  assert.equal(subtractAccountingAmounts(300, 0), 300);
});
