import type { Metadata } from 'next';
import './globals.css';
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";
import { SettingsProvider } from "@/lib/settings";
import { WatchlistProvider } from "@/lib/watchlist";
import { NotificationToasts } from "@/components/watchlist/NotificationToasts";

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

export const metadata: Metadata = {
  title: 'SKYGRID — Aviation Intelligence',
  description: 'Professional aviation airspace visualization and monitoring platform.',
};

import { TooltipProvider } from "@/components/ui/tooltip";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={cn("dark", "font-sans", geist.variable)}>
      <body className="antialiased">
        <SettingsProvider>
          <WatchlistProvider>
            <TooltipProvider>
              {children}
              <NotificationToasts />
            </TooltipProvider>
          </WatchlistProvider>
        </SettingsProvider>
      </body>
    </html>
  );
}
