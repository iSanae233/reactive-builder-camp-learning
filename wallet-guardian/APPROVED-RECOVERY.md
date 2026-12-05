# 授权代币自动恢复：Hot Wallet → 固定 Cold Wallet

本版实现用户事先授权的 ERC-20 自动保护：规则触发后，从受监控热钱包直接划转代币到用户固定的冷钱包，不预存代币到测试金库。当前仅启用 **Sepolia（11155111）→ Reactive Lasna（5318007）→ Sepolia**。新增合约已在真实测试网部署，完成 5 CAMP 自动恢复及测试授权清理。证据见 [README 主线](README.md#已验证的主线授权代币自动恢复) 和 [公开记录](recovery-testnet-run.json)。以前版本证据单独保留。

## 执行条件与金额

- `Transfer`：指定代币、`from` 为热钱包、正金额、收款方不在可信名单且不是自己或固定冷钱包，单笔金额**严格大于**转出阈值。
- `Approval`：指定代币、`owner` 为热钱包；金额无限或严格大于授权阈值，或开启 strict 模式时发生对陌生 spender 的正金额授权。零额度撤销与 Guardian 自身的授权不会触发恢复。
- `react()` 带 `onlySystem`，验证源链、代币、topics 和数据长度，按源交易哈希及日志索引去重，使用 `requestCallbackV_1_0` 请求回调；回调端同时验证服务代理和注入的 Reactive 发送者，再按同一不可变策略复核条件。
- Guardian 只接受激活区块之后的事件；同块及此前的事件不能触发本次保护。成功后只读 getter 显示 `recovered=true`、`armed=false` 和实际 `protectedAmount`。

```text
恢复金额 = min(回调时热钱包代币余额, Guardian 剩余 allowance, 部署时固定上限)
```

余额不超过剩余 allowance 和固定上限时，才能划转全部剩余代币。例如热钱包原有 20 个测试代币，正常转出 1、异常转出 2，且授权和上限足够时，Guardian 划转剩余 17 个。若上限只有 10，只会划转 10。每个部署最多成功一次，有效期不超过 30 天。金额和有效期限制约束 Guardian 执行，不会令 ERC-20 allowance 自动到期；不用时仍应主动撤销残余授权。

新版分步页面、部署历史、应急操作和替换说明见 [RECOVERY-WORKFLOW.md](RECOVERY-WORKFLOW.md)。

## 在 Personal 中设置

1. 运行 `node script/serve-dashboard.mjs`，访问 `http://127.0.0.1:8765/dashboard/`，在 Settings 开启 **Dev Testing**。
2. 在 Wallets 添加你控制的 Sepolia Hot Wallet 和一个标准 ERC-20 配置。添加同网络、不同地址的 **Cold Wallet** 接收联系地址，在 Protection 保存为本资产的恢复偏好。保存地址本身不授权任何合约。
3. 在 Protection 自动恢复区域输入 Maximum recovery 和 Valid for，选择 Prepare new instance；核对热钱包、代币、冷钱包、两类阈值、名单、上限和截止时间。两组可信名单各最多 32 个地址。链上策略不随本地配置编辑而改变；改策略需另建部署。
4. 用同一热钱包账户依次执行下表六步。每步先 Review this step 估算 gas，再核对钱包中的交易并确认；返回 Check pending receipt。页面验证部署产物的 runtime、完整策略、owner、回调路由及状态后才允许后续授权和启动。

| 顺序 | 网络 | 操作 | 结果 |
| --- | --- | --- | --- |
| 1 | Lasna | Deploy recovery engine | 固定同一 token / watched / cold / 规则，尚未订阅 |
| 2 | Sepolia | Deploy Guardian | 固定系统代理及第 1 步 Reactive 地址；不会动代币 |
| 3 | Lasna | Bind Guardian | 引擎与回调目标一次性绑定 |
| 4 | Sepolia | Approve finite cap | ERC-20 `approve(Guardian, 固定有限上限)`，不会使用无限额度 |
| 5 | Sepolia | Activate protection | 热钱包 owner 执行 `arm()`；有正数且不超过上限的授权才可激活 |
| 6 | Lasna | Start subscription | `start(quota)`，1–100 次观察；建立 Transfer 和 Approval 两条订阅 |

部署资金默认分别为 0.15 lREACT（引擎）和 0.02 Sepolia ETH（回调合约），另付钱包 gas；数值是测试预存，不保证未来事件与回调费用始终足够。ERC-20 授权额度与这些原生测试币资金分开。Connect and switch network 仅在用户主动点击时请求切网；页面不会自动签名、充值或发送下一笔交易。

**观察额度**统计匹配的正金额有效事件，正常事件也会计数；零金额、重复和不匹配事件不计数。零金额被过滤不代表系统完全没有 react 执行费用。额度耗尽时停止并尝试退订；退订失败保留清理状态，owner 可再调用 `pause()` 清理。不要把有限额度测试配置当成永久监控服务。

## 出问题怎么办

| 情况 | 行为与操作 |
| --- | --- |
| 引擎欠款、费用不足或已停止 | Reactive 不能保证继续交付事件。检查系统余额、reserves、debt 和 active / remaining；依官方费用机制补足资金及欠款后检查恢复情况，额度耗尽须再次启动。不要把本地配置保存当成链上已经生效。 |
| 回调侧执行资金不足 | 引擎请求成功不代表目标交易成功；检查 Sepolia 回调结果与费用。分别维护两条链的执行资金，按系统支持的重试方式恢复。 |
| 引擎请求回调本身失败 | `RecoveryCallback(..., requested=false)` 留存决策，owner 可用 `retryCallback(id)` 重发同一固定事件，每个事件至多 3 次请求尝试，过期后禁止。`requested=true` 仅表示请求被接受。 |
| 撤销或用完 allowance、热钱包余额不足 | 本次恢复失败不消耗成功次数；`RecoveryResult(success=false, ...)` 明确失败原因。owner 可修复额度或余额后，对已认证事件调用 `retry(id)`。重试依然只能去固定冷钱包且不超过 cap，有效期及关闭状态仍生效。页面的 Retry accepted recovery 为独立审阅和签名入口；必要时先恢复有限授权，页面会提示在途回调风险。 |
| token 报错、返回 false、余额变化不符合精确划转 | token 操作在单独调用帧内回滚；不会把失败记成成功。排查代币兼容性，不能凭回调交易收据成功就认定资产已恢复，必须检查 `RecoveryResult`、`recovered`、`protectedAmount` 及接收余额。 |
| 重复事件/回调或重发 | 引擎去重，Guardian 接受事件 ID 去重且成功一次即关闭，不能重复转走后续新余额。 |
| 想取消保护 | 在 Sepolia 执行 **Permanently disable Guardian**，并执行代币 **Revoke allowance**；均须 owner 单独确认。Lasna 的 Pause subscription 停止后续处理，但不能撤销在途回调。需确保取消交易先于回调确认。 |
| 策略过期 | 新回调不再恢复，不能重新 arm 此实例；撤销残余 allowance，再为新规则部署新实例。 |
| 页面刷新、钱包等待太久 | 浏览器持久化保存公共部署历史和待确认请求；先核对原交易收据，再继续，不要重复发送。签名审阅不会跨刷新恢复成可发送状态；浏览器存储不是链上执行状态的证明。 |

## 权限边界

- 导入地址只是观察，只有实际 owner 的有限 `approve` 和 `arm` 才启用资产权限。Guardian 没有任意调用、任意收款人、升级后改目标或管理员扫款接口。
- 不保证抢跑、阻止第一次转账或胜过其他 spender；条件事件已经发生。私钥泄露时，攻击者也可能转走资产、撤销授权或关闭保护。
- 只支持精确余额变化的 ERC-20；无返回值但正确转账的 token 可接受，税费型、rebasing 或其他特殊 token 未提供兼容保证。Approval 事件不能覆盖未上链 permit 签名、Permit2 全部权限或 EIP-7702 委托风险。
- 普通 ERC-20 approve 无法授权 Guardian 移动原生 ETH；原生资产及账户委托当前仍为观察功能。每个实例只有一个 token；其他资产需要各自配置。
- 固定冷钱包必须由用户自行核对。当前自动恢复只接受 Cold Wallet，CEX Deposit 联系地址仅供手动复核；没有自动验证交易所的充值网络、资产或 memo 支持。
- 保护触发后不依赖浏览器保持打开；依赖 Reactive、目标链、订阅、执行费用和回调交付。独立 Telegram worker 已支持恢复引擎的风险、请求、成功/失败、停止和权限状态；本次只做真实链只读 dry-run，没有绑定 Bot 或实际消息投递。

## 验证与复现

新增合约测试在本地模拟系统合约、代理和两条链的执行环境，不是实际测试网交易。

```sh
forge test
forge fmt --check
node --test dashboard/*.test.mjs script/*.test.mjs notifier/*.test.mjs
```

需要与项目一致的 Foundry、Solidity 0.8.29 和 Node.js 20.6+；ABI 交叉验证使用 `cast`（可通过 `CAST_BINARY` 指定路径）。本次实际使用隔离路径中的 Foundry 和本地 solc：

```sh
/tmp/wg-foundry/package/bin/forge test --use /tmp/wg-solc/solc
CAST_BINARY=/tmp/wg-cast/package/bin/cast node --test dashboard/*.test.mjs script/*.test.mjs notifier/*.test.mjs
```

- [合约测试](test/AllowanceGuardian.t.sol)：12 个新增测试；整个项目 [58 个 Foundry 测试通过](forge-test-approved-recovery.txt)。
- [前端测试](dashboard/allowance-recovery.test.mjs)：签名流程、应急和维护接口测试，另有 [部署日志与状态测试](dashboard/recovery-workspace.test.mjs)；整个项目 [133 个 Node 测试通过](dashboard/test-output.txt)。
- [隔离浏览器验证记录](dashboard/automatic-recovery-ui-verification.json)和[截图](dashboard/automatic-recovery-evidence.png)：使用合成账户和模拟 RPC，六步均验证「审阅不发送、确认才请求、收到收据后继续」，再读模拟恢复状态；移动端无横向溢出、无页面异常。这不证明真实 OKX 或回调网络已联通。

**真实测试网验收已完成**：源链自授权、Reactive 风险判断、成功回调、Transfer 日志和冷钱包增加 5 CAMP 相互匹配；恢复后授权为零、自动退订、欠款为零，测试自授权已清零。本次未重新在真实网络执行重复回调和全部故障分支，相关防护由本地测试覆盖。

本次没有启动新的 Codex Security 扫描。新增 token spending 和回调权限应在真实部署前进行独立人工审查，范围为两个 Guardian 合约、共享策略、部署字节码及签名生成模块；既有版本审查不能覆盖新增实现。
