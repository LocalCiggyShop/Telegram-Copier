(() => {
  const number = "[0-9]{1,9}(?:\\.[0-9]{1,8})?";
  const format = new RegExp(
    `^Gold[ \\t]+(Buy|Sell)[ \\t]+Now(?:[ \\t]+(${number})[ \\t]*[-–][ \\t]*(${number})\\s+SL:[ \\t]*(${number})((?:\\s+TP:[ \\t]*${number}){1,6}))?$`, "i"
  );
  const target = new RegExp(`TP:[ \\t]*(${number})`, "gi");
  function fresh(sentAt, now = Date.now()) {
    const age = now - sentAt;
    return Number.isSafeInteger(sentAt) && age >= -2000 && age < 5000;
  }
  function parse(text) {
    const match = typeof text === "string" && text.length <= 2000 && format.exec(text.trim().replace(/\r?\n\s*Risky!$/i, ""));
    if (!match) return null;
    const side = match[1].toLowerCase();
    if (!match[2]) return {side};
    const [first, second, sl] = match.slice(2, 5).map(Number);
    const low = Math.min(first, second), high = Math.max(first, second);
    const targets = Array.from(match[5].matchAll(target), (item) => Number(item[1]));
    const valid = side === "buy"
      ? 0 < sl && sl < low && low <= high && high < Math.min(...targets)
      : 0 < Math.min(...targets) && Math.max(...targets) < low && low <= high && high < sl;
    return {side, low, high, sl, targets, valid};
  }
  globalThis.goldSignals = {parse, fresh};
})();
