import {
  type InvalidateOptions,
  type InvalidateQueryFilters,
  MutationCache,
  QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { ApiError } from "./api-client";
import type { Success } from "./success";

/** The API refused the request itself, so asking again gives the same answer. */
const isRefusal = (error: Error) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500;

class AppQueryClient extends QueryClient {
  /**
   * After a change, whatever is still on its way is asked for again: it may have been read before
   * the change. TanStack does so by itself, except for a list that loads for the first time, and
   * that one would then miss the record that was just added.
   */
  override async invalidateQueries<Key extends QueryKey = QueryKey>(
    filters?: InvalidateQueryFilters<Key>,
    options?: InvalidateOptions,
  ) {
    await this.cancelQueries(filters);
    await super.invalidateQueries(filters, options);
  }
}

/** `onSuccess` hears about every change that has a `success` text in its `meta`. */
export const createQueryClient = (onSuccess?: (success: Success) => void): QueryClient =>
  new AppQueryClient({
    mutationCache: new MutationCache({
      onSuccess: (result, input, _before, { meta }) => {
        const success = meta?.success;
        if (!success) return;
        onSuccess?.(
          typeof success === "string"
            ? { text: success }
            : success(result as never, input as never),
        );
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failures, error) => failures < 2 && !isRefusal(error),
      },
    },
  });
