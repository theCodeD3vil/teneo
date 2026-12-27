import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/vue-query";
import {
  computed,
  type MaybeRefOrGetter,
  onMounted,
  onUnmounted,
  toValue,
  watch,
} from "vue";

import {
  clipboardHistoryChangedEvent,
  type ClipboardHistoryItem,
  type ClipboardListCursor,
  type ClipboardListPage,
  type ClipboardListRequest,
} from "@/types/clipboard";
import { isPanelShown } from "@/utils/panel-reset";

export const clipboardItemsQueryKey = ["clipboard-items"] as const;
export const clipboardItemQueryKey = ["clipboard-item"] as const;
export const clipboardCacheDuration = 5 * 60 * 1000;
/** Enough to fill the panel: kept drawn while it's hidden, so it opens at once */
const firstPageSize = 20;
/** The pages after it, the first of which loads once the panel is on screen */
const pageSize = 50;

export type ClipboardListFilter = Pick<ClipboardListRequest, "kind" | "search">;
/** A page, and the version of the history it was read at */
type VersionedListPage = ClipboardListPage & { version: number | null };
export type ClipboardListData = InfiniteData<
  VersionedListPage,
  ClipboardListCursor | undefined
>;

/**
 * The history for one tab and search, a page at a time: a short first page is
 * kept ready while the panel is hidden, the next loads as it shows, and
 * loadMore fetches the others as the list nears its end. The backend's change
 * event refetches what's loaded, so a copy, pin or delete shows at once.
 */
export function useClipboardList(
  filter: MaybeRefOrGetter<ClipboardListFilter>,
) {
  const queryClient = useQueryClient();
  useHistoryChanges(queryClient);

  const query = useInfiniteQuery({
    queryKey: computed(
      () =>
        [
          ...clipboardItemsQueryKey,
          toValue(filter).kind,
          toValue(filter).search,
        ] as const,
    ),
    queryFn: ({ queryKey: [, kind, search], pageParam }) =>
      fetchClipboardPage({
        kind,
        search,
        cursor: pageParam,
        limit: pageParam ? pageSize : firstPageSize,
      }),
    initialPageParam: undefined as ClipboardListCursor | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    // While a search narrows, the last results stay up instead of a flash of
    // "Loading"; a tab switch shows its own list, not the previous tab's
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === toValue(filter).kind
        ? previousData
        : undefined,
    staleTime: clipboardCacheDuration,
    gcTime: clipboardCacheDuration,
    // the panel's show counts as a focus; the change event keeps the list fresh
    refetchOnWindowFocus: false,
  });

  const items = computed(() =>
    uniqueById(query.data.value?.pages.flatMap((page) => page.items) ?? []),
  );
  // only the first page counts; a change refetches it along with the rest
  const total = computed(
    () => query.data.value?.pages[0]?.total ?? items.value.length,
  );

  function loadMore(): void {
    if (
      isPanelShown.value &&
      query.hasNextPage.value &&
      !query.isFetching.value // it would cancel a refetch of what changed
    ) {
      void query.fetchNextPage();
    }
  }
  watch([isPanelShown, query.isFetching], () => {
    if (query.data.value?.pages.length === 1 && !query.isError.value)
      loadMore();
  });

  return {
    items,
    total,
    /** the history's version the list was read at */
    version: computed(() => query.data.value?.pages[0]?.version ?? null),
    error: query.error,
    loading: query.isPending,
    hasMore: query.hasNextPage,
    loadingMore: query.isFetchingNextPage,
    loadMore,
  };
}

/**
 * One item whole, for the preview: the list's copy is shown as a placeholder
 * until it loads, since a long text comes cut down with the list. Refetched
 * on every history change, so a pin shows; `isGone` once it's deleted.
 */
export function useClipboardItem(
  id: MaybeRefOrGetter<string | null>,
  placeholder: MaybeRefOrGetter<ClipboardHistoryItem | null>,
) {
  const queryClient = useQueryClient();
  useHistoryChanges(queryClient);

  const query = useQuery({
    queryKey: computed(() => [...clipboardItemQueryKey, toValue(id)] as const),
    queryFn: ({ queryKey: [, itemId] }) =>
      itemId ? fetchClipboardItem(itemId) : null,
    enabled: computed(() => toValue(id) !== null),
    placeholderData: () => toValue(placeholder) ?? undefined,
    staleTime: clipboardCacheDuration,
    gcTime: clipboardCacheDuration,
    refetchOnWindowFocus: false,
  });

  return {
    item: computed(() => query.data.value ?? null),
    isGone: computed(() => query.isSuccess.value && query.data.value === null),
  };
}

// One subscription for all of the page's queries, for as long as any is mounted
let subscriberCount = 0;
let unsubscribeFromHistory: (() => void) | undefined;
let unsubscribeFromLock: (() => void) | undefined;

function useHistoryChanges(queryClient: QueryClient): void {
  onMounted(() => {
    subscriberCount += 1;
    unsubscribeFromLock ??= tiny.api.on("history-secrets-locked", () => {
      // Drop cached plaintext rather than keeping it for the ordinary
      // stale-while-revalidate window, including while the panel is hidden.
      for (const queryKey of [clipboardItemsQueryKey, clipboardItemQueryKey]) {
        queryClient.removeQueries({ queryKey, type: "inactive" });
        void queryClient.resetQueries({ queryKey, type: "active" });
      }
    });
    unsubscribeFromHistory ??= tiny.api.on(clipboardHistoryChangedEvent, () => {
      // The list in the page refetches what it has loaded, hidden or not, so
      // the panel opens on it; the other tabs' refetch when next shown
      void queryClient.invalidateQueries({ queryKey: clipboardItemsQueryKey });
      void queryClient.invalidateQueries({ queryKey: clipboardItemQueryKey });
    });
  });
  onUnmounted(() => {
    subscriberCount = Math.max(0, subscriberCount - 1);
    if (subscriberCount === 0) {
      unsubscribeFromHistory?.();
      unsubscribeFromHistory = undefined;
      unsubscribeFromLock?.();
      unsubscribeFromLock = undefined;
    }
  });
}

function uniqueById(items: ClipboardHistoryItem[]): ClipboardHistoryItem[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.id) && seen.add(item.id));
}

async function fetchClipboardPage(
  request: ClipboardListRequest,
): Promise<VersionedListPage> {
  const result: unknown = await tiny.api.call("clipboardItems", request);
  const page = (result ?? {}) as Partial<VersionedListPage>;
  const items = Array.isArray(page.items)
    ? page.items.filter(isClipboardHistoryItem)
    : [];
  return {
    items,
    nextCursor: page.nextCursor ?? null,
    total: typeof page.total === "number" ? page.total : null,
    version: page.version ?? null,
  };
}

/** The item with all of its text, or null once it's gone from the history. */
export async function fetchClipboardItem(
  id: string,
): Promise<ClipboardHistoryItem | null> {
  const result: unknown = await tiny.api.call("clipboardItem", { id });
  return isClipboardHistoryItem(result) ? result : null;
}

function isClipboardHistoryItem(value: unknown): value is ClipboardHistoryItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.dateCopied === "number" &&
    (item.kind === "text" ||
      item.kind === "image" ||
      item.kind === "files" ||
      item.kind === "color")
  );
}
