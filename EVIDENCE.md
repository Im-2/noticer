# Evidence

All testnet. Times are UTC, taken from block timestamps, on 4 December 2026 unless a section says otherwise.
Everything below was run live.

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

## Milestone 2: product contracts, live (4 December 2026)

Times are UTC from block timestamps. Timelock minimum delay 60 s, margin 60 s, near window 150 s. One rule: `setFee` up to 100 basis points is harmless. The "dangerous" change is `setOracle`.

| Contract | Chain | Address | Deploy tx |
| --- | --- | --- | --- |
| TimelockController (OpenZeppelin) | Base Sepolia | `0x07F112d2922be726d998850581DB60515432ab0F` | `0xb8986805b37434ec7687ca73547df16c33cf06c266874297a369982c0a781a0c` |
| DemoToken | Base Sepolia | `0x019F9816C7e6eC74Bd6055CEa287b79BC40085B1` | `0x84d2e478e45c271db65c69dd9be4dbb6d6be4b82b9247db6d8e8ec3f2a31c1ee` |
| DemoProtocolVault (demo protocol) | Base Sepolia | `0x21B97903CA7227cD04A3069902B1c9b8aE6302Af` | `0x7b8e5a904939f82f8da38ff1b4f548be8849c95bedbe72f6a769fa8b93a20e77` |
| NoticerReactive | Lasna | `0xf46d84B5407DF0864d2b592c3d54E5A46FE43606` | `0x6170047471f601124d01d96f78bc3b210fde23c726b4675e8b783fc10d629db4` |
| NoticerVault | Base Sepolia | `0x12f8043E3b7f310a63D4b99e3Cf4FAFD232202D4` | `0x057c59ccf129609fa570930d471a16f916a1be2d86c4ca436358e3f56a9d5a62` |

NoticerReactive has the same address as a Milestone 0 contract on Base Sepolia. They are different contracts on different chains (same deployer and nonce).

| Setup step | Chain | Tx |
| --- | --- | --- |
| fundReactive | Lasna | `0x6355e5c2f3701e8a1dad28b1348da39b514a132fa13a626c62cb95aca6430905` |
| fundVault | Base Sepolia | `0xaa19551727f1a64c2b3ce6a96fc3e9ed592329a2fca0e53d45a8566b5279402c` |
| setVault | Lasna | `0xcecc059f84284425ed1f53febc2e1f8a94e263c80fc212b39400413a935e0915` |
| mint | Base Sepolia | `0x38999aa0c6afe52c7cfff41514ab452f98c44117eb1701dc7ebe9514a3b06ad4` |
| approve | Base Sepolia | `0xa38499703c2e866359f4f8c7c0a2c592c66fef8aefa08a5ab0b079c20e26e04e` |
| deposit | Base Sepolia | `0xeb7dfa7c50a19693a733c0155adc457542b61c9904ad6f4ad84dd38e89f5af9b` |

### Harmless change is ignored (`ignore`)

Operation `0xe3ad12c929b0c8aec0d322319df7dce79fd0bd4c91c21ff26490b21e25bf31e4`, delay 180 s.
No cron subscription, no callback, shares unchanged after 60 s.

| Time | Chain | Event | Tx |
| --- | --- | --- | --- |
| 17:19:32 | Lasna | Classified (harmless) | `0x5162511528e21d2b8dc103bd3502089bb50c1e47078d1e06441957479835fb25` |
| 17:19:33 | Base | CallScheduled | `0x5b821553f616c20a080baa0fcee946961d121e80e72c1857c1a56e5417ecebc1` |

### Dangerous change: exit before execution (`exit`)

Operation `0xd15a21c36796506f25a5f4746e48a36d1e066e61d5378e6e10a08129ad02eb3a`, delay 180 s, executable from 17:26:30.
**Funds fully out 51 s before the change could execute.**

