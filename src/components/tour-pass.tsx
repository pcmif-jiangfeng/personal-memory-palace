import Link from "next/link";
import { hallUrl } from "@/domain/gallery-links";

export function TourPass({
  museumId,
  chapter,
  children,
}: {
  museumId: string;
  chapter?: string;
  children: React.ReactNode;
}) {
  return (
    <Link className="tour-pass" href={hallUrl(museumId, chapter)}>
      <i aria-hidden="true" />
      <span>
        <small aria-hidden="true">PIXEL TOUR</small>
        {children}
      </span>
      <span aria-hidden="true">→</span>
    </Link>
  );
}
