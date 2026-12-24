import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  RefreshCw,
  RotateCcw,
  Heart,
  MessageSquare,
  Pin,
  EyeOff,
  Image as ImageIcon,
  LayoutList,
  Rows3,
  LayoutGrid,
  Settings2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  computeLoungePopularityScore,
  deleteLoungePost,
  getLoungeCategories,
  getLoungePosts,
  getMyLoungeReactionPostIds,
  isLoungeAdmin,
  setLoungePostStatus,
  toggleLoungeReaction,
  togglePinLoungePost,
} from '../../services/vamosLounge';
import type {
  LoungeCategory,
  LoungePost,
  LoungeSortMode,
  LoungeViewMode,
  UserProfile,
} from '../../types';
import { LoungeMediaImage } from './LoungeMediaImage';
import { LoungePostFormModal } from './LoungePostFormModal';
import { LoungePostDetailModal } from './LoungePostDetailModal';
import { LoungeCategoryModal } from './LoungeCategoryModal';

interface VamosLoungeViewProps {
  onShowToast?: (msg: string) => void;
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}.${mm}.${dd}`;
  } catch {
    return iso;
  }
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

export const VamosLoungeView: React.FC<VamosLoungeViewProps> = ({ onShowToast }) => {
  const { profile } = useAuth();
  const [posts, setPosts] = useState<LoungePost[]>([]);
  const [categories, setCategories] = useState<LoungeCategory[]>([]);
  const [myReactions, setMyReactions] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & view state
  const [viewMode, setViewMode] = useState<LoungeViewMode>('all');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [sortMode, setSortMode] = useState<LoungeSortMode>('latest');
  const [searchKeyword, setSearchKeyword] = useState('');

  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<LoungePost | null>(null);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [initialLightboxIdx, setInitialLightboxIdx] = useState<number | null>(null);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);

  // Toast fallback
  const [localToast, setLocalToast] = useState<string | null>(null);
  const notifyToast = (msg: string) => {
    if (onShowToast) {
      onShowToast(msg);
      return;
    }
    setLocalToast(msg);
    setTimeout(() => setLocalToast(null), 3000);
  };

  const isAdmin = isLoungeAdmin(profile);

  const loadLounge = async () => {
    if (!profile) return;
    setLoading(true);
    setError(null);
    try {
      const [catList, postList, reactedSet] = await Promise.all([
        getLoungeCategories(isAdmin),
        getLoungePosts(profile, 150),
        getMyLoungeReactionPostIds(profile.uid),
      ]);
      setCategories(catList);
      setPosts(postList);
      setMyReactions(reactedSet);
    } catch (err) {
      console.error('Failed to load VAMOS LOUNGE:', err);
      setError('바모스 라운지 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLounge();
    const handleUpdated = () => loadLounge();
    window.addEventListener('vamos_lounge_updated', handleUpdated);
    return () => window.removeEventListener('vamos_lounge_updated', handleUpdated);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, isAdmin]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [categories]);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.isActive),
    [categories]
  );

  const getCategoryLabel = (post: LoungePost): string =>
    categoryMap.get(post.categoryId) || post.categoryNameSnapshot || '자유게시판';

  const visiblePosts = useMemo(() => {
    const kw = searchKeyword.trim().toLowerCase();
    const filtered = posts.filter((post) => {
      if (!isAdmin && post.status === 'hidden') return false;
      if (selectedCategoryId !== 'all' && post.categoryId !== selectedCategoryId) {
        return false;
      }
      if (kw) {
        const haystack = [
          post.title,
          post.content,
          post.authorName,
          post.authorTeam,
          getCategoryLabel(post),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(kw)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      // Pinned posts always appear first
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      if (sortMode === 'popular') {
        const scoreDiff =
          computeLoungePopularityScore(b) - computeLoungePopularityScore(a);
        if (Math.abs(scoreDiff) > 0.0001) return scoreDiff;
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts, selectedCategoryId, searchKeyword, sortMode, isAdmin, categoryMap]);

  const selectedPost = useMemo(
    () => (selectedPostId ? posts.find((p) => p.postId === selectedPostId) || null : null),
    [posts, selectedPostId]
  );

  const photoPostCount = useMemo(
    () => posts.filter((p) => p.imageUrls.length > 0 && (isAdmin || p.status !== 'hidden')).length,
    [posts, isAdmin]
  );
  const totalLikes = useMemo(
    () => posts.reduce((sum, p) => sum + (p.likeCount || 0), 0),
    [posts]
  );
  const hasActiveFilter =
    selectedCategoryId !== 'all' || searchKeyword.trim() !== '' || sortMode !== 'latest';

  const handleResetFilters = () => {
    setSelectedCategoryId('all');
    setSearchKeyword('');
    setSortMode('latest');
  };

  const handleOpenDetail = (postId: string, lightboxIdx: number | null = null) => {
    setInitialLightboxIdx(lightboxIdx);
    setSelectedPostId(postId);
  };

  const handlePostSaved = (saved: LoungePost, isEdit: boolean) => {
    setPosts((prev) => {
      if (isEdit) return prev.map((p) => (p.postId === saved.postId ? saved : p));
      return [saved, ...prev.filter((p) => p.postId !== saved.postId)];
    });
    notifyToast(isEdit ? '게시물이 수정되었습니다.' : '새 게시물이 등록되었습니다.');
  };

  const handleToggleReaction = async (post: LoungePost) => {
    if (!profile) return;
    const res = await toggleLoungeReaction(post.postId, profile);
    setMyReactions((prev) => {
      const next = new Set(prev);
      if (res.reacted) next.add(post.postId);
      else next.delete(post.postId);
      return next;
    });
    setPosts((prev) =>
      prev.map((p) => (p.postId === post.postId ? { ...p, likeCount: res.likeCount } : p))
    );
  };

  const handleDeletePost = async (post: LoungePost) => {
    if (!profile) return;
    await deleteLoungePost(post.postId, profile);
    setPosts((prev) => prev.filter((p) => p.postId !== post.postId));
    notifyToast('게시물과 연결된 사진·댓글·공감 기록이 삭제되었습니다.');
  };

  const handleTogglePin = async (post: LoungePost) => {
    if (!profile) return;
    const nextPinned = !post.isPinned;
    try {
      await togglePinLoungePost(post.postId, nextPinned, profile);
      setPosts((prev) =>
        prev.map((p) => (p.postId === post.postId ? { ...p, isPinned: nextPinned } : p))
      );
      notifyToast(nextPinned ? '게시물을 상단에 고정했습니다.' : '상단 고정을 해제했습니다.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '고정 설정 중 오류가 발생했습니다.');
    }
  };

  const handleToggleHidden = async (post: LoungePost) => {
    if (!profile) return;
    const nextStatus = post.status === 'hidden' ? 'published' : 'hidden';
    try {
      await setLoungePostStatus(post.postId, nextStatus, profile);
      setPosts((prev) =>
        prev.map((p) => (p.postId === post.postId ? { ...p, status: nextStatus } : p))
      );
      notifyToast(
        nextStatus === 'hidden'
          ? '게시물을 숨김 처리했습니다. (일반 직원에게 비노출)'
          : '게시물 숨김을 해제했습니다.'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '숨김 처리 중 오류가 발생했습니다.');
    }
  };

  const handleCommentCountDelta = (postId: string, delta: number) => {
    setPosts((prev) =>
      prev.map((p) =>
        p.postId === postId
          ? { ...p, commentCount: Math.max(0, (p.commentCount || 0) + delta) }
          : p
      )
    );
  };

  if (!profile) return null;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {localToast && (
        <div className="fixed top-5 right-5 z-50 rounded-xl border border-amber-400/40 bg-[#0F1E36] px-4 py-3 text-xs font-semibold text-white shadow-xl">
          {localToast}
        </div>
      )}

      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#0F1E36] p-5 text-white sm:p-6">
        <img
          src="/assets/vamos-logo-256.webp"
          alt=""
          aria-hidden="true"
          width={256}
          height={256}
          loading="lazy"
          decoding="async"
          className="pointer-events-none absolute -top-16 -left-12 h-56 w-56 object-contain opacity-[0.06] select-none sm:-top-20 sm:-left-14 sm:h-64 sm:w-64"
        />

        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold tracking-[0.2em] text-amber-300">
              SHARE · CONNECT · TOGETHER
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              VAMOS LOUNGE
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-slate-300">
              <span>게시글 {posts.length}건</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>사진 게시물 {photoPostCount}건</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>누적 공감 {totalLikes}회</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadLounge()}
              aria-label="새로고침"
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>새로고침</span>
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={() => setIsCategoryModalOpen(true)}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-amber-300/30 bg-amber-300/10 px-3.5 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-300/20 cursor-pointer whitespace-nowrap"
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>카테고리 관리</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setEditingPost(null);
                setIsFormOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-[#0F1E36] transition-colors hover:bg-amber-300 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>새 게시물 작성</span>
            </button>
          </div>
        </div>
      </div>

      {/* View Mode Tabs + Category Filter + Search / Sort */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        {/* Top Row: View Mode Switch & Category Tabs */}
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="카테고리 선택"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedCategoryId === 'all'}
              onClick={() => setSelectedCategoryId('all')}
              className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                selectedCategoryId === 'all'
                  ? 'bg-[#0F1E36] text-amber-300'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
              }`}
            >
              전체 게시글
            </button>
            {activeCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={selectedCategoryId === cat.id}
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  selectedCategoryId === cat.id
                    ? 'bg-[#0F1E36] text-amber-300'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div
            className="inline-flex shrink-0 items-center self-start rounded-xl border border-slate-200 bg-slate-50 p-1 lg:self-auto"
            role="group"
            aria-label="보기 방식 전환"
          >
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'all'
                  ? 'bg-white text-[#0F1E36] shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <LayoutList className="h-3.5 w-3.5" />
              <span>통합</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'board'
                  ? 'bg-white text-[#0F1E36] shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Rows3 className="h-3.5 w-3.5" />
              <span>게시판형</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('feed')}
              className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'feed'
                  ? 'bg-white text-[#0F1E36] shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>사진 피드형</span>
            </button>
          </div>
        </div>

        {/* Bottom Row: Search, Sort, Reset */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              placeholder="제목, 내용, 작성자, 소속팀 검색"
              className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 outline-none focus:border-[#0F1E36] focus:ring-1 focus:ring-[#0F1E36]"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setSortMode('latest')}
                className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  sortMode === 'latest'
                    ? 'bg-[#0F1E36] text-amber-300'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                최신순
              </button>
              <button
                type="button"
                onClick={() => setSortMode('popular')}
                className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  sortMode === 'popular'
                    ? 'bg-[#0F1E36] text-amber-300'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                인기순
              </button>
            </div>

            <button
              type="button"
              disabled={!hasActiveFilter}
              onClick={handleResetFilters}
              title="필터 초기화"
              aria-label="필터 초기화"
              className="flex min-h-[40px] w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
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

      {/* Main Content Area */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="animate-pulse space-y-3 rounded-2xl border border-slate-200 bg-white p-5"
            >
              <div className="h-3 w-36 rounded bg-slate-200" />
              <div className="h-5 w-2/3 rounded bg-slate-200" />
              <div className="h-16 w-full rounded-xl bg-slate-100" />
            </div>
          ))}
        </div>
      ) : visiblePosts.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center">
          <div className="text-sm font-bold text-slate-900">
            {hasActiveFilter
              ? '검색 조건에 맞는 게시물이 없습니다.'
              : '아직 바모스 라운지에 등록된 게시물이 없습니다.'}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {hasActiveFilter
              ? '카테고리나 검색어를 변경해 다시 확인해 주세요.'
              : '첫 번째 일상, 칭찬, 정보 공유 글을 남겨 동료들과 소통을 시작해 보세요.'}
          </p>
          {hasActiveFilter ? (
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-4 inline-flex min-h-[40px] items-center rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              필터 초기화
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingPost(null);
                setIsFormOpen(true);
              }}
              className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0F1E36] px-4 py-2 text-xs font-bold text-amber-300 hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>첫 게시물 작성하기</span>
            </button>
          )}
        </div>
      ) : viewMode === 'board' ? (
        /* ② 게시판형 (Board Table / Compact List) */
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="hidden grid-cols-12 border-b border-slate-200 bg-slate-50 px-5 py-3 text-[11px] font-bold text-slate-500 md:grid">
            <div className="col-span-2">카테고리</div>
            <div className="col-span-5">제목</div>
            <div className="col-span-2">작성자 / 팀</div>
            <div className="col-span-1 text-center">작성일</div>
            <div className="col-span-1 text-center">댓글</div>
            <div className="col-span-1 text-center">공감</div>
          </div>

          <div className="divide-y divide-slate-100">
            {visiblePosts.map((post) => {
              const catName = getCategoryLabel(post);
              const reacted = myReactions.has(post.postId);

              return (
                <button
                  key={post.postId}
                  type="button"
                  onClick={() => handleOpenDetail(post.postId)}
                  className={`grid w-full grid-cols-1 gap-1.5 px-4 py-3.5 text-left transition-colors hover:bg-slate-50/90 cursor-pointer sm:px-5 md:grid-cols-12 md:items-center md:gap-2 ${
                    post.isPinned ? 'bg-amber-50/35' : ''
                  } ${post.status === 'hidden' ? 'opacity-65' : ''}`}
                >
                  <div className="flex items-center gap-1.5 md:col-span-2">
                    <span className="text-[11px] font-bold text-amber-800">{catName}</span>
                    {post.isPinned && (
                      <Pin className="h-3 w-3 text-amber-600 shrink-0" aria-label="상단 고정" />
                    )}
                    {post.status === 'hidden' && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-rose-600">
                        <EyeOff className="h-3 w-3" />
                        숨김
                      </span>
                    )}
                  </div>

                  <div className="flex min-w-0 items-center gap-2 md:col-span-5">
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {post.title}
                    </span>
                    {post.imageUrls.length > 0 && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium tabular-nums text-slate-400">
                        <ImageIcon className="h-3.5 w-3.5" />
                        {post.imageUrls.length}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-slate-600 md:col-span-2">
                    <span className="font-semibold text-slate-800">{post.authorName}</span>
                    {post.authorTeam && (
                      <span className="text-[11px] text-slate-400">{post.authorTeam}</span>
                    )}
                  </div>

                  <div className="hidden text-center text-[11px] tabular-nums text-slate-400 md:col-span-1 md:block">
                    {formatShortDate(post.createdAt)}
                  </div>
                  <div className="hidden text-center text-xs font-semibold tabular-nums text-slate-600 md:col-span-1 md:block">
                    {post.commentCount || 0}
                  </div>
                  <div
                    className={`hidden text-center text-xs font-semibold tabular-nums md:col-span-1 md:block ${
                      reacted ? 'text-[#0F1E36]' : 'text-slate-600'
                    }`}
                  >
                    {post.likeCount || 0}
                  </div>

                  {/* Mobile Metadata Footer */}
                  <div className="flex items-center gap-3 pt-0.5 text-[11px] tabular-nums text-slate-400 md:hidden">
                    <span>{formatShortDate(post.createdAt)}</span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3 w-3" />
                      {post.commentCount || 0}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 ${
                        reacted ? 'font-bold text-[#0F1E36]' : ''
                      }`}
                    >
                      <Heart className={`h-3 w-3 ${reacted ? 'fill-amber-400 text-amber-500' : ''}`} />
                      {post.likeCount || 0}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : viewMode === 'feed' ? (
        /* ③ 사진 피드형 (Instagram-style Photo-focused Cards) */
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {visiblePosts.map((post) => (
            <LoungeFeedCard
              key={post.postId}
              post={post}
              viewer={profile}
              categoryName={getCategoryLabel(post)}
              reacted={myReactions.has(post.postId)}
              onOpenDetail={(lbIdx) => handleOpenDetail(post.postId, lbIdx)}
              onToggleReaction={() => handleToggleReaction(post)}
              onError={(msg) => setError(msg)}
              compact={false}
            />
          ))}
        </div>
      ) : (
        /* ① 전체 통합 보기 (모든 게시글에 동일한 작성자 헤더·카드 디자인 적용, 이미지 영역만 조건부 표시) */
        <div className="space-y-4">
          {visiblePosts.map((post) => (
            <LoungeFeedCard
              key={post.postId}
              post={post}
              viewer={profile}
              categoryName={getCategoryLabel(post)}
              reacted={myReactions.has(post.postId)}
              onOpenDetail={(lbIdx) => handleOpenDetail(post.postId, lbIdx)}
              onToggleReaction={() => handleToggleReaction(post)}
              onError={(msg) => setError(msg)}
              compact={false}
            />
          ))}
        </div>
      )}

      {/* Post Form Modal */}
      <LoungePostFormModal
        isOpen={isFormOpen}
        actor={profile}
        categories={categories}
        editingPost={editingPost}
        defaultCategoryId={selectedCategoryId}
        onClose={() => {
          setIsFormOpen(false);
          setEditingPost(null);
        }}
        onSaved={handlePostSaved}
      />

      {/* Post Detail & Lightbox Modal */}
      <LoungePostDetailModal
        post={selectedPost}
        viewer={profile}
        categoryName={selectedPost ? getCategoryLabel(selectedPost) : ''}
        reacted={selectedPost ? myReactions.has(selectedPost.postId) : false}
        initialLightboxIndex={initialLightboxIdx}
        onClose={() => {
          setSelectedPostId(null);
          setInitialLightboxIdx(null);
        }}
        onToggleReaction={handleToggleReaction}
        onEdit={(post) => {
          setSelectedPostId(null);
          setEditingPost(post);
          setIsFormOpen(true);
        }}
        onDelete={handleDeletePost}
        onTogglePin={handleTogglePin}
        onToggleHidden={handleToggleHidden}
        onCommentCountDelta={handleCommentCountDelta}
        onToast={notifyToast}
      />

      {/* Admin Category Management Modal */}
      {isAdmin && (
        <LoungeCategoryModal
          isOpen={isCategoryModalOpen}
          actor={profile}
          categories={categories}
          onClose={() => setIsCategoryModalOpen(false)}
          onUpdated={(next) => setCategories(next)}
          onToast={notifyToast}
        />
      )}
    </div>
  );
};

/* -------------------------------------------------------------
 * Photo-First Feed Card (Multi-photo slider + caption + actions)
 * ------------------------------------------------------------- */
interface FeedCardProps {
  post: LoungePost;
  viewer: UserProfile;
  categoryName: string;
  reacted: boolean;
  compact: boolean;
  onOpenDetail: (lightboxIdx?: number | null) => void;
  onToggleReaction: () => Promise<void>;
  onError: (msg: string) => void;
}

const LoungeFeedCard: React.FC<FeedCardProps> = ({
  post,
  categoryName,
  reacted,
  onOpenDetail,
  onToggleReaction,
  onError,
}) => {
  const [slideIdx, setSlideIdx] = useState(0);
  const [reacting, setReacting] = useState(false);
  const reactionLockRef = useRef(false);
  const authorInitial = (post.authorName || 'V').slice(0, 1);

  const handleLikeClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (reactionLockRef.current || reacting) return;
    reactionLockRef.current = true;
    setReacting(true);
    try {
      await onToggleReaction();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : '공감 처리 중 오류가 발생했습니다.');
    } finally {
      reactionLockRef.current = false;
      setReacting(false);
    }
  };

  const imageCount = post.imageUrls.length;
  const safeIdx = slideIdx < imageCount ? slideIdx : 0;

  return (
    <article
      className={`flex flex-col overflow-hidden rounded-2xl border bg-white transition-colors ${
        post.isPinned ? 'border-amber-300' : 'border-slate-200'
      } ${post.status === 'hidden' ? 'opacity-70' : ''}`}
    >
      {/* Author Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0F1E36] text-xs font-bold text-amber-300">
            {authorInitial}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
              <span className="font-bold text-slate-900">{post.authorName}</span>
              {post.authorPosition && (
                <span className="text-[11px] font-medium text-slate-500">{post.authorPosition}</span>
              )}
              {post.authorTeam && (
                <span className="text-[11px] text-slate-500">
                  {post.authorPosition ? `· ${post.authorTeam}` : post.authorTeam}
                </span>
              )}
            </div>
            <div className="text-[11px] tabular-nums text-slate-400">
              {formatDateTime(post.createdAt)}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 text-[11px]">
          {post.isPinned && (
            <Pin className="h-3.5 w-3.5 text-amber-600" aria-label="상단 고정" />
          )}
          {post.status === 'hidden' && (
            <span className="inline-flex items-center gap-0.5 font-semibold text-rose-600">
              <EyeOff className="h-3 w-3" />
              숨김
            </span>
          )}
          <span className="font-bold text-amber-800">{categoryName}</span>
        </div>
      </div>

      {/* Photo Stage */}
      {imageCount > 0 && (
        <div className="relative bg-slate-100">
          <LoungeMediaImage
            src={post.imageUrls[safeIdx]}
            alt={`${post.title} 사진 ${safeIdx + 1}`}
            onClick={() => onOpenDetail(safeIdx)}
            className="aspect-[4/3] max-h-[440px] w-full object-cover cursor-zoom-in"
          />

          {imageCount > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSlideIdx((prev) => (prev - 1 + imageCount) % imageCount);
                }}
                aria-label="이전 사진"
                className="absolute top-1/2 left-2.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-[#0F1E36]/70 text-white hover:bg-[#0F1E36] cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSlideIdx((prev) => (prev + 1) % imageCount);
                }}
                aria-label="다음 사진"
                className="absolute top-1/2 right-2.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-[#0F1E36]/70 text-white hover:bg-[#0F1E36] cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <div className="pointer-events-none absolute top-3 right-3 rounded-full bg-[#0F1E36]/75 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                {safeIdx + 1} / {imageCount}
              </div>
            </>
          )}
        </div>
      )}

      {/* Body */}
      <button
        type="button"
        onClick={() => onOpenDetail(null)}
        className={`flex-1 space-y-1.5 px-4 pt-3.5 pb-3 text-left cursor-pointer sm:px-5 ${
          imageCount === 0 ? 'border-t border-slate-100' : ''
        }`}
      >
        <h3 className="text-[15px] font-bold leading-snug tracking-tight text-slate-900">
          {post.title}
        </h3>
        <p className="line-clamp-3 whitespace-pre-wrap text-xs leading-relaxed text-slate-600">
          {post.content}
        </p>
      </button>

      {/* Actions */}
      <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={reacting}
            onClick={handleLikeClick}
            aria-pressed={reacted}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 ${
              reacted
                ? 'border-[#0F1E36] bg-[#0F1E36] text-amber-300'
                : 'border-slate-200 bg-white text-slate-600 hover:border-amber-400 hover:bg-amber-50/50'
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${reacted ? 'fill-amber-300 text-amber-300' : ''}`} />
            <span className="tabular-nums">{post.likeCount || 0}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenDetail(null)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span className="tabular-nums">{post.commentCount || 0}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onOpenDetail(null)}
          className="text-xs font-semibold text-slate-500 hover:text-[#0F1E36] cursor-pointer"
        >
          상세 보기
        </button>
      </div>
    </article>
  );
};

