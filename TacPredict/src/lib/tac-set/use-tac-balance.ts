import { useQuery } from "@tanstack/react-query";
import { readTacBalance } from "./actions";

/** Live vUSDC balance from TacUSDC. Null while the wallet is disconnected. */
export function useTacBalance(address: string | null | undefined) {
  const query = useQuery({
    queryKey: ["tac-usdc", address?.toLowerCase() ?? null],
    queryFn: () => readTacBalance(address as string),
    enabled: Boolean(address),
    refetchInterval: 8_000,
    staleTime: 3_000,
  });
  return {
    usd: query.data ?? 0,
    ready: query.isSuccess,
    loading: Boolean(address) && query.isPending,
  };
}
