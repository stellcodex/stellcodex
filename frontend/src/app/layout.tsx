import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "STELLCODEX",
  icons: {icon: "/favicon.ico"},
  metadataBase: new URL("https://www.stellcodex.com"),
  description: "Deterministic manufacturing decision platform",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
