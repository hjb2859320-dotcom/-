import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Plus,
  Search,
  MessageSquare,
  Edit3,
  Trash2,
  Send,
  RefreshCw,
  Image as ImageIcon,
  RotateCcw,
  AlertCircle,
  Check,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getProjectSites } from '../../services/db';
import {
  addCelebrationComment,
  canCreateCelebrationPost,
  canModifyCelebrationComment,
  canModifyCelebrationPost,
  deleteCelebrationComment,
  deleteContractCelebration,
  getCelebrationEmployeeOptions,
  getContractCelebrationById,
  getContractCelebrations,
  getMyReactionPostIds,
  getPostComments,
  toggleCelebrationReaction,
  updateCelebrationComment,
} from '../../services/contractCelebrations';
import type {
  CelebrationEmployeeOption,
  ContractCelebration,
  ContractCelebrationComment,
  ProjectSite,
  UserProfile,
} from '../../types';
import { ContractCelebrationFormModal } from './ContractCelebrationFormModal';

interface ContractCelebrationViewProps {
  initialPostId?: string | null;
  onClearInitialPostId?: () => void;
  onShowToast?: (msg: string) => void;
}

function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}.${mm}.${dd} ${hh}:${mi}`;
  } catch {
    return iso;
  }
}

function isNewContractPost(createdAtIso: string): boolean {
  const created = new Date(createdAtIso).getTime();
  if (Number.isNaN(created)) return false;
  return Date.now() - created < 3 * 24 * 60 * 60 * 1000;
}

export const ContractCelebrationView: React.FC<ContractCelebrationViewProps> = ({
  initialPostId,
  onClearInitialPostId,
  onShowToast,
}) => {
  const { profile } = useAuth();
  const [posts, setPosts] = useState<ContractCelebration[]>([]);
  const [projectSites, setProjectSites] = useState<ProjectSite[]>([]);
  const [employees, setEmployees] = useState<CelebrationEmployeeOption[]>([]);
  const [myReactions, setMyReactions] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchKeyword, setSearchKeyword] = useState('');
  const [filterSite, setFilterSite] = useState('all');
  const [filterMonth, setFilterMonth] = useState('');

  // Modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<ContractCelebration | null>(null);

  // Highlighted target post from notification
  const [highlightedPostId, setHighlightedPostId] = useState<string | null>(null);
  const [openCommentsMap, setOpenCommentsMap] = useState<Record<string, boolean>>({});

  // Local inline toast fallback when parent doesn't pass one
  const [localToast, setLocalToast] = useState<string | null>(null);
  const notifyToast = (msg: string) => {
    if (onShowToast) {
      onShowToast(msg);
      return;
    }
    setLocalToast(msg);
    setTimeout(() => setLocalToast(null), 3000);
  };

  const canCreate = canCreateCelebrationPost(profile);

  const loadFeed = async () => {
    if (!profile) return;
    setLoading(true);
    setError(null);
    try {
      const [postList, sites, empList, reactedSet] = await Promise.all([
        getContractCelebrations(120),
        getProjectSites(),
        getCelebrationEmployeeOptions(),
        getMyReactionPostIds(profile.uid),
      ]);
      setPosts(postList);
      setProjectSites(sites);
      setEmployees(empList);
      setMyReactions(reactedSet);
    } catch (err) {
      console.error('Failed to load contract celebrations:', err);
      setError('계약 축하 피드를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeed();
    const handleUpdate = () => loadFeed();
    window.addEventListener('vamos_celebrations_updated', handleUpdate);
    return () => window.removeEventListener('vamos_celebrations_updated', handleUpdate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  // Handle navigation from notification center
  useEffect(() => {
    if (!initialPostId || loading) return;
    let cancelled = false;

    const focusPost = async () => {
      setSearchKeyword('');
      setFilterSite('all');
      setFilterMonth('');
      setHighlightedPostId(initialPostId);
      setOpenCommentsMap((prev) => ({ ...prev, [initialPostId]: true }));

      const exists = posts.some((p) => p.id === initialPostId);
      if (!exists) {
        const fetched = await getContractCelebrationById(initialPostId).catch(() => null);
        if (!cancelled && fetched) {
          setPosts((prev) => [fetched, ...prev.filter((p) => p.id !== fetched.id)]);
        }
      }

      window.setTimeout(() => {
        if (cancelled) return;
        const el = document.getElementById(`celebration-post-${initialPostId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 150);

      window.setTimeout(() => {
        if (!cancelled) {
          setHighlightedPostId((prev) => (prev === initialPostId ? null : prev));
        }
      }, 4000);

      onClearInitialPostId?.();
    };

    focusPost();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPostId, loading]);

  const siteFilterOptions = useMemo(() => {
    const names = new Set<string>();
    projectSites.forEach((s) => s.name && names.add(s.name));
    posts.forEach((p) => p.siteName && names.add(p.siteName));
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'ko'));
  }, [projectSites, posts]);

  const filteredPosts = useMemo(() => {
    const kw = searchKeyword.trim().toLowerCase();
    return posts.filter((post) => {
      if (filterSite !== 'all' && post.siteName !== filterSite) return false;
      if (filterMonth && post.yearMonth !== filterMonth && !post.contractDate.startsWith(filterMonth)) {
        return false;
      }
      if (kw) {
        const haystack = [
          post.siteName,
          post.unitNumber,
          post.primaryCounselorName,
          post.contractManagerName || '',
          post.secondaryCounselorName || '',
          post.message || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(kw)) return false;
      }
      return true;
    });
  }, [posts, searchKeyword, filterSite, filterMonth]);

  const totalReactions = useMemo(
    () => posts.reduce((sum, p) => sum + (p.reactionCount || 0), 0),
    [posts]
  );

  const handleResetFilters = () => {
    setSearchKeyword('');
    setFilterSite('all');
    setFilterMonth('');
  };

  const handlePostSaved = (saved: ContractCelebration, isEdit: boolean) => {
    setPosts((prev) => {
      if (isEdit) return prev.map((p) => (p.id === saved.id ? saved : p));
      return [saved, ...prev.filter((p) => p.id !== saved.id)];
    });
    notifyToast(
      isEdit
        ? '계약 축하 게시물이 수정되었습니다.'
        : '계약 축하 게시물이 등록되어 전체 직원에게 알림이 발송되었습니다.'
    );
  };

  const handleDeletePost = async (post: ContractCelebration) => {
    if (!profile) return;
    try {
      await deleteContractCelebration(post.id, profile);
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      notifyToast('계약 축하 게시물과 관련 댓글·축하 기록이 삭제되었습니다.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '게시물 삭제 중 오류가 발생했습니다.';
      setError(msg);
    }
  };

  const handleToggleReaction = async (post: ContractCelebration) => {
    if (!profile) return;
    try {
      const res = await toggleCelebrationReaction(post.id, profile);
      setMyReactions((prev) => {
        const next = new Set(prev);
        if (res.reacted) next.add(post.id);
        else next.delete(post.id);
        return next;
      });
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, reactionCount: res.reactionCount } : p))
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '축하 처리 중 오류가 발생했습니다.';
      setError(msg);
    }
  };

  const handleCommentCountDelta = (postId: string, delta: number) => {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, commentCount: Math.max(0, (p.commentCount || 0) + delta) } : p
      )
    );
  };

  if (!profile) return null;

  const hasActiveFilter = searchKeyword.trim() !== '' || filterSite !== 'all' || filterMonth !== '';

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {localToast && (
        <div className="fixed top-5 right-5 z-50 rounded-xl border border-amber-400/40 bg-[#0F1E36] px-4 py-3 text-xs font-semibold text-white shadow-xl">
          {localToast}
        </div>
      )}

      {/* Community Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-[#0F1E36] p-5 text-white sm:flex-row sm:items-end sm:justify-between sm:p-6">
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold tracking-[0.18em] text-amber-300">
            VAMOS CONTRACT NEWS
          </div>
          <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
            계약 축하 피드
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300 tabular-nums">
            <span>등록 소식 {posts.length}건</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>누적 축하 {totalReactions}회</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>전체 직원 축하 커뮤니티</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => loadFeed()}
            aria-label="새로고침"
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/70 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>새로고침</span>
          </button>

          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setEditingPost(null);
                setIsFormOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-[#0F1E36] transition-colors hover:bg-amber-300 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>계약 축하 등록</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
          <div className="relative sm:col-span-5">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              placeholder="현장명, 호수, 상담사 이름 검색"
              className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36]"
            />
          </div>

          <div className="sm:col-span-3">
            <select
              value={filterSite}
              onChange={(e) => setFilterSite(e.target.value)}
              aria-label="현장별 필터"
              className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-[#0F1E36]"
            >
              <option value="all">전체 현장</option>
              {siteFilterOptions.map((siteName) => (
                <option key={siteName} value={siteName}>
                  {siteName}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <input
              type="month"
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              aria-label="월별 조회"
              className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 tabular-nums outline-none focus:border-[#0F1E36]"
            />
          </div>

          <div className="flex sm:col-span-1">
            <button
              type="button"
              disabled={!hasActiveFilter}
              onClick={handleResetFilters}
              title="필터 초기화"
              aria-label="필터 초기화"
              className="flex min-h-[40px] w-full items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Feed List */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((key) => (
            <div
              key={key}
              className="animate-pulse rounded-2xl border border-slate-200 bg-white p-6 space-y-4"
            >
              <div className="h-3 w-40 rounded bg-slate-200" />
              <div className="h-6 w-56 rounded bg-slate-200" />
              <div className="h-20 w-full rounded-xl bg-slate-100" />
              <div className="h-8 w-44 rounded-lg bg-slate-100" />
            </div>
          ))}
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center">
          <div className="text-sm font-bold text-slate-900">
            {hasActiveFilter ? '검색 조건에 해당하는 계약 소식이 없습니다.' : '아직 등록된 계약 축하 소식이 없습니다.'}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {hasActiveFilter
              ? '검색어나 현장·월 필터를 조정해 다시 확인해 주세요.'
              : canCreate
              ? '첫 계약 축하 게시물을 등록해 전 직원에게 소식을 공유해 보세요.'
              : '담당 팀장 또는 임원진이 새로운 계약 소식을 게시하면 이곳에 표시됩니다.'}
          </p>
          {hasActiveFilter ? (
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-4 inline-flex min-h-[40px] items-center rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              필터 초기화
            </button>
          ) : canCreate ? (
            <button
              type="button"
              onClick={() => {
                setEditingPost(null);
                setIsFormOpen(true);
              }}
              className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0F1E36] px-4 py-2 text-xs font-bold text-amber-300 hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>계약 축하 등록</span>
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPosts.map((post) => (
            <ContractCelebrationCard
              key={post.id}
              post={post}
              viewer={profile}
              reacted={myReactions.has(post.id)}
              highlighted={highlightedPostId === post.id}
              commentsOpen={!!openCommentsMap[post.id]}
              onToggleComments={() =>
                setOpenCommentsMap((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
              }
              onToggleReaction={() => handleToggleReaction(post)}
              onEdit={() => {
                setEditingPost(post);
                setIsFormOpen(true);
              }}
              onDelete={() => handleDeletePost(post)}
              onCommentCountDelta={(delta) => handleCommentCountDelta(post.id, delta)}
              onError={(msg) => setError(msg)}
              onToast={notifyToast}
            />
          ))}
        </div>
      )}

      {/* Create / Edit Modal (Team Leaders & Executives only) */}
      {canCreate && (
        <ContractCelebrationFormModal
          isOpen={isFormOpen}
          actor={profile}
          projectSites={projectSites}
          employees={employees}
          editingPost={editingPost}
          onClose={() => {
            setIsFormOpen(false);
            setEditingPost(null);
          }}
          onSaved={handlePostSaved}
        />
      )}
    </div>
  );
};

