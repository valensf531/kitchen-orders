import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import { PwaRegister } from "@/components/PwaRegister";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000",
  ),
  title: "Pedidos y gestión del restaurante",
  description:
    "Pedidos, cocina, salón y caja conectados en un solo lugar.",
  applicationName: "Pedidos",
  icons: {
    icon: "/api/public/branding/icon?v=2",
    apple: "/api/public/branding/icon?v=2",
  },
  openGraph: {
    title: "Pedidos y gestión del restaurante",
    description:
      "Pedidos, cocina, salón y caja conectados en un solo lugar.",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Pedidos y gestión del restaurante",
    description:
      "Pedidos, cocina, salón y caja conectados en un solo lugar.",
  },
};

export const viewport: Viewport = {
  themeColor: "#fffbf7",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={geist.variable} suppressHydrationWarning>
      <body className="antialiased">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
