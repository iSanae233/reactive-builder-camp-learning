# Wallet Guardian · 参赛交付索引

Track 2 · Set It and Forget It · 单人项目 · 测试网原型。

## 评审入口

1. [README 主线与三段交易](README.md#已验证的主线授权代币自动恢复)：源链 Approval → Reactive 判断 → Guardian 将 5 CAMP 划转到固定冷钱包。
2. `node script/serve-dashboard.mjs` 后访问 `/dashboard/demo.html#protection`：首先查看真实 22 → 27 CAMP 的到账证据，再切换独立合成回放。
3. [固定权限与故障处理](APPROVED-RECOVERY.md)、[交互与测试流程](RECOVERY-WORKFLOW.md)、[实际部署排障](DEPLOYMENT-RECOVERY.md)。
4. [133 项 Node 测试输出](dashboard/test-output.txt)、[58 项 Foundry 既有验证输出](forge-test-approved-recovery.txt)、[隔离浏览器回归](dashboard/recovery-workflow-verification.json)。当前增加 V2 双预算引擎，本地验证完成；真实恢复证据属于未修改的 V1 实例，V2 尚未部署。
5. [新恢复引擎通知 dry-run](recovery-notifier-dry-run.txt)、[独立通知运行说明](NOTIFIER.md)：已核对真实链上事件，未绑定 Bot、未投递真实 Telegram 消息。

## 实现边界

- 自动执行范围：Sepolia 标准 ERC-20 + Lasna，用户事先有限 approve 并单独启用；固定冷钱包、有限上限、有效期、一次成功恢复。
- 原生 ETH / EIP-7702 是只读观察，未声称可以自动划转或即时捕获全部账户委托操作。
- 本次真实触发为授权风险路径；异常 Transfer 分支和失败保护有本地测试，不能将其描述为本次全部分支均完成真实测试网验证。
- 本次源事件到回调相隔 24 秒，不保证延迟、交易优先级或追回已转出资产。
- V1 正金额观察预算耗尽会停止；V2 将风险次数与总有效事件预算分开，正常和零金额事件只消耗总预算。执行费用、代币授权和预算是不同条件。
- 当前实例已经完成并退订，Guardian 与测试自授权均为零，不能作为仍在持续保护的实例展示。

## 发布与平台提交

本项目目录是学习仓库中的独立参赛作品，许可证见 LICENSE。GitHub 代码发布与 DoraHacks 活动提交是两个不同步骤；本索引不代表平台已提交。公开视频 URL、BUIDL 创建和平台最终确认请按 [DoraHacks 材料](submission/DORAHACKS.md) 完成。
