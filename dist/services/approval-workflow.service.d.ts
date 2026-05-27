/**
 * Start the approval workflow for a given module + reference.
 * Looks up ApprovalLevels for the module, creates a RequestApproval
 * for Level 1 with a calculated deadline.
 *
 * Value-based routing: If ApprovalLevels have minValue/maxValue set,
 * only levels matching the document value are used.
 * E.g. value < 500 → 2 levels, value >= 500 → 4 levels
 */
export declare function initiateApproval(module: string, referenceId: number, createdById: number | null, documentValue?: number): Promise<void>;
/**
 * Handle approve/reject/return on a RequestApproval.
 * On APPROVE: auto-creates next level if exists, or marks chain complete.
 * On REJECT: marks chain as rejected.
 * On RETURN: marks as returned, notifies requester.
 */
export declare function processApprovalAction(approvalId: number, action: 'APPROVED' | 'REJECTED' | 'RETURNED', approverId: number, comments?: string): Promise<{
    success: boolean;
    message: string;
    nextLevel?: boolean;
}>;
/**
 * Auto-forward expired approvals to the next level.
 * If no next level exists, mark as AUTO_EXPIRED.
 */
export declare function checkExpiredApprovals(): Promise<number>;
export declare function getApprovalChainStatus(module: string, referenceId: number): Promise<{
    levels: Array<{
        levelNumber: number;
        requiredRole: string;
        timeLimitHours: number;
        status: string;
        approverId: number | null;
        approverName: string | null;
        comments: string | null;
        actionAt: Date | null;
        deadline: Date | null;
        createdAt: Date;
    }>;
    currentLevel: number;
    totalLevels: number;
    isComplete: boolean;
    isRejected: boolean;
}>;
//# sourceMappingURL=approval-workflow.service.d.ts.map