// Demo recording helper: run the app's REAL engine on demand so a scene can show what normally happens at a set time.
//   forecast            → the 13:30 model forecast for tomorrow (same trigger as the D365 upload, L7)
//   checkpoint OPPORTUNITY|CHEER [HH:mm] → the checkpoint as if the clock were HH:mm today (default 14:05 / 18:00)
//   reset-checkpoints   → delete TODAY's checkpoint alerts + run marks, so a re-take fires them (and their toasts) again
// Nothing here is faked: the alerts and forecast come from the same code the server timer runs (SM5, SM6, S7).
// Refuses the main database. Run with the react-server condition so "server-only" modules load outside Next:
//   npx tsx --conditions react-server scripts/demo/trigger.ts checkpoint OPPORTUNITY
import { config } from "dotenv";

config({ quiet: true });
if ((process.env.DATABASE_URL ?? "").includes("89a4ecf7dc")) {
    console.error("Refusing: DATABASE_URL points at the main database. Use the demo database for recordings.");
    process.exit(1);
}

async function main() {
    const { db } = await import("@/lib/db");
    const { STORE_NO } = await import("@/lib/config");
    const { todayDate } = await import("@/lib/time");

    /** Today's real Bangkok date at HH:mm Bangkok time. */
    function todayAt(hhmm: string): Date {
        const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
        return new Date(`${ymd}T${hhmm}:00+07:00`);
    }

    const [cmd, arg1, arg2] = process.argv.slice(2);

    try {
        if (cmd === "forecast") {
            const { runForecastAfterLoad } = await import("@/lib/forecast/trigger");
            const day = todayDate().toISOString().slice(0, 10);
            const r = await runForecastAfterLoad(day, STORE_NO);
            console.log(JSON.stringify({ forecast: r }));
        } else if (cmd === "checkpoint" && (arg1 === "OPPORTUNITY" || arg1 === "CHEER")) {
            const { runDueCheckpoints } = await import("@/lib/alerts/engine");
            const clock = arg2 ?? (arg1 === "OPPORTUNITY" ? "14:05" : "18:00");
            // runDueCheckpoints compares the clock with the branch's check times, so pick a moment inside the right window
            const ran = await runDueCheckpoints(STORE_NO, todayAt(clock));
            console.log(JSON.stringify({ checkpoint: arg1, clock, ran }));
        } else if (cmd === "reset-checkpoints") {
            const day = todayDate().toISOString().slice(0, 10);
            const start = todayAt("00:00");
            const alerts = await db.alert.deleteMany({
                where: {
                    storeNo: STORE_NO,
                    createdAt: { gte: start },
                    OR: [{ message: { startsWith: "Opportunity sale" } }, { message: { startsWith: "Cheer sale" } }],
                },
            });
            const marks = await db.auditLog.deleteMany({
                where: { action: "CHECKPOINT_RUN", entityId: { in: [`${STORE_NO}:${day}:OPPORTUNITY`, `${STORE_NO}:${day}:CHEER`] } },
            });
            console.log(JSON.stringify({ deletedAlerts: alerts.count, deletedRunMarks: marks.count }));
        } else if (cmd === "reset-order-day") {
            // Re-take of scenes 1–5: undo today's earlier takes, so the order card is unconfirmed and "Provisional" again.
            // Deletes tomorrow's order lines and today's MODEL forecast for tomorrow; the provisional baseline stays.
            const tomorrow = new Date(todayDate().getTime() + 86_400_000);
            const lines = await db.orderLine.deleteMany({ where: { storeNo: STORE_NO, deliveryDate: tomorrow } });
            const fc = await db.forecast.deleteMany({
                where: { storeNo: STORE_NO, targetDate: tomorrow, runAt: { gte: todayAt("00:00") }, modelVersion: { version: { not: "baseline-4w" } } },
            });
            console.log(JSON.stringify({ deletedOrderLines: lines.count, deletedModelForecastRows: fc.count }));
        } else {
            console.error("Usage: trigger.ts forecast | checkpoint OPPORTUNITY|CHEER [HH:mm] | reset-checkpoints | reset-order-day");
            process.exitCode = 1;
        }
    } finally {
        await db.$disconnect();
    }
}

void main();
