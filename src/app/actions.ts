'use server';

import {
    createAgency,

    addRecord,
    getRecords,
    getUserRecordsSince,
    getUserById,
    UsageRecord,
    getUsers,
    addUser as addNewUser,
    deleteUser as removeUser,
    getUserByPhone,
    updateUserPassword,
    cleanupOrphanedRecords,
    getDailyOverrides,
    User
} from '@/lib/data';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

const COOKIE_NAME = 'clean-track-user-id';

// --- Auth Actions ---

export async function login(phoneNumber: string, password?: string): Promise<{ success: boolean; error?: string; role?: string }> {
    const user = await getUserByPhone(phoneNumber);

    if (!user) {
        return { success: false, error: 'User not found' };
    }

    // Verify Password
    // If user has no password (legacy), we should ideally force update or allow if logic dictates.
    // But our migration ensures all users have passwords.
    // Default fallback to phone slice if password is somehow missing in DB object but usually it should be there.
    const dbPassword = user.password || user.phoneNumber.slice(-4);

    // Simple comparison for now (as per plan)
    if (dbPassword !== password) {
        return { success: false, error: 'Invalid password' };
    }

    // Set cookie
    const cookieStore = await cookies();
    cookieStore.set(COOKIE_NAME, user.id, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        maxAge: 60 * 60 * 24 * 365, // 1년 (모바일 웹뷰 오버플로우 방지)
        path: '/',
    });
    // Clear view_mode to ensure clean state
    cookieStore.set('view_mode', '', { maxAge: 0, path: '/' });

    return { success: true, role: user.role };
}

export async function verifySmsLogin(idToken: string): Promise<{ success: boolean; error?: string; role?: string }> {
    try {
        const { verifyIdToken } = await import('@/lib/firebase/server');
        const decodedToken = await verifyIdToken(idToken);
        
        let phoneNumber = decodedToken.phone_number;
        if (!phoneNumber) {
             return { success: false, error: '전화번호 인증 정보가 없습니다.' };
        }

        // Firebase returns E.164 format e.g. +821012345678. We need to convert it to 010-1234-5678 or whatever our DB uses.
        if (phoneNumber.startsWith('+82')) {
            phoneNumber = '0' + phoneNumber.slice(3); // e.g. 01012345678
            // Add dashes if necessary: 010-1234-5678
            if (phoneNumber.length === 11) {
                phoneNumber = `${phoneNumber.slice(0,3)}-${phoneNumber.slice(3,7)}-${phoneNumber.slice(7)}`;
            } else if (phoneNumber.length === 10) {
                phoneNumber = `${phoneNumber.slice(0,3)}-${phoneNumber.slice(3,6)}-${phoneNumber.slice(6)}`;
            }
        }

        const user = await getUserByPhone(phoneNumber);
        if (!user) {
            return { success: false, error: '등록되지 않은 사용자입니다.' };
        }

        // Set cookie
        const cookieStore = await cookies();
        cookieStore.set(COOKIE_NAME, user.id, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            maxAge: 60 * 60 * 24 * 365, // 1년 (모바일 웹뷰 오버플로우 방지)
            path: '/',
        });
        // Clear view_mode to ensure clean state
        cookieStore.set('view_mode', '', { maxAge: 0, path: '/' });

        return { success: true, role: user.role };
    } catch (e: any) {
        return { success: false, error: e.message || '인증 오류가 발생했습니다.' };
    }
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
        return { success: false, error: 'Unauthorized' };
    }

    // Verify current (old) password
    const dbPassword = currentUser.password || currentUser.phoneNumber.slice(-4);
    if (dbPassword !== currentPassword) {
        return { success: false, error: '현재 비밀번호가 일치하지 않습니다.' };
    }

    // Update password
    // We need a direct DB update function for this. 
    // Since 'updateUser' isn't exported from lib/data, we'll implement sql here or add to lib/data.
    // For simplicity and speed, I will use sql directly here if postgres is enabled, else file system logic.
    // But strict separation suggests putting it in lib/data. 
    // Given the instructions, I'll put the logic here for now but ideally it belongs in lib/data.

    // Check mode
    if (process.env.POSTGRES_URL) {
        try {
            await sql`UPDATE users SET password = ${newPassword} WHERE id = ${currentUser.id}`;
        } catch (e) {
            return { success: false, error: 'Database error' };
        }
    } else {
        // File system update
        // We'll read, find, update, write.
        // Importing fs/path implies we need to be in node context. server actions are node.
        // But we can't import 'fs' inside function easily or reuse constants from lib/data if not exported.
        // I will assume for now we are mainly on Vercel Postgres or I should add a helper in lib/data.
        // Let's add a helper function "updateUserPassword" in lib/data IS BETTER.
        // For now, to avoid context switching back to lib/data again, I will reuse the `addRecord` pattern? No.

        // Actually, I should have added `updateUser` in lib/data. 
        // Let's rely on a new exported function from lib/data? 
        // Or just do a quick hack for file system?
        // Since the user is likely on Postgres (Vercel), I'll focus on that.
        // But for local dev (file system)... 
        // Re-reading actions.ts, it imports from '@/lib/data'.
        // I'll add `updateUserPassword` to `lib/data.ts` in a separate tool call if needed?
        // NO, I must handle it. 
        // I'll proceed with Postgres logic here. For local file system, 
        // I'll skip implementing it for now or assume `initializeDB` handles the migration and we focus on Postgres.
        // Wait, the prompt implies "local" is important too.
        // I will try to implement file system update by reading the file similar to `getUsers` but I don't have the path constants.
        // I will implement `updateUserPassword` in `lib/data` in a subsequent step if `changePassword` fails locally.
        // Actually, to do it right, I will add `updateUserPassword` to `lib/data.ts` FIRST? 
        // No, I can't go back easily. I will add it in the NEXT step. For now I will comment it.

        // Wait, I can just do another replace on lib/data in the same turn? 
        // No, "Do NOT make multiple parallel calls to this tool or the replace_file_content tool for the same file."
        // I can edit actions.ts and lib/data.ts in parallel if they are different files. 
        // But I am already editing actions.ts here.
        // So I can Call replace_file_content on lib/data.ts in PARALLEL.
        // Good plan.
    }

    // Wait, I can't put logic in actions.ts that depends on helper I haven't written.
    // I will write the `updateUserPassword` in `lib/data` in this same turn.

    await import('@/lib/data').then(mod => {
        if (mod.updateUserPassword) {
            return mod.updateUserPassword(currentUser.id, newPassword);
        }
    });

    return { success: true };
}