| Time | Chain | Event | Tx |
| --- | --- | --- | --- |
| 17:23:29 | Lasna | Classified (dangerous) | `0x6f7232e48e743c32364139cd87eda2761ed7a8a9a09b491eb4093565b6e69858` |
| 17:23:29 | Lasna | Armed | `0x6f7232e48e743c32364139cd87eda2761ed7a8a9a09b491eb4093565b6e69858` |
| 17:23:29 | Lasna | CronChanged (Cron10) | `0x6f7232e48e743c32364139cd87eda2761ed7a8a9a09b491eb4093565b6e69858` |
| 17:23:30 | Base | CallScheduled | `0xc03e5d1587dcf1cff71676d47362971a0b371778d2d5170affc54d6dc8dfd951` |
| 17:25:37 | Lasna | ExitSent | `0x80f5df78b81d6d8ad7bd4f7525abc5428e0c91511d84495688d67ae4588d16d7` |
| 17:25:38 | Lasna | FundsOut | `0x61c604015c0c975aa26a79ce43f7ebff04de84d2b123572cc4e81f54948fd120` |
| 17:25:38 | Lasna | CronChanged (off) | `0x61c604015c0c975aa26a79ce43f7ebff04de84d2b123572cc4e81f54948fd120` |
| 17:25:39 | Base | Exited (no shares left) | `0xc1769b9be349a599b914822d0b19d04a66d600854320fb35b65573c2a030a87d` |

### Deposit after an exit is withdrawn again, then the change is cancelled (`redeposit`)


| Time | Chain | Event | Tx |
| --- | --- | --- | --- |
| 17:26:11 | Lasna | Armed | `0xea1a91a3fa8e6ff60fb0af0cc0d976ea21f765f0f615250c4f0796f6808adb37` |
| 17:26:11 | Lasna | ExitSent | `0xea1a91a3fa8e6ff60fb0af0cc0d976ea21f765f0f615250c4f0796f6808adb37` |
| 17:26:11 | Lasna | CronChanged (Cron10) | `0xea1a91a3fa8e6ff60fb0af0cc0d976ea21f765f0f615250c4f0796f6808adb37` |
| 17:26:12 | Base | Deposited | `0x6bc3162b5d0ff52791f43b7a19a913a6c9f4ec087a866518546c947d1c36139c` |
| 17:26:12 | Lasna | FundsOut | `0x515d25f40bb7662941f25be55b132865e2e3dc2558255ea6f644705733bb9965` |
| 17:26:12 | Lasna | CronChanged (off) | `0x515d25f40bb7662941f25be55b132865e2e3dc2558255ea6f644705733bb9965` |
| 17:26:13 | Base | Exited (no shares left) | `0xc2e638fd8a81b481daf8b957a0fed0c1ac354376eb7e6a6a0b04736a5cca30e0` |
| 17:26:29 | Base | Cancelled | `0x263900d2deb0ca903aac1abc695229d44db2290eb942a34ef18c3a976c715af7` |
| 17:26:29 | Lasna | StoodDown | `0x1de32cf69d57d8544788ce126f8687a51aeeda1e6b2ae9a23c8ef845ca65cb07` |

### Cancelled change: stand down (`standdown`, not a clean run)

A stalled earlier run of the script had also scheduled a dangerous operation (`0x8f12c7fe…`). The cancelled operation here stood down, and the guard then exited for the other one, which is correct behaviour but not a clean stand-down. The clean run is the next `standdown`.

Operation `0x3c31730caeee60a46dad9acc6ec17357a51de440d2d14ab41da121fad2c9a5cc`, delay 180 s.

| Time | Chain | Event | Tx |
| --- | --- | --- | --- |
| 18:01:15 | Base | CallScheduled | `0xb8a4dde4fd3b9139b0ee968c3a74eda27c97e9b43451f1dd9779ce6dbd919bff` |
| 18:01:15 | Lasna | Classified (dangerous) | `0xaa79bd3dc3afc2b3fff9b8532a587a845c3430d1abc1ac42895c9f24a62c9cc8` |
| 18:01:15 | Lasna | Armed | `0xaa79bd3dc3afc2b3fff9b8532a587a845c3430d1abc1ac42895c9f24a62c9cc8` |
| 18:01:41 | Lasna | StoodDown | `0xd720b83959d0a3978c3ca4f0b50b1a780a4e4546b813a60b435a959e0f34f750` |
| 18:01:42 | Base | Cancelled | `0x048b51faa9c943fbbae6ed0af1dee0ab82938785c29b9d99ea01d0209857ab44` |
| 18:03:10 | Lasna | ExitSent | `0x40ea67fd56b2b289bc627749ddc5c7d47d30511acc2704e367d66165928b94df` |
| 18:03:11 | Base | Exited (no shares left) | `0x8fdd689a6ad51014876b3ce3b6f3b8840d88153d0c3fe672a013cf503df27a45` |
| 18:03:11 | Lasna | FundsOut | `0x92283dd35b7d324bb5bc05a89dbf6e0758b94dbe129dfa98387334af83007611` |
| 18:03:11 | Lasna | CronChanged (off) | `0x92283dd35b7d324bb5bc05a89dbf6e0758b94dbe129dfa98387334af83007611` |

