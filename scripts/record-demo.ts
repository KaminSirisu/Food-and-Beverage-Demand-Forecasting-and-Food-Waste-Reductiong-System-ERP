// Records the UI demo (demo-flow.md): one .webm clip per scene of the REAL app, with a pointer, highlight ring, zoom,
// clock caption and subtitles drawn on top (scripts/demo/overlay.js). Also writes each scene's voice-over as .txt + .srt
// so the narration can be added in Canva (AI voice) and lined up with the subtitles.
//
//   npm run dev                                   # app on :3000, demo database (never the main one)
//   npx tsx scripts/record-demo.ts                # all scenes → out/demo/
//   npx tsx scripts/record-demo.ts 6 7 8          # only some scenes (re-takes)
//   npx tsx scripts/record-demo.ts --headed       # watch it record
//   npx tsx scripts/record-demo.ts --no-trigger   # don't fire the forecast / checkpoints, record what is there now
//   npx tsx scripts/record-demo.ts --fake-clock 1 2 3 4 5   # film scenes at their caption time (13:25…14:00) any time
//     of day: needs the dev server started with scripts/demo/fake-clock.mjs (see that file); the browser clock is
//     set with Playwright and the server clock through out/demo/.clock-offset, reset to 0 at the end.
//
// Time-bound scenes: 1–4 need the order still open (record before the 14:00 cutoff). Scenes 2, 6 and 8 fire the real
// engine on demand (scripts/demo/trigger.ts): the 13:30 forecast, the 14:05 Opportunity and the 18:00 Cheer checkpoint,
// so their alerts and toasts are the app's own output. Scene 4 confirms tomorrow's order and scene 8 pushes one
// discount: both are saved in the demo database, as in a live demo.
import { execFile } from "node:child_process";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { chromium, type Locator, type Page } from "@playwright/test";
import { config } from "dotenv";
import globalSetup from "../e2e/global-setup";

config({ quiet: true });
if ((process.env.DATABASE_URL ?? "").includes("89a4ecf7dc")) {
    console.error("Refusing: DATABASE_URL points at the main database. Point .env at the demo database first.");
    process.exit(1);
}

const BASE = process.env.DEMO_BASE_URL ?? "http://localhost:3000";
const OUT = path.resolve("out/demo");
const W = 1920, H = 1080;
const WORDS_PER_SEC = 2.5; // calm narration pace; the clip holds each line this long
const args = process.argv.slice(2);
const HEADED = args.includes("--headed");
const TRIGGER = !args.includes("--no-trigger");
const ONLY = args.filter((a) => /^\d+$/.test(a)).map(Number);
const FAKE = args.includes("--fake-clock");
const CLOCK_FILE = path.resolve("out/demo/.clock-offset");
const PRELOAD = path.resolve("scripts/demo/fake-clock.mjs");

/** Today's real Bangkok date at HH:mm, or null for a caption like "Closing". */
function todayAt(hhmm: string): Date | null {
    if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
    const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
    return new Date(`${ymd}T${hhmm}:00+07:00`);
}
/** --fake-clock: moves the dev server's clock (fake-clock.mjs reads the offset) to HH:mm today. */
async function setServerClock(at: Date | null): Promise<void> {
    if (!FAKE) return;
    await writeFile(CLOCK_FILE, String(at ? at.getTime() - Date.now() : 0));
    await sleep(600); // the preload re-reads the file every 300 ms
}
const run = promisify(execFile);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs the real engine on demand (see trigger.ts). Never throws: a scene goes on with what the page shows. */
async function trigger(...cmd: string[]): Promise<void> {
    if (!TRIGGER) return;
    try {
        const env = FAKE ? { ...process.env, NODE_OPTIONS: `--import ${PRELOAD}`, DEMO_CLOCK_FILE: CLOCK_FILE } : process.env;
        const { stdout } = await run("npx", ["tsx", "--conditions", "react-server", "scripts/demo/trigger.ts", ...cmd], { timeout: 120_000, env });
        console.log(`    trigger ${cmd.join(" ")} → ${stdout.trim()}`);
    } catch (e) {
        console.warn(`    trigger ${cmd.join(" ")} failed: ${(e as Error).message.split("\n")[0]}`);
    }
}

// ---------- scene director ----------

type Cue = { start: number; end: number; text: string };

class Director {
    cues: Cue[] = [];
    private t0 = Date.now();
    private cursor: [number, number] = [W / 2, H / 2];
    private clock = "";
    private title = "";
    constructor(public page: Page) {}

    private elapsed() { return Date.now() - this.t0; }