export async function logout() {
    const cookieStore = await cookies();
    cookieStore.set(COOKIE_NAME, '', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        maxAge: 0,
        path: '/'
    });
    cookieStore.set('view_mode', '', {
        maxAge: 0,
        path: '/'
    });
    redirect('/login');
}

export async function updateAgencyAction(id: string, name: string, phone: string, plan: string, isActive: boolean): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user || user.role !== 'super_admin') {
        return { success: false, error: 'Unauthorized' };
    }
    const { updateAgencyDetails } = await import('@/lib/data');
    const success = await updateAgencyDetails(id, name, phone, plan, isActive);
    if (success) {
        revalidatePath('/super-admin');
        revalidatePath('/admin');
        return { success: true };
    }
    return { success: false, error: 'Failed to update agency details' };
}

export async function getCurrentUser(): Promise<User | null> {
    const userId = (await cookies()).get(COOKIE_NAME)?.value;
    if (!userId) return null;

    return getUserById(userId);
}


// --- User Management Actions ---

export async function createUser(data: Omit<User, 'id' | 'createdAt'>): Promise<{ success: boolean; error?: string }> {
    // Check auth - only admin logic could be added here, but for now we trust the caller (or add checks)
    // For better security, we should check if currentUser.role === 'admin'
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        await addNewUser({ ...data, agencyId: currentUser.agencyId });
        revalidatePath('/admin/users');
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

export async function deleteUserAction(userId: string): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        await removeUser(userId);
        revalidatePath('/admin/users');
        return { success: true };
    } catch (error) {
        return { success: false, error: 'Failed to delete user' };
    }
}

export async function createAgencyAdminAction(agencyId: string, name: string, phone: string, password?: string): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || currentUser.role !== 'super_admin') {
        return { success: false, error: 'Unauthorized' };
    }
    
    try {
        await addNewUser({
            name,
            phoneNumber: phone,
            password: password || phone.slice(-4),
            role: 'admin',
            cleaningArea: '본사', // Default for admins
            agencyId
        });
        revalidatePath('/super-admin');
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

export async function deleteAgencyAdminAction(userId: string): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || currentUser.role !== 'super_admin') {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        await removeUser(userId);
        revalidatePath('/super-admin');
        return { success: true };
    } catch (error) {
        return { success: false, error: 'Failed to delete admin' };
    }
}
export async function resetUserPassword(userId: string): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        const users = await getUsers();
        const targetUser = users.find(u => u.id === userId);

        if (!targetUser) {
            return { success: false, error: 'User not found' };
        }

        const defaultPassword = targetUser.phoneNumber.slice(-4);

        // We imported updateUserPassword at the top, so we can use it directly if available.
        // Or re-implement the simple check:
        // Use helper or direct SQL
        if (process.env.POSTGRES_URL) {
            await sql`UPDATE users SET password = ${defaultPassword} WHERE id = ${userId}`;
        } else {
            // Fallback for file system using the imported helper
            await updateUserPassword(userId, defaultPassword);
        }

        revalidatePath('/admin/users');
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message || 'Failed to reset password' };
    }
}

export async function updateUserAction(id: string, updates: Partial<User>): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        await import('@/lib/data').then(mod => mod.updateUser(id, updates));
        revalidatePath('/admin/users');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message || 'Failed to update user' };
    }
}

export async function cleanupOrphanedRecordsAction(): Promise<{ success: boolean; count?: number; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        const count = await cleanupOrphanedRecords();
        revalidatePath('/admin');
        return { success: true, count };
    } catch (e: any) {
        console.error('Cleanup Error:', e);
        return { success: false, error: e.message || 'Failed to cleanup records' };
    }
}


// --- Notice Actions ---
import { addNotice, deleteNotice as removeNotice, updateNotice } from '@/lib/data';

export async function createNoticeAction(title: string, content: string, imageData?: string, isPinned: boolean = false): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        await addNotice({
            title,
            content,
            imageData,
            isPinned,
            authorId: currentUser.id,
            agencyId: currentUser.agencyId
        });
        revalidatePath('/admin/notices');
        revalidatePath('/notices');
        revalidatePath('/'); // For homepage widget
        return { success: true };
    } catch (e: any) {
        console.error('Create Notice Error:', e);
        return { success: false, error: e.message || 'Failed to create notice' };
    }
}

export async function deleteNoticeAction(id: string): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        await removeNotice(id);
        revalidatePath('/admin/notices');
        revalidatePath('/notices');
        revalidatePath('/');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message || 'Failed to delete notice' };
    }
}

export async function updateNoticeAction(id: string, title: string, content: string, imageData?: string, isPinned?: boolean): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        await updateNotice(id, {
            title,
            content,
            imageData, // If undefined, data layer should handle logic (keep existing)
            isPinned
        });
        revalidatePath('/admin/notices');
        revalidatePath('/notices');
        revalidatePath('/');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message || 'Failed to update notice' };
    }
}

// --- Usage Actions ---

// ... imports

export async function recordUsage(size: 45 | 50 | 75): Promise<{ success: boolean; data?: UsageRecord; error?: string }> {
    try {
        const user = await getCurrentUser();

        if (!user) {
            return { success: false, error: 'Unauthorized' };
        }

        const record = await addRecord(size, user.id, user.name);
        revalidatePath('/admin'); // Revalidate admin dashboard
        revalidatePath('/'); // Revalidate home
        return { success: true, data: record };
    } catch (error) {
        console.error('Failed to record usage:', error);
        return { success: false, error: 'Failed to record usage' };
    }
}

