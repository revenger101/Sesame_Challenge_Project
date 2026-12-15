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
    // The app has no dark theme: dark icons on light bars, whatever the phone's setting.
    SystemBars: { style: 'LIGHT' },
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
