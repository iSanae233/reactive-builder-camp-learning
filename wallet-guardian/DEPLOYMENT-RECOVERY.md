# Sepolia / Lasna 授权代币恢复：本次部署准备

状态：**prepared，尚未签名部署**。只读 RPC 检查、构造部署模拟和本地合约测试均已完成；这些不是链上部署证据。完整公开参数及模拟结果保存在 [recovery-testnet-run.json](recovery-testnet-run.json)。

- 热钱包：`0x6b0c7846751c79f4a921e7b619eeb4f058714c1f`。
- Sepolia CAMP：`0x4d770c64d73fc6c9d2b3615b7bdc6e3d03e28759`，18 decimals。
- 固定冷钱包：`0xd80f0034f24e714fe24498def21e93af5127d4b0`。
- 转出及授权阈值各 1 CAMP，strict spender 开启；两组额外可信名单为空。Guardian 自身授权和固定冷钱包转账仍按合约规则豁免。
- 恢复上限 5 CAMP，有效期至 2026-12-06 19:34:13（UTC+8），计划启动观察次数 1。
- 固定恢复范围为 `min(余额, allowance, 5 CAMP)`；当前测试钱包的 CAMP 余额大于 5，因此本次验证只证明有限额度恢复，不能声称全部余额已经转走。

## 已验证的准备

在 2026-12-05 的只读检查中，钱包约有 0.08495 Sepolia ETH、0.67271 lREACT，source nonce=32、Lasna nonce=19，均与 pending nonce 相同。所有数字都是当时快照，签名前需再次核对钱包。

- Lasna 引擎：预存 0.15 lREACT，RPC 估算部署 gas 1,745,199，所用 gasPrice 112 gwei，估算 gas 加预存约 0.345462288 lREACT。
- Sepolia Guardian：预存 0.02 Sepolia ETH，RPC 估算 gas 12,471,565，按当时 gasPrice 计算加预存约 0.0200066 ETH；gasPrice 会变化，最终以钱包为准。
- Lasna 的 4,000,000 gas 创建模拟返回了匹配的运行时代码。Sepolia 的 4,000,000 gas 预算不足，已保留该失败记录；后续 16,000,000 gas 创建模拟已成功返回匹配的 Guardian 运行时代码，并包含预期的不可变 policy hash。两次结果都保留，不把较小预算失败当成部署成功。
- 两者没有触碰代币 allowance。只有后续的有限 approve 才会给予指定 Guardian 代币支出权限。

## 签名顺序

在 Personal 的 Protection 中选择 **Camp recovery · CAMP**，实例以 `f5ccb218` 开头。先连接热钱包并切换 Lasna，再审阅第一步部署。每笔交易请求返回后先核验原收据，再继续；不要因为页面等待就重复发送。

1. Lasna（5318007）部署引擎，预存 0.15 lREACT。
2. Sepolia（11155111）部署 Guardian，固定真实引擎地址、同一策略及冷钱包，预存 0.02 ETH。
3. Lasna 一次性绑定 Guardian。
4. Sepolia 对 Guardian 有限授权 5 CAMP。
5. Sepolia owner 调用 arm()。
6. Lasna start(1)，这里只启用一次正金额观察。页面默认 quota 为 5，签名本次启动前应调整成 1。

计划用一次 **向热钱包自身 approve 2 CAMP** 的交易验证 Approval 高风险分支，不把测试代币发送给不可控地址；这是可控触发样例，不代表自身 spender 具有恶意。成功回调后核对 Guardian 的恢复结果、两边代币余额变化及 allowance，再撤销这笔 self allowance。尚未请求该触发交易或任何代币授权签名。

实际部署后必须记录真实地址、部署和绑定收据、源事件 → react() → 回调三段证据。预测地址与其他链上的历史合约地址可能相同，不能混用网络。

本次没有自动启动安全扫描。本地 12 项新恢复合约测试和整套 126 项 Node 测试通过；真实链路仍待签名后核验。

### Dec 5 deployment fee investigation

Lasna engine deployment receipt `0xf8840357313952c3efe714a0c739517f4f39e5fdf16659a5c2de67a24455e165` succeeded at `0xdcde7028c098e85ad825af11cb9080f34097655d`; runtime and fixed configuration were verified. It is unbound and inactive.

Sepolia Guardian creation was re-estimated at 12,471,565 gas. A 4,000,000 gas simulation failed during code storage. The frontend previously omitted the estimated gas budget from `eth_sendTransaction`. It now includes a reviewed gas limit with 20% headroom (14,965,878 for this deployment), rechecks the estimate before sending, and refuses increases beyond the reviewed limit. Public RPC `eth_call` with this exact budget returned the pinned 7,265-byte runtime. This establishes a valid simulated deployment; it does not establish that OKX's separate fee service will accept the request. The original wallet failure remains unconfirmed until an actual wallet retry.

Regression: missing gas budget reproduced by a failing test before the fix; all 127 Node tests pass after the fix. Guardian deployment still requires the user's wallet confirmation. Do not redeploy the already-confirmed Lasna engine.

### Real testnet recovery verified

The signed self-approval of 2 CAMP exceeded the fixed 1 CAMP risk threshold:

- Sepolia trigger: https://sepolia.etherscan.io/tx/0x76bf8a285e79e7cf5614d127cb378ac97940cb833767fbc4221c0b8f653f0d73
- Lasna reaction: https://lasna.reactscan.net/tx/0xd0c51fbae4a30f798862def96ccbe5da960253b22415dee9059961b06680616f
- Sepolia recovery: https://sepolia.etherscan.io/tx/0xbf2ee00dada7db1ee203b9dde7f721f78b7818dd61eba03d0ae1dfbde05638bb

The risk observation, accepted source reference and successful recovery share event ID `0x76d39b81b4912b2d0ad1e59aeb5b64d80a184592bcbde4b43926ae3c8a0adcfe`. Cold Wallet CAMP increased from 22 to 27. Guardian protectedAmount=5 CAMP, recovered=true, armed=false, remaining allowance=0. Lasna active=false, remaining=0, cleanupPending=false; both contracts debt=0. This proves bounded ERC-20 recovery for this configured test case. Cleanup of the separate 2 CAMP self-allowance requires one final owner transaction.
