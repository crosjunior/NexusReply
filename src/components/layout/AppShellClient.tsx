"use client";

import type { CSSProperties } from "react";
import { SidebarProvider, useSidebar } from "@/context/SidebarContext";

function ShellContent({
  brandVars,
  sidebar,
  topBar,
  banner,
  mobileNav,
  children,
}: {
  brandVars: CSSProperties;
  sidebar: React.ReactNode;
  topBar: React.ReactNode;
  banner?: React.ReactNode;
  mobileNav: React.ReactNode;
  children: React.ReactNode;
}) {
  const { isExpanded, isHovered, isMobileOpen, setIsMobileOpen } = useSidebar();

  return (
    <div
      className="min-h-screen bg-gray-50 text-navy-900 dark:bg-charcoal-950 dark:text-white/90"
      style={brandVars}
    >
      {sidebar}

      {isMobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-navy-950/50 backdrop-blur-xs xl:hidden"
          onClick={() => setIsMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <div
        className={`flex min-h-screen flex-1 flex-col transition-[margin] duration-300 ease-in-out pb-16 md:pb-0 ${
          isExpanded || isHovered ? "xl:ms-[280px]" : "xl:ms-[88px]"
        }`}
      >
        {topBar}
        {banner}
        <main className="w-full flex-1 min-w-0">{children}</main>
      </div>

      {mobileNav}
    </div>
  );
}

export function AppShellClient(props: {
  brandVars: CSSProperties;
  sidebar: React.ReactNode;
  topBar: React.ReactNode;
  banner?: React.ReactNode;
  mobileNav: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <SidebarProvider>
      <ShellContent {...props} />
    </SidebarProvider>
  );
}
