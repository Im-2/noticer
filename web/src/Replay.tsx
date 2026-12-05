import { useEffect, useState } from "react";
import { txUrl } from "./config";
import { Ext } from "./ui";
import { duration, short } from "./words";

// A recording of runs made on 4 December 2026. Hashes are in EVIDENCE.md; times are the block timestamps
// of those transactions (seconds since 1970). Nothing here is read or generated live.
type Step = { title: string; text: string; chain: "base" | "lasna"; time: number; tx?: string };
type Run = { name: string; summary: string; steps: Step[] };

const RUNS: Run[] = [
  {
    name: "Exited",
    summary: "A dangerous change. The funds were out 51 seconds before it could execute.",
    steps: [
      { title: "Deposit", chain: "base", time: 1796404440, tx: "0xeb7dfa7c50a19693a733c0155adc457542b61c9904ad6f4ad84dd38e89f5af9b",
        text: "The owner put 1,000 demo tokens into the guarded vault." },
      { title: "Change announced", chain: "base", time: 1796405010, tx: "0xc03e5d1587dcf1cff71676d47362971a0b371778d2d5170affc54d6dc8dfd951",
        text: "The protocol scheduled a new price oracle in its timelock. It could execute 180 seconds later." },
      { title: "Judged dangerous", chain: "lasna", time: 1796405009, tx: "0x6f7232e48e743c32364139cd87eda2761ed7a8a9a09b491eb4093565b6e69858",
        text: "The guard read the announcement, found no rule allowing it, and armed itself." },
      { title: "Countdown", chain: "lasna", time: 1796405009, tx: "0x6f7232e48e743c32364139cd87eda2761ed7a8a9a09b491eb4093565b6e69858",
        text: "The guard started its own 10 second timer on chain and waited until 60 seconds before the change could execute." },
      { title: "Exit requested", chain: "lasna", time: 1796405137, tx: "0x80f5df78b81d6d8ad7bd4f7525abc5428e0c91511d84495688d67ae4588d16d7",
        text: "Time was up. The guard sent a callback asking the vault to get out." },
      { title: "Funds with the owner", chain: "base", time: 1796405139, tx: "0xc1769b9be349a599b914822d0b19d04a66d600854320fb35b65573c2a030a87d",
        text: "The vault withdrew everything to the owner, 51 seconds before the change could execute." },
    ],
  },
  {
    name: "Ignored",
    summary: "A harmless change. The funds stayed where they were.",
    steps: [
      { title: "Deposit", chain: "base", time: 1796404440, tx: "0xeb7dfa7c50a19693a733c0155adc457542b61c9904ad6f4ad84dd38e89f5af9b",
        text: "The owner put 1,000 demo tokens into the guarded vault." },
      { title: "Change announced", chain: "base", time: 1796404773, tx: "0x5b821553f616c20a080baa0fcee946961d121e80e72c1857c1a56e5417ecebc1",
        text: "The protocol scheduled a fee change to 0.50% in its timelock." },
      { title: "Judged harmless", chain: "lasna", time: 1796404772, tx: "0x5162511528e21d2b8dc103bd3502089bb50c1e47078d1e06441957479835fb25",
        text: "The guard's rule allows fees up to 1.00%, so it did nothing: no timer, no callback." },
      { title: "Funds stayed", chain: "base", time: 1796404833,
        text: "Checked 60 seconds later: the deposit was still inside. There is no transaction for this step, because nothing happened." },
    ],
  },
  {
    name: "Stood down",
    summary: "A dangerous change that was cancelled in time. The funds never moved.",
    steps: [
      { title: "Deposit", chain: "base", time: 1796407580, tx: "0x21e99708b43592479f5f35f35f482429f1e2066183f79675f357a0a50b4365e8",
        text: "The owner put the demo tokens back into the guarded vault." },
      { title: "Change announced", chain: "base", time: 1796407682, tx: "0x3be7d1924eb3d830836bf956812db3153e4b883eaeb81ad08308bb4bdfd061b6",
        text: "The protocol scheduled a new price oracle, executable 180 seconds later." },
      { title: "Judged dangerous", chain: "lasna", time: 1796407682, tx: "0xed11b9056239aecadb97b64c6a51bcbc89877a1863adfd88299a5e09618cf44d",
        text: "The guard armed itself and started its timer." },
      { title: "Change cancelled", chain: "base", time: 1796407721, tx: "0x4ffde852b92aea463d8dfdb6f2db57f6fd440fcf38c631fcac1180659f7f2d21",
        text: "The protocol's admin cancelled the change." },
      { title: "Guard stood down", chain: "lasna", time: 1796407719, tx: "0x5c0a31431fe1ecfef82ca7a487cc79083ecfb6099a1245e7b1a6cbc0610f5084",
        text: "The guard saw the cancellation, stopped its timer and left the deposit alone." },
    ],
  },
];

