import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { PrivyProvider, usePrivy, useWallets } from "@privy-io/react-auth";

import { HAS_PRIVY, PRIVY_APP_ID } from "../lib/chain";

export interface WalletState {
  configured: boolean;
  ready: boolean;
  authenticated: boolean;
  address?: string;
  login: () => void;
  logout: () => void;
  getProvider: () => Promise<unknown>;
}

const stub: WalletState = {
  configured: false,
  ready: true,
  authenticated: false,
  login: () => {},
  logout: () => {},
  getProvider: async () => null,
};

const WalletContext = createContext<WalletState>(stub);
export const useWallet = () => useContext(WalletContext);

// Minimal viem-compatible chain descriptor so Privy can target Bradbury.
const bradburyChain = {
  id: 4221,
  name: "GenLayer Testnet Bradbury",
  network: "genlayer-bradbury",
  nativeCurrency: { name: "GEN", symbol: "GEN", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc-bradbury.genlayer.com"] },
    public: { http: ["https://rpc-bradbury.genlayer.com"] },
  },
} as const;

function PrivyBridge({ children }: { children: ReactNode }) {
  const { ready, authenticated, login, logout } = usePrivy();
  const { wallets } = useWallets();
  const wallet = wallets[0];

  const getProvider = useCallback(async () => {
    if (!wallet) return null;
    return wallet.getEthereumProvider();
  }, [wallet]);

  const value = useMemo<WalletState>(
    () => ({
      configured: true,
      ready,
      authenticated,
      address: wallet?.address,
      login,
      logout,
      getProvider,
    }),
    [ready, authenticated, wallet?.address, login, logout, getProvider],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function Providers({ children }: { children: ReactNode }) {
  if (!HAS_PRIVY) {
    return <WalletContext.Provider value={stub}>{children}</WalletContext.Provider>;
  }
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        appearance: { theme: "light", accentColor: "#6366f1" },
        embeddedWallets: { createOnLogin: "users-without-wallets" },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        defaultChain: bradburyChain as any,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        supportedChains: [bradburyChain] as any,
      }}
    >
      <PrivyBridge>{children}</PrivyBridge>
    </PrivyProvider>
  );
}
