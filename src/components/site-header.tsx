"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { isNavigationItemActive } from "@/components/site-navigation";
import { museumVisitPath, museumVisitTokenFromPath } from "@/domain/museum-visit";
import { MuseumShareButton } from "@/components/museum-share-button";
import { copy } from "@/i18n/zh-CN";
import { MuseumSwitcher } from "@/components/museum-switcher";
import { currentSwitcherMuseum, type SwitcherMuseum } from "@/domain/museum-switcher";
import { AccountMenu } from "@/components/account-menu";

const ownerNavigationItems = [
  { href: "/", label: copy.nav.gallery, marker: "◇" },
  { href: "/workspace", label: copy.nav.workspace, marker: "▦" },
  { href: "/stages", label: copy.nav.stages, marker: "Ⅱ" },
  { href: "/search", label: copy.nav.search, marker: "⌕" },
  { href: "/trash", label: copy.nav.trash, marker: "○" },
] as const;

const visitorNavigationItems = [
  { href: "/account/login", label: "登录", marker: "○" },
  { href: "/register", label: "注册", marker: "◇" },
] as const;

export function SiteHeader({
  owner,
  museums = [],
  user = null,
}: {
  owner: boolean;
  museums?: SwitcherMuseum[];
  user?: { displayName: string; email: string } | null;
}) {
  const pathname = usePathname();
  const queryMuseumId = useSearchParams().get("museumId");
  const selectedMuseum = currentSwitcherMuseum(museums, pathname, queryMuseumId);
  const museumId = selectedMuseum?.id ?? null;
  const visitToken = museumVisitTokenFromPath(pathname);
  const visitor = pathname.startsWith("/visit/") || pathname.startsWith("/share/");
  const member = museums.length > 0;
  const navigationItems = visitToken
    ? [
        { href: museumVisitPath(visitToken), label: copy.nav.gallery, marker: "◇" },
        { href: `${museumVisitPath(visitToken)}#stage-shelf`, label: copy.nav.stages, marker: "Ⅱ" },
        {
          href: `${museumVisitPath(visitToken)}#visit-search`,
          label: copy.nav.search,
          marker: "⌕",
        },
      ]
    : !visitor && (member || owner)
      ? ownerNavigationItems
      : visitorNavigationItems;
  const scopedHref = (href: string) =>
    !visitor && member && museumId ? `${href}?museumId=${encodeURIComponent(museumId)}` : href;

  return (
    <header className="site-header">
      <Link
        className="brand"
        href={
          visitToken ? museumVisitPath(visitToken) : visitor ? "/account/login" : scopedHref("/")
        }
      >
        {copy.brand}
      </Link>
      {!visitor && museums.length > 1 ? (
        <MuseumSwitcher museums={museums} selectedMuseumId={museumId} />
      ) : null}
      <nav aria-label={copy.common.mainNavigation}>
        <MuseumShareButton
          key={visitToken ?? museumId ?? "none"}
          museumId={visitor ? null : museumId}
          canManage={!visitor && selectedMuseum?.role === "owner"}
          visitToken={visitToken}
        />
        {navigationItems.map((item) => {
          const active = isNavigationItemActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              className={active ? "is-active" : undefined}
              href={scopedHref(item.href)}
              aria-current={active ? "page" : undefined}
            >
              <span className="site-nav-marker" aria-hidden="true">
                {item.marker}
              </span>
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
      {!visitor && user ? <AccountMenu user={user} museumId={museumId} /> : null}
    </header>
  );
}
