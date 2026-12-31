import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import { ThemeProvider } from "@/context/ThemeContext";
import { ConfirmProvider } from "@/context/ConfirmContext";
import { ContextMenuGuard } from "@/components/security/ContextMenuGuard";
import { GlobalErrorMonitor } from "@/components/ui/GlobalErrorMonitor";
import "./globals.css";

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
  display: "swap",
});

export const metadata: Metadata = {
  title: "NexusCRM — Plataforma de Atendimento e Automação com IA",
  description: "Plataforma corporativa multiempresa de atendimento omnichannel, CRM e automação com IA.",
  icons: {
    icon: [
      { url: "/brand/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: [{ url: "/brand/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0B1F3A" };

const THEME_INIT_SCRIPT = `(function(){try{if(localStorage.getItem("nx.theme")==="dark"){document.documentElement.classList.add("dark");document.documentElement.setAttribute("data-color-scheme","dark");}else{document.documentElement.setAttribute("data-color-scheme","light");}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={outfit.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body suppressHydrationWarning>
        <ContextMenuGuard />
        <ThemeProvider>
          <ConfirmProvider>
            {children}
            <GlobalErrorMonitor />
          </ConfirmProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
