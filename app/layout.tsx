import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import Navbar from "./components/Navbar";
import { PageVisibilityProvider } from "./components/PageVisibility";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "Minton3T Leaderboard",
  description: "Badminton player ranking leaderboard",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${inter.variable} antialiased`}>
        <PageVisibilityProvider>
          <Navbar />
          <div className="pt-16">
            {children}
          </div>
        </PageVisibilityProvider>
      </body>
    </html>
  );
}
