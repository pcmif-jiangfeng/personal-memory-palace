import Link from "next/link";
import { hallUrl, type TourScope } from "@/domain/gallery-links";

export function TourPass({
  chapter,
  children,
  ...scope
}: TourScope & {
  chapter?: string;
  children: React.ReactNode;
}) {
  return (
    <Link prefetch={false} className="tour-pass" href={hallUrl(scope, chapter)}>
      <i aria-hidden="true" />
      <span>
        <small aria-hidden="true">PIXEL TOUR</small>
        {children}
      </span>
      <span aria-hidden="true">→</span>
    </Link>
  );
}
