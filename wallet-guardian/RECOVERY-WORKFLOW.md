# Protection：设置、运行与替换

本轮完善 Personal 的自动恢复管理和 Demo 的展示。两个 Guardian 合约及部署字节码没有修改，原有固定冷钱包、有限授权、一次成功、到期和回调身份限制保持原样。新增功能仍只在 Dev Testing / Sepolia + Lasna 开放；Production 只读。

## 页面如何使用

1. 在 Wallets 保存 Sepolia ERC-20 Hot Wallet 和同网络的 Cold Wallet 联系地址，选择恢复偏好。
2. 在 Protection 准备一个新实例，填写恢复上限和有效时长。准备本地草稿不会修改或停止已有部署。
3. 六步向导引导部署 Lasna 引擎、部署 Sepolia Guardian、绑定、有限 approve、激活、启动。每步先点击 **Connect and switch network**（只连接/切网），再 **Review this step**，核对发送方、网络、目标、固定冷钱包、上限、截止时间、原生币预存及估算 gas，最后 **Confirm in wallet**。
4. 每笔请求返回后检查原交易收据。页面按真实合约状态确定下一步；不因按钮点击就认为部署或保护成功，不会自动签名、重发或跳到下一笔交易。
5. 展开固定策略可核对两类限额、完整可信名单及目标。监控配置编辑器明确属于本地规则 / 旧 V2 观察器，不会修改这组自动恢复合约。

## 状态与范围

- **Protection ready**：同一实例在两条链均通过身份校验，绑定、激活、allowance、订阅与次数符合要求，两端无欠款且存在可见执行资金。仅是刚读取的快照，不保证事件交付、未来 gas 充足或交易优先级。
- **Can recover now** 为 `min(当前代币余额, allowance, 固定上限)`；另列当前未覆盖余额。资金余额、reserves 和 debt 分别显示，两条链费用分开。
- 到期、执行欠款、无执行资金、无授权、未激活、次数耗尽 / 停止、未知 RPC、超过 90 秒未刷新等情况分开显示。恢复成功后展示合约记录的恢复金额和当前热钱包剩余余额，不再显示仍可自动划转。
- 页面可见、配置开启 Automatic chain sync 时，每 30 秒刷新当前选中实例；关闭同步则需手动刷新。只刷新一个实例，不把旧版本的资金状态或保护状态套用到新实例。
- 执行记录查询最近 2,048 个已达到 12 块确认的区块，每条链每轮最多 1,000 条返回、当前标签页最多缓存 100 条。重叠区间被替换，链头回退后不继续展示尚未达到确认数的缓存。12 块确认不等于不可逆最终性。
- 源事件引用、Reactive 判断、回调请求和 Guardian 成功 / 失败结果分别展示。回调请求被接受不是资产已经转移；请求失败仍可尝试读取引擎的风险映射，以提供源交易链接。查询失败或窗口外记录不冒充没有发生。

## 应急操作与恢复执行

- **Disable Guardian / Revoke token allowance** 只验证 Sepolia 的合约与策略，不查询 Lasna。即使 Lasna RPC 不可用，仍可以审阅和签署这两笔 Sepolia owner 操作。
- **Pause Lasna monitoring** 只依赖 Lasna，不查询 Sepolia。暂停不能取消已经在途的回调；完整关闭需要 Guardian 关闭与 allowance 撤销在回调之前确认。
- **Fund Lasna execution / Fund Sepolia callbacks** 通过相应固定服务提供方的 `depositTo(address)` 给确切合约增加费用信用，先清偿欠款，再累积 reserves。每次都重新检查目标和 owner，并要求用户确认；金额有测试网限制。费用信用不是 ERC-20 授权或可保护资产。
- **Retry callback request** 只接受引擎已记录且未耗尽重试次数的风险 ID。**Retry accepted recovery** 只接受 Guardian 已认证的风险 ID；固定目标、有效期、一次成功和额度限制仍生效。
- 对仍处于激活状态、尚未成功且未关闭的 Guardian，可以重新审阅有限 approve 恢复已经归零的授权。页面会提示：恢复授权后，在途回调也可能执行。关闭或已成功的 Guardian 不能由此重新启用；非零旧额度仍需先撤销。

## 部署历史与替换

公共策略、合约地址、交易引用和待确认请求以 `wallet-guardian.recovery-journal.development.v2:<profile id>` 保存到 localStorage，关闭后重新打开也可恢复。签名审阅凭据只存在内存中，不保存、导入或恢复为可发送请求。运行状态需要重新从链上读取。

准备新策略会追加实例，不覆盖旧地址。页面在新实例 approve、arm 和 start 的审阅与发送前，重新检查其他已保存 Guardian：必须已经永久关闭或完成一次恢复，并且当前 allowance 为零。若旧引擎已绑定但缺失 Guardian 地址，先恢复旧地址再清理。需要另行暂停旧 Lasna 订阅以避免继续产生费用。

