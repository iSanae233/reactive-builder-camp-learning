# Wallet Guardian：Reactive 驱动的钱包风险告警与应急恢复

本项目属于 Track 2 个人自动化。以 Reactive Omni 为链上风险判断引擎，为个人钱包的 ERC-20 异常转账和合约授权提供可配置、可核验的告警。新增的测试网自动恢复由用户先向 Guardian 授予有限 ERC-20 额度并主动启用；Reactive 判断规则命中后请求回调，将热钱包中额度范围内的剩余代币转到固定冷钱包，无需预存代币进金库。只读观察器仍不持有资产权限；历史 V3 独立测试金库与新恢复路径分开。

[DoraHacks 填写材料](submission/DORAHACKS.md) · [V2 视频与上传文案](submission/VIDEO-V2.md) · [安全扫描与修复说明](SECURITY-REVIEW.md) · [参赛交付索引](SUBMISSION.md) · [Reactive-first 产品架构与正式版设计方向](PRODUCT-DIRECTION.md) · [授权代币自动恢复：配置、验证与故障处理](APPROVED-RECOVERY.md) · [Protection 向导、应急与版本替换](RECOVERY-WORKFLOW.md)

## 当前代码：双预算引擎 V2

新部署默认采用 [V2 双预算引擎](DESIGN-V2.md)：风险次数与总事件预算分开，正常和零金额事件不消耗风险次数，但有效零金额事件计入总预算，避免绕过事件处理上限。当前 **64 项 Foundry、135 项 Node 测试通过**。V2 已在 Lasna 真实部署，并验证零金额、正常事件、实际恢复和总预算自动退订；下方是 V2 独立交易证据。

## 已验证的主线：授权代币自动恢复

2026-12-05 使用 **V2 双预算引擎**跑通 Sepolia Approval → Lasna 风险判断 → Sepolia Guardian 自动划转。有限授权上限 5 CAMP，2 CAMP 测试自授权超过 1 CAMP 阈值后，实际恢复 5 CAMP，冷钱包 **27 → 32 CAMP**。

