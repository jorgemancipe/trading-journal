export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The sidebar and spacing come from the root layout.
  return children;
}
