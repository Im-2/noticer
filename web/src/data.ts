import { useEffect, useRef, useState } from "react";
import { toFunctionSelector, type Hex } from "viem";
import { protocolAbi, reactiveAbi, serviceAbi, timelockAbi, tokenAbi, vaultAbi } from "./abi";
import { ADDR, base, reactive } from "./config";
import { scan, type Entry, type Seed } from "./logs";
import snapshot from "./snapshot.json";

const SEED = snapshot as unknown as Required<Seed>;
const SEEDED = [...SEED.base.entries, ...SEED.lasna.entries];

const guard = { address: ADDR.reactive, abi: reactiveAbi } as const;
const vault = { address: ADDR.vault, abi: vaultAbi } as const;

export async function readStatus() {
  const b = base.readContract;
  const l = reactive.readContract;
  const setFee = toFunctionSelector("setFee(uint256)");
  const [owner, shares, maxRedeem, vaultReserve, vaultDebt, drillNonce, lastDrill] = await Promise.all([
    b({ ...vault, functionName: "owner" }),
    b({ address: ADDR.protocol, abi: protocolAbi, functionName: "balanceOf", args: [ADDR.vault] }),
    b({ address: ADDR.protocol, abi: protocolAbi, functionName: "maxRedeem", args: [ADDR.vault] }),
    b({ address: ADDR.proxy, abi: serviceAbi, functionName: "reserves", args: [ADDR.vault] }),
    b({ address: ADDR.proxy, abi: serviceAbi, functionName: "debt", args: [ADDR.vault] }),
    b({ ...vault, functionName: "drillNonce" }),
    b({ ...vault, functionName: "lastDrillPassedAt" }),
  ]);
  const [assets, ownerTokens, drillStatus] = await Promise.all([
    b({ address: ADDR.protocol, abi: protocolAbi, functionName: "convertToAssets", args: [shares] }),
    b({ address: ADDR.token, abi: tokenAbi, functionName: "balanceOf", args: [owner] }),
    b({ ...vault, functionName: "drillStatus", args: [drillNonce] }),
  ]);
  const key = await l({ ...guard, functionName: "ruleKey", args: [ADDR.protocol, setFee] });
  const [rule, margin, nearWindow, fundsOut, emergency, cronTopic, reactiveReserve, reactiveDebt] = await Promise.all([
    l({ ...guard, functionName: "allowed", args: [key] }),
    l({ ...guard, functionName: "margin" }),
    l({ ...guard, functionName: "nearWindow" }),
    l({ ...guard, functionName: "fundsOut" }),
    l({ ...guard, functionName: "emergency" }),
    l({ ...guard, functionName: "cronTopic" }),
    l({ address: ADDR.system, abi: serviceAbi, functionName: "reserves", args: [ADDR.reactive] }),
    l({ address: ADDR.system, abi: serviceAbi, functionName: "debt", args: [ADDR.reactive] }),
  ]);
  // what the guard has armed right now, so the headline never waits for the history
  const [timed, overflow] = await Promise.all([
    l({ ...guard, functionName: "timedOps" }),
    l({ ...guard, functionName: "overflowOps" }),
  ]);
  const armed = await Promise.all(
    [...timed, ...overflow].map(async (id) => Number((await l({ ...guard, functionName: "ops", args: [id] }))[3])),
  );
  return {
    armed, owner, shares, maxRedeem, assets, ownerTokens, vaultReserve, vaultDebt,
    drillNonce, drillStatus, lastDrill: Number(lastDrill),
    rule: { listed: rule[0], hasCeiling: rule[1], ceiling: rule[2] },
    margin: Number(margin), nearWindow: Number(nearWindow), fundsOut, emergency, cronTopic, reactiveReserve, reactiveDebt,
  };
}
export type Status = Awaited<ReturnType<typeof readStatus>>;

export type Call = { index: number; target: Hex; value: bigint; data: Hex; dangerous: boolean };
export type Pending = {
  id: Hex; calls: Call[]; ready: boolean; executableAt: number; exitAt: number | null; guardState: number;
};

