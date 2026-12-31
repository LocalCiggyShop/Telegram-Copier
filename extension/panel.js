import {folderStore, readText, receiver, writeText} from "./folder.js";
import {confirmExtensionFolder, updatesConfigured} from "./browser-updater.js";

const byId = (id) => document.getElementById(id);
const notice = byId("notice");
let folder;
let armed = false;
let busy = false;
const receipts = new Map();
const updateStatus = byId("update-status");
const updatePermission = {mode: "readwrite"};
let updateFolder;
const listenerLabels = {
  watching: "Listening to the selected Telegram channel.",
  closed: "Telegram Web K tab is closed.",
  multiple: "Keep one Telegram Web K tab open for the copier.",
  inactive: "Telegram tab is suspended. Bring it to the foreground.",
  offline: "Telegram listener is unavailable. Check the Telegram Web K tab.",
  "channel-empty": "Open the signal channel and go to its latest messages.",
  "wrong-channel": "The open channel differs from the selected channel.",
};

function showListener(result) {
  let label = listenerLabels[result?.status] || "Checking Telegram listener…";
  if (result?.status === "watching") {
    label += result.nativeReady ? " Telegram message events connected." : " Using rendered messages.";
    if (result.hidden) label += " Monitoring in the background.";
    if (result.network === "disconnected") label += " Telegram is reconnecting.";
    if (result.hidden && result.recoveryDelayed) label += " Background timers are delayed. Start Brave using the background launcher.";
    else if (result.hidden && !result.nativeReady) label += " Keep Telegram visible until its message events connect.";
  }
  byId("listener").textContent = label;
}

async function checkListener() {
  const result = await chrome.runtime.sendMessage({type: "check-listener"});
  showListener(result);
  return result;
}

async function act(operation) {
  if (busy) return;
  busy = true;
  try {
    const message = await operation();
    notice.textContent = message || "";
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    busy = false;
  }
}

async function showConnections() {
  const [{peer}, session, saved] = await Promise.all([
    chrome.storage.local.get("peer"), chrome.storage.session.get("armed"), folderStore("receiver"),
  ]);
  folder = saved?.folder;
  armed = Boolean(session.armed);
  let pendingActive = false;
  if (!armed && folder && await folder.queryPermission({mode: "readwrite"}) === "granted") {
    const control = (await readText(folder, "entries.tsv"))?.trim().split("\t");
    pendingActive = control?.[4] > 0;
  }
  byId("channel").textContent = peer ? `Telegram channel ${peer}` : "Telegram channel unselected";
  byId("account").textContent = saved
    ? `${saved.identity.symbol} · ${saved.identity.mode} · #${saved.identity.login}`
    : "MT5 folder unselected";
  byId("status").textContent = armed ? "Entries enabled" : pendingActive ? "MT5 range entries active" : "Entries paused";
  byId("status").dataset.armed = armed || pendingActive;
  byId("toggle").textContent = armed || pendingActive ? "Pause entries" : "Enable entries";
  byId("resume-entries").hidden = !pendingActive;
  armed ||= pendingActive;
}

async function renderActivity(refresh = false) {
  const {activities = []} = await chrome.storage.local.get("activities");
  const available = folder && await folder.queryPermission({mode: "readwrite"}) === "granted";
  const history = byId("history");
  const current = new Set(activities.map((row) => row.key));
  for (const key of receipts.keys()) if (!current.has(key)) receipts.delete(key);
  const rows = await Promise.all(activities.map(async (row) => {
    const item = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = row.text;
    const note = document.createElement("p");
    if (available && row.status === "Sent to MT5" && (refresh || !receipts.has(row.key))) {
      const latest = await readText(folder, `receipt-${row.key}.txt`);
      if (latest) receipts.set(row.key, latest);
    }
    const receipt = available ? receipts.get(row.key) : null;
    note.textContent = receipt?.trim() || row.status;
    item.append(title, note);
    if (Number.isFinite(row.sentAt) && Number.isFinite(row.detectedAt)) {
      const timing = document.createElement("p");
      const detected = Math.max(0, (row.detectedAt - row.sentAt) / 1000);
      timing.textContent = `Detected ~${detected.toFixed(1)}s after Telegram timestamp`;
      if (Number.isFinite(row.handedOffAt)) {
        timing.textContent += ` · MT5 inbox +${Math.max(0, row.handedOffAt - row.detectedAt)}ms`;
      }
      item.append(timing);
    }
    if (receipt?.startsWith("Waiting for entry range")) {
      const cancel = document.createElement("button");
      cancel.textContent = "Cancel signal";
      cancel.addEventListener("click", () => act(async () => {
        await writeText(folder, `cancel-${row.key}.txt`, "CANCEL\n");
        return "Cancellation sent to MT5.";
      }));
      item.append(cancel);
    }
    return item;
  }));
  if (!rows.length) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "No recognized signals yet.";
    rows.push(empty);
  }
  history.replaceChildren(...rows);
}

byId("channel-button").addEventListener("click", () => act(async () => {
  if (armed) throw new Error("Pause entries before switching channels.");
  const result = await checkListener();
  if (!result?.peer) throw new Error(listenerLabels[result?.status] || "Open the signal channel in Telegram Web K.");
  await chrome.storage.local.set({peer: result.peer});
  await showConnections();
  await checkListener();
  return "Telegram channel selected.";
}));

byId("watch-window").addEventListener("click", () => act(async () => {
  const response = await chrome.runtime.sendMessage({type: "watch-window"});
  if (!response?.ok) throw new Error(response?.error || "Could not open the watch window.");
  return "Keep the Telegram watch window visible while copying signals.";
}));

