import {
  calcIncomeTax,
  calcPension,
  calcStampDuty,
  calcHealthInsurance,
  grossUp,
  DEFAULT_TAX_RATES,
  TaxRateData,
} from './tax.calc';
import { taxDeadline } from './date.util';

describe('calcIncomeTax', () => {
  it('20% of gross', () => {
    expect(calcIncomeTax(300_000, 0.20)).toBe(60_000);
  });
  it('rounds correctly', () => {
    expect(calcIncomeTax(100_001, 0.20)).toBe(20_000); // Math.round
  });
});

describe('calcPension', () => {
  const rates = DEFAULT_TAX_RATES;

  it('returns 0 when pensionApplies=false', () => {
    expect(calcPension(500_000, rates, false)).toBe(0);
  });

  it('5% when gross <= 500,000', () => {
    expect(calcPension(400_000, rates, true)).toBe(20_000);
  });

  it('10% × gross - 25,000 when gross > 500,000', () => {
    // 10% × 600,000 - 25,000 = 35,000
    expect(calcPension(600_000, rates, true)).toBe(35_000);
  });

  it('capped at 87,500', () => {
    // 10% × 1,500,000 - 25,000 = 125,000 → capped at 87,500
    expect(calcPension(1_500_000, rates, true)).toBe(87_500);
  });
});

describe('calcStampDuty', () => {
  const bands = DEFAULT_TAX_RATES.stampDutyBands;

  it('1,500 for gross ≤ 100,000', () => {
    expect(calcStampDuty(100_000, bands)).toBe(1_500);
  });
  it('3,000 for gross = 150,000', () => {
    expect(calcStampDuty(150_000, bands)).toBe(3_000);
  });
  it('5,500 for gross = 500,000', () => {
    expect(calcStampDuty(500_000, bands)).toBe(5_500);
  });
  it('8,500 for gross = 800,000', () => {
    expect(calcStampDuty(800_000, bands)).toBe(8_500);
  });
  it('15,000 for gross > 1,000,000', () => {
    expect(calcStampDuty(2_000_000, bands)).toBe(15_000);
  });
  it('returns 0 for empty bands', () => {
    expect(calcStampDuty(500_000, [])).toBe(0);
  });
});

describe('calcHealthInsurance', () => {
  it('returns 0 when no bands configured', () => {
    expect(calcHealthInsurance(300_000, [])).toBe(0);
  });
  it('applies bands correctly', () => {
    const bands = [{ upTo: 200_000, amount: 5_000 }, { upTo: Infinity, amount: 10_000 }];
    expect(calcHealthInsurance(100_000, bands)).toBe(5_000);
    expect(calcHealthInsurance(300_000, bands)).toBe(10_000);
  });
});

describe('grossUp', () => {
  const rates = DEFAULT_TAX_RATES;

  it('gross=0 for bankNet=0', () => {
    const r = grossUp(0, rates, true);
    expect(r.gross).toBe(0);
    expect(r.totalTax).toBe(0);
  });

  it('net result of grossed-up salary >= bankNet', () => {
    const bankNet = 100_000;
    const r = grossUp(bankNet, rates, true);
    const netCheck = r.gross - r.incomeTax - r.pension - r.stampDuty - r.healthInsurance;
    expect(netCheck).toBeGreaterThanOrEqual(bankNet);
  });

  it('gross is the minimum possible (net of gross-1 < bankNet)', () => {
    const bankNet = 100_000;
    const r = grossUp(bankNet, rates, true);
    // gross - 1 should yield net < bankNet
    const prevGross = r.gross - 1;
    const prevNet = prevGross
      - calcIncomeTax(prevGross, rates.incomeTaxRate)
      - calcPension(prevGross, rates, true)
      - calcStampDuty(prevGross, rates.stampDutyBands)
      - calcHealthInsurance(prevGross, rates.healthInsuranceBands);
    expect(prevNet).toBeLessThan(bankNet);
  });

  it('pension=0 when pensionApplies=false', () => {
    const r = grossUp(100_000, rates, false);
    expect(r.pension).toBe(0);
  });

  it('totalTax equals sum of components', () => {
    const r = grossUp(200_000, rates, true);
    expect(r.totalTax).toBe(r.incomeTax + r.pension + r.stampDuty + r.healthInsurance);
  });

  it('works for high salary (above pension cap)', () => {
    const bankNet = 1_000_000;
    const r = grossUp(bankNet, rates, true);
    expect(r.pension).toBe(87_500); // capped
    const netCheck = r.gross - r.incomeTax - r.pension - r.stampDuty - r.healthInsurance;
    expect(netCheck).toBeGreaterThanOrEqual(bankNet);
  });
});

describe('taxDeadline', () => {
  it('November 2026 → 2026-12-20', () => {
    expect(taxDeadline(2026, 11)).toBe('2026-12-20');
  });
  it('December 2026 → 2027-01-20', () => {
    expect(taxDeadline(2026, 12)).toBe('2027-01-20');
  });
  it('January 2026 → 2026-02-20', () => {
    expect(taxDeadline(2026, 1)).toBe('2026-02-20');
  });
});