    async goto(url: string) {
        await this.page.goto(BASE + url, { waitUntil: "networkidle" });
        // networkidle can fire while loading.tsx skeletons still show: wait for the page's own heading
        await this.page.locator("main h1").first().waitFor({ timeout: 20_000 }).catch(() => {});
        await sleep(600);
        await this.restore();
    }
    /** A new document loses the overlay state: put the caption and pointer back. */
    async restore() {
        await this.page.evaluate(([c, t, x, y]) => { window.__demo.caption(c, t); window.__demo.cursorTo(x, y); },
            [this.clock, this.title, this.cursor[0], this.cursor[1]] as const);
    }
    async caption(clock: string, title: string) {
        this.clock = clock; this.title = title;
        await this.page.evaluate(([c, t]) => window.__demo.caption(c, t), [clock, title] as const);
    }
    /** Shows one voice-over line as a subtitle and holds it long enough to be spoken. */
    async say(text: string, minMs = 2200) {
        const ms = Math.max(minMs, (text.split(/\s+/).length / WORDS_PER_SEC) * 1000);
        const start = this.elapsed();
        await this.page.evaluate((s) => window.__demo.subtitle(s), text);
        await sleep(ms);
        this.cues.push({ start, end: this.elapsed(), text });
        await this.page.evaluate(() => window.__demo.subtitle(""));
        await sleep(250);
    }
    async pause(ms: number) { await sleep(ms); }

    private async rect(loc: Locator) {
        return loc.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    }
    /** Measures until the box stops moving (smooth scroll and zoom can still be settling). */
    private async stableRect(loc: Locator) {
        let r = await this.rect(loc);
        for (let i = 0; i < 8; i++) {
            await sleep(150);
            const n = await this.rect(loc);
            const moved = Math.abs(n.x - r.x) + Math.abs(n.y - r.y) + Math.abs(n.width - r.width) > 1;
            r = n;
            if (!moved) break;
        }
        return r;
    }
    private async glide(x: number, y: number) {
        this.cursor = [x, y];
        await this.page.evaluate(([a, b]) => window.__demo.cursorTo(a, b), [x, y] as const);
        await this.page.mouse.move(x, y, { steps: 12 }); // real hover too (tooltips)
        await sleep(700);
    }
    /** Points at a box: scroll it into view, glide the pointer, ring it, optionally zoom in. Returns false if missing. */
    async focus(loc: Locator, opts: { zoom?: number; ring?: boolean; pad?: number } = {}): Promise<boolean> {
        const el = loc.first();
        await el.waitFor({ state: "visible", timeout: 4000 }).catch(() => {}); // toasts and panels appear a moment later
        if (!(await el.isVisible().catch(() => false))) {
            console.warn(`    (skipped: ${String(loc)} not on screen)`);
            return false;
        }
        await this.unzoom();
        await el.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "smooth" }));
        await sleep(600);
        let r = await this.stableRect(el);
        await this.glide(r.x + Math.min(r.width * 0.5, 160), r.y + Math.min(r.height * 0.5, 40));
        if (opts.zoom) {
            await this.page.evaluate(([rr, z]) => window.__demo.zoom(rr, z), [r, opts.zoom] as const);
            await sleep(900); // the zoom takes 750 ms
            r = await this.stableRect(el);
            await this.glide(r.x + Math.min(r.width * 0.5, 220), r.y + Math.min(r.height * 0.5, 60));
        }
        if (opts.ring !== false) await this.page.evaluate(([rr, p]) => window.__demo.ring(rr, p), [r, opts.pad ?? 10] as const);
        await sleep(300);
        return true;
    }
    async unzoom() {
        const zoomed = await this.page.evaluate(() => document.body.style.transform !== "");
        await this.page.evaluate(() => { window.__demo.ring(null); window.__demo.unzoom(); });
        if (zoomed) await sleep(850);
    }
    /** Points at a control and clicks it for real. */
    async click(loc: Locator): Promise<boolean> {
        if (!(await this.focus(loc, { ring: false }))) return false;
        await this.page.evaluate(() => window.__demo.clickFx());
        await loc.first().click();
        await sleep(700);
        return true;
    }
}

declare global {
    interface Window {
        __demo: {
            caption(clock: string, title: string): void; subtitle(text: string): void; cursorTo(x: number, y: number): void;
            clickFx(): void; ring(r: { x: number; y: number; width: number; height: number } | null, pad?: number): void;
            zoom(r: { x: number; y: number; width: number; height: number }, max?: number): number; unzoom(): void;
        };
    }
}

// ---------- the scenes (demo-flow.md) ----------

