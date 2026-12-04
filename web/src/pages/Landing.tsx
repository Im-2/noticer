import { Ext, GITHUB, Reveal, Wordmark } from "../ui";

const BASE_TX = "https://sepolia.basescan.org/tx/";
const LASNA_TX = "https://lasna.reactscan.net/tx/";

// Every number and hash here is recorded in EVIDENCE.md. Add nothing that is not.
const STATS = [
  { value: "3 s", label: "from an event to the callback it triggered (one measured run)" },
  { value: "51 s", label: "to spare: funds were out before the change could execute" },
  { value: "30", label: "local contract tests passing" },
  { value: "7", label: "different scenarios run live on testnet" },
];

const STEPS = [
  { title: "A change is scheduled", text: "The protocol queues an admin change in its timelock. It cannot execute until the delay has passed." },
  { title: "Noticer judges it", text: "A reactive contract on Reactive Lasna reads the announcement. Harmless changes are ignored; dangerous ones start a countdown." },
  { title: "Funds leave first", text: "Before the change can execute, your deposit is withdrawn on Base Sepolia and sent to you, and only to you." },
];

const OUTCOMES = [
  { name: "Ignored", text: "A small fee change was scheduled. Noticer classed it as harmless and left the deposit where it was.",
    href: LASNA_TX + "0x5162511528e21d2b8dc103bd3502089bb50c1e47078d1e06441957479835fb25", link: "Decision on Reactive Lasna" },
  { name: "Exited", text: "An oracle swap was scheduled. The deposit was fully out 51 seconds before it could execute.",
    href: BASE_TX + "0xc1769b9be349a599b914822d0b19d04a66d600854320fb35b65573c2a030a87d", link: "Exit on Base Sepolia" },
  { name: "Stood down", text: "A dangerous change was cancelled in time. Noticer stopped watching it and the deposit never moved.",
    href: LASNA_TX + "0x5c0a31431fe1ecfef82ca7a487cc79083ecfb6099a1245e7b1a6cbc0610f5084", link: "Stand-down on Reactive Lasna" },
];

const LIMITS = [
  "It only sees changes that go through the timelock it watches. A key that can act directly gives no notice.",
  "It cannot beat a delay shorter than its own reaction loop.",
  "It can only take out what the protocol has available. Lent-out funds follow when they return.",
  "Only deposits made through the guarded vault are protected.",
  "It stops working if the guard runs out of fuel on either chain.",
  "This is a testnet demo against a demo protocol. It is unaudited. Do not use it with real money.",
];

function Hero() {
  return (
    <header className="hero">
      <nav className="nav" aria-label="Main">
        <Wordmark />
        <div className="nav-links">
          <a href="#how">How it works</a>
          <Ext href={`${GITHUB}/blob/main/EVIDENCE.md`}>Evidence</Ext>
          <Ext href={GITHUB}>GitHub</Ext>
        </div>
        <a className="btn small" href="/app">Open dashboard</a>
      </nav>
      <div className="hero-grid">
        <div>
          <h1 className="display">
            <span className="mask"><span>Protocols give notice.</span></span>
            <span className="mask"><span>Noticer uses it.</span></span>
          </h1>
          <p className="lead rise">
            When a protocol schedules a dangerous change, Noticer moves your deposit out before it can take effect.
          </p>
          <div className="rise later">
            <a className="btn" href="/app">Open dashboard</a>
            <span className="pill-note">Testnet demo</span>
          </div>
        </div>
        <img className="hero-art rise" src="/art/hero.svg" width="640" height="520"
          alt="A person relaxes with a laptop while a friendly lookout reads a letter marked with an hourglass." />
      </div>
    </header>
  );
}

export default function Landing() {
  return (
    <main className="landing">
      <Hero />

      <section className="panel slab stats-panel" aria-label="Measured results">
        {STATS.map((stat, i) => (
          <Reveal key={stat.value} order={i} className="figure">
            <strong>{stat.value}</strong>
            <span>{stat.label}</span>
          </Reveal>
        ))}
      </section>

      <Reveal as="section" className="panel slab">
        <h2 id="how" className="section-title">How it works</h2>
        <img className="how-art" src="/art/how.svg" width="640" height="300" loading="lazy"
          alt="A marked calendar, then a magnifying glass over a notice, then coins arriving at a safe." />
        <ol className="cards steps">
          {STEPS.map((step, i) => (
            <Reveal as="li" key={step.title} order={i} className="step">
              <div className="card">
                <span className="num">{i + 1}</span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </div>
            </Reveal>
          ))}
        </ol>
      </Reveal>

      <section className="slab outcomes" aria-labelledby="outcomes">
        <h2 id="outcomes" className="section-title">Three outcomes, on chain</h2>
        <ul className="cards">
          {OUTCOMES.map((outcome, i) => (
            <Reveal as="li" key={outcome.name} order={i}>
              <div className="card">
                <h3>{outcome.name}</h3>
                <p>{outcome.text}</p>
                <Ext className="btn small outline" href={outcome.href}>{outcome.link} ↗</Ext>
              </div>
            </Reveal>
          ))}
        </ul>
      </section>

      <Reveal as="section" className="panel slab">
        <h2 className="section-title">Honest limits</h2>
        <ul className="limits">
          {LIMITS.map((limit) => <li key={limit}>{limit}</li>)}
        </ul>
      </Reveal>

      <Reveal as="section" className="slab closing">
        <h2>See the guard working now</h2>
        <p>The dashboard reads both testnets directly. No sign-in needed to look.</p>
        <div className="row">
          <a className="btn" href="/app">Open dashboard</a>
          <Ext className="btn ghost light" href={GITHUB}>GitHub</Ext>
        </div>
      </Reveal>

      <footer className="panel foot">
        <Wordmark />
        <span className="tag base">Testnet demo</span>
        <span>Built with Reactive, Base Sepolia and OpenZeppelin</span>
        <span className="row">
          <a href="/app">Open dashboard</a>
          <Ext href={GITHUB}>GitHub</Ext>
          <Ext href={`${GITHUB}/blob/main/EVIDENCE.md`}>Evidence</Ext>
        </span>
      </footer>
    </main>
  );
}