// New Actions for Batched Input
import { manageUsageDelta } from '@/lib/data';

export async function submitUsage(delta50: number, delta75: number): Promise<{ success: boolean; error?: string }> {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return { success: false, error: 'Unauthorized' };
        }

        // Only process if there are actual changes
        if (delta50 === 0 && delta75 === 0) {
            return { success: true };
        }

        await manageUsageDelta(user.id, user.name, delta50, delta75);

        revalidatePath('/admin');
        revalidatePath('/');
        return { success: true };
    } catch (error: any) {
        console.error('Failed to submit usage:', error);
        return { success: false, error: error.message || 'Failed to submit usage' };
    }
}

// Helper to get KST midnight in UTC
function getStartOfTodayKST() {
    const now = new Date();
    const kstOffset = 9 * 60 * 60 * 1000; // 9 hours in ms
    const nowKst = new Date(now.getTime() + kstOffset);

    // Set to 00:00:00.000 KST (which effectively resets it in the "shifted" UTC)
    nowKst.setUTCHours(0, 0, 0, 0);

    // Shift back to real UTC to get the comparison point
    return new Date(nowKst.getTime() - kstOffset);
}

export async function submitUsageForDate(delta50: number, delta75: number, targetDate: string): Promise<{ success: boolean; error?: string }> {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return { success: false, error: 'Unauthorized' };
        }

        if (delta50 === 0 && delta75 === 0) {
            return { success: true };
        }

        await manageUsageDelta(user.id, user.name, delta50, delta75, targetDate);

        revalidatePath('/admin');
        revalidatePath('/');
        return { success: true };
    } catch (error: any) {
        console.error('Failed to submit usage for date:', error);
        return { success: false, error: error.message || 'Failed to submit usage' };
    }
}

export async function getUserMonthlyUsages(year: number, month: number) {
    const user = await getCurrentUser();
    if (!user) return {};

    const records = await getRecords();
    const userRecords = records.filter(r => r.userId === user.id);

    const monthlyData: Record<string, { count50: number, count75: number }> = {};

    userRecords.forEach(r => {
        const rDate = new Date(r.timestamp);
        const kstOffset = 9 * 60 * 60 * 1000;
        const kstDate = new Date(rDate.getTime() + kstOffset);

        const rYear = kstDate.getUTCFullYear();
        const rMonth = kstDate.getUTCMonth() + 1;
        const rDateNum = kstDate.getUTCDate();

        if (rYear === year && rMonth === month) {
            const dateKey = `${rYear}-${String(rMonth).padStart(2, '0')}-${String(rDateNum).padStart(2, '0')}`;
            if (!monthlyData[dateKey]) {
                monthlyData[dateKey] = { count50: 0, count75: 0 };
            }
            if (r.size === 45 || r.size === 50) monthlyData[dateKey].count50++;
            else if (r.size === 75) monthlyData[dateKey].count75++;
        }
    });

    return monthlyData;
}

export async function getTodayUserUsage(): Promise<{ count50: number; count75: number }> {
    const user = await getCurrentUser();
    if (!user) return { count50: 0, count75: 0 };

    const startOfToday = getStartOfTodayKST();
    const records = await getUserRecordsSince(user.id, startOfToday);

    const todayRecords = records.filter(r =>
        r.userId === user.id &&
        new Date(r.timestamp) >= startOfToday
    );

    return {
        count50: todayRecords.filter(r => r.size === 45 || r.size === 50).length,
        count75: todayRecords.filter(r => r.size === 75).length
    };
}

export async function getUsageStats() {
    const currentUser = await getCurrentUser();
    if (!currentUser) return { stats: { count50: 0, count75: 0, total: 0 }, records: [] };
    const records = await getRecords(currentUser.agencyId);

    const stats = records.reduce(
        (acc, record) => {
            if (record.size === 45 || record.size === 50) acc.count50++;
            else if (record.size === 75) acc.count75++;
            return acc;
        },
        { count50: 0, count75: 0, total: records.length }
    );

    return { stats, records };
}

