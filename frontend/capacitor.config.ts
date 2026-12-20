import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.innovationcenter.spark',
  appName: 'Spark Innovation Center',
  webDir: 'out',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'icms-topaz.vercel.app',
      'sparkinnovation.vercel.app',
      '*.supabase.co',
    ],
  },
};

export default config;
