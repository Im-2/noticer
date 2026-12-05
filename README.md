# Noticer

A guard that withdraws a user's vault deposit before an announced, dangerous admin change can execute.
Built for the Reactive Omni Buildathon. **Work in progress, testnets only.**

> Protocols give you a notice period before they change the rules. Noticer makes sure you use it.

## Status

- **Milestone 0 (done, live):** the loop between Base Sepolia and Reactive Lasna ran using the throwaway
  contracts in `m0/`. Addresses and hashes are in [EVIDENCE.md](EVIDENCE.md).
- **Milestone 1 (done):** the product contracts in `src/` and their tests.
- **Milestone 2 (done, live):** ignore, exit and stand down, plus deposit-after-exit, drill, long delay and partial
  liquidity. Every transaction is in [EVIDENCE.md](EVIDENCE.md).
- **Milestone 3 (built):** the web app in `web/`: a landing page at `/` and the live dashboard at `/app`.
- Not done yet: demo video.

**Live demo (testnet):** https://noticer-ecru.vercel.app · [dashboard](https://noticer-ecru.vercel.app/app)

## Live addresses (testnets)

| Contract | Chain | Address |
| --- | --- | --- |
| TimelockController (OpenZeppelin) | Base Sepolia | `0x07F112d2922be726d998850581DB60515432ab0F` |
| DemoToken | Base Sepolia | `0x019F9816C7e6eC74Bd6055CEa287b79BC40085B1` |
| DemoProtocolVault (demo protocol) | Base Sepolia | `0x21B97903CA7227cD04A3069902B1c9b8aE6302Af` |
| NoticerReactive | Lasna | `0xf46d84B5407DF0864d2b592c3d54E5A46FE43606` |
| NoticerVault | Base Sepolia | `0x12f8043E3b7f310a63D4b99e3Cf4FAFD232202D4` |

## Try it live (public sandbox)

Anyone can try the guard from [the dashboard](https://noticer-ecru.vercel.app/app). `src/DemoSandbox.sol` is demo
only: it owns a second `NoticerVault` and is the only proposer and canceller of that copy's timelock. Any wallet can
call `startHarmless()`, `startDangerous()` or `cancel()`, and nothing else. A start cancels the previous change,
refills the vault with free demo tokens and announces the new one, with a 5 minute cooldown. Addresses are in
[deployments/sandbox.json](deployments/sandbox.json).

Limits: anyone can cancel anyone's run, and repeated runs use up the guard's fuel (about 0.22 lREACT per dangerous
run). The page switches new runs off when fuel is low. The original deployment above is separate and unaffected.

```bash
node script/noticer.js sandbox
```

```bash
node script/noticer.js sandbox-run dangerous
```

## Web app

A static Vite + React + viem app: a landing page at `/` and a dashboard at `/app`. No backend and no database: the
dashboard reads both chains from the browser and plays no part in the automation. It reads events from the deploy block in chunks (halving the chunk when an RPC refuses a
range) and caches them in the browser.

```bash
cd web && npm install && npm run dev
```

Deployed on Vercel from inside `web/` with `vercel --prod` (build `npm run build`, output `dist`). Pushing to GitHub
does not redeploy. No variables are required. `npm run snapshot` refreshes the shipped event history
(`web/src/snapshot.json`); the page reads only newer blocks after it. The
optional public `VITE_` variables are listed in `web/.env.example`. `web/vercel.json` makes `/app` load directly.

The illustrations in `web/public/art/` are original, hand-written SVG. The font is Outfit, self-hosted.

Owner actions need a browser wallet holding the owner account; scheduling and cancelling need the timelock's
proposer and canceller roles. Everyone else gets a read-only view.

## Reproduce

Needs Foundry, Node 20+, and a throwaway testnet key in `.env` (copy `.env.example`) with Base Sepolia ETH and
lREACT. `deploy` funds the guard with 3 lREACT and 0.005 ETH. To deploy your own copy, first move
`deployments/testnet.json` aside.

```bash
forge build
node script/noticer.js deploy
node script/noticer.js scenario ignore
node script/noticer.js scenario exit
node script/noticer.js scenario redeposit
node script/noticer.js deposit
node script/noticer.js scenario standdown
```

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
