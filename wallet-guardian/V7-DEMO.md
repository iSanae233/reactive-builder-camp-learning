# Wallet Guardian V7 — Reactive Omni Buildathon

**Track 2: Set It and Forget It** · Solo project · Testnet and local prototype

## What it does

Wallet Guardian helps individuals monitor wallet activity and turn configured risk signals into reviewable observations. The verified V3 prototype uses Reactive Omni to respond to an unfamiliar ERC-20 recipient and protect a pre-funded, isolated test vault. V4 expands the observer to token allowance changes. V7 combines account-code snapshots, multi-wallet/multi-token policies, real chain reads and a testnet Reactive observer. The enhanced observer supports revisioned, owner-controlled alert rules without changing the monitored scope. The product mainline now includes opt-in authorized recovery: the owner deploys matching testnet contracts, approves a finite ERC-20 amount and activates protection; Reactive can then request automatic recovery to a fixed Cold Wallet without another incident-time signature. Manual balance review remains available. See [the recovery guide](APPROVED-RECOVERY.md).

Unfamiliar counterparties and delegation changes are signals for review, not assertions of malicious intent. This Demo page uses clearly separated synthetic replays and recorded real testnet evidence and never requests a signature. The separate Personal Dev Testing page can request explicit setup signatures for the new bounded recovery contracts; Production remains read-only.

## Updated Protection replay and testnet preparation

Protection now mirrors the Personal workflow with seven selectable synthetic states: ready, callback pending, recovered, revoked allowance, expired policy, RPC unavailable and blocked replacement. It uses a 12 DEMO token balance with a 5 DEMO recovery cap, so the recovered replay explicitly leaves 7 DEMO outside coverage. Reset demo restores the replay without reading or modifying Personal storage or making wallet requests.

A separate **This testnet run** panel reads [recovery-testnet-run.json](recovery-testnet-run.json). The current record contains verified deployment, source event, Reactive reaction, 5 CAMP recovery and self-allowance cleanup receipts. Cold Wallet balance increased from 22 to 27 CAMP. The one-shot instance has finished; it is no longer active protection. Predicted addresses are never used as deployment proof.

[Updated desktop preview](dashboard/demo-recovery-desktop.png) · [Mobile preview](dashboard/demo-recovery-mobile.png) · [Isolated browser verification](dashboard/demo-recovery-verification.json).

## Try it

From `wallet-guardian/`, run `node script/serve-dashboard.mjs` and open the dedicated event presentation at `http://127.0.0.1:8765/dashboard/demo.html`.

1. Start in Overview for the real 5 CAMP recovery story. The 13 sample observations remain synthetic. Open Protection for the emergency recovery workflow, the verified V2 policy revision and V7 observer evidence. The isolated vault examples are separate technical experiments. Open Permissions for the five verified V4 testnet observation pairs.
2. In Activity, select Personal wallet to compare a known bounded approval with an unfamiliar spender, an unlimited allowance, and a revocation.
3. In Wallets, inspect the illustrated cold-wallet recovery destination (no new monitoring rules). Earlier synthetic cold-wallet account-state observations remain available in Activity for review.
4. In Alerts, select a risk observation, acknowledge it or flag it for follow-up, and inspect the local review history. These actions do not send transactions.
5. Open the separate daily-user workspace at `http://127.0.0.1:8765/dashboard/` (initially empty). There, save a public wallet profile with its configurable unfamiliar-recipient and allowance limits; choose a chain-specific ERC-20 preset or a custom token whose precision is read on save, and use default-on read-only recent-block RPC synchronization (ERC-20 logs and direct native ETH transactions on supported ETH networks) or optionally enter a previously observed transfer or approval. Reload to restore saved profiles, observations and review decisions. Export the alert-policy JSON for review of a future read-only Reactive deployment. Known recipients and trusted spenders can be imported locally from CSV or XLSX and reviewed one address per row before saving. Contract approval management lists risk observations and supports filtering and follow-up; it does not infer current allowances or execute revocations. Production and Dev Testing use separate storage and network menus. New monitoring rules belong to hot wallets; cold-storage or exchange-deposit receiving contacts are separate local address-book entries. A saved contact alone grants no authority; opting into automatic recovery places the selected Cold Wallet in its fixed policy and reviewed setup requests. The workspace queries recent ERC-20 logs through public RPCs and can read a current allowance at a named block. In Dev Testing, select a Sepolia ERC-20 profile and link a compatible deployed observer to read actual Lasna risk decisions and execution accounting. Linked observers are refreshed in bounded rounds, confirmed alerts are cached and reviewable, and browser notifications are optional. Edit a local policy, prepare a V2 testnet configuration, and verify the on-chain update separately. Personal now supports explicit user-confirmed Lasna testnet deployment and start requests, plus manual actions on the isolated guarded test vault. The new guarded variant automatically holds its own vault on High decisions, not assets held by the monitored hot wallet. The Guarded Vault does not transfer Hot Wallet tokens. The separate Automatic recovery to Cold Wallet panel now supports matching-contract deployment, binding, finite approve, arm and start. This new authorized path can transfer the remaining approved token balance directly from the Hot Wallet. It has been verified with local tests, isolated browser flows and a real 5 CAMP recovery; see the source / Reactive / target links in README.

