import "./signals.js";
import {bridge, readText, writeText} from "./folder.js";
import {installAvailableUpdate, updatesConfigured} from "./browser-updater.js";

const defaults = {lots: "0.01", points: 200, target: "fixed"};
const panelUrl = new URL("panel.html", import.meta.url).href;
const updateAlarm = "gold-copier-release";
const listenerAlarm = "telegram-copier-listener";
const checkInterval = 6 * 60 * 60 * 1000;
let queue = Promise.resolve();
let updateCheck;
let listenerCheck;
let listenerTabId;
let refreshPending = false;

function enqueue(action) {
  const result = queue.then(action);
  queue = result.catch(() => {});
  return result;
}

chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({url: panelUrl});
  void checkUpdate();
  void checkListener();
});

async function scheduleUpdates() {
  if (updatesConfigured && !await chrome.alarms.get(updateAlarm)) {
    await chrome.alarms.create(updateAlarm, {periodInMinutes: checkInterval / 60000});
  }
}

async function restoreUpdateSession() {
  const {updateResume, peer} = await chrome.storage.local.get(["updateResume", "peer"]);
  if (!updateResume) return;
  await chrome.storage.local.remove("updateResume");
  if (updateResume.version !== chrome.runtime.getManifest().version || updateResume.peer !== peer ||
      updateResume.expires < Date.now()) return;
  const {folder, identity} = await bridge();
  const enabled = ["TGC2", identity.login, identity.server, identity.symbol, peer.slice(1), "END"].join("\t");
  if ((await readText(folder, "entries.tsv"))?.trim() === enabled) {
    await chrome.storage.session.set({armed: true, armedAt: updateResume.armedAt});
  }
}

async function inspectListener() {
  const script = chrome.runtime.getManifest().content_scripts[0];
  const [{peer}, tabs] = await Promise.all([
    chrome.storage.local.get("peer"), chrome.tabs.query({url: script.matches}),
  ]);
  listenerTabId = tabs.length === 1 ? tabs[0].id : undefined;
  let result;
  if (tabs.length !== 1) {
    result = {status: tabs.length ? "multiple" : "closed"};
  } else if (tabs[0].frozen || tabs[0].discarded) {
    result = {status: "inactive"};
  } else {
    const tab = tabs[0];
    const ping = () => chrome.tabs.sendMessage(tab.id, {type: "listener-status", selectedPeer: peer}).catch(() => null);
    let reply = await ping();
    if (reply?.watcher !== 3) {
      await chrome.scripting.executeScript({target: {tabId: tab.id}, files: script.js}).catch(() => {});
      reply = await ping();
    }
    if (reply?.watcher === 3 && !reply.nativeReady) {
      const native = chrome.runtime.getManifest().content_scripts.find(item => item.world === "MAIN");
      await chrome.scripting.executeScript({target: {tabId: tab.id}, files: native.js, world: "MAIN"}).catch(() => {});
      reply = await ping();
    }
    const observingPeer = reply?.peer || (reply?.nativeReady && reply.hidden ? peer : undefined);
    if (reply?.watcher !== 3) result = {status: "offline"};
    else if (!observingPeer) result = {status: "channel-empty"};
    else if (peer !== observingPeer) result = {status: "wrong-channel", peer: observingPeer};
    else {
      if (tab.autoDiscardable) await chrome.tabs.update(tab.id, {autoDiscardable: false}).catch(() => {});
      result = {status: "watching", peer, nativeReady: reply.nativeReady,
        hidden: Boolean(reply.hidden || !tab.active), network: reply.network || "unknown",
        recoveryDelayed: Boolean(reply.recoveryDelayed)};
    }
  }
  if (peer && !await chrome.alarms.get(listenerAlarm)) {
    await chrome.alarms.create(listenerAlarm, {periodInMinutes: 0.5});
  }
  const {telegramWatch} = await chrome.storage.session.get("telegramWatch");
  if (JSON.stringify(telegramWatch) !== JSON.stringify(result)) {
    await chrome.storage.session.set({telegramWatch: result});
  }
  const warning = peer && (result.status !== "watching" || result.network === "disconnected" ||
    (result.hidden && (!result.nativeReady || result.recoveryDelayed)));
  await chrome.action.setBadgeText({text: warning ? "!" : ""});
  return result;
}

