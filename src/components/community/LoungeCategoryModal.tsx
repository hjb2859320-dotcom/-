import React, { useState } from 'react';
import { X, Plus, Edit3, Check, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { createLoungeCategory, updateLoungeCategory } from '../../services/vamosLounge';
import type { LoungeCategory, UserProfile } from '../../types';

interface LoungeCategoryModalProps {
  isOpen: boolean;
  actor: UserProfile;
  categories: LoungeCategory[];
  onClose: () => void;
  onUpdated: (categories: LoungeCategory[]) => void;
  onToast: (msg: string) => void;
}

export const LoungeCategoryModal: React.FC<LoungeCategoryModalProps> = ({
  isOpen,
  actor,
  categories,
  onClose,
  onUpdated,
  onToast,
}) => {
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [adding, setAdding] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editOrder, setEditOrder] = useState<number>(1);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const sorted = [...categories].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ko'));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adding || !newName.trim()) return;
    setError(null);
    setAdding(true);
    try {
      const created = await createLoungeCategory(
        { name: newName, description: newDescription },
        actor
      );
      onUpdated([...categories, created]);
      setNewName('');
      setNewDescription('');
      onToast(`'${created.name}' 카테고리가 추가되었습니다.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '카테고리 추가 중 오류가 발생했습니다.');
    } finally {
      setAdding(false);
    }
  };

  const startEdit = (cat: LoungeCategory) => {
    setError(null);
    setEditingId(cat.id);
    setEditName(cat.name);
    setEditDescription(cat.description || '');
    setEditOrder(cat.order);
  };

  const handleSaveEdit = async (catId: string) => {
    setError(null);
    setSavingId(catId);
    try {
      const updated = await updateLoungeCategory(
        catId,
        {
          name: editName,
          description: editDescription,
          order: Number.isFinite(editOrder) ? editOrder : 1,
        },
        actor
      );
      onUpdated(categories.map((c) => (c.id === catId ? updated : c)));
      setEditingId(null);
      onToast(`'${updated.name}' 카테고리가 수정되었습니다.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '카테고리 수정 중 오류가 발생했습니다.');
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleActive = async (cat: LoungeCategory) => {
    setError(null);
    setSavingId(cat.id);
    try {
      const updated = await updateLoungeCategory(cat.id, { isActive: !cat.isActive }, actor);
      onUpdated(categories.map((c) => (c.id === cat.id ? updated : c)));
      onToast(
        updated.isActive
          ? `'${updated.name}' 카테고리를 활성화했습니다.`
          : `'${updated.name}' 카테고리를 비활성화했습니다.`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '상태 변경 중 오류가 발생했습니다.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1E36]/65 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lounge-cat-modal-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#0F1E36] px-5 py-4 text-white">
          <div>
            <div className="text-[11px] font-semibold tracking-[0.14em] text-amber-300">
              ADMIN SETTINGS
            </div>
            <h2 id="lounge-cat-modal-title" className="mt-0.5 text-base font-bold">
              바모스 라운지 카테고리 관리
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Add New Category */}
          <form
            onSubmit={handleAdd}
            className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
          >
            <div className="text-xs font-bold text-slate-800">새 카테고리 추가</div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <input
                type="text"
                maxLength={20}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="카테고리 이름 (최대 20자)"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F1E36]"
              />
              <input
                type="text"
                maxLength={80}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="간단한 설명 (선택)"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F1E36] sm:col-span-2"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={adding || !newName.trim()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#0F1E36] px-4 py-1.5 text-xs font-bold text-amber-300 hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{adding ? '추가 중...' : '카테고리 추가'}</span>
              </button>
            </div>
          </form>

          {/* Existing Categories List */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-700">
              등록된 카테고리 ({sorted.length}개)
            </div>
            <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
              {sorted.map((cat) => {
                const isEditing = editingId === cat.id;
                const isBusy = savingId === cat.id;

                return (
                  <div key={cat.id} className="p-3.5">
                    {isEditing ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                          <input
                            type="text"
                            maxLength={20}
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#0F1E36] sm:col-span-3"
                          />
                          <input
                            type="number"
                            min={1}
                            max={99}
                            value={editOrder}
                            onChange={(e) => setEditOrder(Number(e.target.value))}
                            title="정렬 순서"
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums text-slate-900 outline-none focus:border-[#0F1E36]"
                          />
                        </div>
                        <input
                          type="text"
                          maxLength={80}
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          placeholder="설명 (선택)"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#0F1E36]"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-600 cursor-pointer"
                          >
                            취소
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || !editName.trim()}
                            onClick={() => handleSaveEdit(cat.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0F1E36] px-3 py-1 text-xs font-bold text-amber-300 disabled:opacity-50 cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>저장</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-[11px] font-mono tabular-nums text-slate-400">
                              #{cat.order}
                            </span>
                            <span
                              className={`text-sm font-bold ${
                                cat.isActive ? 'text-slate-900' : 'text-slate-400 line-through'
                              }`}
                            >
                              {cat.name}
                            </span>
                            {cat.isSystem && (
                              <span className="text-[10px] font-semibold text-amber-700">기본</span>
                            )}
                            {!cat.isActive && (
                              <span className="text-[10px] font-semibold text-rose-600">비활성</span>
                            )}
                          </div>
                          {cat.description && (
                            <p className="mt-0.5 truncate text-xs text-slate-500">
                              {cat.description}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => startEdit(cat)}
                            aria-label="카테고리 수정"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#0F1E36] cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleActive(cat)}
                            title={cat.isActive ? '비활성화' : '활성화'}
                            aria-label={cat.isActive ? '비활성화' : '활성화'}
                            className={`rounded-lg p-1.5 cursor-pointer ${
                              cat.isActive
                                ? 'text-slate-500 hover:bg-rose-50 hover:text-rose-600'
                                : 'text-emerald-600 hover:bg-emerald-50'
                            }`}
                          >
                            {cat.isActive ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              * ‘전체 게시글’은 통합 조회 탭으로 고정되어 있으며, 기존 게시물이 있는 카테고리는 삭제 대신 비활성화로 안전하게 보존합니다.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