![Personal testing workspace using isolated synthetic test data](dashboard/personal-testing-evidence.jpg)

![Demo overview](dashboard/demo-overview-evidence.png)

![Demo Protection: verified testnet policy revisions](dashboard/demo-protection-evidence.png)

![Personal risk review](dashboard/review-audit-evidence.jpg)

![Verified V4 approval observations](dashboard/v4-testnet-evidence.jpg)

## Role of Reactive Omni

Reactive provides the on-chain event subscription and rule execution for V3 and V4. In V3 it also requests a callback to the Sepolia test vault when the configured transfer condition is met. V4 records risk classifications on Lasna using the source Approval event and emits linked evidence. The unified observer independently evaluates both Transfer and Approval on Lasna; the Personal panel links those real decisions, source transactions and execution accounting to a matching policy. The dashboard displays those verified records; the local EIP-7702 state classification and personal review are separate prototype components.

## Enhanced observer

```mermaid
sequenceDiagram
    participant S as Sepolia ERC-20
    participant R as Reactive Lasna
    participant P as Personal workspace
    S->>R: Matching Transfer / Approval
    R->>R: react() — policy revision, classify, deduplicate
    R-->>P: RiskObserved with source transaction and decision
    P->>R: Read status, quota, balance, reserves, debt
    P->>P: Confirm, cache, notify and review
```

Both the original observer and V2 are deployed and verified on Lasna. V2 adds owner-controlled policy revisions and exact trusted-list matching. Each new versioned decision retains its execution-time rule revision. While the workspace is open, bounded public-RPC sync tracks risk events and state; The optional independent Telegram worker can continue on a trusted always-on host even when the browser is closed; no hosted service is automatically deployed. Native ETH transfers and current EIP-7702 account-code snapshots use separate source RPC paths.

### Verified dynamic policy: same observer, different decisions

