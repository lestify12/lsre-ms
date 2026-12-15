import Link from "next/link";
import { buttonClass } from "./ui";

export function Pager({
  page,
  hasMore,
  href,
  labels,
}: {
  page: number;
  hasMore: boolean;
  href: (page: number) => string;
  labels: { previous: string; next: string };
}) {
  if (page <= 1 && !hasMore) return null;
  return (
    <div className="mt-4 flex justify-between">
      {page > 1 ? <Link className={buttonClass("secondary", "sm")} href={href(page - 1)}>{labels.previous}</Link> : <span />}
      {hasMore ? <Link className={buttonClass("secondary", "sm")} href={href(page + 1)}>{labels.next}</Link> : null}
    </div>
  );
}
