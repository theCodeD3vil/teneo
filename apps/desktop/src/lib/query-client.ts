import { QueryClient } from "@tanstack/vue-query";

/** What the pages ask for comes from the backend, on this Mac. By default
 *  every query waits while the Mac is offline, which left the panel without
 *  its list until the network was back. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { networkMode: "always" },
      mutations: { networkMode: "always" },
    },
  });
}
