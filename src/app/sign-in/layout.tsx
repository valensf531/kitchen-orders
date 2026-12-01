import { Fraunces } from 'next/font/google';
import { InstanceTitle } from '@/components/InstanceTitle';

/* Serif editorial solo para el login: le da carácter de restaurante sin
   cambiar la tipografía del panel de operación. */
const display = Fraunces({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
  style: ['normal', 'italic'],
});

export default function SignInLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${display.variable} min-h-dvh`}>
      <InstanceTitle />
      {children}
    </div>
  );
}
