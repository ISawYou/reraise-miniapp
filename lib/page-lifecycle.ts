export function reloadAfterBackForwardCacheRestore(
  event: Pick<PageTransitionEvent, "persisted">,
  reload: () => void = () => window.location.reload(),
): void {
  if (event.persisted) reload();
}
