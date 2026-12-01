import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kando Kids — Painel",
  description: "Transporte escolar com localização em tempo real e comunicação com os pais.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-AO">
      <body>{children}</body>
    </html>
  );
}
