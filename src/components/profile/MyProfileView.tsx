import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Edit2,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { updateUserProfile } from '../../services/db';
import { LeedoLogo } from '../common/LeedoLogo';

export const MyProfileView: React.FC = () => {
  const { profile, refreshProfile } = useAuth();
  const [phoneNumber, setPhoneNumber] = useState(profile?.phoneNumber || '');
  const [email, setEmail] = useState(profile?.email || '');
  const [isEditingPhone, setIsEditingPhone] = useState(false);
  const [isEditingEmail, setIsEditingEmail] = useState(false);
  const [savingPhone, setSavingPhone] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isExecutive = ['대표', '이사', '본부장'].includes(profile?.position || '');

  useEffect(() => {
    if (profile) {
      if (!isEditingPhone) {
        setPhoneNumber(profile.phoneNumber || '');
      }
      if (!isEditingEmail) {
        setEmail(profile.email || '');
      }
    }
  }, [profile, isEditingPhone, isEditingEmail]);

  const showSuccessBanner = (msg: string) => {
    setErrorMessage(null);
    setSavedMessage(msg);
    setTimeout(() => setSavedMessage(null), 3000);
  };

  const handleSavePhone = async () => {
    if (!profile) return;
    const trimmed = phoneNumber.trim();
    if (!trimmed) {
      setErrorMessage('휴대전화 번호를 입력해 주세요.');
      return;
    }

    setSavingPhone(true);
    setErrorMessage(null);
    try {
      await updateUserProfile(profile.uid, { phoneNumber: trimmed });
      await refreshProfile();
      setIsEditingPhone(false);
      showSuccessBanner('휴대전화 번호가 성공적으로 수정되었습니다.');
    } catch (err) {
      console.error(err);
      setErrorMessage('휴대전화 번호 수정 중 오류가 발생했습니다.');
    } finally {
      setSavingPhone(false);
    }
  };

  const handleSaveEmail = async () => {
    if (!profile) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setErrorMessage('이메일 주소를 입력해 주세요.');
      return;
    }
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(trimmed)) {
      setErrorMessage('올바른 이메일 형식(예: name@leedo.co.kr)을 입력해 주세요.');
      return;
    }

    setSavingEmail(true);
    setErrorMessage(null);
    try {
      await updateUserProfile(profile.uid, { email: trimmed });
      await refreshProfile();
      setIsEditingEmail(false);
      showSuccessBanner('연동 계정 이메일이 성공적으로 수정되었습니다.');
    } catch (err) {
      console.error(err);
      setErrorMessage('이메일 수정 중 오류가 발생했습니다.');
    } finally {
      setSavingEmail(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="pb-2 border-b border-slate-200">
        <h2 className="text-xl font-bold text-slate-900">내 정보 및 사원 인증</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          (주)이도 사내 인트라넷 인사 정보 및 계정 보안 설정을 확인합니다.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Digital ID Card */}
        <div className="rounded-2xl border border-slate-800 bg-[#0F1E36] p-6 text-white shadow-xl relative overflow-hidden flex flex-col justify-between h-80">
          <div className="absolute -top-12 -right-12 h-40 w-40 rounded-full bg-amber-500/10 blur-2xl pointer-events-none" />

          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <LeedoLogo size="sm" showText={false} />
                <span className="font-extrabold text-xs tracking-wider text-amber-400">
                  LEEDO IDENTIFICATION
                </span>
              </div>
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                정규 승인
              </span>
            </div>

            <div className="mt-8 flex items-center gap-4">
              <div
                className={`flex h-16 w-16 items-center justify-center rounded-2xl text-2xl font-black text-slate-950 shadow-md border ${
                  isExecutive
                    ? 'bg-linear-to-br from-amber-400 to-amber-600 border-amber-300'
                    : 'bg-slate-700 text-white border-slate-600'
                }`}
              >
                {profile?.name.charAt(0)}
              </div>
              <div>
                <h3 className="text-xl font-bold text-white flex items-center gap-2">
                  <span>{profile?.name}</span>
                  <span className="text-xs px-2 py-0.5 rounded font-bold bg-amber-400/20 text-amber-300 border border-amber-400/30">
                    {profile?.position}
                  </span>
                </h3>
                <div className="text-xs text-amber-400 font-semibold mt-1">
                  {profile?.team || profile?.department || '영업팀'}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs">
            <div>
              <div className="text-[10px] text-slate-400">접속 아이디 (ID)</div>
              <div className="font-mono font-bold text-white text-sm">{profile?.loginId || '-'}</div>
            </div>
            <div className="text-right">
              <div className="text-[10px] text-slate-400">승인 일자</div>
              <div className="text-slate-300 font-medium">
                {profile?.approvedAt
                  ? new Date(profile.approvedAt).toLocaleDateString('ko-KR')
                  : '정상 승인'}
              </div>
            </div>
          </div>
        </div>

        {/* Profile Info Details */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <h3 className="font-bold text-slate-900 text-sm pb-2 border-b border-slate-100">
            상세 인사 정보
          </h3>

          {savedMessage && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 font-medium">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>{savedMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 font-medium">
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-slate-500 block mb-1">성명 및 직급</span>
              <span className="font-bold text-slate-900 text-sm">
                {profile?.name} {profile?.position}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-slate-500 block mb-1">접속 아이디</span>
              <span className="font-mono font-bold text-blue-700 text-sm">
                {profile?.loginId || '-'}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-slate-500 block mb-1">소속 팀</span>
              <span className="font-semibold text-slate-800">
                {profile?.team || profile?.department || '영업팀'}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-slate-500 block mb-1">담당 분양 사업지</span>
              <span className="font-semibold text-slate-800">{profile?.assignedSite}</span>
            </div>

            {/* 휴대전화 번호 수정 */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-slate-500">휴대전화 번호</span>
                {!isEditingPhone ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneNumber(profile?.phoneNumber || '');
                      setErrorMessage(null);
                      setIsEditingPhone(true);
                    }}
                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                  >
                    <Edit2 className="h-3 w-3" />
                    <span>수정</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneNumber(profile?.phoneNumber || '');
                        setIsEditingPhone(false);
                        setErrorMessage(null);
                      }}
                      className="text-[11px] text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      disabled={savingPhone}
                      onClick={handleSavePhone}
                      className="text-[11px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer disabled:opacity-50"
                    >
                      {savingPhone ? '저장 중...' : '저장'}
                    </button>
                  </div>
                )}
              </div>

              {!isEditingPhone ? (
                <div className="font-semibold text-slate-800">{profile?.phoneNumber || '-'}</div>
              ) : (
                <input
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSavePhone();
                    }
                  }}
                  placeholder="예: 010-1234-5678"
                  className="w-full rounded-lg border border-blue-300 bg-white p-2 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500/20"
                  autoFocus
                />
              )}
            </div>

            {/* 연동 계정 이메일 수정 */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-slate-500">연동 계정 이메일</span>
                {!isEditingEmail ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEmail(profile?.email || '');
                      setErrorMessage(null);
                      setIsEditingEmail(true);
                    }}
                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                  >
                    <Edit2 className="h-3 w-3" />
                    <span>수정</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEmail(profile?.email || '');
                        setIsEditingEmail(false);
                        setErrorMessage(null);
                      }}
                      className="text-[11px] text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      disabled={savingEmail}
                      onClick={handleSaveEmail}
                      className="text-[11px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer disabled:opacity-50"
                    >
                      {savingEmail ? '저장 중...' : '저장'}
                    </button>
                  </div>
                )}
              </div>

              {!isEditingEmail ? (
                <div className="font-medium text-slate-800">{profile?.email || '-'}</div>
              ) : (
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveEmail();
                    }
                  }}
                  placeholder="예: name@leedo.co.kr"
                  className="w-full rounded-lg border border-blue-300 bg-white p-2 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500/20"
                  autoFocus
                />
              )}
            </div>
          </div>

          <div className="pt-2 text-[11px] text-slate-400">
            * 소속 팀 이동 및 담당 분양 현장 변경은 관리자를 통해서만 변경 가능합니다.
          </div>
        </div>
      </div>
    </div>
  );
};
