import React, { useEffect, useRef, useState } from 'react';
import { X, ImagePlus, Trash2, AlertCircle, Loader2 } from 'lucide-react';
import {
  createLoungePost,
  LOUNGE_MAX_IMAGES,
  updateLoungePost,
  validateLoungeImageFile,
  type LoungeUploadProgress,
} from '../../services/vamosLounge';
import type { LoungeCategory, LoungePost, UserProfile } from '../../types';
import { LoungeMediaImage } from './LoungeMediaImage';

interface LoungePostFormModalProps {
  isOpen: boolean;
  actor: UserProfile;
  categories: LoungeCategory[];
  editingPost?: LoungePost | null;
  defaultCategoryId?: string;
  onClose: () => void;
  onSaved: (post: LoungePost, isEdit: boolean) => void;
}

interface PendingFileItem {
  key: string;
  file: File;
  previewUrl: string;
}

export const LoungePostFormModal: React.FC<LoungePostFormModalProps> = ({
  isOpen,
  actor,
  categories,
  editingPost,
  defaultCategoryId,
  onClose,
  onSaved,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [categoryId, setCategoryId] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [keptImageUrls, setKeptImageUrls] = useState<string[]>([]);
  const [pendingFiles, setPendingFiles] = useState<PendingFileItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<LoungeUploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeCategories = categories.filter((c) => c.isActive);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setProgress(null);

    if (editingPost) {
      setCategoryId(editingPost.categoryId || activeCategories[0]?.id || 'free');
      setTitle(editingPost.title || '');
      setContent(editingPost.content || '');
      setKeptImageUrls(editingPost.imageUrls || []);
    } else {
      const preferred =
        defaultCategoryId &&
        defaultCategoryId !== 'all' &&
        activeCategories.some((c) => c.id === defaultCategoryId)
          ? defaultCategoryId
          : '';
      setCategoryId(preferred);
      setTitle('');
      setContent('');
      setKeptImageUrls([]);
    }

    setPendingFiles((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editingPost]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      pendingFiles.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!isOpen) return null;

  const totalImages = keptImageUrls.length + pendingFiles.length;
  const remainingSlots = Math.max(0, LOUNGE_MAX_IMAGES - totalImages);

  const handleSelectFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    if (fileList.length === 0) return;
    setError(null);

    if (fileList.length > remainingSlots) {
      setError(`사진은 최대 ${LOUNGE_MAX_IMAGES}장까지 첨부할 수 있습니다. (추가 가능: ${remainingSlots}장)`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const nextItems: PendingFileItem[] = [];
    for (const file of fileList) {
      const check = validateLoungeImageFile(file);
      if (!check.valid) {
        setError(check.error || '첨부할 수 없는 이미지입니다.');
        nextItems.forEach((item) => URL.revokeObjectURL(item.previewUrl));
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
      nextItems.push({
        key: `pf_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }

    setPendingFiles((prev) => [...prev, ...nextItems]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRemoveKept = (url: string) => {
    setKeptImageUrls((prev) => prev.filter((u) => u !== url));
  };

  const handleRemovePending = (key: string) => {
    setPendingFiles((prev) => {
      const target = prev.find((p) => p.key === key);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.key !== key);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (!categoryId) {
      setError('카테고리를 선택해 주세요.');
      return;
    }
    if (!title.trim()) {
      setError('게시물 제목을 입력해 주세요.');
      return;
    }
    if (!content.trim()) {
      setError('게시물 내용을 입력해 주세요.');
      return;
    }

    setSubmitting(true);
    setProgress(null);
    try {
      const newFiles = pendingFiles.map((p) => p.file);
      if (editingPost) {
        const updated = await updateLoungePost(
          editingPost.postId,
          {
            categoryId,
            title,
            content,
            keptImageUrls,
            newImageFiles: newFiles,
          },
          actor,
          setProgress
        );
        pendingFiles.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        setPendingFiles([]);
        onSaved(updated, true);
      } else {
        const created = await createLoungePost(
          {
            categoryId,
            title,
            content,
            imageFiles: newFiles,
          },
          actor,
          setProgress
        );
        pendingFiles.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        setPendingFiles([]);
        onSaved(created, false);
      }
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '게시물 저장 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
      setProgress(null);
    }
  };

  const selectableCategories =
    editingPost && !activeCategories.some((c) => c.id === editingPost.categoryId)
      ? [
          ...activeCategories,
          ...categories.filter((c) => c.id === editingPost.categoryId),
        ]
      : activeCategories;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1E36]/65 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lounge-post-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#0F1E36] px-5 py-4 text-white">
          <div>
            <div className="text-[11px] font-semibold tracking-[0.16em] text-amber-300">
              VAMOS LOUNGE
            </div>
            <h2 id="lounge-post-modal-title" className="mt-0.5 text-base font-bold">
              {editingPost ? '라운지 게시물 수정' : '새 게시물 작성'}
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="닫기"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-40 cursor-pointer"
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

          {/* Author Info Banner (Auto-bound to logged-in user) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="text-slate-500">작성자 자동 연결</span>
            <span className="font-semibold text-slate-800">
              {editingPost
                ? `${editingPost.authorName}${editingPost.authorPosition ? ` ${editingPost.authorPosition}` : ''}${editingPost.authorTeam ? ` · ${editingPost.authorTeam}` : ''}`
                : `${actor.name}${actor.position ? ` ${actor.position}` : ''}${actor.team || actor.department ? ` · ${actor.team || actor.department}` : ''}`}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                카테고리 <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={categoryId}
                disabled={submitting}
                onChange={(e) => setCategoryId(e.target.value)}
                className={`w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36] disabled:bg-slate-50 ${
                  categoryId ? 'text-slate-900' : 'text-slate-400'
                }`}
              >
                <option value="" disabled hidden>
                  카테고리를 선택하세요.
                </option>
                {selectableCategories.map((cat) => (
                  <option key={cat.id} value={cat.id} className="text-slate-900">
                    {cat.name}
                    {!cat.isActive ? ' (비활성)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                제목 <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={100}
                disabled={submitting}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="동료들과 나누고 싶은 이야기의 제목을 입력해 주세요."
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs text-slate-900 outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36] disabled:bg-slate-50"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">
                내용 <span className="text-rose-500">*</span>
              </label>
              <span className="text-[11px] tabular-nums text-slate-400">
                {content.length} / 5,000
              </span>
            </div>
            <textarea
              rows={6}
              required
              maxLength={5000}
              disabled={submitting}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="일상, 현장 소식, 동료 칭찬, 유용한 정보 등을 자유롭게 작성해 보세요."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm leading-relaxed text-slate-900 outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36] disabled:bg-slate-50"
            />
          </div>

          {/* Multi-photo Upload */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700">
                사진 첨부{' '}
                <span className="font-normal text-slate-400">
                  (선택 · 최대 {LOUNGE_MAX_IMAGES}장 · JPG/PNG/WEBP/GIF · 장당 15MB 이하 자동 최적화)
                </span>
              </label>
              <span className="text-[11px] font-semibold tabular-nums text-slate-500">
                {totalImages} / {LOUNGE_MAX_IMAGES}
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              disabled={submitting || remainingSlots === 0}
              onChange={handleSelectFiles}
              className="hidden"
            />

            {(keptImageUrls.length > 0 || pendingFiles.length > 0) && (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                {keptImageUrls.map((url, idx) => (
                  <div
                    key={url}
                    className="group relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                  >
                    <LoungeMediaImage
                      src={url}
                      alt={`첨부 이미지 ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                    {!submitting && (
                      <button
                        type="button"
                        onClick={() => handleRemoveKept(url)}
                        aria-label="사진 제거"
                        className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#0F1E36]/80 text-white hover:bg-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                    <span className="absolute bottom-1 left-1 rounded bg-[#0F1E36]/75 px-1.5 py-0.5 text-[10px] font-medium text-white tabular-nums">
                      {idx + 1}
                    </span>
                  </div>
                ))}

                {pendingFiles.map((item, idx) => (
                  <div
                    key={item.key}
                    className="group relative aspect-square overflow-hidden rounded-xl border border-amber-300 bg-slate-100"
                  >
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="h-full w-full object-cover"
                    />
                    {!submitting && (
                      <button
                        type="button"
                        onClick={() => handleRemovePending(item.key)}
                        aria-label="선택 사진 제거"
                        className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#0F1E36]/80 text-white hover:bg-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                    <span className="absolute bottom-1 left-1 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-[#0F1E36]">
                      신규 {keptImageUrls.length + idx + 1}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {remainingSlots > 0 && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-xs font-semibold text-slate-600 transition-colors hover:border-[#0F1E36]/50 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                <ImagePlus className="h-4 w-4 text-slate-400" />
                <span>
                  사진 추가하기 ({remainingSlots}장 더 첨부 가능)
                </span>
              </button>
            )}
          </div>

          {/* Upload Progress Bar */}
          {submitting && progress && (
            <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
              <div className="flex items-center justify-between text-xs font-semibold text-[#0F1E36]">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600" />
                  {progress.phase === 'compressing'
                    ? `사진 최적화 중 (${progress.currentIndex}/${progress.totalCount})`
                    : progress.phase === 'uploading'
                    ? `사진 업로드 중 (${progress.currentIndex}/${progress.totalCount})`
                    : '게시물 저장 중...'}
                </span>
                <span className="tabular-nums text-amber-800">{progress.percent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-200/60">
                <div
                  className="h-full bg-[#0F1E36] transition-all duration-150"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              {progress.fileName && (
                <div className="truncate text-[11px] text-slate-500">{progress.fileName}</div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#0F1E36] px-5 py-2 text-xs font-bold text-amber-300 transition-colors hover:bg-slate-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {submitting
                  ? '처리 중...'
                  : editingPost
                  ? '수정 저장'
                  : '게시물 등록'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
