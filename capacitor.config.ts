import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'tn.sesame.challenge',
  appName: 'Challenge SESAME',
  webDir: 'www',
  android: {
    // Firestore and Auth use HTTPS only.
    allowMixedContent: false,
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    LocalNotifications: {
      // White silhouette in android/app/src/main/res/drawable (see README).
      smallIcon: 'ic_stat_challenge',
      iconColor: '#1f4e9c',
    },
  },
};

export default config;
