# Wallet Guardian · Telegram independent notifier

The browser, Reactive observer and notifier have separate responsibilities:

- Reactive Omni records policy-based ERC-20 Transfer and Approval risk decisions on Lasna.
- Personal manages public wallet policies and reads observer status.
- A local or always-on Node.js process reads verified observers, waits for a 12-block confirmation window, and sends selected high-risk/health notices to the user's own private Telegram chat. Closing the browser does not stop this process; sleeping or shutting down the host, or losing network access, does.

The notifier is **read-only, testnet-only**, accepts 1–10 linked Sepolia observers and contains no wallet signing, transaction broadcasting, token permissions, incoming bot commands or fund movement. It does not require a Telegram credential in the browser or in an exported policy.

## 1. Export the public configuration

Open Personal in Dev Testing, configure the ERC-20 policy, and verify/link a compatible deployed observer. In **Telegram alerts**, choose polling interval (30–3,600 seconds), low-quota threshold, low-funding threshold and whether to include recent confirmed High records on the first run. The assumed execution gas is taken from **Execution budget**. Download the notifier config. It contains public testnet policy data and observer addresses, not your Bot token or Chat ID.

Store the config outside the HTTP-served project directory (it contains user-chosen public-address policies). The filename may end in `.notifier.local.json`, which is ignored by Git. The CLI verifies chain ID, runtime, contract scope, policy, service provider and trusted list before accepting observations. If a policy is updated, export the revised configuration and restart the worker; an outdated policy produces a health warning instead of being assumed valid.

## 2. Dry-run, before creating credentials

From `wallet-guardian/` using Node.js 20.6+ (tested with Node 26):

```sh
node script/telegram-notifier.mjs --config /path/to/wallet-guardian.notifier.local.json
```

This performs a single real read-only Lasna poll, prints the messages it would queue, and never calls Telegram or persists a notification cursor. By default the initial run establishes a baseline rather than re-notifying older High records. For a demo, opt in to historical alerts in the exported config. A stopped observer can still produce a health notice on the initial poll.

## 3. Create your own Telegram Bot

