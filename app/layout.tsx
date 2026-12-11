import type { Metadata, Viewport } from "next";
import { Onest } from "next/font/google";
import "./globals.css";
import { BottomNav } from "@/components/bottom-nav";
import { TelegramAppShell } from "@/components/telegram-app-shell";
import { TelegramDebugOverlay } from "@/components/telegram-debug-overlay";
import { AccessGate } from "@/components/access-gate";
import { WinterEditionProvider } from "@/components/winter-edition/winter-edition-provider";
import { isWinterEditionEnabled } from "@/config/winter-edition";

const onest = Onest({
  subsets: ["latin", "cyrillic"],
  variable: "--font-ui",
  display: "swap",
});

export const metadata: Metadata = {
  title: "РЕРЕЙЗ",
  description: "Telegram Mini App for РЕРЕЙЗ",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#000000",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const winterEnabled = isWinterEditionEnabled();

  return (
    <html lang="ru">
      <body
        className={`${onest.variable} telegram-app-body min-h-screen bg-black text-white antialiased`}
      >
        <TelegramAppShell />
        <TelegramDebugOverlay />
        <WinterEditionProvider enabled={winterEnabled}>
          <div className="telegram-app-safe-area min-h-screen pb-[calc(env(safe-area-inset-bottom)+108px)]">
            <AccessGate>
              {children}
              <BottomNav />
            </AccessGate>
          </div>
        </WinterEditionProvider>
      </body>
    </html>
  );
}
