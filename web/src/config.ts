import { createPublicClient, defineChain, http, type Address } from "viem";
import { baseSepolia } from "viem/chains";

const env = import.meta.env;
const addr = (v: string | undefined, d: Address) => (v || d) as Address;

export const ADDR = {
  timelock: addr(env.VITE_TIMELOCK, "0x07F112d2922be726d998850581DB60515432ab0F"),
  token: addr(env.VITE_TOKEN, "0x019F9816C7e6eC74Bd6055CEa287b79BC40085B1"),
  protocol: addr(env.VITE_PROTOCOL, "0x21B97903CA7227cD04A3069902B1c9b8aE6302Af"),
  reactive: addr(env.VITE_REACTIVE, "0xf46d84B5407DF0864d2b592c3d54E5A46FE43606"),
  vault: addr(env.VITE_VAULT, "0x12f8043E3b7f310a63D4b99e3Cf4FAFD232202D4"),
  system: "0x8888888888888888888888888888888888888888" as Address,
  proxy: "0x476F44b11F5C942c58f4c8E3d0300E5710743585" as Address,
};

export const DEPLOY_BLOCK = {
  base: BigInt(env.VITE_BASE_DEPLOY_BLOCK || 67412550),
  lasna: BigInt(env.VITE_LASNA_DEPLOY_BLOCK || 9949027),
};

export const lasna = defineChain({
  id: 5318007,
  name: "Reactive Lasna",
  nativeCurrency: { name: "lREACT", symbol: "lREACT", decimals: 18 },
  rpcUrls: { default: { http: [env.VITE_LASNA_RPC || "https://lasna-rpc.rnk.dev/"] } },
});

export const base = createPublicClient({
  chain: baseSepolia,
  transport: http(env.VITE_BASE_RPC || "https://base-sepolia-rpc.publicnode.com", { batch: true, retryCount: 4 }),
});
export const reactive = createPublicClient({ chain: lasna, transport: http(undefined, { batch: true, retryCount: 4 }) });

export const txUrl = (chain: "base" | "lasna", hash: string) =>
  chain === "base" ? `https://sepolia.basescan.org/tx/${hash}` : `https://lasna.reactscan.net/tx/${hash}`;
export const addressUrl = (chain: "base" | "lasna", a: string) =>
  chain === "base" ? `https://sepolia.basescan.org/address/${a}` : `https://lasna.reactscan.net/address/${a}`;
