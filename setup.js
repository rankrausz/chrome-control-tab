const commands = [
  { name: 'cycle-next', keys: 'Ctrl+Tab', status: 'next' },
  { name: 'cycle-prev', keys: 'Ctrl+Shift+Tab', status: 'previous' },
];

const snippet = document.getElementById('snippet');
snippet.textContent = commands.map(({ name, keys }) => {
  return 'chrome.developerPrivate.updateExtensionCommand({\n' +
    `  extensionId: '${chrome.runtime.id}',\n` +
    `  commandName: '${name}',\n` +
    `  keybinding: '${keys}'\n` +
    '});';
}).join('\n');

document.getElementById('shortcuts').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

document.getElementById('copy').addEventListener('click', async () => {
  const message = document.getElementById('copy-status');
  try {
    await navigator.clipboard.writeText(snippet.textContent);
    message.textContent = 'Copied';
  } catch {
    message.textContent = 'Select and copy the code above.';
  }
});

async function refresh() {
  const registered = await chrome.commands.getAll();
  for (const { name, status } of commands) {
    const shortcut = registered.find((command) => command.name === name)?.shortcut;
    document.getElementById(status).textContent = shortcut || 'Unassigned';
  }
}
window.addEventListener('focus', refresh);
refresh();
