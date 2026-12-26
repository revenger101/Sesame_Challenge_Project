import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'tn.sesame.challenge',
  appName: 'Challenge SESAME',
  webDir: 'www',
  // Same colour as the splash screen: no white flash while the web view starts.
  backgroundColor: '#f5f7fb',
  android: {
    // Firestore and Auth use HTTPS only.
    allowMixedContent: false,
  },
  plugins: {
    // Follows the phone at start-up; theme.service.ts then matches the icons to
    // the appearance chosen in « Moi » (Automatique, Clair, Sombre).
    SystemBars: { style: 'DEFAULT' },
    PushNotifications: {
      // While the app is open, it shows the message itself (device-notifications.service.ts).
      presentationOptions: [],
    },
    FirebaseAuthentication: {
      // The plugin only asks Android for the Google account; the session stays in the web SDK.
      skipNativeAuth: true,
      providers: ['google.com'],
    },
    LocalNotifications: {
      // White silhouette in android/app/src/main/res/drawable (`npm run android:brand`).
      smallIcon: 'ic_stat_challenge',
      iconColor: '#003c9a',
    },
  },
};

export default config;