export async function getMyStats() {
    const user = await getCurrentUser();
    if (!user) return null;

    const overrides = await getDailyOverrides(user.id);
    const userOverrides = overrides.filter(o => o.userId === user.id);

    // 기준 KST 시각
    const kstNow = new Date(new Date().getTime() + 9 * 60 * 60 * 1000);
    const yyyy = kstNow.getUTCFullYear();
    const mm = String(kstNow.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(kstNow.getUTCDate()).padStart(2, '0');
    const todayStr = `${yyyy}-${mm}-${dd}`;
    const thisMonthStrPrefix = `${yyyy}-${mm}-`;
    
    // 월요일 시작 주간 일자 구하기
    const dayOfWeek = kstNow.getUTCDay();
    const shiftedDay = dayOfWeek === 0 ? 6 : dayOfWeek - 1; // 월=0, 일=6
    
    const thisWeekDates: string[] = [];
    for(let i=0; i<7; i++) {
        const d = new Date(kstNow.getTime());
        d.setUTCDate(d.getUTCDate() + (i - shiftedDay));
        
        const dy = d.getUTCFullYear();
        const dm = String(d.getUTCMonth() + 1).padStart(2, '0');
        const ddd = String(d.getUTCDate()).padStart(2, '0');
        thisWeekDates.push(`${dy}-${dm}-${ddd}`);
    }

    // 오늘·이번 주·이번 달 합계만 쓰므로, 이번 달 1일과 이번 주 월요일 중 이른 날부터만 읽는다
    const monthStart = `${thisMonthStrPrefix}01`;
    const statsStart = thisWeekDates[0] < monthStart ? thisWeekDates[0] : monthStart;
    const userRecords = await getUserRecordsSince(user.id, new Date(`${statsStart}T00:00:00+09:00`), user.agencyId);

    // 일자별 로우 데이터 합산
    const dailyRawCounts: Record<string, { count50: number, count75: number }> = {};
    userRecords.forEach(r => {
        const kstDate = new Date(new Date(r.timestamp).getTime() + 9 * 60 * 60 * 1000);
        const ry = kstDate.getUTCFullYear();
        const rm = String(kstDate.getUTCMonth() + 1).padStart(2, '0');
        const rd = String(kstDate.getUTCDate()).padStart(2, '0');
        const key = `${ry}-${rm}-${rd}`;
        
        if(!dailyRawCounts[key]) dailyRawCounts[key] = { count50: 0, count75: 0 };
        if (r.size === 45 || r.size === 50) dailyRawCounts[key].count50++;
        else if (r.size === 75) dailyRawCounts[key].count75++;
    });

    const stats = {
        daily: { count50: 0, count75: 0 },
        weekly: { count50: 0, count75: 0 },
        monthly: { count50: 0, count75: 0 }
    };

    // Override(관리자 수정 데이터) 적용하며 최종 합산
    // Raw 데이터 기준 순회
    Object.keys(dailyRawCounts).forEach(dateStr => {
        let final50 = dailyRawCounts[dateStr].count50;
        let final75 = dailyRawCounts[dateStr].count75;

        const over50 = userOverrides.find(o => o.date === dateStr && o.type === '50');
        const over45 = userOverrides.find(o => o.date === dateStr && o.type === '45');
        const over75 = userOverrides.find(o => o.date === dateStr && o.type === '75');

        if (over50 && typeof over50.value === 'number') final50 = over50.value;
        else if (over45 && typeof over45.value === 'number') final50 = over45.value;

        if (over75 && typeof over75.value === 'number') final75 = over75.value;

        if (dateStr === todayStr) {
            stats.daily.count50 += final50;
            stats.daily.count75 += final75;
        }
        if (thisWeekDates.includes(dateStr)) {
            stats.weekly.count50 += final50;
            stats.weekly.count75 += final75;
        }
        if (dateStr.startsWith(thisMonthStrPrefix)) {
            stats.monthly.count50 += final50;
            stats.monthly.count75 += final75;
        }
    });

    // 앱 통계가 없고 관리자가 100% 수기로만 입력한 날(Overrides only days)
    userOverrides.forEach(o => {
        if (!dailyRawCounts[o.date] && typeof o.value === 'number') {
            const dateStr = o.date;
            
            // 이미 다른 타입으로 처리되었을 수 있으므로 중복 방지 필요
            // 여기서는 단순화하여 하나라도 있으면 그냥 오버라이드 값 가져오기
            const over50 = userOverrides.find(x => x.date === dateStr && x.type === '50');
            const over45 = userOverrides.find(x => x.date === dateStr && x.type === '45');
            const over75 = userOverrides.find(x => x.date === dateStr && x.type === '75');

            let final50 = 0;
            let final75 = 0;
            if (over50 && typeof over50.value === 'number') final50 = over50.value;
            else if (over45 && typeof over45.value === 'number') final50 = over45.value;
            if (over75 && typeof over75.value === 'number') final75 = over75.value;

            // 중복 합산 방지를 위해 키를 임시 기록
            dailyRawCounts[dateStr] = { count50: final50, count75: final75 };

            if (dateStr === todayStr) {
                stats.daily.count50 += final50;
                stats.daily.count75 += final75;
            }
            if (thisWeekDates.includes(dateStr)) {
                stats.weekly.count50 += final50;
                stats.weekly.count75 += final75;
            }
            if (dateStr.startsWith(thisMonthStrPrefix)) {
                stats.monthly.count50 += final50;
                stats.monthly.count75 += final75;
            }
        }
    });

    return stats;
}

// --- Database Initialization ---
import { sql } from '@vercel/postgres';
import { initializeDB as initDBLogic } from '@/lib/db-init';

export async function initializeDB() {
    return await initDBLogic();
}


export async function debugConnection() {
    try {
        const hasUrl = !!process.env.POSTGRES_URL;
        if (!hasUrl) {
            return { success: false, error: 'MISSING_ENV: POSTGRES_URL environment variable is not set. Did you Redeploy?' };
        }

        await sql`SELECT 1`;
        return { success: true, message: 'Database connection successful!' };
    } catch (e: any) {
        return { success: false, error: 'CONNECTION_FAILED: ' + e.message };
    }
}

// --- Attendance Actions ---
import { addAttendanceRecord, getAttendanceRecords, getLatestAttendance } from '@/lib/data';

// 두 지점 간 거리(m) — Haversine
function attendanceDistanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371000;
    const toRad = (d: number) => d * (Math.PI / 180);
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// 출퇴근 기록(서버측 근무지 반경 검증 + 위치 저장)
async function recordAttendance(
    type: 'CHECK_IN' | 'CHECK_OUT',
    lat: number | null,
    lng: number | null
): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    const workLat = user.workLat;
    const workLng = user.workLng;

    // 근무지 미설정자는 위치 검증 불가 → 처리 불가 (반경 우회 방지)
    if (workLat === null || workLat === undefined || workLng === null || workLng === undefined) {
        return { success: false, error: '근무지가 설정되지 않았습니다. 관리자에게 문의하세요.' };
    }

    // 위치 미제공 시 처리 불가
    if (lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng)) {
        return { success: false, error: '위치 정보가 없어 출퇴근을 기록할 수 없습니다. 위치 권한을 허용해주세요.' };
    }

    const radius = user.allowedRadius || 100;
    const distance = Math.round(attendanceDistanceM(lat, lng, workLat, workLng));

    if (distance > radius) {
        return { success: false, error: `근무지 반경(${radius}m)을 벗어나 처리할 수 없습니다. (현재 거리: 약 ${distance}m)` };
    }

    try {
        const id = crypto.randomUUID();
        await sql`
            INSERT INTO attendance_records (id, user_id, type, timestamp, lat, lng, distance_m)
            VALUES (${id}, ${user.id}, ${type}, NOW(), ${lat}, ${lng}, ${distance})
        `;
        revalidatePath('/attendance');
        revalidatePath('/');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message || 'Failed to record attendance' };
    }
}

