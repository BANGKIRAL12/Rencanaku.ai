"use client";

import * as React from "react";
import { AppHeader } from "./app-header";
import { Sidebar } from "./sidebar";

export interface AppShellProps {
  children: React.ReactNode;
  projectTitle?: string;
  headerActions?: React.ReactNode;
  sidebarContent?: React.ReactNode;
}

export function AppShell({
  children,
  projectTitle,
  headerActions,
  sidebarContent,
}: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = React.useState(false);
  const sidebarId = React.useId();
  const menuButtonRef = React.useRef<HTMLButtonElement | null>(null);

  return (
    <div className="flex min-h-screen flex-col bg-background text-text">
      <AppHeader
        sidebarOpen={sidebarOpen}
        sidebarId={sidebarId}
        onOpenSidebar={() => setSidebarOpen(true)}
        menuButtonRef={menuButtonRef}
        projectTitle={projectTitle}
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
