// Deploy, fund and drive Noticer on Base Sepolia + Reactive Lasna (testnets only).
// Needs Foundry (cast, forge), Node 20+, and PRIVATE_KEY in .env. The key is never printed.
//   forge build
//   node script/noticer.js deploy | status
//   node script/noticer.js scenario ignore|exit|redeposit|standdown|longdelay|partial|drill
//   node script/noticer.js cancel <opId> | deposit | withdraw
//   node script/noticer.js sandbox     (deploys the public try-it copy)
//   node script/noticer.js sandbox-run dangerous|harmless|cancel
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

process.chdir(path.join(__dirname, ".."));
const env = Object.fromEntries(fs.readFileSync(".env", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const KEY = env.PRIVATE_KEY;
if (!KEY) throw new Error("PRIVATE_KEY missing in .env");
const BASE = env.BASE_SEPOLIA_RPC, LASNA = env.LASNA_RPC;
const PROXY = env.BASE_SEPOLIA_CALLBACK_PROXY, SYSTEM = env.SYSTEM_CONTRACT;
const FILE = "deployments/testnet.json";
const state = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE)) : { contracts: {}, setup: {}, runs: [] };
const save = () => fs.writeFileSync(FILE, JSON.stringify(state, null, 2) + "\n");
const redact = (s) => String(s).split(KEY).join("<key>").split(KEY.slice(2)).join("<key>");
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const bin = (n) => path.join(os.homedir(), ".foundry", "bin", n);

function tool(name, args) {
  try {
    return execFileSync(bin(name), args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 240000 }).trim();
  } catch (e) {
    throw new Error(redact(`${name} failed: ${e.stderr || e.message}`).slice(0, 900));
  }
}
const cast = (...a) => tool("cast", a);
const ME = cast("wallet", "address", "--private-key", KEY);

async function rpc(url, method, params) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(30000) });
      const j = await r.json();
      if (j.error) throw new Error(method + ": " + j.error.message);
      return j.result;
    } catch (e) {
      if (i >= 5) throw e;
      await sleep(3);
    }
  }
}
// Reads go straight to the RPC: it is retried, and far quicker than spawning `cast call`.
const encoded = new Map();
async function read(url, to, sig, ...args) {
  const fn = sig.slice(0, sig.indexOf(")") + 1), type = sig.slice(fn.length + 1, -1), key = fn + args.join();
  if (!encoded.has(key)) encoded.set(key, cast("calldata", fn, ...args));
  const hex = (await rpc(url, "eth_call", [{ to, data: encoded.get(key) }, "latest"])).slice(2);
  const words = hex.match(/.{64}/g) ?? [];
  if (type === "bytes32[]") return [`[${words.slice(2).map((w) => "0x" + w).join(", ")}]`];
  if (type === "bool") return [String(BigInt("0x" + words[0]) === 1n)];
  return [BigInt("0x" + words[0]).toString()];
}
function send(url, to, sig, args = [], value) {
  const out = JSON.parse(cast("send", to, sig, ...args, ...(value ? ["--value", value] : []),
    "--rpc-url", url, "--private-key", KEY, "--json"));
  if (out.status !== "0x1") throw new Error(`reverted: ${sig} ${out.transactionHash}`);
  return { hash: out.transactionHash, block: Number(out.blockNumber) };
}
function create(url, contract, args = []) {
  const out = tool("forge", ["create", "--rpc-url", url, "--private-key", KEY, "--broadcast", contract,
    ...(args.length ? ["--constructor-args", ...args] : [])]);
  const address = /Deployed to: (0x\w+)/.exec(out)?.[1], tx = /Transaction hash: (0x\w+)/.exec(out)?.[1];
  if (!address) throw new Error(redact(out).slice(0, 900));
  console.log(contract.split(":")[1], address, tx);
  return { address, tx };
}

