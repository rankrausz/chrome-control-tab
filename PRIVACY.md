# Ctrl-Tab Switcher privacy policy

Ctrl-Tab Switcher uses information about your open Chrome tabs to switch between them in most-recently-used order.

The extension reads tab titles and URLs when you invoke a shortcut. It displays tab titles and site names in the switcher. It observes the keyboard events needed to select a tab, including when focus is inside an embedded frame. It uses those events in memory and keeps no keystroke log.

Chrome's session storage holds tab IDs and when they were last used. This lets the extension retain their order if Chrome stops and restarts its background worker. The record for a closed tab is removed, and Chrome clears the session data when the browser restarts or the extension is disabled, reloaded, or updated. Regular and incognito tabs are shown in separate lists when incognito access is enabled.

The extension has no server, account, advertising, or analytics. It processes this information on your device and does not transmit, sell, or share it. Its use of information from Chrome APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.

For questions, open an issue in the project's GitHub repository.
