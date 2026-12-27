import { computed, ref } from "vue";

export const resetPanelEvent = "teneo:reset-panel";
export const panelVisibilityEvent = "teneo:panel-visibility";

// Puts the page back to how the panel opens: the All tab, at the top. Sent as
// the panel hides, so the render happens while it's hidden.
export function resetPanel(): void {
  window.dispatchEvent(new Event(resetPanelEvent));
}

const panelShown = ref(false);

/** Whether the panel is on screen. Hidden, it keeps the start of its list up
 *  to date, and leaves the rest until it shows. */
export const isPanelShown = computed(() => panelShown.value);

/** Tells the page the panel was just hidden or shown: while it's hidden, what
 *  it cached for the list is let go of (see usePanelIdleCleanup). */
export function notifyPanelVisibility(visible: boolean): void {
  panelShown.value = visible;
  window.dispatchEvent(
    new CustomEvent(panelVisibilityEvent, { detail: { visible } }),
  );
}

/** Draw the hidden page as it will open: laid out, and with its transitions
 *  over. It would otherwise hold them back and play them as the panel shows. */
export function settleHiddenPage(): void {
  if (isPanelShown.value) return;
  void document.body.offsetHeight;
  for (const animation of document.getAnimations()) {
    if (animation instanceof CSSTransition) animation.finish();
  }
}

export function isPanelVisibilityEvent(
  event: Event,
): event is CustomEvent<{ visible: boolean }> {
  return event.type === panelVisibilityEvent;
}

/** Hide the panel, e.g. once an opened file or link takes the user elsewhere. */
export async function hidePanel(): Promise<void> {
  await tiny.api.call("hidePanel");
  notifyPanelVisibility(false);
  resetPanel();
}
