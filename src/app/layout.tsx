import type { Metadata } from "next";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: "ORBIT Intelligence — Web3 opportunity workspace",
  description:
    "ORBIT Intelligence unifies Hotcoin Prospector (exchange listing prospecting) and Web3 Opportunity Hunter (client and service opportunity intelligence).",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        {children}
        <Toaster theme="dark" position="top-right" richColors closeButton />
      </body>
    </html>
  );
}
