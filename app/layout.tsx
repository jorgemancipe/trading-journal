import type { Metadata, Viewport } from "next";
import "./globals.css";

import AccountBar from "./components/AccountBar";
import AutoSchwabImport from "./components/AutoSchwabImport";
import Sidebar from "./components/Sidebar";
import { TradesProvider } from "./context/TradesContext";

export const metadata: Metadata = {
  title: "EdgeLog Trading Journal",
  description: "Import, analyze, and review your trades.",
  applicationName: "EdgeLog",
  appleWebApp: {
    capable: true,
    title: "EdgeLog",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#070b12",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#070b12] text-slate-200 antialiased">
        <TradesProvider>
          <div className="flex min-h-screen">
            <Sidebar />

            <main className="min-w-0 flex-1">
              <AccountBar />
              <AutoSchwabImport />
              {children}
            </main>
          </div>
        </TradesProvider>
      </body>
    </html>
  );
}