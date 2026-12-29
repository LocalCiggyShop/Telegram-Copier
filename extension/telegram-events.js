// Runs inside Telegram Web K's existing page. It subscribes to the client's
// local message events without making Telegram requests.
(() => {
  if (window.telegramCopierEvents) return;
  window.telegramCopierEvents = true;
  let root;
  let peer;

  function forward(message) {
    if (message?._ !== "message" || String(message.peerId) !== peer ||
        typeof message.message !== "string" || !/Gold\s+(Buy|Sell)\s+Now/i.test(message.message)) return;
    document.dispatchEvent(new CustomEvent("telegram-copier-post", {detail: JSON.stringify({
      peer, post: String(message.mid), sentAt: Number(message.date) * 1000,
      detectedAt: Date.now(), text: message.message,
    })}));
  }

  const append = event => forward(event?.message);

  document.addEventListener("telegram-copier-events-probe", event => {
    peer = /^-[1-9]\d{0,17}$/.test(event.detail) ? event.detail : undefined;
    const candidate = window.rootScope;
    if (candidate && candidate !== root &&
        typeof candidate.addEventListener === "function" && typeof candidate.removeEventListener === "function") {
      if (root) {
        root.removeEventListener("history_append", append);
        root.removeEventListener("history_multiappend", forward);
      }
      candidate.addEventListener("history_append", append);
      candidate.addEventListener("history_multiappend", forward);
      root = candidate;
    }
    const ready = Boolean(root && root === candidate);
    let network = "unknown";
    try {
      if (ready && typeof root.getConnectionStatus === "function") {
        const statuses = Object.values(root.getConnectionStatus() || {}).filter(item =>
          item?.isFileNetworker === false && Number.isInteger(item.status));
        // Telegram Web K exposes Connected as status 0 on its non-file networkers.
        if (statuses.length) network = statuses.some(item => item.status === 0) ? "connected" : "disconnected";
      }
    } catch { /* The message listener remains usable if connection details are unavailable. */ }
    document.dispatchEvent(new CustomEvent("telegram-copier-events-status", {detail: JSON.stringify({ready, network})}));
  });
})();
