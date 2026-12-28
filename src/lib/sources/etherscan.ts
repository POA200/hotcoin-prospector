import { fetchWithStatus } from "@/lib/http";
import { getProviderKey, recordProviderResult } from "@/lib/integrations";

export const ETHERSCAN_CHAIN_IDS: Record<string, number> = {
  ethereum: 1,
  bsc: 56,
  polygon: 137,
  arbitrum: 42161,
  optimism: 10,
  base: 8453,
  avalanche: 43114,
  linea: 59144,
  scroll: 534352,
  blast: 81457,
  mantle: 5000,
  celo: 42220,
  cronos: 25,
  sonic: 146,
  berachain: 80094,
  hyperevm: 999,
  fantom: 250,
  gnosis: 100,
  zksync: 324,
  opbnb: 204,
  polygonzkevm: 1101,
  taiko: 167000,
  mode: 34443,
  sei: 1329,
};

interface EtherscanResponse<T> {
  status?: string;
  message?: string;
  result?: T;
}

export interface ContractVerification {
  chain: string;
  address: string;
  verified: boolean;
  contractName?: string;
  compilerVersion?: string;
  isProxy?: boolean;
  sourceUrl: string;
}

export interface EtherscanTx {
  hash?: string;
  from?: string;
  to?: string;
  value?: string;
  timeStamp?: string;
  isError?: string;
  functionName?: string;
}

async function etherscanGet<T>(
  chain: string,
  params: Record<string, string>,
): Promise<{ ok: boolean; result?: T; error?: string; notConfigured?: boolean }> {
  const chainId = ETHERSCAN_CHAIN_IDS[chain.toLowerCase()];
  if (!chainId) return { ok: false, error: `Etherscan does not support chain "${chain}"` };
  const apiKey = await getProviderKey("etherscan");
  if (!apiKey) return { ok: false, notConfigured: true, error: "Etherscan API key is not configured" };
  const qs = new URLSearchParams({ chainid: String(chainId), ...params, apikey: apiKey });
  const res = await fetchWithStatus<EtherscanResponse<T>>(`https://api.etherscan.io/v2/api?${qs.toString()}`, {
    timeoutMs: 15_000,
    ttlMs: 30 * 60_000,
    retries: 1,
  });
  await recordProviderResult("etherscan", {
    ok: res.ok,
    status: res.status,
    error: res.ok ? undefined : res.error,
    latencyMs: res.latencyMs,
  });
  if (!res.ok || !res.data) return { ok: false, error: res.error ?? "Etherscan request failed" };
  if (res.data.status === "0" && typeof res.data.result === "string" && /invalid api key|rate limit/i.test(res.data.result)) {
    return { ok: false, error: `Etherscan: ${res.data.result}` };
  }
  return { ok: true, result: res.data.result };
}

interface SourceCodeRow {
  SourceCode?: string;
  ContractName?: string;
  CompilerVersion?: string;
  Proxy?: string;
  Implementation?: string;
}

export async function fetchContractVerification(
  chain: string | null | undefined,
  address: string | null | undefined,
): Promise<ContractVerification | null> {
  if (!chain || !address || !address.startsWith("0x")) return null;
  const chainKey = chain.toLowerCase();
  if (!ETHERSCAN_CHAIN_IDS[chainKey]) return null;
  const res = await etherscanGet<SourceCodeRow[] | string>(chainKey, {
    module: "contract",
    action: "getsourcecode",
    address,
  });
  if (!res.ok) return null;
  const row = Array.isArray(res.result) ? res.result[0] : undefined;
  if (!row) return null;
  const source = row.SourceCode ?? "";
  const verified = source.length > 0 && source !== "0";
  return {
    chain: chainKey,
    address,
    verified,
    contractName: row.ContractName || undefined,
    compilerVersion: row.CompilerVersion || undefined,
    isProxy: Boolean(row.Proxy === "1" || row.Implementation),
    sourceUrl: `https://etherscan.io/address/${address}#code`,
  };
}

export async function fetchTokenSupply(
  chain: string | null | undefined,
  address: string | null | undefined,
): Promise<{ supply: string; sourceUrl: string } | null> {
  if (!chain || !address) return null;
  const res = await etherscanGet<string>(chain.toLowerCase(), {
    module: "stats",
    action: "tokensupply",
    contractaddress: address,
  });
  if (!res.ok || !res.result || typeof res.result !== "string") return null;
  return { supply: res.result, sourceUrl: `https://etherscan.io/token/${address}` };
}

export async function fetchRecentTransactions(
  chain: string | null | undefined,
  address: string | null | undefined,
  limit = 10,
): Promise<{ transactions: EtherscanTx[]; sourceUrl: string } | null> {
  if (!chain || !address) return null;
  const chainKey = chain.toLowerCase();
  if (!ETHERSCAN_CHAIN_IDS[chainKey]) return null;
  const res = await etherscanGet<EtherscanTx[] | string>(chainKey, {
    module: "account",
    action: "txlist",
    address,
    page: "1",
    offset: String(Math.max(1, Math.min(50, limit))),
    sort: "desc",
  });
  if (!res.ok || !Array.isArray(res.result)) return null;
  return {
    transactions: res.result.slice(0, limit),
    sourceUrl: `https://etherscan.io/address/${address}`,
  };
}
