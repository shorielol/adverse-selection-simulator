# Adverse

A limit order book you can watch a market maker lose money in.

A bot quotes both sides of a simulated stock. Most of the traders it meets are random, and it earns the spread from them. Some know where the price is going and trade only when the bot's quote is wrong. You control how many of those there are, how slow the bot is and which of two strategies it uses, and the P&L chart shows which part of the result came from the spread and which part was lost to better-informed traders.

**[Try it in your browser](https://shorielol.github.io/adverse-selection-simulator/)**

![The naive strategy during the flash crash preset](docs/flash-crash.png)

## Run it

```
git clone https://github.com/shorielol/adverse-selection-simulator.git
cd adverse-selection-simulator
npm install
npm run dev
```

Open the address it prints, press the eye icon to reveal fair value, then press "News shock +2%".

## What it found

Each figure is the mean P&L of 200 ten-minute sessions with a 95% confidence interval. Both strategies ran on the same seeds and so faced the same fair value path.

| Market | Naive | Avellaneda-Stoikov | Difference |
|---|---|---|---|
| Default | $6,838 ± 394 | $8,810 ± 73 | $1,972 ± 384 |
| Calm | $12,627 ± 49 | $11,418 ± 49 | −$1,210 ± 45 |
| Flash crash | −$46,532 ± 2,805 | $1,766 ± 199 | $48,298 ± 2,660 |
| Latency trap | −$7,887 ± 1,771 | −$6,801 ± 195 | $1,087 ± 1,787 |

Avellaneda-Stoikov is insurance. It shifts its quotes to shed inventory, which costs about a tenth of the profit in a calm market and prevents a disaster in a crash.

It does not fix slowness. In the latency trap it lost money in all 200 sessions, and its average is statistically indistinguishable from the naive bot's, although its results vary far less. Cutting the naive bot's delay from 500 ms to zero shrank its mean loss from $7,887 to $2,323.

`npm run study` reproduces all of this. Full output is in [docs/study-results.txt](docs/study-results.txt).

## How it works

The engine is plain TypeScript with no dependencies, and runs in a Web Worker at 10 steps per simulated second.

- `order-book.ts` matches orders by price, then time. Prices are integer ticks and sizes are integer shares. A test runs 20,000 random operations against a brute-force book and requires the same trades.
- `flow-generator.ts` creates noise traders, informed traders and background liquidity as Poisson arrivals. Informed traders never pay more than fair value.
- `market-maker.ts` holds both strategies. Its messages reach the book after a configurable delay, and until then the old quote stays exposed.
- `pnl-ledger.ts` splits P&L into spread capture, adverse selection and inventory carry, which always add up to the total.

The same seed and the same actions at the same steps give the same session.

## Limits

I picked the parameters to make each mechanism visible and did not fit them to market data, so the dollar amounts mean nothing outside this model. Parameters were set on one group of seeds and the table comes from another. There are no fees, no hidden orders and no rival market makers. The toxicity term in the spread is my addition to the 2008 formula.

## Tests

```
npm test
npm run e2e
```

The browser tests need `npx playwright install chromium` once.

## References

- Avellaneda and Stoikov (2008), High-frequency trading in a limit order book
- Glosten and Milgrom (1985), Bid, ask and transaction prices in a specialist market with heterogeneously informed traders
- Easley, López de Prado and O'Hara (2012), Flow toxicity and liquidity in a high-frequency world
- Budish, Cramton and Shim (2015), The high-frequency trading arms race

## Licence

[MIT](license)
