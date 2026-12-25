import {
  type InvalidateOptions,
  type InvalidateQueryFilters,
  QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { ApiError } from "./api-client";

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

export const createQueryClient = (): QueryClient =>
  new AppQueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failures, error) => failures < 2 && !isRefusal(error),
      },
    },
  });
