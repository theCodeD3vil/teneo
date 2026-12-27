/** The item to select once the list has changed. The panel opens on its first
 *  item, so a copy made while it's hidden takes the selection. Once it's on
 *  screen the selection stays put, as the user may be about to act on it. */
export function activeItemAfterChange(
  items: readonly { id: string }[],
  activeItemId: string | null,
  isPanelShown: boolean,
): string | null {
  if (isPanelShown && items.some(({ id }) => id === activeItemId))
    return activeItemId;
  return items[0]?.id ?? null;
}
