/**
 * Create a notification for a specific user + push via SSE
 */
export declare function notifyUser(userId: number, title: string, message?: string): Promise<void>;
/**
 * Notify all procurement/admin roles (covers UI + API role names).
 */
export declare function notifyProcurementTeam(title: string, message?: string): Promise<void>;
/**
 * Create notifications for all users with a specific role + push via SSE
 */
export declare function notifyRole(roleName: string, title: string, message?: string): Promise<void>;
/**
 * Notify multiple specific users
 */
export declare function notifyUsers(userIds: number[], title: string, message?: string): Promise<void>;
/**
 * Create a notification for a vendor's portal bell icon
 */
export declare function notifyVendor(vendorId: number, type: string, title: string, message?: string, metadata?: Record<string, unknown>): Promise<void>;
export declare function markNotificationRead(notificationId: number): Promise<void>;
export declare function markAllNotificationsRead(userId: number): Promise<void>;
export declare function deleteAllUserNotifications(userId: number): Promise<void>;
export declare function markVendorNotificationRead(notificationId: number): Promise<void>;
export declare function markAllVendorNotificationsRead(vendorId: number): Promise<void>;
export declare function deleteAllVendorNotifications(vendorId: number): Promise<void>;
//# sourceMappingURL=notification.service.d.ts.map