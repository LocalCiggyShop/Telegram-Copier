(() => {
  if (globalThis.goldCopierObserver) return;
  const bubbleSelector = ".bubbles-inner .bubble[data-mid][data-peer-id][data-timestamp]";
  const bodySelector = ":scope > .bubble-content-wrapper > .bubble-content > .message";
  const decorations = ".time, .bubble-name, .name, .reply, .reactions, .reply-summary, .message-footer";
  const activated = Math.floor(Date.now() / 1000) * 1000 - 4000;
  const sent = new Set();
  const pending = new Map();
  let selectedPeer;
  let sending = false;
  let recovery;
  let nativeReady = false;
  let network = "unknown";
  let lastRecovery = 0;

  function probeNative() {
    nativeReady = false;
    network = "unknown";
    document.dispatchEvent(new CustomEvent("telegram-copier-events-probe", {detail: selectedPeer}));
  }

  function candidates(node, found) {
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!element) return;
    const bubble = element.closest(bubbleSelector);
    if (bubble) found.add(bubble);
    else element.querySelectorAll(bubbleSelector).forEach((item) => found.add(item));
  }

  function read(bubble) {
    const {peerId, mid, timestamp} = bubble.dataset;
    const key = `${peerId}:${mid}`;
    if (!bubble.isConnected || peerId !== selectedPeer || sent.has(key) || pending.has(key) || !/^-[1-9]\d{0,17}$/.test(peerId)
        || !/^[1-9]\d{0,15}$/.test(mid) || !/^\d{10}$/.test(timestamp)
        || Number(timestamp) * 1000 < activated) return null;
    const content = bubble.querySelector(bodySelector);
    if (!content || !/Gold\s+(Buy|Sell)\s+Now/i.test(content.textContent)) return null;
    const copy = content.cloneNode(true);
    copy.querySelectorAll(decorations).forEach((item) => item.remove());
    copy.querySelectorAll("br").forEach((item) => item.replaceWith("\n"));
    const text = copy.textContent.trim();
    if (!goldSignals.parse(text)) return null;
    return {peer: peerId, post: mid, sentAt: Number(timestamp) * 1000, detectedAt: Date.now(), text};
  }

  async function deliver() {
    if (sending || !pending.size) return;
    sending = true;
    const batch = [...pending.entries()].sort((a, b) => Number(a[1].post) - Number(b[1].post));
    let delivered = false;
    try {
      const result = await chrome.runtime.sendMessage({type: "posts", posts: batch.map(([, post]) => post)});
      if (result?.ok) {
        for (const [key] of batch) {
          pending.delete(key);
          sent.add(key);
        }
        while (sent.size > 2000) sent.delete(sent.values().next().value);
        delivered = true;
      }
    } catch {
      // The recovery pass retries unacknowledged posts through the same freshness check.
    } finally {
      sending = false;
    }
    if (delivered && pending.size) void deliver();
  }

  function capture(bubbles) {
    for (const bubble of bubbles) {
      const post = read(bubble);
      if (post) pending.set(`${post.peer}:${post.post}`, post);
    }
    while (pending.size > 80) pending.delete(pending.keys().next().value);
    void deliver();
  }

  document.addEventListener("telegram-copier-events-status", event => {
    try {
      const status = JSON.parse(event.detail);
      nativeReady = status.ready === true;
      network = ["connected", "disconnected"].includes(status.network) ? status.network : "unknown";
    } catch {
      // An older page-world listener may remain until the Telegram tab reloads.
      nativeReady = event.detail === "ready";
    }
  });
  document.addEventListener("telegram-copier-post", event => {
    if (!chrome.runtime?.id || !selectedPeer) return;
    let post;
    try { post = JSON.parse(event.detail); } catch { return; }
    if (post?.peer !== selectedPeer || !/^[1-9]\d{0,15}$/.test(post.post) ||
        !Number.isSafeInteger(post.sentAt) || post.sentAt < activated || !goldSignals.parse(post.text)) return;
    const key = `${post.peer}:${post.post}`;
    if (sent.has(key) || pending.has(key)) return;
    pending.set(key, {...post, detectedAt: Date.now()});
    while (pending.size > 80) pending.delete(pending.keys().next().value);
    void deliver();
  });

  function recoverNewest() {
    if (!chrome.runtime?.id) {
      observer.disconnect();
      clearInterval(recovery);
      return;
    }
    if (!selectedPeer) return;
    lastRecovery = Date.now();
    const nodes = document.querySelectorAll(`${bubbleSelector}[data-peer-id="${selectedPeer}"]`);
    capture(Array.from({length: Math.min(nodes.length, 24)}, (_, i) => nodes[nodes.length - 1 - i]));
  }

  function select(peer) {
    const next = /^-[1-9]\d{0,17}$/.test(peer) ? peer : undefined;
    if (next === selectedPeer) return;
    selectedPeer = next;
    probeNative();
    pending.clear();
    clearInterval(recovery);
    if (selectedPeer) {
      recoverNewest();
      recovery = setInterval(recoverNewest, 1000);
    }
  }

  const observer = new MutationObserver((mutations) => {
    if (!chrome.runtime?.id) { observer.disconnect(); return; }
    if (!selectedPeer) return;
    const found = new Set();
    for (const mutation of mutations) {
      if (mutation.type === "characterData") candidates(mutation.target, found);
      if (mutation.target.nodeType === Node.ELEMENT_NODE) {
        const parent = mutation.target.closest(bubbleSelector);
        if (parent) found.add(parent);
      }
      for (const added of mutation.addedNodes) candidates(added, found);
    }
    if (found.size) capture(found);
  });
  observer.observe(document.body, {
    childList: true, characterData: true, subtree: true,
    attributeFilter: ["data-mid", "data-peer-id", "data-timestamp"],
  });
  globalThis.goldCopierObserver = observer;
  chrome.storage.local.get("peer").then(({peer}) => select(peer)).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.peer) select(changes.peer.newValue);
  });
  window.addEventListener("focus", recoverNewest);
  window.addEventListener("online", recoverNewest);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) recoverNewest();
    if (selectedPeer && chrome.runtime?.id) {
      chrome.runtime.sendMessage({type: "listener-visibility"}).catch(() => {});
    }
  });

  chrome.runtime.onMessage.addListener((request, sender, reply) => {
    if (request.type !== "current-channel" && request.type !== "listener-status") return;
    if (request.type === "listener-status") select(request.selectedPeer);
    probeNative();
    const nodes = [...document.querySelectorAll(bubbleSelector)];
    const visible = nodes.filter((item) => {
      const box = item.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && box.top < innerHeight && box.bottom > 0;
    });
    const candidates = document.hidden && !visible.length ? nodes : visible;
    const peers = [...new Set(candidates.map((item) => item.dataset.peerId))];
    reply({peer: peers.length === 1 && /^-[1-9]\d{0,17}$/.test(peers[0]) ? peers[0] : null,
      watcher: 3, nativeReady, network, hidden: document.hidden,
      recoveryDelayed: Boolean(lastRecovery && Date.now() - lastRecovery > 3000)});
  });
})();
