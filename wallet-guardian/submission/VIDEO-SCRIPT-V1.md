# 历史 V1 录制稿（不用于 V2 重新录制）

原始录制稿目标 2:40；实际剪辑成片为 2:38，已由用户上传至 [YouTube](https://www.youtube.com/watch?v=7V5vTYFe0zc)。以下旧稿中 V2 未部署的描述仅代表录制时状态。之后 V2 已完成独立真实部署、27 → 32 CAMP 恢复、双预算回归和授权清理；最新证据见 [部署记录](../DEPLOYMENT-RECOVERY.md)。

## 录制准备

1. 在 `wallet-guardian/` 运行 `node script/serve-dashboard.mjs`。
2. 打开 `http://127.0.0.1:8765/dashboard/demo.html#protection`。若复用现有 8770 服务，使用对应端口。
3. 预先打开三笔链路交易和 GitHub README 的主线表。录制中可展示公开地址、合约和哈希；避免录入钱包密码或助记词。
4. 使用 macOS 系统录屏等你熟悉的工具；录制前收起无关标签和通知。不需要重新签名或重新转币来录制已有证据。
5. 演示合成回放时保留 Synthetic 标签；V2 介绍时保留“locally tested, not deployed”说明。

| 时间 | 镜头 | 建议口播（英文） |
| --- | --- | --- |
| 0:00–0:18 | Demo 首页与 Hot Wallet → Reactive → Cold Wallet 流程 | “Wallet Guardian is my personal automation for risky ERC-20 activity. I set a finite recovery permission and a fixed cold wallet in advance. Reactive evaluates later events and requests recovery without another incident-time signature.” |
| 0:18–0:42 | Protection 的 This testnet run；突出 5 CAMP、22→27 | “This is a recorded real testnet run, separate from the synthetic replay. A 2 CAMP approval exceeded my 1 CAMP threshold. The Guardian recovered 5 CAMP directly from the watched wallet, increasing the cold-wallet balance from 22 to 27.” |
| 0:42–1:15 | 依次切换源交易、Lasna react、Sepolia callback；停留 Transfer 日志 | “These three receipts show the full loop: Sepolia Approval, the Lasna risk decision and callback request, and the Sepolia recovery. The event identifiers and token transfer agree. The source-to-recovery block timestamp difference was 24 seconds in this run, not a latency guarantee.” |
| 1:15–1:40 | Personal Protection 的配置/规则预览、有限 cap 和独立签名步骤；可用项目截图代替填入真实钱包 | “The Personal page starts empty. Deployment, binding, finite approval, activation and monitoring are separate reviewed steps. The recipient, token and cap are fixed. Recovery is limited to the smallest of the wallet balance, allowance and cap.” |
| 1:40–2:06 | 合成回放切换 Callback pending、Recovered、Allowance revoked；标签保持可见 | “A requested callback is not proof of recovery. The interface separates pending, successful, revoked and stopped states. This synthetic replay illustrates those states; it is not another on-chain transaction. A completed instance cannot recover again.” |
| 2:06–2:27 | DESIGN-V2.md，双预算图示或测试输出 | “The newer V2 keeps risk decisions separate from the total event budget. Normal and zero-value events preserve risk quota, but all valid distinct events count toward the total ceiling. The code passes 64 Foundry and 133 Node tests. V2 is locally tested and has not been deployed.” |
| 2:27–2:40 | GitHub README 与项目路径 | “Reactive performs the chain-side decision and callback. The browser is for configuration and inspection. This is an open-source Sepolia and Lasna prototype for standard ERC-20 tokens, with reproducible code, receipts and security notes.” |

## 录后检查与上传

- 确认总时长低于 3:00、文字和交易状态可读、音量清晰。
- 不将旧 V1 的实际交易描述成 V2 已部署；不声称抢跑、追回已转出资金或主网安全认证。
- 上传 YouTube（可设置 Unlisted）、Vimeo、Loom 或提供无需登录的直接 .mp4 链接。
- 在未登录窗口打开视频 URL，确认评委能观看；将真实 URL 填到 BUIDL 的 Video 字段。

公开视频建议标题：**Wallet Guardian — Reactive Omni Testnet Recovery Demo**。

## 后续 V2 成片/介绍应使用的替换信息

- 真实结果：V2 27 → 32 CAMP，5 CAMP 恢复，观测 12 秒，不保证延迟。
- 双预算：启动 2/3，零金额后 2/2，正常后 2/1，风险恢复后 1/0，active=false、cleanupPending=false。
- 当前测试：64 Foundry、135 Node。V2 已部署并实测，不能再写成“仅本地验证”。
- 已上传旧视频画面仍是历史 V1；在视频介绍中注明时间并补入 V2 合约、交易和证据链接。不要把旧 V1 画面重新标成 V2。
