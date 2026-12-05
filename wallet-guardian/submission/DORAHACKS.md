# DoraHacks submission pack — Wallet Guardian

Prepared for [Reactive Omni Buildathon](https://dorahacks.io/hackathon/reactive-omni-buildathon/detail), **Set It and Forget It**. Official details, track brief, Build creation form and organizer questions were read in Chrome on 2026-12-05 (UTC+8).

## Before submitting（填写说明）

- 官方截止：**2026-12-06 04:00 UTC+8**。页面通用描述中的 December 5 不等于本地午夜；以活动时间轴为准。
- 官方要求：公开开源仓库、已部署地址、源事件到回调的完整交易链路、**不足 3 分钟的 Demo 视频**。
- 当前代码及本材料已发布至学习仓库的 `wallet-guardian/`。参赛主线为**V2 已真实验证的双预算恢复链路**，V1 记录与旧视频单独保留。
- 用户已上传 [YouTube 视频](https://www.youtube.com/watch?v=7V5vTYFe0zc)并创建 BUIDL。该视频录制于本次 V2 部署前，真实恢复画面属于历史 V1；当前参赛说明使用下面的独立 V2 交易。
- 本文件中的英文段落可粘贴到对应表单。用户已创建 BUIDL；本材料不代表活动最终提交，未代勾选协议或点击 Submit for Review。

## Create a new Build — public fields

### Name

Wallet Guardian

### Brief description

Event-driven ERC-20 wallet recovery to a fixed cold wallet, powered by Reactive Omni.

### Suggested tags

Reactive Network · Automation · Solidity · Ethereum · Security

仅从平台已有选项中选择匹配标签；项目参加个人自动化赛道，不将 AI 辅助编码表述为运行时 AI 功能。

### Team

Solo builder: iSanae233

### GitHub Repo

https://github.com/iSanae233/reactive-builder-camp-learning

Project directory / reviewer entry:

https://github.com/iSanae233/reactive-builder-camp-learning/tree/main/wallet-guardian

### Video

https://www.youtube.com/watch?v=7V5vTYFe0zc

此旧链接展示 V1。新的 V2 1080p120 成片、封面和中英文字幕已准备，见 [VIDEO-V2.md](VIDEO-V2.md)；用户手动上传替换后，将本字段更新为新视频 URL。

### Website

可留空。当前未部署公开 Web 站点；仓库提供可本地运行的独立 Demo 和截图。

### Logo

点击 Upload Logo，使用现有页面盾牌标记导出的 [PNG](assets/wallet-guardian-logo.png) 或 [SVG](assets/wallet-guardian-logo.svg)。PNG 为 512 × 512；若上传框不接受 SVG，使用 PNG。也可选择平台的 Letter（W）或 Default。

### Build description — ready to paste

Wallet Guardian is a personal wallet automation built with Reactive Omni. It monitors a configured ERC-20 token for unfamiliar-recipient transfers and risky approvals, then requests bounded recovery of previously authorized tokens to a fixed cold wallet.

**Why I built it**

I want wallet monitoring to do something useful after a configured risk signal appears. An alert is helpful, but reacting manually requires me to be online. Wallet Guardian lets me approve a finite recovery amount and activate a fixed policy in advance. If that policy matches a later on-chain event, Reactive can request the recovery without a new incident-time signature.

**How Reactive does the work**

The Lasna contract subscribes to Sepolia ERC-20 Transfer and Approval events, filtering the token and watched wallet through indexed topics. Its onlySystem react() validates the source and log layout, deduplicates events and evaluates the fixed policy. It uses requestCallbackV_1_0 to call the Sepolia Guardian. The Guardian authenticates both the callback proxy and the Reactive sender, rechecks the policy and activation boundary, and transfers min(current balance, remaining allowance, recovery cap) to the fixed cold wallet. Recovery can succeed only once per instance.

**A real end-to-end result**

On Sepolia, I signed a finite 2 CAMP approval to my own test address. It exceeded the configured 1 CAMP threshold and produced a risk decision on Lasna. The callback then moved 5 CAMP directly from the watched wallet to its configured cold wallet. The cold-wallet balance increased from 27 to 32 CAMP, matching the ERC-20 Transfer log and Guardian success event. The V2 engine stopped when its total valid-event budget reached zero, while one risk decision remained. Guardian allowance was consumed, and the separate test self-allowance was subsequently cleared.

The source-to-recovery block timestamp difference was 12 seconds in this run. This is one observed test, not a latency guarantee or a claim of front-running protection.

**What users can configure and inspect**

The Personal workspace starts empty and stores wallet names, token settings and recovery preferences locally. It separates read-only Production monitoring from Dev Testing. Protection guides users through deployment, binding, finite approval, activation and subscription, with a separate review and wallet confirmation for every transaction. It shows recoverable coverage, expiry, execution funding, debt and stopped/completed states. A separate Demo presents real receipts alongside clearly labelled synthetic replay scenarios.

The newer V2 engine separates risk-decision quota from a total valid-event budget. Normal and zero-value events do not use risk quota; valid zero-value events still count toward the total ceiling. Either limit stops monitoring. V2 is deployed and independently verified on Lasna and Sepolia. With startWithBudget(2, 3), zero-value and normal transfers preserved risk quota while spending total budget. The risk event recovered 5 CAMP and exhausted the total budget; active=false, remaining=1, eventsRemaining=0 and cleanupPending=false. The earlier V1 run and video remain historical evidence. A read-only Telegram adapter also supports recovery events and lifecycle notices; it was exercised against real chain data in dry-run mode without binding a bot or sending messages.

**Validation and scope**

The current code passes 64 Foundry tests and 135 Node tests, with isolated browser regression coverage for the deployment workflow and V2 budget selection. Codex Security review found a zero-value fee-exhaustion exposure, which is fixed in V2; the legacy V1 limitation is explicitly retained in the security notes.

This is a Sepolia/Lasna prototype for supported standard ERC-20 tokens. It cannot reverse completed transfers, guarantee transaction priority or recover more than the remaining consented allowance and fixed cap. Native ETH and EIP-7702 account state are observation-only. No mainnet protection or production security certification is claimed.

**Video context**

The uploaded video was recorded before the V2 deployment and shows the earlier V1 recovery (22 to 27 CAMP). The independent V2 proof above is the subsequent run (27 to 32 CAMP).

**Links**

- Project and reproduction: https://github.com/iSanae233/reactive-builder-camp-learning/tree/main/wallet-guardian
- Real chain evidence: https://github.com/iSanae233/reactive-builder-camp-learning/blob/main/wallet-guardian/recovery-testnet-run.json
- Security and design notes: https://github.com/iSanae233/reactive-builder-camp-learning/blob/main/wallet-guardian/SECURITY-REVIEW.md

**Stack:** Solidity 0.8.29, Reactive Omni, Foundry, Node.js, vanilla JavaScript/HTML/CSS and public EVM RPC. AI coding assistance supported implementation and review; the running risk logic is deterministic.

## Submit Build — organizer answers

### Track

Set It and Forget It

### Deployed contract addresses, and which network (Reactive mainnet or Lasna)?

Reactive Lasna testnet (chain ID 5318007):
AllowanceGuardianReactiveV2 — 0x0e731c6f4c0077b19f2d810af2ca2558de1a9fe3
https://lasna.reactscan.net/address/0x0e731c6f4c0077b19f2d810af2ca2558de1a9fe3

Ethereum Sepolia (chain ID 11155111):
AllowanceGuardian — 0x17cd176e6b2399ad205c0e88e105f8f6a4b7abc4
https://sepolia.etherscan.io/address/0x17cd176e6b2399ad205c0e88e105f8f6a4b7abc4

Configured CAMP ERC-20 token on Sepolia:
0x4d770c64d73fc6c9d2b3615b7bdc6e3d03e28759

The V2 instance completed its one-shot recovery and stopped at its total-event ceiling. Guardian and test self-allowances are zero. Its risk quota still has 1 remaining, while total event budget is 0. No Reactive mainnet deployment is claimed.

### Transaction hashes showing the full loop, from origin event to callback

1. Origin event — Sepolia approve(self, 2 CAMP):
https://sepolia.etherscan.io/tx/0xeb86619338129e2d9a774f42d75db6c1d99dd3f75ee799db38a79076e61ef1fc

2. Reactive decision and callback request — Lasna:
https://lasna.reactscan.net/tx/0x06ebace315af342ecfc9a869b68d2f081e1130e7186f49334525a30771217e0d

3. Guardian callback and actual 5 CAMP recovery — Sepolia:
https://sepolia.etherscan.io/tx/0xd6ac2e6b353fe798fb3fb87f390964a21dc68af25051ec5d951d665dc15ab162

The matching event ID is 0x6be966d231a279dc6d0eb2fccccc198df809f3a193f9754ec9edb8cb2b00f419. Cold Wallet 0xd80f0034f24e714fe24498def21e93af5127d4b0 increased from 27 to 32 CAMP. The callback Transfer log and recovered=true/protectedAmount=5 CAMP agree.

Test self-allowance cleanup:
https://sepolia.etherscan.io/tx/0x812f012ddfd11d9b1819d97cf472423a8eb3e396b3c1aced237628fd7c2eaa22

### For Every Second Counts: what full-loop latency did you measure, and how?

Not applicable to my selected Set It and Forget It track. For reference, the measured Sepolia source-to-recovery block timestamp difference was 12 seconds in one successful run. I compared timestamps for the source and callback receipts, rather than subtracting block counts across chains. This is not a guaranteed service latency.

### Was this your first time building with Reactive? Your first smart contract?

**请本人确认后填写；可留空。** 本材料无法确认你在训练营之前是否写过智能合约，不替你填写 Yes。

### What was the hardest part of building with Reactive?

The hardest part was keeping an automatic action useful while keeping its authority narrow. I had to distinguish a local policy draft, an active subscription, a callback request and an actual token transfer. The implementation uses a fixed token and cold wallet, finite allowance, explicit activation, expiry, event deduplication and two callback identity checks. Real testnet deployment also exposed wallet network-state and gas-estimation differences. The latest iteration separates risk quota from a total event ceiling, so ordinary activity does not use up risk decisions and zero-value events cannot bypass that ceiling.

### How did you hear about the buildathon?

Through Web3Career.Build's Reactive Builder Camp.

### Looking for teammates

No — solo project.

## 最后检查

- [ ] GitHub 项目路径、许可证、代码和交易证据可公开访问。
- [x] 用户已上传不足三分钟的视频；提交前再检查链接无需额外权限可观看。
- [x] 当前 V2 独立实测与旧视频 V1 画面明确分开；下方地址和交易属于 V2。
- [x] 用户已创建 BUIDL；提交表单选择 Set It and Forget It。
- [ ] 本人阅读并确认平台协议，最后提交并检查实际提交状态。

本材料的生成和 GitHub 推送不代表已向 DoraHacks 提交成功。
