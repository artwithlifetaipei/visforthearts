import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { verifyVipPassToken, deriveVipPassPassword } from '@/lib/vipPassLink';

export const dynamic = 'force-dynamic';

const ADMIN_EMAILS = [
  'artwithlifetaipei@gmail.com',
  'ameliecykuo@gmail.com',
  'amelie@theartpressasia.com',
  'visvipteam@gmail.com',
];

function createStatelessAnonClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const token = typeof body?.token === 'string' ? body.token.trim() : '';

    const verified = verifyVipPassToken(token);
    if (!verified.valid || !verified.email) {
      return NextResponse.json(
        { error: '通行證連結格式無效，請確認您點擊的是官方信件中的完整按鈕。' },
        { status: 401 }
      );
    }

    const email = verified.email;
    const isAdmin = ADMIN_EMAILS.includes(email);
    const derivedPassword = deriveVipPassPassword(email);

    const dbClient = process.env.SUPABASE_SERVICE_ROLE_KEY
      ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : createStatelessAnonClient();

    const authClient = createStatelessAnonClient();

    // Round-trip 1 (PARALLEL): Check live vip_allowlist AND attempt fast signInWithPassword simultaneously.
    // Skip derived-password signIn for known admin accounts (they use custom passwords) to save latency.
    const allowlistPromise = dbClient
      .from('vip_allowlist')
      .select('id, email, name, tier, role, status')
      .ilike('email', email)
      .maybeSingle();

    const signInPromise = isAdmin
      ? Promise.resolve({ data: { session: null }, error: null } as any)
      : authClient.auth.signInWithPassword({ email, password: derivedPassword });

    const [allowRes, signInRes] = await Promise.all([allowlistPromise, signInPromise]);

    if (allowRes.error) {
      console.error('[vip/pass-session] allowlist error:', allowRes.error);
      return NextResponse.json({ error: '系統驗證暫時異常，請稍後重試。' }, { status: 500 });
    }

    const allowRow = allowRes.data;
    const isApproved = allowRow && (!allowRow.status || allowRow.status === 'Approved');
    if (!isApproved && !isAdmin) {
      return NextResponse.json(
        { error: '此信箱的貴賓通行資格尚未啟用或已變更，如有疑問請洽 visvipteam@gmail.com。' },
        { status: 403 }
      );
    }

    const guestInfo = {
      allowlist_id: allowRow?.id || null,
      email,
      name: allowRow?.name || (isAdmin ? 'VIS Admin' : 'VIS 尊榮貴賓'),
      tier: (allowRow?.tier === 'SVIP' || isAdmin ? 'SVIP' : 'VIP') as 'SVIP' | 'VIP',
      role: allowRow?.role || 'VIP',
    };

    // Fast path: returning VIP signed in on the very first parallel round-trip!
    if (signInRes?.data?.session) {
      return NextResponse.json({
        success: true,
        mode: 'session',
        access_token: signInRes.data.session.access_token,
        refresh_token: signInRes.data.session.refresh_token,
        guest: guestInfo,
      });
    }

    // Round-trip 2 (ONLY for first-time non-admin VIPs): auto-create confirmed Supabase Auth user
    if (!isAdmin) {
      const signUpRes = await authClient.auth.signUp({
        email,
        password: derivedPassword,
        options: {
          data: {
            role: 'vip',
            name: guestInfo.name,
          },
        },
      });

      if (signUpRes.data?.session) {
        return NextResponse.json({
          success: true,
          mode: 'session',
          access_token: signUpRes.data.session.access_token,
          refresh_token: signUpRes.data.session.refresh_token,
          guest: guestInfo,
        });
      }
    }

    // Optional service_role fallback for pre-existing custom-password accounts
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const serviceAdmin = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY,
        { auth: { persistSession: false, autoRefreshToken: false } }
      );
      const { data: linkData } = await serviceAdmin.auth.admin.generateLink({
        type: 'magiclink',
        email,
      });
      const tokenHash = linkData?.properties?.hashed_token;
      if (tokenHash) {
        return NextResponse.json({
          success: true,
          mode: 'otp_token_hash',
          token_hash: tokenHash,
          email,
          guest: guestInfo,
        });
      }
    }

    // Instant Verified Direct Pass (zero extra DB wait — scanner natively verifies VIP_PASS:<allowlist_id> online & offline!)
    const qrCode = allowRow?.id ? `VIP_PASS:${allowRow.id}` : `VIP_EMAIL:${email}`;

    return NextResponse.json({
      success: true,
      mode: 'direct_pass',
      guest: {
        ...guestInfo,
        user_id: null,
        qr_code: qrCode,
      },
    });
  } catch (err: any) {
    console.error('[vip/pass-session] unexpected error:', err);
    return NextResponse.json(
      { error: err?.message || '伺服器暫時忙碌，請重新點擊信件連結再試一次。' },
      { status: 500 }
    );
  }
}
