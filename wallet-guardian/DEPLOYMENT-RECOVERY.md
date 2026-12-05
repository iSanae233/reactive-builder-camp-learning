# V2：Sepolia / Lasna 真实部署与恢复验证

2026-12-05 已完成真实测试网部署、双预算回归、5 CAMP 恢复和授权清理。验证记录：[当前证据](recovery-testnet-run.json)、[V2 固定版本](recovery-testnet-run-v2.json)。这是一次已完成的测试实例，不再监听新事件。

## 合约与固定策略

- Lasna（5318007）：[`AllowanceGuardianReactiveV2` 0x0e731c6f4c0077b19f2d810af2ca2558de1a9fe3](https://lasna.reactscan.net/address/0x0e731c6f4c0077b19f2d810af2ca2558de1a9fe3)。
- Sepolia（11155111）：[`AllowanceGuardian` 0x17cd176e6b2399ad205c0e88e105f8f6a4b7abc4](https://sepolia.etherscan.io/address/0x17cd176e6b2399ad205c0e88e105f8f6a4b7abc4)。
- 热钱包：`0x6b0c7846751c79f4a921e7b619eeb4f058714c1f`；CAMP：`0x4d770c64d73fc6c9d2b3615b7bdc6e3d03e28759`（18 decimals）。
- 固定冷钱包：`0xd80f0034f24e714fe24498def21e93af5127d4b0`。
- 转出/授权阈值各 1 CAMP，strict spender 开启，额外可信名单为空。恢复上限 5 CAMP；实际划转取 `min(余额, allowance, 上限)`，不是热钱包全部余额。
- Lasna 部署预存 0.15 lREACT，Sepolia 部署预存 0.02 ETH；两者为执行费用，不是预存 CAMP 到金库。
- 两份运行时代码、owner、系统/代理、策略哈希和不可变参数均通过只读验证，之后逐笔确认绑定、有限 5 CAMP approve、arm 和启动。

## 双预算实测

| 事件 | 风险次数 | 事件总预算 | 资产恢复 |
| --- | --- | --- | --- |
| 启动 `startWithBudget(2, 3)` | 2 | 3 | 无 |
| [0 CAMP 自转账](https://sepolia.etherscan.io/tx/0x28f8e12ed8f075fa9702786d6072985a06660bd51f641acab13cd8de19c41f40) | 2 | 2 | 无回调，余额不变 |
| [1 CAMP 自转账](https://sepolia.etherscan.io/tx/0x4b505e37d98e3654a20e8d1b530bbbc48c81d995a5eed9db287f3bc122f4fdd4) | 2 | 1 | 无回调，余额不变 |
| [2 CAMP 自授权风险事件](https://sepolia.etherscan.io/tx/0xeb86619338129e2d9a774f42d75db6c1d99dd3f75ee799db38a79076e61ef1fc) | 1 | 0 | 恢复 5 CAMP；总预算耗尽后停止并退订 |

风险次数还剩 1、总预算为 0 时 `active=false`、`cleanupPending=false`，说明本轮由总事件预算触发停止，而不是用完风险次数。零金额与正常事件的 eventId 按源链、policyHash、源交易和 logIndex 重新计算，与各自 Lasna `RecoveryObserved` 匹配；两笔均为 `risk=false`，没有回调请求。

## 恢复与清理

- [源 Approval](https://sepolia.etherscan.io/tx/0xeb86619338129e2d9a774f42d75db6c1d99dd3f75ee799db38a79076e61ef1fc) → [Lasna 风险判断/回调请求](https://lasna.reactscan.net/tx/0x06ebace315af342ecfc9a869b68d2f081e1130e7186f49334525a30771217e0d) → [Sepolia 恢复 5 CAMP](https://sepolia.etherscan.io/tx/0xd6ac2e6b353fe798fb3fb87f390964a21dc68af25051ec5d951d665dc15ab162)。
- 三段共享 eventId `0x6be966d231a279dc6d0eb2fccccc198df809f3a193f9754ec9edb8cb2b00f419`；源引用、accepted 和成功 result 均匹配。目标回执含从热钱包至固定冷钱包的实际 ERC-20 Transfer。
- 冷钱包 27 → 32 CAMP；热钱包 999960 → 999955 CAMP。
- 本次源事件到恢复的区块时间戳相差 **12 秒**，是单次观测，不是延迟或优先级保证。
- Guardian `recovered=true`、`armed=false`、`protectedAmount=5 CAMP`、allowance=0；Lasna `active=false`、`remaining=1`、`eventsRemaining=0`、`cleanupPending=false`；两边 debt=0。
- [撤销测试自授权](https://sepolia.etherscan.io/tx/0x812f012ddfd11d9b1819d97cf472423a8eb3e396b3c1aced237628fd7c2eaa22)后，Guardian 与 self allowance 均为 0。

## 全部交易

| 操作 | 网络 | 已确认回执 |
| --- | --- | --- |
| deploy-engine | Lasna | [0x48e9ef78d5…](https://lasna.reactscan.net/tx/0x48e9ef78d52621ffdfab3726d7f78d9d0de406f689b84ae1f5694106d624c5ca) |
| deploy-guardian | Sepolia | [0xb19f041360…](https://sepolia.etherscan.io/tx/0xb19f04136007c8310bfb7d008c0b2bde3218b4e31ed078e1ef5c03b8fb15af18) |
| approve | Sepolia | [0x043e5f2634…](https://sepolia.etherscan.io/tx/0x043e5f26347293f61248dbde499c3bf20e55d5452cab9d48c2979ee18f0a6dd6) |
| bind | Lasna | [0xc2ee2e486f…](https://lasna.reactscan.net/tx/0xc2ee2e486f3e673ffc2bc2d4aabbd9f86bd51ba015704c33f302076557020aa5) |
| arm | Sepolia | [0x7b51793bfe…](https://sepolia.etherscan.io/tx/0x7b51793bfed8ff5e676713ec3816291a99fcf2f44bdc02d4b742db03d59e1db9) |
| start | Lasna | [0x7fb26f8c3c…](https://lasna.reactscan.net/tx/0x7fb26f8c3cb5a772df6a75e15345416063fc07cf8f31fbe5e72de808cba3ec6a) |
| zero-transfer | Sepolia | [0x28f8e12ed8…](https://sepolia.etherscan.io/tx/0x28f8e12ed8f075fa9702786d6072985a06660bd51f641acab13cd8de19c41f40) |
| zero-react | Lasna | [0x4ee6a92974…](https://lasna.reactscan.net/tx/0x4ee6a929748fd27d0643556247cb4f68e8403caba0c978c71fccba81d7d72d15) |
| normal-transfer | Sepolia | [0x4b505e37d9…](https://sepolia.etherscan.io/tx/0x4b505e37d98e3654a20e8d1b530bbbc48c81d995a5eed9db287f3bc122f4fdd4) |
| normal-react | Lasna | [0x3dd03c77a3…](https://lasna.reactscan.net/tx/0x3dd03c77a345d3cd7e4561646c0b16244ff34150a3b4c7871ae0a1d73d1ef895) |
| test-approval | Sepolia | [0xeb86619338…](https://sepolia.etherscan.io/tx/0xeb86619338129e2d9a774f42d75db6c1d99dd3f75ee799db38a79076e61ef1fc) |
| trigger | Sepolia | [0xeb86619338…](https://sepolia.etherscan.io/tx/0xeb86619338129e2d9a774f42d75db6c1d99dd3f75ee799db38a79076e61ef1fc) |
| react | Lasna | [0x06ebace315…](https://lasna.reactscan.net/tx/0x06ebace315af342ecfc9a869b68d2f081e1130e7186f49334525a30771217e0d) |
| recover | Sepolia | [0xd6ac2e6b35…](https://sepolia.etherscan.io/tx/0xd6ac2e6b353fe798fb3fb87f390964a21dc68af25051ec5d951d665dc15ab162) |
| revoke-test | Sepolia | [0x812f012ddf…](https://sepolia.etherscan.io/tx/0x812f012ddfd11d9b1819d97cf472423a8eb3e396b3c1aced237628fd7c2eaa22) |

## 复现与故障处理

`CAST_BINARY=/path/to/cast node script/prepare-recovery-testnet.mjs --v2` 只做 RPC 预检、创建模拟并准备独立 V2 记录。若该记录已有交易会拒绝覆盖；不要重复部署来解决等待页面问题。执行签名由测试钱包持有人完成。

Guardian 创建在本次 RPC 估算需要 12,471,553 gas，签名请求包含 20% 余量；4,000,000 的小预算不足以部署它。浏览器工具临时会话结束时 9545 端口会关闭，重新连接前先确认新的签名会话已打开。每次跨链切换都核对站点实际 Chain ID，网络不匹配的会话不会发送交易。

费用用尽或产生 debt、回调失败、到期、撤权和退订失败的处理见 [APPROVED-RECOVERY.md](APPROVED-RECOVERY.md) 与 [RECOVERY-WORKFLOW.md](RECOVERY-WORKFLOW.md)。事件总预算不是精确 gas 费用上限，已排队或无效投递仍可能收费。

## 历史 V1 与视频

[V1 历史记录](recovery-testnet-run-v1.json)保留了先前 22 → 27 CAMP 的恢复及清理，不能与 V2 地址、交易混用。已上传的 [YouTube 视频](https://www.youtube.com/watch?v=7V5vTYFe0zc)录制早于本轮 V2 部署，画面中的真实恢复属于 V1；本页和 V2 JSON 是之后补充的独立真实证据。

本轮没有新增安全扫描；[既有扫描与修复说明](SECURITY-REVIEW.md)继续区分 V2 修复和保留的 V1 限制。

## Demo 截图

已在 Chrome 中核对版本、金额、预算、清理状态与三段链接。

![V2 真实恢复记录](dashboard/demo-recovery-v2-record.png)