async function deploy() {
  const c = state.contracts, s = state.setup;
  const step = (key, fn) => { if (!c[key]) { c[key] = fn(); save(); } return c[key].address; };
  const once = (key, fn) => { if (!s[key]) { s[key] = fn().hash; save(); console.log(key, s[key]); } };
  const timelock = step("timelock", () => create(BASE,
    "lib/openzeppelin-contracts/contracts/governance/TimelockController.sol:TimelockController",
    ["60", `[${ME}]`, `[${ME}]`, "0x0000000000000000000000000000000000000000"]));
  const token = step("token", () => create(BASE, "src/DemoProtocolVault.sol:DemoToken"));
  const protocol = step("protocol", () => create(BASE, "src/DemoProtocolVault.sol:DemoProtocolVault", [token, timelock]));
  // One rule: setFee up to 100 basis points is harmless. margin 60 s, nearWindow 150 s.
  const rule = `[(${protocol},${cast("sig", "setFee(uint256)")},true,100)]`;
  const reactive = step("reactive", () => create(LASNA, "src/NoticerReactive.sol:NoticerReactive",
    ["84532", timelock, "60", "150", rule]));
  const vault = step("vault", () => create(BASE, "src/NoticerVault.sol:NoticerVault", [PROXY, reactive, ME, timelock, protocol]));
  once("fundReactive", () => send(LASNA, SYSTEM, "depositTo(address)", [reactive], "3ether"));
  once("fundVault", () => send(BASE, PROXY, "depositTo(address)", [vault], "0.005ether"));
  once("setVault", () => send(LASNA, reactive, "setVault(address)", [vault]));
  once("mint", () => send(BASE, token, "mint(address,uint256)", [ME, "1000000000000000000000"]));
  once("approve", () => send(BASE, token, "approve(address,uint256)", [vault, "115792089237316195423570985008687907853269984665640564039457584007913129639935"]));
  once("deposit", () => send(BASE, vault, "deposit(uint256)", ["1000000000000000000000"]));
}

// The public sandbox: the same contracts again, owned by DemoSandbox so any wallet can try a run.
const SANDBOX_FILE = "deployments/sandbox.json";
async function sandbox() {
  const d = fs.existsSync(SANDBOX_FILE) ? JSON.parse(fs.readFileSync(SANDBOX_FILE)) : { contracts: {}, setup: {} };
  const keep = () => fs.writeFileSync(SANDBOX_FILE, JSON.stringify(d, null, 2) + String.fromCharCode(10));
  const step = (key, url, fn) => {
    if (!d.contracts[key]) { const c = fn(); d.contracts[key] = c; keep(); }
    return d.contracts[key].address;
  };
  const once = (key, fn) => { if (!d.setup[key]) { d.setup[key] = fn().hash; keep(); console.log(key, d.setup[key]); } };
  d.blocks ??= { base: await blockNumber(BASE), lasna: await blockNumber(LASNA) };
  keep();
  once("faucet", () => send(BASE, "0x2afaFD298b23b62760711756088F75B7409f5967", "request(address)", [ME], "0.03ether"));
  const box = step("sandbox", BASE, () => create(BASE, "src/DemoSandbox.sol:DemoSandbox"));
  const token = step("token", BASE, () => create(BASE, "src/DemoProtocolVault.sol:DemoToken"));
  const timelock = step("timelock", BASE, () => create(BASE,
    "lib/openzeppelin-contracts/contracts/governance/TimelockController.sol:TimelockController",
    ["60", `[${box}]`, "[]", "0x0000000000000000000000000000000000000000"]));
  const protocol = step("protocol", BASE, () => create(BASE, "src/DemoProtocolVault.sol:DemoProtocolVault", [token, timelock]));
  const rule = `[(${protocol},${cast("sig", "setFee(uint256)")},true,100)]`;
  const reactive = step("reactive", LASNA, () => create(LASNA, "src/NoticerReactive.sol:NoticerReactive",
    ["84532", timelock, "60", "150", rule]));
  const vault = step("vault", BASE, () => create(BASE, "src/NoticerVault.sol:NoticerVault", [PROXY, reactive, box, timelock, protocol]));
  const have = BigInt(await rpc(LASNA, "eth_getBalance", [ME, "latest"]));
  if (!d.setup.fundReactive && have < 6500000000000000000n) throw new Error("lREACT not arrived yet: run again in a minute");
  once("fundReactive", () => send(LASNA, SYSTEM, "depositTo(address)", [reactive], "6ether"));
  once("fundVault", () => send(BASE, PROXY, "depositTo(address)", [vault], "0.005ether"));
  once("setVault", () => send(LASNA, reactive, "setVault(address)", [vault]));
  once("init", () => send(BASE, box, "init(address)", [vault]));
  console.log("sandbox ready", JSON.stringify(d.blocks));
}

