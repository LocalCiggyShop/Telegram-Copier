const assert = require("node:assert/strict");
const test = require("node:test");
require("../extension/signals.js");
const {parse} = globalThis.goldSignals;

const sell = "Gold Sell Now 3700 - 3705\n\nSL: 3713\n\nTP: 3698\nTP: 3696\nTP: 3694\nTP: 3692\nTP: 3690\nTP: 3688";

test("recognizes immediate gold entries", () => {
  assert.deepEqual(parse(" Gold Sell Now "), {side: "sell"});
  assert.deepEqual(parse("gold   BUY now"), {side: "buy"});
});

test("recognizes all six optional Telegram targets", () => {
  assert.deepEqual(parse(sell), {
    side: "sell", low: 3700, high: 3705, sl: 3713,
    targets: [3698, 3696, 3694, 3692, 3690, 3688], valid: true,
  });
});

test("handles broker decimals and rejects reversed buy levels", () => {
  assert.equal(parse("GOLD Buy Now 3700.25 – 3705.00\r\nSL: 3695.4\r\nTP: 3708").valid, true);
  assert.equal(parse(sell.replace("Sell", "Buy")).valid, false);
});

test("ignores commentary, incomplete details, and extra instructions", () => {
  for (const text of ["Gold Buy Now?", "Do not Gold Sell Now", "TP1 hit", "Gold Buy Now 3700 - 3705", sell + "\nCancelled"]) {
    assert.equal(parse(text), null);
  }
});

test("accepts fresh Telegram timestamps and rejects delayed or clock-skewed entries", () => {
  const received = 1797428423123;
  const {fresh} = globalThis.goldSignals;
  assert.equal(fresh(received - 200, received), true);
  assert.equal(fresh(received - 4999, received), true);
  assert.equal(fresh(received - 5000, received), false);
  assert.equal(fresh(received - 7 * 60 * 1000, received), false);
  assert.equal(fresh(received + 2001, received), false);
  assert.equal(fresh(undefined, received), false);
});

test("recognizes the channel's risky buy alert and descending entry range", () => {
  assert.deepEqual(parse("Gold Buy Now\n\nRisky!"), {side: "buy"});
  assert.deepEqual(parse("Gold Buy Now 3628 - 3623\nSL: 3615\nTP: 3630\nTP: 3632"), {
    side: "buy", low: 3623, high: 3628, sl: 3615, targets: [3630, 3632], valid: true,
  });
  assert.equal(parse("Gold Buy Now\nRisky!\nCancel"), null);
});