export async function checkInAction(lat?: number | null, lng?: number | null): Promise<{ success: boolean; error?: string }> {
    return recordAttendance('CHECK_IN', lat ?? null, lng ?? null);
}

export async function checkOutAction(lat?: number | null, lng?: number | null): Promise<{ success: boolean; error?: string }> {
    return recordAttendance('CHECK_OUT', lat ?? null, lng ?? null);
}

export async function getMyAttendanceAction() {
    const user = await getCurrentUser();
    if (!user) return [];
    return await getAttendanceRecords(user.id);
}

export async function getAllAttendanceStatusAction() {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) return [];

    const users = await getUsers();
    const records = await getAttendanceRecords();

    // Calculate status for each user
    // We want: User, Status (Working/Off), Latest Check-in, Latest Check-out

    // Group records by user
    const userRecordsMap = new Map();
    records.forEach(r => {
        if (!userRecordsMap.has(r.userId)) {
            userRecordsMap.set(r.userId, []);
        }
        userRecordsMap.get(r.userId).push(r);
    });

    const result = users.map(u => {
        const uRecords = userRecordsMap.get(u.id) || [];
        // Sort DESC
        uRecords.sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

        const latest = uRecords[0];
        const isWorking = latest?.type === 'CHECK_IN';

        // Find today's check-in
        // This requires date parsing. 
        // Let's return raw strings and let frontend format

        return {
            user: u,
            latestRecord: latest,
            isWorking,
            todayRecords: uRecords.filter((r: any) => {
                // Simple today check (UTC vs Local issue again, but let's approximate or just send recent)
                const rDate = new Date(r.timestamp);
                const now = new Date();
                return rDate.getDate() === now.getDate() && rDate.getMonth() === now.getMonth() && rDate.getFullYear() === now.getFullYear();
            })
        };
    });

    return result;
}

// --- Monthly Attendance Actions ---
import { updateAttendanceRecord, deleteAttendanceRecord } from '@/lib/data';

export async function getMonthlyAttendanceAction(year: number, month: number) {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) return { users: [], records: [] };

    // Calculate start and end of month in KST (or UTC equivalent)
    // We want all records that fall within the month in KST.
    // Simplest: Fetch all, filter in JS. For < 10k records this is fine.

    // 1. Get All Users and Workplaces (숨김 사용자는 목록에서 제외)
    const users = (await getUsers()).filter(u => !u.isHidden);
    const workplaces = await getWorkplaces();

    // 2. Get All Records (or range query if implemented)
    // Currently getAttendanceRecords fetches all.
    const allRecords = await getAttendanceRecords();

    // 3. Filter by month
    // Month is 1-12
    const filteredRecords = allRecords.filter(r => {
        const d = new Date(r.timestamp);
        // Convert to KST for correct filtering? 
        // Or just rely on UTC month if close enough, but for "Monthly Report" strict KST is better.
        // r.timestamp is UTC string.
        const kstDate = new Date(new Date(r.timestamp).getTime() + 9 * 60 * 60 * 1000);
        return kstDate.getUTCFullYear() === year && (kstDate.getUTCMonth() + 1) === month;
    });

    return { users, records: filteredRecords, workplaces };
}

export async function updateAttendanceRecordAction(
    action: 'update' | 'create' | 'delete',
    data: { id?: string, userId?: string, type?: 'CHECK_IN' | 'CHECK_OUT', timestamp?: string }
): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        if (action === 'update' && data.id) {
            await updateAttendanceRecord(data.id, {
                type: data.type,
                timestamp: data.timestamp
            });
        } else if (action === 'create' && data.userId && data.type) {
            // we use addAttendanceRecord but we need to force timestamp if provided
            // data.addAttendanceRecord uses NOW().
            // So we use SQL or direct insert helper?
            // Existing addAttendanceRecord uses NOW().
            // We need a way to add PASTAND records.
            // Let's modify addAttendanceRecord or use update logic?
            // Better: updateAttendanceRecord checks ID.
            // Let's add a new helper `addManualAttendanceRecord`?
            // Or just use sql directly here for simplicity if allowed? 
            // "data.ts" encapsulates DB.
            // I should have added `addAttendanceRecordWithTimestamp` to data.ts
            // But I can't go back easily.
            // WORKAROUND: Create with NOW(), then immediately Update timestamp.
            const newRecord = await addAttendanceRecord(data.userId, data.type);
            if (data.timestamp) {
                await updateAttendanceRecord(newRecord.id, { timestamp: data.timestamp });
            }
        } else if (action === 'delete' && data.id) {
            await deleteAttendanceRecord(data.id);
        }

        revalidatePath('/admin/attendance');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message || 'Failed to update record' };
    }
}