| 环节 | 已确认交易 |
| --- | --- |
| 源事件 | [Sepolia 2 CAMP 自授权](https://sepolia.etherscan.io/tx/0xeb86619338129e2d9a774f42d75db6c1d99dd3f75ee799db38a79076e61ef1fc) |
| Reactive 判断 | [Lasna react() 与回调请求](https://lasna.reactscan.net/tx/0x06ebace315af342ecfc9a869b68d2f081e1130e7186f49334525a30771217e0d) |
| 目标动作 | [Sepolia 恢复 5 CAMP](https://sepolia.etherscan.io/tx/0xd6ac2e6b353fe798fb3fb87f390964a21dc68af25051ec5d951d665dc15ab162) |
| 测试清理 | [approve(self, 0)](https://sepolia.etherscan.io/tx/0x812f012ddfd11d9b1819d97cf472423a8eb3e396b3c1aced237628fd7c2eaa22) |

- [Lasna V2 引擎](https://lasna.reactscan.net/address/0x0e731c6f4c0077b19f2d810af2ca2558de1a9fe3) / [Sepolia Guardian](https://sepolia.etherscan.io/address/0x17cd176e6b2399ad205c0e88e105f8f6a4b7abc4)：回执、固定规则和运行时代码均已核验。
- `startWithBudget(2,3)` 后，0 CAMP 和 1 CAMP 自转账均保留风险次数、各扣总预算 1；风险事件使总预算归零并退订，仍剩 1 次风险额度。
- Guardian recovered=true、armed=false、allowance=0；Lasna active=false、remaining=1、eventsRemaining=0、cleanupPending=false，两侧 debt=0，self allowance=0。**本实例已完成一次保护，不再持续保护新事件。**
- 本次源链到恢复区块时间差 **12 秒**；这是单次观测，不保证延迟或交易优先级。
- 固定 ERC-20、固定冷钱包、有限额度、有效期和一次恢复；原生 ETH / EIP-7702 仍为只读观察，未提供主网保护。
- [当前验证记录](recovery-testnet-run.json) · [V2 固定记录](recovery-testnet-run-v2.json) · [完整部署/预算回归](DEPLOYMENT-RECOVERY.md) · [V1 历史证据](recovery-testnet-run-v1.json)。
- [已上传视频](https://www.youtube.com/watch?v=7V5vTYFe0zc)录制于 V2 部署前，展示 V1 的 22 → 27 CAMP；当前 V2 证据独立更新，不能混用版本。

```mermaid
sequenceDiagram
    participant S as Sepolia ERC-20
    participant R as Reactive Lasna
    participant G as Sepolia Guardian
    participant C as 固定冷钱包
    S->>R: Approval(owner=热钱包, value=2 CAMP)
    R->>R: onlySystem + 来源校验 + 去重 + 阈值判断
    R->>G: requestCallbackV_1_0
    G->>G: 代理和发送者鉴权 + 授权/限额/有效期检查
    G->>C: transferFrom 热钱包 5 CAMP
    Note over R,G: 单次恢复完成，总事件预算耗尽并退订
```

## 历史演进与其他功能（2026-12-05）

V7 将 V3 的真实跨链测试网证据、V4 授权告警合约、V5 委托状态分类和 V6–V7 风险审核看板组织成一个可本地演示的项目。V3 的链上合约与资金保护行为保持不变；V4 已部署至 Lasna 并完成 Sepolia 授权事件验证。V5 的委托分类现已接入真实 Ethereum/Sepolia 账户代码快照；V7 Personal 支持真实 RPC 与测试网上的 Reactive 观察器。Demo 的样本和历史链上证据独立呈现。

| 版本 | 范围 | 验证方式 |
| --- | --- | --- |
| V3 | 陌生地址转账、固定测试金库、一次性资产保护 | 真实 Sepolia / Lasna / Sepolia 交易与既有 Foundry 测试 |
| V4 | 指定 ERC-20 Approval 风险告警，按额度及可信 spender 分类 | 真实 Sepolia → Lasna 五笔观测；本地 Foundry 测试 |
| V5 | EIP-7702 委托状态变化、清除、未知状态分类 | Ethereum/Sepolia 有界账户代码查询与本地快照，不是授权事件索引 |
| V6 | 风险队列、钱包筛选、告警详情、人工审核 | 本地 Web 看板与 Node 测试 |
| V7 | 个人多钱包、多代币、独立展示页、真实 RPC 和链上观察器 | 真实 Sepolia / Lasna 观察、浏览器交互和本地持久化 |
| 授权资产自动恢复（新增） | Sepolia 有限 approve → Lasna 规则判断 → Sepolia Guardian 划转到固定冷钱包 | 真实 Sepolia / Lasna / Sepolia 自动恢复 5 CAMP；Foundry、Node 和隔离浏览器验证 |
| V7 增强（Observer V2） | 可修订链上规则、版本化风险决策、费率与观察额度监控、浏览器告警和历史缓存 | 真实 Lasna 部署、在同一订阅内更新策略并验证不同决策和自动退订；Foundry 与前端 ABI 测试 |

### 新版 Demo 与本次测试网部署准备

Demo Protection 可切换七种保护状态，使用独立合成数据展示回调请求与实际恢复的差别、有限额度、到期、撤权、RPC 故障及替换阻断。真实测试网准备和后续交易记录由单独的 [recovery-testnet-run.json](recovery-testnet-run.json) 展示；已记录本次真实部署、成功恢复和授权清理，合成回放仍单独标识。[新版 Demo 说明](V7-DEMO.md)。

[只读部署准备脚本](script/prepare-recovery-testnet.mjs) 使用既有公开测试钱包及 CAMP，检查两条链的余额、nonce、代币与代理代码，并模拟部署。有限恢复上限 5 CAMP、24 小时有效期、观察次数计划为 1；每笔真实交易仍需用户确认。脚本不会发送交易，不能覆盖已记录的部署交易。

### 运行演示

在 `wallet-guardian/` 目录运行：

```sh
node script/serve-dashboard.mjs
```

打开独立展示页 `http://127.0.0.1:8765/dashboard/demo.html`。需要 Node.js 20.6+；无需连接钱包、私钥或额外前端依赖。默认仅绑定 127.0.0.1，且仅提供公开看板资源与演示证据，不提供项目目录列表、通知配置或本地状态。看板中的 V3、V4、V7 证据分别来自 `deployment-v3.json`、`v4-verification.json` 和 `observer-deployment.json`，风险队列中的 13 条观测是可重复运行的合成样例。选择 Personal wallet 或 Personal cold wallet，检查风险详情，点击 Acknowledge 确认已审阅，或点击 Flag for follow-up 标记待后续处理。操作会产生本地记录，不发送交易。Reset demo 会恢复初始状态，不影响个人实测资料。

**两个独立页面，无模式切换控件。** 活动展示请访问 `http://127.0.0.1:8765/dashboard/demo.html`；日常用户请访问 `http://127.0.0.1:8765/dashboard/`，首次进入为空白工作区（已有本地记录则恢复）。Demo 不读取个人浏览器数据，Personal 不载入样例或历史测试网证据。

Demo 和 Personal 采用统一的七个独立视图（Overview / Wallets / Activity / Permissions / Protection / Alerts / Settings），各自共享本页面的钱包选择与观测记录，不共享 Demo 与 Personal 数据。Personal 的 Protection 汇集规则及测试网 Reactive 观察器；Settings 切换 Dev Testing；Activity 默认展示全部近期观测，Alerts 默认筛选需要关注的风险。Demo 的 Protection 展示历史测试网证据，Permissions 展示授权案例与 V4 实测证据，Alerts 展示模拟审阅及通知 dry-run，Settings 说明演示隔离。旧页面分区链接仍可定位对应视图。

Wallets 将新的监控配置限定为 Hot Wallet（按网络和资产定义告警规则）。Cold Wallet / CEX Deposit 作为独立的 Recovery destinations 地址簿，记录名称、网络、地址及类型，不要求给冷钱包配置监控策略。仅保存地址不产生权限；用户单独启用自动恢复时，同链 Cold Wallet 地址才进入不可变恢复策略及交易审阅，CEX 联系地址暂不支持自动恢复。需由用户自行确认地址、网络及资产兼容性。已有冷钱包监控记录作为 legacy 配置保留，不自动删除或修改原有订阅。Protection 中每个 hot-wallet 资产配置可选择同一网络、不同地址的恢复偏好；Alerts 的 Reactive incident center 展示缓存已确认 High 决策、规则修订号、当前保护状态及恢复偏好。Emergency recovery 提供用户主动查询单一选中资产的当前源链余额（ERC-20 balanceOf 或原生 ETH 余额、固定区块），标明快照及查询失败。本地确认、余额检查或跟进不会生成交易。需要自动恢复时，另行使用 Automatic recovery to Cold Wallet：部署、有限 approve、arm 和 start 均须事先逐笔签名；之后符合固定规则的回调可自动划转授权范围内的剩余代币，不要求事故发生后再次签名。Guarded Vault 仅保留为可选实验。

- Demo：高亮真实 V2 策略修订前后对照、费用场景及独立通知 dry-run；合成风险样例和 V3/V4/V7 历史证据明确分离，刷新后重置演示审核。
- Personal：通过 Network 下拉框选择 Ethereum、Arbitrum、Base、OP Mainnet、BNB Smart Chain、Polygon、Avalanche 等预设网络，自动填入 Chain ID。默认 Production（仅主网）；开启 Dev Testing 后只可选择对应测试网，独立保存配置和记录，导出的规则标明环境。生产环境仅提供只读功能；测试环境的 Protection 提供明确分步确认的部署及授权入口。
- 添加公开钱包地址、名称和类型，选择当前网络的常见代币（如 WETH、WBTC、USDC、USDT、DAI）；自动填入合约地址并在内部使用正确的精度。选择 Custom token address 后可输入自定义地址及可选的自定义显示名称，保存时只读查询 decimals()；读取失败或精度不在 0–36 范围内则拒绝保存，不要求用户填写精度。支持独立的 ETH — Native Ether 选项：没有 ERC-20 合约地址、Approval 或 spender 额度配置。Ethereum、Arbitrum、Base、OP Mainnet 及相应 Sepolia 测试网可以选择原生 ETH；同一链和钱包可同时添加原生 ETH 与多个不同 ERC-20 配置（每种资产独立策略）。旧浏览器配置 ID 兼容，历史记录不迁移丢失。
- 可信收款地址和 spender 分别逐行显示，支持手工添加、移除，或导入 UTF-8 CSV 与 Excel XLSX（首张工作表）。文件应只有一列地址或含一个明确的 address 表头（也支持收款地址、授权地址等表头），其他列不参与导入。重复地址合并、非法行提示并跳过；每份文件最大 1 MB、最多 1,000 行/32 列、名单最多 200 个地址。导入只进入待保存草稿；需用户核对并保存。文件在本地 Web Worker 解析，不上传。
- Automatic chain sync 对新配置默认开启（用户可在保存前取消）；保存、重新打开及工作区打开期间分批自动查询最近 256 个区块（排除最近 12 块），按钱包和 token 过滤 Transfer / Approval 日志，按链、交易哈希和日志索引去重，保存结果并分类。原生 ETH 使用不同的读取路径：通过同一公共 RPC 查询最近 6 个区块（同样排除最近 12 块），仅保留已配置钱包发出的正金额、指定收款地址且收据成功的顶层交易；按交易哈希区分原生交易与 ERC-20 日志，不接触资产权限。也支持 Sync chain records 手动刷新；Manual observation 是可选备份。读取 RPC 会向供应商发送公开钱包和代币地址，不传私钥或签名。链上部署策略和可信名单本身属于公开链上数据，请勿把敏感身份信息写入策略。
- Personal 的 Contract approval risk 独立统计近期已观测的授权事件、高风险、无限授权、零额度及待复核数量；可筛选 Approval，点 Check current on-chain allowance 通过 ERC-20 allowance(owner, spender) 读取指定区块的当前额度，单独显示当前风险，不修改历史记录。Current allowance check 将最多 20 个已知或已观察到的 spender 一次读取到同一源链区块；失败显示 Unavailable，未知 spender 无法枚举。历史事件不等同于当前授权权限。
- 保存后显示 Monitoring permissions，明确只读观察与 Reactive 事件订阅不需要给合约授予 token spending allowance。可在 Dev Testing 关联只读观察器；另行选择自动恢复时才请求有限 token allowance。自动恢复不具备撤销其他 spender 授权的权限；部署和执行费用需另行确认。
- 配置、观测及处理记录使用按环境独立的 localStorage 键保存，刷新后恢复。现有 v1 旧配置按已知网络归入对应环境，默认不自动同步。用户自行控制公开地址的查询，清除浏览器网站数据或更换浏览器时不会自动带入已有记录。
- 同步仅覆盖预设 EVM 网络、指定 ERC-20 和有限区块窗口（未提供历史索引、持续后台监控、原生 ETH 内部转账、燃气费、合约创建、Permit2、未上链的签名或完整 EIP-7702 授权历史）；RPC 可能限流或不支持日志请求，页面保留既有记录并显示失败，不把读取错误当作没有风险。

![Production 界面](dashboard/personal-production-evidence.jpg)

![代币选择和地址名单输入](dashboard/token-form-evidence.jpg)

![原生 ETH 选择（开发测试环境）](dashboard/native-token-evidence.jpg)

![已导入的名单（合成测试地址）](dashboard/address-import-evidence.jpg)

![Dev Testing 界面（虚构测试配置）](dashboard/personal-development-evidence.jpg)

![当前链上授权读取（虚构地址、真实 Sepolia RPC）](dashboard/allowance-read-evidence.jpg)

![V7 Demo 总览](dashboard/demo-overview-evidence.png)

![V7 Demo Protection：真实策略修订证据](dashboard/demo-protection-evidence.png)

![个人告警确认及记录](dashboard/review-audit-evidence.jpg)

![V4 真实测试网告警证据](dashboard/v4-testnet-evidence.jpg)

### Reactive 的真实运行状态（Personal / Dev Testing）

在 Personal 中开启 Dev Testing、保存并选择 Sepolia ERC-20 配置后，使用 **Reactive observer · Lasna** 输入已经部署的观察器地址。Verify & link 只查询 Lasna RPC，不广播交易；校验运行时代码、系统服务提供方、源链、代币、钱包、阈值、陌生 spender 规则和可信名单。原观察器验证名单成员但无法排除额外名单条目；增强版 V2 还验证名单总数和策略修订号，确保完整名单匹配。链接保存在对应的浏览器开发测试配置中。

- **生命周期**：展示固定区块的 active、remaining、balance、reserves 和 debt，并区分欠款阻塞、停止、可见余额为空及正常启用标记。active 不等同于保证事件交付。费用恢复参见 [Reactive Economy](https://dev.reactive.network/economy)；暂停/重启须由观察器 owner 单独确认。
- **同步及告警**：读取最近 4,096 个 Lasna 区块，浏览器打开、启用 Automatic chain sync 时每分钟最多轮询 3 个已关联配置；其他配置轮换处理。首次建立基线不重复通知历史告警，之后新增且达到 12 个区块确认的 High 告警进入概览，可手动允许浏览器桌面通知。浏览器自身关闭时不会发送浏览器通知，后台浏览器也可能降低轮询频率；独立 Telegram worker 可在常开主机继续读取及通知。
- **本地历史**：每个观察器最多缓存 100 条较新的已确认链上记录，整个工作区最多 600 条、60 个观察器关联记录，旧缓存达到上限会提示截断。同步窗口重叠时核对并替换相应区间，检测同步断档并提示；12 个区块确认不是不可逆最终性。可按记录本地确认或标记跟进，并导出本地历史 JSON，不改变原链上分类。取消关联仅影响本地页面，不退订链上观察器。
- **风险视图**：实际的 ERC-20 源链交易、Lasna 风险决策、观测额度、操作状态单独展示，不把本地分类冒充链上决策。RPC 失败时保留已保存记录并明确标注不可用。
- 当前仅接入 Sepolia ERC-20 观察器；主网 Personal 只支持公共 RPC 的只读查询，不自动部署、不请求 ERC-20 allowance、不执行资金转移或撤销。不是永久链上索引或专业托管后台告警服务；独立通知 worker 需用户另行运行。

真实 Lasna 只读验证：[原统一观察器](https://lasna.reactscan.net/address/0x957a53c25752cba2a3c84072a5b1c9f1ddd23baa)，区块 9996624：active=true、remaining=3、balance=0.1165549 lREACT、reserves=0、debt=0；两条真实记录在浏览器中保存，重新载入后恢复。Sepolia 区块 12274629 的当前 CAMP allowance 查询为 0；区块 12274624 未观察到账户委托代码。见 [原部署记录](observer-deployment.json)。这些是固定区块快照，不保证后续状态不变。

### Protection 工作流完善（本地验证）

Protection 已改为六步部署向导，提供用户主动连接 / 切网、分步审阅与收据确认、两端费用和保护范围状态、固定策略与本地草稿对照、确认后的执行记录、受控重试、执行资金补充及独立应急区。部署历史持久化保存，可导出 / 导入；新草稿不会覆盖旧地址。页面在新实例授权 / 激活前检查旧 Guardian 已关闭且 allowance 为零。Sepolia 关闭与撤权不依赖 Lasna RPC，Lasna 暂停不依赖 Sepolia。两个合约和部署字节码保持不变，不提供代理升级。

验证：当前完整回归 64 项 Foundry、135 项 Node；隔离浏览器模拟两轮设置与旧实例清理，完整说明见 [RECOVERY-WORKFLOW.md](RECOVERY-WORKFLOW.md)。新版真实部署与恢复已完成，见上方三段交易证据。

### 新增：将热钱包剩余授权代币转到固定冷钱包（本地验证）

在 Personal 开启 Dev Testing，选择 Sepolia ERC-20 热钱包，并保存同网络 Cold Wallet 恢复偏好后，Protection 显示 **Automatic recovery to Cold Wallet**。配置恢复总上限与有效期，再分别确认 Lasna 引擎部署、Sepolia Guardian 部署、绑定、有限 `approve`、`arm()`、`start(quota)` 六笔设置交易。页面在每次请求前重新核验两个合约的运行时代码、完整策略、owner 和回调路由；审阅只估算 gas，Confirm in wallet 才发送钱包请求。

```text
Sepolia 标准 ERC-20 Transfer / Approval（topic1 = 热钱包）
  → Lasna react() onlySystem：过滤、去重、规则判断、次数限制
  → requestCallbackV_1_0
  → Sepolia Guardian：校验代理及 Reactive 发送者、固定策略、激活区块和有效期
  → transferFrom(热钱包, 固定冷钱包, min(余额, 剩余 allowance, 固定上限))
```

这是从热钱包直接划转的路径。用户不需要把代币存进独立金库。一次成功后本实例不再恢复；可提前撤销 allowance 和永久关闭 Guardian。零金额不消耗观察额度，重复回调不能再次划转；有限额度并不保证搬走全部余额，原生 ETH 也不支持这一 approve 路径。

- 合约：[AllowanceGuardian.sol](src/AllowanceGuardian.sol)、[AllowanceGuardianReactive.sol](src/AllowanceGuardianReactive.sol)、[RecoveryPolicy.sol](src/RecoveryPolicy.sol)。
- [本地 Foundry 回归](forge-test-approved-recovery.txt)：**58 项通过**，包括新增 12 项；验证 20 个测试代币在正常转出 1、异常转出 2 后，剩余 17 直接进入冷钱包，以及认证、撤销、上限、重放、到期、关闭及转账失败回滚。
- [Node 回归](dashboard/test-output.txt)：**135 项通过**；[新增前端测试](dashboard/allowance-recovery.test.mjs)覆盖 ABI、固定地址、有限授权、网络/账户变化及签名顺序。隔离 Chrome 中用合成地址和模拟钱包/RPC 验证六步流程、结果读取及移动端布局，未发送真实交易。
- **新版合约已在真实 Sepolia / Lasna 完成端到端恢复及清理。** 历史 V2/V3 证据单独保留；主网交付仍需独立人工安全审查。Telegram worker 已增加恢复引擎只读适配，本次仅 dry-run，未绑定真实 Bot。
- 详细安装顺序、故障处理、费用范围与能力限制见 [APPROVED-RECOVERY.md](APPROVED-RECOVERY.md)。

### 新增：Lasna 直接部署与独立测试金库保护性锁定（本地验证）

Protection 的 **Deploy Reactive monitoring** 支持两种模式，默认采用 V2 风险告警；Guarded Vault 仅为独立实验：既有 ConfigurableWalletRiskObserver（V2 风险告警）和新的 GuardedWalletRiskObserver（自动保护性锁定）。后者仅允许在 Lasna 部署，部署者必须与监控的 Sepolia hot wallet 不同；构造时建立固定 owner 的独立 GuardedTestVault。每次符合既有风险策略的 High 决策会自动将 vaultLocked 置为 true，阻止独立测试金库的存取；普通风险观察不改变锁定状态。锁定不会在退订、停止或重启时自动清除，仅由独立 owner 明确解除。观察器、其费用余额和测试金库余额是三个不同概念。

- 监控 ERC-20 仍采用标准 Transfer / Approval 日志，不要求任何代币授权、不调用 transferFrom，不读取或划转 hot wallet 的既有资产；Cold Wallet / CEX Deposit 地址不参与交易和订阅。测试金库仅托管用户另行手动充值的少量 Lasna 原生 lREACT 测试币，不是 Hot Wallet EOA 的保险或可自动恢复的真实资产。
- 在 Dev Testing 中选择 Sepolia ERC-20 配置，前往 Protection；钱包手动切换 Lasna，选择保护类型、执行预存与观测上限，Review with wallet 只连接并估算 gas。Deploy with wallet 才请求用户签名；确认收据、运行时代码、owner、策略与独立金库关联后才保存对应地址。Start with wallet 是另一笔明确确认的交易。
- 隔离测试金库建立后默认为空。Deposit / Withdraw to fixed owner / Release hold 分别是用户独立确认的 Lasna 测试网 owner 操作，不由告警自动触发。预存观察器执行费用不会向金库充值。每笔请求之后先核对收据，再继续操作。
- 自动锁定依赖成功的 Reactive react() 执行：欠款、订阅停止、额度耗尽、RPC 可用性及链上事件交付会影响状态判断；不存在事前拦截、抢跑或强制划转能力。独立 owner 凭据被泄露时不提供保护。
- 验证：本地 Foundry 46 项（其中 guarded 6 项）全部通过，Node.js 90 项通过；独立 Chrome 使用合成钱包和模拟 RPC 验证了预审不签名、单独部署/启动/充值请求、收据核对和锁定 UI。**该历史 Guarded Vault 分支未完成真实部署验证。** 新版授权资产恢复的真实证据见本页开头，二者不能混用。

[新增合约回归输出](forge-test-guarded-observer.txt) · [Node 测试输出](dashboard/test-output.txt)

[Guarded Vault 人工部署前审查](GUARDED-REVIEW.md)：修复系统退订失败时保护性锁定回滚的可靠性问题，支持清理状态检查和 owner 重试。

#### Reactive 在线状态、链上规则修订与保护证据

- **Protection status** 显示最新验证区块、测试金库资金范围、当前保护锁定状态和观察器运行状态。欠款、停止、未充值、执行容量有限及快照过期均独立标识；即使订阅停止，已存在的保护锁定仍可保持。快照超过 3 分钟提示刷新，费用场景超过 2 分钟不用于 readiness 估计；不是未来交付保证。
- **Review & update on-chain** 在同一已验证 V2/guarded 观察器上通过独立 owner 钱包更新金额及可信地址规则。先核对 Lasna、旧规则和当前 revision，再确认一次更新；本地规则在原始交易收据、同一合约 runtime、owner、完整新策略与下一 revision 一致后才保存，保留订阅地址和历史链上决策。待确认记录在当前浏览器标签页 sessionStorage 中保存，刷新可继续核对；若收据确认而状态不一致，可在确认已完成的收据后人工对账，不自动重发。更新后须重新导出 Telegram 配置。
- **Owner operations** 支持用户独立签名启动或暂停订阅。暂停不改变已有金库锁定，不自动解除风险告警，也不移动资产。所有操作均限制在 Lasna，真实钱包仍须人工核对。
- **Protective hold evidence** 从同一 Lasna 区块范围读取 VaultHoldApplied / VaultHoldReleased。应用锁定的日志必须与同一交易、事件 ID 和规则 revision 的 High RiskObserved 对应；显示源链和 Reactive 交易链接，标注确认深度。当前锁定状态独立从合约读取，查询窗口外的历史不冒充已证实事件。
- 独立 Telegram worker 新增测试金库锁定状态快照通知，并为 12 块确认的匹配 High 记录补充锁定证据。初次读取已锁定状态也会发出状态提示；当前状态快照与已确认事件明确区分。不含私钥、不接收控制命令、无自动资产操作。
- 本次增强交互以隔离 Chrome 的模拟钱包和 RPC 回执验证：新规则修订、刷新后待确认恢复、暂停后保持锁定、锁定证据关联。保留真实 V2 历史证据；新增 Guarded Vault 版本仍待真实 Lasna 部署及端到端确认。


### 运行费用、部署计划与独立 Telegram 告警（增强版）

- **Execution budget**：只读查询 Lasna 系统合约三项实时费用参数（`_gasPriceCoeffPer1000`、`_extraGas`、`_maxChargeGas`）及 gas 价格，按用户选择的 react() gas 假设计算单次费用场景、可见资金预计支持的执行次数、活动额度覆盖率与资金缺口。费用公式依 [Omni Economy](https://dev.reactive.network/economy)；`_maxChargeGas` 是结算 gas 上限而非费率乘数。未来实际费用不可保证，余额变化也不自动等同于某次 react() 实际收费。
- **Prepare a new observer / Owner operations**：从用户配置导出 V2 构造和规则更新参数、启动额度、费用预算场景；已关联且状态匹配时可以下载 start/pause 审阅计划。启动计划要求观察器不处于 active 且不存在 debt，可见资金不为零。页面仍可导出离线计划，也可在 Dev Testing 中通过用户独立确认的钱包请求部署、启动及操作隔离测试金库。主网仅只读，不发起签名。
- **Telegram alerts**：Personal 可导出最多 10 个已关联 Lasna 观察器的公有配置，选择轮询间隔、低额度以及低资金提醒，并选择是否通知历史 High。独立 Node.js worker 在用户自己的常开主机读取已验证的 Reactive 观察器、等待 12 块确认、持久化游标和待发送队列；发送仅在用户提供私聊 Bot 凭据并显式启用 `--send` 时发生。不开启页面也能接收通知，但必须保持 worker 与网络在线。
- Telegram 凭据不会进入页面、策略导出、Git 或终端日志。通知服务不持有钱包私钥，不接收控制指令、不操作资产。

配置和启动指南：[NOTIFIER.md](NOTIFIER.md)；[真实 Lasna dry-run（不发送消息）](notifier-dry-run-evidence.txt)；[费用报价实测](dashboard/live-fee-quote-verification.json)；[隔离浏览器导出验证](dashboard/operational-ui-verification.json)。

### 可配置 Observer V2（规则在链上生效）

[ConfigurableWalletRiskObserver.sol](src/ConfigurableWalletRiskObserver.sol) 保留原观察器的精确订阅、onlySystem、事件身份去重、正金额 Transfer 及 Approval 风险判断、额度耗尽自动退订等能力。新增：

- owner 可通过 `updatePolicy` 原子更新转出阈值、授权阈值、陌生 spender 策略及两组名单，监听链/钱包/token 不可更改。不改变现有订阅和 remaining，不给予 ERC-20 花费权限。
- 每次成功更新使 `policyRevision` 增加，`PolicyUpdated` 记录新参数；V2 `RiskObserved` 日志包含执行时修订号。旧决策不因规则修改而重写；迟到的源事件以 Reactive 实际处理时的规则为准。
- 名单总数可读、成员可查，禁止重复和零地址，最多 32 个地址每组。Personal 支持两种运行时代码指纹；对 V2 校验完整名单及服务提供方。
- 本地 Edit saved policy 可修改草案。修改链上规则须合约 owner 另行确认链上更新，再重新 Verify & link。若本地阈值或名单改变，浏览器会在确认后解除旧关联并保留历史，旧链上订阅不受影响。本地来源记录按最新本地规则分类，已缓存的链上记录保留执行时的原始风险和修订号。

#### 标准 ERC-20 订阅范围

观察器使用 [ERC-20 标准](https://eips.ethereum.org/EIPS/eip-20) 的事件 ABI，不依赖 CAMP 特有的事件或方法。实际订阅与 [Reactive Omni 订阅模型](https://dev.reactive.network/reactive-contracts) 一致：

| 事件 | 源链 / 合约 | topic0 | topic1 | topic2 / topic3 |
| --- | --- | --- | --- | --- |
| Transfer | 配置的 Sepolia / ERC-20 地址 | `keccak256("Transfer(address,address,uint256)")` | 监控钱包（from） | REACTIVE_IGNORE |
| Approval | 配置的 Sepolia / ERC-20 地址 | `keccak256("Approval(address,address,uint256)")` | 监控钱包（owner） | REACTIVE_IGNORE |

金额在非索引 data 中，以 ERC-20 最小单位（uint256）进行判断。CAMP 是本项目的 ERC-20 测试代币，支持标准事件及基本接口；其他兼容 ERC-20（例如相应测试网的 WETH 或 USDC）使用同一事件 ABI，但各自需要配置实际 token 地址、精度和阈值。本次真实链路验证使用 CAMP，不宣称所有代币已逐一验证。标准 Approval 日志不代表当前剩余 allowance，原生 ETH、EIP-7702 等也不是标准 ERC-20 日志，仍需独立的只读数据来源。

#### V2 真实测试网验证（2026-12-05）

- [V2 观察器](https://lasna.reactscan.net/address/0x0d3187b79f3509e242f552541b58913cc99aff74) · [部署交易](https://lasna.reactscan.net/tx/0xf497dcc275edef04a8a58a15846ada7edad2cd81781287fb9b8053c4a5504dcd) · [启动 start(2)](https://lasna.reactscan.net/tx/0xa2e8f804ca49bd6172de675f5454e2f28cfe6161236f530569bbaf8d9c98a238)
- 源链为 Sepolia（11155111），两笔都是由用户签名发出的 1 CAMP 转账，收款人为自己控制的第二测试账户。观察器自身没有资产权限、回调或代币转移逻辑。

| 阶段 | 源链交易 | Reactive 交易 | 结果 |
| --- | --- | --- | --- |
| revision 1：可信收款方 | [Sepolia](https://sepolia.etherscan.io/tx/0x9da3558e74d9b33f16fa7681f9f4cd554c3def8041524aac74ce34e4146d59f6) | [Lasna](https://lasna.reactscan.net/tx/0x95278b853b94be87d34e253ee8f5ddb010105aee43138133311db02dd4f56a09) | Info · Known recipient；剩余 1 |
| owner 规则更新 | — | [Lasna](https://lasna.reactscan.net/tx/0xa44661e47ca48921c339880ea7dfec5763b3c0a5e1079ba97bd1317f66a24859) | 限额 1 → 0.5 CAMP，移除测试可信收款方；revision 2，仍处于 Active，剩余 1 |
| revision 2：同地址、同金额 | [Sepolia](https://sepolia.etherscan.io/tx/0xfff18be66dc9941af227801c1ea69d305cdabaa7c4a4de52857d338fd60ddcdc) | [Lasna](https://lasna.reactscan.net/tx/0xcd16dad425b2189e22087c3f4c986301f4589eb5d4f574c3ec9e24f1c5863587) | High · Transfer above limit；剩余 0，自动退订 |

最终在 Lasna 区块 9997858 读取到 active=false、remaining=0、balance=0.1138332 lREACT、reserves=0、debt=0；第二次 react() 成功收据包含 ObservationStopped 与两条系统退订记录。第一条告警保留 revision 1，第二条为 revision 2。观察器没有移动用户资金；两笔来源交易是用户自主确认的测试交易。

完整链上记录：[configurable-observer-deployment.json](configurable-observer-deployment.json)，另有 [真实读取器与缓存往返验证](dashboard/configurable-observer-read-verification.json)：读取区块 9997921，两个修订记录均达到 12 区块确认，High 的本地跟进状态经序列化和重新加载保留。另在隔离浏览器以真实公共 Lasna RPC 关联 V2、核验区块 9998076 的状态、两条告警和本地跟进标记刷新恢复；见 [浏览器验证记录](dashboard/enhanced-browser-verification.json)。第二笔原交易曾因 maxFeePerGas 低于当时 baseFee 而待确认，后续同 nonce 的替代交易成功；表格链接只使用实际确认的替代交易。

Personal 的 Account delegation state 使用 Ethereum 主网和 Sepolia 的 `eth_getCode` 查询当前账户状态，检测到 EIP-7702 样式委托代码或目标变化即供复核。开启自动同步时保存、重开及轮询过程中分批检查，按链/钱包去重，最多保存 20 条状态变化快照。首次出现的委托状态也会展示待复核；未上链签名、短暂变化、内部 ETH 转账仍不能保证覆盖。

### 风险模型和边界

- [ApprovalRiskObserver.sol](src/ApprovalRiskObserver.sol) 是独立的 Reactive Omni 合约：订阅指定链、指定代币及钱包的标准 `Approval` 日志，按观察到零额度、已知有限授权、陌生 spender、超过策略上限分类。它记录源交易哈希和日志索引，不请求资金转移回调；零额度表示观察到的权限状态，不一定来自用户主动撤销。配置的观察次数耗尽后退订，执行费用仍独立计量。
- [model.mjs](dashboard/model.mjs) 以账户代码状态样例区分 EIP-7702 委托、清除和非适用或未知状态。EIP-7702 不保证生成统一授权日志；签名未上链、短暂委托以及缺失的状态样例不能由这种分类程序完整观测。账户委托本身不等同于攻击。
- Demo 使用两类固定策略，冷钱包对委托变化采用更严格的判断。个人实测允许本地自定义 ERC-20 策略及保存告警处理标记；localStorage 不是身份认证、加密存储或不可篡改的审计系统。
- V4 合约已经完成真实测试网观测；看板以独立区域呈现已核验的历史告警，Demo 审核队列重放合成观察，Personal 队列分类有限窗口的 RPC 日志和可选手工记录，不提供持续后台采集。真实产品需要可靠数据源、签名前权限检查、持有人确认和独立安全评审。

### V7 验收材料

- [Foundry V7 测试代码](test/ApprovalRiskObserver.t.sol)；[V3 回归测试代码](test/Guardian.t.sol)
- [Forge 测试输出（24 项通过）](forge-test-v7.txt) · [看板风险模型测试代码](dashboard/model.test.mjs) · [个人模式测试代码](dashboard/personal.test.mjs) · [Node 测试输出（90 项通过）](dashboard/test-output.txt)
- [增强版 Foundry 验证（40 项通过）](forge-test-configurable-observer.txt) · [可配置合约测试](test/ConfigurableWalletRiskObserver.t.sol) · [编译产物与读取器集成测试](script/observer-build.test.mjs) · [缓存测试](dashboard/observer-archive.test.mjs)
- [V4 测试网验证记录](v4-verification.json)：五笔真实授权观测、自动退订、两笔测试额度清零及费用状态；另含一次 Sepolia 账户代码只读快照。
- [V3 链上时间戳记录](v3-block-timing.json)：三个区块报告的时间戳差分别为 1 秒、11 秒，总计 12 秒。2026-12-05 重新读取区块并确认三笔交易均包含在对应区块中；目标链收据此次未重新取得，其历史成功收据已在 V3 实验中验证。这是单次测试网区块时间差，不是实测网络内部延迟或服务保证。
- [黑客松演示与提交说明](V7-DEMO.md)

```sh
forge fmt --check
forge test --summary
forge build
node script/generate-observer-builds.mjs
node --test dashboard/*.test.mjs script/*.test.mjs notifier/*.test.mjs
```

V7 所有新增资产风险响应均为告警或模拟审核；资金保护仍限于已经验证的 V3 预存 CAMP 测试金库。

### 可配置守护策略与 Reactive 部署方向

- 默认 Personal 页面不预载任何虚构钱包或交易；Demo 提供 13 个固定样例，包含超过阈值的陌生转出、陌生 spender、无限授权和授权清零。
- 选择已保存的个人钱包后，可使用 Export alert policy (JSON) 导出核对用的只读策略草案（链、代币、钱包、decimal 精度、转出额度与授权额度上限及可信名单）。草案不包含私钥，不授权资产访问，也不会自动部署合约。
- 原观察器已在 Lasna 真实测试；增强版支持 owner 修订风险规则。链上记录结合浏览器轮询与可选通知，仍不等同于离线推送服务或所有授权机制。部署时应验证规则、来源、事件覆盖、执行预算及费用，先使用测试网。
- 现有 V3 测试金库属于独立的历史测试网演示，V4 Approval 观察器已经验证但不会移动资产。新的个人配置须单独部署或关联兼容观察器；只读模式不移动资产。新增自动恢复是另一组明确 opt-in 的合约，须先逐笔确认部署、有限授权与激活，之后才可按固定规则自动划转。

### 新版 Reactive WalletRiskObserver（只读告警）

[WalletRiskObserver.sol](src/WalletRiskObserver.sol) 将现有前端 ERC-20 风险判断合并到一个独立的 Reactive Omni 观察器。指定源链、ERC-20、监控钱包、两个金额上限和最多 32 个可信收款地址与 32 个可信 spender；配置部署后固定，观察额度可以由 owner 在暂停或耗尽后重新启动。只读记录 RiskObserved，包含种类、风险、原因、金额、sourceTxHash 和 logIndex。不会向监控 ERC-20 请求 approve，不请求 callback，不接触钱包资金。

- Transfer：零金额不消费观察额度；自己或可信收款方为 Info；陌生地址且金额严格超过限额为 High，否则为 Review。
- Approval：零额度为 Info，超过限额或无限额度为 High；陌生 spender 可按 strictSpender 为 Review 或 High；正常有限额度为 Info。
- 在 Lasna 启动两条只匹配目标 token 和钱包 topic1 的订阅，react() 使用 onlySystem；不相关日志、异常结构和重复引用不消费观察额度。正常 ERC-20 Approval(0) 仍占用额度，因为它是权限状态记录。达到上限自动取消两条订阅；需单独预算执行费。
- 原生 ETH 不产生标准 ERC-20 Transfer 日志，仍走 Personal 的直接 RPC 查询，不会冒充 Reactive 实时订阅。

#### 测试网部署准备

在 Personal 中启用 Dev Testing，选择 Ethereum Sepolia 的 ERC-20，保存规则后导出 alert-policy JSON。执行以下本地只读转换（不会连接钱包或广播交易）：

```sh
node script/prepare-observer.mjs /path/to/wallet-guardian-alert-policy.json 5 v2
```

也可在 Personal 的 Prepare a new observer 直接下载 V2 plan JSON。输出 Lasna（5318007）的构造参数、可供核对的策略更新参数及启动额度；拒绝生产配置、原生 ETH、非 Sepolia 及超限信任列表。部署前用本地 Foundry 验证，确保 sourceChain/地址、金额单位、名单、手续费及测试网一致；payable 构造函数允许预存 lREACT，出于费用控制在部署后由 owner 确认启动。该观察器依赖 Omni 新版的 SYSTEM.subscribe/unsubscribe、onlySystem，不使用 ReactVM 或旧式 Callback 事件。

- [本轮 Foundry 测试记录](forge-test-wallet-risk-observer.txt)：32 项通过，其中新观察器 8 项。使用 Foundry 1.7.1 + Solidity 0.8.29 本机 arm64 工具（本地 mock 合约，非链上测试）。
- [Lasna 部署只读模拟](observer-deployment-preflight.json)；[部署及订阅记录](observer-deployment.json)。部署与启动均已由用户签名并获得成功收据，合约地址 [0x957a…3baA](https://lasna.reactscan.net/address/0x957a53c25752CBA2a3c84072a5B1c9F1ddD23baA)，部署 [交易](https://lasna.reactscan.net/tx/0xb1cd592a5a1bb41b596e1b8cb8191ec74c6800de52a51d0c965280fe35b2aec9)，双订阅 [交易](https://lasna.reactscan.net/tx/0xdd7e101a58f40391494e3514ee7639ad37a70cc9bebc17dc376808f20498cd6a)。启动后 active=true、remaining=5。
- 实际 Sepolia → Lasna 交付验证：1 CAMP 自转账 [源交易](https://sepolia.etherscan.io/tx/0x6140af1fcf90a6ea03b5fce38307553bdbb8dd6e9886833a1a4501e9a95b9041) → [Lasna react()](https://lasna.reactscan.net/tx/0x6b9a3a9caf581a11b5b30f7bb0e0a6e02528d782973cbe5c2bfafdd20371f9a9)，记录 Info/KnownRecipient；零额度授权 [源交易](https://sepolia.etherscan.io/tx/0x1f88f258d1c103c2f9840c629774517b1c7770695ce2877c39fe8242bebc82cd) → [Lasna react()](https://lasna.reactscan.net/tx/0xc150fb66fc89ed97e4f0181eb832e38fcbc7536c2460f238223d1cc766761d3e)，记录 Info/ZeroAllowance。两笔源收据 status=1，源日志索引 336、133 与观察器记录一致。监控钱包 CAMP 余额未变，测试授权仍为零。
- 验证后 active=true、remaining=3、欠款为零、合约余额约 0.1165549 lREACT。两条订阅继续有效；高风险分支由本地合约测试覆盖，V4 已有历史高风险链上证据，不将其混为本次 V7 观察器的实网高风险验证。
- 参考：[Reactive Contracts](https://dev.reactive.network/reactive-contracts) 与 [Reactive Economy](https://dev.reactive.network/economy)。V3 的预存 CAMP 测试金库仍为独立历史演示。新增有限授权自动恢复采用独立合约与测试证据，当前限定 Sepolia / Lasna。

### Reactive 在项目中的作用

- V3：Reactive 订阅 Sepolia 指定测试代币、监控钱包的 Transfer 日志，在 Lasna 调用 `react()` 执行事件筛选和判断，并按条件调用 `requestCallbackV_1_0`。Sepolia 的回调代理随后调用预存测试金库。真实三段交易见下方部署记录。
- V4：Reactive 订阅指定 ERC-20 Approval 日志，在 Lasna 计算授权风险分类并记录源交易标识。五次真实观测用尽后退订；观察器只记录告警，不请求资金保护回调。
- V5–V7：EIP-7702 账户状态样例、个人风险看板和人工处理属于当前链外原型。Reactive Omni 的标准日志订阅不保证捕获协议层委托状态变化；Demo 展示已核验的 V3/V4 证据；Personal 支持直接 RPC 近期 ERC-20 与原生 ETH 查询，尚未接入实时 Reactive 订阅或推送服务。

Reactive 负责在源链事件发生后触发链上规则并支持跨链回调，减少自行搭建链上事件轮询与发送回调交易的工作；合约仍需付执行费用，目标链回调也需资金，且看板的站外通知和账户状态采集仍需要独立组件。

### 正式版的 Wallet profiles

Demo 保留固定钱包资料；Personal testing 已支持用户自行增加钱包名称、公开地址、链、监控代币及 ERC-20 风险策略，并在浏览器侧保存。地址、链 ID、金额和钱包配置经过校验，同一链上的重复钱包配置及事件引用被拒绝。添加监控地址本身不会授予资产转移或签名权限。Personal 已支持近期 ERC-20 日志同步及当前 allowance 查询；正式版仍需链上持续采集、身份认证与跨设备持久化。

### 本轮 Personal 链上读取验证

- [链上读取测试](dashboard/chain-reader.test.mjs)：模拟响应验证规范日志解析、环境/链 ID 校验、去重、指定区块的额度查询及存储隔离。
- 14 个预设 RPC 的 eth_chainId POST 均返回与配置一致的 ID（2026-12-05）；实际日志范围和 allowance 查询另用独立合成地址分别在 Ethereum Mainnet USDC 与 Ethereum Sepolia CAMP 验证，均成功返回，无日志事件且 allowance=0；不代表测试了全部网络的 eth_getLogs 或每个代币的实现。
- 在隔离浏览器测试 Dev Testing 的网络菜单、保存后自动 RPC 同步以及当前授权额度按钮，成功读取 Sepolia 区块 12274366 的 allowance=0。合成历史记录不是真实交易。
- [原生 ETH RPC 读取记录](dashboard/native-read-verification.json)：使用合成地址在 Ethereum Mainnet 与 Sepolia 读取六个区块成功，均无匹配交易；模拟测试验证成功交易、失败收据、无关钱包过滤及重复事件。其他六条 ETH 网络的原生交易读取仍待实网验证。当前浏览器端为有限窗口查找，不是持续监听；未来完整历史可采用地址索引服务。本轮尝试 Blockscout 的公共实例 API 返回 403，未使用。
- 27 个常用代币预设逐一通过链上 decimals() 校验，见 [token-metadata-verification.json](dashboard/token-metadata-verification.json)。WBTC 与 DAI 的主网合约另读取了 symbol()。来源：[Uniswap WETH9 SDK 地址](https://github.com/Uniswap/sdks/blob/main/sdks/sdk-core/src/entities/weth9.ts)、[Circle USDC 合约列表](https://developers.circle.com/stablecoins/usdc-contract-addresses)、[Tether 官方合约列表](https://tether.to/en/supported-protocols/)；CAMP 为本训练营独立测试币。
- 在隔离浏览器验证了 CSV 与 XLSX 导入、逐行展示、重复/非法行处理、保存与重新打开恢复，且新配置默认自动读取主网近期日志。XLSX/CSV 使用本地 [SheetJS CE 0.20.3 mini build](https://docs.sheetjs.com/docs/getting-started/installation/standalone/)，随项目保存许可证，不向 CDN 发送用户文件。
- 参考：[Ethereum JSON-RPC](https://ethereum.org/developers/docs/apis/json-rpc/)、[PublicNode](https://www.publicnode.com/)、[Circle USDC 合约列表](https://developers.circle.com/stablecoins/usdc-contract-addresses)。

### 本次测试网结果与限制

V4 的五笔 Sepolia 授权均成功，Lasna 分别记录 Expected、Review、High、ZeroAllowance、ZeroAllowance。两处测试授权最终均为零，监控钱包的 CAMP 余额未改变；观察额度为零且最终 Lasna 交易包含系统退订记录，剩余 0.0691558 lREACT，欠款为零。本轮默认 Foundry 测试 32 项通过（包含新观察器 8 项）；Node 测试 38 项全部通过。旧 V3 fork 测试在本次重跑时遇到公共 RPC 历史区块已裁剪的错误，未将该 fork 测试计入本轮通过结果。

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

## 提交与复现

评审先看本页主线交易表，再启动 Demo 的 Protection 查看真实记录和独立回放。项目代码位于学习仓库的 `wallet-guardian/`，无需私钥即可浏览证据。首次运行 Foundry 测试执行 `bash script/setup.sh` 安装固定版本的 Omni 库，再运行 `forge test`。Node 验证：`node --test dashboard/*.test.mjs script/*.test.mjs notifier/*.test.mjs`（ABI 对照测试需 Foundry `cast` 在 PATH）。

`Protection → Test and clean up this policy` 提供有界自授权测试和清零入口，均经过审阅、账户/网络/合约校验和回执流程；测试需要一对仍激活的测试网合约，不能重新触发已完成的实例。

## License

项目自有代码按 [MIT License](LICENSE) 开源。捆绑的 SheetJS 保留 [Apache 2.0 声明](dashboard/vendor/SHEETJS-LICENSE.txt)；通过 setup.sh 获取的 Reactive Omni 库保留其自身许可证，未将其重新授权为 MIT。
