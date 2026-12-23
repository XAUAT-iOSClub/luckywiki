import { Page } from "@/components/ui/page-ui";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Shown while an admin page loads its data.
 *
 * Every admin route segment needs its own `loading.tsx` with this. Without a
 * boundary, React keeps the old page until all data has arrived, and in the
 * React build bundled with Next.js 16.2 that final switch is sometimes never
 * made: the link appears dead although the response is complete.
 */
export function AdminLoading() {
  return (
    <Page>
      <div aria-hidden="true" className="space-y-7">
        <div className="space-y-2.5">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <div className="space-y-5 rounded-lg border border-border/70 bg-card p-5">
          {[0, 1, 2, 3, 4].map((row) => (
            <div className="space-y-2" key={row}>
              <Skeleton className="h-3.5 w-48 max-w-full" />
              <Skeleton className="h-3 w-80 max-w-full" />
            </div>
          ))}
        </div>
      </div>
    </Page>
  );
}