function checkListener() {
  listenerCheck ||= inspectListener().catch(error => ({status: "offline", error: error.message}))
    .finally(() => { listenerCheck = undefined; });
  return listenerCheck;
}

function refreshListener() {
  if (!listenerCheck) {
    void checkListener();
  } else if (!refreshPending) {
    refreshPending = true;
    void listenerCheck.finally(() => {
      refreshPending = false;
      void checkListener();
    });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void enqueue(async () => {
    await restoreUpdateSession().catch(console.warn);
    await checkListener();
  }).catch(console.warn);
  void scheduleUpdates().catch(console.warn);
});

chrome.runtime.onStartup.addListener(() => {
  void scheduleUpdates().catch(console.warn);
  void checkUpdate();
  void checkListener();
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === updateAlarm) void checkUpdate();
  if (alarm.name === listenerAlarm) void checkListener();
});

chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (/^https:\/\/web\.telegram\.org\/k\//.test(tab.url || "") &&
      (change.status === "complete" || change.discarded !== undefined || change.frozen !== undefined || change.url)) {
    void checkListener();
  }
});

chrome.tabs.onRemoved.addListener(id => {
  if (id === listenerTabId) void checkListener();
});

chrome.tabs.onActivated.addListener(() => {
  if (listenerTabId !== undefined) refreshListener();
});

async function openWatchWindow() {
  const tabs = await chrome.tabs.query({url: "https://web.telegram.org/k/*"});
  if (tabs.length !== 1) throw new Error("Open one Telegram Web K tab on the signal channel first.");
  const tab = tabs[0];
  const window = await chrome.windows.get(tab.windowId);
  if (window.type === "popup") {
    await chrome.windows.update(window.id, {focused: true, state: "normal"});
  } else {
    await chrome.windows.create({tabId: tab.id, type: "popup", focused: true, width: 550, height: 720});
  }
  void checkListener();
}

async function useBackgroundTab(windowId) {
  const tabs = await chrome.tabs.query({url: "https://web.telegram.org/k/*"});
  if (tabs.length !== 1) throw new Error("Open one Telegram Web K tab on the signal channel first.");
  const tab = tabs[0];
  const original = await chrome.windows.get(tab.windowId);
  if (original.type === "popup") {
    // Moving between windows requires a normal source window in Chromium.
    const normal = await chrome.windows.create({tabId: tab.id, type: "normal", focused: false});
    if (windowId !== undefined && windowId !== normal.id) {
      const destination = await chrome.windows.get(windowId).catch(() => null);
      if (destination?.type === "normal" && destination.incognito === tab.incognito) {
        await chrome.tabs.move(tab.id, {windowId, index: -1});
      }
    }
  }
  await chrome.tabs.update(tab.id, {autoDiscardable: false});
  refreshListener();
}

function checkUpdate(force = false) {
  if (!updatesConfigured) return Promise.resolve({status: "unconfigured"});
  if (updateCheck) return updateCheck;
  updateCheck = (async () => {
    if (!force) {
      const {releaseCheck} = await chrome.storage.local.get("releaseCheck");
      if (releaseCheck?.checkedAt && Date.now() - releaseCheck.checkedAt < checkInterval) return releaseCheck;
    }
    const result = await installAvailableUpdate().catch(error => ({error: error.message}));
    await chrome.storage.local.set({releaseCheck: {...result, checkedAt: Date.now()}});
    if (result.status === "installed") {
      await enqueue(async () => {
        const {peer} = await chrome.storage.local.get("peer");
        const {armed, armedAt} = await chrome.storage.session.get(["armed", "armedAt"]);
        if (armed && peer) {
          await chrome.storage.local.set({updateResume: {
            version: result.version, peer, armedAt, expires: Date.now() + 120000,
          }});
        }
        chrome.runtime.reload();
      });
    }
    return result;
  })().catch(error => ({error: error.message})).finally(() => { updateCheck = undefined; });
  return updateCheck;
}