const section = (p: Page, text: string | RegExp) => p.locator("section").filter({ hasText: text });
const toast = (p: Page) => p.locator("[data-sileo-toast]");

type Scene = { n: number; slug: string; clock: string; title: string; play: (d: Director, p: Page) => Promise<void> };

const SCENES: Scene[] = [
    {
        n: 1, slug: "dashboard-before-1330", clock: "13:25", title: "Dashboard · before the forecast",
        play: async (d, p) => {
            await d.goto("/");
            await d.say("It's 13:25 at Central Salaya. Somchai, the store manager, opens FreshWaste ERP.");
            await d.focus(p.locator("header").getByText("Simulate Data Ingestion").locator("xpath=ancestor::div[1]"), { pad: 8 });
            await d.say("Sales from the POS have been arriving all morning, a new batch every minute.");
            // The badge's row (cutoff + Provisional), not the badge itself: hovering the badge opens its tooltip
            if (!(await d.focus(p.getByText("Provisional · model updates at 13:30").locator(".."), { zoom: 1.8 })))
                await d.focus(section(p, "Tomorrow's Factory Order").locator("h2"), { zoom: 1.6 });
            await d.say("Tomorrow's order shows a first guess for now: the average of the last four same weekdays.");
            await d.unzoom();
        },
    },
    {
        n: 2, slug: "forecast-1330", clock: "13:30", title: "13:30 · the model forecast lands",
        play: async (d, p) => {
            await trigger("forecast");
            await d.goto("/");
            await d.focus(section(p, "Tomorrow's Factory Order").locator("h2"), { zoom: 1.5 });
            await d.say("At 13:30, LightGBM reads today's sales so far and predicts the rest of today and all of tomorrow.");
            await d.focus(section(p, "Value of Waste"), { zoom: 1.6 });
            await d.say("Value of Waste shows what is projected to be left unsold tonight, in baht, against the five percent target.");
            await d.focus(section(p, "Lost-sales Risk"), { zoom: 1.6 });
            await d.say("Lost-sales Risk shows what we would lose if best-sellers run out before closing.");
            await d.unzoom();
        },
    },
    {
        n: 3, slug: "review-order", clock: "13:35", title: "Tomorrow's factory order",
        play: async (d, p) => {
            await d.goto("/");
            await d.focus(p.getByRole("heading", { name: "Needs review" }).locator(".."), { zoom: 1.5 });
            await d.say("He doesn't check all eight items. Only the flagged ones: short, last day, or far from the suggestion.");
            await d.unzoom();
            await d.click(p.getByRole("button", { name: "View all items" }));
            await d.focus(section(p, "Tomorrow's Factory Order").locator("table"), { zoom: 1.3 });
            await d.say("Suggested equals what tomorrow needs, minus what is left tonight that can still be sold.");
            const left = p.getByLabel("SC220 left now");
            if (await d.focus(left, { zoom: 1.8 })) {
                const now = Number(await left.inputValue()) || 0;
                await left.fill(String(now + 2));
                await d.say("If the shelf count is wrong, he corrects Left now, and the suggestion updates straight away.");
            }
            await d.unzoom();
        },
    },
    {
        n: 4, slug: "confirm-order", clock: "13:40", title: "Confirm before the 14:00 cutoff",
        play: async (d, p) => {
            await d.goto("/");
            await d.click(p.getByRole("button", { name: "View all items" }));
            const plus = p.getByRole("button", { name: "Increase SB078 order" });
            if (await d.focus(plus, { ring: false })) {
                for (let i = 0; i < 6; i++) { await p.evaluate(() => window.__demo.clickFx()); await plus.click(); await sleep(250); }
                await d.focus(p.getByText("Needs AM approval"), { zoom: 1.8 });
                await d.say("A line more than twenty percent above the suggestion is flagged for the Area Manager.");
                await d.unzoom();
            }
            await d.click(p.getByRole("button", { name: /Review & Confirm Order/ }));
            await d.focus(p.getByRole("button", { name: "Confirm order" }).locator("xpath=ancestor::div[2]"), { zoom: 1.4 });
            await d.say("He reviews the order once and confirms it.");
            await d.unzoom();
            await d.click(p.getByRole("button", { name: "Confirm order" }));
            await d.focus(toast(p), { pad: 4 });
            await d.say("Normal lines are approved straight away. The exception goes to the Area Manager.");
            await d.focus(p.getByText(/Confirmed at/), { zoom: 1.8 });
            await d.say("The order is in, before the 14:00 cutoff.");
            await d.unzoom();
        },
    },
    {
        n: 5, slug: "cutoff-1400", clock: "14:00", title: "Ordering closes",
        play: async (d, p) => {
            await d.goto("/");
            await d.focus(section(p, "Tomorrow's Factory Order").locator("span", { hasText: /Cutoff|Ordering closed/ }), { zoom: 2 });
            await d.say("At 14:00 ordering closes. From now on, the system keeps watching the shelf for him.");
            await d.unzoom();
        },
    },
    {
        n: 6, slug: "opportunity-1405", clock: "14:05", title: "Opportunity Sale Alert",
        play: async (d, p) => {
            await d.goto("/notifications"); // not the dashboard: its cutoff badge would show the real time left
            await d.pause(1500); // let the notification stream connect, so the new alert pops up as a toast
            await trigger("checkpoint", "OPPORTUNITY", "14:05");
            await toast(p).first().waitFor({ timeout: 15_000 }).catch(() => console.warn("    (no toast: alerts may already exist today; run trigger reset-checkpoints)"));
            await d.focus(toast(p), { pad: 4 });
            await d.say("At 14:05 the Opportunity Sale check runs. A few items will sell out before closing.");
            await d.focus(p.getByRole("link", { name: "Notifications" }), { pad: 6 });
            await d.say("The bell and the list update on their own. No refresh needed.");
            await d.click(p.getByRole("group", { name: "Filter by type" }).getByRole("button", { name: "Shortage risk" }));
            await d.focus(p.locator("article, li").filter({ hasText: "Opportunity sale" }).first(), { zoom: 1.5 });
            await d.say("Each alert says how many to make at the branch, while there is still time to sell them.");
            await d.unzoom();
        },
    },
    {
        n: 7, slug: "thresholds", clock: "14:10", title: "Branch Thresholds & Checkpoints",
        play: async (d, p) => {
            await d.goto("/thresholds");
            await d.focus(section(p, "Opportunity Sale Alert"), { zoom: 1.2 });
            await d.say("These rules belong to the branch: when to check, and how low counts as short.");
            await d.focus(section(p, "Cheer Sale Alert"), { zoom: 1.2 });
            await d.say("The Cheer Sale check looks for items that expire today with too much stock left.");
            await d.focus(p.locator("details").filter({ hasText: "Settings by category" }), { zoom: 1.2 });
            await d.say("Each category can have its own limits and its own discount rate.");
            await d.unzoom();
        },
    },
    {
        n: 8, slug: "cheer-1800", clock: "18:00", title: "Cheer Sale Alert → push the discount",
        play: async (d, p) => {
            await d.goto("/notifications");
            await d.pause(1500);
            await trigger("checkpoint", "CHEER", "18:00");
            await toast(p).first().waitFor({ timeout: 15_000 }).catch(() => console.warn("    (no toast: no Cheer alert was created)"));
            await d.focus(toast(p), { pad: 4 });
            await d.say("At 18:00, Cheer Sale: items that expire tonight still have too much stock.");
            const cta = p.getByRole("link", { name: /Cheer sale \/ push discount/ }).first();
            const href = (await cta.getAttribute("href").catch(() => null)) ?? "";
            const sku = new URL(href || "/promotions", BASE).searchParams.get("sku");
            if (await d.click(cta)) await p.waitForURL(/\/promotions/).catch(() => {});
            else await d.goto("/promotions");
            await d.restore();
            await p.waitForLoadState("networkidle");
            // The alert's item, unless its rule gives no discount (button disabled): then the item waiting to be pushed
            let row = sku ? p.locator("tr").filter({ hasText: sku }) : p.locator("tr").filter({ hasText: "Pending push" });
            if (!(await row.getByRole("button", { name: /Push Discount to POS/ }).first().isEnabled().catch(() => false)))
                row = p.locator("tr").filter({ hasText: "Pending push" });
            // A re-take on the same day: the discount is already live, so show that row instead of pushing again
            if ((await row.count()) === 0) row = p.locator("tr").filter({ hasText: "Live on POS" });
            // Pin the row by its SKU: "Pending push" stops matching once the discount is live
            const pinned = (await row.first().innerText().catch(() => "")).match(/\b(SCP|SC|SB|ST)\d+\b/)?.[0];
            if (pinned) row = p.locator("tr").filter({ hasText: pinned });
            await d.focus(row, { zoom: 1.4 });
            await d.say("The discount comes from the category rule. He doesn't have to work it out.");
            await d.unzoom();
            const push = row.getByRole("button", { name: /Push Discount to POS/ });
            if ((await push.first().isEnabled().catch(() => false)) && (await d.click(push))) {
                await d.focus(row, { zoom: 1.4 });
                await d.say("One click, and the price is live on the POS. Selling at twenty percent off still beats throwing it away.");
                await d.unzoom();
            }
            await d.focus(section(p, "Promotions live on POS"), { zoom: 1.6 });
            await d.say("Promotions live on POS goes up by one.");
            await d.unzoom();
        },
    },
    {
        n: 9, slug: "closing", clock: "Closing", title: "Waste in baht vs the target",
        play: async (d, p) => {
            await d.goto("/");
            const chart = section(p, "Daily Waste vs Target");
            await d.focus(chart, { zoom: 1.3 });
            await d.say("At closing, waste is counted in baht and compared with five percent of the day's sales.");
            await d.focus(chart.locator(".group").last(), { ring: false }); // hover today's bar → tooltip
            await d.say("Today stays under the dashed target line. Nobody had to count it by hand.");
            await d.unzoom();
            await d.goto("/analytics");
            await d.focus(section(p, "Forecast Baseline vs Actual POS Sales"), { zoom: 1.2 });
            await d.say("Analytics compares the forecast with what actually sold, every day.");
            await d.focus(section(p, "Waste Totals"), { zoom: 1.4 });
            await d.say("And tracks waste over seven and thirty days. Tomorrow at 13:30, it starts again.");
            await d.unzoom();
            await d.pause(1500);
        },
    },
];

