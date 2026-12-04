# Evidence

All testnet. Times are UTC on 4 December 2026, taken from block timestamps. Everything below was run live; no Foundry tests exist yet.

Wallet: `0x621e453693Ff446db142A31cF28BD54378166F07`

lREACT faucet requests (Base Sepolia):
`0x53f87c3a67ff6ed1b8d7cf0930efde7c3309cfca0849bfae0426443aaab009db` (0.01 ETH),
`0x4255c7c1b486c4d7379449d58179f5883f5daa8ef6323ee6511743659aadfb42` (0.001 ETH).

## Milestone 0, run 2: full loop (success)

| Contract | Chain | Address | Deploy tx |
| --- | --- | --- | --- |
| M0Origin | Base Sepolia | `0xf46d84B5407DF0864d2b592c3d54E5A46FE43606` | `0xc3a5a247248016742f965f1cbafe26ae80944f41f1268c889f6f15ed11c84aba` |
| M0Reactive | Lasna | `0x290143005b881ce4514017242B2f30647e9f278a` | `0x0a4c1a107768456c7b62d794710fecfdf64f14bd4b4e75a084dde75f9d3a5673` |
| M0Callback | Base Sepolia | `0x600A20212e0C37D1c4f55066C585295B1eF0C481` | `0xb6a0f86748edd982b0f164c2e205bdf7e5bfc834f3b6252e37d771ab3630b4c4` |

| Setup step | Chain | Tx |
| --- | --- | --- |
| `setCallback` | Lasna | `0xc6c5cdd0b5e54a5d2dbb21ad47ed61e78a87c09f9ca1a0826057daf7aa89ea66` |
| `depositTo` reactive contract | Lasna | `0xc6db165aa06c0d51a420ee7a01bc77ed3481b1bf06600f78964682d2c4f14aa4` |
| `depositTo` callback contract | Base Sepolia | `0xac545869b64eeb564fc4b8abc0b66d9288475a5744e356601ae1cc19eea3b227` |

| Step | Chain | Time | Block | Tx |
| --- | --- | --- | --- | --- |
| 1. `ping()` emits `Ping` | Base Sepolia | 16:20:37 | 67396841 | `0x9ea24264413f2c8484100f041d5ecdd482ba82a9e404785f67ea1ed3432f0214` |
| 2. `react()` receives it and subscribes to Cron10 (`PingSeen`, `CronSubscribed` with chain id 5318007) | Lasna | 16:20:36 | 9946109 | `0x1dfe4db4faab141899b53ed113b96324ef5a4eedbce69599ef6a414cd9daa78e` |
| 3. Cron tick (block 9946110), callback requested, unsubscribed (`CronTick`, `CallbackRequested`, `CronUnsubscribed`) | Lasna | 16:20:38 | 9946111 | `0x4223377921aa7bd69f0b0b920ed3faefe8d490cf975fa6e92d6d850018c9bab2` |
| 4. Callback lands, `Pong` emitted | Base Sepolia | 16:20:40 | 67396860 | `0x499bc18e2d9cdae572450901f85d7af86834c5c4e64abe8de7f22671906ed488` |

**Loop time: 3 s** from the ping block to the callback block (1 s timestamp resolution, one sample).

Unsubscribe check: at 16:22:11, `ticksAfterUnsub = 0`, `ticksWhileArmed = 1`, and the contract had no later events.

Cost: the reactive contract's reserve fell from 0.17 to 0.1342816 lREACT (two `react()` runs, one callback request). The callback contract's reserve fell from 0.0002 to 0.000199137 ETH.

## Milestone 0, run 1: callback failed (kept for the record)

`CALLBACK_GAS` was 200,000. The Lasna side worked, but on Base Sepolia the proxy transaction (gas limit 200,000) succeeded while the inner `pong` call got only about 23,000 gas and reverted with `ReentrancySentryOOG`. The proxy emitted `CallbackFailure`. We saw no retry. Run 2 uses 500,000.

| Contract | Chain | Address | Deploy tx |
| --- | --- | --- | --- |
| M0Origin | Base Sepolia | `0xc4398326D81E34FA6E8Da8F0A2BACd5221D464BE` | `0x3accde1d9dd006838b757ff5941b905b5b80cbaab441e0cffced8b45cff0779a` |
| M0Reactive | Lasna | `0x4d986d0674830176a9db01728b890F0b14af3AF0` | `0x6d3c8a3d7fa0e028647e79d7f6c9169b4deee2d84c31925e2f0b1579b428315b` |
| M0Callback | Base Sepolia | `0x8d18D1B9cF6cAB1DA59fCfE82D334b6227034b54` | `0xa89d073b7fc359666e0361a3c2e8f07a4ef98e36f0c616614128eb24b2155be8` |

| Setup step | Chain | Tx |
| --- | --- | --- |
| `setCallback` | Lasna | `0xec6347abaa794dc656f1f187ba9da81af75f1fd0b32a81cf72f2e6fada1be29c` |
| `depositTo` reactive contract | Lasna | `0xc8141c6c227f2016d1c1879b45f732d20d52907afc4b6489252dc529e313dcae` |
| `depositTo` callback contract | Base Sepolia | `0xc7742059415fe5d53be45237194ee80a7d303ccefdf2c71ab6bc38376cc82774` |

| Step | Chain | Tx |
| --- | --- | --- |
| `ping()` (16:12:17) | Base Sepolia | `0x33101d945cf7035c096eb90dc02801e1a0e9e7ef50eb0ea0c5684eb675a17976` |
| Subscribe in `react()` | Lasna | `0x4593ee5e5098b0ff4da36d8e5572086d8cab3542723761b815186a863c77597d` |
| Tick, callback request, unsubscribe | Lasna | `0xd3ad09f22ac5f140aa6bf2fde6e9e5cf4af5c9cc2943fadc61620b7dec06d724` |
| Callback delivery, `CallbackFailure` | Base Sepolia | `0x71cae16bc58bf157d693535de89e17d3631f3302e5f0ffdaaf3a5780ae2400b6` |
