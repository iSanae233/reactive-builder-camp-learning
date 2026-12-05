# V2 双预算设计与验证边界

## 已实现

- 新部署采用 `AllowanceGuardianReactiveV2`。保留 V1 源码与指纹，前端按实际运行时代码区分版本，不把历史部署冒充新版。
- `remaining` 为风险处理次数，1–100。正常和零金额事件不会消耗它。
- `eventsRemaining` 为总事件预算，范围为风险次数到 1000。来源/主题/布局正确且未处理过的事件均计数，包含零金额事件；重复或来源不匹配的记录不会计数。
- 任一预算耗尽即停止并尝试退订；退订失败不回滚已发出的回调，显示 cleanupPending，owner 可用 pause() 重试。
- `startWithBudget(riskQuota, eventBudget)` 可配置两项预算。向后兼容 `start(quota)` 使用 1000 的总事件预算。前端对 V2 使用显式双参数调用；V1 继续使用正金额观察次数。
- 额度、有效期、有限 approve、一次恢复、固定冷钱包、双重回调鉴权和测试/生产隔离保持原有边界。

## 必须理解的取舍

总事件预算是对后续订阅活动的防护，不是精确 gas 费用上限。公开可生成的零金额事件仍可能耗尽总预算并使监听停止，但不会无限绕过该预算；停止通知和用户主动重启承接这一情况。已经排队的事件以及系统退订故障仍可能产生费用。不能承诺防止所有拒绝服务或恶意交易抢跑。

V1 仍保留零金额事件不消耗观察次数但产生费用的已知限制；本次已验证的 V1 实例完成恢复并停止，其 Guardian 授权和测试自授权均为零。新部署默认 V2，不建议为 V1 恢复长期监听。

## 验证

- 零金额总预算回归在修复前两项失败，修复后通过。
- 当前 Foundry 共 64 项通过；Node 共 135 项通过，包含 V1/V2 识别和双参数 start 签名。
- V2 已独立完成真实部署、零金额/正常事件双预算回归、5 CAMP 恢复及清理；总预算归零而风险次数仍为 1 时自动退订。见 [完整实测](DEPLOYMENT-RECOVERY.md) 和 [V2 JSON](recovery-testnet-run-v2.json)。V1 历史证据另存，两个版本的地址与交易不可混用。
- 独立 Telegram 适配已具备新恢复引擎的事件和状态通知，真实链只读 dry-run 完成；没有绑定 Bot 或发送真实消息。

- [V2 隔离浏览器验证](dashboard/recovery-budget-v2-verification.json)：使用合成钱包和模拟 RPC 验证双预算 start 请求、六步部署、清理与 390px 布局，无真实交易。
- [Codex Security 扫描和修复说明](SECURITY-REVIEW.md)：V2 原问题已关闭，V1 限制单独保留。

## 本轮真实计数

| 事件 | 风险次数 | 事件总预算 | 资产恢复 |
| --- | --- | --- | --- |
| 启动 `startWithBudget(2, 3)` | 2 | 3 | 无 |
| [0 CAMP 自转账](https://sepolia.etherscan.io/tx/0x28f8e12ed8f075fa9702786d6072985a06660bd51f641acab13cd8de19c41f40) | 2 | 2 | 无回调，余额不变 |
| [1 CAMP 自转账](https://sepolia.etherscan.io/tx/0x4b505e37d98e3654a20e8d1b530bbbc48c81d995a5eed9db287f3bc122f4fdd4) | 2 | 1 | 无回调，余额不变 |
| [2 CAMP 自授权风险事件](https://sepolia.etherscan.io/tx/0xeb86619338129e2d9a774f42d75db6c1d99dd3f75ee799db38a79076e61ef1fc) | 1 | 0 | 恢复 5 CAMP；总预算耗尽后停止并退订 |
