import { useEffect, useState, type ReactNode } from "react";
import { encodeFunctionData, parseEther, toHex, zeroHash, type Hex } from "viem";
import { protocolAbi, timelockAbi, tokenAbi, vaultAbi } from "../abi";
import { ADDR, addressUrl, base, txUrl } from "../config";
import { useNoticer, type Pending, type Status } from "../data";
import type { Entry } from "../logs";
import Replay from "../Replay";
import TryIt from "../TryIt";
import { Ext as Link, GITHUB, Reveal, Wordmark } from "../ui";
import { useWallet, type Wallet } from "../wallet";
import { amount, clock, describeCall, describeEvent, duration, percent, short } from "../words";

type Data = ReturnType<typeof useNoticer>;

function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function Stat({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "good" | "bad" | "warn" }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <strong className={tone}>{value}</strong>
      {note && <span className="note">{note}</span>}
    </div>
  );
}

type Mood = { title: string; detail: string; tone: "good" | "warn" | "bad"; art: "calm" | "alert" };

function mood(s: Status, now: number): Mood {
  const m = (title: string, detail: string, tone: Mood["tone"]): Mood =>
    ({ title, detail, tone, art: tone === "good" ? "calm" : "alert" });
  if (s.reactiveDebt > 0n || s.vaultDebt > 0n) return m("Out of fuel", "The guard has stopped until its debt is paid.", "bad");
  if (s.shares === 0n) {
    return s.fundsOut
      ? m("Funds returned", "Everything is back with the owner. A new deposit is guarded again.", "good")
      : m("Nothing deposited", "There is nothing to guard yet.", "good");
  }
  if (s.emergency) return m("Exiting", "A dangerous change executed first. The guard keeps asking until the funds are out.", "bad");
  if (s.armed.some((at) => at <= now)) return m("Exiting", "The exit is due. The guard is moving the funds out.", "warn");
  if (s.armed.length) return m("Change pending", "A dangerous change is waiting. The funds leave before it can execute.", "warn");
  return m("Guarding", "Funds are inside and no dangerous change is waiting.", "good");
}

const STAGES = ["Funds guarded", "Change pending", "Exiting", "Funds returned"];

