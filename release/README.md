# Publish Telegram Copier releases

Automatic updates use signed assets from a public GitHub Releases page. The release builder embeds the repository and public key in both update packages. The Python script and OpenSSL run only on the publisher's machine when building assets.

## First release

1. Choose a public GitHub repository for Telegram Copier.
2. Create a dedicated RSA signing key in a private location outside the project. Keep that key for future releases.

```sh
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out /private/path/telegram-gold-copier.pem
```

3. Run the build from the Telegram Copier directory using the chosen repository and key.

```sh
python3 release/build-release.py --repository OWNER/REPO \
  --signing-key /private/path/telegram-gold-copier.pem \
  --tag v0.3.0 \
  --output release-0.3.0
```

4. Create a GitHub release with the same tag you passed to the builder. The builder writes that version into both browser assets. Attach all four generated files and publish it as the latest release.

| Asset | Purpose |
| --- | --- |
| `TelegramCopier.zip` | Windows install kit with a README, browser extension, and MT5 setup |
| `telegram-copier-browser-update.json` | Signed browser update |
| `TelegramCopier-MT5-v<version>.zip` | MT5-only install kit with the EA and update launcher |
| `telegram-copier-mt5-update.json` | Signed EA update checked on MT5 launch |

For each subsequent release, pass the newer GitHub release tag, build with the same repository and signing key, and publish all four assets under that tag. Before changing the EA, increase the version in `TelegramCopier.mq5` and compile it in MetaEditor so the EX5 matches the source. If the signing key or repository changes, publish a fresh ZIP and install it manually.

## Existing unpacked copies

If you already loaded the source version into Brave, copy the files from the first published ZIP’s `extension` subfolder into the same unpacked extension folder and reload it. Keeping the path preserves the existing extension identity, saved trade settings, and history. Open the dashboard and choose that same directory under **Updates**.

Telegram Copier checks for signed releases at browser startup and every six hours, with **Check now** available in the dashboard. It stages newer files under a versioned directory, switches the manifest after staging succeeds, and reloads the extension in place. Existing Telegram Web K tabs are reattached during the reload. On a browser restart, Brave may ask to restore the extension folder's write permission.

Run MT5 setup once, then open the terminal with **Start MT5.cmd**. The launcher verifies the separately signed EA update and installs it before MT5 opens. The browser and EA version numbers are independent.
