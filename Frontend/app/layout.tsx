import './globals.css';
import Navbar from './components/Navbar';

export const metadata = {
  title: 'Blinkit/Zepto Dark Store Fulfillment Engine - Excelsior 2026',
  description: 'Instant E-Commerce Order Fulfillment & Multi-Warehouse Allocation Engine',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 min-h-screen font-sans" suppressHydrationWarning>
        <Navbar />
        <main className="max-w-7xl mx-auto px-4 py-6">
          {children}
        </main>
      </body>
    </html>
  );
}