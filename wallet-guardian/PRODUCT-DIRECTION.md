# Wallet Guardian — Reactive-first authorized recovery

Track 2 · Set It and Forget It · Personal wallet risk management

## Product goal

Users configure risk rules and a fixed Cold Wallet, then explicitly approve a finite ERC-20 amount and activate protection. Reactive evaluates matching events on-chain and requests a callback. The Guardian can move the authorized remaining balance directly from the monitored hot wallet to that fixed destination. The user does not pre-deposit tokens into a vault, and does not need to sign again when a qualifying incident occurs.

## Roles

| Component | Responsibility |
| --- | --- |
| Hot Wallet owner | Configure a single token, fixed destination, limits and expiry; approve a finite amount, arm or permanently cancel the Guardian. |
| AllowanceGuardianReactive on Lasna | Exact Sepolia token/topic/wallet subscriptions; onlySystem entry; validate, deduplicate, evaluate immutable rules, request bounded callbacks and stop at the observation quota. |
| AllowanceGuardian on Sepolia | Authenticate both callback proxy and Reactive sender, recheck the same policy, ignore pre-activation events, enforce expiry and cap, transferFrom only to the fixed Cold Wallet, stop after one success. |
| Cold Wallet | Receive the designated token on its original network. No monitoring policy or allowance is required from the Cold Wallet. |
| Personal | Prepare and review each setup transaction, verify matching runtime/policy/owner and chain state. Browser review is not the execution authority for recovery. |
| Existing read-only observer / notifications | Retain independent risk evidence and optional notifications. The current Telegram worker supports previous observers, not the new recovery engine. |

## Protection chain

```mermaid
sequenceDiagram
    participant U as Hot Wallet owner
    participant T as Sepolia ERC-20
    participant R as Reactive Lasna
    participant G as Sepolia Guardian
    participant C as Fixed Cold Wallet
    U->>T: approve(Guardian, finite cap)
    U->>G: arm()
    U->>R: start(quota)
    T-->>R: Transfer / Approval, topic1 = owner
    R->>R: onlySystem, validate, deduplicate, evaluate rule
    R->>G: requestCallbackV_1_0 through authenticated proxy
    G->>G: Verify sender, immutable rule, activation and expiry
    G->>T: transferFrom(owner, cold, min(balance, allowance, cap))
    T-->>C: Remaining authorized tokens
    G->>G: Record success and permanently stop recovery
```

A positive unfamiliar-recipient transfer strictly above the threshold triggers recovery. Approval signals trigger for an unlimited amount, an amount strictly above the approval limit, or a positive unfamiliar spender when strict mode is enabled. The Guardian's own allowance is exempt. These are user-configured risk signals, not proof of malicious intent. Native ETH and EIP-7702 state changes remain observation-only in this version.

## Consent and limits

- Only Sepolia / Lasna is enabled for the new prototype. Production remains read-only. Each deployment has one token, owner and Cold Wallet; these cannot be changed. Editing a local rule does not change a deployed recovery policy.
- Recovery amount is `min(current balance, current remaining allowance, fixed cap)`. It covers the entire remaining balance only when balance is no greater than both allowance and cap. The expiry is at most 30 days and a successful recovery closes that deployment.
- The owner can permanently disable the Guardian and revoke its allowance. Pausing the Reactive subscription alone does not cancel a callback already in flight. Cleanup and callback failures are observable and have explicit retry paths.
- An imported EOA cannot be frozen by this system. Events arrive after the source action; the first transfer cannot be reversed and recovery has no guaranteed priority over another spender. Compromised owner keys can revoke or disable protection. Exact-transfer ERC-20 behavior is required; fee-on-transfer/rebasing tokens are not supported.
- CEX deposit contacts can still be saved for manual review, but the automatic prototype accepts Cold Wallet contacts only. A CEX address requires separate network, token and deposit compatibility validation before adding automatic support.

## Verification status

New authorized recovery: 58 local Foundry tests pass including 12 new tests, and 126 Node tests pass. An isolated browser session verifies the six setup steps with synthetic wallets and mocked RPC; it does not create a real deployment. Actual Sepolia/Lasna receipts and balances are still required for live validation. The previous V2 risk-decision and V3 pre-funded-vault receipts prove their historical versions only.

The optional Guarded Vault is a separate laboratory experiment and does not represent protection of the imported Hot Wallet. See [the authorized recovery guide](APPROVED-RECOVERY.md) for setup, tests and failure handling.