// One live sandbox run: start, then watch until the funds are out (dangerous) or confirm they stay (harmless).
async function sandboxRun(kind) {
  const c = JSON.parse(fs.readFileSync(SANDBOX_FILE)).contracts;
  const box = c.sandbox.address, v = c.vault.address;
  const n = async (...a) => (await read(...a))[0];
  const look = async () => ({
    shares: await n(BASE, c.protocol.address, "balanceOf(address)(uint256)", v),
    fundsOut: await n(LASNA, c.reactive.address, "fundsOut()(bool)"),
    cron: await n(LASNA, c.reactive.address, "cronTopic()(uint256)"),
    lreact: Number(await n(LASNA, SYSTEM, "reserves(address)(uint256)", c.reactive.address)) / 1e18,
  });
  console.log("before", JSON.stringify(await look()));
  const sig = { dangerous: "startDangerous()", harmless: "startHarmless()", cancel: "cancel()" }[kind];
  if (!sig) throw new Error("dangerous | harmless | cancel");
  const tx = send(BASE, box, sig);
  const t0 = Date.now();
  console.log(kind, "tx", tx.hash);
  for (let i = 0; i < 26; i++) {
    await sleep(10);
    const s = await look();
    console.log(`+${Math.round((Date.now() - t0) / 1000)}s`, JSON.stringify(s));
    if (kind === "dangerous" && s.shares === "0" && s.fundsOut === "true") break;
    if (kind !== "dangerous" && i >= 3) break;
  }
}

const addr = (k) => state.contracts[k].address;
async function snapshot() {
  const r = addr("reactive"), v = addr("vault");
  const n = async (...a) => (await read(...a))[0];
  return {
    shares: await n(BASE, addr("protocol"), "balanceOf(address)(uint256)", v),
    fundsOut: await n(LASNA, r, "fundsOut()(bool)"),
    cron: ({ [BigInt(0).toString()]: "off" })[await n(LASNA, r, "cronTopic()(uint256)")] ?? "on",
    timed: await n(LASNA, r, "timedOps()(bytes32[])"),
    reactiveReserve: await n(LASNA, SYSTEM, "reserves(address)(uint256)", r),
    reactiveDebt: await n(LASNA, SYSTEM, "debt(address)(uint256)", r),
    vaultReserve: await n(BASE, PROXY, "reserves(address)(uint256)", v),
    vaultDebt: await n(BASE, PROXY, "debt(address)(uint256)", v),
  };
}

// --- evidence: every event of the contracts involved, with its transaction ---
const NAMES = Object.fromEntries([
  "Classified(bytes32,uint256,address,bytes4,bool)", "Armed(bytes32,uint256)", "ExitSent(bytes32,uint256)",
  "StoodDown(bytes32)", "ExecutedBeforeExit(bytes32)", "FundsOut(bytes32)", "CronChanged(uint256)",
  "CallScheduled(bytes32,uint256,address,uint256,bytes,bytes32,uint256)", "Cancelled(bytes32)",
  "Exited(bytes32,uint256,uint256)", "Deposited(uint256,uint256)", "DrillRequested(uint256)",
  "DrillPassed(uint256)", "CallbackFailure(address,bytes)",
].map((s) => [cast("keccak", s), s.slice(0, s.indexOf("("))]));

