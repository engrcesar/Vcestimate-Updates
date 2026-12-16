# Vcestimate App updates

This repository delivers updates to every installed copy of Vcestimate App. It holds only finished app files, no source code or keys.

- `web/` — the app's content. Phones download it in the background when it changes (`web/version.json` says which version is current).
- `revoked.json` — device codes of cancelled phones. Edit it from the cancellation list in your key generator.
- `apk/Vcestimate-App.apk` — the newest installable app, always at
  https://raw.githubusercontent.com/engrcesar/Vcestimate-Updates/main/apk/Vcestimate-App.apk

## Installing on a new phone

1. Download the APK from the link above on the Android phone and install it.
2. Open the app and send the device code it shows to the app owner.
3. Paste the activation key you receive and tap **Activate**.
