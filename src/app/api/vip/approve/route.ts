import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { sendVipPassEmail } from '@/lib/vipPassLink';

const ADMIN_EMAILS = [
    'artwithlifetaipei@gmail.com',
    'ameliecykuo@gmail.com',
    'amelie@theartpressasia.com',
    'visvipteam@gmail.com',
];

async function createSupabaseServerClient() {
    const cookieStore = await cookies();
    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() {
                    return cookieStore.getAll();
                },
                setAll(cookiesToSet) {
                    try {
                        cookiesToSet.forEach(({ name, value, options }) =>
                            cookieStore.set(name, value, options)
                        );
                    } catch {
                        // Safe to ignore in route handlers
                    }
                },
            },
        }
    );
}

export async function POST(req: Request) {
    try {
        const body = await req.json();
        const { applicationEmail, action, tier, referrer } = body; // action can be 'approve', 'reject', 'update_tier', or 'update_referrer'

        if (!applicationEmail || !action) {
            return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
        }

        // 1. Authenticate that the actor is indeed an admin
        const authHeader = req.headers.get('Authorization');
        const token = authHeader?.split(' ')[1];
        
        let supabase;
        if (token) {
            // Build a client hardcoded with the Bearer token in global headers.
            // This guarantees the database sees the JWT and executes RLS policies correctly.
            supabase = createClient(
                process.env.NEXT_PUBLIC_SUPABASE_URL!,
                process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
                {
                    global: {
                        headers: {
                            Authorization: `Bearer ${token}`
                        }
                    }
                }
            );
        } else {
            supabase = await createSupabaseServerClient();
        }

        const { data: { user }, error: authError } = await supabase.auth.getUser();

        if (authError || !user || !ADMIN_EMAILS.includes(user.email?.toLowerCase().trim() ?? '')) {
            return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
        }

        const targetEmail = applicationEmail.toLowerCase().trim();

        if (action === 'approve') {
            // 2. Set status to Approved (and optionally set tier)
            const updateFields: any = { status: 'Approved' };
            if (tier === 'VIP' || tier === 'SVIP') {
                updateFields.tier = tier;
            }

            const { data: updateData, error: updateError } = await supabase
                .from('vip_allowlist')
                .update(updateFields)
                .ilike('email', targetEmail)
                .select();

            if (updateError || !updateData || updateData.length === 0) {
                console.error('Database update error:', updateError);
                return NextResponse.json({ 
                    error: `Update failed: ${updateError?.message || 'No rows updated. Make sure RLS policy allows this action.'}` 
                }, { status: 500 });
            }

            // 3. Dispatch Permanent Reusable VIS VIP Pass Email (artwithlifetaipei@gmail.com)
            const approvedRow = updateData[0];
            const reqOrigin = new URL(req.url).origin;
            const passOrigin = reqOrigin.includes('localhost') ? reqOrigin : 'https://www.visforthearts.com';

            const mailResult = await sendVipPassEmail({
                email: targetEmail,
                name: approvedRow?.name || '',
                tier: approvedRow?.tier || tier || 'VIP',
                origin: passOrigin,
            });

            if (!mailResult.sent) {
                console.warn('Permanent VIP pass email warning (User status is Approved but email failed):', mailResult.error);
                return NextResponse.json({
                    success: true,
                    message: `VIP 資格已核准，但專屬通行信寄送暫時失敗（${mailResult.error || '請稍後按重寄永久連結'}）。`
                });
            }

            return NextResponse.json({
                success: true,
                message: 'VIP 資格已核准，並已寄出「永久可重複開啟」的專屬數位通行證信件！'
            });

        } else if (action === 'resend_pass') {
            const { data: guestRow, error: fetchErr } = await supabase
                .from('vip_allowlist')
                .select('id, email, name, tier, status')
                .ilike('email', targetEmail)
                .maybeSingle();

            if (fetchErr || !guestRow) {
                return NextResponse.json({
                    error: '找不到此貴賓名單資料，無法重寄通行證。'
                }, { status: 404 });
            }

            if (guestRow.status && guestRow.status !== 'Approved') {
                return NextResponse.json({
                    error: '此貴賓目前尚未核准（需為 Approved 狀態才可寄送永久通行證）。'
                }, { status: 400 });
            }

            const reqOrigin = new URL(req.url).origin;
            const passOrigin = reqOrigin.includes('localhost') ? reqOrigin : 'https://www.visforthearts.com';

            const mailResult = await sendVipPassEmail({
                email: targetEmail,
                name: guestRow.name || '',
                tier: guestRow.tier || 'VIP',
                origin: passOrigin,
            });

            if (!mailResult.sent) {
                return NextResponse.json({
                    error: `重寄永久通行信失敗：${mailResult.error || '請稍後再試'}`
                }, { status: 500 });
            }

            return NextResponse.json({
                success: true,
                message: `已成功重寄「永久可重複開啟」的 ${guestRow.tier || 'VIP'} 通行證信件至 ${targetEmail}！`
            });

        } else if (action === 'update_tier') {
            if (tier !== 'VIP' && tier !== 'SVIP') {
                return NextResponse.json({ error: 'Invalid tier specified. Must be VIP or SVIP.' }, { status: 400 });
            }

            const { data: existingRows, error: checkErr } = await supabase
                .from('vip_allowlist')
                .select('id, email')
                .ilike('email', targetEmail);

            if (checkErr) {
                return NextResponse.json({ error: `Query failed: ${checkErr.message}` }, { status: 500 });
            }

            if (existingRows && existingRows.length > 0) {
                const { data: updateData, error: updateError } = await supabase
                    .from('vip_allowlist')
                    .update({ tier })
                    .ilike('email', targetEmail)
                    .select();

                if (updateError || !updateData || updateData.length === 0) {
                    console.error('Database update error during tier change:', updateError);
                    return NextResponse.json({
                        error: `Tier update failed: ${updateError?.message || 'No rows updated.'}`
                    }, { status: 500 });
                }
            } else {
                const { error: insertError } = await supabase
                    .from('vip_allowlist')
                    .insert({
                        email: targetEmail,
                        tier,
                        status: 'Approved',
                        role: 'VIP',
                        rsvp_status: 'Confirmed'
                    });

                if (insertError) {
                    return NextResponse.json({
                        error: `Tier insert failed: ${insertError.message}`
                    }, { status: 500 });
                }
            }

            // Optional sync with exhibitor_vip_submissions if this email was invited by a brand
            try {
                const { data: subRows } = await supabase
                    .from('exhibitor_vip_submissions')
                    .select('id, vip_surname')
                    .ilike('vip_email', targetEmail);

                if (subRows && subRows.length > 0) {
                    for (const sub of subRows) {
                        const cleanSurname = (sub.vip_surname || '')
                            .replace(/\s*\((S?VIP)\)/gi, '')
                            .replace(/\s*\[(S?VIP)\]/gi, '')
                            .trim();
                        const newSurname = tier === 'SVIP' ? `${cleanSurname} (SVIP)` : cleanSurname;
                        await supabase
                            .from('exhibitor_vip_submissions')
                            .update({ vip_surname: newSurname })
                            .eq('id', sub.id);
                    }
                }
            } catch (syncErr) {
                console.warn('Optional exhibitor_vip_submissions sync warning:', syncErr);
            }

            return NextResponse.json({
                success: true,
                tier,
                message: `Guest tier updated to ${tier} successfully.`
            });

        } else if (action === 'update_referrer') {
            const cleanRef = (referrer || '').trim();
            const newRole = cleanRef
                ? (cleanRef.startsWith('推薦/代碼:') ? cleanRef : `推薦/代碼: ${cleanRef}`)
                : 'VIP';

            const { data: updateData, error: updateError } = await supabase
                .from('vip_allowlist')
                .update({ role: newRole })
                .ilike('email', targetEmail)
                .select();

            if (updateError || !updateData || updateData.length === 0) {
                return NextResponse.json({
                    error: `Referrer update failed: ${updateError?.message || 'No rows updated.'}`
                }, { status: 500 });
            }

            return NextResponse.json({
                success: true,
                role: newRole,
                message: 'Referrer updated successfully.'
            });

        } else if (action === 'reject') {
            // Set status to Rejected
            const { data: updateData, error: updateError } = await supabase
                .from('vip_allowlist')
                .update({ status: 'Rejected' })
                .ilike('email', targetEmail)
                .select();

            if (updateError || !updateData || updateData.length === 0) {
                console.error('Database update error during rejection:', updateError);
                return NextResponse.json({ 
                    error: `Rejection failed: ${updateError?.message || 'No rows updated. Make sure RLS policy allows this action.'}` 
                }, { status: 500 });
            }

            return NextResponse.json({ 
                success: true, 
                message: 'VIP status rejected successfully.' 
            });
        }

        return NextResponse.json({ error: 'Invalid action specified' }, { status: 400 });

    } catch (err: any) {
        console.error('VIP approval error:', err);
        return NextResponse.json({ error: err.message || String(err) }, { status: 500 });
    }
}
