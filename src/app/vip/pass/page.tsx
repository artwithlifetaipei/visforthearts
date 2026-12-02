'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { QRCodeSVG } from 'qrcode.react';
import { Crown, Gem, Sparkles, MapPin, Calendar, ShieldCheck, AlertCircle, ArrowRight } from 'lucide-react';

export const dynamic = 'force-dynamic';

interface DirectPassGuest {
  allowlist_id?: string | null;
  user_id?: string | null;
  email: string;
  name: string;
  tier: 'SVIP' | 'VIP';
  role?: string;
  qr_code: string;
}

function decodeTokenEmailHint(token: string): string | null {
  try {
    const payload = token.trim().split('.')[0];
    if (!payload) return null;
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded = atob(padded).toLowerCase().trim();
    return decoded.includes('@') ? decoded : null;
  } catch {
    return null;
  }
}

function VipPassContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';

  const [status, setStatus] = useState<'loading' | 'direct_pass' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [guest, setGuest] = useState<DirectPassGuest | null>(null);

  useEffect(() => {
    let isMounted = true;

    const activatePass = async () => {
      if (!token) {
        if (isMounted) {
          setErrorMsg('找不到專屬通行憑證代碼，請重新點擊官方邀請信中的按鈕。');
          setStatus('error');
        }
        return;
      }

      // Fast Path (0ms server wait): If browser ALREADY has a valid Supabase session for this exact email,
      // jump directly to /vip/dashboard (which handles onboarding redirect automatically if needed).
      try {
        const emailHint = decodeTokenEmailHint(token);
        if (emailHint) {
          const { data: localSession } = await supabase.auth.getSession();
          const currentEmail = localSession?.session?.user?.email?.toLowerCase().trim();
          if (currentEmail && currentEmail === emailHint) {
            router.replace('/vip/dashboard');
            return;
          }
        }
      } catch {
        // Proceed with server pass-session verification
      }

      try {
        const res = await fetch('/api/vip/pass-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });

        const data = await res.json();

        if (!res.ok || !data?.success) {
          if (isMounted) {
            setErrorMsg(data?.error || '通行證驗證失敗，請聯繫大會貴賓團隊 visvipteam@gmail.com。');
            setStatus('error');
          }
          return;
        }

        // Case 1: Full reusable Supabase Auth session
        if (data.mode === 'session' && data.access_token && data.refresh_token) {
          const { data: sessionData, error: sessionErr } = await supabase.auth.setSession({
            access_token: data.access_token,
            refresh_token: data.refresh_token,
          });

          if (!sessionErr && sessionData?.user) {
            // Jump directly to /vip/dashboard (auto-routes to /vip/onboarding only if profile incomplete)
            if (isMounted) router.replace('/vip/dashboard');
            return;
          }
        }

        // Case 2: Fresh on-the-fly OTP token_hash exchange (service_role enabled)
        if (data.mode === 'otp_token_hash' && data.token_hash) {
          const { error: otpErr } = await supabase.auth.verifyOtp({
            token_hash: data.token_hash,
            type: 'magiclink',
          });
          if (!otpErr && isMounted) {
            router.replace('/vip/dashboard');
            return;
          }
        }

        // Case 3: Direct Verified Pass fallback (works for pre-existing custom-password accounts too)
        const directGuest: DirectPassGuest | undefined = data.guest;
        if (directGuest) {
          if (isMounted) {
            setGuest(directGuest);
            setStatus('direct_pass');
          }
          return;
        }

        if (isMounted) {
          setErrorMsg('系統暫時無法開啟您的通行證，請重新點擊信件中的按鈕再試一次。');
          setStatus('error');
        }
      } catch (err: any) {
        if (isMounted) {
          setErrorMsg(`連線逾時或網路異常，請重新整理頁面再試一次。（${err?.message || 'Network error'}）`);
          setStatus('error');
        }
      }
    };

    activatePass();

    return () => {
      isMounted = false;
    };
  }, [token, router]);

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-[#0A0908] text-[#F3EFEA] flex flex-col items-center justify-center p-6 font-sans relative overflow-hidden">
        <div
          className="fixed inset-0 pointer-events-none"
          style={{ background: 'radial-gradient(circle at 50% 35%, rgba(223,186,135,0.16) 0%, transparent 65%)' }}
        />
        <div className="relative z-10 text-center space-y-5 max-w-sm">
          <img
            src="/vis_logo_white.png"
            alt="VIS Contemporary Culture"
            className="h-14 w-14 object-contain mx-auto animate-pulse"
          />
          <div className="w-8 h-8 border-2 border-[#DFBA87] border-t-transparent rounded-full animate-spin mx-auto" />
          <div className="space-y-1.5">
            <p className="text-base font-serif tracking-[0.18em] text-white">
              正在開啟您的專屬貴賓通行證
            </p>
            <p className="text-[11px] font-mono tracking-[0.28em] uppercase text-[#DFBA87]/80">
              UNLOCKING YOUR DIGITAL VIP PASS...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="min-h-screen bg-[#0A0908] text-[#F3EFEA] flex flex-col items-center justify-center p-5 font-sans">
        <div className="w-full max-w-md bg-[#121110] border border-white/15 rounded-2xl p-7 sm:p-9 text-center space-y-5 shadow-2xl">
          <div className="w-12 h-12 rounded-full bg-rose-500/15 border border-rose-400/30 text-rose-300 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-serif text-white tracking-wider">無法開啟專屬通行證</h1>
            <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed font-light">
              {errorMsg}
            </p>
          </div>
          <div className="pt-2 space-y-3">
            <Link
              href="/vip"
              className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-gradient-to-r from-[#DFBA87] to-[#C9A26A] text-[#14120E] text-xs font-bold tracking-[0.2em] uppercase"
            >
              <span>前往貴賓入口重新取得</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <p className="text-[11px] text-neutral-400">
              需要專人協助？請聯繫{' '}
              <a href="mailto:visvipteam@gmail.com" className="text-[#DFBA87] underline">
                visvipteam@gmail.com
              </a>
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Instant Verified Direct Pass UI
  const isSVIP = guest?.tier === 'SVIP';

  return (
    <div className="min-h-screen bg-[#0A0908] text-[#F3EFEA] flex flex-col justify-between p-4 sm:p-8 font-sans relative overflow-x-hidden">
      <div
        className="fixed inset-0 pointer-events-none z-0"
        style={{ background: 'radial-gradient(circle at 50% 20%, rgba(223,186,135,0.16) 0%, transparent 65%)' }}
      />

      <header className="relative z-10 max-w-md mx-auto w-full flex items-center justify-between pt-2 pb-4">
        <div className="flex items-center gap-2.5">
          <img src="/vis_logo_white.png" alt="VIS" className="h-8 w-8 object-contain" />
          <span className="text-[11px] font-mono tracking-[0.26em] uppercase text-[#DFBA87]">
            VIS 2027 VIP PASS
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] font-mono tracking-widest uppercase text-emerald-300 bg-emerald-500/10 border border-emerald-400/30 px-2.5 py-1 rounded-full">
          <ShieldCheck className="w-3 h-3" />
          VERIFIED
        </span>
      </header>

      <main className="relative z-10 flex-grow flex items-center justify-center py-4">
        <div className="w-full max-w-md bg-[#121110]/95 border border-[#DFBA87]/40 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
          {/* Tier Header */}
          <div className="text-center space-y-2.5">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-bold tracking-[0.22em] text-[#14120E] bg-gradient-to-r from-[#F7E7C8] via-[#DFBA87] to-[#A87F45]">
              {isSVIP ? <Crown className="w-3.5 h-3.5" /> : <Gem className="w-3.5 h-3.5" />}
              <span>{isSVIP ? 'SVIP 榮譽貴賓' : 'VIP 展期貴賓'}</span>
            </div>
            <h1 className="text-2xl font-serif text-white tracking-wide">
              {guest?.name || 'VIS 尊榮貴賓'}
            </h1>
            <p className="text-xs font-mono text-neutral-400 break-all">{guest?.email}</p>
          </div>

          {/* QR Code Card */}
          <div className="bg-white rounded-2xl p-6 flex flex-col items-center justify-center shadow-inner space-y-3">
            {guest?.qr_code && (
              <QRCodeSVG
                value={guest.qr_code}
                size={200}
                level="H"
                includeMargin={false}
                className="w-48 h-48 sm:w-52 sm:h-52"
              />
            )}
            <p className="text-[11px] font-semibold tracking-[0.16em] text-neutral-700 uppercase">
              現場入場請出示此 QR Code 掃碼核銷
            </p>
          </div>

          {/* Fair Info */}
          <div className="bg-white/[0.04] border border-white/10 rounded-2xl p-4 space-y-3 text-xs text-neutral-200">
            <div className="flex items-start gap-2.5">
              <Calendar className="w-4 h-4 text-[#DFBA87] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-white">2027 年 1 月 6 日（三）– 1 月 9 日（六）</div>
                <div className="text-[11px] text-[#DFBA87] mt-0.5">
                  {isSVIP
                    ? '尊享 1/6 尊榮預展暨開幕晚會（18:00–21:00）及全展期快速通行'
                    : '尊享 1/7–1/9 公眾展期全時段免排隊快速通行'}
                </div>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-[#DFBA87] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-white">台北中山堂 光復廳</div>
                <div className="text-[11px] text-neutral-400">台北市中正區延平南路 98 號</div>
              </div>
            </div>
          </div>

          {/* Reassurance Note */}
          <div className="text-center text-[11px] text-neutral-400 leading-relaxed flex items-center justify-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#DFBA87] shrink-0" />
            <span>此專屬連結永久有效，展期中可隨時從信箱重複點開出示。</span>
          </div>
        </div>
      </main>

      <footer className="relative z-10 text-center py-4 text-[10px] font-mono tracking-[0.22em] text-neutral-500 uppercase">
        &copy; 2027 VIS Contemporary Culture · VIP Concierge
      </footer>
    </div>
  );
}

export default function VipPassPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0A0908] flex items-center justify-center text-[#DFBA87] text-xs font-mono tracking-widest">
          LOADING...
        </div>
      }
    >
      <VipPassContent />
    </Suspense>
  );
}
