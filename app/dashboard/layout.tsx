import NavBar from "../components/NavBar";

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      <NavBar />

      <main className="min-h-screen lg:pl-64">
        {children}
      </main>
    </>
  );
}