# Guarded Vault manual pre-deployment review — 2026-12-05

Scope: GuardedWalletRiskObserver, GuardedTestVault, local testnet-only wallet request construction and receipt verification, and protection read model. The historical V3 vault and deployed V2 observer are unchanged. No automated security scan or live exploit testing was requested or performed.

## Findings and decisions

| Area | Assessment |
| --- | --- |
| Subscription shutdown | Reliability issue: the prior guarded implementation required both system unsubscribe calls to succeed in the same transaction that recorded the final protective hold. An ordinary system cleanup failure could undo the hold and decision. Fixed in the new build: stopping commits the local inactive state and hold, attempts each cleanup independently, reports outstanding cleanup, and permits owner retry. Restart requires cleanup completion. The guard still depends on successful react execution, gas and the trusted Reactive system. |
| Asset and authority separation | The observer has no access to the monitored user's existing assets, no approvals or spending rights, and no automatic transfer or arbitrary destination. Vault owner must be different from the monitored account. The separate Lasna test vault accepts owner deposits and permits manually confirmed withdrawals only to that fixed owner when no hold is active. |
| State and review | Exact configured ERC-20 Transfer/Approval topics, system-only react, bounded quota, deduplication, owner-only policy revision and release. The readiness UI distinguishes held vault state from monitoring health; hold evidence is associated with the matching High risk transaction and revision. |
| Wallet and receipts | Deployment is opt-in, uses pinned local creation bytecode, requires explicit Lasna chain/account checks and wallet confirmation. Runtime, owner, policy, sibling vault and receipt are independently read before linking. Policy and owner actions require separate confirmation. |
| Residual risks | The guard cannot control or freeze an ordinary hot wallet, cannot reverse an already executed source transaction, and provides no guarantees if owner credentials are lost/compromised, funding is depleted, event delivery is delayed, a reaction fails or chain/RPC availability is impaired. The vault is an isolated testnet prototype, not production custody. |

Local regression: Foundry 46/46; Node.js 87/87. Live validation is tracked separately; a successful gas estimate is not a confirmed deployment. The new build must be verified on Lasna before claiming end-to-end success.
