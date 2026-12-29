# Telegram Copier for MetaTrader 5

1. Open the receiving MT5 terminal and choose **File → Open Data Folder**. Copy the path from the File Explorer address bar.
2. Extract the whole ZIP and run **Setup MT5.cmd**. Paste that data-folder path. Setup installs TelegramCopier and prints the linked **Telegram Trades** folder in Documents.
3. In MT5 Navigator, refresh **Expert Advisors** and attach **TelegramCopier** to its own chart. Leave `GoldSymbol` blank on a gold chart, or enter the broker's exact gold symbol on a different chart. Start with a demo account.
4. When `receiver.tsv` appears, open the Telegram Copier browser dashboard and choose the Documents trade folder printed by setup.

## Automatic EA updates

Start the configured terminal through **Start MT5.cmd** after you exit it. The launcher checks GitHub, verifies the EA release signature and installs a newer version before starting MT5. An unavailable download, an invalid signature, or an unrecognized existing EA leaves the existing EA in place. Starting MT5 through its usual shortcut skips the update check.

The launcher updates the EX5 in the same Experts folder and leaves the chart inputs and trade bridge files in place. To switch terminals, run setup again with the intended terminal's data folder.
