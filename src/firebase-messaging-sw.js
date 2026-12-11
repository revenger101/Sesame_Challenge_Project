/* eslint-disable */
/**
 * Firebase Cloud Messaging service worker (web push for the PWA).
 *
 * Registered by DeviceNotificationsService with the web app config in its URL
 * (`/firebase-messaging-sw.js?config=…`), so no project value is hard-coded here.
 * Keep FIREBASE_VERSION equal to the `firebase` version of package.json.
 */
const FIREBASE_VERSION = '13.5.0';

importScripts(
  `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-app-compat.js`,
  `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-messaging-compat.js`,
);

const config = JSON.parse(new URL(self.location.href).searchParams.get('config') || '{}');

if (config.apiKey && config.projectId) {
  firebase.initializeApp(config);
  const messaging = firebase.messaging();

  // Messages with a `notification` part are displayed by the SDK itself (the job
  // sends `webpush.fcmOptions.link`); data-only messages are displayed here.
  messaging.onBackgroundMessage((payload) => {
    if (payload.notification) return;
    const data = payload.data || {};
    self.registration.showNotification(data.title || 'Challenge', {
      body: data.body || '',
      icon: '/assets/icon/icon-192.png',
      badge: '/assets/icon/icon-192.png',
      data: { link: data.link || '/app/inbox' },
      tag: data.tag || undefined,
    });
  });
}

/** Opens (or focuses) the app on the notification's link. */
self.addEventListener('notificationclick', (event) => {
  const link = (event.notification.data && event.notification.data.link) || '/app/inbox';
  event.notification.close();
  const url = new URL(link, self.location.origin).href;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const w of windows) {
        if (w.url.startsWith(self.location.origin) && 'focus' in w) {
          w.navigate(url);
          return w.focus();
        }
      }
      return clients.openWindow(url);
    }),
  );
});
