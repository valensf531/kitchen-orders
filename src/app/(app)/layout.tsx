import { redirect } from 'next/navigation';
import { getSession } from '../../lib/auth-server'
import { InstanceTitle } from '@/components/InstanceTitle';
import { PreferencesProvider } from '@/components/PreferencesProvider';
import { PreferencesThemeScript } from '@/components/PreferencesThemeScript';

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await getSession();

  if (!session) {
    redirect("/sign-in");
  }

  return (
    <PreferencesProvider>
      <PreferencesThemeScript />
      <InstanceTitle />
      {children}
    </PreferencesProvider>
  )
}