interface CardProps {
  post: ContractCelebration;
  viewer: UserProfile;
  reacted: boolean;
  highlighted: boolean;
  commentsOpen: boolean;
  onToggleComments: () => void;
  onToggleReaction: () => Promise<void>;
  onEdit: () => void;
  onDelete: () => Promise<void>;
  onCommentCountDelta: (delta: number) => void;
  onError: (msg: string) => void;
  onToast: (msg: string) => void;
}

const ContractCelebrationCard: React.FC<CardProps> = ({
  post,
  viewer,
  reacted,
  highlighted,
  commentsOpen,
  onToggleComments,
  onToggleReaction,
  onEdit,
  onDelete,
  onCommentCountDelta,
  onError,
  onToast,
}) => {
  const canModify = canModifyCelebrationPost(viewer, post);
  const showNewLabel = isNewContractPost(post.createdAt);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reacting, setReacting] = useState(false);
  const [imageError, setImageError] = useState(false);

  // Comments state
  const [comments, setComments] = useState<ContractCelebrationComment[]>([]);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const reactionLockRef = useRef(false);

  useEffect(() => {
    setImageError(false);
  }, [post.imageUrl]);

  const loadComments = async () => {
    setLoadingComments(true);
    try {
      const list = await getPostComments(post.id);
      setComments(list);
      setCommentsLoaded(true);
    } catch (err) {
      console.error('Failed to load comments:', err);
      onError('댓글을 불러오는 중 오류가 발생했습니다.');
    } finally {
      setLoadingComments(false);
    }
  };

  useEffect(() => {
    if (commentsOpen && !commentsLoaded) {
      loadComments();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commentsOpen, commentsLoaded, post.id]);

  const handleReactionClick = async () => {
    if (reactionLockRef.current || reacting) return;
    reactionLockRef.current = true;
    setReacting(true);
    try {
      await onToggleReaction();
    } finally {
      reactionLockRef.current = false;
      setReacting(false);
    }
  };

  const handleConfirmDeletePost = async () => {
    setDeleting(true);
    try {
      await onDelete();
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingComment || !newComment.trim()) return;
    setSubmittingComment(true);
    try {
      const created = await addCelebrationComment(post.id, newComment, viewer);
      setComments((prev) => [...prev, created]);
      setCommentsLoaded(true);
      setNewComment('');
      onCommentCountDelta(1);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '댓글 등록 중 오류가 발생했습니다.';
      onError(msg);
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleSaveCommentEdit = async (commentId: string) => {
    if (!editingCommentText.trim()) return;
    try {
      const updated = await updateCelebrationComment(commentId, editingCommentText, viewer);
      setComments((prev) => prev.map((c) => (c.id === commentId ? updated : c)));
      setEditingCommentId(null);
      setEditingCommentText('');
      onToast('댓글이 수정되었습니다.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '댓글 수정 중 오류가 발생했습니다.';
      onError(msg);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await deleteCelebrationComment(commentId, post.id, viewer);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setDeletingCommentId(null);
      onCommentCountDelta(-1);
      onToast('댓글이 삭제되었습니다.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '댓글 삭제 중 오류가 발생했습니다.';
      onError(msg);
    }
  };

  return (
    <article
      id={`celebration-post-${post.id}`}
      className={`overflow-hidden rounded-2xl border bg-white transition-colors ${
        highlighted
          ? 'border-amber-400 ring-2 ring-amber-200'
          : 'border-slate-200'
      }`}
    >
      {/* Top News Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
          <span className="font-bold tracking-[0.12em] text-[#0F1E36]">
            VAMOS CONTRACT NEWS
          </span>
          {showNewLabel && (
            <>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-bold tracking-wider text-amber-700">NEW CONTRACT</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <span className="tabular-nums">{formatDateTime(post.createdAt)}</span>
          {canModify && (
            <div className="ml-1 flex items-center gap-1 border-l border-slate-200 pl-2">
              <button
                type="button"
                onClick={onEdit}
                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#0F1E36] cursor-pointer"
                title="게시물 수정"
                aria-label="게시물 수정"
              >
                <Edit3 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                title="게시물 삭제"
                aria-label="게시물 삭제"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Inline Delete Confirmation */}
      {confirmDelete && (
        <div className="flex flex-col gap-3 border-b border-rose-200 bg-rose-50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-xs font-medium text-rose-900">
            이 게시물을 삭제하면 관련 댓글, 축하 기록, 알림도 함께 정리됩니다. (기존 실적 데이터는 유지)
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
            >
              취소
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDeletePost}
              className="min-h-[36px] rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {deleting ? '삭제 중...' : '삭제 확정'}
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="space-y-4 px-5 py-5 sm:px-6">
        <div className="space-y-1">
          <h2 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
            🎉 계약을 축하합니다!
          </h2>
          <p className="text-xs text-slate-500">
            작성: {post.authorName}
            {post.authorPosition ? ` ${post.authorPosition}` : ''}
            {post.authorTeam ? ` · ${post.authorTeam}` : ''}
          </p>
        </div>

        {/* Highlighted Site & Unit Block */}
        <div className="relative overflow-hidden rounded-xl bg-[#0F1E36] px-5 py-4 text-white sm:px-6 sm:py-5">
          {/* Official VAMOS Gold V Symbol Watermark (cropped top-left, 7% opacity) */}
          <img
            src="/assets/vamos-logo-256.webp"
            alt=""
            aria-hidden="true"
            width={256}
            height={256}
            loading="lazy"
            decoding="async"
            className="pointer-events-none absolute -top-14 -left-10 h-48 w-48 object-contain opacity-[0.07] select-none sm:-top-20 sm:-left-14 sm:h-64 sm:w-64"
          />

          <div className="relative z-10">
            {/* Top Row: Left Site Name / Right Contract Unit (Strict Left-Right Separation) */}
            <div className="flex items-start justify-between gap-4 sm:gap-6">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium tracking-wide text-amber-300/90">
                  분양 현장
                </div>
                <div className="mt-1 break-keep text-base font-bold leading-snug tracking-tight text-white sm:text-xl">
                  {post.siteName}
                </div>
              </div>

              <div className="shrink-0 text-right">
                <div className="text-[11px] font-medium tracking-wide text-slate-300">
                  계약 호수
                </div>
                <div className="mt-0.5 font-mono text-xl font-black leading-tight tracking-tight tabular-nums text-[#F5C557] sm:text-[26px]">
                  {post.unitNumber}
                </div>
              </div>
            </div>

            {/* Center Spotlight: Contract Manager (only when present for legacy compatibility) */}
            {post.contractManagerName && (
              <div className="mt-4 rounded-lg border border-amber-300/20 bg-gradient-to-r from-amber-300/[0.09] via-amber-300/[0.03] to-transparent px-4 py-3">
                <div className="text-[10px] font-semibold tracking-[0.18em] text-amber-300/90 uppercase">
                  CONTRACT MANAGER
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-lg font-extrabold tracking-tight text-amber-200 sm:text-[21px]">
                    {post.contractManagerName}
                    {post.contractManagerPosition ? ` ${post.contractManagerPosition}` : ''}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-slate-300">
                  {post.contractManagerTeam
                    ? `${post.contractManagerTeam} · 계약 담당자`
                    : '계약 담당자'}
                </div>
              </div>
            )}

            {/* Bottom Row: Primary Counselor, Contract Manager, Secondary Counselor, Contract Date */}
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-slate-700/75 pt-3 text-xs leading-relaxed text-slate-200">
              <span>
                <span className="text-slate-400">1차 상담사 </span>
                <strong className="font-semibold text-white">
                  {post.primaryCounselorName}
                  {post.primaryCounselorPosition ? ` ${post.primaryCounselorPosition}` : ''}
                </strong>
                {post.primaryCounselorTeam ? (
                  <span className="text-slate-400"> ({post.primaryCounselorTeam})</span>
                ) : null}
              </span>

              {post.contractManagerName && (
                <>
                  <span aria-hidden="true" className="text-slate-600">|</span>
                  <span>
                    <span className="text-slate-400">계약 담당자 </span>
                    <strong className="font-semibold text-amber-200">
                      {post.contractManagerName}
                      {post.contractManagerPosition ? ` ${post.contractManagerPosition}` : ''}
                    </strong>
                    {post.contractManagerTeam ? (
                      <span className="text-slate-400"> ({post.contractManagerTeam})</span>
                    ) : null}
                  </span>
                </>
              )}

              {post.secondaryCounselorName && (
                <>
                  <span aria-hidden="true" className="text-slate-600">|</span>
                  <span>
                    <span className="text-slate-400">2차 상담사 </span>
                    <strong className="font-semibold text-white">
                      {post.secondaryCounselorName}
                      {post.secondaryCounselorPosition ? ` ${post.secondaryCounselorPosition}` : ''}
                    </strong>
                    {post.secondaryCounselorTeam ? (
                      <span className="text-slate-400"> ({post.secondaryCounselorTeam})</span>
                    ) : null}
                  </span>
                </>
              )}

              <span aria-hidden="true" className="text-slate-600">|</span>
              <span className="tabular-nums">
                <span className="text-slate-400">계약일 </span>
                <strong className="font-semibold text-white">{post.contractDate}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Optional Image */}
        {post.imageUrl && (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            {imageError ? (
              <div className="flex h-44 flex-col items-center justify-center gap-1.5 text-slate-400">
                <ImageIcon className="h-6 w-6" />
                <span className="text-xs">이미지를 표시할 수 없습니다.</span>
              </div>
            ) : (
              <img
                src={post.imageUrl}
                alt={`${post.siteName} ${post.unitNumber} 계약 축하 이미지`}
                referrerPolicy="no-referrer"
                onError={() => setImageError(true)}
                className="max-h-[420px] w-full object-cover"
              />
            )}
          </div>
        )}

        {/* Optional Message */}
        {post.message && (
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
            {post.message}
          </p>
        )}

        {/* Actions Bar */}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3.5">
          <button
            type="button"
            disabled={reacting}
            onClick={handleReactionClick}
            aria-pressed={reacted}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
              reacted
                ? 'border-[#0F1E36] bg-[#0F1E36] text-amber-300'
                : 'border-slate-300 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50/60'
            }`}
          >
            <span>🎉 축하합니다</span>
            <span
              className={`tabular-nums ${
                reacted ? 'text-amber-200' : 'text-slate-500'
              }`}
            >
              {post.reactionCount || 0}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleComments}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              commentsOpen
                ? 'border-slate-900 bg-slate-100 text-slate-900'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>댓글</span>
            <span className="tabular-nums text-slate-500">{post.commentCount || 0}</span>
          </button>
        </div>
      </div>

      {/* Comments Section */}
      {commentsOpen && (
        <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-4 sm:px-6 space-y-3.5">
          {loadingComments ? (
            <div className="py-4 text-center text-xs text-slate-400">댓글을 불러오는 중...</div>
          ) : comments.length === 0 ? (
            <div className="py-3 text-center text-xs text-slate-400">
              첫 축하 댓글을 남겨보세요.
            </div>
          ) : (
            <div className="divide-y divide-slate-200/70">
              {comments.map((comment) => {
                const canModifyComment = canModifyCelebrationComment(viewer, comment);
                const isEditing = editingCommentId === comment.id;
                const isDeleting = deletingCommentId === comment.id;

                return (
                  <div key={comment.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-1.5 text-xs">
                        <span className="font-bold text-slate-900">{comment.authorName}</span>
                        {comment.authorPosition && (
                          <span className="text-slate-500">{comment.authorPosition}</span>
                        )}
                        {comment.authorTeam && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="text-slate-500">{comment.authorTeam}</span>
                          </>
                        )}
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-[11px] tabular-nums text-slate-400">
                          {formatDateTime(comment.createdAt)}
                        </span>
                        {comment.isEdited && (
                          <span className="text-[11px] text-slate-400">(수정됨)</span>
                        )}
                      </div>

                      {canModifyComment && !isEditing && !isDeleting && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCommentId(comment.id);
                              setEditingCommentText(comment.content);
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                            title="댓글 수정"
                            aria-label="댓글 수정"
                          >
                            <Edit3 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingCommentId(comment.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 cursor-pointer"
                            title="댓글 삭제"
                            aria-label="댓글 삭제"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          type="text"
                          value={editingCommentText}
                          maxLength={1000}
                          onChange={(e) => setEditingCommentText(e.target.value)}
                          className="min-h-[36px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-[#0F1E36]"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveCommentEdit(comment.id)}
                          aria-label="댓글 수정 저장"
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#0F1E36] px-3 py-1.5 text-xs font-bold text-amber-300 cursor-pointer whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>저장</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCommentId(null);
                            setEditingCommentText('');
                          }}
                          aria-label="댓글 수정 취소"
                          className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-600 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
                        {comment.content}
                      </p>
                    )}

                    {isDeleting && (
                      <div className="mt-2 flex items-center gap-2 text-[11px]">
                        <span className="text-rose-700">댓글을 삭제하시겠습니까?</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(comment.id)}
                          className="rounded bg-rose-600 px-2.5 py-1 font-bold text-white cursor-pointer"
                        >
                          삭제
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingCommentId(null)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-600 cursor-pointer"
                        >
                          취소
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Add Comment Composer */}
          <form onSubmit={handleAddComment} className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={newComment}
              maxLength={1000}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder="축하 댓글을 입력해 주세요."
              className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36]"
            />
            <button
              type="submit"
              disabled={submittingComment || !newComment.trim()}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0F1E36] px-4 py-2 text-xs font-bold text-amber-300 transition-colors hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              <span>등록</span>
            </button>
          </form>
        </div>
      )}
    </article>
  );
};
