# Wallet Guardian V2 — 视频与上传文案

V2 版本：1920 × 1080、120 fps、2:38，无音轨，英文解说字幕直接显示在画面上。由真实 V2 记录、说明动画及明确标识的合成设置界面剪辑；不是重新广播交易的实时录屏。

- 标题：**Wallet Guardian V2 | Reactive Omni ERC-20 Recovery Demo**。
- [V2 封面](assets/wallet-guardian-v2-cover.png)、[英文 SRT](Wallet-Guardian-V2.en.srt)、[简体中文 SRT](Wallet-Guardian-V2.zh-CN.srt)。
- 本地成片位于本次视频交付目录 `V2-1080p120/Wallet-Guardian-V2-1080p120.mp4`；用户手动上传并替换平台视频源。
- 新视频主线为独立 V2 的 27 → 32 CAMP、观测 12 秒、真实预算 2/3 → 2/2 → 2/1 → 1/0。当前测试 64 Foundry / 135 Node。
- 旧 YouTube 链接的视频是 V1 历史画面。新上传产生新 URL 时，需要同时替换 DoraHacks Build 的 Video 链接。
- [V2 部署和完整链路](../DEPLOYMENT-RECOVERY.md) · [固定 JSON](../recovery-testnet-run-v2.json)。

## Title

Wallet Guardian V2 | Reactive Omni ERC-20 Recovery Demo

## Description

Wallet Guardian V2 is a personal wallet automation powered by Reactive Omni. It monitors configured ERC-20 transfers and approvals, evaluates risk rules on Reactive Lasna, and requests bounded recovery to a fixed cold wallet.

Built for the Reactive Omni Buildathon — Set It and Forget It track.

REAL V2 TESTNET VERIFICATION

Both V2 contracts are deployed and independently verified on Lasna and Sepolia. The owner granted a finite 5 CAMP allowance and explicitly activated the Guardian.

With startWithBudget(2, 3):
• A 0 CAMP self-transfer left risk quota at 2 and reduced total event budget to 2. No callback.
• A 1 CAMP self-transfer left risk quota at 2 and reduced total event budget to 1. No callback.
• A controlled 2 CAMP self-approval exceeded the 1 CAMP rule and triggered actual recovery of 5 CAMP.
• The cold-wallet balance increased from 27 to 32 CAMP.
• Total event budget reached zero and monitoring stopped with one risk decision still remaining. Subscription cleanup succeeded.
• Guardian allowance and the separate test self-allowance were both cleared to zero. Both contracts had zero debt at verification.

The observed source-to-recovery block timestamp difference was 12 seconds in this run, not a latency or transaction-priority guarantee.

This silent walkthrough uses saved real V2 evidence and explanatory animations. Synthetic interface examples are labelled separately. It does not replay the earlier V1 recovery as V2 evidence.

SOURCE & REPRODUCTION
https://github.com/iSanae233/reactive-builder-camp-learning/tree/main/wallet-guardian

V2 ENGINE — REACTIVE LASNA
https://lasna.reactscan.net/address/0x0e731c6f4c0077b19f2d810af2ca2558de1a9fe3

GUARDIAN — ETHEREUM SEPOLIA
https://sepolia.etherscan.io/address/0x17cd176e6b2399ad205c0e88e105f8f6a4b7abc4

COMPLETE V2 LOOP
Source Approval:
https://sepolia.etherscan.io/tx/0xeb86619338129e2d9a774f42d75db6c1d99dd3f75ee799db38a79076e61ef1fc

Reactive decision and callback request:
https://lasna.reactscan.net/tx/0x06ebace315af342ecfc9a869b68d2f081e1130e7186f49334525a30771217e0d

Guardian callback and 5 CAMP recovery:
https://sepolia.etherscan.io/tx/0xd6ac2e6b353fe798fb3fb87f390964a21dc68af25051ec5d951d665dc15ab162

Full evidence, normal/zero-value event checks and cleanup:
https://github.com/iSanae233/reactive-builder-camp-learning/blob/main/wallet-guardian/recovery-testnet-run-v2.json

CHAPTERS
00:00 Wallet Guardian V2 and the personal use case
00:16 The Reactive event-to-action loop
00:28 Real V2 testnet recovery
00:40 Source approval and risk threshold
00:50 Reactive Lasna decision
01:02 Guardian callback and token transfer
01:14 Verified recovery result
01:24 Protection setup
01:36 Permissions and recovery limits
01:46 Synthetic interface states
01:56 Real V2 dual-budget results
02:08 Local validation
02:18 Prototype scope
02:28 Source code

VALIDATION & SCOPE
64 Foundry tests and 135 Node tests passed. The policy fixes the token, cold wallet, cap and expiry. Recovery requires prior finite allowance and explicit activation, and succeeds once per instance. This completed test instance no longer monitors new events.

The real risk trigger in this run is a controlled approval test. It does not establish that the self-spender was malicious or that every risk branch has been tested live. Native ETH and EIP-7702 account state are observation-only. Recovery cannot reverse completed transfers, guarantee priority or exceed the remaining allowance and cap. No mainnet protection is claimed.

Solo builder: iSanae233
Stack: Solidity, Reactive Omni, Foundry, Node.js and JavaScript.
AI coding assistance supported development and review; runtime risk rules are deterministic.

Silent video with English narrative captions. English and Simplified Chinese SRT files are provided.

#ReactiveNetwork #ReactiveOmni #WalletGuardian

## Tags

Wallet Guardian, Reactive Network, Reactive Omni, Reactive Omni Buildathon, ERC-20, wallet security, blockchain automation, Solidity, Foundry, Ethereum Sepolia, Lasna, cross-chain callback, testnet demo, personal automation
