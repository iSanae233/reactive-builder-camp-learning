# DoraHacks submission pack — Wallet Guardian

Prepared for [Reactive Omni Buildathon](https://dorahacks.io/hackathon/reactive-omni-buildathon/detail), **Set It and Forget It**. Official details, track brief, Build creation form and organizer questions were read in Chrome on 2026-12-05 (UTC+8).

## Before submitting（填写说明）

- 官方截止：**2026-12-06 04:00 UTC+8**。页面通用描述中的 December 5 不等于本地午夜；以活动时间轴为准。
- 官方要求：公开开源仓库、已部署地址、源事件到回调的完整交易链路、**不足 3 分钟的 Demo 视频**。
- 当前代码及本材料已发布至学习仓库的 `wallet-guardian/`。参赛主线为**已真实验证的 V1 恢复链路 + 本地验证的 V2 双预算增强**，不得写成 V2 已部署。
- 尚无公开视频 URL。先按 [VIDEO-SCRIPT.md](VIDEO-SCRIPT.md) 录制并上传至 YouTube、Vimeo、Loom 或提供公开可访问的直接视频文件链接；不要把本机 localhost 地址填成线上 Demo。
- 本文件中的英文段落可粘贴到对应表单。未代创建 BUIDL，也未勾选协议或点击 Submit for Review。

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

**待录制并上传：这里必须填写真实可访问的视频 URL，不能填写本文件链接或 localhost。**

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

On Sepolia, I signed a finite 2 CAMP approval to my own test address. It exceeded the configured 1 CAMP threshold and produced a risk decision on Lasna. The callback then moved 5 CAMP directly from the watched wallet to its configured cold wallet. The cold-wallet balance increased from 22 to 27 CAMP, matching the ERC-20 Transfer log and Guardian success event. The engine stopped at its configured observation limit. Guardian allowance was consumed, and the separate test self-allowance was subsequently cleared.

The source-to-recovery block timestamp difference was 24 seconds in this run. This is one observed test, not a latency guarantee or a claim of front-running protection.

**What users can configure and inspect**

The Personal workspace starts empty and stores wallet names, token settings and recovery preferences locally. It separates read-only Production monitoring from Dev Testing. Protection guides users through deployment, binding, finite approval, activation and subscription, with a separate review and wallet confirmation for every transaction. It shows recoverable coverage, expiry, execution funding, debt and stopped/completed states. A separate Demo presents real receipts alongside clearly labelled synthetic replay scenarios.

The newer V2 engine separates risk-decision quota from a total valid-event budget. Normal and zero-value events do not use risk quota; valid zero-value events still count toward the total ceiling. Either limit stops monitoring. V2 is implemented and locally tested, but has not been deployed. The real transaction proof above belongs to V1. A read-only Telegram adapter also supports recovery events and lifecycle notices; it was exercised against real chain data in dry-run mode without binding a bot or sending messages.

**Validation and scope**

The current code passes 64 Foundry tests and 133 Node tests, with isolated browser regression coverage for the deployment workflow and V2 budget selection. Codex Security review found a zero-value fee-exhaustion exposure, which is fixed in V2; the legacy V1 limitation is explicitly retained in the security notes.

This is a Sepolia/Lasna prototype for supported standard ERC-20 tokens. It cannot reverse completed transfers, guarantee transaction priority or recover more than the remaining consented allowance and fixed cap. Native ETH and EIP-7702 account state are observation-only. No mainnet protection or production security certification is claimed.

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
AllowanceGuardianReactive V1 — 0xdcde7028c098e85ad825af11cb9080f34097655d
https://lasna.reactscan.net/address/0xdcde7028c098e85ad825af11cb9080f34097655d

Ethereum Sepolia (chain ID 11155111):
AllowanceGuardian — 0xf269c19d6033856d8fc93a3e30c61f58791b3820
https://sepolia.etherscan.io/address/0xf269c19d6033856d8fc93a3e30c61f58791b3820

Configured CAMP ERC-20 token on Sepolia:
0x4d770c64d73fc6c9d2b3615b7bdc6e3d03e28759

The tested V1 instance completed its one-shot recovery and stopped. The repository also contains a newer V2 dual-budget engine, locally verified but not deployed. No Reactive mainnet deployment is claimed.

### Transaction hashes showing the full loop, from origin event to callback

1. Origin event — Sepolia approve(self, 2 CAMP):
https://sepolia.etherscan.io/tx/0x76bf8a285e79e7cf5614d127cb378ac97940cb833767fbc4221c0b8f653f0d73

2. Reactive decision and callback request — Lasna:
https://lasna.reactscan.net/tx/0xd0c51fbae4a30f798862def96ccbe5da960253b22415dee9059961b06680616f

3. Guardian callback and actual 5 CAMP recovery — Sepolia:
https://sepolia.etherscan.io/tx/0xbf2ee00dada7db1ee203b9dde7f721f78b7818dd61eba03d0ae1dfbde05638bb

The matching event ID is 0x76d39b81b4912b2d0ad1e59aeb5b64d80a184592bcbde4b43926ae3c8a0adcfe. Cold Wallet 0xd80f0034f24e714fe24498def21e93af5127d4b0 increased from 22 to 27 CAMP. The callback Transfer log and recovered=true/protectedAmount=5 CAMP agree.

Test self-allowance cleanup:
https://sepolia.etherscan.io/tx/0x80d97e0a3248fc00b54561f9d218b49cdb2a69b354bf5379709ddff2faa08a31

### For Every Second Counts: what full-loop latency did you measure, and how?

Not applicable to my selected Set It and Forget It track. For reference, the measured Sepolia source-to-recovery block timestamp difference was 24 seconds in one successful run. I compared timestamps for the source and callback receipts, rather than subtracting block counts across chains. This is not a guaranteed service latency.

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
- [ ] 补入不足三分钟的真实公开视频 URL，并在未登录窗口测试可访问。
- [ ] 录制时明确标注：真实恢复证据为 V1，V2 只完成本地测试。
- [ ] 在 DoraHacks 创建 BUIDL，并将它关联到本活动的 Set It and Forget It 赛道。
- [ ] 本人阅读并确认平台协议，最后提交并检查实际提交状态。

本材料的生成和 GitHub 推送不代表已向 DoraHacks 提交成功。
