# Publish a release

Use the existing release signing key. Keep the private key outside the repository. Increase the browser release tag for each release. When the EA changes, increase its version property and `EA_VERSION`, then compile the EX5 in MetaEditor.

```sh
python3 release/build-release.py --repository LocalCiggyShop/Telegram-Copier \
  --signing-key /private/path/telegram-copier.pem \
  --tag v0.3.2 --output release-0.3.2
```

Publish a GitHub release under that tag with all three generated assets.

- `TelegramCopier.zip` contains the Windows bundle.
- `telegram-copier-browser-update.json` contains the signed browser update.
- `TelegramCopier-MT5-v<version>.zip` is the MT5 kit. Keep this name format so the EA can report its version.

If the Windows setup window changes, rebuild `Setup MT5.exe` from `mt5/Setup-MT5.cs` with the .NET Framework C# compiler. Use `/target:winexe` and reference `System.Windows.Forms.dll` and `System.Drawing.dll`.