async function publish(posts) {
  const [{peer, settings = defaults, highWater = {}, activities = []}, {armed = false, armedAt = 0}] = await Promise.all([
    chrome.storage.local.get(["peer", "settings", "highWater", "activities"]),
    chrome.storage.session.get(["armed", "armedAt"]),
  ]);
  const activity = [];
  let connected;
  for (const post of posts) {
    if (post.peer !== peer || !/^[1-9]\d{0,15}$/.test(post.post) || !Number.isSafeInteger(post.sentAt)) continue;
    const number = Number(post.post);
    if (number <= (highWater[peer] || 0)) continue;
    const signal = goldSignals.parse(post.text);
    if (!signal) continue;
    const key = `${peer.slice(1)}-${post.post}`;
    const fresh = goldSignals.fresh(post.sentAt);
    const entryAllowed = armed && post.sentAt >= armedAt && fresh;
    let handedOffAt;
    let status;
    try {
      if (signal.valid === false) {
        status = "Rejected · SL or TP is on the wrong side of the entry range";
      } else if (!fresh && signal.low === undefined) {
        status = "Skipped · Telegram post arrived too late for instant entry";
      } else if (!entryAllowed && signal.low === undefined) {
        status = "Skipped · entries paused";
      } else {
        connected ||= await bridge();
        const {folder, identity} = connected;
        const fields = ["TGC2", identity.login, identity.server, identity.symbol, key, signal.side,
          entryAllowed ? "1" : "0", settings.lots, String(settings.points), settings.target,
          signal.low ?? 0, signal.high ?? 0, signal.sl ?? 0, ...(signal.targets ?? [])];
        if (!await readText(folder, `receipt-${key}.txt`)) {
          await writeText(folder, `order-${key}.tsv`, fields.join("\t") +
            `\tEND\r\nSENT\t${Math.floor(post.sentAt / 1000)}\r\n`);
          handedOffAt = Date.now();
        }
        status = "Sent to MT5";
      }
    } catch (error) {
      status = error.message;
    }
    highWater[peer] = number;
    activity.push({key, text: post.text.split(/\r?\n/, 1)[0], status,
      sentAt: post.sentAt, detectedAt: post.detectedAt, handedOffAt});
  }
  if (activity.length) {
    const keys = new Set(activity.map(item => item.key));
    // The EA owns durable per-signal receipts. Persist browser history and its watermark together.
    await chrome.storage.local.set({
      highWater,
      activities: [...activity.reverse(), ...activities.filter(item => !keys.has(item.key))].slice(0, 80),
    });
  }
}

async function setArmed(enabled) {
  const {peer} = await chrome.storage.local.get("peer");
  if (!peer && enabled) throw new Error("Select your Telegram channel first.");
  if (enabled) {
    const listener = await checkListener();
    if (listener.status !== "watching" || listener.peer !== peer) {
      throw new Error("Open the selected channel in a single Telegram Web K tab and wait for the listener to connect.");
    }
  }
  const {folder, identity} = await bridge();
  if (!enabled) await chrome.storage.session.set({armed: false, armedAt: 0});
  await writeText(folder, "entries.tsv",
    ["TGC2", identity.login, identity.server, identity.symbol, enabled ? peer.slice(1) : "0", "END"].join("\t") + "\n");
  if (enabled) await chrome.storage.session.set({armed: true, armedAt: Math.floor(Date.now() / 1000) * 1000});
}

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  let action;
  if (request.type === "posts" && /^https:\/\/web\.telegram\.org\/k\//.test(sender.url || "")) {
    action = () => publish(request.posts);
  } else if (request.type === "listener-visibility" && /^https:\/\/web\.telegram\.org\/k\//.test(sender.url || "")) {
    refreshListener();
    reply({ok: true});
    return;
  } else if (request.type === "check-listener" && sender.url === panelUrl) {
    checkListener().then(reply);
    return true;
  } else if (request.type === "watch-window" && sender.url === panelUrl) {
    action = openWatchWindow;
  } else if (request.type === "background-tab" && sender.url === panelUrl) {
    action = () => useBackgroundTab(sender.tab?.windowId);
  } else if (request.type === "check-update" && sender.url === panelUrl) {
    checkUpdate(true).then(reply);
    return true;
  } else if (request.type === "arm" && sender.url === panelUrl) {
    action = () => setArmed(request.enabled === true);
  } else {
    return;
  }
  enqueue(action).then(() => reply({ok: true}), (error) => reply({error: error.message}));
  return true;
});