[Configurable observer](https://lasna.reactscan.net/address/0x0d3187b79f3509e242f552541b58913cc99aff74) · [Deployment](https://lasna.reactscan.net/tx/0xf497dcc275edef04a8a58a15846ada7edad2cd81781287fb9b8053c4a5504dcd) · [Start quota 2](https://lasna.reactscan.net/tx/0xa2e8f804ca49bd6172de675f5454e2f28cfe6161236f530569bbaf8d9c98a238)

| Policy revision | Source transaction | Lasna decision | Result |
| --- | --- | --- | --- |
| 1 (trusted recipient) | [1 CAMP Transfer](https://sepolia.etherscan.io/tx/0x9da3558e74d9b33f16fa7681f9f4cd554c3def8041524aac74ce34e4146d59f6) | [react()](https://lasna.reactscan.net/tx/0x95278b853b94be87d34e253ee8f5ddb010105aee43138133311db02dd4f56a09) | Info · Known recipient |
| 2 | — | [Owner policy update](https://lasna.reactscan.net/tx/0xa44661e47ca48921c339880ea7dfec5763b3c0a5e1079ba97bd1317f66a24859) | 0.5 CAMP transfer limit, empty trusted-recipient list; quota remains 1 |
| 2 (same destination) | [1 CAMP Transfer](https://sepolia.etherscan.io/tx/0xfff18be66dc9941af227801c1ea69d305cdabaa7c4a4de52857d338fd60ddcdc) | [react()](https://lasna.reactscan.net/tx/0xcd16dad425b2189e22087c3f4c986301f4589eb5d4f574c3ec9e24f1c5863587) | High · Transfer above limit; automatic unsubscribe |

Both source transactions were deliberately signed between the user's controlled testnet accounts. The observer did not transfer assets or acquire spending permissions. All listed transactions succeeded, and the final observation stopped the subscription. See the [full testnet evidence](configurable-observer-deployment.json).

### Operational workflow and independent notification

The Personal workspace shows live Reactive fee parameters and an explicitly assumed gas scenario, estimated execution capacity, quota coverage, and debt state. It exports a reviewable deployment/owner plan or opens separate wallet confirmation requests in Dev Testing. The guarded test-vault variant has not been live-deployed; historical evidence remains from the preceding testnet versions. The enhanced UI displays chain-side readiness and matched hold evidence, supports user-confirmed on-chain policy revision in the same observer, resumes pending receipt verification after a same-tab reload, and supports start/pause. The notifier reports isolated vault hold state changes; it has no wallet authority.

An optional read-only [Telegram notifier](NOTIFIER.md) polls linked Lasna observers, queues confirmed High decisions and status changes, and persists delivery state independently of the browser. The [live dry-run](notifier-dry-run-evidence.txt) produced a recorded High decision and a stopped-observer notice without sending to Telegram; credentials and actual delivery remain user-controlled.

## Verified Reactive testnet path (V3)

The three real transactions all succeeded on December 2, 2026. The target callback transferred 10 CAMP from the test vault to the configured address. No real-value mainnet assets were involved.

- Source (Sepolia): https://sepolia.etherscan.io/tx/0xb5768ec213ddfb9cbd1cd57400f8f914de13147b9ac7a3b0358d696ee7e3e5fd
- Reactive (Lasna): https://lasna.reactscan.net/tx/0xc340bb13666886f5d687e1e45ec6f2e85e14304893a7cd3e3da8485c3bc3612c
- Target callback (Sepolia): https://sepolia.etherscan.io/tx/0x6e79d5abe9602e10ee50d4350ad118eda99875517dc9e6cd3467b97bdffadd6f

| Stage | Block timestamp (UTC) | Interval from preceding stage |
| --- | --- | --- |
| Source | 2026-12-02 15:27:12 | — |
| Reactive | 2026-12-02 15:27:13 | 1 s |
| Target | 2026-12-02 15:27:24 | 11 s |

Observed difference between source and target block timestamps: **12 seconds**. The timestamp and transaction inclusion checks are stored in [v3-block-timing.json](v3-block-timing.json); they describe one testnet sample rather than a wall-clock measurement or guaranteed latency. The Dec 5 recheck could not retrieve the target receipt again; its original successful receipt was verified during the V3 experiment.

## Quality and limits

- [Foundry evidence](forge-test-v7.txt): 24 passed in the historical V7 snapshots; the [new WalletRiskObserver run](forge-test-wallet-risk-observer.txt) passed 32 tests (24 existing and 8 new); the [configurable observer regression](forge-test-configurable-observer.txt) passes 40 tests.
- [Authorized recovery Foundry evidence](forge-test-approved-recovery.txt): 58 passed, including 12 new tests of authenticated fixed-destination recovery and failure controls. Live recovery receipts and matching token balances are recorded in recovery-testnet-run.json.
- [Node test evidence](dashboard/test-output.txt): 133 passed, covering risk classification, wallet isolation, duplicate observation handling, personal review decisions, exact token amount formatting and browser storage round trips.
- [V4 testnet verification](v4-verification.json): five genuine Approval observations were delivered from Sepolia to Lasna. The four classifications were observed and the observer automatically unsubscribed at its quota. Both test allowances were cleared; the monitored token balance remained unchanged.
- Demo uses synthetic review observations and historical V3/V4 evidence; Personal uses bounded public-RPC observations and optional manual entries, preserving source provenance and separating production and testnet storage. EIP-7702 classification uses supplied state samples in Demo; Personal reads bounded Ethereum/Sepolia account code snapshots and stores detected changes. It cannot detect unsubmitted signatures or transient changes between reads. Personal review is a local simulation, not production authentication or authorization.

A separate configurable read-only WalletRiskObserver has been locally tested, deployed on Lasna and successfully subscribed to both events. See [deployment evidence](observer-deployment.json); both source event paths were then confirmed: a 1 CAMP self-transfer and zero-allowance observation produced their corresponding Lasna RiskObserved logs. High-risk branches were validated locally. No monitored asset or allowance was moved or increased. For a future deployment, authenticated event ingestion, reliable chain-state observations, cross-device persistent auditing and operational controls require separate engineering and review. See [project README](README.md) for configuration, failures and scope.
