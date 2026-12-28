import { fetchWithStatus } from "@/lib/http";
import { getProviderKey, recordProviderResult } from "@/lib/integrations";

const ALCHEMY_NETWORKS: Record<string, string> = {
  ethereum: "eth-mainnet",
  polygon: "polygon-mainnet",
  arbitrum: "arb-mainnet",
  optimism: "opt-mainnet",
  base: "base-mainnet",
  bsc: "bnb-mainnet",
  avalanche: "avax-mainnet",
  zksync: "zksync-mainnet",
  linea: "linea-mainnet",
  scroll: "scroll-mainnet",
  blast: "blast-mainnet",
  mantle: "mantle-mainnet",
  celo: "celo-mainnet",
};

export interface AlchemyTokenMetadata {
  name?: string;
  symbol?: string;
  decimals?: number;
  logo?: string | null;
  rawSupply?: string;
}

interface AlchemyRpcResponse<T> {
  jsonrpc?: string;
  id?: number;
  result?: T;
  error?: { code?: number; message?: string };
}

export function isAlchemySupportedChain(chain: string | null | undefined): boolean {
  return Boolean(chain && ALCHEMY_NETWORKS[chain.toLowerCase()]);
}

async function alchemyRpc<T>(
  chain: string,
  method: string,
  params: unknown[],
): Promise<{ ok: boolean; result?: T; error?: string; notConfigured?: boolean }> {
  const network = ALCHEMY_NETWORKS[chain.toLowerCase()];
  if (!network) return { ok: false, error: `Alchemy does not support chain "${chain}"` };
  const key = await getProviderKey("alchemy");
  if (!key) return { ok: false, notConfigured: true, error: "Alchemy API key is not configured" };
  const res = await fetchWithStatus<AlchemyRpcResponse<T>>(`https://${network}.g.alchemy.com/v2/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    timeoutMs: 15_000,
    ttlMs: 30 * 60_000,
    retries: 1,
  });
  await recordProviderResult("alchemy", {
    ok: res.ok,
    status: res.status,
    error: res.ok ? undefined : res.error,
    latencyMs: res.latencyMs,
  });
  if (!res.ok || !res.data) return { ok: false, error: res.error ?? "Alchemy request failed" };
  if (res.data.error) return { ok: false, error: `Alchemy: ${res.data.error.message ?? "RPC error"}` };
  return { ok: true, result: res.data.result };
}

export async function fetchAlchemyTokenMetadata(
  chain: string | null | undefined,
  contractAddress: string | null | undefined,
): Promise<{ data: AlchemyTokenMetadata; sourceUrl: string } | null> {
  if (!chain || !contractAddress || !isAlchemySupportedChain(chain)) return null;
  const res = await alchemyRpc<AlchemyTokenMetadata>(chain, "alchemy_getTokenMetadata", [contractAddress]);
  if (!res.ok || !res.result) return null;
  return {
    data: res.result,
    sourceUrl: `https://${ALCHEMY_NETWORKS[chain.toLowerCase()]}.g.alchemy.com`,
  };
}

export async function fetchNativeBalance(
  chain: string | null | undefined,
  address: string | null | undefined,
): Promise<{ wei: string; sourceUrl: string } | null> {
  if (!chain || !address || !isAlchemySupportedChain(chain)) return null;
  const res = await alchemyRpc<string>(chain, "eth_getBalance", [address, "latest"]);
  if (!res.ok || typeof res.result !== "string") return null;
  return { wei: res.result, sourceUrl: `https://${ALCHEMY_NETWORKS[chain.toLowerCase()]}.g.alchemy.com` };
}
