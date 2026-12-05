import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Fat Burn Code",
  description: "Your 90-day dashboard for daily actions and progress.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