const blockNumber = async (url) => Number(await rpc(url, "eth_blockNumber", []));
async function logs(url, chain, filter, from, to) {
  const out = [], times = {};
  for (let a = from; a <= to; a += 200) {
    const part = await rpc(url, "eth_getLogs", [{ ...filter, fromBlock: "0x" + a.toString(16),
      toBlock: "0x" + Math.min(a + 199, to).toString(16) }]);
    for (const l of part) {
      const name = NAMES[l.topics[0]];
      if (!name) continue;
      times[l.blockNumber] ??= Number((await rpc(url, "eth_getBlockByNumber", [l.blockNumber, false])).timestamp);
      const row = { chain, event: name, time: times[l.blockNumber], block: Number(l.blockNumber), tx: l.transactionHash };
      if (name === "Classified") row.dangerous = BigInt("0x" + l.data.slice(-64)) === 1n;
      if (name === "Exited") row.sharesLeft = BigInt("0x" + l.data.slice(-64)).toString();
      if (name === "CronChanged") {
        const t = BigInt(l.data);
        row.cron = t === 0n ? "off" : l.data.startsWith("0x04463f7c") ? "Cron10" : "Cron100";
      }
      out.push(row);
    }
  }
  return out;
}
async function collect(from) {
  const baseTo = await blockNumber(BASE), lasnaTo = await blockNumber(LASNA);
  const rows = [
    ...(await logs(BASE, "Base", { address: [addr("timelock"), addr("vault")] }, from.base, baseTo)),
    ...(await logs(BASE, "Base", { address: PROXY, topics: [null, "0x" + addr("vault").slice(2).toLowerCase().padStart(64, "0")] }, from.base, baseTo)),
    ...(await logs(LASNA, "Lasna", { address: addr("reactive") }, from.lasna, lasnaTo)),
  ];
  return rows.sort((a, b) => a.time - b.time || (a.chain === "Base" ? -1 : 1));
}

const schedule = async (data, delay) => {
  const zero = "0x" + "0".repeat(64), salt = "0x" + Date.now().toString(16).padStart(64, "0");
  const args = [addr("protocol"), "0", data, zero, salt];
  const hash = cast("calldata", "hashOperation(address,uint256,bytes,bytes32,bytes32)", ...args);
  const id = await rpc(BASE, "eth_call", [{ to: addr("timelock"), data: hash }, "latest"]);
  const tx = send(BASE, addr("timelock"), "schedule(address,uint256,bytes,bytes32,bytes32,uint256)", [...args, String(delay)]);
  console.log(`scheduled op ${id} delay ${delay}s tx ${tx.hash}`);
  return { id, tx: tx.hash, delay };
};
const dangerous = () => cast("calldata", "setOracle(address)", ME);
const cancel = (id) => send(BASE, addr("timelock"), "cancel(bytes32)", [id]).hash;
const deposit = async () => {
  const bal = (await read(BASE, addr("token"), "balanceOf(address)(uint256)", ME))[0];
  if (bal === "0") return console.log("nothing to deposit");
  console.log("deposit", send(BASE, addr("vault"), "deposit(uint256)", [bal]).hash);
};

async function waitFor(label, check, seconds) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const s = await snapshot();
    if (check(s)) { console.log(label, "-> ok"); return true; }
    await sleep(8);
  }
  console.log(label, "-> NOT SEEN within", seconds, "s");
  return false;
}

