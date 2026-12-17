# Ctrl-Tab Switcher

Switch between Chrome tabs in most-recently-used order, across windows. Hold **Ctrl** and tap **Tab** to open and move through the switcher. Add **Shift** to go backwards. Release **Ctrl** or press **Enter** to switch, or press **Esc** to cancel.

## Install and set up

For a local install, clone this repository, open `chrome://extensions`, enable **Developer mode**, then choose **Load unpacked** and select this folder. The extension requires Chrome 121 or later.

1. Open **Ctrl-Tab Switcher → Details → Extension options**. The setup page also opens on first install.
2. Follow the one-time instructions on that page to set **Ctrl+Tab** and **Ctrl+Shift+Tab**. Chrome reserves Tab in the standard extension shortcut picker, so this step uses Chrome's internal shortcut settings via the DevTools Console.
3. Reload any web tabs that were open during installation. Try the shortcuts with at least three open tabs so you can see the recency order.

The overlay shows titles and site names on regular web pages. On Chrome's internal pages, the Web Store, and when browser controls have focus, the extension switches directly. Clear the two bindings on `chrome://extensions/shortcuts` or uninstall the extension to restore Chrome's usual Ctrl+Tab behavior. The Ctrl+Tab binding depends on Chrome's internal shortcut API and may be affected by Chrome updates.

## Privacy

Tab switching and ordering happen on your device. See the [privacy policy](PRIVACY.md).

## Package for the Chrome Web Store

From the repository root, run:

```sh
./scripts/package.sh
```

The archive is written to `dist/`. The extension runs directly from its source and has no build dependencies.
