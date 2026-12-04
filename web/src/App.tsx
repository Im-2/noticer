import { useEffect, useState, type ReactNode } from "react";
import { encodeFunctionData, parseEther, toHex, zeroHash, type Hex } from "viem";
import { protocolAbi, timelockAbi, tokenAbi, vaultAbi } from "./abi";
import { ADDR, addressUrl, base, txUrl } from "./config";
import { useNoticer, type Pending, type Status } from "./data";
import type { Entry } from "./logs";
import { useWallet, type Wallet } from "./wallet";
import { amount, clock, describeCall, describeEvent, duration, percent, short } from "./words";

type Data = ReturnType<typeof useNoticer>;

function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const Link = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">{children}</a>
);

function Stat({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "good" | "bad" | "warn" }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <strong className={tone}>{value}</strong>
      {note && <span className="note">{note}</span>}
    </div>
  );
}

function headline(s: Status, pending: Pending[] | null): { text: string; tone: "good" | "warn" | "bad" } {
  if (s.reactiveDebt > 0n || s.vaultDebt > 0n) return { text: "Guard stopped: it is out of funds", tone: "bad" };
  if (s.shares === 0n) return { text: s.fundsOut ? "Funds moved to safety" : "Nothing deposited", tone: "good" };
  if (s.emergency) return { text: "Exiting now: a change executed first", tone: "bad" };
  const armed = pending?.some((p) => p.exitAt !== null);
  return armed ? { text: "Armed: a dangerous change is pending", tone: "warn" } : { text: "Watching", tone: "good" };
}

function GuardStatus({ data }: { data: Data }) {
  const s = data.status;
  if (!s) {
    return (
      <section>
        <h2>Guard status</h2>
        <p className="muted">{data.errors.status ? `Could not read the chains: ${data.errors.status}` : "Reading both chains…"}</p>
      </section>
    );
  }
  const head = headline(s, data.pending);
  const drill = ["Never run", "Waiting for the answer", "Passed", "FAILED: no answer in time"][s.drillStatus];
  return (
    <section>
      <h2>Guard status</h2>
      <p className={`banner ${head.tone}`}>{head.text}</p>
      <div className="stats">
        <Stat label="Funds inside the guarded vault" value={`${amount(s.assets)} DEMO`}
          note={s.shares > 0n && s.maxRedeem < s.shares ? "Only part can be withdrawn right now (low liquidity)" : "Can only ever go back to the owner"} />
        <Stat label="Guard fuel on Reactive Lasna" value={`${amount(s.reactiveReserve)} lREACT`}
          tone={s.reactiveDebt > 0n ? "bad" : undefined}
          note={s.reactiveDebt > 0n ? `In debt: ${amount(s.reactiveDebt, 6)}` : s.cronTopic === 0n ? "Timer off, not spending" : "Timer running"} />
        <Stat label="Callback fuel on Base Sepolia" value={`${amount(s.vaultReserve, 6)} ETH`}
          tone={s.vaultDebt > 0n ? "bad" : undefined}
          note={s.vaultDebt > 0n ? `In debt: ${amount(s.vaultDebt, 6)}` : "No debt"} />
        <Stat label="Last passed drill" value={s.lastDrill ? clock(s.lastDrill) : "None yet"}
          tone={s.drillStatus === 3 ? "bad" : undefined} note={`Latest drill: ${drill}`} />
      </div>
      <h3>Rules, in plain words</h3>
      <ul className="rules">
        {s.rule.listed && (
          <li>Changing the protocol fee to <b>{s.rule.hasCeiling ? `${percent(s.rule.ceiling)} or less` : "any value"}</b> is harmless.</li>
        )}
        <li><b>Everything else is dangerous</b>, including calls the guard does not recognise.</li>
        <li>For a dangerous change, funds start leaving <b>{duration(s.margin)}</b> before it can execute, or at once if there is less time than that.</li>
        <li>If the change is cancelled, the guard stands down.</li>
      </ul>
      <p className="muted small">
        Owner <Link href={addressUrl("base", s.owner)}>{short(s.owner)}</Link> · Vault{" "}
        <Link href={addressUrl("base", ADDR.vault)}>{short(ADDR.vault)}</Link> · Guard on Lasna{" "}
        <Link href={addressUrl("lasna", ADDR.reactive)}>{short(ADDR.reactive)}</Link> · Timelock{" "}
        <Link href={addressUrl("base", ADDR.timelock)}>{short(ADDR.timelock)}</Link> · Demo protocol{" "}
        <Link href={addressUrl("base", ADDR.protocol)}>{short(ADDR.protocol)}</Link>
      </p>
    </section>
  );
}