这是前端实施的替换流程，不能阻止用户绕过页面直接调用多个合约。新版本也不会升级或迁移旧合约代码：修改固定冷钱包、代币、额度、有效期或风险规则都要部署新实例。

**Export history** 导出本资产的公共部署日志；**Import history** 校验网络、钱包、代币、精度、格式、数量及地址，合并不冲突的实例，不恢复可发送审阅或直接执行导入的请求。输入文件只在浏览器读取，不上传。导入的交易引用重新标为 imported，后续链上状态仍需验证。

- 一个配置最多 30 个实例，每实例保留最多 60 条设置 / 维护交易引用。达到限制时提示，不静默删除旧实例。
- 旧 sessionStorage v1 记录可在同一标签页首次读取时迁移。关闭标签页之前已经丢失的旧 sessionStorage 记录不能凭空找回，需使用导出备份或重新核对公开链上地址。
- 存储损坏时不自动覆盖。用户明确导入有效备份时，先下载原始数据副本，再替换；跨标签页的过期写入会被拒绝，避免静默覆盖另一页的部署历史。
- 用户清除浏览器数据或换设备后仍需导入备份。浏览器记录不是合约 owner 身份证明，也不是完整链上索引。

## 验证范围

- Foundry 全部 58 项通过，该输出对应 V1 历史验证；本轮 V2 及完整回归见 forge-test-budget-v2.txt（64 项通过）。
- Node 全部 133 项通过，新增应急 RPC 隔离、服务提供方充值、受控重试、授权恢复、公共部署日志、导入 / 迁移、覆盖金额、欠款 / 到期 / 过期快照和重组缓存等测试。
- 隔离 Chrome 使用合成地址和模拟 RPC，完成两轮六步设置、3 笔旧实例清理及 1 笔存储故障恢复后的暂停操作、待确认请求刷新恢复、新标签页恢复历史、替换阻断及清理后继续、两个方向的 RPC 故障和真实结果状态展示。没有向真实网络发送交易。
- Demo 七个视图、历史 V2/V3/V4/V7 证据、个人数据隔离和移动端布局仍通过。新增页面没有把原测试网交易当成本版真实部署证据。

可重复运行的浏览器脚本为 [test/browser/recovery-workflow.py](test/browser/recovery-workflow.py)。先构建合约、运行本地服务，并在独立 Python 环境安装 Playwright：

```sh
python3 -m venv /tmp/wg-browser-test
/tmp/wg-browser-test/bin/pip install playwright
/tmp/wg-browser-test/bin/python test/browser/recovery-workflow.py \
  --base-url http://127.0.0.1:8765 \
  --browser-path '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
```

也可以不提供 `--browser-path`，使用自行安装的 Playwright Chromium。脚本只接受本机页面地址，创建独立浏览器环境，使用合成钱包及模拟 RPC；不会操作现有 Chrome 配置或真实钱包。若钱包返回哈希后记录写入失败，本页保留 pending 并尝试同标签页 sessionStorage 备份，提示核验原交易而非重发。

记录：[测试输出](dashboard/test-output.txt)、[浏览器验证](dashboard/recovery-workflow-verification.json)、[桌面截图](dashboard/recovery-workflow-desktop.png)、[移动截图](dashboard/recovery-workflow-mobile.png)。

本轮没有启动 Codex Security 扫描。新增签名生成、导入处理和实例替换检查应接受独立人工审查；新增恢复合约的真实 Sepolia / Lasna 部署与链路验收仍待用户逐笔签名完成。

## 规则预览、观察预算与测试工具

固定策略预览明确说明：陌生地址转出必须严格超过限额；自己和冷钱包排除。授权超过限额或无限授权即触发，即使 spender 可信；strict 模式还将陌生 spender 的任意正额度授权判为风险。零金额和给 Guardian 自身的授权排除。

观察预算按匹配的正金额事件消耗，正常事件也会计数，不能等同于恢复次数或费用预算。耗尽后提示停止，重新启动需要显式审阅和签名。合约保持固定额度/有效期/一次成功恢复；成功实例只能准备新实例继续保护，不能重启后当成持续保护。

Dev Testing 工具提供 `test-approval`（给自己授权：授权阈值 + 1 token，最大 5 token 且不超过恢复上限）与 `revoke-test`（approve(self,0)）。测试要求当前实例已经激活、有正授权且正在监听；提交前重新核验状态。清理只依赖 Sepolia，实例已成功或过期仍可清理。该入口只在已有测试网 Protection 区域显示，普通 Production 页面不会启用。

通知：`node script/telegram-notifier.mjs --recovery-run recovery-testnet-run.json` 为只读 dry-run；真实发送需用户自己提供 Bot 配置及 `--send --watch`，详见 NOTIFIER.md。

## V2 预算与版本识别

见 [DESIGN-V2.md](DESIGN-V2.md)。新部署的风险次数只在风险事件时减少，所有有效去重事件（包括零金额）消耗总事件预算；任一耗尽即停止。前文按正金额观察次数计数的说明仅适用于 V1。已部署 V1 继续使用旧 ABI，不会被页面升级为 V2。
