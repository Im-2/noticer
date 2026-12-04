import { useEffect, useState } from "react";
import { createWalletClient, custom, encodeFunctionData, keccak256, toHex, type Address, type EIP1193Provider, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { timelockAbi } from "./abi";
import { ADDR, base } from "./config";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

const PROPOSER_ROLE = keccak256(toHex("PROPOSER_ROLE"));
const CANCELLER_ROLE = keccak256(toHex("CANCELLER_ROLE"));

export function useWallet() {
  const [account, setAccount] = useState<Address | null>(null);
  const [roles, setRoles] = useState({ proposer: false, canceller: false });
  const available = typeof window !== "undefined" && !!window.ethereum;

  useEffect(() => {
    const provider = window.ethereum;
    if (!provider) return;
    const changed = (list: Address[]) => setAccount(list[0] ?? null);
    provider.on?.("accountsChanged", changed);
    return () => provider.removeListener?.("accountsChanged", changed);
  }, []);

  useEffect(() => {
    setRoles({ proposer: false, canceller: false });
    if (!account) return;
    const has = (role: Hex) =>
      base.readContract({ address: ADDR.timelock, abi: timelockAbi, functionName: "hasRole", args: [role, account] });
    Promise.all([has(PROPOSER_ROLE), has(CANCELLER_ROLE)]).then(
      ([proposer, canceller]) => setRoles({ proposer, canceller }),
      () => {},
    );
  }, [account]);

  const connect = async () => {
    const [first] = await createWalletClient({ transport: custom(window.ethereum!) }).requestAddresses();
    setAccount(first);
  };

  /** Switches to Base Sepolia, simulates, sends and waits. Returns the transaction hash. */
  const send = async (to: Address, abi: readonly unknown[], functionName: string, args: unknown[] = []) => {
    const wallet = createWalletClient({ account: account!, chain: baseSepolia, transport: custom(window.ethereum!) });
    if ((await wallet.getChainId()) !== baseSepolia.id) await wallet.switchChain({ id: baseSepolia.id });
    const data = encodeFunctionData({ abi, functionName, args } as never);
    await base.call({ account: account!, to, data }); // fail here, with a reason, rather than on-chain
    const hash = await wallet.sendTransaction({ to, data });
    const receipt = await base.waitForTransactionReceipt({ hash, timeout: 120_000 });
    if (receipt.status !== "success") throw new Error("The transaction reverted.");
    return hash;
  };

  return { available, account, roles, connect, send };
}
export type Wallet = ReturnType<typeof useWallet>;
