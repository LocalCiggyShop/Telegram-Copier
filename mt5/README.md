# Telegram Copier for MT5

1. In MT5, open **File → Open Data Folder**. Run **Setup MT5.cmd** from the extracted ZIP and paste that folder path.
2. Refresh **Expert Advisors** in Navigator and attach **TelegramCopier** to a chart. Set `GoldSymbol` to your broker's exact gold symbol if the chart uses a different symbol.
3. In Brave, select the Documents trade folder printed by setup after `receiver.tsv` appears.

## Updates

Add `https://api.github.com` under **Tools → Options → Expert Advisors → Allow WebRequest for listed URL**. The EA checks for a new release while entries are paused and reports it in **Experts**. To install an update, exit MT5, replace `TelegramCopier.ex5` in `MQL5\Experts` with the file from the [latest release](https://github.com/LocalCiggyShop/Telegram-Copier/releases/latest), and reopen MT5.