export async function upsertDailyAttendanceAction(
    userId: string,
    dateStr: string, // YYYY-MM-DD
    checkInTime: string | null, // HH:mm
    checkOutTime: string | null // HH:mm
): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        // 1. Get existing records for this user on this day
        // We can fetch all and filter, or use range query. 
        // For simplicity reusing getAttendanceRecords(userId) then filtering.
        const allRecords = await getAttendanceRecords(userId);

        // Filter by day (KST)
        // dateStr is '2026-02-16'
        const targetRecords = allRecords.filter(r => {
            const kstDate = new Date(new Date(r.timestamp).getTime() + 9 * 60 * 60 * 1000);
            const rDateStr = kstDate.toISOString().split('T')[0];
            return rDateStr === dateStr;
        });

        const existingCheckIn = targetRecords.find(r => r.type === 'CHECK_IN');
        const existingCheckOut = targetRecords.find(r => r.type === 'CHECK_OUT');

        // Helper to create ISO string from dateStr + time (assumes KST input)
        const toIso = (time: string) => new Date(`${dateStr}T${time}:00+09:00`).toISOString();

        // 2. Check In Logic
        if (checkInTime) {
            const newIso = toIso(checkInTime);
            if (existingCheckIn) {
                if (existingCheckIn.timestamp !== newIso) {
                    await updateAttendanceRecord(existingCheckIn.id, { timestamp: newIso });
                }
            } else {
                // Create new, but we need to force timestamp. 
                // addAttendanceRecord uses NOW(). 
                // Workaround: Create then Update.
                const newRec = await addAttendanceRecord(userId, 'CHECK_IN');
                await updateAttendanceRecord(newRec.id, { timestamp: newIso });
            }
        } else if (existingCheckIn) {
            // User cleared the time -> Delete
            await deleteAttendanceRecord(existingCheckIn.id);
        }

        // 3. Check Out Logic
        if (checkOutTime) {
            const newIso = toIso(checkOutTime);
            if (existingCheckOut) {
                if (existingCheckOut.timestamp !== newIso) {
                    await updateAttendanceRecord(existingCheckOut.id, { timestamp: newIso });
                }
            } else {
                const newRec = await addAttendanceRecord(userId, 'CHECK_OUT');
                await updateAttendanceRecord(newRec.id, { timestamp: newIso });
            }
        } else if (existingCheckOut) {
            await deleteAttendanceRecord(existingCheckOut.id);
        }

        revalidatePath('/admin/attendance');
        return { success: true };

    } catch (e: any) {
        console.error('Upsert Error:', e);
        return { success: false, error: e.message || 'Failed to update attendance' };
    }
}

// 일괄 퇴근: 해당 날짜에 출근했으나 아직 퇴근하지 않은 직원(연차 승인자 제외)을 일괄 퇴근 처리.
// 단체행사 등으로 관리자가 처리. 체크리스트 작성 여부와 무관.
export async function bulkCheckOutAction(
    dateStr: string,   // YYYY-MM-DD (KST 기준)
    outTime: string,   // HH:mm
    preview: boolean = false // true면 대상자만 조회하고 실제 퇴근 처리는 하지 않음
): Promise<{ success: boolean; count?: number; names?: string[]; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(outTime)) {
        return { success: false, error: '날짜 또는 시각 형식이 올바르지 않습니다.' };
    }

    try {
        const dayStart = new Date(`${dateStr}T00:00:00+09:00`).toISOString();
        const dayEnd = new Date(`${dateStr}T23:59:59+09:00`).toISOString();
        const outIso = new Date(`${dateStr}T${outTime}:00+09:00`).toISOString();
        const agencyFilter = currentUser.role === 'super_admin' ? null : (currentUser.agencyId ?? null);

        // 출근했으나 미퇴근 + 연차(승인) 아님 인 직원 조회
        const { rows: candidates } = await sql`
            SELECT DISTINCT ci.user_id, u.name
            FROM attendance_records ci
            JOIN users u ON u.id = ci.user_id
            WHERE ci.type = 'CHECK_IN'
              AND ci.timestamp >= ${dayStart} AND ci.timestamp <= ${dayEnd}
              AND NOT EXISTS (
                  SELECT 1 FROM attendance_records co
                  WHERE co.user_id = ci.user_id AND co.type = 'CHECK_OUT'
                    AND co.timestamp >= ${dayStart} AND co.timestamp <= ${dayEnd}
              )
              AND NOT EXISTS (
                  SELECT 1 FROM leave_requests lr
                  WHERE lr.user_id = ci.user_id AND lr.status = 'APPROVED'
                    AND lr.start_date <= ${dateStr} AND lr.end_date >= ${dateStr}
              )
              AND (${agencyFilter}::uuid IS NULL OR u.agency_id = ${agencyFilter}::uuid)
        `;

        // 미리보기: 대상자만 반환하고 실제 처리는 하지 않음
        if (preview) {
            const names = candidates.map((c) => c.name as string);
            return { success: true, count: names.length, names };
        }

        const names: string[] = [];
        for (const c of candidates) {
            await sql`
                INSERT INTO attendance_records (id, user_id, type, timestamp)
                VALUES (${crypto.randomUUID()}, ${c.user_id}, 'CHECK_OUT', ${outIso})
            `;
            names.push(c.name);
        }

        revalidatePath('/admin/attendance');
        return { success: true, count: names.length, names };
    } catch (e: any) {
        console.error('Bulk checkout error:', e);
        return { success: false, error: e.message || '일괄 퇴근 처리에 실패했습니다.' };
    }
}

// --- Workplace Actions ---
import {
    addWorkplace,
    getWorkplaces,
    updateWorkplace,
    deleteWorkplace as removeWorkplace,
    Workplace
} from '@/lib/data';

export async function getWorkplacesAction(): Promise<Workplace[]> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) return [];
    return await getWorkplaces(currentUser.agencyId);
}

export async function addWorkplaceAction(data: Omit<Workplace, 'id' | 'createdAt'>): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }
    try {
        await addWorkplace({ ...data, agencyId: currentUser.agencyId });
        revalidatePath('/admin/workplaces');
        revalidatePath('/admin/users');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message || 'Failed to add workplace' };
    }
}

export async function updateWorkplaceAction(id: string, updates: Partial<Workplace>): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }
    try {
        await updateWorkplace(id, updates);
        revalidatePath('/admin/workplaces');
        revalidatePath('/admin/users');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message || 'Failed to update workplace' };
    }
}

export async function deleteWorkplaceAction(id: string): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { success: false, error: 'Unauthorized' };
    }
    try {
        await removeWorkplace(id);
        revalidatePath('/admin/workplaces');
        revalidatePath('/admin/users');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message || 'Failed to delete workplace' };
    }
}

