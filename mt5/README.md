# Telegram Copier for MT5

## Portable setup

1. Install your broker's MT5 in a writable folder such as `Documents\Telegram Copier MT5`. Create a Windows shortcut to its `terminal64.exe`. In the shortcut's **Properties**, add ` /portable` after the closing quote in **Target**. For example, `"C:\Users\YourName\Documents\Telegram Copier MT5\terminal64.exe" /portable`.
2. Open MT5 using that shortcut each time. In MT5, choose **File → Open Data Folder** and confirm it opens your portable MT5 folder. Copy `TelegramCopier.ex5` from the ZIP's `mt5` folder into `MQL5\Experts` there.
3. Sign in to a demo account, refresh **Expert Advisors** in Navigator, and attach **TelegramCopier** to a gold chart. Set `GoldSymbol` to your broker's exact gold symbol if the chart uses a different symbol.
4. In Brave, click **Choose MT5 folder** and select `MQL5\Files\TelegramGoldCopier` inside your portable MT5 folder after the EA creates `receiver.tsv` there.

If your copier is already connected through a **Telegram Trades** folder in Documents, you can keep using that existing setup.

## Updates

Add `https://api.github.com` under **Tools → Options → Expert Advisors → Allow WebRequest for listed URL**. The EA checks for a new release while entries are paused and reports it in **Experts**. To install an update, exit MT5, replace `TelegramCopier.ex5` in `MQL5\Experts` with the file from the [latest release](https://github.com/LocalCiggyShop/Telegram-Copier/releases/latest), and reopen MT5.
