import { describe, expect, test } from 'vitest'
import { ADVERSE_WINDOW_STEPS, PnlLedger } from './pnl-ledger.ts'
import { RandomStream } from './prng.ts'

describe('PnlLedger', () => {
  test('starts flat, with undefined ratios left null', () => {
    expect(new PnlLedger(10_000).metrics()).toMatchObject({
      inventory: 0, totalPnl: 0, pnlPerShare: null, sharpe: null,
    })
  })

  test('credits a round trip at the quoted spread entirely to spread capture', () => {
    const ledger = new PnlLedger(10_000)
    ledger.recordFill('BID', 100, 9_998, 10_000)
    ledger.recordFill('ASK', 100, 10_002, 10_000)
    // 4 ticks * 100 shares * $0.01
    expect(ledger.metrics()).toMatchObject({
      inventory: 0, realisedPnl: 4, unrealisedPnl: 0, totalPnl: 4,
      spreadCapture: 4, adverseSelection: 0, inventoryCarry: 0, volume: 200, pnlPerShare: 0.02,
    })
  })

  test('books an early move against a fill as adverse selection', () => {
    const ledger = new PnlLedger(10_000)
    ledger.recordFill('BID', 100, 9_998, 10_000)
    ledger.mark(9_990)
    expect(ledger.metrics()).toMatchObject({
      spreadCapture: 2, adverseSelection: -10, inventoryCarry: 0, totalPnl: -8, unrealisedPnl: -8,
    })
  })

  test('books a later move on the same shares as inventory carry', () => {
    const ledger = new PnlLedger(10_000)
    ledger.recordFill('BID', 100, 9_998, 10_000)
    for (let i = 0; i < ADVERSE_WINDOW_STEPS; i++) ledger.mark(10_000)
    ledger.mark(9_990)
    expect(ledger.metrics()).toMatchObject({ adverseSelection: 0, inventoryCarry: -10 })
  })

  test('charges a stale quote to adverse selection, not to spread capture', () => {
    const ledger = new PnlLedger(10_000)
    ledger.mark(9_990)
    ledger.recordFill('BID', 100, 9_998, 10_000)
    expect(ledger.metrics()).toMatchObject({ spreadCapture: 2, adverseSelection: -10, totalPnl: -8 })
  })

  test('keeps average cost when reducing and resets it when flipping', () => {
    const ledger = new PnlLedger(100)
    ledger.recordFill('BID', 100, 100, 100)
    ledger.recordFill('BID', 100, 110, 110)
    expect(ledger.metrics().averageCost).toBe(105)
    ledger.recordFill('ASK', 50, 115, 115)
    expect(ledger.metrics()).toMatchObject({ averageCost: 105, realisedPnl: 5, inventory: 150 })
    ledger.recordFill('ASK', 250, 95, 95)
    expect(ledger.metrics()).toMatchObject({ averageCost: 95, realisedPnl: -10, inventory: -100 })
  })

  test('satisfies every P&L identity through a long random history', () => {
    const rng = new RandomStream(9, 'ledger')
    const ledger = new PnlLedger(10_000)
    let mark = 10_000
    for (let i = 0; i < 20_000; i++) {
      for (let n = rng.poisson(0.7); n > 0; n--) {
        const side = rng.next() < 0.5 ? 'BID' : 'ASK'
        ledger.recordFill(side, rng.integer(1, 500), mark + rng.integer(-9, 9), mark + rng.integer(-3, 3))
      }
      mark += rng.integer(-6, 6) / 2
      ledger.mark(mark)
      const m = ledger.metrics()
      expect(m.realisedPnl + m.unrealisedPnl).toBeCloseTo(m.totalPnl, 5)
      expect(m.spreadCapture + m.adverseSelection + m.inventoryCarry).toBeCloseTo(m.totalPnl, 5)
      expect(m.cash + m.inventory * mark * 0.01).toBeCloseTo(m.totalPnl, 5)
    }
  })

  test('reports Sharpe only with enough samples and some variance', () => {
    const still = new PnlLedger(10_000)
    for (let i = 0; i < 1_000; i++) still.mark(10_000)
    expect(still.metrics().sharpe).toBeNull()
    const rising = new PnlLedger(10_000)
    rising.recordFill('BID', 100, 10_000, 10_000)
    for (let i = 1; i < 200; i++) rising.mark(10_000 + i)
    expect(rising.metrics().sharpe).toBeNull()
    for (let i = 200; i < 1_000; i++) rising.mark(10_000 + i + (i % 7))
    expect(rising.metrics().sharpe).toBeGreaterThan(0)
  })
})
