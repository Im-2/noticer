import { useCallback, useEffect, useState } from "react";
import { createWalletClient, custom, parseAbi, zeroHash, type Address, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { protocolAbi, reactiveAbi, serviceAbi, timelockAbi, vaultAbi } from "./abi";
import { ADDR, addressUrl, base, reactive, txUrl } from "./config";
import { Ext } from "./ui";
import type { Wallet } from "./wallet";
import { duration, short } from "./words";

// The public sandbox: a second copy of the same contracts, owned by DemoSandbox (deployments/sandbox.json).
const BOX = {
  sandbox: "0x55692FEf383568A54a11001ffa03De0B1b61437b",
  timelock: "0x71fa0d586fb7B8105c4b8Eba6d141F9D479299Be",
  protocol: "0x882654C67fD1565de1d929DbA45175Ead21Ae29D",
  reactive: "0x62338c31655F4E4636C86AA1d0a5c885c70b7D73",
  vault: "0xe2563a71159Ef8AEb90Bd936C97Eb69C67Cf2DbF",
} as const satisfies Record<string, Address>;

const boxAbi = parseAbi([
  "event RunStarted(uint256 indexed run, address indexed visitor, bytes32 opId, bool dangerous)",
  "function startHarmless() returns (bytes32)",
  "function startDangerous() returns (bytes32)",
  "function cancel()",
  "function currentOp() view returns (bytes32)",
  "function readyAt() view returns (uint256)",
]);

// below these the guard might stop part way through a run (a dangerous run has cost about 0.22 lREACT)
const LOW_LREACT = 5n * 10n ** 17n;
const LOW_ETH = 5n * 10n ** 14n;

async function readBox() {
  const guard = { address: BOX.reactive, abi: reactiveAbi } as const;
  const [op, readyAt, shares, vaultReserve, vaultDebt] = await Promise.all([
    base.readContract({ address: BOX.sandbox, abi: boxAbi, functionName: "currentOp" }),
    base.readContract({ address: BOX.sandbox, abi: boxAbi, functionName: "readyAt" }),
    base.readContract({ address: BOX.protocol, abi: protocolAbi, functionName: "balanceOf", args: [BOX.vault] }),
    base.readContract({ address: ADDR.proxy, abi: serviceAbi, functionName: "reserves", args: [BOX.vault] }),
    base.readContract({ address: ADDR.proxy, abi: serviceAbi, functionName: "debt", args: [BOX.vault] }),
  ]);
  const [reserve, debt, fundsOut, guardOp] = await Promise.all([
    reactive.readContract({ address: ADDR.system, abi: serviceAbi, functionName: "reserves", args: [BOX.reactive] }),
    reactive.readContract({ address: ADDR.system, abi: serviceAbi, functionName: "debt", args: [BOX.reactive] }),
    reactive.readContract({ ...guard, functionName: "fundsOut" }),
    reactive.readContract({ ...guard, functionName: "ops", args: [op] }),
  ]);
  const timelock = { address: BOX.timelock, abi: timelockAbi } as const;
  const [opState, executableAt] = op === zeroHash ? [0, 0n] : await Promise.all([
    base.readContract({ ...timelock, functionName: "getOperationState", args: [op] }),
    base.readContract({ ...timelock, functionName: "getTimestamp", args: [op] }),
  ]);
  // the last half hour or so of Base blocks: enough to link the latest run
  const head = await base.getBlockNumber();
  const range = { fromBlock: head - 9000n, toBlock: head };
  const [started, exited] = await Promise.all([
    base.getContractEvents({ address: BOX.sandbox, abi: boxAbi, eventName: "RunStarted", ...range }),
    base.getContractEvents({ address: BOX.vault, abi: vaultAbi, eventName: "Exited", ...range }),
  ]);
  const run = started.filter((e) => e.args.opId === op).at(-1);
  return {
    op, readyAt: Number(readyAt), shares, opState, executableAt: Number(executableAt),
    guardState: guardOp[0], exitAt: Number(guardOp[3]), fundsOut, reserve,
    lowFuel: debt > 0n || vaultDebt > 0n || reserve < LOW_LREACT || vaultReserve < LOW_ETH,
    dangerous: run?.args.dangerous,
    startTx: run?.transactionHash as Hex | undefined,
    exitTx: exited.filter((e) => e.args.opId === op).at(-1)?.transactionHash as Hex | undefined,
  };
}
type Box = Awaited<ReturnType<typeof readBox>>;

/** What the latest run is doing, and how far along the four stages it is. */
function story(b: Box, now: number): { at: number; text: string } {
  if (b.op === zeroHash) return { at: -1, text: "No run yet. You can be the first." };
  if (b.opState === 0) return { at: -1, text: "The last change was cancelled. The guard stood down." };
  const dangerous = b.dangerous ?? b.guardState !== 0;
  if (!dangerous) return { at: 0, text: "The last change was harmless (a 0.50% fee). The guard ignored it and the funds stay." };
  if (b.shares === 0n) return { at: 3, text: "The dangerous change is still waiting, and the funds are already out." };
  if (b.guardState === 0) return { at: 1, text: "Change announced. Waiting for the guard on Reactive to see it." };
  if (b.exitAt > now) return { at: 1, text: `Dangerous change pending. The guard exits in ${duration(b.exitAt - now)}.` };
  return { at: 2, text: "Time is up. The guard has sent, or is sending, the exit." };
}

const STAGES = ["Funds in vault", "Change announced", "Exiting", "Funds out"];

async function addBaseSepolia() {
  const wallet = createWalletClient({ transport: custom(window.ethereum!) });
  try {
    await wallet.switchChain({ id: baseSepolia.id });
  } catch {
    await wallet.addChain({ chain: baseSepolia });
    await wallet.switchChain({ id: baseSepolia.id });
  }
}

export default function TryIt({ wallet }: { wallet: Wallet }) {
  const [box, setBox] = useState<Box | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean; hash?: Hex } | null>(null);
  const [gas, setGas] = useState<bigint | null>(null);

  const refresh = useCallback(
    () => readBox().then((b) => { setBox(b); setFailed(false); }, () => setFailed(true)),
    [],
  );
  useEffect(() => {
    refresh();
    const poll = setInterval(refresh, 6000);
    const clock = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => { clearInterval(poll); clearInterval(clock); };
  }, [refresh]);
  useEffect(() => {
    if (wallet.account) base.getBalance({ address: wallet.account }).then(setGas, () => {});
  }, [wallet.account, box?.op]);

  const run = async (label: string, action: () => Promise<Hex | void>) => {
    setBusy(true);
    setMessage({ text: `${label}: confirm in your wallet, then wait…` });
    try {
      const hash = await action();
      setMessage(hash ? { text: `${label}: confirmed. Watch the stages above.`, hash } : null);
      await refresh();
    } catch (e) {
      setMessage({ text: `${label} failed: ${(e as { shortMessage?: string }).shortMessage ?? (e as Error).message}`, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const send = (label: string, fn: "startHarmless" | "startDangerous" | "cancel") =>
    run(label, () => wallet.send(BOX.sandbox, boxAbi, fn));

  const s = box ? story(box, now) : null;
  const wait = box ? Math.max(0, box.readyAt - now) : 0;
  const canStart = !!box && !!wallet.account && !busy && wait === 0 && !box.lowFuel;
  const pending = !!box && (box.opState === 1 || box.opState === 2);

  return (
    <section className="panel" aria-labelledby="try-title">
      <div className="section-head">
        <h2 id="try-title">Try it yourself, live</h2>
        <p className="muted small">
          A public sandbox: a separate copy of the same contracts with free demo tokens. Any wallet can announce a change
          and watch the guard react. A dangerous run takes about 2 minutes.
        </p>
      </div>

      {!box ? (
        failed ? <p className="error">Could not read the sandbox. Retrying.</p> : <div className="skeleton" aria-busy="true" />
      ) : (
        <>
          <ol className="states" aria-label="Latest sandbox run">
            {STAGES.map((name, i) => (
              <li key={name} className={i === s!.at ? "now" : ""} aria-current={i === s!.at ? "step" : undefined}>{name}</li>
            ))}
          </ol>
          <p className="sandbox-now" role="status">{s!.text}</p>
          <p className="muted small">
            {box.startTx && <><Ext href={txUrl("base", box.startTx)}>Announcement {short(box.startTx)} ↗</Ext> · </>}
            {box.exitTx && <><Ext href={txUrl("base", box.exitTx)}>Exit {short(box.exitTx)} ↗</Ext> · </>}
            <Ext href={addressUrl("lasna", BOX.reactive)}>Sandbox guard on Lasna ↗</Ext> ·{" "}
            <Ext href={addressUrl("base", BOX.sandbox)}>Sandbox contract ↗</Ext>
          </p>

          {box.lowFuel && (
            <p className="error">The sandbox is low on fuel, so new runs are switched off. The replay above still works.</p>
          )}
          {wait > 0 && <p className="muted">One run at a time: the next can start in {duration(wait)}.</p>}

          {!wallet.available ? (
            <p className="empty">To start a run you need a browser wallet. Without one you can still watch here and use the replay.</p>
          ) : !wallet.account ? (
            <button className="btn" onClick={() => run("Connect", async () => { await wallet.connect(); })}>Connect wallet</button>
          ) : (
            <div className="row">
              <button className="btn" disabled={!canStart} onClick={() => send("Dangerous change", "startDangerous")}>Announce a dangerous change</button>
              <button className="btn" disabled={!canStart} onClick={() => send("Harmless change", "startHarmless")}>Announce a harmless change</button>
              <button className="btn ghost" disabled={busy || !pending} onClick={() => send("Cancel", "cancel")}>Cancel the change</button>
            </div>
          )}
          {wallet.account && gas === 0n && <p className="error">This wallet has no Base Sepolia test ETH. See step 2 below.</p>}
        </>
      )}
      {message && (
        <p className={message.bad ? "error" : "muted"} role="status">
          {message.text} {message.hash && <Ext href={txUrl("base", message.hash)}>View transaction</Ext>}
        </p>
      )}

      <h3 className="setup-title">First time?</h3>
      <ol className="setup">
        <li>
          Add the Base Sepolia test network to your wallet.{" "}
          {wallet.available && (
            <button className="tab" disabled={busy} onClick={() => run("Add network", async () => { await addBaseSepolia(); })}>Add Base Sepolia</button>
          )}
        </li>
        <li>
          Get a little free test ETH for gas. Faucets are listed in the{" "}
          <Ext href="https://docs.base.org/get-started/get-funds">Base documentation ↗</Ext>, for example the{" "}
          <Ext href="https://www.alchemy.com/faucets/base-sepolia">Alchemy faucet ↗</Ext> (needs a free account). Faucets
          have their own rules and limits.
        </li>
        <li>Connect, announce a change and watch. You pay only test gas; you never send tokens anywhere.</li>
      </ol>
    </section>
  );
}
