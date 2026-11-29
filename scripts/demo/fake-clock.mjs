// Demo recording only: shifts this Node process's clock by the offset (ms) stored in $DEMO_CLOCK_FILE, so the app
// behaves as if it were, say, 13:25 while the recorder films scenes 1–5 (cutoff, provisional badge, header clock).
// No app code changes: it is preloaded into the dev server with
//   DEMO_CLOCK_FILE=out/demo/.clock-offset NODE_OPTIONS="--import ./scripts/demo/fake-clock.mjs" npm run dev
// The recorder writes the offset before each scene; 0 or a missing file = the real clock.
import { readFileSync } from "node:fs";

const FILE = process.env.DEMO_CLOCK_FILE;
if (FILE) {
    const RealDate = Date;
    let offset = 0;
    let checkedAt = 0;
    const off = () => {
        const t = RealDate.now();
        if (t - checkedAt > 300) {
            checkedAt = t;
            try { offset = Number(readFileSync(FILE, "utf8").trim()) || 0; } catch { offset = 0; }
        }
        return offset;
    };
    class DemoDate extends RealDate {
        constructor(...args) {
            if (args.length === 0) super(RealDate.now() + off());
            else super(...args);
        }
        static now() { return RealDate.now() + off(); }
    }
    // Next copies Date's OWN static properties when it patches it; inherited ones (parse, UTC) would be lost
    DemoDate.parse = RealDate.parse;
    DemoDate.UTC = RealDate.UTC;
    globalThis.Date = DemoDate;
}
