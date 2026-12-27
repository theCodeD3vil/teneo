<script setup lang="ts">
import { panelHiddenEvent, panelShownEvent } from "@teneo/shared/types/windows";
import { currentTime } from "@teneo/ui/composables/useRelativeTimeAgo";
import { nextTick, onMounted, onUnmounted, ref, watch } from "vue";

import HomeFooter from "./components/HomeFooter.vue";
import ItemPreview from "./components/ItemPreview.vue";
import SearchInput from "./components/SearchInput.vue";
import TabManager from "./components/TabManager.vue";
import { useClipboardItem } from "./composables/useClipboard";
import { useHotkeys } from "./composables/useHotkeys";
import { usePanelIdleCleanup } from "./composables/usePanelIdleCleanup";
import type { ClipboardHistoryItem } from "./types/clipboard";
import {
  notifyPanelVisibility,
  resetPanel,
  resetPanelEvent,
  settleHiddenPage,
} from "./utils/panel-reset";

const searchInput = ref<InstanceType<typeof SearchInput> | null>(null);
const searchQuery = ref("");
// Space swaps the whole panel for this item's preview. The list's copy of the
// item opens it at once; the whole item (a long text comes cut down with the
// list) is fetched by id, follows history refreshes (a pin shows), and the
// preview closes once it's deleted.
const previewedItemId = ref<string | null>(null);
const previewedListItem = ref<ClipboardHistoryItem | null>(null);
const { item: previewedItem, isGone } = useClipboardItem(
  previewedItemId,
  previewedListItem,
);
watch(isGone, (gone) => {
  if (gone) closePreview();
});
usePanelIdleCleanup();

function openPreview(item: ClipboardHistoryItem): void {
  searchInput.value?.blur(); // a hidden search field would still take keys
  previewedListItem.value = item;
  previewedItemId.value = item.id;
}

function closePreview(): void {
  previewedItemId.value = null;
  previewedListItem.value = null;
}

// As the panel hides, the list comes back with no slide: a hidden window can
// hold the animation back until it shows again, which would replay it on open
const animatePreview = ref(true);
async function resetView(): Promise<void> {
  // Open on the list, not the search field, so letter hotkeys (P, D) work;
  // ⌘ / focuses search. Focus left there would come back as the panel shows.
  searchInput.value?.blur();
  animatePreview.value = false;
  closePreview();
  await nextTick();
  animatePreview.value = true;
  settleHiddenPage();
}

// The preview pushes in from the right and the list slides out left, and back.
// The leaving view is lifted out of the flow so both share the panel mid-swap.
function slideTransition(offsetClass: string) {
  return {
    enterActiveClass:
      "transition-all duration-200 ease-out motion-reduce:transition-none",
    enterFromClass: `${offsetClass} opacity-0`,
    leaveActiveClass:
      "absolute inset-4 transition-all duration-150 ease-in motion-reduce:transition-none",
    leaveToClass: `${offsetClass} opacity-0`,
  };
}
const previewTransition = slideTransition("translate-x-6");
const listTransition = slideTransition("-translate-x-6");

// The backend opens and closes the panel (backend/panel.ts)
function handlePanelShown({ id }: { id: number }): void {
  currentTime.value = new Date(); // the clock runs late while the page is hidden
  notifyPanelVisibility(true);
  // the second frame starts once the first is on screen
  requestAnimationFrame(() =>
    requestAnimationFrame(() => void tiny.api.call("panelDrawn", { id })),
  );
}

function handlePanelHidden(): void {
  notifyPanelVisibility(false);
  resetPanel();
}

let unsubscribeFromPanel: (() => void)[] = [];

onMounted(() => {
  // the panel starts hidden, unless its page was reloaded while it was open
  void tiny.win.getState().then((state) => {
    if (state?.visible) notifyPanelVisibility(true);
  });
  unsubscribeFromPanel = [
    tiny.api.on(panelShownEvent, handlePanelShown),
    tiny.api.on(panelHiddenEvent, handlePanelHidden),
  ];
  window.addEventListener(resetPanelEvent, resetView);
});

onUnmounted(() => {
  for (const unsubscribe of unsubscribeFromPanel) unsubscribe();
  window.removeEventListener(resetPanelEvent, resetView);
});
const clipboardItemsCount = ref(0);

useHotkeys(
  {
    focusSearch: () => {
      searchInput.value?.focus();
    },
  },
  () => !previewedItem.value,
);
</script>

<template>
  <!-- dark mode tints the vibrancy panel darker; settings and other windows keep the plain panel -->
  <div
    class="relative flex h-screen flex-col overflow-hidden bg-transparent! p-4 dark:bg-black/55!">
    <Transition v-bind="previewTransition" :css="animatePreview">
      <ItemPreview
        v-if="previewedItem"
        :item="previewedItem"
        @back="closePreview" />
    </Transition>
    <!-- hidden, not unmounted, so the list keeps its tab, selection and scroll -->
    <Transition v-bind="listTransition" :css="animatePreview">
      <div v-show="!previewedItem" class="flex min-h-0 flex-1 flex-col gap-3">
        <SearchInput ref="searchInput" v-model="searchQuery" />
        <TabManager
          :search-query="searchQuery"
          :preview-open="!!previewedItem"
          @tab-change="(e: number) => (clipboardItemsCount = e)"
          @preview="openPreview" />
        <HomeFooter :clipboard-items-count="clipboardItemsCount" />
      </div>
    </Transition>
  </div>
</template>
