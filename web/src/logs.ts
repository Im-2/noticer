import { decodeEventLog, numberToHex, type Abi, type Address, type Hex, type PublicClient } from "viem";
import { proxyAbi, reactiveAbi, timelockAbi, vaultAbi } from "./abi";
import { ADDR, base, DEPLOY_BLOCK, reactive } from "./config";

export type Entry = {
  chain: "base" | "lasna";
  name: string;
  args: Record<string, string>;
  block: number;
  index: number;
  time: number;
  tx: Hex;
};

const ABI = [...timelockAbi, ...vaultAbi, ...reactiveAbi, ...proxyAbi].filter((x) => x.type === "event") as Abi;

type Source = {
  key: "base" | "lasna";
  client: PublicClient;
  from: bigint;
  filters: { address: Address | Address[]; topics?: (Hex | null)[] }[];
};

const SOURCES: Source[] = [
  {
    key: "base",
    client: base as PublicClient,
    from: DEPLOY_BLOCK.base,
    filters: [
      { address: [ADDR.timelock, ADDR.vault] },
      // callbacks to our vault that failed, reported by the callback proxy
      { address: ADDR.proxy, topics: [null, `0x${ADDR.vault.slice(2).toLowerCase().padStart(64, "0")}`] },
    ],
  },
  { key: "lasna", client: reactive as PublicClient, from: DEPLOY_BLOCK.lasna, filters: [{ address: ADDR.reactive }] },
];

export type Cache = { to: string; entries: Entry[] };
export type Seed = Partial<Record<"base" | "lasna", Cache>>;
const cacheKey = (s: Source) => `noticer:v2:${s.key}:${ADDR.vault}:${ADDR.reactive}`;
const load = (s: Source): Cache | null => {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(s)) || "null");
  } catch {
    return null;
  }
};
const save = (s: Source, c: Cache) => {
  try {
    localStorage.setItem(cacheKey(s), JSON.stringify(c));
  } catch {
    /* private window or full storage: just scan again next time */
  }
};

const times = new Map<string, Promise<number>>();
type RawLog = { topics: [Hex, ...Hex[]]; data: Hex; blockNumber: Hex; logIndex: Hex; transactionHash: Hex; blockTimestamp?: Hex };

function timeOf(s: Source, log: RawLog): Promise<number> {
  if (Number(log.blockTimestamp) > 0) return Promise.resolve(Number(log.blockTimestamp)); // Lasna reports 0 here
  const key = s.key + log.blockNumber;
  if (!times.has(key)) {
    const time = s.client.getBlock({ blockNumber: BigInt(log.blockNumber) }).then((b) => Number(b.timestamp));
    time.catch(() => times.delete(key)); // ask again next time
    times.set(key, time);
  }
  return times.get(key)!;
}

async function chunk(s: Source, from: bigint, to: bigint): Promise<Entry[]> {
  const out: Promise<Entry>[] = [];
  for (const f of s.filters) {
    const raw = (await s.client.request({
      method: "eth_getLogs",
      params: [{ ...f, fromBlock: numberToHex(from), toBlock: numberToHex(to) }],
    } as never)) as RawLog[];
    for (const log of raw) {
      let decoded: { eventName?: string; args?: unknown };
      try {
        decoded = decodeEventLog({ abi: ABI, data: log.data, topics: log.topics });
      } catch {
        continue; // an event we do not show
      }
      const args = Object.fromEntries(Object.entries((decoded.args ?? {}) as object).map(([k, v]) => [k, String(v)]));
      const entry = {
        chain: s.key, name: decoded.eventName!, args, tx: log.transactionHash,
        block: Number(log.blockNumber), index: Number(log.logIndex),
      };
      out.push(timeOf(s, log).then((time) => ({ ...entry, time })));
    }
  }
  return Promise.all(out);
}

const merge = (a: Entry[], b: Entry[]) => {
  const map = new Map(a.concat(b).map((e) => [`${e.chain}:${e.tx}:${e.index}`, e]));
  return [...map.values()];
};

/**
 * Reads events after what is already known (this browser's cache or the shipped snapshot, whichever is further),
 * several chunks at a time. The chunk size is halved whenever the RPC refuses a range, so it also works against
 * endpoints that allow only a few hundred blocks.
 */
export async function scan(
  onProgress: (key: "base" | "lasna", entries: Entry[], fraction: number) => void,
  seed: Seed,
) {
  const PARALLEL = 4;
  await Promise.all(
    SOURCES.map(async (s) => {
      const cached = load(s);
      const shipped = seed[s.key];
      const known = cached && (!shipped || BigInt(cached.to) >= BigInt(shipped.to)) ? cached : shipped;
      let entries = merge(shipped?.entries ?? [], cached?.entries ?? []);
      // re-read a few blocks behind the last position in case the RPC was lagging
      let from = known ? BigInt(known.to) - 100n : s.from;
      if (from < s.from) from = s.from;
      const start = from;
      const head = await s.client.getBlockNumber({ cacheTime: 0 });
      let size = 10_000n;
      onProgress(s.key, entries, 0);
      while (from <= head) {
        const ranges: [bigint, bigint][] = [];
        for (let a = from; a <= head && ranges.length < PARALLEL; a += size) {
          ranges.push([a, a + size - 1n > head ? head : a + size - 1n]);
        }
        let found: Entry[][];
        try {
          found = await Promise.all(ranges.map(([a, b]) => chunk(s, a, b)));
        } catch (error) {
          if (size <= 100n) throw error;
          size /= 2n;
          continue;
        }
        const to = ranges[ranges.length - 1][1];
        entries = merge(entries, found.flat());
        from = to + 1n;
        save(s, { to: to.toString(), entries });
        onProgress(s.key, entries, Number(to - start + 1n) / Number(head - start + 1n));
      }
      onProgress(s.key, entries, 1);
    }),
  );
}
