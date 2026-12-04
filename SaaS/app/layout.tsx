'use client';

import type { ReactNode } from 'react';
import './globals.css';
import { Header } from '@/components/layout/Header';
import { Sidebar } from '@/components/layout/Sidebar';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Synapsea | Demonstração acadêmica</title>
      </head>
      <body className="bg-background text-white">
        <Sidebar />
        <Header />
        <main className="ml-[280px] mt-20 p-8 space-y-8">
          <p className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm">
            Demonstração acadêmica. As medições e os dispositivos exibidos são fictícios.
          </p>
          {children}
        </main>
      </body>
    </html>
  );
}