function StateFlow({ title }: { title: string }) {
  const at = ["Guarding", "Change pending", "Exiting", "Funds returned"].indexOf(title);
  return (
    <ol className="states" aria-label="Where the guard is now">
      {STAGES.map((name, i) => (
        <li key={name} className={i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>{name}</li>
      ))}
    </ol>
  );
}

const ART_ALT = {
  calm: "The lookout watches calmly through a spyglass.",
  alert: "The lookout holds up a letter marked with an hourglass.",
};

function GuardStatus({ data }: { data: Data }) {
  const now = useNow();
  const s = data.status;
  if (!s) {
    return (
      <section className="panel" aria-busy="true">
        <p className="eyebrow">Guard status</p>
        {data.errors.status ? (
          <p className="error">Could not read the chains: {data.errors.status}. Retrying.</p>
        ) : (
          <>
            <h1 className="status-title">Reading both chains…</h1>
            <p className="muted">This takes a few seconds.</p>
            <div className="stats">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" />)}</div>
          </>
        )}
      </section>
    );
  }
  const head = mood(s, now);
  const drill = ["Never run", "Waiting for the answer", "Passed", "FAILED: no answer in time"][s.drillStatus];
  return (
    <Reveal as="section" className="panel">
      <div className="status-top">
        <div>
          <p className="eyebrow">Guard status</p>
          <h1 className={`status-title ${head.tone}`} role="status">{head.title}</h1>
          <p className="muted">{head.detail}</p>
        </div>
        <img src={`/art/status-${head.art}.svg`} width="240" height="190" alt={ART_ALT[head.art]} />
      </div>
      <StateFlow title={head.title} />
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
    </Reveal>
  );
}

function Rules({ data }: { data: Data }) {
  const s = data.status;
  if (!s) return null;
  const places = [
    ["Owner", "base", s.owner], ["Vault", "base", ADDR.vault], ["Guard on Lasna", "lasna", ADDR.reactive],
    ["Timelock", "base", ADDR.timelock], ["Demo protocol", "base", ADDR.protocol],
  ] as const;
  return (
    <Reveal as="section" className="panel">
      <h2>Rules, in plain words</h2>
      <ul className="rules">
        {s.rule.listed && (
          <li>Changing the protocol fee to <b>{s.rule.hasCeiling ? `${percent(s.rule.ceiling)} or less` : "any value"}</b> is harmless.</li>
        )}
        <li><b>Everything else is dangerous</b>, including calls the guard does not recognise.</li>
        <li>For a dangerous change, funds start leaving <b>{duration(s.margin)}</b> before it can execute, or at once if there is less time than that.</li>
        <li>If the change is cancelled, the guard stands down.</li>
      </ul>
      <ul className="addresses">
        {places.map(([name, chain, a]) => (
          <li key={name}><Link href={addressUrl(chain, a)}>{name} {short(a)} ↗</Link></li>
        ))}
      </ul>
    </Reveal>
  );
}

function Progress({ data }: { data: Data }) {
  return (
    <div className="progress" role="status">
      <p className="muted">Checking for newer events. What is shown may be a little behind until this finishes.</p>
      {([["Base Sepolia", data.progress.base], ["Lasna", data.progress.lasna]] as const).map(([name, f]) => (
        <div key={name}>
          <span>{name}</span>
          <span className="bar"><i style={{ display: "block", width: "100%", transform: `scaleX(${f})` }} /></span>
          <span>{Math.floor(f * 100)}%</span>
        </div>
      ))}
    </div>
  );
}

function Countdown({ to, now, done }: { to: number; now: number; done: string }) {
  return <>{to > now ? `in ${duration(to - now)}` : done}</>;
}

function PendingChanges({ data, wallet, run }: { data: Data; wallet: Wallet; run: Runner }) {
  const now = useNow();
  const { pending } = data;
  return (
    <Reveal as="section" className="panel">
      <div className="section-head"><h2>Pending changes</h2></div>
      {pending !== null && (data.progress.base < 1 || data.progress.lasna < 1) && <Progress data={data} />}
      {pending === null ? (
        data.errors.history ? <p className="error">Could not read the history yet. Retrying.</p> : <Progress data={data} />
      ) : pending.length === 0 ? (
        <p className="empty">No admin change is waiting in the timelock.</p>
      ) : (
        <ul className="cards">
          {pending.map((p, i) => {
            const dangerous = p.calls.some((c) => c.dangerous);
            return (
              <Reveal as="li" order={Math.min(i, 5)} key={p.id}><div className="card">
                <span className={`tag ${dangerous ? "bad" : "good"}`}>{dangerous ? "Dangerous" : "Harmless"}</span>
                {p.calls.map((c) => <p className="what-change" key={c.index}>{describeCall(c.target, c.value, c.data)}</p>)}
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
                  <button className="btn ghost" onClick={() => run("Cancel", () => wallet.send(ADDR.timelock, timelockAbi, "cancel", [p.id]))}>
                    Cancel this change
                  </button>
                )}
              </div></Reveal>
            );
          })}
        </ul>
      )}
    </Reveal>
  );
}

