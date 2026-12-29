import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: {
    default: "MediFlow — Healthcare Operations Platform",
    template: "%s · MediFlow",
  },
  description:
    "MediFlow brings appointments, live queues, diagnostics, billing and branch oversight into one reliable platform for multi-branch consultation and diagnostic centres.",
  applicationName: "MediFlow",
};

export const viewport: Viewport = {
  themeColor: "#158367",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
