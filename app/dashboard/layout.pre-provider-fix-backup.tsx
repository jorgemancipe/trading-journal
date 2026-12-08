import NavBar from "../components/NavBar";
import { TradesProvider } from "../context/TradesContext";

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <TradesProvider>
      <NavBar />

      <main className="min-h-screen lg:pl-64">
        {children}
      </main>
    </TradesProvider>
  );
}
