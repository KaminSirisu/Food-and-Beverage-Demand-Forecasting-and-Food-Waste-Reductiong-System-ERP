# UI demo flow: one afternoon at branch 801, 13:30 → closing

**Length:** about 3 min 50 s. **Viewer:** Somchai, Store Manager, Central Salaya.
**Story:** at 13:30 the forecast lands → he confirms tomorrow's order before 14:00 → alerts tell him what to fix in the afternoon → at closing he sees waste in baht against the target.
This matches the "A day with FreshWaste ERP" slide (13:30 → 14:00 → Opportunity → Cheer → Closing) and fills the DEMOFLOW slide.

## Before recording

- `npm run dev`, logged in, demo day set (`NEXT_PUBLIC_DEMO_TODAY`). Turn **Live** on in the header so sales arrive every minute.
- The clock is real. You can't fit 13:30 → 20:00 into 4 minutes in one take, so pick one of these:
  - **A. Record on a real afternoon** (most honest). Record a short clip at 13:30, at 14:05, at 18:00 and after closing, then cut them together. Add a clock caption to each scene (e.g. "13:30").
  - **B. Move the check times.** On Branch Thresholds, set Opportunity / Cheer to 2–3 minutes ahead, then record. Change them back afterwards.
- Browser at 1440 px wide, zoom 100%. Hide the bookmarks bar.
- Check times can be changed by the branch (Branch Thresholds). The app's defaults are **Opportunity 14:00** and **Cheer 18:00**, and this script uses them. The slides show 14:30 / 17:00 as examples. If asked, say: "The branch sets these times."

## Scenes

| # | Clock | Time in video | Screen | What the manager does / sees | Voice-over (short) |
|---|---|---|---|---|---|
| 1 | 13:25 | 0:00–0:20 | Dashboard | Opens the dashboard. Order card says **"Provisional · model updates at 13:30"**. Header shows **Live**: sales arrive from POS every minute. | "It's 13:25. Sales from the POS have been arriving all morning. The order card shows a first guess for tomorrow, based on the last 4 weeks." |
| 2 | 13:30 | 0:20–0:50 | Dashboard | Toast **"13:30 forecast updated · 8 SKUs · model v2026.10.23"**. Order card switches from Provisional to the model. Point at the KPI tiles: **Value of Waste (projected)** vs the 5% target, and **Lost-sales Risk** in ฿. | "At 13:30 LightGBM uses today's sales so far to predict the rest of today and all of tomorrow. Now the numbers on this screen come from the model." |
| 3 | 13:35 | 0:50–1:30 | Dashboard → Factory order | Order card: **Suggested … PCS · Needs review 5 items**, with badges such as *Short ~2* and *Last day*. Click **View all items**, which opens a table: Left now · Tonight · Usable · Need · Suggested · Order. Correct **Left now** on one SKU (SM4) and Suggested updates. | "He doesn't check 8 lines, only the ones flagged. Suggested = what tomorrow needs, minus what is left tonight that can still be sold. If the shelf count is wrong, he corrects it here." |
| 4 | 13:40 | 1:30–2:00 | Factory order | Raise one line more than 20% above Suggested to show the **Needs AM approval** badge (S5). Click **Review & Confirm Order → Confirm order** to get **"✓ Confirmed at 13:4x"** and **"Sent for AM approval: …"**. Cutoff badge: *"Cutoff 14:00 · 1x min left"*. | "Normal lines are approved straight away. A line far above the suggestion goes to the Area Manager. The order is in before the 14:00 cutoff." |
| 5 | 14:00 | 2:00–2:10 | Dashboard | Badge turns red: **"Ordering closed at 14:00"**. | "At 14:00 ordering closes. The system keeps watching the shelf." |
| 6 | 14:05 | 2:10–2:40 | Toast → Notifications | Warning toast **"Opportunity sale · SC220 …"**. The bell badge goes up without a page reload. Open **Notifications** and filter **Shortage risk**: *"Only 1 left at 14:05 and the forecast sells ~3 more today. Produce 2 more at the branch (20% of this morning's 6)."* | "Opportunity Sale: these items will sell out before closing. The alert says how many to make, while there is still time to sell them." |
| 7 | 14:10 | 2:40–2:55 | Branch Thresholds | Show the **Opportunity ≤ 15%** and **Cheer ≥ 10%** cards with their check times, and the per-category table (discount rate, waste-risk trigger). *Don't save.* | "The branch sets these rules: when to check, how low counts as short, and the discount per category." |
| 8 | 18:00 | 2:55–3:25 | Toast → Notifications → Promotions | Toast **"Cheer sale · ST058 …"**: *"7 still left at 18:00 and it expires today. Push the 20% discount."* Click **Cheer sale / push discount**. On Promotions, the row is highlighted: *Expires tonight · 20% Auto · ฿24 · Pending push*. Click **Push Discount to POS** and the status becomes live on POS. The *Promotions live on POS* KPI goes up. Optionally show **Manual Override** (applies today only). | "Cheer Sale: items that expire tonight with too much left. One click puts the discount on the POS. Selling at 20% off still earns more than throwing it away." |
| 9 | Closing | 3:25–3:50 | Dashboard → Analytics | Dashboard: **Daily Waste vs Target**. Today's bar sits under the dashed 5%-of-sales line; hover for *"Target ฿855 = 5% of expected sales"*. Analytics: **Forecast vs Actual** chart, **Waste Totals** (7 d / 30 d, days over target), and the SKU accuracy table. | "At closing, waste is in baht and compared with 5% of the day's sales, not counted by hand. Tomorrow at 13:30 it starts again." |

