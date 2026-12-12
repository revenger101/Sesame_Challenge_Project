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
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    LocalNotifications: {
      // White silhouette in android/app/src/main/res/drawable (`npm run android:brand`).
      smallIcon: 'ic_stat_challenge',
      iconColor: '#003c9a',
    },
  },
};

export default config;