byId("background-tab").addEventListener("click", () => act(async () => {
  const response = await chrome.runtime.sendMessage({type: "background-tab"});
  if (!response?.ok) throw new Error(response?.error || "Could not move Telegram to a regular tab.");
  return "Telegram is in a regular browser tab. You can switch to your other tabs.";
}));

byId("folder").addEventListener("click", () => act(async () => {
  if (armed) throw new Error("Pause entries before switching MT5 folders.");
  let selected;
  try {
    selected = await window.showDirectoryPicker({id: "telegram-copier-mt5", mode: "readwrite", startIn: "documents"});
  } catch (error) {
    if (error.name !== "AbortError") throw error;
    return "Select MQL5\\Files\\TelegramGoldCopier in portable MT5, or your existing Telegram Trades folder in Documents.";
  }
  const identity = await receiver(selected);
  await writeText(selected, "entries.tsv", ["TGC2", identity.login, identity.server, identity.symbol, "0", "END"].join("\t") + "\n");
  await folderStore("receiver", {folder: selected, identity});
  receipts.clear();
  await showConnections();
  await renderActivity(true);
  return "MT5 folder connected.";
}));

byId("restore").addEventListener("click", () => act(async () => {
  if (!folder) throw new Error("Choose the MT5 folder first.");
  if (await folder.requestPermission({mode: "readwrite"}) !== "granted") throw new Error("Folder access was denied.");
  await renderActivity();
  return "MT5 folder access restored.";
}));

async function changeEntries(enabled) {
  const response = await chrome.runtime.sendMessage({type: "arm", enabled});
  if (!response?.ok) throw new Error(response?.error || "Could not change the entry status.");
  await showConnections();
}

byId("toggle").addEventListener("click", () => act(() => changeEntries(!armed)));
byId("resume-entries").addEventListener("click", () => act(() => changeEntries(true)));

byId("settings").addEventListener("submit", (event) => {
  event.preventDefault();
  act(async () => {
    const lots = byId("lots").value.trim();
    const points = byId("points").valueAsNumber;
    if (!/^[0-9]{1,9}(?:\.[0-9]{1,8})?$/.test(lots) || Number(lots) <= 0)
      throw new Error("Enter a positive lot size, such as 0.01.");
    if (!Number.isInteger(points) || points < 1 || points > 1000000)
      throw new Error("Enter a positive whole number of points.");
    await chrome.storage.local.set({settings: {lots, points, target: byId("target").value}});
    return "Settings saved for new signals.";
  });
});

byId("refresh").addEventListener("click", () => act(() => renderActivity(true)));

function showUpdate(result) {
  if (!updatesConfigured) {
    updateStatus.textContent = "Automatic updates are available in GitHub release builds.";
  } else if (!updateFolder) {
    updateStatus.textContent = "Choose the unpacked Telegram Copier extension folder to enable automatic updates.";
  } else if (result?.error) {
    updateStatus.textContent = result.error;
  } else if (result?.status === "permission") {
    updateStatus.textContent = "Restore access to the extension folder.";
  } else if (result?.status === "installed" && result.version === chrome.runtime.getManifest().version) {
    updateStatus.textContent = `Updated to ${result.version}.`;
  } else if (result?.status === "current") {
    updateStatus.textContent = "Telegram Copier is up to date.";
  } else {
    updateStatus.textContent = "Automatic update checks are enabled.";
  }
}

async function checkUpdate() {
  byId("update-check").disabled = true;
  updateStatus.textContent = "Checking GitHub for a signed update…";
  try {
    showUpdate(await chrome.runtime.sendMessage({type: "check-update"}));
  } catch (error) {
    updateStatus.textContent = error.message;
  } finally {
    byId("update-check").disabled = false;
  }
}

byId("version").textContent = `v${chrome.runtime.getManifest().version}`;
byId("update-controls").hidden = !updatesConfigured;
if (updatesConfigured) {
  Promise.all([folderStore("updateFolder"), chrome.storage.local.get("releaseCheck")]).then(([folder, local]) => {
    updateFolder = folder;
    showUpdate(local.releaseCheck);
  }).catch(error => { updateStatus.textContent = error.message; });
} else {
  showUpdate();
}

byId("update-folder").addEventListener("click", async () => {
  try {
    const selected = await window.showDirectoryPicker({id: "gold-copier-updates", ...updatePermission});
    await confirmExtensionFolder(selected);
    await folderStore("updateFolder", selected);
    updateFolder = selected;
    await checkUpdate();
  } catch (error) {
    if (error.name !== "AbortError") updateStatus.textContent = error.message;
  }
});

byId("update-restore").addEventListener("click", async () => {
  try {
    if (!updateFolder || await updateFolder.requestPermission(updatePermission) !== "granted") {
      showUpdate({status: "permission"});
      return;
    }
    await checkUpdate();
  } catch (error) {
    updateStatus.textContent = error.message;
  }
});

byId("update-check").addEventListener("click", checkUpdate);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.activities) act(renderActivity);
  if (area === "local" && changes.releaseCheck) showUpdate(changes.releaseCheck.newValue);
  if (area === "session" && changes.armed) showConnections().catch(() => {});
  if (area === "session" && changes.telegramWatch) showListener(changes.telegramWatch.newValue);
});
act(async () => {
  const {settings} = await chrome.storage.local.get("settings");
  if (settings) for (const [key, value] of Object.entries(settings)) byId(key).value = value;
  await showConnections();
  await renderActivity();
  await checkListener();
});