The last 10 seconds are a pause on the dashboard, then the "Thank You" slide.

## Checklist while recording

- [ ] Toast for the 13:30 forecast appears (scene 2). If it doesn't, press **Simulate** once after 13:30.
- [ ] At least one line is flagged *Needs review* (scene 3) and one goes over 20% (scene 4).
- [ ] An Opportunity alert fires at the check time (scene 6). It only fires when stock is at or below the limit **and** the forecast still expects sales.
- [ ] A Cheer alert fires for a 1-day item (ST058 / ST068 / SC220) (scene 8).
- [ ] Don't show the `.env` file, the terminal, or the Neon console.

## What the demo can't show (say so if asked)

- Waste at closing is **projected** from stock and forecast. There is no end-of-day waste entry screen. The history in the chart comes from the demo seed.
- Orders and POS pushes are simulated: saved in our database, not sent to D365 or a real POS.

## Recording it automatically

`scripts/record-demo.ts` plays these 9 scenes in the real app and saves one clip per scene to `out/demo/`. Each clip has a pointer, a highlight ring, zoom, the clock caption and subtitles. Next to each clip it writes `NN-name.txt`, the voice-over lines, and `NN-name.srt`, those lines with timings.

```bash
npx tsx scripts/record-demo.ts            # all scenes
npx tsx scripts/record-demo.ts 6 8        # re-take some scenes
npx tsx scripts/record-demo.ts --headed   # watch it record
```

- **Record scenes 1–5 before 14:00.** After the cutoff the order is locked. Scene 4 confirms tomorrow's order.
- **Scenes 2, 6 and 8 run the real engine on demand** (`scripts/demo/trigger.ts`): the 13:30 forecast, the 14:05 Opportunity check and the 18:00 Cheer check. The toasts and alerts you see are the app's own output.
- **Re-take scene 6 or 8 on the same day:** run `npx tsx --conditions react-server scripts/demo/trigger.ts reset-checkpoints` first. Each item gets one alert per day, so without the reset no toast appears.
- **Both scripts refuse to run against the main database.**
- **Voice:** paste each `.txt` into Canva's AI voice (text to speech) and line it up with the subtitles. The `.srt` gives the timings.
