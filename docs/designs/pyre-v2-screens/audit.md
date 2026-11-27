# UI audit, 2026-11-26

Measured on the running app (http://127.0.0.1:4545) with Playwright at 1440 x 900 and 390 x 844, real data from the
Systms and sponsypal-forge repositories, before any Pyre v2 work.

| Screen | Page height at 1440 px | Notes |
|---|---|---|
| Team (Systms, 58 tasks) | 9,835 px (phone: 10,906 px) | task details open at 7,152 px; "Talk to the lead" at 8,874 px; the side column only appears at 1536 px and up |
| Overview (sponsypal-forge) | 4,657 px | 100 runs in one table, no paging |
| Features (sponsypal-forge) | 6,105 px | 118 rows, no paging |
| Repo settings | 3,108 px | "Save settings" sits between the Agents card and Presets |

Patterns counted in `web/src/views` and `web/src/ui`: 19 hand-written label styles, 7 identical `<details>` blocks,
10 inset boxes, 6 banners in 4 colours, 5 raw `<button>`s, 4 tables styled by class strings.

List and details were shown three ways: below the list (Team), beside it under a large form (Agents), and in a popup
(Overview runs and the Features editor). Saving behaved three ways: instant (method switches, team "agents at once"),
one page-level button placed mid-page (repo settings), and a button per card (team settings models and brief).
