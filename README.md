# Noticer

A guard that withdraws a user's vault deposit before an announced, dangerous admin change can execute.
Built for the Reactive Omni Buildathon. **A testnet demo, unaudited. Do not use it with real money.**

> Protocols give you a notice period before they change the rules. Noticer makes sure you use it.

**Live demo:** https://trynoticer.vercel.app · [dashboard](https://trynoticer.vercel.app/app) ·
**Every transaction:** [EVIDENCE.md](EVIDENCE.md)

## How it works

1. A protocol schedules an admin change in its OpenZeppelin timelock on Base Sepolia.
2. `NoticerReactive` on Reactive Lasna receives the event and judges each call. Harmless means listed by the owner,
   sending no ETH and within its limit; in this demo, only `setFee` up to 1.00%. Everything else is dangerous.
3. For a dangerous change it runs a countdown on Reactive's cron and, 60 seconds before the change can execute (at once
   if there is less time), sends a callback. `NoticerVault` withdraws from the protocol to its owner.
4. If the change is cancelled, the guard stands down.

No bot or server of ours takes part. The guard does need funds on both chains.

## What has been run

- Live on testnet: ignore, exit, stand down, deposit after an exit, drill, long delay and partial liquidity.
- A live exit through the web app, with an injected test wallet holding the owner's key: funds out 53 s before the
  change could execute.
- Two live exits in the public sandbox: 54 s and 49 s early.
- 39 local tests pass; 2 fork tests are skipped unless `BASE_FORK_RPC` is set.
- Milestone 0 first proved the loop with the throwaway contracts in `m0/`.

Not tested: signing with a real browser wallet extension.

## Live addresses (testnets)

The original deployment, which only its owner can operate:

| Contract | Chain | Address |
| --- | --- | --- |
| TimelockController (OpenZeppelin) | Base Sepolia | `0x07F112d2922be726d998850581DB60515432ab0F` |
| DemoToken | Base Sepolia | `0x019F9816C7e6eC74Bd6055CEa287b79BC40085B1` |
| DemoProtocolVault (demo protocol) | Base Sepolia | `0x21B97903CA7227cD04A3069902B1c9b8aE6302Af` |
| NoticerReactive | Lasna | `0xf46d84B5407DF0864d2b592c3d54E5A46FE43606` |
| NoticerVault | Base Sepolia | `0x12f8043E3b7f310a63D4b99e3Cf4FAFD232202D4` |

## Try it live (public sandbox)

Anyone with a browser wallet and a little Base Sepolia test ETH can try the guard from
[the dashboard](https://trynoticer.vercel.app/app). `src/DemoSandbox.sol` is demo only: it owns a second
`NoticerVault` and is the only proposer and canceller of that copy's timelock. Any wallet can call `startHarmless()`,
`startDangerous()` or `cancel()`; it can change nothing else. A start cancels the previous change, refills the vault
with free demo tokens and announces the new one, with a 5 minute cooldown.

| Contract | Chain | Address |
| --- | --- | --- |
| DemoSandbox | Base Sepolia | `0x55692FEf383568A54a11001ffa03De0B1b61437b` |
| TimelockController | Base Sepolia | `0x71fa0d586fb7B8105c4b8Eba6d141F9D479299Be` |
| DemoToken | Base Sepolia | `0xD1f57490aBDBd594aa4021eba2b7E045C5416a6B` |
| DemoProtocolVault (demo protocol) | Base Sepolia | `0x882654C67fD1565de1d929DbA45175Ead21Ae29D` |
| NoticerReactive | Lasna | `0x62338c31655F4E4636C86AA1d0a5c885c70b7D73` |
| NoticerVault | Base Sepolia | `0xe2563a71159Ef8AEb90Bd936C97Eb69C67Cf2DbF` |

Limits: anyone can cancel anyone's run, and repeated runs use up the guard's fuel (about 0.22 lREACT per dangerous
run). The page switches new runs off when fuel is low; the contract itself does not. The original deployment is
separate and unaffected.

## Web app

A static Vite + React + viem app. No backend and no database: it reads both chains from the browser and plays no part
in the automation.

- `/` explains the problem, the flow and the limits.
- `/app` has a replay of recorded runs (no wallet needed), the public sandbox, and the original guard's status,
  pending changes and timeline.

A history snapshot (`web/src/snapshot.json`, refreshed with `npm run snapshot`) ships with the site; the page reads
only newer blocks, in chunks, and caches them in the browser.

```bash
cd web && npm install && npm run dev
```

Deployed on Vercel from inside `web/` with `vercel --prod` (build `npm run build`, output `dist`). Pushing to GitHub
does not redeploy. No variables are required; the optional public `VITE_` variables are listed in `web/.env.example`.

On the original guard, deposit, withdraw and drill need the owner's wallet, and scheduling and cancelling need the
timelock's proposer and canceller roles. Other wallets see it read-only and can use the sandbox.

The illustrations in `web/public/art/` are original, hand-written SVG. The font is Outfit, self-hosted.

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

To deploy your own sandbox, first move `deployments/sandbox.json` aside (and change the addresses at the top of
`web/src/TryIt.tsx`). It needs about 0.04 Base Sepolia ETH, part of which buys lREACT from the faucet, and at least
6.5 lREACT in the wallet before the guard is funded.

```bash
node script/noticer.js sandbox
node script/noticer.js sandbox-run dangerous
```

## Contracts

| Contract | Chain | Role |
| --- | --- | --- |
| `NoticerReactive` | Reactive Lasna | Classifies timelock calls, times each operation, requests and retries the exit |
| `NoticerVault` | Base Sepolia | Holds the owner's shares; assets can only go to the owner |
| `DemoSandbox` | Base Sepolia | **Demo only:** lets any wallet schedule or cancel a change on the sandbox copy |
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
- Unaudited, and only run against a demo protocol on testnets.
