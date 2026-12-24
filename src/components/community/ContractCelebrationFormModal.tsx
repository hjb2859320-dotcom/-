import React, { useState, useEffect, useRef } from 'react';
import { X, Upload, Image as ImageIcon, Trash2, AlertCircle } from 'lucide-react';
import {
  compressCelebrationImage,
  createContractCelebration,
  updateContractCelebration,
} from '../../services/contractCelebrations';
import type {
  CelebrationEmployeeOption,
  ContractCelebration,
  ProjectSite,
  UserProfile,
} from '../../types';

interface ContractCelebrationFormModalProps {
  isOpen: boolean;
  actor: UserProfile;
  projectSites: ProjectSite[];
  employees: CelebrationEmployeeOption[];
  editingPost?: ContractCelebration | null;
  onClose: () => void;
  onSaved: (post: ContractCelebration, isEdit: boolean) => void;
}

export const ContractCelebrationFormModal: React.FC<ContractCelebrationFormModalProps> = ({
  isOpen,
  actor,
  projectSites,
  employees,
  editingPost,
  onClose,
  onSaved,
}) => {
  const todayStr = new Date().toISOString().slice(0, 10);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [siteId, setSiteId] = useState('');
  const [unitNumber, setUnitNumber] = useState('');
  const [primaryCounselorId, setPrimaryCounselorId] = useState('');
  const [contractManagerId, setContractManagerId] = useState('');
  const [secondaryCounselorId, setSecondaryCounselorId] = useState('');
  const [contractDate, setContractDate] = useState(todayStr);
  const [message, setMessage] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [processingImage, setProcessingImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (editingPost) {
      setSiteId(editingPost.siteId || projectSites.find((s) => s.name === editingPost.siteName)?.id || '');
      setUnitNumber(editingPost.unitNumber || '');
      setPrimaryCounselorId(editingPost.primaryCounselorId || '');
      setContractManagerId(editingPost.contractManagerId || '');
      setSecondaryCounselorId(editingPost.secondaryCounselorId || '');
      setContractDate(editingPost.contractDate || todayStr);
      setMessage(editingPost.message || '');
      setImageUrl(editingPost.imageUrl || null);
    } else {
      setSiteId('');
      setUnitNumber('');
      setPrimaryCounselorId('');
      setContractManagerId('');
      setSecondaryCounselorId('');
      setContractDate(todayStr);
      setMessage('');
      setImageUrl(null);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [isOpen, editingPost, projectSites, todayStr]);

  if (!isOpen) return null;

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setProcessingImage(true);
    try {
      const compressed = await compressCelebrationImage(file);
      setImageUrl(compressed);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '이미지 처리 중 오류가 발생했습니다.';
      setError(msg);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } finally {
      setProcessingImage(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || processingImage) return;
    setError(null);

    const selectedSite = projectSites.find((s) => s.id === siteId);
    if (!selectedSite) {
      setError('현장명을 선택해 주세요.');
      return;
    }
    if (!unitNumber.trim()) {
      setError('계약 호수를 입력해 주세요.');
      return;
    }
    if (!primaryCounselorId) {
      setError('1차 상담사를 선택해 주세요.');
      return;
    }
    if (!contractManagerId) {
      setError('계약 담당자를 선택해 주세요.');
      return;
    }
    if (secondaryCounselorId && secondaryCounselorId === primaryCounselorId) {
      setError('2차 상담사는 1차 상담사와 다른 직원을 선택해 주세요.');
      return;
    }
    if (!contractDate) {
      setError('계약일을 선택해 주세요.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        siteId: selectedSite.id,
        siteName: selectedSite.name,
        unitNumber: unitNumber.trim(),
        primaryCounselorId,
        contractManagerId,
        secondaryCounselorId: secondaryCounselorId || null,
        contractDate,
        message: message.trim(),
        imageUrl,
      };

      if (editingPost) {
        const updated = await updateContractCelebration(editingPost.id, payload, actor);
        onSaved(updated, true);
      } else {
        const created = await createContractCelebration(payload, actor);
        onSaved(created, false);
      }
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '게시물 저장 중 오류가 발생했습니다.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const secondaryOptions = employees.filter((emp) => emp.uid !== primaryCounselorId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1E36]/65 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="celebration-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#0F1E36] px-5 py-4 text-white">
          <div>
            <div className="text-[11px] font-semibold tracking-wider text-amber-300">
              VAMOS CONTRACT NEWS
            </div>
            <h2 id="celebration-modal-title" className="mt-0.5 text-base font-bold">
              {editingPost ? '계약 축하 게시물 수정' : '계약 축하 게시물 등록'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="leading-relaxed">{error}</span>
            </div>
          )}

          <p className="text-xs leading-relaxed text-slate-500">
            계약 축하 게시물은 사내 축하 피드 전용이며, 기존 계약실적·내방실적 통계에는 자동 반영되지 않습니다.
          </p>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                현장명 <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                className={`w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36] ${
                  siteId ? 'text-slate-900' : 'text-slate-400'
                }`}
              >
                <option value="" disabled hidden>
                  현장을 선택하세요.
                </option>
                {projectSites.map((site) => (
                  <option key={site.id} value={site.id} className="text-slate-900">
                    {site.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                계약 호수 <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={unitNumber}
                onChange={(e) => setUnitNumber(e.target.value)}
                placeholder="예: 104동 1205호"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs text-slate-900 outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                1차 상담사 <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={primaryCounselorId}
                onChange={(e) => {
                  const next = e.target.value;
                  setPrimaryCounselorId(next);
                  if (secondaryCounselorId === next) {
                    setSecondaryCounselorId('');
                  }
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900 outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36]"
              >
                <option value="">재직 직원을 선택하세요</option>
                {employees.map((emp) => (
                  <option key={emp.uid} value={emp.uid}>
                    {emp.name} {emp.position ? `· ${emp.position}` : ''} {emp.team ? `(${emp.team})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                계약 담당자 <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={contractManagerId}
                onChange={(e) => setContractManagerId(e.target.value)}
                className={`w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36] ${
                  contractManagerId ? 'text-slate-900' : 'text-slate-400'
                }`}
              >
                <option value="" disabled hidden>
                  재직 직원을 선택하세요.
                </option>
                {employees.map((emp) => (
                  <option key={emp.uid} value={emp.uid} className="text-slate-900">
                    {emp.name} {emp.position ? `· ${emp.position}` : ''} {emp.team ? `(${emp.team})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                2차 상담사 <span className="font-normal text-slate-400">(선택)</span>
              </label>
              <select
                value={secondaryCounselorId}
                onChange={(e) => setSecondaryCounselorId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900 outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36]"
              >
                <option value="">없음</option>
                {secondaryOptions.map((emp) => (
                  <option key={emp.uid} value={emp.uid}>
                    {emp.name} {emp.position ? `· ${emp.position}` : ''} {emp.team ? `(${emp.team})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                계약일 <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required
                value={contractDate}
                onChange={(e) => setContractDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36]"
              />
            </div>
          </div>

          {/* Optional Image Upload */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              축하 이미지 <span className="font-normal text-slate-400">(선택 · 자동 압축 최적화)</span>
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageChange}
              className="hidden"
            />
            {imageUrl ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                <img
                  src={imageUrl}
                  alt="축하 이미지 미리보기"
                  referrerPolicy="no-referrer"
                  className="max-h-56 w-full object-cover"
                />
                <div className="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-xs">
                  <span className="text-slate-500">첨부 이미지 준비됨</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                    >
                      변경
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImageUrl(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="h-3 w-3" />
                      삭제
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={processingImage}
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-xs font-semibold text-slate-600 transition-colors hover:border-[#0F1E36]/50 hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
              >
                {processingImage ? (
                  <>
                    <ImageIcon className="h-4 w-4 text-amber-600" />
                    <span>이미지 최적화 중...</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4 text-slate-400" />
                    <span>이미지 선택 (JPG, PNG, WEBP)</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Optional Message */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              축하 메시지 <span className="font-normal text-slate-400">(선택)</span>
            </label>
            <textarea
              rows={3}
              maxLength={1000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="계약 성사를 축하하는 메시지를 남겨주세요."
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs leading-relaxed text-slate-900 outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 cursor-pointer whitespace-nowrap"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={submitting || processingImage}
              className="min-h-[40px] rounded-xl bg-[#0F1E36] px-5 py-2 text-xs font-bold text-amber-300 transition-colors hover:bg-slate-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {submitting
                ? '저장 중...'
                : editingPost
                ? '수정 저장'
                : '게시물 등록'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