function Countdown({ to, now, done }: { to: number; now: number; done: string }) {
  return <>{to > now ? `in ${duration(to - now)}` : done}</>;
}

function PendingChanges({ data, wallet, run }: { data: Data; wallet: Wallet; run: Runner }) {
  const now = useNow();
  const { pending } = data;
  return (
    <section>
      <h2>Pending changes</h2>
      {pending === null ? (
        <p className="muted">{data.errors.history ? "Could not read the history yet." : "Reading history…"}</p>
      ) : pending.length === 0 ? (
        <p className="muted">No admin change is waiting in the timelock.</p>
      ) : (
        <ul className="cards">
          {pending.map((p) => {
            const dangerous = p.calls.some((c) => c.dangerous);
            return (
              <li key={p.id} className="card">
                <span className={`tag ${dangerous ? "bad" : "good"}`}>{dangerous ? "Dangerous" : "Harmless"}</span>
                {p.calls.map((c) => <p key={c.index}>{describeCall(c.target, c.value, c.data)}</p>)}
                <dl>
                  <dt>Guard exit</dt>
                  <dd>
                    {!dangerous ? "Not needed" : p.exitAt === null ? "Not armed (the guard has not seen it)" :
                      data.status?.fundsOut ? "Funds are already out; re-arms on a new deposit" :
                      <Countdown to={p.exitAt} now={now} done="due now" />}
                  </dd>
                  <dt>Can execute</dt>
                  <dd><Countdown to={p.executableAt} now={now} done="any time now" /></dd>
                </dl>
                <p className="muted small">Operation {short(p.id)}</p>
                {wallet.roles.canceller && (
                  <button onClick={() => run("Cancel", () => wallet.send(ADDR.timelock, timelockAbi, "cancel", [p.id]))}>
                    Cancel this change
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Timeline({ data }: { data: Data }) {
  const [limit, setLimit] = useState(25);
  const sorted: Entry[] = [...data.entries].sort((a, b) => b.time - a.time || b.block - a.block || b.index - a.index);
  const reading = data.progress.base < 1 || data.progress.lasna < 1;
  return (
    <section>
      <h2>Timeline</h2>
      <p className="muted small">Newest first. “Reactive” rows are transactions the guard ran on Lasna by itself.</p>
      {data.errors.history && <p className="error">Could not read all events: {data.errors.history}. Retrying.</p>}
      {reading && (
        <p className="muted">
          Reading history in chunks… Base Sepolia {Math.floor(data.progress.base * 100)}%, Lasna {Math.floor(data.progress.lasna * 100)}%
        </p>
      )}
      {!reading && sorted.length === 0 && <p className="muted">No events yet.</p>}
      <ol className="timeline">
        {sorted.slice(0, limit).map((e) => (
          <li key={`${e.chain}${e.tx}${e.index}`}>
            <span className={`tag ${e.chain}`}>{e.chain === "lasna" ? "Reactive" : "Base"}</span>
            <span className="what">{describeEvent(e)}</span>
            <span className="when">{clock(e.time)}</span>
            <Link href={txUrl(e.chain, e.tx)}>{short(e.tx)}</Link>
          </li>
        ))}
      </ol>
      {sorted.length > limit && <button onClick={() => setLimit(limit + 50)}>Show older</button>}
    </section>
  );
}

type Runner = (label: string, action: () => Promise<Hex>) => void;
type Notice = { text: string; tone: "muted" | "good" | "error"; hash?: Hex };

function Actions({ data, wallet, run, busy }: { data: Data; wallet: Wallet; run: Runner; busy: boolean }) {
  const [value, setValue] = useState("100");
  const s = data.status;
  const { account, roles } = wallet;
  const isOwner = !!account && !!s && account.toLowerCase() === s.owner.toLowerCase();

  const deposit = () =>
    run("Deposit", async () => {
      const assets = parseEther(value);
      const allowance = await base.readContract({ address: ADDR.token, abi: tokenAbi, functionName: "allowance", args: [account!, ADDR.vault] });
      if (allowance < assets) await wallet.send(ADDR.token, tokenAbi, "approve", [ADDR.vault, assets]);
      return wallet.send(ADDR.vault, vaultAbi, "deposit", [assets]);
    });

  const schedule = (label: string, data: Hex) =>
    run(label, () =>
      wallet.send(ADDR.timelock, timelockAbi, "schedule", [ADDR.protocol, 0n, data, zeroHash, toHex(BigInt(Date.now()), { size: 32 }), 180n]));

  const valid = /^\d+(\.\d{1,18})?$/.test(value) && Number(value) > 0;

  return (
    <>
      <section>
        <h2>Owner actions</h2>
        {!wallet.available ? (
          <p className="muted">No browser wallet found. This page is read-only.</p>
        ) : !account ? (
          <button onClick={() => run("Connect", async () => { await wallet.connect(); return "0x"; })}>Connect wallet</button>
        ) : !isOwner ? (
          <p className="muted">Connected as {short(account)}. Only the owner can deposit, withdraw or drill.</p>
        ) : (
          <>
            <p className="muted small">Connected as the owner. Wallet balance: {s ? amount(s.ownerTokens) : "…"} DEMO.</p>
            <div className="row">
              <input aria-label="Amount of DEMO to deposit" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
              <button disabled={busy || !valid} onClick={deposit}>Deposit</button>
              <button disabled={busy} onClick={() => run("Withdraw", () => wallet.send(ADDR.vault, vaultAbi, "withdraw"))}>Withdraw all</button>
              <button disabled={busy} onClick={() => run("Drill", () => wallet.send(ADDR.vault, vaultAbi, "drill"))}>Run drill</button>
            </div>
          </>
        )}
      </section>
      <section>
        <h2>Demo panel</h2>
        <p className="muted small">
          The protocol here is a <b>demo</b>, not a real one. Changes are scheduled through its timelock with a 180 second delay.
          To cancel one, use the button on its card above.
        </p>
        {!account || !roles.proposer ? (
          <p className="muted">Read-only: scheduling needs a connected wallet with the proposer role.</p>
        ) : (
          <div className="row">
            <button disabled={busy} onClick={() => schedule("Harmless change", encodeFunctionData({ abi: protocolAbi, functionName: "setFee", args: [50n] }))}>
              Schedule a harmless change
            </button>
            <button disabled={busy} onClick={() => schedule("Dangerous change", encodeFunctionData({ abi: protocolAbi, functionName: "setOracle", args: [account] }))}>
              Schedule a dangerous change
            </button>
          </div>
        )}
      </section>
    </>
  );
}

export default function App() {
  const data = useNoticer();
  const wallet = useWallet();
  const now = useNow();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);

  const run: Runner = async (label, action) => {
    setBusy(true);
    setNotice({ text: `${label}: confirm in your wallet, then wait…`, tone: "muted" });
    try {
      const hash = await action();
      setNotice(hash === "0x" ? null : { text: `${label}: confirmed.`, tone: "good", hash });
      data.refresh();
    } catch (e) {
      const message = (e as { shortMessage?: string }).shortMessage ?? (e as Error).message;
      setNotice({ text: `${label} failed: ${message}`, tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const age = data.updatedAt ? now - Math.floor(data.updatedAt / 1000) : null;

  return (
    <main>
      <header>
        <h1>Noticer</h1>
        <p>Protocols give you a notice period before they change the rules. Noticer makes sure you use it.</p>
        <p className="muted small">
          Testnets only (Base Sepolia and Reactive Lasna). This page only reads and signs; the automation runs on Reactive without it.
          {age !== null && ` Status read ${duration(age)} ago.`}
        </p>
        {data.status && data.errors.status && <p className="error">Live updates are failing: {data.errors.status}. Showing the last values read.</p>}
      </header>
      {notice && (
        <p className={`notice ${notice.tone}`} role="status">
          {notice.text} {notice.hash && <Link href={txUrl("base", notice.hash)}>View transaction</Link>}
        </p>
      )}
      <GuardStatus data={data} />
      <PendingChanges data={data} wallet={wallet} run={run} />
      <Actions data={data} wallet={wallet} run={run} busy={busy} />
      <Timeline data={data} />
    </main>
  );
}
