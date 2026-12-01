'use client';

import { useState, useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { prepareFileUpload, safeJson, fetchWithTimeout } from '@/lib/uploadUtils';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  FileCheck, 
  ShieldCheck, 
  Signature, 
  CheckSquare, 
  Loader2, 
  Info, 
  ChevronDown, 
  Check, 
  AlertCircle,
  FileText,
  Upload,
  Download,
  AlertTriangle,
  ArrowRight,
  Globe
} from 'lucide-react';

function safeGetStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(key);
    }
  } catch {
    // Ignore storage restriction errors
  }
  return null;
}

function safeSetStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage restriction errors
  }
}

function formatPartyBDisplay(b: any, companyNameZh?: string | null): string {
  if (!b) return '';
  const zh = (b.brand_name_zh || '').trim();
  const en = (b.brand_name_en || '').trim();
  const comp = (companyNameZh || b.company_name_zh || '').trim();

  if (!zh && !en) return comp || '';

  let base = zh || en;
  if (zh && en && zh.toLowerCase() !== en.toLowerCase() && !zh.toLowerCase().includes(en.toLowerCase())) {
    base = `${zh} (${en})`;
  }

  if (comp && comp !== '無' && !base.includes(comp)) {
    return `${comp}（品牌：${base}）`;
  }
  return base;
}

