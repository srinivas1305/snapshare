import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '@/contexts/AuthContext';
import { destinationToHref, parseSnapShareInput } from '@/lib/deepLinks';
import { colors } from '@/theme';

function DeepLinkBridge() {
  const router = useRouter();
  const url = Linking.useURL();

  useEffect(() => {
    if (!url) return;
    const dest = parseSnapShareInput(url);
    if (dest) {
      router.push(destinationToHref(dest) as never);
    }
  }, [url, router]);

  return null;
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 20_000,
            retry: 1,
          },
        },
      })
  );

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <StatusBar style="dark" />
          <DeepLinkBridge />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.surface },
              headerTintColor: colors.ink,
              headerShadowVisible: false,
              contentStyle: { backgroundColor: colors.canvas },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="login" options={{ title: 'Sign in' }} />
            <Stack.Screen name="register" options={{ title: 'Create account' }} />
            <Stack.Screen name="qr-scanner" options={{ title: 'Scan Event QR' }} />
            <Stack.Screen name="occasions/new" options={{ title: 'New Occasion' }} />
            <Stack.Screen name="occasions/[id]" options={{ title: 'Studio Occasion' }} />
            <Stack.Screen name="gallery/[code]" options={{ title: 'Guest Gallery' }} />
            <Stack.Screen
              name="gallery/[code]/delivery/[deliveryId]"
              options={{ title: 'Photo Pack' }}
            />
            <Stack.Screen name="join/[inviteCode]" options={{ title: 'Join Occasion Group' }} />
            <Stack.Screen name="groups/[occasionId]" options={{ title: 'Occasion Group' }} />
            <Stack.Screen name="circles/[id]" options={{ title: 'Group' }} />
            <Stack.Screen name="circles/join/[inviteCode]" options={{ title: 'Join Group' }} />
          </Stack>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