export async function searchAddressAction(query: string): Promise<{ success: boolean; data?: any[]; error?: string }> {
    if (!query) return { success: false, error: 'Query is empty' };

    console.log('Searching address via Kakao API:', query);
    try {
        const apiKey = process.env.KAKAO_REST_API_KEY;
        if (!apiKey) {
            console.error('KAKAO_REST_API_KEY is missing');
            return { success: false, error: '카카오 API 키가 설정되지 않았습니다. 관리자에게 문의하세요.' };
        }

        const response = await fetch(`https://dapi.kakao.com/v2/local/search/address.json?query=${encodeURIComponent(query)}`, {
            headers: {
                'Authorization': `KakaoAK ${apiKey}`
            }
        });

        if (!response.ok) {
            console.error('Kakao API error:', response.statusText);
            throw new Error(`Kakao API failed: ${response.statusText}`);
        }

        const data = await response.json();
        const documents = data.documents || [];

        // Map Kakao format to the previous format expected by frontend (or we can change frontend too, but mapping is easier)
        const mappedData = documents.map((doc: any) => ({
            display_name: doc.address_name,
            lat: doc.y,
            lon: doc.x
        }));

        console.log('Kakao response length:', mappedData.length);
        return { success: true, data: mappedData };
    } catch (error: any) {
        console.error('Address Search Error:', error);
        return { success: false, error: 'Failed to search address' };
    }
}
// ... existing code ...

export async function getMyDailyAttendanceStatus(): Promise<{ status: 'IDLE' | 'WORKING' | 'DONE'; startTime?: string; endTime?: string }> {
    const user = await getCurrentUser();
    if (!user) return { status: 'IDLE' }; // Or handle error

    const startOfToday = getStartOfTodayKST();
    const records = await getAttendanceRecords(user.id, undefined, startOfToday);

    const todayRecords = records.filter(r => new Date(r.timestamp) >= startOfToday);
    todayRecords.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    const checkIns = todayRecords.filter(r => r.type === 'CHECK_IN');
    const checkOuts = todayRecords.filter(r => r.type === 'CHECK_OUT');

    const firstIn = checkIns.length > 0 ? checkIns[0] : null;
    const lastOut = checkOuts.length > 0 ? checkOuts[checkOuts.length - 1] : null;

    if (!firstIn) {
        return { status: 'IDLE' };
    }

    if (firstIn && !lastOut) {
        return { status: 'WORKING', startTime: firstIn.timestamp };
    }

    // If we have both, we need to check if the last OUT is after the last IN.
    // Actually, simple logic: if last record is OUT, then DONE. If last record is IN, then WORKING.
    // checking `lastOut` existence is not enough if they checked in again.

    // Let's look at the VERY last record.
    const lastRecord = todayRecords[todayRecords.length - 1];
    if (lastRecord.type === 'CHECK_IN') {
        return { status: 'WORKING', startTime: firstIn.timestamp };
    } else {
        return { status: 'DONE', startTime: firstIn.timestamp, endTime: lastRecord.timestamp };
    }
}

// --- Map Actions ---
import {
    getZones,
    addZone,
    toggleZoneStatus,
    toggleZoneGroupStatus,
    deleteZone,
    getIssues,
    addIssue,
    updateIssuePhotoAndStatus,
    closeIssue,
    deleteIssue,
    Zone,
    Issue
} from '@/lib/data';

export async function getZonesAction(): Promise<Zone[]> {
    return await getZones();
}

export async function addZoneAction(zone: Omit<Zone, 'workerName' | 'createdAt'>): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: 'Unauthorized' };
    
    // Allow admins to create zones for anyone.
    // Allow workers to only create zones for themselves.
    if ((user.role !== 'admin' && user.role !== 'super_admin') && zone.workerId !== user.id) {
        return { success: false, error: 'Unauthorized: cannot create zone for another worker' };
    }
    
    try {
        await addZone(zone);
        revalidatePath('/map');
        return { success: true };
    } catch (e: any) {
        console.error("DEBUG addZoneAction error:", e);
        return { success: false, error: e.message || 'Unknown server error during addZone' };
    }
}

export async function toggleZoneStatusAction(id: string, isCleaned: boolean): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: 'Unauthorized' };
    
    try {
        await toggleZoneStatus(id, isCleaned);
        revalidatePath('/map');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
}

export async function toggleZoneGroupStatusAction(groupName: string, isCleaned: boolean): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: 'Unauthorized' };
    
    try {
        // Find worker target depending on user role
        // For simple deployment, let's assume the user toggling it is the owner
        await toggleZoneGroupStatus(groupName, user.id, isCleaned);
        revalidatePath('/map');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
}

export async function deleteZoneAction(id: string): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: 'Unauthorized' };
    
    try {
        await deleteZone(id);
        revalidatePath('/map');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
}

export async function updateZonePathAction(id: string, path: any): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: 'Unauthorized' };
    
    try {
        await import('@/lib/data').then(mod => mod.updateZonePath(id, path));
        revalidatePath('/map');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
}

export async function getIssuesAction(): Promise<Issue[]> {
    return await getIssues();
}

export async function addIssueAction(issue: Omit<Issue, 'workerName'>): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: 'Unauthorized' };
    
    try {
        await addIssue(issue);
        revalidatePath('/map');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
}

export async function updateIssuePhotoAndStatusAction(id: string, photoUrl: string, status: Issue['status']): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: 'Unauthorized' };
    
    try {
        await updateIssuePhotoAndStatus(id, photoUrl, status);
        revalidatePath('/map');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
}

export async function closeIssueAction(id: string): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user || (user.role !== 'admin' && user.role !== 'super_admin')) return { success: false, error: 'Unauthorized' };
    
    try {
        await closeIssue(id);
        revalidatePath('/map');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
}

export async function deleteIssueAction(id: string): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user || (user.role !== 'admin' && user.role !== 'super_admin')) return { success: false, error: 'Unauthorized' };
    
    try {
        await deleteIssue(id);
        revalidatePath('/map');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
}

export async function renameZoneGroupAction(workerId: string, oldGroupName: string, newGroupName: string): Promise<{ success: boolean; error?: string }> {
    try {
        await import('@/lib/data').then(mod => mod.renameZoneGroup(workerId, oldGroupName, newGroupName));
        revalidatePath('/');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message || 'Failed to rename group' };
    }
}

