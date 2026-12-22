"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { AppHeader } from "./app-header";
import { Sidebar } from "./sidebar";

export interface AppShellProps {
  children: React.ReactNode;
  projectTitle?: string;
  headerTitleSlot?: React.ReactNode;
  headerActions?: React.ReactNode;
  sidebarContent?: React.ReactNode;
  className?: string;
}

export function AppShell({
  children,
  projectTitle,
  headerTitleSlot,
  headerActions,
  sidebarContent,
  className,
}: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = React.useState(false);
  const sidebarId = React.useId();
  const menuButtonRef = React.useRef<HTMLButtonElement | null>(null);

  return (
    <div
      className={cn(
        "flex min-h-screen flex-col bg-background text-text",
        className
      )}
    >
      <AppHeader
        sidebarOpen={sidebarOpen}
        sidebarId={sidebarId}
        onOpenSidebar={() => setSidebarOpen(true)}
        menuButtonRef={menuButtonRef}
        projectTitle={projectTitle}
        titleSlot={headerTitleSlot}
        actions={headerActions}
      />
      <Sidebar
        open={sidebarOpen}
        onOpenChange={setSidebarOpen}
        id={sidebarId}
        triggerRef={menuButtonRef}
      >
        {sidebarContent}
      </Sidebar>
      {children}
    </div>
  );
}