function Timeline({ data }: { data: Data }) {
  const [limit, setLimit] = useState(15);
  const sorted: Entry[] = [...data.entries].sort((a, b) => b.time - a.time || b.block - a.block || b.index - a.index);
  const reading = data.progress.base < 1 || data.progress.lasna < 1;
  return (
    <Reveal as="section" className="panel">
      <div className="section-head">
        <h2>Timeline</h2>
        <p className="muted small">Newest first. “Reactive” rows are transactions the guard ran on Lasna by itself.</p>
      </div>
      {data.errors.history && <p className="error">Could not read all events: {data.errors.history}. Retrying.</p>}
      {reading && <Progress data={data} />}
      {!reading && sorted.length === 0 && <p className="empty">No events yet.</p>}
      <ol className="timeline">
        {sorted.slice(0, limit).map((e) => (
          <li key={`${e.chain}${e.tx}${e.index}`} className={e.chain}>
            <div className="what">{describeEvent(e)}</div>
            <div className="meta">
              <span className={`tag ${e.chain}`}>{e.chain === "lasna" ? "Reactive" : "Base"}</span>
              <span>{clock(e.time)}</span>
              <Link href={txUrl(e.chain, e.tx)}>{short(e.tx)} ↗</Link>
            </div>
          </li>
        ))}
      </ol>
      {sorted.length > limit && <button className="btn ghost" onClick={() => setLimit(limit + 40)}>Show older</button>}
    </Reveal>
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
  const tooMuch = valid && !!s && parseEther(value) > s.ownerTokens;

  return (
    <div className="two">
      <Reveal as="section" className="panel">
        <div className="section-head"><h2>Owner actions</h2></div>
        {!wallet.available ? (
          <p className="muted">No browser wallet found. This page is read-only.</p>
        ) : !account ? (
          <button className="btn" onClick={() => run("Connect", async () => { await wallet.connect(); return "0x"; })}>Connect wallet</button>
        ) : !isOwner ? (
          <p className="muted">Connected as {short(account)}. Only the owner can deposit, withdraw or drill.</p>
        ) : (
          <>
            <p className="muted small">Connected as the owner. Wallet balance: {s ? amount(s.ownerTokens) : "…"} DEMO.</p>
            <div className="row">
              <input aria-label="Amount of DEMO to deposit" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
              <button className="btn" disabled={busy || !valid || tooMuch} onClick={deposit}>Deposit</button>
              <button className="btn" disabled={busy} onClick={() => run("Withdraw", () => wallet.send(ADDR.vault, vaultAbi, "withdraw"))}>Withdraw all</button>
              <button className="btn" disabled={busy} onClick={() => run("Drill", () => wallet.send(ADDR.vault, vaultAbi, "drill"))}>Run drill</button>
            </div>
            {tooMuch && <p className="muted small">Deposit is off: the amount is more than the wallet balance.</p>}
          </>
        )}
      </Reveal>
      <Reveal as="section" order={1} className="panel">
        <div className="section-head"><h2>Demo panel</h2></div>
        <p className="muted small">
          The protocol here is a <b>demo</b>, not a real one. Changes are scheduled through its timelock with a 180 second delay.
          To cancel one, use the button on its card above.
        </p>
        {!account || !roles.proposer ? (
          <p className="muted">Read-only: scheduling needs a connected wallet with the proposer role.</p>
        ) : (
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => schedule("Harmless change", encodeFunctionData({ abi: protocolAbi, functionName: "setFee", args: [50n] }))}>
              Schedule a harmless change
            </button>
            <button className="btn" disabled={busy} onClick={() => schedule("Dangerous change", encodeFunctionData({ abi: protocolAbi, functionName: "setOracle", args: [account] }))}>
              Schedule a dangerous change
            </button>
          </div>
        )}
      </Reveal>
    </div>
  );
}

export default function Dashboard() {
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
    <main className="dash">
      <header className="dash-head">
        <nav className="nav" aria-label="Main">
          <Wordmark />
          <div className="nav-links">
            <Link href={`${GITHUB}/blob/main/EVIDENCE.md`}>Evidence</Link>
            <Link href={GITHUB}>GitHub</Link>
          </div>
          <a className="btn small" href="/">About</a>
        </nav>
        <h1 className="intro">Watch Noticer rescue a testnet demo deposit: press Play for a recorded run, then try one yourself.</h1>
        <p className="small">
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
      <Replay />
      <TryIt wallet={wallet} />
      <header className="dash-head">
        <h2>The owner's own guard</h2>
        <p className="small">Everything below is the original deployment, which only its owner can operate.</p>
      </header>
      <GuardStatus data={data} />
      <PendingChanges data={data} wallet={wallet} run={run} />
      <Rules data={data} />
      <Actions data={data} wallet={wallet} run={run} busy={busy} />
      <Timeline data={data} />
    </main>
  );
}