### Cancelled change: stand down (`standdown`)

Operation `0x3191bb7795d03db43d4defbc82375cc3e52a8c641a89890ae43868d1fef6e968`, delay 180 s.
Shares still in the vault 150 s after the cancel, past the time the exit would have fired.

| Time | Chain | Event | Tx |
| --- | --- | --- | --- |
| 18:08:02 | Base | CallScheduled | `0x3be7d1924eb3d830836bf956812db3153e4b883eaeb81ad08308bb4bdfd061b6` |
| 18:08:02 | Lasna | Classified (dangerous) | `0xed11b9056239aecadb97b64c6a51bcbc89877a1863adfd88299a5e09618cf44d` |
| 18:08:02 | Lasna | Armed | `0xed11b9056239aecadb97b64c6a51bcbc89877a1863adfd88299a5e09618cf44d` |
| 18:08:02 | Lasna | CronChanged (Cron10) | `0xed11b9056239aecadb97b64c6a51bcbc89877a1863adfd88299a5e09618cf44d` |
| 18:08:39 | Lasna | StoodDown | `0x5c0a31431fe1ecfef82ca7a487cc79083ecfb6099a1245e7b1a6cbc0610f5084` |
| 18:08:39 | Lasna | CronChanged (off) | `0x5c0a31431fe1ecfef82ca7a487cc79083ecfb6099a1245e7b1a6cbc0610f5084` |
| 18:08:41 | Base | Cancelled | `0x4ffde852b92aea463d8dfdb6f2db57f6fd440fcf38c631fcac1180659f7f2d21` |

### Drill (`drill`)


| Time | Chain | Event | Tx |
| --- | --- | --- | --- |
| 18:12:33 | Base | DrillRequested | `0xc4c640f170b567fecf83301aecc6235e71a98ddeaeba29e2d599edc3f70602fc` |
| 18:12:34 | Base | DrillPassed | `0x349c68a2bcff61c0ca2f52b805197e36f5278d1de46ffc118d9f7b9631bc23a8` |

### Long delay: Cron100, then Cron10 (`longdelay`)

Operation `0xa2cf255bc12e9c406ee2270fa42a019ae8ec0b4a2c5cd73695c2e0daea637acc`, delay 420 s, executable from 18:19:54.
**Funds fully out 51 s before the change could execute.**

| Time | Chain | Event | Tx |
| --- | --- | --- | --- |
| 18:12:53 | Lasna | Classified (dangerous) | `0x224623c47ea5995b321535fc143d05ce714d9a35a5491d04b4f1bbbc3d95215b` |
| 18:12:53 | Lasna | Armed | `0x224623c47ea5995b321535fc143d05ce714d9a35a5491d04b4f1bbbc3d95215b` |
| 18:12:53 | Lasna | CronChanged (Cron100) | `0x224623c47ea5995b321535fc143d05ce714d9a35a5491d04b4f1bbbc3d95215b` |
| 18:12:54 | Base | CallScheduled | `0xd6f4bb4f7356be355cee34f3898e5e02fb117212eb3217675fc9c93631e06359` |
| 18:17:46 | Lasna | CronChanged (Cron10) | `0x9c94bc8965c0b5d6999288115ce3496627ed1465f83d5ebc2e8c58ff09711508` |
| 18:19:01 | Lasna | ExitSent | `0xb1b8c3f2d2c0f527803e3fd0e3131775aef53ac111573674bac75a2f29abcf4f` |
| 18:19:02 | Lasna | FundsOut | `0x1948b22808b14fec0be72654e2158bdd34fc0ad3be1613b9e2755dcf0521150c` |
| 18:19:02 | Lasna | CronChanged (off) | `0x1948b22808b14fec0be72654e2158bdd34fc0ad3be1613b9e2755dcf0521150c` |
| 18:19:03 | Base | Exited (no shares left) | `0x65c944c3057b34f226df941a517483247005900b7767de8f1bbe0ff9a53481de` |
| 18:19:45 | Lasna | StoodDown | `0xeebfb7ca8a23ed074e9fdc5a48704e5612ba7ae1cfcffd0b93c0d129f5648a1d` |
| 18:19:46 | Base | Cancelled | `0xf3cb2a054f5c44713eaa2f9100dd7aa86f04a8fd0e51ab2552cbf54697b3050f` |

