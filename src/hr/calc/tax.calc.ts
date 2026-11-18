/**
 * Pure tax calculation functions for Armenia HR.
 * Taxes are calculated only on the BANK portion of salary.
 * Salaries are NET — we gross up to find the smallest gross such that
 * gross - income_tax - pension - stamp_duty - health_insurance >= bank_net.
 * Uses binary search because stamp_duty bands make the formula non-linear.
 */

export interface StampDutyBand {
  upTo: number;   // gross <= upTo → this amount
  amount: number; // fixed AMD amount
}

export interface HealthInsuranceBand {
  upTo: number;
  amount: number;
}

export interface TaxRateData {
  incomeTaxRate: number;        // e.g. 0.20
  pensionRate1: number;         // e.g. 0.05 (up to threshold)
  pensionThreshold1: number;    // e.g. 500_000
  pensionRate2: number;         // e.g. 0.10
  pensionFixedDeduction2: number; // e.g. 25_000 (above threshold: rate2 * gross - this)
  pensionMax: number;           // e.g. 87_500
  stampDutyBands: StampDutyBand[];
  healthInsuranceBands: HealthInsuranceBand[];
}

export const DEFAULT_TAX_RATES: TaxRateData = {
  incomeTaxRate: 0.20,
  pensionRate1: 0.05,
  pensionThreshold1: 500_000,
  pensionRate2: 0.10,
  pensionFixedDeduction2: 25_000,
  pensionMax: 87_500,
  stampDutyBands: [
    { upTo: 100_000,   amount: 1_500 },
    { upTo: 200_000,   amount: 3_000 },
    { upTo: 500_000,   amount: 5_500 },
    { upTo: 1_000_000, amount: 8_500 },
    { upTo: Infinity,  amount: 15_000 },
  ],
  healthInsuranceBands: [], // admin fills in
};

export interface TaxBreakdown {
  bankNet: number;
  gross: number;
  incomeTax: number;
  pension: number;
  stampDuty: number;
  healthInsurance: number;
  totalTax: number;
}

/** Calculate income tax from gross */
export function calcIncomeTax(gross: number, rate: number): number {
  return Math.round(gross * rate);
}

/** Calculate funded pension from gross (0 if pensionApplies=false) */
export function calcPension(
  gross: number,
  rates: Pick<TaxRateData, 'pensionRate1' | 'pensionThreshold1' | 'pensionRate2' | 'pensionFixedDeduction2' | 'pensionMax'>,
  pensionApplies: boolean,
): number {
  if (!pensionApplies) return 0;
  let pension: number;
  if (gross <= rates.pensionThreshold1) {
    pension = Math.round(gross * rates.pensionRate1);
  } else {
    pension = Math.round(gross * rates.pensionRate2 - rates.pensionFixedDeduction2);
  }
  return Math.min(pension, rates.pensionMax);
}

/** Calculate military stamp duty from gross via bands */
export function calcStampDuty(gross: number, bands: StampDutyBand[]): number {
  if (!bands || bands.length === 0) return 0;
  for (const band of bands) {
    if (gross <= band.upTo) return band.amount;
  }
  return bands[bands.length - 1].amount;
}

/** Calculate health insurance from gross via bands */
export function calcHealthInsurance(gross: number, bands: HealthInsuranceBand[]): number {
  if (!bands || bands.length === 0) return 0;
  for (const band of bands) {
    if (gross <= band.upTo) return band.amount;
  }
  return bands[bands.length - 1].amount;
}

/** Total deductions from a given gross */
export function totalDeductions(
  gross: number,
  rates: TaxRateData,
  pensionApplies: boolean,
): number {
  return (
    calcIncomeTax(gross, rates.incomeTaxRate) +
    calcPension(gross, rates, pensionApplies) +
    calcStampDuty(gross, rates.stampDutyBands) +
    calcHealthInsurance(gross, rates.healthInsuranceBands)
  );
}

/**
 * Gross up: find the smallest integer gross such that gross - deductions >= bankNet.
 * Uses binary search (stamp duty bands make a closed-form solution unreliable).
 */
export function grossUp(
  bankNet: number,
  rates: TaxRateData,
  pensionApplies: boolean,
): TaxBreakdown {
  if (bankNet <= 0) {
    return { bankNet: 0, gross: 0, incomeTax: 0, pension: 0, stampDuty: 0, healthInsurance: 0, totalTax: 0 };
  }

  // Lower bound: bankNet (no tax). Upper bound: generous ceiling.
  let lo = bankNet;
  let hi = bankNet * 4 + 200_000; // safe upper bound for any realistic salary

  // Binary search for smallest gross where gross - deductions >= bankNet
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const net = mid - totalDeductions(mid, rates, pensionApplies);
    if (net >= bankNet) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }

  const gross = lo;
  const incomeTax = calcIncomeTax(gross, rates.incomeTaxRate);
  const pension = calcPension(gross, rates, pensionApplies);
  const stampDuty = calcStampDuty(gross, rates.stampDutyBands);
  const healthInsurance = calcHealthInsurance(gross, rates.healthInsuranceBands);
  const totalTax = incomeTax + pension + stampDuty + healthInsurance;

  return { bankNet, gross, incomeTax, pension, stampDuty, healthInsurance, totalTax };
}
