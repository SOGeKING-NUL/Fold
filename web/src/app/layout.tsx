import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import "./globals.css";
import { Navbar } from "@/components/Navbar";
import { BackendNotice } from "@/components/BackendNotice";
import { Anek_Devanagari, Anek_Latin, JetBrains_Mono } from "next/font/google";

const sans = Anek_Latin({
  subsets: ["latin", "latin-ext"],
  axes: ["wdth"],
  display: "swap",
  variable: "--font-anek",
});

const deva = Anek_Devanagari({
  subsets: ["devanagari"],
  axes: ["wdth"],
  display: "swap",
  preload: false,
  variable: "--font-anek-deva",
});

// latin-ext carries the ₹ glyph
const mono = JetBrains_Mono({
  subsets: ["latin", "latin-ext"],
  display: "swap",
  variable: "--font-receipt",
});

export const metadata: Metadata = {
  title: "Fold: say it, snap it, type it, tracked",
  description: "Tell Fold what you spent in Hindi, English or Hinglish. It writes the entry, picks the category and keeps your balances right.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider signInUrl="/login" signUpUrl="/sign-up" appearance={{ cssLayerName: "clerk" }}>
      <html lang="en" className={`${sans.variable} ${deva.variable} ${mono.variable} h-full antialiased`}>
        <body className="min-h-full flex flex-col font-sans">
          <Navbar />
          <BackendNotice />
          <div className="flex-1 flex flex-col">{children}</div>
        </body>
      </html>
    </ClerkProvider>
  );
}