export default function ExhibitorCompliancePage({ brand: parentBrand }: { brand?: any }) {
  const [brand, setBrand] = useState<any>(() => {
    if (parentBrand) return parentBrand;
    const saved = safeGetStorage('vis_portal_brand_data');
    if (saved) {
      try { return JSON.parse(saved); } catch { return null; }
    }
    return null;
  });

  const [partyBName, setPartyBName] = useState<string>(() => formatPartyBDisplay(brand));

  const [loading, setLoading] = useState(() => {
    return !brand;
  });

  const [submitting, setSubmitting] = useState(false);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [agreeAllNotice, setAgreeAllNotice] = useState(false);

  const [signedData, setSignedData] = useState<any>(() => {
    const saved = brand?.id ? safeGetStorage(`vis_portal_compliance_${brand.id}`) : null;
    if (saved) {
      try { return JSON.parse(saved); } catch { return null; }
    }
    return null;
  });

  // Expanded sections state
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    rule_booth: true,
    rule_conduct: false,
    rule_liability: false,
    rule_exit: false,
    rule_ip: false,
    rule_return_inspection: false,
  });

  // Form states
  const [rules, setRules] = useState(() => {
    if (signedData) {
      return {
        rule_booth: signedData.rule_booth,
        rule_conduct: signedData.rule_conduct,
        rule_liability: signedData.rule_liability,
        rule_exit: signedData.rule_exit,
        rule_ip: signedData.rule_ip,
        rule_return_inspection: signedData.rule_return_inspection || false,
      };
    }
    return {
      rule_booth: false,
      rule_conduct: false,
      rule_liability: false,
      rule_exit: false,
      rule_ip: false,
      rule_return_inspection: false,
    };
  });

  // States for compliance requirements
  const [specialDeposit, setSpecialDeposit] = useState(() => signedData?.rule_deposit_forfeiture || false);
  const [specialDamage, setSpecialDamage] = useState(() => signedData?.rule_damage_compensation || false);
  const [specialRefund, setSpecialRefund] = useState(() => signedData?.rule_refund_policy || false);
  const [signedName, setSignedName] = useState(() => signedData?.signed_name || '');
  const [signerIdNumber, setSignerIdNumber] = useState(() => signedData?.signer_id_number || '');
  const [isOverseas, setIsOverseas] = useState<boolean>(false);
  const [isLegalRepresentative, setIsLegalRepresentative] = useState(() => signedData?.is_legal_representative || false);
  const [privacyConsent, setPrivacyConsent] = useState(() => signedData?.privacy_consent || false);
  const [physicalContractUrl, setPhysicalContractUrl] = useState(() => signedData?.physical_contract_url || '');
  const [uploading, setUploading] = useState(false);
  
  // Scroll states for special clauses
  const [scrolledDeposit, setScrolledDeposit] = useState(!!signedData);
  const [scrolledDamage, setScrolledDamage] = useState(!!signedData);
  const [scrolledRefund, setScrolledRefund] = useState(!!signedData);

  const [errorMessage, setErrorMessage] = useState('');

  const depositRef = useRef<HTMLDivElement>(null);
  const damageRef = useRef<HTMLDivElement>(null);
  const refundRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const idInputRef = useRef<HTMLInputElement>(null);
  const errorCardRef = useRef<HTMLDivElement>(null);
  const specialClausesRef = useRef<HTMLDivElement>(null);

  // Check scrollability of containers dynamically
  useEffect(() => {
    if (signedData || loading) return;

    const checkScrollability = () => {
      if (depositRef.current) {
        const { scrollHeight, clientHeight } = depositRef.current;
        if (scrollHeight <= clientHeight + 40) {
          setScrolledDeposit(true);
        }
      }
      if (damageRef.current) {
        const { scrollHeight, clientHeight } = damageRef.current;
        if (scrollHeight <= clientHeight + 40) {
          setScrolledDamage(true);
        }
      }
      if (refundRef.current) {
        const { scrollHeight, clientHeight } = refundRef.current;
        if (scrollHeight <= clientHeight + 40) {
          setScrolledRefund(true);
        }
      }
    };

    // Run after layout/render tick
    const timer = setTimeout(checkScrollability, 300);
    window.addEventListener('resize', checkScrollability);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', checkScrollability);
    };
  }, [signedData, loading, brand, rules, expandedSections]);

  useEffect(() => {
    const loadCompliance = async () => {
      try {
        let currentBrand = brand;
        let userEmail = '';

        if (!currentBrand) {
          const sessionPromise = supabase.auth.getSession();
          const sessionTimeout = new Promise<any>((resolve) =>
            setTimeout(() => resolve({ data: { session: null } }), 600)
          );
          const { data: sessionData } = await Promise.race([sessionPromise, sessionTimeout]);
          const session = sessionData?.session;
          if (session?.user?.email) {
            userEmail = session.user.email.toLowerCase().trim();
            const { data } = await supabase
              .from('exhibitor_brands')
              .select('*')
              .eq('portal_email', userEmail)
              .maybeSingle();
            currentBrand = data;

            if (!currentBrand) {
              const { data: app } = await supabase
                .from('exhibitor_applications')
                .select('*')
                .eq('contact_email', userEmail)
                .eq('status', 'approved')
                .maybeSingle();
              if (app) {
                currentBrand = {
                  id: app.id,
                  application_id: app.id,
                  brand_name_zh: app.brand_name_zh,
                  brand_name_en: app.brand_name_en || app.brand_name_zh,
                  zone_id: app.zone_id,
                  booth_type: app.booth_type,
                  is_micro_exposure: app.booth_type === 'T',
                  portal_email: userEmail,
                  created_at: app.created_at,
                  custom_fee: app.custom_fee ?? null,
                  discount_note: app.discount_note ?? null,
                  _fallback: true,
                };
              }
            }
          }
        }

        if (currentBrand) {
          setBrand(currentBrand);
          setPartyBName((prev) => prev || formatPartyBDisplay(currentBrand));
          safeSetStorage('vis_portal_brand_data', JSON.stringify(currentBrand));

          // Always fetch latest profile from server so updated brand/company/signer names immediately override any stale browser cache
          try {
            const profRes = await fetch(`/api/exhibitor/profile?brand_id=${currentBrand.id}&email=${encodeURIComponent(currentBrand.portal_email || userEmail)}`);
            if (profRes.ok) {
              const profJson = await profRes.json();
              if (profJson?.profile) {
                const p = profJson.profile;
                const refreshedBrand = {
                  ...currentBrand,
                  brand_name_zh: p.brand_name_zh || currentBrand.brand_name_zh,
                  brand_name_en: p.brand_name_en || currentBrand.brand_name_en,
                  company_name_zh: p.company_name_zh || currentBrand.company_name_zh,
                };
                currentBrand = refreshedBrand;
                setBrand(refreshedBrand);
                safeSetStorage('vis_portal_brand_data', JSON.stringify(refreshedBrand));
                setPartyBName(formatPartyBDisplay(refreshedBrand, p.company_name_zh));

                if (typeof p.is_overseas === 'boolean') {
                  setIsOverseas(p.is_overseas);
                }
                if (p.passport_number && typeof p.passport_number === 'string' && p.passport_number.trim()) {
                  setSignerIdNumber((prev: string) => prev || p.passport_number.trim());
                }

                const cleanContact = (p.contact_name || '').trim();
                const dummyContacts = ['未填寫', '待補填', '事後補上', '尚無', '無'];
                if (cleanContact && !dummyContacts.includes(cleanContact) && !cleanContact.endsWith('負責人')) {
                  setSignedName((prev: string) => prev || cleanContact);
                }
              }
            }
          } catch (profErr) {
            console.warn('Profile refresh in compliance page note:', profErr);
          }

          // Try fetching existing compliance via server API first (RLS safe)
          let compliance: any = null;
          try {
            const apiRes = await fetch(`/api/exhibitor/compliance?brand_id=${currentBrand.id}&email=${currentBrand.portal_email || userEmail}`);
            if (apiRes.ok) {
              const apiJson = await apiRes.json();
              if (apiJson.compliance) {
                compliance = apiJson.compliance;
              }
            }
          } catch (e) {
            console.warn('API compliance fetch failed, falling back to direct db:', e);
          }

          // Fallback direct DB fetch
          if (!compliance) {
            const { data } = await supabase
              .from('exhibitor_compliance')
              .select('*')
              .eq('brand_id', currentBrand.id)
              .maybeSingle();
            compliance = data;
          }
          
          if (compliance) {
            setSignedData(compliance);
            safeSetStorage(`vis_portal_compliance_${currentBrand.id}`, JSON.stringify(compliance));
            setRules({
              rule_booth: compliance.rule_booth,
              rule_conduct: compliance.rule_conduct,
              rule_liability: compliance.rule_liability,
              rule_exit: compliance.rule_exit,
              rule_ip: compliance.rule_ip,
              rule_return_inspection: compliance.rule_return_inspection || false,
            });
            setSpecialDeposit(compliance.rule_deposit_forfeiture || false);
            setSpecialDamage(compliance.rule_damage_compensation || false);
            setSpecialRefund(compliance.rule_refund_policy || false);
            setSignedName(compliance.signed_name || '');
            setSignerIdNumber(compliance.signer_id_number || '');
            setIsLegalRepresentative(compliance.is_legal_representative || false);
            setPrivacyConsent(compliance.privacy_consent || false);
            setPhysicalContractUrl(compliance.physical_contract_url || '');
            
            // Set scrolled states to true since it is already loaded/signed
            setScrolledDeposit(true);
            setScrolledDamage(true);
            setScrolledRefund(true);
          }
        }
      } catch (err) {
        console.error('Error loading compliance:', err);
      } finally {
        setLoading(false);
      }
    };

    loadCompliance();
  }, [parentBrand]);

  const toggleExpand = (section: string) => {
    setExpandedSections(prev => ({
      ...prev,
      [section]: !prev[section]
    }));
  };

  const handleCheckboxChange = (name: keyof typeof rules, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation(); // Prevent accordion from toggling when clicking the checkbox directly
    }
    if (signedData) return; // read-only if signed
    setRules(prev => ({ ...prev, [name]: !prev[name] }));
  };

  // Comprehensive "Agree All" that unlocks and agrees to all terms and guides user to signature
  const handleAgreeAll = () => {
    if (signedData) return;
    const allTrue = {
      rule_booth: true,
      rule_conduct: true,
      rule_liability: true,
      rule_exit: true,
      rule_ip: true,
      rule_return_inspection: true,
    };
    setRules(allTrue);
    setScrolledDeposit(true);
    setScrolledDamage(true);
    setScrolledRefund(true);
    setSpecialDeposit(true);
    setSpecialDamage(true);
    setSpecialRefund(true);
    setIsLegalRepresentative(true);
    setPrivacyConsent(true);
    setAgreeAllNotice(true);
    setAttemptedSubmit(false);
    setErrorMessage('');

    // Smoothly focus on legal name input
    setTimeout(() => {
      if (!signedName.trim() && nameInputRef.current) {
        nameInputRef.current.focus();
        nameInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 200);
  };

  const handleScroll = (type: 'deposit' | 'damage' | 'refund', e: React.UIEvent<HTMLDivElement>) => {
    if (signedData) return;
    const target = e.currentTarget;
    // Check if scrolled near bottom (within generous 40px buffer)
    if (target.scrollHeight - target.scrollTop <= target.clientHeight + 40) {
      if (type === 'deposit') {
        setScrolledDeposit(true);
      } else if (type === 'damage') {
        setScrolledDamage(true);
      } else if (type === 'refund') {
        setScrolledRefund(true);
      }
    }
  };

  const handlePhysicalContractUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !brand) return;

    setUploading(true);
    setErrorMessage('');

    try {
      // Images are auto-compressed; PDFs are size-checked (server body limit ~4.5MB)
      const prepared = await prepareFileUpload(file);
      setPhysicalContractUrl(prepared.dataUrl);
    } catch (err: any) {
      setErrorMessage(err?.message || '上傳過程中發生異常，請重新選擇檔案。');
    } finally {
      setUploading(false);
    }
  };

  // Validation states
  const allRulesChecked = Object.values(rules).every(Boolean);
  const specialClausesChecked = specialDeposit && specialDamage && specialRefund;
  const isNameValid = physicalContractUrl ? true : signedName.trim().length > 0;
  const isIdValid = (physicalContractUrl || isOverseas) ? true : signerIdNumber.trim().length > 0;
  const isRepValid = physicalContractUrl ? true : isLegalRepresentative;
  const isPrivacyValid = privacyConsent;

  const isFormComplete = physicalContractUrl 
    ? isPrivacyValid 
    : (allRulesChecked && specialClausesChecked && isNameValid && isIdValid && isRepValid && isPrivacyValid);

  const getMissingValidationItems = () => {
    if (physicalContractUrl) {
      const items: string[] = [];
      if (!isPrivacyValid) items.push('請勾選同意《隱私權政策與個資蒐集聲明》');
      return items;
    }
    const items: string[] = [];
    if (!allRulesChecked) {
      const uncheckedCount = Object.values(rules).filter(v => !v).length;
      items.push(`尚有 ${uncheckedCount} 項參展規範基本條款未確認同意 (可點擊上方「一鍵全數同意」)`);
    }
    if (!specialClausesChecked) {
      const missingSpecials: string[] = [];
      if (!specialDeposit) missingSpecials.push('特別條款 A (場地維護與保證金)');
      if (!specialDamage) missingSpecials.push('特別條款 B (古蹟場地毀損賠償)');
      if (!specialRefund) missingSpecials.push('特別條款 C (退費與展位取消規範)');
      items.push(`法律重大特別條款未全數勾選（缺少：${missingSpecials.join('、')}）`);
    }
    if (!isNameValid) items.push('請填寫授權簽署人法定姓名');
    if (!isIdValid) items.push('請填寫授權簽署人身分證字號（海外畫廊／品牌請勾選「海外畫廊／品牌」按鈕即可免填）');
    if (!isRepValid) items.push('請勾選確認為法定代理人或已取得充分授權');
    if (!isPrivacyValid) items.push('請勾選同意《隱私權政策與個資蒐集聲明》');
    return items;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || signedData) return;

    setAttemptedSubmit(true);

    if (!brand) {
      setErrorMessage('系統尚未讀取到品牌資料，請重新整理頁面或重新登入後台。');
      return;
    }

    const missing = getMissingValidationItems();
    if (missing.length > 0) {
      if (errorCardRef.current) {
        errorCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (!isNameValid && nameInputRef.current) {
        nameInputRef.current.focus();
        nameInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (!specialClausesChecked && specialClausesRef.current) {
        specialClausesRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    setSubmitting(true);
    setErrorMessage('');

    const payload = {
      brand_id: brand.id,
      portal_email: brand.portal_email || '',
      party_b_name: partyBName.trim() || undefined,
      rule_booth: rules.rule_booth,
      rule_conduct: rules.rule_conduct,
      rule_liability: rules.rule_liability,
      rule_exit: rules.rule_exit,
      rule_ip: rules.rule_ip,
      rule_return_inspection: rules.rule_return_inspection,
      specialDeposit,
      specialDamage,
      specialRefund,
      signedName: signedName.trim(),
      signerIdNumber: signerIdNumber.trim().toUpperCase(),
      isOverseas,
      isLegalRepresentative,
      privacyConsent,
      physicalContractUrl: physicalContractUrl || null,
    };

    try {
      // 1. Submit via server API handler for privileged upsert & FK auto-healing
      const res = await fetchWithTimeout('/api/exhibitor/compliance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const resJson = await safeJson(res);

      if (res.ok && resJson.success && resJson.compliance) {
        setSignedData(resJson.compliance);
        safeSetStorage(`vis_portal_compliance_${resJson.compliance.brand_id}`, JSON.stringify(resJson.compliance));
        if (brand.id !== resJson.compliance.brand_id) {
          const updatedBrand = { ...brand, id: resJson.compliance.brand_id };
          setBrand(updatedBrand);
          safeSetStorage('vis_portal_brand_data', JSON.stringify(updatedBrand));
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (!res.ok && resJson.error && res.status === 400) {
        setErrorMessage(resJson.error);
        if (errorCardRef.current) {
          errorCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return;
      }

      console.warn('API returned non-200, attempting client Supabase upsert fallback:', resJson);

      // 2. Direct Supabase Upsert Fallback
      const { data, error } = await supabase
        .from('exhibitor_compliance')
        .upsert({
          brand_id: brand.id,
          rule_booth: rules.rule_booth,
          rule_conduct: rules.rule_conduct,
          rule_liability: rules.rule_liability,
          rule_exit: rules.rule_exit,
          rule_ip: rules.rule_ip,
          rule_return_inspection: rules.rule_return_inspection,
          rule_deposit_forfeiture: specialDeposit,
          rule_damage_compensation: specialDamage,
          rule_refund_policy: specialRefund,
          signed_name: signedName.trim() || null,
          signer_id_number: signerIdNumber.trim().toUpperCase() || null,
          is_legal_representative: isLegalRepresentative,
          privacy_consent: privacyConsent,
          physical_contract_url: physicalContractUrl || null,
          signed_at: new Date().toISOString(),
        }, { onConflict: 'brand_id' })
        .select()
        .single();

      if (error) {
        setErrorMessage(`合約送出失敗: ${resJson?.error || error.message}`);
        if (errorCardRef.current) {
          errorCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } else {
        setSignedData(data);
        safeSetStorage(`vis_portal_compliance_${brand.id}`, JSON.stringify(data));
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err: any) {
      console.error('Submission exception:', err);
      setErrorMessage(`系統送出異常 (${err.message || '連線逾時'})，請檢查網路連線或稍後再試。`);
      if (errorCardRef.current) {
        errorCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-[#DFBA87]">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  const sections = [
    {
      id: 'rule_booth' as const,
      title: '一、保證金制度與展位設計規範 Deposit & Booth Design Regulations',
      summary: '規範參展保證金新台幣 20,000 元之維護設施宗旨、退款保障機制，以及展位搭建安全規範與基本場地限制。',
      content: (
        <div className="space-y-4 text-neutral-300 text-xs font-light leading-relaxed">
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              保證金制度與退款保障承諾
            </h4>
            <ul className="list-decimal pl-5 space-y-2 text-neutral-400">
              <li>
                <strong className="text-white">保證金宗旨與繳交：</strong>
                參展保證金主要是為了確保展場設施及場地於佈撤展期間受到妥善維護。申請單位須於提交申請表之同時，匯款繳交保證金新台幣 20,000 元整，並提供匯款證明，作為共同愛護文化資產及展場設備之誠信擔保。
              </li>
              <li>
                <strong className="text-white">未錄取單位之退款：</strong>
                經審查未獲錄取之單位，主辦單位將於公告錄取名單後之 <span className="text-[#DFBA87] font-semibold border-b border-[#DFBA87]/40 px-1">14</span> 個工作日內，將保證金無息全額退還至申請單位之原匯款帳戶。退款所產生之銀行跨行匯款手續費，將由退款金額中逕行扣除。
              </li>
              <li>
                <strong className="text-white">展後保證金全額退還：</strong>
                展覽結束並完成撤場後，經大會確認場地及設施完整還原、無損壞情形，即會全額無息退還保證金至原帳戶，請品牌夥伴完全放心！退款款項將於展覽圓滿結束撤場核驗後 7 至 14 個工作日內撥付。
              </li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              展位規範與限制 (備忘錄第四條)
            </h4>
            <ul className="list-disc pl-5 space-y-1.5 text-neutral-400">
              <li>參展品牌須依大會統一規劃進行展位搭設與陳列，不得擅自更改位置或超出大會提供之範圍。</li>
              <li>展位設計需符合安全規範（電力負載、防火材料等），並於進場前完成安全檢查。</li>
              <li>未經許可，禁止於展區內進行任何危險行為或擺放易燃、易爆、違禁品。</li>
            </ul>
          </div>
        </div>
      )
    },
    {
      id: 'rule_conduct' as const,
      title: '二、現場行為與環境維護守則 On-site Conduct & Environment Maintenance',
      summary: '規範現場人員動線、宣傳活動申報限制，以及環境整潔與撤展後場地復原基本義務。',
      content: (
        <div className="space-y-4 text-neutral-300 text-xs font-light leading-relaxed">
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              現場行為規範
            </h4>
            <ul className="list-disc pl-5 space-y-1 text-neutral-400">
              <li>參展品牌應遵守現場工作人員指示，保持展區整潔，並不得影響其他品牌或觀眾動線。</li>
              <li>展期內所有宣傳、活動與表演需事先向大會申請核可，避免影響展會整體氛圍。</li>
              <li>嚴禁從事與參展申請內容不符或違反公共秩序、善良風俗之行為。</li>
              <li>展位裝置及活動若違規造成任何損害，品牌方須負全額賠償責任。</li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              環境維護義務規範 (備忘錄第六條)
            </h4>
            <ul className="list-disc pl-5 space-y-1.5 text-neutral-400">
              <li>保持展位及其周邊環境整潔，不得任意丟棄垃圾、包材、飲食廢棄物或其他雜物。</li>
              <li>不得於非指定區域堆放物品、空箱、工具、包裝材料或私人用品。</li>
              <li>展期結束前，應自行清理展位內之所有物品、垃圾及廢棄物，不得遺留於現場。</li>
            </ul>
          </div>
        </div>
      )
    },
    {
      id: 'rule_liability' as const,
      title: '三、品牌責任、審核與展務管理權責 Brand Responsibility & Administration',
      summary: '定義大會付費對價範圍、一般通案展務管理界限，以及品牌審核權、智慧財產權等保障。',
      content: (
        <div className="space-y-4 text-[#DFBA87] text-xs font-light leading-relaxed">
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              品牌安全與損害責任
            </h4>
            <ul className="list-disc pl-5 space-y-1 text-neutral-400">
              <li>參展單位商品、物品保管與安全由參展品牌自行負責；若遺失或損壞，大會不負賠償責任。</li>
              <li>因參展品牌自身行為或違規所造成之任何損害（包括對場地、他人展位或觀眾），須由該品牌全權負責，並承擔修復或賠償費用。</li>
              <li>若因違反規範導致大會形象受損或遭第三方追究責任時，相關額外成本與損害概由品牌自行負責。</li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              合約對價與一般展務界限 (備忘錄第二、三、七條)
            </h4>
            <p className="text-neutral-400 mb-2">
              品牌方支付之所有對價僅限包含：(1) 經雙方協議之展位規格、(2) 參展四日（2027 年 1 月 6 日～1 月 9 日：含 1/6 18:00–21:00 貴賓預展暨開幕酒會，及 1/7 12:00–18:00、1/8 12:00–18:00、1/9 13:00–19:00 公眾開放）、(3) 進場場佈（2027 年 1 月 6 日日間 10:00–17:00）與撤展（2027 年 1 月 9 日 19:00 展覽結束後，依大會公告之撤場時段及動線辦理）、(4) 貴賓卡／數位貴賓邀請名額（視展位規格如簡章所示，或經雙方協議而定）、(5) 展商工作證 4 張（造物計畫展位為 1 張）。
            </p>
            <p className="text-neutral-400">
              除上述五項之外，大會所提供之展務管理（如動線維護、公關新聞稿發送、行政協助等）為通案性管理，大會得依現場營運情況調整，不屬付費對價，品牌方不得據此要求賠償。
            </p>
          </div>
        </div>
      )
    },
    {
      id: 'rule_exit' as const,
      title: '四、違規處置與合約效力 Demobilization & Termination Rules',
      summary: '規範大會對吵鬧、超界佈置、未授權活動之處置，重大違規之即時撤展終止條款，以及不得單方終止合約條款。',
      content: (
        <div className="space-y-4 text-neutral-300 text-xs font-light leading-relaxed">
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              違規行為之類型與處置 (備忘錄第八條)
            </h4>
            <ul className="list-disc pl-5 space-y-1 text-neutral-400">
              <li>若有超出展位範圍、未依規定處理垃圾、未經核可舉辦活動、製造噪音等違規情形，大會將先行勸告並給予合理改善期限。</li>
              <li>逾期未改善者，大會得進行必要處置（包括但不限於移除違規物品、限制部分活動），因此產生之費用由品牌方負擔。</li>
              <li>情節重大嚴重影響展會營運或公共安全者，大會得終止其參展資格並要求即刻撤展，已繳費用概不退還。</li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              合約效力與終止規範 (備忘錄第十條)
            </h4>
            <p className="text-neutral-400">
              本備忘錄自雙方簽署完成之日起生效，至展會結束且所有費用與保證金清算完畢之日止。除不可抗力或雙方書面同意外，任一方均不得單方終止本備忘錄。
            </p>
          </div>
        </div>
      )
    },
    {
      id: 'rule_ip' as const,
      title: '五、品牌原創性承諾、杜絕批發與智慧財產權規範 Originality Guarantee, Anti-Wholesale Policy & IP Rights',
      summary: '保證展品為獨立創作並絕無抄襲仿冒，大會嚴格婉拒任何常態性批發選品或非原創量產物，並載明送審一致性與侵權撤展罰則。',
      content: (
        <div className="space-y-4 text-neutral-300 text-xs font-light leading-relaxed">
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              品牌獨立創作與原創性承諾
            </h4>
            <p className="text-neutral-400">
              為確保整體展會之藝術質量、策展定位與高端藏家觀展體驗，參展品牌鄭重保證：所有現場展出、陳列與銷售之物件，均須為該品牌獨立研發、設計、製作之原創作品（或具備完整合法授權之原創設計合作項目）。大會嚴格婉拒任何常態性批發選品、市售採購品、非原創之商業量產物件（Wholesale Goods & Generic Mass Products）或未經實質原創設計之貼牌代工品展出。為維護觀展體驗與品牌定位，敬請確保展品之原創性，大會全面謝絕非原創之批發性商業量產物。
            </p>
          </div>
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              送審提案之一致性義務
            </h4>
            <p className="text-neutral-400">
              現場展出商品之美學風格、原創工藝與品類定位，必須與乙方原向大會策展委員會遞交並獲審查核准之申請內容（含作品圖錄與提案備忘）實質相符。未經大會策展委員會事先書面核准，乙方不得於展位現場擅自夾帶、陳列或推銷與原審提案不符之次級品、商業批發品、外部採購雜物或非原創選物。
            </p>
          </div>
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              抄襲仿冒認定、即刻撤展與違約罰則
            </h4>
            <ul className="list-disc pl-5 space-y-1 text-neutral-400">
              <li>參展品牌保證展品絕無侵害他人著作權、專利權、商標權、營業秘密、外觀設計或其他智慧財產權之情事。</li>
              <li>展會期間若有展品經第三方具名舉證侵權、原作者抗議，或經大會策展委員會認定涉有重大抄襲、仿冒或顯係商業批發採購者，大會得要求品牌於 2 小時內提出原創設計歷程證明、專利商標證書或合法授權文件。</li>
              <li>若品牌無法於時限內提供充分證明，或經大會審定確屬抄襲、非原創批發品者，大會得立即要求該物件下架並封存撤除；情節重大或拒不配合者，大會得逕行終止其參展資格、要求即刻撤出展位，且已繳納之參展費用與保證金全數不予退還，轉作違約賠償金，乙方絕無異議。</li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              商譽損害責任與消費者爭議承擔
            </h4>
            <ul className="list-disc pl-5 space-y-1 text-neutral-400">
              <li>參展品牌若因抄襲、仿冒、展出非原創批發品或智慧財產權爭議，致使大會、展會品牌形象、公信力或現場其他參展單位之權益遭受損害者，品牌方須無條件承擔全部民刑事法律責任（包含但不限於第三方索賠、訴訟費、專業律師費），並應全額賠償大會因此所遭受之直接損害、公關修復支出與商譽損失。</li>
              <li>參展單位對其現場展出及交易之展品負有絕對之物之瑕疵擔保、品質保證與真實性責任。如發生任何消費者退換貨爭議、產地不實、材質標示不符或原創真實性爭端，概由品牌方自負全責妥善處理解決，與主辦單位無涉。</li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              展務宣傳與影像合理授權
            </h4>
            <p className="text-neutral-400">
              品牌方同意授權大會於展會宣傳、紀錄、報導、官方網站、專刊出版之目的範圍內，非專屬、無償使用其品牌名稱、商標 Logo 及現場展品照片與影音紀錄。
            </p>
          </div>
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              準據法與合意管轄法院
            </h4>
            <p className="text-neutral-400">
              本合約之成立、效力、解釋、履行及權利義務關係均以<strong className="text-white">中華民國法律</strong>為準據法。因合約所生爭議應先本於誠信原則協商，協商不成時，雙方合意以<strong className="text-[#DFBA87]">臺灣臺北地方法院</strong>為第一審管轄法院。
            </p>
          </div>
        </div>
      )
    },
    {
      id: 'rule_return_inspection' as const,
      title: '六、展位點交與損害賠償規範 Return & Damage Compensation Regulations',
      summary: '規範展會結束後標準展台與硬體設備之點交、恢復原狀要求，以及受污損破壞時之損害賠償與保證金扣抵機制。',
      content: (
        <div className="space-y-4 text-neutral-300 text-xs font-light leading-relaxed">
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              展位點交與無損歸還
            </h4>
            <p className="text-neutral-400">
              大會所提供之標準展台、展架、照明設備及附屬硬體，均屬於完整場復之規範範圍。展會結束後，參展單位必須於大會明訂之撤場時限內，將展位及所有大會提供之硬體設施清潔、無損並「恢復原狀」，交由大會營運團隊進行現場點交。
            </p>
          </div>
          <div>
            <h4 className="font-semibold text-white mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-3.5 bg-[#DFBA87] rounded-full inline-block"></span>
              損害賠償與保證金扣抵
            </h4>
            <p className="text-neutral-400">
              若經撤場點交確認，大會提供之展台或硬體設備有受污、破損、擅自變更結構、遺失，或因未妥善防護導致古蹟場域受損之情事，主辦單位有權要求參展單位「照價賠償」或全額支付修繕整新費用。該筆賠償款項將逕自參展保證金中扣抵；若保證金餘額不足以支付實際損害賠償總額，主辦單位將另行開立請款單據追償差額，參展單位絕無異議。
            </p>
          </div>
        </div>
      )
    }
  ];

  const missingItems = getMissingValidationItems();

  return (
    <div className="max-w-4xl mx-auto space-y-8 font-sans text-white pb-16">
      
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1c1917] to-[#0c0a09] border border-white/10 p-6 md:p-8">
        <div className="absolute top-0 right-0 w-64 h-64 bg-[#C9A96E]/5 rounded-full blur-3xl -mr-20 -mt-20"></div>
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#C9A96E]/10 border border-[#C9A96E]/20 text-xs text-[#DFBA87] uppercase tracking-wider font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" /> 2027 VIS Contemporary Culture
            </div>
            <h1 className="text-2xl md:text-3xl font-serif text-white tracking-wide">
              模組 B — 參展規範備忘錄暨行為守則簽署
            </h1>
            <p className="text-xs text-neutral-400 max-w-xl font-light leading-relaxed">
              為維護國家二級古蹟安全、整體展會美學品質及保障各參展品牌權益，請詳細閱讀參展備忘錄規範，並於下方完成線上法人或授權代表簽章。
            </p>
          </div>
          <div className="flex-shrink-0 flex items-center gap-3">
            <div className="text-right hidden md:block">
              <span className="block text-[10px] text-neutral-500 uppercase tracking-widest font-mono">Current Status</span>
              <span className={`text-xs font-semibold ${signedData ? 'text-emerald-400' : 'text-amber-400'}`}>
                {signedData ? '● 已完成備忘錄簽署 Completed' : '○ 待簽署合約 Pending'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {signedData ? (
        /* Signed Locked State Card */
        <motion.div 
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden bg-emerald-500/[0.04] border border-emerald-500/30 rounded-2xl p-6 md:p-8 space-y-6"
        >
          <div className="absolute -right-10 -bottom-10 w-48 h-48 bg-emerald-500/5 rounded-full blur-3xl"></div>
          
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 flex-shrink-0 shadow-lg shadow-emerald-500/10">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-medium text-white tracking-wide flex items-center gap-2">
                  <span>{signedData.physical_contract_url ? '實體備忘錄合約用印檔案已提交存查' : '大會參展規範備忘錄電子簽署已完成'}</span>
                  <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded font-mono">
                    正式締約生效
                  </span>
                </h2>
                <p className="text-xs text-neutral-400 font-light max-w-xl leading-relaxed">
                  貴品牌已成功簽署參展規範備忘錄。此線上合約具有正式之法律拘束力。如有任何展務疑問，請透過大會官方群組與您的專屬專員聯絡。
                </p>
              </div>
            </div>
            <a
              href="/2027_VIS_Contemporary_Culture_參展規範備忘錄.pdf"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-[11px] text-[#DFBA87] hover:text-white border border-[#C9A96E]/30 hover:border-[#C9A96E] rounded-lg px-3.5 py-2 bg-[#C9A96E]/5 hover:bg-[#C9A96E]/20 transition-all font-medium whitespace-nowrap self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" /> 下載完整合約 (PDF)
            </a>
          </div>

          <div className="grid md:grid-cols-3 gap-4 bg-white/[0.02] border border-white/5 rounded-xl p-5 text-xs font-mono">
            <div>
              <span className="text-neutral-500 block text-[9px] uppercase tracking-wider mb-1">簽署品牌／乙方 Brand & Party B</span>
              <span translate="no" className="notranslate text-white font-medium">
                {partyBName || formatPartyBDisplay(brand)}
              </span>
            </div>
            <div>
              <span className="text-neutral-500 block text-[9px] uppercase tracking-wider mb-1">
                {signedData.physical_contract_url ? '合約類型 / 下載' : '授權簽署人 Signatory'}
              </span>
              <span translate="no" className="notranslate text-white font-medium flex items-center gap-1.5">
                {signedData.physical_contract_url ? (
                  <a href={signedData.physical_contract_url} target="_blank" rel="noopener noreferrer" className="text-[#DFBA87] hover:underline flex items-center gap-1">
                    <FileCheck className="w-3.5 h-3.5" /> 實體用印合約檔案
                  </a>
                ) : (
                  <>
                    <Signature className="w-3.5 h-3.5 text-[#DFBA87] inline" /> {signedData.signed_name}
                  </>
                )}
              </span>
            </div>
            <div>
              <span className="text-neutral-500 block text-[9px] uppercase tracking-wider mb-1">簽署時間 Timestamp</span>
              <span className="text-[#DFBA87] font-medium">
                {new Date(signedData.signed_at).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })} (CST)
              </span>
            </div>

            {!signedData.physical_contract_url && (
              <>
                <div>
                  <span className="text-neutral-500 block text-[9px] uppercase tracking-wider mb-1">
                    {isOverseas || !signedData.signer_id_number
                      ? '護照／身分核實 ID / Passport'
                      : '身分證字號 ID Number'}
                  </span>
                  <span className="text-white font-medium">
                    {signedData.signer_id_number 
                      ? `${signedData.signer_id_number.slice(0, 3)}*****${signedData.signer_id_number.slice(-2)}` 
                      : '🌐 海外畫廊／品牌（免填個人身分證字號）'}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-500 block text-[9px] uppercase tracking-wider mb-1">簽署人身分 Status</span>
                  <span className="text-white font-medium">
                    {signedData.is_legal_representative ? '✓ 法定代理人 / 充分授權代表' : '一般代表'}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-500 block text-[9px] uppercase tracking-wider mb-1">特別重大條款 Special Clauses</span>
                  <span className="text-emerald-400 font-medium">✓ 已同意重大條款 (A, B & C)</span>
                </div>
              </>
            )}
          </div>
        </motion.div>
      ) : (
        /* Unsigned Signature Form */
        <div className="space-y-6">
          
          {/* Quick Action bar to Agree all */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 md:p-5 rounded-xl bg-gradient-to-r from-[#DFBA87]/10 via-[#C9A96E]/5 to-transparent border border-[#DFBA87]/25 shadow-lg shadow-black/20">
            <div className="flex items-start gap-3">
              <CheckSquare className="w-5 h-5 text-[#DFBA87] flex-shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <span className="text-xs text-white font-medium block">一鍵全數同意條款 (推薦快速簽署流程)</span>
                <span className="text-[11px] text-neutral-400 font-light block">
                  {isOverseas
                    ? '點擊右側按鈕即可一鍵勾選所有條款，接著只需確認下方【簽署人法定姓名】即可快速送出（海外畫廊／品牌免填個人身分證字號，護照號碼為選填）。'
                    : '點擊右側按鈕即可一鍵勾選所有基本規範與特別重大條款，接著直接填寫簽署人姓名及身分證（海外品牌可勾選海外模式免填身分證）即可快速送出。'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleAgreeAll}
              className="px-4 py-2 rounded-lg bg-[#C9A96E] hover:bg-[#B39359] text-white text-xs transition-all cursor-pointer font-semibold uppercase tracking-wider whitespace-nowrap shadow-md shadow-[#C9A96E]/20 flex items-center gap-1.5"
            >
              <Check className="w-4 h-4 stroke-[2.5px]" /> 一鍵全數同意條款 Agree All
            </button>
          </div>

          {agreeAllNotice && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-400 stroke-[3px]" />
                <span>
                  {isOverseas
                    ? '已全數勾選所有合約規範與特別重大條款！請在下方確認【簽署人法定姓名】即可直接送出（海外模式護照號碼為選填）。'
                    : '已全數勾選所有合約規範與特別重大條款！請在下方填寫【簽署人法定姓名】與【身分證字號】（海外品牌可勾選下方海外模式免填）即可直接送出。'}
                </span>
              </div>
              <button 
                type="button" 
                onClick={() => setAgreeAllNotice(false)}
                className="text-emerald-400 hover:text-white text-[11px] underline"
              >
                我知道了
              </button>
            </motion.div>
          )}

          {/* Standard five clauses */}
          <div className="space-y-4">
            {sections.map((sec) => {
              const isExpanded = expandedSections[sec.id];
              const isChecked = rules[sec.id];
              const isMissing = attemptedSubmit && !isChecked;

              return (
                <div 
                  key={sec.id}
                  className={`border rounded-xl transition-all duration-300 overflow-hidden ${
                    isChecked 
                      ? 'bg-white/[0.03] border-[#C9A96E]/30 shadow-lg shadow-black/10' 
                      : isMissing
                      ? 'bg-rose-500/[0.03] border-rose-500/40 ring-1 ring-rose-500/20'
                      : 'bg-white/[0.01] border-white/5 hover:border-white/10'
                  }`}
                >
                  {/* Header */}
                  <div 
                    onClick={() => toggleExpand(sec.id)}
                    className="flex items-center justify-between p-4 md:p-5 cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-4 flex-1 pr-4">
                      {/* Checkbox Container */}
                      <div 
                        onClick={(e) => handleCheckboxChange(sec.id, e)}
                        className={`w-5 h-5 rounded border flex items-center justify-center transition-all flex-shrink-0 ${
                          isChecked 
                            ? 'bg-[#C9A96E] border-[#C9A96E] text-white' 
                            : isMissing
                            ? 'border-rose-500 bg-rose-500/10 text-rose-400'
                            : 'border-white/20 hover:border-[#C9A96E]/50'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                      </div>
                      
                      <div className="space-y-1">
                        <h3 className={`text-xs md:text-sm font-medium tracking-wide transition-colors ${isChecked ? 'text-[#DFBA87]' : isMissing ? 'text-rose-300' : 'text-neutral-200'}`}>
                          {sec.title}
                        </h3>
                        <p className="text-[11px] text-neutral-500 font-light truncate max-w-[280px] sm:max-w-xl md:max-w-2xl">
                          {sec.summary}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className={`text-[10px] uppercase font-mono px-2 py-0.5 rounded ${
                        isChecked 
                          ? 'bg-emerald-500/10 text-emerald-400' 
                          : isMissing
                          ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                          : 'bg-neutral-800 text-neutral-400'
                      }`}>
                        {isChecked ? 'Accepted' : isMissing ? 'Required' : 'Unchecked'}
                      </span>
                      <ChevronDown className={`w-4 h-4 text-neutral-500 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`} />
                    </div>
                  </div>

                  {/* Body Content */}
                  <AnimatePresence initial={false}>
                    {isExpanded && (
                      <motion.div
                        initial={{ height: 0 }}
                        animate={{ height: 'auto' }}
                        exit={{ height: 0 }}
                        transition={{ duration: 0.25, ease: 'easeInOut' }}
                        className="overflow-hidden"
                      >
                        <div className="px-5 pb-5 pt-1 border-t border-white/5 bg-black/[0.15]">
                          {sec.content}
                          
                          <div className="mt-4 flex justify-end">
                            <button
                              type="button"
                              onClick={(e) => handleCheckboxChange(sec.id)}
                              className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-[11px] font-medium tracking-wider uppercase transition-all cursor-pointer ${
                                isChecked 
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                  : 'bg-white/5 text-white hover:bg-[#C9A96E]/20 hover:text-[#DFBA87] border border-white/10 hover:border-[#C9A96E]/30'
                              }`}
                            >
                              {isChecked ? (
                                <>
                                  <Check className="w-3.5 h-3.5" /> 已確認此項目 Agreed
                                </>
                              ) : (
                                <>
                                  確認同意此項 Agree Section
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          {/* Special Clauses block */}
          <div ref={specialClausesRef} className="bg-[#110f0e] border border-rose-500/20 rounded-xl p-5 md:p-6 space-y-6 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-rose-500/[0.03] rounded-full blur-2xl"></div>
            
            <div className="space-y-1">
              <h3 className="text-sm font-semibold tracking-wider text-rose-400 uppercase flex items-center gap-2">
                <AlertCircle className="w-4.5 h-4.5 text-rose-400" /> 法律重大特別條款 (強制閱讀確認)
              </h3>
              <p className="text-[11px] text-neutral-400 leading-relaxed font-light">
                依法律實務與古蹟展場風險合規性，以下三項條款涉及重大權益。請詳閱文字說明並個別勾選同意。
              </p>
            </div>
            
            {/* Special Clause A: Facility Care & Deposit Refund */}
            <div className={`space-y-2.5 p-3.5 rounded-lg transition-all ${attemptedSubmit && !specialDeposit ? 'bg-rose-500/[0.04] border border-rose-500/30' : ''}`}>
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                <span className="text-xs font-semibold text-neutral-200">特別條款 A：場地設施維護與保證金規範 Facility Care & Deposit Terms</span>
                <button
                  type="button"
                  onClick={() => {
                    setScrolledDeposit(true);
                    setSpecialDeposit(true);
                  }}
                  className={`text-[10px] px-2.5 py-1 rounded font-mono transition-all cursor-pointer self-start sm:self-auto ${
                    specialDeposit 
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25' 
                      : 'bg-white/10 hover:bg-[#C9A96E]/20 text-neutral-300 hover:text-white border border-white/10'
                  }`}
                >
                  {specialDeposit ? '✓ 已確認同意 Agreed' : (scrolledDeposit ? '點擊勾選同意 Agree' : '點擊快速閱畢並同意')}
                </button>
              </div>
              <div 
                ref={depositRef}
                onScroll={(e) => handleScroll('deposit', e)}
                className="max-h-36 overflow-y-auto bg-black/40 border border-white/5 rounded-lg p-3.5 text-xs text-neutral-400 font-light leading-relaxed space-y-2 custom-scrollbar"
              >
                <p className="text-[#DFBA87] font-semibold">安心承諾：參展保證金主要是為了確保展場設施及場地於佈撤展期間受到妥善維護。展覽結束並完成撤場後，經大會確認場地及設施完整還原、無損壞情形，即會全額退還保證金，可以放心！</p>
                <p>1. <strong>設施完整還原與全額退款：</strong>大會活動結束撤展時，參展品牌應依規定完成撤場並將展位空間恢復原狀。經大會點交確認場地及設施完整還原、無留置廢棄物或損壞情形，大會即全額無息退還保證金新台幣 20,000 元整至原匯款帳戶。</p>
                <p>2. <strong>設施維護與損害修復抵扣：</strong>若撤場點交時發現展位設施有未復原之殘膠、污漬、垃圾遺留或設施受損，大會將先行通知品牌改善；若需由大會委託專業團隊進行清潔或古蹟修復，所需費用將自保證金中核實扣抵，餘額仍全數退還。如評選通過公告後無故放棄參展資格導致大會空攤損失，保證金將作為展位重組與行政處置補償手續費。</p>
              </div>
              <div className="flex items-center gap-3 pt-1">
                <div 
                  onClick={() => {
                    setScrolledDeposit(true);
                    setSpecialDeposit(!specialDeposit);
                  }}
                  className={`w-5 h-5 rounded border flex items-center justify-center flex-shrink-0 transition-all cursor-pointer ${
                    specialDeposit 
                      ? 'bg-rose-500/80 border-rose-500 text-white' 
                      : attemptedSubmit && !specialDeposit
                      ? 'border-rose-500 bg-rose-500/20'
                      : 'border-white/20 hover:border-rose-500/50'
                  }`}
                >
                  {specialDeposit && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                </div>
                <label 
                  onClick={() => {
                    setScrolledDeposit(true);
                    setSpecialDeposit(!specialDeposit);
                  }}
                  className={`text-xs select-none cursor-pointer ${attemptedSubmit && !specialDeposit ? 'text-rose-300 font-medium' : 'text-neutral-300'}`}
                >
                  本人已詳閱並同意「特別條款 A：場地設施維護與保證金規範」 *
                </label>
              </div>
            </div>

            {/* Special Clause B: Historic site damage */}
            <div className={`space-y-2.5 p-3.5 rounded-lg transition-all ${attemptedSubmit && !specialDamage ? 'bg-rose-500/[0.04] border border-rose-500/30' : ''}`}>
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                <span className="text-xs font-semibold text-neutral-200">特別條款 B：古蹟場地毀損賠償 Historical Site Damage Compensation</span>
                <button
                  type="button"
                  onClick={() => {
                    setScrolledDamage(true);
                    setSpecialDamage(true);
                  }}
                  className={`text-[10px] px-2.5 py-1 rounded font-mono transition-all cursor-pointer self-start sm:self-auto ${
                    specialDamage 
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25' 
                      : 'bg-white/10 hover:bg-[#C9A96E]/20 text-neutral-300 hover:text-white border border-white/10'
                  }`}
                >
                  {specialDamage ? '✓ 已確認同意 Agreed' : (scrolledDamage ? '點擊勾選同意 Agree' : '點擊快速閱畢並同意')}
                </button>
              </div>
              <div 
                ref={damageRef}
                onScroll={(e) => handleScroll('damage', e)}
                className="max-h-36 overflow-y-auto bg-black/40 border border-white/5 rounded-lg p-3.5 text-xs text-neutral-400 font-light leading-relaxed space-y-2 custom-scrollbar"
              >
                <p className="text-[#DFBA87] font-semibold">重要提示：本展會於國定古蹟歷史建築舉辦，場地保護責任極為嚴苛。</p>
                <p>1. <strong>古蹟禁止釘掛：</strong>由於本屆大展之展場（臺北市中山堂 光復廳 Taipei Zhongshan Hall，臺北市中正區延平南路 98 號）屬國定古蹟歷史建築場地，禁止於古蹟本體牆面、樑柱、地面、窗框進行任何釘掛、鑽孔、噴漆、油漆或破壞性黏貼。若需加掛燈具或佈置線材，僅能使用既有掛點與大會指定之防護材料。</p>
                <p>2. <strong>毀損修復與法律責任：</strong>若品牌方或其委託之搭設廠商在裝修、展出、撤展期間，因任何行為造成古蹟本體、場地歷史建構物或設施損害，品牌方須無條件負擔全額專業古蹟修復、清理及大會因此遭受之損害賠償費用，並承擔相關文化資產保護法之法律責任。</p>
              </div>
              <div className="flex items-center gap-3 pt-1">
                <div 
                  onClick={() => {
                    setScrolledDamage(true);
                    setSpecialDamage(!specialDamage);
                  }}
                  className={`w-5 h-5 rounded border flex items-center justify-center flex-shrink-0 transition-all cursor-pointer ${
                    specialDamage 
                      ? 'bg-rose-500/80 border-rose-500 text-white' 
                      : attemptedSubmit && !specialDamage
                      ? 'border-rose-500 bg-rose-500/20'
                      : 'border-white/20 hover:border-rose-500/50'
                  }`}
                >
                  {specialDamage && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                </div>
                <label 
                  onClick={() => {
                    setScrolledDamage(true);
                    setSpecialDamage(!specialDamage);
                  }}
                  className={`text-xs select-none cursor-pointer ${attemptedSubmit && !specialDamage ? 'text-rose-300 font-medium' : 'text-neutral-300'}`}
                >
                  本人已詳閱並同意「特別條款 B：古蹟場地毀損賠償」 *
                </label>
              </div>
            </div>

            {/* Special Clause C: Refund and cancellation policy */}
            <div className={`space-y-2.5 p-3.5 rounded-lg transition-all ${attemptedSubmit && !specialRefund ? 'bg-rose-500/[0.04] border border-rose-500/30' : ''}`}>
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                <span className="text-xs font-semibold text-neutral-200">特別條款 C：參展費退費與展位取消規範 Refund & Cancellation Policy</span>
                <button
                  type="button"
                  onClick={() => {
                    setScrolledRefund(true);
                    setSpecialRefund(true);
                  }}
                  className={`text-[10px] px-2.5 py-1 rounded font-mono transition-all cursor-pointer self-start sm:self-auto ${
                    specialRefund 
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25' 
                      : 'bg-white/10 hover:bg-[#C9A96E]/20 text-neutral-300 hover:text-white border border-white/10'
                  }`}
                >
                  {specialRefund ? '✓ 已確認同意 Agreed' : (scrolledRefund ? '點擊勾選同意 Agree' : '點擊快速閱畢並同意')}
                </button>
              </div>
              <div 
                ref={refundRef}
                onScroll={(e) => handleScroll('refund', e)}
                className="max-h-36 overflow-y-auto bg-black/40 border border-white/5 rounded-lg p-3.5 text-xs text-neutral-400 font-light leading-relaxed space-y-3 custom-scrollbar"
              >
                <p className="text-[#DFBA87] font-semibold">重要提示：本條款涉及參展費退費比例與展位取消規範，請務必詳閱。</p>
                <div>
                  <p className="font-semibold text-white">一、 退出通知之法定要件</p>
                  <p className="pl-3">參展單位若因故主動要求退出本展會，必須以「書面形式（限雙方確認收訖之電子郵件或實體存證信函）」正式通知主辦單位。退款手續與級距之計算基準，概以主辦單位實際接收該書面通知之日期為準，未經雙方明文確認之口頭或通訊軟體告知皆不具效力。</p>
                </div>
                <div>
                  <p className="font-semibold text-white">二、 參展費退費級距與損害賠償預定</p>
                  <p className="pl-3">考量大會整體策展品質、二級古蹟場域之特殊規範及行銷資源之排他性，參展費退費標準依據退出時間點計算如下：</p>
                  <ul className="list-disc pl-8 space-y-1 mt-1 text-neutral-300">
                    <li>於正式開展日 120 天（含）前提出者： 退還已繳納參展費之 70%。</li>
                    <li>於正式開展日 89 天至 60 天前提出者： 退還已繳納參展費之 30%。</li>
                    <li>於正式開展日 59 天內（含）提出者： 鑒於展會之整體行銷公關宣傳、場地硬體規劃、公共安全安檢申報及行政管理資源均已全數投入。為彌補主辦單位之沉沒成本與營運損害，所繳交之參展費全數不予退還，轉作懲罰性違約金與損害賠償預定額。</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold text-white">三、 展位重分配與權益保全</p>
                  <p className="pl-3">若參展單位確認退出或因違規遭取消資格，主辦單位即刻收回該展位之使用權，並絕對保留該空間之重新分配、變更用途或遞補招商之權利。原參展單位不得對該展位之後續使用方式提出任何異議，亦不得以主辦單位已將展位另行轉售為由，主張扣抵或要求返還違約金。</p>
                </div>
              </div>
              <div className="flex items-center gap-3 pt-1">
                <div 
                  onClick={() => {
                    setScrolledRefund(true);
                    setSpecialRefund(!specialRefund);
                  }}
                  className={`w-5 h-5 rounded border flex items-center justify-center flex-shrink-0 transition-all cursor-pointer ${
                    specialRefund 
                      ? 'bg-rose-500/80 border-rose-500 text-white' 
                      : attemptedSubmit && !specialRefund
                      ? 'border-rose-500 bg-rose-500/20'
                      : 'border-white/20 hover:border-rose-500/50'
                  }`}
                >
                  {specialRefund && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                </div>
                <label 
                  onClick={() => {
                    setScrolledRefund(true);
                    setSpecialRefund(!specialRefund);
                  }}
                  className={`text-xs select-none cursor-pointer ${attemptedSubmit && !specialRefund ? 'text-rose-300 font-medium' : 'text-neutral-300'}`}
                >
                  本人已詳閱並同意「特別條款 C：參展費退費與展位取消規範」 *
                </label>
              </div>
            </div>

          </div>

          {/* Combined Memorandum Signature Section */}
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="bg-[#110f0e] border border-white/5 rounded-xl p-6 md:p-8 space-y-6 relative overflow-hidden">
              <div className="absolute top-0 left-0 w-1.5 h-full bg-[#C9A96E]"></div>
              
              <div className="space-y-2">
                <h3 className="text-sm font-semibold tracking-wider text-[#DFBA87] uppercase flex items-center gap-2">
                  <FileText className="w-4.5 h-4.5" /> 2027 VIS Contemporary Culture 參展規範備忘錄立約人
                </h3>
                <p className="text-xs text-neutral-400 font-light leading-relaxed">
                  本備忘錄由以下立約雙方共同遵守。簽署人填寫法定姓名與身分證字號並點擊送出，即代表品牌法人完成本電子合約備忘錄之正式簽字。
                </p>
              </div>

              {/* Contracting Parties & Schedule dynamic preview */}
              <div className="grid md:grid-cols-2 gap-4 bg-white/[0.02] border border-white/5 rounded-lg p-4 text-xs">
                <div className="space-y-1">
                  <span className="text-neutral-500 block text-[9px] uppercase tracking-wider">甲方 (主辦單位) Party A</span>
                  <span className="text-white font-medium">2027 VIS Contemporary Culture 主辦單位</span>
                </div>
                <div className="space-y-1">
                  <span className="text-neutral-500 block text-[9px] uppercase tracking-wider">乙方 (參展品牌／立約公司名稱 — 可直接修改確認) Party B</span>
                  <input
                    type="text"
                    translate="no"
                    value={partyBName}
                    onChange={(e) => setPartyBName(e.target.value)}
                    placeholder="請輸入立約公司／參展品牌正式名稱"
                    className="notranslate w-full bg-black/40 border border-[#DFBA87]/40 focus:border-[#DFBA87] rounded px-2.5 py-1.5 text-xs font-medium text-amber-200 outline-none transition-colors"
                  />
                </div>
                <div className="space-y-1 pt-2 border-t border-white/5">
                  <span className="text-neutral-500 block text-[9px] uppercase tracking-wider">展覽期間 Exhibition Dates</span>
                  <span className="text-neutral-200 font-light">2027 年 1 月 6 日（三）– 1 月 9 日（六）</span>
                  <span className="text-[10px] text-neutral-400 block font-light">
                    貴賓預展＆開幕酒會：1/6 18:00–21:00 ｜ 公眾開放：1/7–1/8 12:00–18:00、1/9 13:00–19:00
                  </span>
                </div>
                <div className="space-y-1 pt-2 border-t border-white/5">
                  <span className="text-neutral-500 block text-[9px] uppercase tracking-wider">展覽地點 Exhibition Venue</span>
                  <span className="text-neutral-200 font-light">臺北市中山堂 光復廳 Taipei Zhongshan Hall</span>
                  <span className="text-[10px] text-neutral-400 block font-light">
                    臺北市中正區延平南路 98 號（1/6 日間場佈、1/9 19:00 後撤展）
                  </span>
                </div>
              </div>

              {/* Physical Contract Alternative Section */}
              <div className="bg-white/[0.02] border border-dashed border-white/10 rounded-xl p-4 md:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div className="space-y-1">
                    <h4 className="text-xs font-semibold text-neutral-200 flex items-center gap-1.5">
                      <FileCheck className="w-4 h-4 text-[#DFBA87]" /> 實體用印合約替代方案 (非必要)
                    </h4>
                    <p className="text-[10px] text-neutral-400 leading-normal">
                      若您不便使用線上電子簽章，可下載實體備忘錄，蓋公司大小章與簽署後，上傳掃描檔（PDF或圖片）存查。
                    </p>
                  </div>
                  <a 
                    href="/2027_VIS_Contemporary_Culture_參展規範備忘錄.pdf"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-[11px] text-[#DFBA87] hover:text-white border border-[#C9A96E]/30 hover:border-[#C9A96E] rounded px-3 py-1.5 bg-[#C9A96E]/5 hover:bg-[#C9A96E]/20 transition-all font-medium whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" /> 下載完整合約
                  </a>
                </div>

                {physicalContractUrl ? (
                  <div className="flex items-center justify-between bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-3 text-xs">
                    <div className="flex items-center gap-2 text-emerald-400">
                      <Check className="w-4 h-4 stroke-[3px]" />
                      <span>已成功上傳實體用印掃描檔</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-[11px]">
                      <a href={physicalContractUrl} target="_blank" rel="noopener noreferrer" className="text-[#DFBA87] hover:underline">
                        [ 預覽已上傳檔案 ]
                      </a>
                      <button 
                        type="button" 
                        onClick={() => setPhysicalContractUrl('')}
                        className="text-neutral-500 hover:text-rose-400"
                      >
                        清除重新上傳
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="relative border border-dashed border-white/10 hover:border-[#C9A96E]/30 rounded-lg p-5 transition-colors bg-black/20 flex flex-col items-center justify-center text-center">
                    <input 
                      type="file" 
                      accept="image/*,application/pdf"
                      onChange={handlePhysicalContractUpload}
                      disabled={uploading}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                    {uploading ? (
                      <div className="flex flex-col items-center gap-1.5 text-xs text-neutral-400">
                        <Loader2 className="w-6 h-6 animate-spin text-[#DFBA87]" />
                        <span>檔案上傳中...</span>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <Upload className="w-6 h-6 text-[#C9A96E]/70 mx-auto mb-1" />
                        <p className="text-xs text-neutral-300">拖曳實體合約用印掃描檔至此，或點擊選擇檔案</p>
                        <p className="text-[10px] text-neutral-500">支援 PDF、JPG、PNG，限制檔案大小在 2MB 以內</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Online Signature inputs (Disabled if physical contract is uploaded) */}
              <div className={`space-y-5 transition-opacity ${physicalContractUrl ? 'opacity-40 pointer-events-none' : ''}`}>
                {/* Overseas Gallery / Brand Privacy-Friendly Toggle */}
                <div
                  onClick={() => {
                    if (!physicalContractUrl) {
                      setIsOverseas(!isOverseas);
                    }
                  }}
                  role="checkbox"
                  aria-checked={isOverseas}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (!physicalContractUrl && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      setIsOverseas(!isOverseas);
                    }
                  }}
                  className={`p-4 rounded-xl border transition-all cursor-pointer flex items-start gap-3 select-none ${
                    isOverseas
                      ? 'bg-[#DFBA87]/15 border-[#DFBA87]/60 shadow-md shadow-[#DFBA87]/10'
                      : 'bg-white/[0.03] border-white/10 hover:border-[#DFBA87]/40'
                  }`}
                >
                  <div
                    className={`w-5 h-5 mt-0.5 rounded border flex items-center justify-center flex-shrink-0 transition-all ${
                      isOverseas
                        ? 'bg-[#DFBA87] border-[#DFBA87] text-[#14120E]'
                        : 'border-white/30 bg-black/40'
                    }`}
                  >
                    {isOverseas && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                  </div>
                  <div className="space-y-1 text-xs leading-relaxed">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-white">
                      <Globe className="w-3.5 h-3.5 text-[#DFBA87] flex-shrink-0" />
                      <span>我方為海外畫廊／海外品牌（International Gallery / Overseas Brand）</span>
                      {isOverseas && (
                        <span className="text-[10px] bg-[#DFBA87]/20 text-[#DFBA87] border border-[#DFBA87]/40 px-2 py-0.5 rounded font-mono">
                          免填個人身分證字號
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-300 font-light">
                      勾選後<strong>無須提供個人身分證字號</strong>；下方護照號碼改為<strong>「選填（可留空）」</strong>，僅需填寫簽署人姓名即可完成具正式效力之線上簽署。
                    </p>
                    <p className="text-[10.5px] text-neutral-400 font-light">
                      For overseas galleries &amp; brands: Personal National ID is NOT required. Passport No. below is completely optional—you may enter your Passport No. or leave it blank to sign directly.
                    </p>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="block text-[10px] font-semibold tracking-widest text-neutral-400 uppercase">
                      授權簽署人法定姓名 SIGNER FULL NAME *
                    </label>
                    <div className="relative">
                      <input 
                        ref={nameInputRef}
                        type="text" 
                        translate="no"
                        value={signedName}
                        onChange={(e) => setSignedName(e.target.value)}
                        placeholder={physicalContractUrl ? "（使用實體合約，免填此欄）" : isOverseas ? "Representative / Director Full Name" : "請輸入法定代表人或授權簽署人姓名"}
                        className={`notranslate w-full text-xs border rounded-lg pl-10 pr-4 py-3 outline-none text-white transition-colors ${
                          attemptedSubmit && !physicalContractUrl && !isNameValid
                            ? 'border-rose-500 bg-rose-500/10 focus:border-rose-400'
                            : 'border-white/10 focus:border-[#C9A96E] bg-white/5'
                        }`}
                        disabled={!!physicalContractUrl}
                      />
                      <Signature className={`w-4 h-4 absolute left-3.5 top-3.5 ${attemptedSubmit && !physicalContractUrl && !isNameValid ? 'text-rose-400' : 'text-neutral-500'}`} />
                    </div>
                    {attemptedSubmit && !physicalContractUrl && !isNameValid && (
                      <p className="text-[11px] text-rose-400 flex items-center gap-1 font-mono">
                        <AlertCircle className="w-3 h-3" /> 請填寫授權簽署人法定姓名
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="block text-[10px] font-semibold tracking-widest text-neutral-400 uppercase">
                      {isOverseas
                        ? '簽署人護照號碼 PASSPORT NO.（選填 Optional — 免填身分證）'
                        : '簽署人身分證字號 SIGNER NATIONAL ID *'}
                    </label>
                    <div className="relative">
                      <input 
                        ref={idInputRef}
                        type="text" 
                        translate="no"
                        value={signerIdNumber}
                        onChange={(e) => setSignerIdNumber(e.target.value)}
                        placeholder={
                          physicalContractUrl
                            ? "（使用實體合約，免填此欄）"
                            : isOverseas
                            ? "選填 Optional：可提供護照號碼，或留空直接送出簽署"
                            : "請輸入台灣身分證字號（海外品牌請勾選上方海外選項即可免填）"
                        }
                        className={`notranslate w-full text-xs border rounded-lg pl-10 pr-4 py-3 outline-none text-white transition-colors font-mono ${
                          attemptedSubmit && !physicalContractUrl && !isIdValid
                            ? 'border-rose-500 bg-rose-500/10 focus:border-rose-400'
                            : isOverseas
                            ? 'border-[#DFBA87]/35 focus:border-[#DFBA87] bg-white/5'
                            : 'border-white/10 focus:border-[#C9A96E] bg-white/5'
                        }`}
                        disabled={!!physicalContractUrl}
                      />
                      <FileText className={`w-4 h-4 absolute left-3.5 top-3.5 ${attemptedSubmit && !physicalContractUrl && !isIdValid ? 'text-rose-400' : 'text-neutral-500'}`} />
                    </div>
                    {attemptedSubmit && !physicalContractUrl && !isIdValid && (
                      <p className="text-[11px] text-rose-400 flex items-center gap-1 font-mono">
                        <AlertCircle className="w-3 h-3" /> 請填寫授權簽署人身分證字號（海外畫廊／品牌請勾選上方海外選項即可免填）
                      </p>
                    )}
                  </div>
                </div>

                <div className={`p-3 rounded-lg transition-all flex items-start gap-3 ${
                  attemptedSubmit && !physicalContractUrl && !isRepValid ? 'bg-rose-500/10 border border-rose-500/30' : ''
                }`}>
                  <div 
                    onClick={() => {
                      if (!physicalContractUrl) {
                        setIsLegalRepresentative(!isLegalRepresentative);
                      }
                    }}
                    className={`w-5 h-5 rounded border flex items-center justify-center flex-shrink-0 transition-all cursor-pointer ${
                      isLegalRepresentative 
                        ? 'bg-[#C9A96E] border-[#C9A96E] text-white' 
                        : attemptedSubmit && !physicalContractUrl && !isRepValid
                        ? 'border-rose-500 bg-rose-500/20'
                        : 'border-white/20 hover:border-[#C9A96E]/50'
                    }`}
                  >
                    {isLegalRepresentative && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                  </div>
                  <label 
                    onClick={() => {
                      if (!physicalContractUrl) {
                        setIsLegalRepresentative(!isLegalRepresentative);
                      }
                    }}
                    className={`text-xs cursor-pointer select-none leading-normal ${
                      attemptedSubmit && !physicalContractUrl && !isRepValid ? 'text-rose-300 font-medium' : 'text-neutral-300'
                    }`}
                  >
                    本人確認為參展品牌之法定代理人，或已取得法定代理人之充分授權，有權代表本公司簽署此備忘錄。 *
                  </label>
                </div>
              </div>

              {/* General Consent */}
              <div className={`flex items-start gap-3 border-t border-white/5 pt-4 p-3 rounded-lg transition-all ${
                attemptedSubmit && !isPrivacyValid ? 'bg-rose-500/10 border border-rose-500/30' : ''
              }`}>
                <div 
                  onClick={() => {
                    setPrivacyConsent(!privacyConsent);
                  }}
                  className={`w-5 h-5 rounded border flex items-center justify-center flex-shrink-0 transition-all cursor-pointer ${
                    privacyConsent 
                      ? 'bg-[#C9A96E] border-[#C9A96E] text-white' 
                      : attemptedSubmit && !isPrivacyValid
                      ? 'border-rose-500 bg-rose-500/20'
                      : 'border-white/20 hover:border-[#C9A96E]/50'
                  }`}
                >
                  {privacyConsent && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                </div>
                <div 
                  onClick={() => setPrivacyConsent(!privacyConsent)}
                  className={`text-xs select-none leading-normal cursor-pointer ${
                    attemptedSubmit && !isPrivacyValid ? 'text-rose-200' : 'text-neutral-400'
                  }`}
                >
                  本人確認並同意 <strong className="text-neutral-200 underline">《隱私權政策與個資蒐集聲明》</strong>。主辦單位承諾：海外畫廊／品牌無須提供個人身分證字號；本表單所蒐集之證件／護照號碼（如自願提供）與用印合約檔案，僅供本屆大展締約與法務備查使用，並採用完善加密存儲保護，展會結束後 60 日內將進行去識別化或全數刪除。 *
                </div>
              </div>

              {/* Interactive Validation Feedback Card */}
              {attemptedSubmit && missingItems.length > 0 && (
                <div ref={errorCardRef} className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-rose-400 text-xs">
                    <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                    <span>尚有 {missingItems.length} 項簽署要件未完成，請補充後送出：</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-1 text-xs text-neutral-300">
                    {missingItems.map((item, idx) => (
                      <li key={idx} className="leading-relaxed">{item}</li>
                    ))}
                  </ul>
                  <div className="pt-1 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAgreeAll}
                      className="text-[11px] bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 px-3 py-1 rounded border border-rose-500/40 font-medium transition-all cursor-pointer flex items-center gap-1"
                    >
                      <Check className="w-3 h-3" /> 一鍵全數同意所有條款
                    </button>
                    <span className="text-[10px] text-neutral-400">（點擊後只需補填姓名及身分證）</span>
                  </div>
                </div>
              )}

              {/* Server / System Error Message */}
              {errorMessage && (
                <div className="flex items-center gap-2 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 p-4 rounded-lg font-mono">
                  <AlertCircle className="w-4.5 h-4.5 flex-shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Submit button */}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className={`w-full py-3.5 rounded-lg text-xs font-semibold tracking-[0.15em] uppercase transition-all flex items-center justify-center gap-2 shadow-lg cursor-pointer ${
                    submitting
                      ? 'bg-neutral-800 text-neutral-400 cursor-not-allowed'
                      : isFormComplete
                      ? 'bg-[#C9A96E] hover:bg-[#B39359] text-white hover:shadow-[#C9A96E]/20'
                      : 'bg-[#C9A96E]/90 hover:bg-[#C9A96E] text-white hover:shadow-[#C9A96E]/15'
                  }`}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      合約儲存與簽章驗證中 SUBMITTING...
                    </>
                  ) : isFormComplete ? (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      確認並提交備忘錄簽署 COMMIT SIGNATURE
                    </>
                  ) : (
                    <>
                      <ArrowRight className="w-4 h-4" />
                      檢查並提交備忘錄簽署 VERIFY & SIGN
                    </>
                  )}
                </button>
              </div>

              <div className="flex gap-2 text-[10px] leading-relaxed text-neutral-500 font-light border-t border-white/5 pt-4">
                <Info className="w-3.5 h-3.5 flex-shrink-0 text-[#DFBA87] mt-0.5" />
                <p>
                  當您點擊送出時，系統將依法記錄您的使用者帳號、IP 位址與精確時間戳記，以確保本電子合約之合法性與不可否認性。
                </p>
              </div>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}