### Partial liquidity: exit what it can, retry the rest (`partial`)

Operation `0xbdfb12e9d8b830906673aace6d14774c4fad6432fd6b56e930497b1773c8defb`, delay 300 s, executable from 18:27:03.
**Funds fully out 17 s before the change could execute.**

| Time | Chain | Event | Tx |
| --- | --- | --- | --- |
| 18:22:02 | Lasna | Classified (dangerous) | `0xa3fdccad7ebb1f114838f7a5931da8630c985586d810188951af974338e748d9` |
| 18:22:02 | Lasna | Armed | `0xa3fdccad7ebb1f114838f7a5931da8630c985586d810188951af974338e748d9` |
| 18:22:02 | Lasna | CronChanged (Cron100) | `0xa3fdccad7ebb1f114838f7a5931da8630c985586d810188951af974338e748d9` |
| 18:22:03 | Base | CallScheduled | `0xe65091ff4a9c49f352989333eac61e92e3b54c5582cb701d9830431a4ec6fcd0` |
| 18:24:55 | Lasna | CronChanged (Cron10) | `0x81754aed1ef661bd017ae8f38a679c075731ea8b9682881e85ac8b3aee629577` |
| 18:26:12 | Lasna | ExitSent | `0x1b80b78b6e825b265357c0ae3e9256efe08ac1c163b9ed579ea69844c42ae796` |
| 18:26:14 | Base | Exited (shares left) | `0x28af3cddbc4e82395550a92772474df879503b413fdc0d4013ef87f003f6728c` |
| 18:26:45 | Lasna | ExitSent | `0x339427967646c2893aad8497e50d98b749a3cbbfcc93a73a1898e1e46aec4798` |
| 18:26:46 | Base | Exited (no shares left) | `0xfb24ddd1b66b29625a1d5bdad4b5b84313e3d5c04a38cc476d42a5adfe7d7698` |
| 18:26:46 | Lasna | FundsOut | `0xd236528bcf669270e1eab0577b41d24603120c4ea887a4ffcacf704367dfe2b8` |
| 18:26:46 | Lasna | CronChanged (off) | `0xd236528bcf669270e1eab0577b41d24603120c4ea887a4ffcacf704367dfe2b8` |
| 18:27:02 | Lasna | StoodDown | `0x71dc833d4cfb7dcc6bee2b26aff741161c0b603911b0e55886b71e3fc1d28b0c` |
| 18:27:03 | Base | Cancelled | `0x3de7364287b3c163aaa359384d9999de21d9c22d5bb52bcb94086e0fda3abbdf` |

Cost: the reactive contract's reserve went from 3 to 1.864 lREACT over setup and all runs above. The `exit` run, about 130 s on Cron10, used about 0.21 lREACT.

Funding for these runs: 0.195 ETH bridged from Ethereum Sepolia through the official Base bridge, tx
`0x28470daca776065eae49b2a6aa365898a21ba56fd713807ff08b10a679f62e8d`; 8 lREACT from the faucet, tx
`0x635ea56527523652d36374d71c979ca96dcdfddb8429e2a0b054d6109d6e7c8a`.

## Public sandbox (5 December 2026)

A second copy of the contracts for visitors, owned by `DemoSandbox` (see [deployments/sandbox.json](deployments/sandbox.json)).
Times are UTC.

