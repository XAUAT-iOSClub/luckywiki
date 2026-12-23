/**
 * Leaves the page after a Server Action that revalidated data.
 *
 * Call it as soon as the action's promise resolves, not from an effect on
 * `useActionState`. Next.js refreshes the current route after such an action,
 * and that update occasionally never commits: effects then do not run, and a
 * `router.push` queued behind it is lost, although the write has succeeded. A
 * full page load depends on neither and always shows fresh data.
 */
export function navigateAfterAction(href: string) {
  window.location.assign(href);
}
