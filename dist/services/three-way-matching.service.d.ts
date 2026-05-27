export interface ThreeWayMatchResult {
    matched: boolean;
    poMatch: boolean;
    grnMatch: boolean;
    invoiceMatch: boolean;
    variance: number;
    variancePercent: number;
    notes: string;
    details: {
        poTotal: number;
        grnTotalReceived: number;
        grnTotalOrdered: number;
        invoiceAmount: number;
        qtyVariance: number;
        valueVariance: number;
    };
}
/**
 * Performs 3-Way Matching for an invoice:
 * 1. PO Qty — Does the PO have the right item quantities?
 * 2. GRN Qty — Were the right quantities actually received?
 * 3. Invoice Value — Does the invoice amount match the PO total?
 *
 * Tolerance: configurable (default 2%) for minor rounding/shipping differences.
 */
export declare function performThreeWayMatch(invoiceId: number): Promise<ThreeWayMatchResult>;
//# sourceMappingURL=three-way-matching.service.d.ts.map