/** Operations the timelock still has pending, joined with what the guard on Lasna holds for each. */
export async function readPending(entries: Entry[]): Promise<Pending[]> {
  const scheduled = new Map<Hex, Map<number, Entry>>();
  for (const e of entries.filter((x) => x.name === "CallScheduled").sort((a, b) => a.block - b.block)) {
    const id = e.args.id as Hex;
    if (!scheduled.has(id)) scheduled.set(id, new Map());
    scheduled.get(id)!.set(Number(e.args.index), e);
  }
  const rows = await Promise.all(
    [...scheduled].map(async ([id, calls]) => {
      const state = await base.readContract({ address: ADDR.timelock, abi: timelockAbi, functionName: "getOperationState", args: [id] });
      if (state !== 1 && state !== 2) return null; // cancelled or executed
      const [executableAt, op] = await Promise.all([
        base.readContract({ address: ADDR.timelock, abi: timelockAbi, functionName: "getTimestamp", args: [id] }),
        reactive.readContract({ ...guard, functionName: "ops", args: [id] }),
      ]);
      const detail = await Promise.all(
        [...calls].map(async ([index, e]) => {
          const call = { index, target: e.args.target as Hex, value: BigInt(e.args.value), data: e.args.data as Hex };
          const dangerous = await reactive.readContract({ ...guard, functionName: "isDangerous", args: [call.target, call.value, call.data] });
          return { ...call, dangerous };
        }),
      );
      const open = op[0] === 1 || op[0] === 2;
      return {
        id, calls: detail, ready: state === 2, executableAt: Number(executableAt),
        exitAt: open ? Number(op[3]) : null, guardState: op[0],
      };
    }),
  );
  return rows.filter((x): x is Pending => x !== null).sort((a, b) => b.executableAt - a.executableAt);
}

export function useNoticer() {
  const [status, setStatus] = useState<Status | null>(null);
  const [pending, setPending] = useState<Pending[] | null>(null);
  const [entries, setEntries] = useState<Entry[]>(SEEDED);
  const [progress, setProgress] = useState({ base: 0, lasna: 0 });
  const [errors, setErrors] = useState<{ status?: string; history?: string }>({});
  const [updatedAt, setUpdatedAt] = useState(0);
  const parts = useRef<{ base: Entry[]; lasna: Entry[] }>({ base: SEED.base.entries, lasna: SEED.lasna.entries });
  const refresh = useRef<() => void>(() => {});

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let running = false;
    let caughtUp = false;
    const message = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0] : String(e));

    // show the snapshot's pending changes at once; the scan below brings them up to date
    readPending(SEED.base.entries).then(
      (list) => !stopped && !caughtUp && setPending(list),
      () => {},
    );

    const tick = async () => {
      if (running) return;
      running = true;
      clearTimeout(timer);
      const state = readStatus().then(
        (s) => {
          if (stopped) return;
          setStatus(s);
          setUpdatedAt(Date.now());
          setErrors((x) => ({ ...x, status: undefined }));
        },
        (e) => !stopped && setErrors((x) => ({ ...x, status: message(e) })),
      );
      const history = (async () => {
        try {
          await scan((key, found, fraction) => {
            if (stopped) return;
            parts.current[key] = found;
            setEntries([...parts.current.base, ...parts.current.lasna]);
            if (!caughtUp) setProgress((p) => ({ ...p, [key]: fraction }));
          }, SEED);
          // pending changes are only trustworthy once the whole history has been read
          const list = await readPending(parts.current.base);
          if (stopped) return;
          caughtUp = true;
          setPending(list);
          setErrors((x) => ({ ...x, history: undefined }));
        } catch (e) {
          if (!stopped) setErrors((x) => ({ ...x, history: message(e) }));
        }
      })();
      await Promise.all([state, history]);
      running = false;
      if (!stopped) timer = window.setTimeout(tick, 8000);
    };
    refresh.current = tick;
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  return { status, pending, entries, progress, errors, updatedAt, refresh: () => refresh.current() };
}
