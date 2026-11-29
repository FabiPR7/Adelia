import { onSchedule } from 'firebase-functions/v2/scheduler'
import { processDueNotificationJobs } from '../server/notifications/service.ts'
import { sendTodaysBirthdayGreetings } from '../server/notifications/birthdays.ts'

async function runDueNotificationJobs() {
  try {
    const processed = await processDueNotificationJobs()
    if (processed > 0) {
      console.log(`Processed ${processed} scheduled notifications`)
    }
  } catch (error) {
    console.error('Scheduled notification processor failed:', error)
  }
  // Felicitaciones de cumpleaños: una vez al día, desde las 10:00 de España.
  try {
    const greeted = await sendTodaysBirthdayGreetings()
    if (greeted > 0) {
      console.log(`Sent ${greeted} birthday greetings`)
    }
  } catch (error) {
    console.error('Birthday greetings failed:', error)
  }
}

export const processDueNotifications = onSchedule(
  {
    schedule: 'every 5 minutes',
    region: 'europe-west1',
    timeZone: 'Europe/Madrid',
  },
  runDueNotificationJobs,
)