const CHAIN = { base: "Base Sepolia", lasna: "Reactive Lasna" };
const utc = (t: number) => `${new Date(t * 1000).toISOString().slice(11, 19)} UTC`;

function gap(steps: Step[], i: number) {
  if (i === 0) return "Start of the run";
  const seconds = steps[i].time - steps[i - 1].time;
  // the two chains stamp blocks with their own clocks, which differ by a second or two
  return seconds > 0 ? `${duration(seconds)} after the step before` : "Within seconds of the step before";
}

export default function Replay() {
  const [run, setRun] = useState(0);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const steps = RUNS[run].steps;
  const now = steps[step];
  const last = step === steps.length - 1;

  useEffect(() => {
    if (!playing) return;
    if (last) return setPlaying(false);
    const id = setTimeout(() => setStep((s) => s + 1), 3000);
    return () => clearTimeout(id);
  }, [playing, step, last]);

  const pick = (i: number) => {
    setRun(i);
    setStep(0);
    setPlaying(false);
  };
  const go = (i: number) => {
    setStep(i);
    setPlaying(false);
  };

  return (
    <section className="panel replay" aria-labelledby="replay-title">
      <div className="section-head">
        <h2 id="replay-title">Watch a real rescue</h2>
        <p className="muted small">A recording of real testnet runs from 4 December 2026. No wallet needed. Not live.</p>
      </div>
      <div className="row tabs" role="group" aria-label="Recorded runs">
        {RUNS.map((r, i) => (
          <button key={r.name} className="tab" aria-pressed={i === run} onClick={() => pick(i)}>{r.name}</button>
        ))}
      </div>
      <p className="muted">{RUNS[run].summary}</p>
      <ol className="track">
        {steps.map((s, i) => (
          <li key={s.title} className={`${s.chain} ${i < step ? "done" : i === step ? "now" : ""}`}>
            <button onClick={() => go(i)} aria-current={i === step ? "step" : undefined}>
              <span className="dot">{i + 1}</span>
              <span className="name">{s.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="card replay-card" aria-live="polite" key={`${run}-${step}`}>
        <span className={`tag ${now.chain}`}>{CHAIN[now.chain]}</span>
        <h3>{step + 1}. {now.title}</h3>
        <p>{now.text}</p>
        <p className="muted small">
          {utc(now.time)} · {gap(steps, step)}
          {now.tx && <> · <Ext href={txUrl(now.chain, now.tx)}>Transaction {short(now.tx)} ↗</Ext></>}
        </p>
      </div>
      <div className="row">
        <button className="btn" onClick={() => { if (last) setStep(0); setPlaying(!playing); }}>
          {playing ? "Pause" : last ? "Play again" : "Play"}
        </button>
        <button className="btn ghost" disabled={step === 0} onClick={() => go(step - 1)}>Back</button>
        <button className="btn ghost" disabled={last} onClick={() => go(step + 1)}>Next step</button>
      </div>
    </section>
  );
}
