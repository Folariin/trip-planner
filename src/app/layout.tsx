import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import { PreviewBanner } from "@/components/PreviewBanner";
import { ToastProvider } from "@/components/ui/Toast";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-space-grotesk", display: "swap" });

export const metadata: Metadata = {
  title: "Trip Planner",
  description: "Plan group trips together: the plan, the costs and who owes what, in one place.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f6b5e",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${spaceGrotesk.variable}`}>
      <body className="min-h-dvh bg-ground font-sans text-ink antialiased">
        <ToastProvider>
          <div className="mx-auto flex min-h-dvh max-w-md flex-col bg-ground">
            <PreviewBanner />
            {children}
          </div>
        </ToastProvider>
      </body>
    </html>
  );
}
