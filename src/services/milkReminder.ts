import { Capacitor } from '@capacitor/core';
import { MILK_CHECK_HOUR } from '../utils/milkNightCheck';

const MILK_NOTIFICATION_ID = 2200;

/**
 * Schedules the daily 10 PM "Aaj doodh pura aaya?" phone notification on the
 * Android app. It repeats every day and fires even when the app is closed.
 * The web/PWA build has no background scheduler, so it relies on the in-app pop-up.
 */
export async function scheduleMilkReminder(onTap: () => void): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) return () => {};
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    let permission = await LocalNotifications.checkPermissions();
    if (permission.display === 'prompt' || permission.display === 'prompt-with-rationale') {
      permission = await LocalNotifications.requestPermissions();
    }
    if (permission.display !== 'granted') return () => {};

    await LocalNotifications.cancel({ notifications: [{ id: MILK_NOTIFICATION_ID }] });
    await LocalNotifications.schedule({
      notifications: [{
        id: MILK_NOTIFICATION_ID,
        title: 'Aaj ka doodh 🥛',
        body: 'Kya aaj doodh pura aaya ya kam? Tap karke confirm karein.',
        schedule: { on: { hour: MILK_CHECK_HOUR, minute: 0 }, allowWhileIdle: true },
        extra: { kind: 'milk-night-check' }
      }]
    });

    const handle = await LocalNotifications.addListener('localNotificationActionPerformed', action => {
      if (action.notification.id === MILK_NOTIFICATION_ID) onTap();
    });
    return () => { handle.remove(); };
  } catch (error) {
    console.warn('Milk reminder could not be scheduled:', error);
    return () => {};
  }
}

/** Removes the 10 PM notification, e.g. when milk tracking is turned off. */
export async function cancelMilkReminder(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.cancel({ notifications: [{ id: MILK_NOTIFICATION_ID }] });
  } catch { /* nothing scheduled */ }
}
