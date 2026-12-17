// Ctrl-Tab Switcher — keep the tab order across service worker restarts.
const stamps = {};
const ready = chrome.storage.session.get('stamps')
  .then(({ stamps: stored }) => Object.assign(stamps, stored))
  .catch(() => {});

function persist() {
  return chrome.storage.session.set({ stamps }).catch(() => {});
}

async function stamp(tabId, at) {
  await ready;
  stamps[tabId] = Math.max(stamps[tabId] || 0, at);
  await persist();
}

chrome.tabs.onActivated.addListener(({ tabId }) => stamp(tabId, Date.now()));

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  const at = Date.now();
  const [tab] = await chrome.tabs.query({ active: true, windowId }).catch(() => []);
  if (tab) await stamp(tab.id, at);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await ready;
  delete stamps[tabId];
  await persist();
});

chrome.tabs.onReplaced.addListener(async (added, removed) => {
  await ready;
  stamps[added] = Math.max(stamps[added] || 0, stamps[removed] || 0);
  delete stamps[removed];
  await persist();
});

function siteOf(url) {
  try {
    const { hostname, protocol } = new URL(url);
    return hostname.replace(/^www\./, '') || protocol.slice(0, -1);
  } catch {
    return '';
  }
}

async function buildList(current) {
  await ready;
  const tabs = await chrome.tabs.query({ windowType: 'normal' });
  const recency = (tab) => Math.max(stamps[tab.id] || 0, tab.lastAccessed || 0);
  return tabs
    .filter((tab) => tab.id >= 0 && tab.incognito === current.incognito)
    .sort((a, b) => recency(b) - recency(a) || a.windowId - b.windowId || a.index - b.index)
    .map((tab) => ({
      id: tab.id,
      title: tab.title || '',
      site: siteOf(tab.url || tab.pendingUrl),
    }));
}

async function activate(tabId, source) {
  if (!Number.isInteger(tabId)) return false;
  try {
    const target = await chrome.tabs.get(tabId);
    if (target.incognito !== source.incognito) return false;
    const activated = await chrome.tabs.update(tabId, { active: true });
    if (activated.windowId !== source.windowId) {
      await chrome.windows.update(activated.windowId, { focused: true });
    }
    return true;
  } catch {
    // The tab or window may have closed while the switcher was open.
    return false;
  }
}

// Restricted pages cannot show the overlay. Walk a stable snapshot when
// commands arrive in quick succession so those pages can reach any tab.
let walk = null;
let pendingCommand = Promise.resolve();
const WALK_MS = 900;

function step(index, direction, length) {
  return (index + direction + length) % length;
}

async function cycle(direction, tab) {
  if (!tab?.active) [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return;

  if (walk?.target === tab.id && Date.now() - walk.at < WALK_MS) {
    const index = step(walk.index, direction, walk.items.length);
    const target = walk.items[index].id;
    if (await activate(target, tab)) {
      walk = { ...walk, index, target, at: Date.now() };
      return;
    }
  }
  walk = null;

  const tabs = await buildList(tab);
  const items = tabs.filter(({ id }) => id !== tab.id);
  if (!items.length) return;

  const reply = await chrome.tabs.sendMessage(
    tab.id,
    { type: 'cycle', dir: direction, currentId: tab.id, tabs },
    { frameId: 0 }
  ).catch(() => null);

  if (reply?.action === 'activate') {
    await activate(reply.tabId, tab);
  } else if (!reply) {
    const index = direction > 0 ? 0 : items.length - 1;
    const target = items[index].id;
    if (await activate(target, tab)) walk = { items, index, target, at: Date.now() };
  }
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'cycle-next' && command !== 'cycle-prev') return;
  const direction = command === 'cycle-next' ? 1 : -1;
  pendingCommand = pendingCommand.then(() => cycle(direction, tab)).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!sender.tab || !message) return;
  if (message.type === 'activate' && sender.frameId === 0 && sender.tab.active) {
    activate(message.tabId, sender.tab);
  }
  if (message.type === 'relay' && sender.frameId > 0) {
    chrome.tabs.sendMessage(sender.tab.id, message, { frameId: 0 }).catch(() => {});
  }
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install') return;
  const commands = await chrome.commands.getAll();
  if (commands.some(({ name, shortcut }) => name === 'cycle-next' && !shortcut)) {
    await chrome.runtime.openOptionsPage();
  }
});
