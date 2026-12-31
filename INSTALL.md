# Install Telegram Copier on Windows

You need Brave, MetaTrader 5, a Telegram account with access to your signal channel, and an MT5 demo account for setup.

1. **Extract the whole Telegram Copier ZIP** to a permanent folder, such as Documents.
2. **Set up MT5.** Follow [MT5 portable setup](mt5/README.md#portable-setup) to put MT5 in Documents and copy in the EA. If Telegram Copier is already connected to an existing MT5 terminal, you can keep using that connection.
3. **Attach the Expert Advisor.** Sign in to your demo account. In MT5 Navigator, right-click **Expert Advisors → Refresh**, then attach **TelegramCopier** to a gold chart without another EA. On another chart, set `GoldSymbol` to the exact broker gold symbol from Market Watch, such as `XAUUSD.a`. The EA creates `receiver.tsv` in `MQL5\Files\TelegramGoldCopier` inside the MT5 data folder. If the file is missing, check the **Experts** tab for TelegramCopier's startup message.
4. **Load the extension.** Open `brave://extensions`, turn on **Developer mode**, and select **Load unpacked**. Choose the extracted **extension** subfolder. Click **Telegram Copier** in Brave's extension menu to open its dashboard.
5. **Connect Telegram and MT5.** Sign in at [Telegram Web K](https://web.telegram.org/k/) and open your signal channel. In the dashboard, click **Use open channel**. Click **Choose MT5 folder**, select `MQL5\Files\TelegramGoldCopier` inside the portable MT5 folder, and allow write access. If you're keeping an older linked setup, keep using its existing **Telegram Trades** folder in Documents.
6. **Enable entries when ready.** Review the lot size and take profit. Turn on **Algo Trading** in MT5 and click **Enable entries** in the dashboard. Keep MT5 and Brave running with the Telegram channel open at its latest messages. You can close the dashboard.

## Monitor from a background tab

Use **Start Brave - Background Monitoring.cmd** to launch Brave after exiting its current session. This opens the existing browser profile and reduces background timer throttling for that session. In Telegram Copier, click **Use regular Telegram tab** to return a separate Telegram watch window to a regular browser tab. You can then switch to other tabs and apps while keeping the Telegram tab open. If the dashboard shows **MT5 range entries active** after reopening Brave, click **Resume new entries** to authorize new alerts. The dashboard reports interrupted message events, a disconnected Telegram connection or delayed background timers when detected. Background timer throttling is reduced for every tab in this Brave session, which may increase CPU usage.

If the folder picker is unavailable, enable **File System Access API** at `brave://flags/#file-system-access-api` and relaunch Brave. If Brave asks again after restart, use **Restore folder access**.

## MT5 update checks

In MT5, add `https://api.github.com` to **Tools → Options → Expert Advisors → Allow WebRequest for listed URL**. TelegramCopier checks GitHub while new entries are paused and reports the result in **Experts**. If a newer EA is available, download it from [Releases](https://github.com/LocalCiggyShop/Telegram-Copier/releases/latest) and replace the EX5 with MT5 closed.

## Automatic browser updates

If you installed the GitHub release package, go to **Updates → Choose extension folder** and select the same **extension** folder you loaded into Brave. Grant write access. Telegram Copier then checks for signed updates automatically. Use **Check now** to check immediately. Local packages show the update controls after you install a GitHub release package.
