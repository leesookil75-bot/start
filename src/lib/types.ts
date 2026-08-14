export type Agency = {
    id: string;
    name: string;
    contactPhone?: string;
    planType?: string;
    isActive?: boolean;
    createdAt: string;
};

export type User = {
    id: string;
    phoneNumber: string;
    name: string;
    cleaningArea: string;
    role: 'super_admin' | 'admin' | 'cleaner'; // Added super_admin
    createdAt: string;
    password?: string;
    workAddress?: string;
    workLat?: number;
    workLng?: number;
    allowedRadius?: number; // meters
    workplaceId?: string;
    totalLeaves?: number;
    agencyId?: string; // New: Multi-Tenant Tenant ID
    isHidden?: boolean; // 목록에서 숨김(데이터·로그인은 유지)
};

export type Workplace = {
    id: string;
    name: string;
    dong?: string;
    subAreas?: string[]; // newly added for distinct sub-areas/zones under a single workplace (dong)
    address: string;
    lat: number;
    lng: number;
    radius: number;
    createdAt: string;
    agencyId?: string; // New
};

export type UsageRecord = {
    id: string;
    size: 45 | 50 | 75;
    timestamp: string;
    userId?: string;
    userName?: string;
};

export type AttendanceRecord = {
    id: string;
    userId: string;
    type: 'CHECK_IN' | 'CHECK_OUT';
    timestamp: string;
    lat?: number | null;
    lng?: number | null;
    distanceM?: number | null;
};

export type Notice = {
    id: string;
    title: string;
    content: string;
    imageData?: string; // Base64
    isPinned?: boolean;
    createdAt: string;
    authorId: string;
    agencyId?: string; // New
};

export type DailyOverride = {
    date: string; // YYYY-MM-DD
    userId: string;
    type: '45' | '50' | '75';
    value: string | number;
};

export type PeriodType = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type StatEntry = {
    key: string;       // "2024-01-01" or "Week 10" or "Jan 2024" or "A Area"
    count50: number;
    count75: number;
    total: number;
};

export type AreaStatEntry = StatEntry;

export interface MonthlyUserStat {
    userId: string;
    userName: string;
    area: string;
    monthly: { count50: number; count75: number }[]; // Index 0 = Jan, 11 = Dec
    total50: number;
    total75: number;
}

export interface DailyUserStat {
    userId: string;
    userName: string;
    area: string;
    daily: {
        count50: number;
        count75: number;
        display50?: string | number;
        display75?: string | number;
    }[]; // Index 0 = 1st
    total50: number;
    total75: number;
}

export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export type LeaveRequest = {
    id: string;
    userId: string;
    startDate: string; // YYYY-MM-DD
    endDate: string;   // YYYY-MM-DD
    reason?: string;
    status: LeaveStatus;
    createdAt: string;
    userName?: string; // Optional for display convenience
    cleaningArea?: string; // Optional for display convenience
    remainingLeaves?: number; // Calculated on fetch
};

export type Zone = {
    id: string;
    path: [number, number][] | [number, number][][]; // Array of [lat, lng] or Polygon Coordinates
    isCleaned: boolean;
    workerId: string;
    workerName: string;
    groupName?: string;
    createdAt?: string;
    lastCleanedAt?: string;
};

export type Issue = {
    id: string;
    lat: number;
    lng: number;
    workerId: string;
    workerName: string;
    status: 'PENDING' | 'WORKER_RESOLVED' | 'CLOSED';
    photoUrl?: string; 
    adminPhotoUrl?: string;
    createdAt: string;
};
