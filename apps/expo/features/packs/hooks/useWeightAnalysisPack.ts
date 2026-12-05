import type { AnalysisItem } from '../utils/weightAnalysis';
import { usePackDetailsFromApi } from './usePackDetailsFromApi';
import { usePackDetailsFromStore } from './usePackDetailsFromStore';
import { usePackOwnershipCheck } from './usePackOwnershipCheck';

/**
 * The items a weight analysis reads: the user's own pack, live as they edit it, or the fetched
 * copy of someone else's pack.
 */
export function useWeightAnalysisPack(id: string): {
  hasPack: boolean;
  items: readonly AnalysisItem[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
} {
  const isOwnedByUser = usePackOwnershipCheck(id);
  const packFromStore = usePackDetailsFromStore(id);
  const {
    pack: packFromApi,
    isLoading,
    isError,
    refetch,
  } = usePackDetailsFromApi({
    id,
    enabled: !isOwnedByUser,
  });
  if (isOwnedByUser) {
    return {
      hasPack: Boolean(packFromStore?.id),
      items: packFromStore?.items ?? [],
      isLoading: false,
      isError: false,
      refetch: () => undefined,
    };
  }
  return {
    hasPack: Boolean(packFromApi),
    items: packFromApi?.items ?? [],
    isLoading,
    isError,
    refetch: () => void refetch(),
  };
}