async function scenario(name) {
  const from = { base: await blockNumber(BASE), lasna: await blockNumber(LASNA) };
  const run = { name, from, before: await snapshot(), ops: [], ok: true };
  console.log("before", JSON.stringify(run.before));
  const expect = async (...a) => { run.ok = (await waitFor(...a)) && run.ok; };
  const needFunds = () => { if (run.before.shares === "0") throw new Error("no funds in the vault: run deposit first"); };

  if (name === "ignore") {
    needFunds();
    run.ops.push(await schedule(cast("calldata", "setFee(uint256)", "50"), 180));
    await sleep(60);
    const s = await snapshot();
    run.ok = s.shares === run.before.shares && s.cron === "off";
  } else if (name === "exit" || name === "partial" || name === "longdelay") {
    needFunds();
    if (name === "partial") send(BASE, addr("protocol"), "lend(uint256)", ["600000000000000000000"]);
    const delay = name === "longdelay" ? 420 : name === "partial" ? 300 : 180;
    const op = await schedule(dangerous(), delay);
    run.ops.push(op);
    op.eta = Number((await read(BASE, addr("timelock"), "getTimestamp(bytes32)(uint256)", op.id))[0]);
    if (name === "partial") {
      await expect("partial exit", (s) => s.shares !== run.before.shares, delay + 60);
      console.log("repay", send(BASE, addr("token"), "approve(address,uint256)", [addr("protocol"), "600000000000000000000"]).hash,
        send(BASE, addr("protocol"), "repay(uint256)", ["600000000000000000000"]).hash);
    }
    await expect("funds out", (s) => s.shares === "0" && s.fundsOut === "true" && s.cron === "off", delay + 90);
    const exited = (await collect(from)).find((e) => e.event === "Exited" && e.sharesLeft === "0");
    run.exitedSecondsBeforeEta = exited ? op.eta - exited.time : null;
    run.ok = run.ok && run.exitedSecondsBeforeEta > 0;
    console.log("exited seconds before eta:", run.exitedSecondsBeforeEta);
    // leave the operation open for `redeposit` (only after a plain exit), otherwise close it
    if (name !== "exit") { run.cancelTx = cancel(op.id); await sleep(20); }
  } else if (name === "redeposit") {
    const open = state.runs.filter((r) => r.name === "exit").at(-1).ops[0];
    await deposit();
    await expect("re-armed and exited again", (s) => s.shares === "0" && s.fundsOut === "true", 90);
    run.cancelTx = cancel(open.id);
    await expect("operation closed", (s) => !s.timed.includes(open.id), 60);
  } else if (name === "standdown") {
    needFunds();
    const op = await schedule(dangerous(), 180);
    run.ops.push(op);
    await expect("armed with cron", (s) => s.cron === "on", 60);
    await sleep(20);
    run.cancelTx = cancel(op.id);
    await expect("stood down", (s) => s.cron === "off", 60);
    await sleep(150); // past the time the exit would have fired
    run.ok = run.ok && (await snapshot()).shares === run.before.shares;
  } else if (name === "drill") {
    console.log("drill", send(BASE, addr("vault"), "drill()").hash);
    const nonce = (await read(BASE, addr("vault"), "drillNonce()(uint256)"))[0];
    let status = "1";
    for (let i = 0; i < 30 && status === "1"; i++) { await sleep(5); status = (await read(BASE, addr("vault"), "drillStatus(uint256)(uint8)", nonce))[0]; }
    run.ok = status === "2";
  } else throw new Error("unknown scenario " + name);

  run.after = await snapshot();
  run.events = await collect(from);
  state.runs.push(run);
  save();
  console.log("after", JSON.stringify(run.after));
  const t0 = run.events[0]?.time;
  for (const e of run.events) console.log(`+${e.time - t0}s ${e.chain} ${e.event} ${e.dangerous ?? e.cron ?? e.sharesLeft ?? ""} ${e.tx}`);
  console.log(name, run.ok ? "PASSED" : "FAILED");
}

(async () => {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "deploy") await deploy();
  else if (cmd === "sandbox") await sandbox();
  else if (cmd === "sandbox-run") await sandboxRun(arg);
  else if (cmd === "status") console.log(await snapshot());
  else if (cmd === "scenario") await scenario(arg);
  else if (cmd === "cancel") console.log(cancel(arg));
  else if (cmd === "deposit") await deposit();
  else if (cmd === "withdraw") console.log(send(BASE, addr("vault"), "withdraw()").hash);
  else console.log("usage: deploy | status | scenario <name> | cancel <opId> | deposit | withdraw");
})().catch((e) => { console.error(redact(e.message)); process.exit(1); });
