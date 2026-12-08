import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Motion } from "@/components/ui/motion";
import ConnectionNotice from "@/components/ConnectionNotice";
import { LanguageSync } from "@/components/LanguageSwitch";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Stackee",
  description: "Your shop's website, built with you step by step.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // Browser extensions (e.g. grammar checkers) add attributes to <html>/<body> before React loads;
    // suppressHydrationWarning keeps that from showing up as a hydration error. It only applies one level deep.
    <html lang="en" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable} font-sans antialiased`} suppressHydrationWarning>
        <Motion>{children}</Motion>
        <ConnectionNotice />
        <LanguageSync />
      </body>
    </html>
  );
}