// ---------- output ----------

const srtTime = (ms: number) => {
    const h = Math.floor(ms / 3_600_000), m = Math.floor(ms / 60_000) % 60, s = Math.floor(ms / 1000) % 60, x = Math.floor(ms % 1000);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(x).padStart(3, "0")}`;
};
const toSrt = (cues: Cue[]) => cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join("\n");

async function main() {
    await globalSetup(); // signs the e2e manager's session into e2e/.auth/manager.json (no password typed)
    await mkdir(OUT, { recursive: true });
    const browser = await chromium.launch({ headless: !HEADED });
    const scenes = ONLY.length ? SCENES.filter((s) => ONLY.includes(s.n)) : SCENES;
    const summary: string[] = [];

    // Off camera: load today's sales so far (the header's Simulate button), so the order card and the forecast have data
    // even if nobody pressed Live today. Same action as the button (manual 3.1.1 no. 6).
    if (scenes.some((s) => s.n <= 4)) {
        await setServerClock(todayAt(scenes[0].clock));
        const ctx = await browser.newContext({ viewport: { width: W, height: H }, storageState: "e2e/.auth/manager.json" });
        const page = await ctx.newPage();
        await page.goto(BASE + "/", { waitUntil: "networkidle" });
        await page.getByRole("button", { name: /Simulate Data Ingestion/ }).click().catch(() => {});
        await page.locator("[data-sileo-toast]").first().waitFor({ timeout: 90_000 }).catch(() => {});
        console.log("Synced today's sales so far (off camera)");
        await ctx.close();
    }

    for (const s of scenes) {
        console.log(`Scene ${s.n} · ${s.title}`);
        const ctx = await browser.newContext({
            viewport: { width: W, height: H },
            storageState: "e2e/.auth/manager.json",
            recordVideo: { dir: path.join(OUT, "raw"), size: { width: W, height: H } },
        });
        await ctx.addInitScript({ path: path.resolve("scripts/demo/overlay.js") });
        const at = todayAt(s.clock);
        if (FAKE && at) {
            await setServerClock(at);
            await ctx.clock.install({ time: at }); // browser clock (cutoff countdown, header) from the same moment
        }
        const page = await ctx.newPage();
        const d = new Director(page);
        try {
            await page.goto(BASE + "/", { waitUntil: "networkidle" });
            await d.caption(s.clock, s.title);
            await d.pause(800);
            await s.play(d, page);
        } catch (e) {
            console.error(`  scene ${s.n} stopped: ${(e as Error).message.split("\n")[0]}`);
        }
        const video = page.video();
        await ctx.close(); // the video is written on close
        const base = `${String(s.n).padStart(2, "0")}-${s.slug}`;
        if (video) await rename(await video.path(), path.join(OUT, `${base}.webm`));
        await writeFile(path.join(OUT, `${base}.srt`), toSrt(d.cues));
        await writeFile(path.join(OUT, `${base}.txt`), d.cues.map((c) => c.text).join("\n") + "\n");
        const secs = d.cues.length ? Math.round(d.cues[d.cues.length - 1].end / 1000) : 0;
        summary.push(`${base}.webm  ~${secs}s  ${d.cues.length} lines`);
    }
    await browser.close();
    await setServerClock(null); // back to the real clock
    console.log(`\nSaved to ${OUT}:\n  ${summary.join("\n  ")}`);
}

void main();
