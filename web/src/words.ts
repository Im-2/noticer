import { decodeFunctionData, formatEther, type Hex } from "viem";
import { protocolAbi } from "./abi";
import { ADDR } from "./config";
import type { Entry } from "./logs";

export const short = (h: string) => `${h.slice(0, 6)}…${h.slice(-4)}`;
export const amount = (wei: bigint, digits = 4) =>
  Number(formatEther(wei)).toLocaleString("en-US", { maximumFractionDigits: digits });
export const clock = (unix: number) => new Date(unix * 1000).toLocaleString();
export const duration = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : m ? `${m} min ${s % 60} s` : `${s} s`;
};
export const percent = (bps: bigint) => `${(Number(bps) / 100).toFixed(2)}%`;

/** A scheduled admin call in plain words. */
export function describeCall(target: Hex, value: bigint, data: Hex): string {
  const paid = value > 0n ? ` and send it ${amount(value)} ETH` : "";
  if (target.toLowerCase() === ADDR.protocol.toLowerCase()) {
    try {
      const call = decodeFunctionData({ abi: protocolAbi, data });
      if (call.functionName === "setFee") return `Change the protocol fee to ${percent(call.args![0] as bigint)}${paid}`;
      if (call.functionName === "setOracle") return `Replace the price oracle with ${short(call.args![0] as string)}${paid}`;
    } catch {
      /* not a call we can name */
    }
  }
  const what = data.length >= 10 ? `function ${data.slice(0, 10)}` : "an empty call";
  return `Unrecognised call (${what}) on ${short(target)}${paid}`;
}

const op = (e: Entry) => short(e.args.id ?? e.args.opId ?? "");

/** One event as a sentence a newcomer can follow. */
export function describeEvent(e: Entry): string {
  const a = e.args;
  switch (e.name) {
    case "CallScheduled":
      return `Admin change announced: ${describeCall(a.target as Hex, BigInt(a.value), a.data as Hex)}`;
    case "Cancelled": return `Admin change ${op(e)} cancelled`;
    case "CallExecuted": return `Admin change ${op(e)} executed`;
    case "Classified": return `Guard judged a call in ${op(e)} ${a.dangerous === "true" ? "dangerous" : "harmless"}`;
    case "Armed": return `Guard armed for ${op(e)}: exit from ${clock(Number(a.exitAt))}`;
    case "ExitSent": return `Guard sent an exit request (attempt ${a.attempt})`;
    case "StoodDown": return `Guard stood down for ${op(e)}`;
    case "ExecutedBeforeExit": return `Change ${op(e)} executed before the funds were out: exiting now`;
    case "FundsOut": return "Guard confirmed the funds are out";
    case "CronChanged": {
      const topic = BigInt(a.topic);
      if (topic === 0n) return "Guard stopped its timer";
      return `Guard timer set to every ${topic.toString(16).padStart(64, "0").startsWith("04463f7c") ? "10 seconds" : "2 minutes"}`;
    }
    case "Exited":
      return `Callback arrived: ${amount(BigInt(a.assets))} DEMO sent to the owner` +
        (BigInt(a.sharesLeft) === 0n ? ", nothing left inside" : ", some still inside");
    case "Deposited": return `Owner deposited ${amount(BigInt(a.assets))} DEMO`;
    case "Withdrawn": return `Owner withdrew ${amount(BigInt(a.assets))} DEMO`;
    case "DrillRequested": return `Drill ${a.nonce} started`;
    case "DrillPassed": return `Drill ${a.nonce} passed: the callback arrived`;
    case "DrillLate": return `Drill ${a.nonce} answered too late`;
    case "CallbackFailure": return "A callback to the vault failed";
    default: return e.name;
  }
}
