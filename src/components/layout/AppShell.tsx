'use client';

import { useState } from 'react';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { AppMode } from '@/types/aircraft';

interface AppShellProps {
  children: React.ReactNode;
  mode: AppMode;
  pageTitle?: string;
  lastUpdated?: Date | null;
}

export function AppShell({ children, mode, pageTitle, lastUpdated }: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      <div className="flex flex-1 flex-col overflow-hidden">
        <TopBar mode={mode} title={pageTitle} lastUpdated={lastUpdated} />
        <main className="flex-1 overflow-auto" id="main-content">
          {children}
        </main>
      </div>
    </div>
  );
}
