/**
 * Runs every 5 minutes from cron or a scheduler:
 *   npm run job:frequent
 *
 * - reminds people of tasks due in the next 15 minutes
 * - sends phone notifications and email that a request didn't get out (retries)
 */
import { getDb } from "@/lib/db";
import { sendPendingMail } from "@/lib/mail";
import { deliverPendingPush } from "@/lib/notifications";
import { remindDueTasks } from "@/lib/services/notification-jobs";

async function main() {
  const started = Date.now();
  const taskReminders = await remindDueTasks();
  const push = await deliverPendingPush(200);
  const mail = await sendPendingMail(100);
  console.log(
    JSON.stringify({
      job: "frequent",
      at: new Date().toISOString(),
      taskReminders,
      pushSent: push.sent,
      pushFailed: push.failed,
      mailSent: mail.sent,
      mailFailed: mail.failed,
      ms: Date.now() - started,
    }),
  );
  await getDb().destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