| Contract | Chain | Address | Deploy tx |
| --- | --- | --- | --- |
| DemoSandbox | Base Sepolia | `0x55692FEf383568A54a11001ffa03De0B1b61437b` | `0x2a0ce881d6bdb8c3f02afdaac507e49e00b553115d8b4ad7089804e6b42ba7f7` |
| DemoToken | Base Sepolia | `0xD1f57490aBDBd594aa4021eba2b7E045C5416a6B` | `0x5fcc091231d9c41d406d6a5e28a815b9a97eee39959a622d90c47ae5e6900016` |
| TimelockController | Base Sepolia | `0x71fa0d586fb7B8105c4b8Eba6d141F9D479299Be` | `0xf49db05c23ff7e3903d8e52f5e08389a8930ae8fd32a609d41ff32997d8d96db` |
| DemoProtocolVault | Base Sepolia | `0x882654C67fD1565de1d929DbA45175Ead21Ae29D` | `0xc8e0f01ed811d8f2f277e193af330c921ccb062e2181b5ffd93327144cff6b06` |
| NoticerReactive | Lasna | `0x62338c31655F4E4636C86AA1d0a5c885c70b7D73` | `0xf6e3d91f7ff290eb78cefd0aa83e046c51664b43b1b8b2e3700a860d275412d2` |
| NoticerVault | Base Sepolia | `0xe2563a71159Ef8AEb90Bd936C97Eb69C67Cf2DbF` | `0xe4cc0a4fd57d458699a5d2b2dcd4f3e89443bd3a549c39168c87c60d224c0adb` |

Dangerous runs, started by calling `startDangerous()` from the project's test wallet:

| Run | Started | Start tx (Base) | Exit tx (Base) | Funds out before the change could execute |
| --- | --- | --- | --- | --- |
| 1 | 11:20:11 | `0x5d288a275b31d736c0160f5116896e4d47f95c12865a473f6fd1990aea4f9d26` | `0x51135a3f5c27e238e4769059fda4d486e022f6dbdb16a78af7dd6d947a9d2d33` | 54 s |
| 2 | 11:28:12 | `0xc33169a854f48ed8409a5e893effcd9756fdfcd1c1085a2cfeaa243181c69de6` | `0x6a165f7341d73b79d0eb684230a70aff6ec0ebe99d3e1f3c95aedcf14e382d16` | 49 s |

Run 2 began with the funds already out: it cancelled run 1's change, refilled the vault, re-armed the guard and
exited again. The guard's reserve went from 6 to 5.55 lREACT over the two runs.

## Demo video run (5 December 2026)

Run on the original guard through the live web app, with a test wallet injected into an automated browser. That wallet
is the vault owner and the timelock's proposer and canceller. Times are UTC. The two chains' clocks differ by about a second.

| Step | Chain | Time | Tx |
| --- | --- | --- | --- |
| Deposit 1,000 DEMO | Base | 16:24:34 | `0xe60db6f0eab5e3d7e71b4522532a5a84863e43d73dc01aba26cc3415a50cf482` |
| Harmless change scheduled (`setFee`) | Base | 16:24:52 | `0xf665333bd8836aeec46d183937ab279e8e09ff4a08b9156f6fea3c892dab6187` |
| Guard: classified harmless | Lasna | 16:24:51 | `0x9be1e52a002c869e0a3c417e4813f545c0167e25b62bf2bad412259a9f0b6179` |
| Dangerous change scheduled, to be cancelled | Base | 16:25:04 | `0x56d6fa3d3cd45d0995866fb88b77f1dd4ea04254666a9b2587be053576eaf9e1` |
| Guard: classified dangerous, armed | Lasna | 16:25:03 | `0xfac058dcbec2e650008bb5bdb12f9ef61e2935741e18f852761e756fc041e7e5` |
| Cancelled | Base | 16:25:20 | `0xd6bd833db8d915f6d77966b29f4e6847c017f0197d07cf0e3e0d5982c25c9895` |
| Guard: stood down | Lasna | 16:25:19 | `0xcfef10cf5a60d3611eac5bb5c57eb914096aff9f6a0c7d68d16cf2100ae654c8` |
| Dangerous change scheduled (`setOracle`), delay 180 s | Base | 16:25:34 | `0xd0bc18550e69a71533ee557fa1a6a01dac065629acfd9a05e5288b3e3e924c05` |
| Guard: classified dangerous, armed | Lasna | 16:25:34 | `0x7da44b98846efeda33176204c8ec828e00850406459397281915fa4e0c9e3013` |
| Guard: exit sent | Lasna | 16:27:39 | `0xd7a36023f53b3c9018ec260805b2b73c6018da6f997b556ba52ff1f630e0e7f5` |
| Guard: funds out | Lasna | 16:27:40 | `0xac8af48203d0992012014da1fc8c8a7d06614324919ba83f4da5610684bd2900` |
| Vault: exited, no shares left | Base | 16:27:41 | `0x6da14250ebaadac0e54946efb7d2ed9f248b1643b1abd0c8de81464cfe3bfbae` |

**Funds fully out 53 s before the change could execute.**
