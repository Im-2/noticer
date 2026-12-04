# Noticer

A guard that withdraws a user's vault deposit before an announced, dangerous admin change can execute.
Built for the Reactive Omni Buildathon. **Work in progress, testnets only.**

> Protocols give you a notice period before they change the rules. Noticer makes sure you use it.

## Status

- **Milestone 0 (done, live):** the loop between Base Sepolia and Reactive Lasna ran using the throwaway
  contracts in `m0/`. Addresses and hashes are in [EVIDENCE.md](EVIDENCE.md).
- **Milestone 1 (done, local only):** the product contracts in `src/` and their tests. They are **not deployed**.
- Not done yet: live scenarios, status page, demo video.

## Contracts

| Contract | Chain | Role |
| --- | --- | --- |
| `NoticerReactive` | Reactive Lasna | Classifies timelock calls, times each operation, requests and retries the exit |
| `NoticerVault` | Base Sepolia | Holds the owner's shares; assets can only go to the owner |
| `DemoProtocolVault` | Base Sepolia | **Demo protocol, not a real one:** an ERC-4626 vault behind an OpenZeppelin timelock |

## Tests

```bash
git clone --recurse-submodules https://github.com/Im-2/noticer && cd noticer
forge test
# optional: exit gas through the real callback proxy, on a fork
BASE_FORK_RPC=https://sepolia.base.org forge test --match-contract GasForkTest --isolate -vv
```

The local tests run both sides in one EVM with a mock system contract and a mock callback proxy. They do not
show real subscription delivery, cron timing or Lasna gas costs.

## Trust model and limits

A faulty or malicious callback can at worst send the owner's funds back to the owner.

- Covers only changes made through the watched timelock, not a direct admin key.
- Cannot beat a delay shorter than the loop itself.
- Needs available liquidity in the protocol vault.
- The position must sit in NoticerVault; shares sent to it without `deposit` do not re-arm the guard.
- The guard stops working if either side runs out of funds.
- Exit gas was measured against the demo vault only.
