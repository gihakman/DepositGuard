// Static configuration for DepositGuard on GenLayer Testnet Bradbury.

export const CONTRACT_ADDRESS = (
  import.meta.env.VITE_CONTRACT_ADDRESS ?? ""
).trim();

export const PRIVY_APP_ID = (import.meta.env.VITE_PRIVY_APP_ID ?? "").trim();

export const HAS_CONTRACT = /^0x[0-9a-fA-F]{40}$/.test(CONTRACT_ADDRESS);
export const HAS_PRIVY = PRIVY_APP_ID.length > 0;

export const BRADBURY_CHAIN_NAME = "testnetBradbury" as const;

export const LINKS = {
  github: "https://github.com/gihakman/DepositGuard",
  x: "https://x.com/gihakman",
  faucet: "https://testnet-faucet.genlayer.foundation",
  docs: "https://docs.genlayer.com",
};

const EXPLORER = "https://explorer-bradbury.genlayer.com";

export const explorerTx = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const explorerAddress = (addr: string) => `${EXPLORER}/address/${addr}`;