1. In Telegram, open the official [@BotFather](https://t.me/BotFather), run `/newbot`, and follow its prompts.
2. Open the Bot's private chat and send `/start`.
3. Save its Bot token **locally**, outside this repository and the web server root. Never paste it into the dashboard, a chat with an assistant, a Git commit, or a screenshot.

For example, on macOS/Linux create a private credentials file using your preferred local editor:

```sh
umask 077
mkdir -p "$HOME/.config/wallet-guardian"
touch "$HOME/.config/wallet-guardian/telegram.env"
chmod 600 "$HOME/.config/wallet-guardian/telegram.env"
```

The file should contain these two environment variables (replace the placeholders locally):

```dotenv
TELEGRAM_BOT_TOKEN=YOUR_OWN_BOT_TOKEN
TELEGRAM_CHAT_ID=YOUR_NUMERIC_PRIVATE_CHAT_ID
```

If you do not yet know your numeric chat ID, set the token locally first and run the following. The program asks Telegram for recent bot messages and prints **only positive private chat IDs**, not chat text, token, name or username. Use a dedicated bot; do not use a bot connected to a webhook or a shared production system.

```sh
node --env-file="$HOME/.config/wallet-guardian/telegram.env" \
  script/telegram-notifier.mjs --discover-chat
```

If more than one private chat ID is reported, verify your intended personal chat before setting `TELEGRAM_CHAT_ID`. The application rejects group/channel IDs and never sends to an address taken implicitly from inbound messages.

## 4. Send one reviewed poll, then run continuously

**Only after you have confirmed the destination and consent to receiving these alerts**, append `--send` to enable actual delivery:

```sh
node --env-file="$HOME/.config/wallet-guardian/telegram.env" \
  script/telegram-notifier.mjs \
  --config /path/to/wallet-guardian.notifier.local.json \
  --send
```

To keep it running independently of the browser:

```sh
node --env-file="$HOME/.config/wallet-guardian/telegram.env" \
  script/telegram-notifier.mjs \
  --config /path/to/wallet-guardian.notifier.local.json \
  --send --watch
```

Use Ctrl+C to stop. For continuous operation, run the process on a trusted always-on computer or separately reviewed service host. No hosting service, OS service or persistent process is deployed automatically by the project. Keep the bot credentials and state on that machine, not in the public repository.

The default private state file is `$HOME/.local/state/wallet-guardian/telegram-state.json`; override with `--state /private/path/state.json`. One process owns a state file at a time. The state is bound to the selected bot and private chat; changing the destination requires a deliberately separate state file. If a crash leaves a lock file, verify the worker is truly stopped, then remove the stale lock manually before restarting. Do not run two workers against the same destination/state.

## Failure behavior

- A cursor and bounded pending-delivery queue are written before sending. Confirmed High observations are deduplicated across polling rounds and restarts. On delivery failure, pending messages remain, the worker continues polling and persisting new observations, and it retries delivery on a subsequent poll. Queue capacity remains bounded; when a snapshot cannot be staged, its cursor is not advanced. An unrecoverable local persistence error stops the worker rather than continuing from stale state. A delivery accepted by Telegram immediately before a network/process failure cannot be made transactionally atomic with a local file; duplicate delivery is therefore possible. This is not an exactly-once system.
- Notifications include the risk category, reason, policy revision and public Sepolia/Reactscan transaction links, or an observer status warning. Telegram receives those public references when enabled; it does not receive trusted address lists, private keys, user-entered wallet labels or token balances. Telegram and your device notification settings determine how messages are displayed.
- Health notices are transition-based: stopped quota, low quota, low estimated execution funding, no visible funds, debt, data/policy mismatch and recovery. For a verified guarded observer, the initial held-state snapshot and subsequent isolated test-vault hold/release state changes are also announced once. These current RPC snapshots are not finality confirmations. Confirmed High decisions include matching VaultHoldApplied evidence when present in the checked log window. No monitored-hot-wallet assets are held or transferred by the notifier. A quote failure must not prevent risk alerts or clear an earlier funding warning solely because pricing is unavailable.
- The worker polls a bounded 4,096-block Lasna range and uses 12-block confirmation for event notifications. A gap results in an explicit warning, not a claim of complete history. Poll interval, RPC throttling, host availability, confirmation depth and Telegram availability all affect latency. Twelve blocks is a confirmation heuristic, not a finality guarantee.
- With `--send`, state is written atomically in a private file. Invalid state or recipient mismatch fails closed. Delivery errors are redacted so the Bot token is not printed. Do not expose the state/config through a public file server.
- This version reads confirmed risk records and observer health only. Native ETH and EIP-7702 remain separate browser-side RPC observations, and the worker does not operate or sign transactions.

## Verification

```sh
node --test notifier/*.test.mjs dashboard/fee-budget.test.mjs
```

The repository includes [a real Lasna dry-run](notifier-dry-run-evidence.txt) that generated a stopped-observer notice and the recorded V2 High-risk decision without contacting Telegram. Sender and delivery-retry behavior are verified with synthetic API responses. A real Telegram delivery requires the owner's own Bot credentials and explicit `--send`.

Official references: [Telegram Bot API](https://core.telegram.org/bots/api), [Reactive contracts](https://dev.reactive.network/reactive-contracts), [Reactive economy](https://dev.reactive.network/economy).

## Authorized recovery engine

The independent worker now supports the new matching Guardian/Lasna pair, in addition to the older observer mode. Dry-run reads real chain data, validates pinned runtime and policy, and prints confirmed risk, callback-request and success/failure messages. It also reports stopped monitoring, expiry, missing permission and debt. First live startup baselines historical events rather than resending old recoveries; current health is reported. Later polls deduplicate confirmed logs by chain cursor. RPC failure and full outbox retain the existing cursors. Twelve-block confirmation and recent 2,048-block windows apply; long outages can miss older history. Delivery is at least once: a crash after Telegram accepts a message but before local acknowledgment may duplicate it.

```sh
node script/telegram-notifier.mjs --recovery-run recovery-testnet-run.json
# Only after configuring your own TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID locally:
node script/telegram-notifier.mjs --recovery-run recovery-testnet-run.json --state notifier-data/recovery.json --send --watch
```

Use a separate state file for each recovery pair. The public run file supplies only contract addresses and immutable policy; saved success flags are not trusted as current chain state. Sending requires your own private chat and explicit --send. This project performed real-chain dry-run only; no Bot was bound and no Telegram message was sent. The worker cannot sign, recover tokens, retry callbacks or manage permissions.
