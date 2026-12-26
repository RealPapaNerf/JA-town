# JA Town

A multiplayer 3D town with a working simulated economy, built to teach economics.

Players join a town with a four-letter code. They earn money by serving real orders at
Tony's Pizza Place or doing rounds of work at any farm or shop, borrow from the bank, and
start their own businesses on empty lots. Around them a small economy runs on its own:
families earn wages and decide what to buy, shops buy from farms, prices move with supply
and demand, and whatever nobody makes in town is shipped in at a higher price.

It grew out of `legacy/pizza-place.html` (Tony's Pizza Place), which is still here unchanged.

## Play

```bash
npm install
npm run serve
```

Then open http://localhost:8080. Outside claude.ai, multiplayer connects tabs of the same
browser, which is handy for trying things out. Published as a Claude artifact with the `room`
capability, the same code connects everyone who has the page open.

The game saves the town in the browser every 20 seconds. The start screen offers to continue it.

## How the economy works

All of it lives in `src/sim/` and has no browser code in it, so it can be run and tested headless.

- **Goods and recipes** (`data.js`). Fourteen goods in a supply chain: wheat becomes flour,
  flour becomes bread or pizza, milk becomes cheese, and so on. Base prices are not typed in.
  They are derived from the cost of inputs plus labor plus a normal markup.
- **Businesses.** Fifteen types, defined as data. Each has cash, stock, prices and a wage. A
  manager routine sets prices (raise when selling out, cut when stock piles up or a rival is
  cheaper), buys inputs from the cheapest seller, and expands or closes. An owner can switch
  any of that off and decide by hand.
- **Families.** Each household has its own tastes, an income and savings. Three times a day it
  weighs how much it wants each food against the price and buys the best deal it can afford.
  That is where demand curves come from: nothing is scripted.
- **Work.** Businesses hire by the hour from the town's workers, highest wage first. Workers
  can always earn a fixed wage out of town, so a business that pays less gets nobody.
- **Trade.** Anything can be shipped in at 1.5 times its base price and shipped out at 0.85,
  and the export price falls as the town ships more. Local prices settle between the two.
- **Town.** A sales tax, property tax and rent on town houses fund new houses, parks and
  schools. A player can become mayor and set the tax and choose the projects.
- **Bank.** Savings earn interest, loans cost interest, and owning things raises your credit.
- **Growth.** Families move in when there are homes and the town is a good place to live.
  Townspeople also open businesses of their own when they see a good that is imported or
  overpriced, so the supply chain fills in even if players do nothing.

Every dollar moves through one function, `pay()`, and the tests check that money is never
created or destroyed inside the town.

```bash
npm test                      # economy and networking tests
node test/e2e.mjs             # two-player browser test (needs Playwright)
npm run sim -- 120 1 30       # run 120 days on seed 1, report every 30 days
```

## Adding to the game

- **A new good or business:** add an entry to `GOODS` or `TYPES` in `src/sim/data.js`. The
  economy, the build menu, the price charts and the trading post pick it up from there. Give a
  shop a `wall` and `trim` colour, or a farm a `crop` colour, and it gets a building.
- **A new lot:** add a `lot(...)` line in `data.js`.
- **A new player action:** add a `case` to `act()` in `src/sim/actions.js`, then a button in
  `src/client/ui.js`.

## Layout

| Path | What it is |
| --- | --- |
| `index.html` | The page: HUD, panels and styles |
| `src/sim/data.js` | Goods, business types, lots, lessons, tuning numbers |
| `src/sim/sim.js` | The economy: the hourly tick and end-of-day decisions |
| `src/sim/actions.js` | Everything a player can do, including pizza orders |
| `src/net.js` | Multiplayer: host election, presence, chunked town state |
| `src/client/gfx.js` | three.js helpers, people, cars, collisions |
| `src/client/town.js` | Roads, the pizza place, civic buildings, lots, the map |
| `src/client/ui.js` | Panels: businesses, bank, town hall, trading post, charts |
| `src/main.js` | Game loop, controls, drawing, host loop |

## How multiplayer works

One player's browser is the host and runs the economy. Everyone publishes a small "presence"
object with their position and their last few actions; the host applies the actions and
publishes the result. Presence is capped at 4 KiB, so the host cuts the town into chunks and
publishes one chunk in each of several side rooms. Every player holds a full copy of the
town, so when the host leaves, the next player carries on from where it stopped.
