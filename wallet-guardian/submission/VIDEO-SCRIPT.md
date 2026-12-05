# Wallet Guardian V2 — 2:38 视频脚本

当前交付：1920 × 1080、120 fps、无人声、英文字幕嵌入画面。录制素材与说明以本次独立 V2 实测为准，不复用 V1 的地址、交易或 22 → 27 CAMP 结果。

[Title / Description / Tags / 封面和字幕](VIDEO-V2.md) · [V2 部署验证](../DEPLOYMENT-RECOVERY.md) · [历史 V1 录制稿](VIDEO-SCRIPT-V1.md)。用户手动上传并替换视频源；旧 YouTube URL 在替换前仍指向历史 V1 视频。

| 时间 | 画面内容 | 英文解说字幕 |
| --- | --- | --- |
| 0:00–0:08 | Wallet Guardian | Set your recovery boundaries in advance. Reactive watches ERC-20 activity and requests bounded recovery to your fixed cold wallet. |
| 0:08–0:16 | An alert still needs a response. | I want my wallet rules to work while I am offline. The owner chooses the token, risk thresholds, recovery limit and destination. |
| 0:16–0:28 | One event. A chain-side decision. An action. | Sepolia emits a Transfer or Approval event. Reactive evaluates the rule on Lasna and requests an authenticated callback to the Sepolia Guardian. |
| 0:28–0:40 | 5 CAMP recovered to the Cold Wallet. | This saved interface record shows the successful V2 testnet run: the Guardian moved 5 CAMP directly from the watched wallet to its fixed cold wallet. |
| 0:40–0:50 | A 2 CAMP approval crossed a 1 CAMP rule. | The trigger was a finite approval to my own test address. Its 2 CAMP amount exceeded the configured 1 CAMP threshold. |
| 0:50–1:02 | Reactive makes the risk decision. | The onlySystem-protected react() validates the source and event, deduplicates it, evaluates the policy and requests recovery through requestCallbackV_1_0. |
| 1:02–1:14 | The Guardian performs the actual transfer. | The Guardian checks both callback identities and the activated policy. It transfers the smallest of the wallet balance, remaining allowance and fixed cap. |
| 1:14–1:24 | The Cold Wallet balance: 27 to 32 CAMP. | The saved receipt and balance checks agree: 5 CAMP recovered. The observed source-to-recovery block timestamp difference was 12 seconds in this run. |
| 1:24–1:36 | Permission is deliberate and finite. | Protection separates deployment, binding, finite approval, activation and monitoring. Each setup transaction requires the owner to review and confirm it. |
| 1:36–1:46 | One token. One destination. One recovery. | The token, cold wallet, recovery cap and expiry are fixed for an instance. The owner can revoke the token allowance to remove recovery permission. |
| 1:46–1:56 | Requested is different from recovered. | The interface distinguishes pending, recovered, revoked and stopped states. This synthetic test illustrates the completed state; it is not another real recovery. |
| 1:56–2:08 | Two budgets keep observation bounded. | On V2, zero-value and normal events preserved risk quota while spending total budget. The risk event recovered 5 CAMP and stopped monitoring with one risk decision still remaining. |
| 2:08–2:18 | 64 Foundry tests. 135 Node tests. | An isolated release check passed all 64 Foundry tests and 135 Node tests. The repository includes reproduction steps, security notes and real V2 receipts. |
| 2:18–2:28 | Standard ERC-20. Sepolia and Lasna. | Recovery stays within the remaining allowance and cap. It cannot reverse completed transfers or guarantee priority. Native ETH and EIP-7702 are observation-only. |
| 2:28–2:38 | Reactive does the chain-side work. | The browser configures and inspects. Reactive evaluates events and requests the recovery action. Source code and the complete transaction loop are available on GitHub. |

双预算镜头以真实序列 2/3 → 2/2 → 2/1 → 1/0 展示，最后由总事件预算归零触发退订。5 CAMP 到账、27 → 32 CAMP 以及单次观测 12 秒都来自 V2 记录。设置与生命周期镜头为明确标注的合成界面，不能作为另一笔真实交易。
