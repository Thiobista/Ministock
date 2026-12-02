import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "MiniStock", template: "%s · MiniStock" },
  description: "Stock & financial management for a single-branch business",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