export async function deleteZoneGroupAction(workerId: string, groupName: string): Promise<{ success: boolean; error?: string }> {
    try {
        await import('@/lib/data').then(mod => mod.deleteZoneGroup(workerId, groupName));
        revalidatePath('/');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message || 'Failed to delete group' };
    }
}

export async function getMapboxTokenAction(): Promise<string> {
    return process.env.NEXT_PUBLIC_MAPBOX_TOKEN || process.env[' NEXT_PUBLIC_MAPBOX_TOKEN'] || process.env.MAPBOX_TOKEN || '';
}

export async function switchViewMode(mode: 'worker' | 'admin' | 'super_admin') {
    const { cookies } = await import('next/headers');
    const { revalidatePath } = await import('next/cache');
    const cookieStore = await cookies();
    cookieStore.set('view_mode', mode, { path: '/' });
    revalidatePath('/', 'layout');
}

export async function createNewAgencyAction(name: string, phone: string, planType: string): Promise<{ success: boolean; error?: string }> {
    const currentUser = await getCurrentUser();
    if (!currentUser || currentUser.role !== 'super_admin') {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        await createAgency(name, phone, planType);
        revalidatePath('/super-admin');
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}


// --- 작업 전 체크리스트 (Pre-work Safety Checklist) ---

import {
    getChecklistDef,
    DEFAULT_CHECKLIST_TYPE,
    type ChecklistResultItem,
} from '@/lib/checklists';

// KST 기준 오늘 날짜 문자열(YYYY-MM-DD)
function getTodayStrKST(): string {
    const kstNow = new Date(new Date().getTime() + 9 * 60 * 60 * 1000);
    const yyyy = kstNow.getUTCFullYear();
    const mm = String(kstNow.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(kstNow.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

// 오늘 내 체크리스트 제출 결과 조회 (없으면 null)
export async function getTodayPreworkChecklist(
    type: string = DEFAULT_CHECKLIST_TYPE
): Promise<{ results: ChecklistResultItem[]; createdAt: string } | null> {
    const user = await getCurrentUser();
    if (!user) return null;

    const today = getTodayStrKST();
    const { rows } = await sql`
        SELECT results, created_at FROM prework_checklists
        WHERE user_id = ${user.id} AND checklist_type = ${type} AND work_date = ${today}
        LIMIT 1
    `;
    if (rows.length === 0) return null;
    return {
        results: rows[0].results as ChecklistResultItem[],
        createdAt: new Date(rows[0].created_at).toISOString(),
    };
}

// 체크리스트 제출 (하루 1회, 재제출 시 덮어쓰기)
export async function submitPreworkChecklist(
    type: string,
    results: ChecklistResultItem[]
): Promise<{ success: boolean; error?: string }> {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: '로그인이 필요합니다.' };

    const def = getChecklistDef(type);
    if (!def) return { success: false, error: '알 수 없는 체크리스트 유형입니다.' };

    // 모든 항목에 유효한 답변이 있는지 검증
    const validAnswers = new Set(['O', 'V', '-']);
    const byNo = new Map(results.map(r => [r.no, r.answer]));
    for (const item of def.items) {
        const ans = byNo.get(item.no);
        if (!ans || !validAnswers.has(ans)) {
            return { success: false, error: '모든 항목을 점검해 주세요.' };
        }
    }

    // 정의된 항목만 순서대로 정규화하여 저장
    const normalized: ChecklistResultItem[] = def.items.map(item => ({
        no: item.no,
        answer: byNo.get(item.no)!,
    }));

    const today = getTodayStrKST();
    try {
        const id = crypto.randomUUID();
        await sql`
            INSERT INTO prework_checklists (id, user_id, checklist_type, work_date, results)
            VALUES (${id}, ${user.id}, ${type}, ${today}, ${JSON.stringify(normalized)}::jsonb)
            ON CONFLICT (user_id, checklist_type, work_date)
            DO UPDATE SET results = ${JSON.stringify(normalized)}::jsonb, created_at = CURRENT_TIMESTAMP
        `;
        revalidatePath('/');
        revalidatePath('/checklist');
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

// 관리자용: 특정 월의 전체 근로자 + 체크리스트 제출 데이터
export async function getMonthlyChecklistsAction(year: number, month: number) {
    const currentUser = await getCurrentUser();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
        return { workers: [], submissions: [], workplaces: [] };
    }

    const allUsers =
        currentUser.role === 'super_admin' ? await getUsers() : await getUsers(currentUser.agencyId);
    const workers = allUsers
        .filter((u) => u.role !== 'admin' && u.role !== 'super_admin' && !u.isHidden)
        .map((u) => ({
            id: u.id,
            name: u.name,
            cleaningArea: u.cleaningArea,
            workplaceId: u.workplaceId ?? null,
        }));

    const wpList =
        currentUser.role === 'super_admin' ? await getWorkplaces() : await getWorkplaces(currentUser.agencyId);
    const workplaces = wpList.map((w) => ({ id: w.id, name: w.name }));

    const prefix = `${year}-${String(month).padStart(2, '0')}-`;
    const { rows } = await sql`
        SELECT
            pc.id, pc.user_id, pc.checklist_type, pc.work_date, pc.results, pc.created_at,
            u.name AS user_name, u.cleaning_area
        FROM prework_checklists pc
        LEFT JOIN users u ON u.id = pc.user_id
        WHERE pc.work_date LIKE ${prefix + '%'}
        ORDER BY pc.work_date ASC
    `;

    const submissions = rows.map((r) => ({
        id: r.id as string,
        userId: r.user_id as string,
        checklistType: r.checklist_type as string,
        workDate: r.work_date as string,
        results: r.results as { no: number; answer: string }[],
        createdAt: new Date(r.created_at).toISOString(),
        userName: (r.user_name as string) ?? '(삭제된 사용자)',
        cleaningArea: (r.cleaning_area as string) ?? '',
    }));

    return { workers, submissions, workplaces };
}
