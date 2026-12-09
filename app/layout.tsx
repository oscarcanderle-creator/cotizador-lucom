import AgendaGlobal from "../components/AgendaGlobal";
import WebchatPGL from "../components/webchat/WebchatPGL";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PGL Lucom",
  description: "Plataforma de Gestión Lucom",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.png", apple: "/apple-icon.png" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: "try{document.documentElement.dataset.theme=localStorage.getItem('pgl-tema-global')==='dark'?'dark':'light'}catch(e){document.documentElement.dataset.theme='light'}" }} />
        <script dangerouslySetInnerHTML={{ __html: "try{document.documentElement.dataset.ancho=(localStorage.getItem('pgl-ancho-global')??(localStorage.getItem('pgl-gestion-vista-ampliada')==='1'?'ampliado':'normal'))==='ampliado'?'ampliado':'normal'}catch(e){document.documentElement.dataset.ancho='normal'}" }} />
      </head>
      <body className="min-h-full flex flex-col">
          {children}
          <WebchatPGL />
          <AgendaGlobal />
        </body>
    </html>
  );
}
