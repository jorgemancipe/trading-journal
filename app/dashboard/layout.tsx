import type { Metadata } from "next";
import "./globals.css";

import NavBar from "./components/NavBar";
import { TradesProvider } from "./context/TradesContext";

export const metadata: Metadata = {
  title: "EdgeLog Trading Journal",
  description: "Import, analyze, and review trading performance.",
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
          <NavBar />

          <main className="min-h-screen lg:pl-64">
            {children}
          </main>
        </TradesProvider>
      </body>
    </html>
  );
}
