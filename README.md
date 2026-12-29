# Telegram Copier

[Download the latest Windows bundle](https://github.com/LocalCiggyShop/Telegram-Copier/releases/latest/download/TelegramCopier.zip)

Telegram Copier reads messages displayed in a Brave tab on [Telegram Web K](https://web.telegram.org/k/). Keep Brave running and leave that tab on your signal channel, at the newest messages. Sign in to Telegram in the tab as usual.

The extension sends recognized signals through a folder you select. The included MT5 Expert Advisor reads that folder and places or updates orders inside MT5.

## Setup

Follow the [Windows installation guide](INSTALL.md). The ZIP includes this guide as `README.md`, the unpacked browser extension, and the MT5 setup launcher.

To build a ZIP for another PC from this checkout, run the following command from this project folder.

```sh
python3 release/build-release.py --local --output release-local
```

The dashboard can close while the extension watches Telegram. **Pause entries** stops new orders, including waiting range entries. A full signal can still apply SL or TP to an already copied trade. Range signals already handed to the EA can remain active in MT5 while Brave is closed. Pause entries first if you want to suspend those too.

## Signals and defaults

- An exact `Gold Buy Now` or `Gold Sell Now` triggers a market order. Its stop loss is applied when usable details arrive later.
- A complete signal with an entry range, SL, and one to six TP levels updates a single matching instant entry. The EA flags multiple matching entries for review.
- A standalone complete signal waits indefinitely if the quote is outside its range. Waiting signals survive restart and can be cancelled from the dashboard after you click **Refresh MT5 status**. The EA checks the buy ask and sell bid. The market fill can differ from that quote.
- The default is **0.01 lots** and a **200-point TP** from the fill. Change either value or choose Telegram TP1 through TP6 in settings.
- The extension listens to Telegram Web K's existing client message events when available, observes rendered posts as a fallback, and retries unacknowledged handoffs. **Connections** shows the listener source, available Telegram connection status and delayed background polling. Use **Start Brave - Background Monitoring.cmd** after exiting Brave, then **Use regular Telegram tab** to watch from an ordinary tab. Other tabs and apps can remain in use. A frozen or disconnected Telegram page can still delay delivery.
- Short alerts may include a separate `Risky!` line. Entry ranges in complete signals can be written low-to-high or high-to-low.
- A post must reach the copier within five seconds of its Telegram timestamp to start a new entry. The EA checks instant signals again just before submission. Later details can still apply SL or TP to a matching open trade. A full signal accepted in time can still wait indefinitely for its entry range.
- Signal activity shows the delay from the Telegram timestamp to browser detection and the time from detection to writing the command into the MT5 inbox.
- The EA checks its inbox every 200 ms by default. If you reuse saved EA inputs from an earlier version, set `InboxIntervalMs` to `200` to use the new interval. Telegram Web delivery and the broker's order processing add their own time.
- For an uncertain submission, check MT5 orders and deals first. After confirming the outcome in MT5, move the corresponding `work-*.tsv` file out of the bridge folder. This lets the EA resume new entries while retaining the receipt for the original command.

## Verification

Run the parser and updater tests from the project folder.

```text
node --test tests/*.test.cjs
```

## GitHub updates

The dashboard shows the installed version. Install the browser package from your project's GitHub release and choose its unpacked folder under **Updates**. You can also check for updates manually there. [Release build and publishing instructions](release/README.md)
