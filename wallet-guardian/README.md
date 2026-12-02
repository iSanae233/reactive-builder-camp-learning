# Wallet Guardian：事件驱动的钱包告警与测试金库保护

本项目属于 Track 2 个人自动化。监控一个钱包的一种 Sepolia ERC-20；陌生收款地址触发 Lasna 判断，再回调 Sepolia 记录告警并将金库测试代币转到固定安全地址。

## 当前测试网部署：零金额过滤版（2026-12-02）

本地修复已重新部署，并在真实测试网依次验证了零金额事件和正金额事件：

- [Lasna Reactive 合约](https://lasna.reactscan.net/address/0x4d770c64d73fc6c9d2b3615b7bdc6e3d03e28759)；部署时存入 0.15 lREACT，初始观察额度设为 1。
- [Sepolia 守护金库](https://sepolia.etherscan.io/address/0xDcdE7028C098e85Ad825AF11Cb9080f34097655D)；存入 10 CAMP 和 0.005 Sepolia ETH。
- [零金额源事件](https://sepolia.etherscan.io/tx/0x304cf9e195551224cd752829fd42ae1bc83af93162cbb3f052e005d9d4f39760)：从监控钱包向陌生地址转出 0 CAMP。Lasna 合约的 `remaining` 保持 1，但执行余额从 0.15 降到 0.1387001 lREACT；这证明额度没有被消耗，也证明该事件仍有费用。
- [1 CAMP 源事件](https://sepolia.etherscan.io/tx/0xb5768ec213ddfb9cbd1cd57400f8f914de13147b9ac7a3b0358d696ee7e3e5fd) → [Lasna react()](https://lasna.reactscan.net/tx/0xc340bb13666886f5d687e1e45ec6f2e85e14304893a7cd3e3da8485c3bc3612c) → [Sepolia 回调](https://sepolia.etherscan.io/tx/0x6e79d5abe9602e10ee50d4350ad118eda99875517dc9e6cd3467b97bdffadd6f)。三笔交易的收据 `status=1`；源事件的交易哈希与日志索引 395 在 Lasna `ProtectionRequested` 和目标链 `Alert` 中一致。

链上状态：Reactive `remaining=0`，正金额事件触发后自动退订；金库 `alertCount=1`、`protectedAmount=10 CAMP`、`armed=false`、CAMP 余额为 0。安全地址 CAMP 余额为 20，其中 10 CAMP 来自本次金库转移，另 10 CAMP 来自上一次测试。Reactive 执行余额为 0.1220687 lREACT，系统记录的 `debts(reactive)=0`。详细记录见 [deployment-v3.json](deployment-v3.json)。**Reactive 合约地址恰好与 Sepolia CAMP 代币地址数值相同，但它们位于不同的链。**

## 上一次已跑通的项目链路（2026-12-02）

回调 gas 调整版已在真实测试网跑通：CAMP 转往陌生地址 → Lasna 判断并请求回调 → Sepolia 金库告警且自动转移 10 CAMP。此版本尚未包含零金额过滤；这些交易只证明原有链路。旧 Reactive 订阅已暂停。

- [已部署的 Reactive 合约](https://lasna.reactscan.net/address/0xfe9d8bc7f5e67bddd50ef03eb52449178d27f808)
- [已部署的守护金库](https://sepolia.etherscan.io/address/0x0d3187b79f3509e242f552541b58913cc99aff74)
- [源链转账](https://sepolia.etherscan.io/tx/0xab19f1d59b4033ffeb4574df8277c4feaad4895408fee0d5a41169a0260bbcfd)
- [Lasna react()](https://lasna.reactscan.net/tx/0xce88d7da5cab65ce00d951d00b1aa1f49438804309d5d52e5ce8a2e4a70860dd)
- [Sepolia 目标链回调](https://sepolia.etherscan.io/tx/0xd3dda558ae407c8db93b372329e270cdd8fd249394e3717dba471e1ccf0e6e23)

金库 Alert 中的源交易哈希和日志索引与源 Transfer 一致，ProtectionResult 的 success=true、amount=10 CAMP。链上读取确认金库 CAMP=0、安全地址 CAMP=10、protectedAmount=10、alertCount=1、armed=false。安全地址为用户指定的 `0xd80f0034f24e714fe24498def21e93af5127d4b0`。

部署和验收记录见 deployment.json、v2-destination.json 和 v2-verification.json。下方时序图描述该链路。测试资产自动保护完成；站外推送尚未实现。

## 初版失败及修复记录

- [Lasna Reactive 合约](https://lasna.reactscan.net/address/0xf24f9ba51bccea6d3734c846d4ddbf62798750df)
- [Sepolia 守护金库](https://sepolia.etherscan.io/address/0x3a19d1bf53038f0076e6bbdfeb0b04d5e9a4b3b4)
- 可信对照：[源链自转账](https://sepolia.etherscan.io/tx/0xe3da301463a623f4f908b82e05d7255462fda2cc19d992d61441b708ef9a9c06) → [Lasna 处理](https://lasna.reactscan.net/tx/0x41b5ea8fc0b3d8bbd8ed77fbe9c199b45a96af1d9052c7b298a072700da86f33)，suspicious=false，目标告警计数为 0。
- 陌生转账：[Sepolia 源事件](https://sepolia.etherscan.io/tx/0x4af5098d0a1e6b1b2c0797742ed91eb9c7c090d12a9d5320a7465bf60c651285) → [Lasna 处理与回调请求](https://lasna.reactscan.net/tx/0xbe4e0d55242c10dc1feafc75d118390d56eff9293590f572f38897657b6fc8f6) → [Sepolia 代理交易](https://sepolia.etherscan.io/tx/0x772aa664a82188be99ab414e120d2112b5f2dadf45dc1a47e89fc7ca3a0215e4)。代理交易 status=1，但产生 CallbackFailure；重放确认金库子调用 OutOfGas，保护尚未成功。
- 修复版回调 gas 默认 2,000,000，owner 可在 1,000,000–3,000,000 间调整；新增 owner 固定安全地址回收功能。旧金库没有该回收入口，其 10 CAMP 仍在旧金库，旧 Reactive 订阅已暂停。
- 初版部署与诊断记录见 deployment-v1.json；最新本地测试结果见 [test-results.json](test-results.json)。系统 getCallbacks 返回空数组不能排除目标链已执行失败，须同时检查代理日志和收据。
- 已对 Sepolia 历史区块 12256831 执行真实代理 fork 测试：2,000,000 gas 下观察到 10 CAMP 转移。直接调用的低 gas 失败未在本地 fork 复现，不能声称低 gas fork 回归验证通过；实际失败依据为代理失败日志、重放轨迹与节点 500,000 gas 调用报错。

```mermaid
sequenceDiagram
    participant T as Sepolia CAMP
    participant R as Lasna WalletGuardianReactive
    participant P as Sepolia Callback Proxy
    participant V as Sepolia GuardianVault
    participant S as 固定安全地址
    T-->>R: Transfer(from=监控钱包, to=陌生地址, amount>0)
    R->>R: 验证来源、去重、扣减观察额度
    R->>P: SYSTEM.requestCallbackV_1_0
    P->>V: protect(注入 Reactive 地址, 源事件标识)
    V->>V: 双重鉴权、去重并记录 Alert
    V->>S: 转移 min(金库余额, transferCap)
    V->>V: 记录 ProtectionResult
```

## 配置与范围

- 源链与目标链均为 Sepolia（11155111），Reactive 侧为 Lasna（5318007）。
- 可复用 CAMP 测试代币 `0x4d770c64d73fc6c9d2b3615b7bdc6e3d03e28759`。
- 监控钱包 `0x6b0c7846751c79f4a921e7b619eeb4f058714c1f`；可信地址可设为该钱包自身，用自转账验证过滤。
- 用户指定安全地址为 `0xd80f0034f24e714fe24498def21e93af5127d4b0`。金库只转移配置的测试代币，不能由回调更改安全地址。本轮计划预存和最多保护 10 CAMP，陌生转账触发金额为 1 CAMP。
- 金库同时承担回调合约角色，预存 CAMP 即表示该金库范围内的测试保护授权，不需要对个人钱包做无限授权。ETH 余额只支付回调费用。
- 部署 Reactive 时暂不订阅，配置金库地址时一次性激活，额度最多 10 条观察。本次验证设置为 1。每条合法、未处理的正金额匹配事件（包括可信转账）消耗一次额度；零金额事件在扣减前忽略，不请求回调；耗尽退订，owner 可提前暂停。无关、重复投递或格式错误的调用不算额度；执行费用仍须单独监控。
- 金库最多成功保护一次，转移金额不超过 transferCap；成功后停用保护，后续告警不能继续转移新存入的资产。owner 可提前关闭保护。

## 三项基本保护

| 保护 | 实现 | Foundry 验证 |
| --- | --- | --- |
| 防误触发 | Reactive 只处理指定链、代币、监控钱包的合法正金额 Transfer；可信地址和自身地址不触发回调。`onlySystem` 限制事件入口，金库验证回调代理与 Reactive 身份，owner 可以提前暂停保护。 | `testTrustedAndSelfDoNotRequestCallbacksButConsumeQuota`、`testZeroAmountDoesNotConsumeQuotaOrBlockLaterTransfer`、`testUnrelatedAndMalformedLogsIgnored`、`testRejectsForgedReactAndCallbacks`、`testOwnerCanPauseProtectionBeforeCallback` |
| 防重复 | 两端分别以 `keccak256(abi.encode(chainId, txHash, logIndex))` 标识事件，Reactive 不重复扣额度或要求回调，金库不重复记录同一告警；同一交易内不同日志仍能独立处理。 | `testDuplicateAndSameTransactionDifferentLog`、`testSuccessfulProtectionCannotDrainNewFunds`、`testEmptyVaultRecordsAlertThenOwnerRetries` |
| 金额上限 | 自动保护单次转移 `min(金库 CAMP 余额, transferCap)`，本次 cap 为 10 CAMP；成功后 `armed=false`，因此整个金库生命周期内的自动保护累计金额也最多 10 CAMP。 | `testEndToEndPayloadAndProtection`、`testProtectionBelowCapStillStopsAfterOneSuccess`、`testSuccessfulProtectionCannotDrainNewFunds` |

另有独立的观察次数上限：最多配置 10 次有效正金额观察，V3 测试网配置为 1；用尽后退订。该上限不等同于执行费用上限。`recoverToSafe()` 是 owner 手动回收入口，每次同样最多转移 `transferCap`，但不计入自动保护的累计额度；它只能使用固定安全地址。上述累计限制专指自动化保护。

## 本地验证

使用 Foundry v1.9.0、Solidity 0.8.29。依赖为 reactive-lib-omni 的固定提交 `3ade0dcf1d27e67e5783ef807e73a1b9e0c0cce8`；本地 lib 不提交。

```sh
bash script/setup.sh
forge test -vv
FOUNDRY_PROFILE=fork forge test --fork-url https://ethereum-sepolia-rpc.publicnode.com --fork-block-number 12256831 -vv
```

最新本地验证：15 项测试全部通过（0 失败、0 跳过）。[测试代码](test/Guardian.t.sol) · [forge test --summary 输出](test-output.txt) · [JSON 结果](test-results.json)。测试使用本地 mock 系统、回调代理身份及测试代币；真实测试网链路见上方 V3 部署记录。本轮增强的是测试覆盖和说明，未修改已部署的 Solidity 合约。

## 钱包部署顺序

全部使用浏览器钱包，由用户核对并签名，不在仓库保存私钥：

1. Lasna 部署 WalletGuardianReactive(token, watched, trusted)，充值执行资金。
2. Sepolia 部署 GuardianVault(proxy, reactive, token, safe, transferCap)，充值回调资金。Sepolia proxy 沿用已验证的 `0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4`，部署前再次核对。
3. Sepolia 转入少量 CAMP 至金库。
4. Lasna 所有者调用 configureAndStart(vault, 1)。
5. Sepolia 监控钱包先向陌生地址转出 0 CAMP，验证观察额度不变；随后向测试陌生地址转出 1 CAMP，验证三段交易及金库资产变化。

## 失败处理与边界

普通钱包不能直接调用 protect；回调同时验证代理和 Reactive 身份。空余额、余额读取失败或 transfer 失败在目标链记录失败结果，正常的转移失败不会抹去 Alert。通过独立调用帧回滚“已转账但返回 false”的测试代币行为。只支持本次配置的标准测试代币，不保证任意代币兼容。

owner 可对已记录的失败事件调用 retry(eventId)，只能转往原安全地址且成功一次。网络投递失败、欠款或整笔回调 OOG 时，链上告警本身也可能没有落地，应按三段交易排查，不能视为已完成保护；不假定网络自动重试。

**费用耗尽与恢复**：分别检查 Lasna Reactive 合约及 Sepolia 回调金库的 balance、reserves、debt。费用未能结清并产生欠款后，Reactive 系统或目标链回调代理会暂停对应执行。根据 [Omni Economy 文档](https://dev.reactive.network/economy)，在 Lasna 向系统合约的 `depositTo(reactiveAddress)` 存入 lREACT，在 Sepolia 向回调代理的 `depositTo(vaultAddress)` 存入 ETH；充值先清偿欠款，余额转为费用 reserves。单纯向欠款合约转账不保证恢复。清除欠款只能解除费用导致的停用，不会重新激活已经退订的观察或已经解除武装的金库；当前 Demo 采用一次性订阅和一次性保护，下一轮需按部署流程重新配置新实例。此次没有在新测试网重复验证欠款恢复。

**目标链失败**：若金库已记录 Alert 但转账失败，先检查 `ProtectionResult` 和金库余额，修正原因后由 owner 调用 `retry(eventId)`；若回调代理投递失败且没有 Alert，应先检查回调代理日志、费用和 gas，不对不存在的事件调用 retry。确认保护未执行后，可由 owner 通过 `recoverToSafe()` 手动回收预存测试资产，且不会改变安全地址。人工回收应单独记录，不能作为自动化链路成功的证明。对照 [Omni Callback Contracts](https://dev.reactive.network/callback-contracts) 和 [Economy](https://dev.reactive.network/economy)。

本 Demo 是事后响应，不能追回触发交易中已转走的资产，也不保证抢在攻击者后续交易前。Alert 是链上告警，不等于站外推送。零金额事件虽不再消耗观察额度，仍会匹配订阅并触发有费用的 `react()`；大量此类事件仍可能耗尽执行资金或造成欠款。额度不是严格的总费用上限。

## 大量事件时的处理边界

标准 ERC-20 `Transfer(address indexed from, address indexed to, uint256 value)` 的金额在非索引 `data` 中。本合约的订阅已经按源链、代币、事件签名和监控钱包 `from` 收窄，但 Reactive 的订阅条件只能按这些字段匹配，不能在触发 `react()` 前比较 `value > 0`。因此 `react()` 内尽早返回能保住观察额度和避免回调，不能免掉本次执行费。实测一个零金额事件消耗 0.0112999 lREACT；费用取决于当时 gas 价格、系统系数、执行 gas 和固定附加 gas，不能把该实测值当作永久单价。

当前部署用 `limit=1` 在首个正金额事件后立即退订，缩短了订阅持续时间；它无法防止正金额事件出现前的大量零金额通知。若要长期运行，应先确定可承受的费用预算，监测执行余额、reserves 和 debt，并在异常事件速率下主动暂停；这需要链外监控或其他运维机制。也可以在 `react()` 中另设一个零金额通知上限，到达后退订，但会牺牲后续真正转账的覆盖率，且上限内每次通知仍需付费。若改用只在正金额转账后发出专用事件的源合约，可在订阅前过滤金额，但只能覆盖通过该源合约的行为，不能再声称监控任意直接 ERC-20 转账。本次没有把这些未验证方案写成已部署功能。

## 官方资料

- https://dev.reactive.network/reactive-contracts
- https://dev.reactive.network/callback-contracts
- https://dev.reactive.network/economy
