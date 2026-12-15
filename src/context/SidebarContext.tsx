"use client";

import type React from "react";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

interface SidebarContextType {
  isExpanded: boolean;
  isMobileOpen: boolean;
  isHovered: boolean;
  toggleSidebar: () => void;
  setSidebarExpanded: (expanded: boolean, persist?: boolean) => void;
  toggleMobileSidebar: () => void;
  setIsHovered: (hovered: boolean) => void;
  setIsMobileOpen: (open: boolean) => void;
}

const SIDEBAR_STORAGE_KEY = "nx.sidebar.collapsed";

const SidebarContext = createContext<SidebarContextType>({
  isExpanded: true,
  isMobileOpen: false,
  isHovered: false,
  toggleSidebar: () => {},
  setSidebarExpanded: () => {},
  toggleMobileSidebar: () => {},
  setIsHovered: () => {},
  setIsMobileOpen: () => {},
});

export function SidebarProvider({ children }: { children: React.ReactNode }) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    try {
      setIsExpanded(localStorage.getItem(SIDEBAR_STORAGE_KEY) !== "1");
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 1280;
      setIsMobile(mobile);
      if (!mobile) {
        setIsMobileOpen(false);
      }
    };

    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const setSidebarExpanded = useCallback((expanded: boolean, persist = true) => {
    setIsExpanded(expanded);
    if (persist) {
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, expanded ? "0" : "1");
      } catch {
        /* ignore */
      }
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    setIsExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "0" : "1");
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const toggleMobileSidebar = useCallback(() => {
    setIsMobileOpen((prev) => !prev);
  }, []);

  return (
    <SidebarContext.Provider
      value={{
        isExpanded: isMobile ? false : isExpanded,
        isMobileOpen,
        isHovered,
        toggleSidebar,
        setSidebarExpanded,
        toggleMobileSidebar,
        setIsHovered,
        setIsMobileOpen,
      }}
    >
      {children}
    </SidebarContext.Provider>
  );
}

export function useSidebar() {
  return useContext(SidebarContext);
}
