const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const {setImmediate: settle} = require("node:timers/promises");
const vm = require("node:vm");

test("recovers a fresh rendered post, retries an interrupted handoff, and stops after acknowledgement", async () => {
  const bubbles = [];
  const deliveries = [];
  let recover;
  const content = {
    textContent: "Gold Sell Now",
    cloneNode() { return this; },
    querySelectorAll() { return []; },
  };
  const context = vm.createContext({
    document: {body: {}, querySelectorAll: () => bubbles, addEventListener() {}, dispatchEvent() {}},
    window: {addEventListener() {}},
    CustomEvent: class {},
    MutationObserver: class { observe() {} },
    setInterval(handler) { recover = handler; return 1; },
    clearInterval() {},
    chrome: {
      runtime: {
        id: "fixture",
        async sendMessage(message) {
          deliveries.push(message);
          if (deliveries.length === 1) throw new Error("Interrupted handoff");
          return {ok: true};
        },
        onMessage: {addListener() {}},
      },
      storage: {
        local: {async get() { return {peer: "-1008"}; }},
        onChanged: {addListener() {}},
      },
    },
  });
  for (const name of ["signals.js", "telegram-web.js"]) {
    vm.runInContext(fs.readFileSync(require.resolve(`../extension/${name}`), "utf8"), context);
  }
  await settle();
  bubbles.push({
    dataset: {mid: "21", peerId: "-1008", timestamp: String(Math.floor(Date.now() / 1000))},
    isConnected: true,
    querySelector: () => content,
  });
  recover();
  await settle();
  recover();
  await settle();
  recover();
  await settle();
  assert.equal(deliveries.length, 2);
  assert.equal(deliveries[0].posts[0].text, "Gold Sell Now");
  assert.equal(deliveries[0].posts[0].post, deliveries[1].posts[0].post);
});
