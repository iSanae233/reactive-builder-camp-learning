# Reactive Builder Camp 学习记录

本仓库用于记录 Reactive Builder Camp 的环境准备、学习笔记和测试网实践。

## 环境准备

- 测试专用钱包：OKX Wallet，地址 `0x6b0c7846751c79f4a921e7b619eeb4f058714c1f`。
- Foundry：Forge 1.9.0、Cast 1.9.0，Solidity 编译器 0.8.29；版本输出见 `evidence/`。
- 测试网：Ethereum Sepolia（11155111）和 Reactive Lasna（5318007）。
- [Lasna 钱包与测试币余额](https://lasna.reactscan.net/address/0x6b0c7846751c79f4a921e7b619eeb4f058714c1f)。2026-11-16 查询余额约为 0.455 lREACT，余额会随测试交易变化。
- [环境准备记录](notes/2026-11-16-environment.md)。

## 目录

- `notes/`：学习和实践记录。
- `evidence/`：版本输出与任务证明截图。
- [Wallet Guardian V7](wallet-guardian/README.md)：基于 Reactive Omni 的个人钱包异常转账与授权风险告警、有限授权自动恢复和独立通知；V2 双预算引擎已在真实测试网验证 5 CAMP 恢复、零金额与正常事件计数、总预算自动退订和授权清理。

仅使用测试钱包和测试网。仓库不保存私钥、助记词、钱包备份或包含凭据的环境配置。
