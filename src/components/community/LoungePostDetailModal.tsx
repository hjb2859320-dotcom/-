import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Heart,
  MessageSquare,
  Edit3,
  Trash2,
  Pin,
  PinOff,
  EyeOff,
  Eye,
  Send,
  Check,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
} from 'lucide-react';
import {
  addLoungeComment,
  canModifyLoungeComment,
  canModifyLoungePost,
  deleteLoungeComment,
  getLoungeComments,
  isLoungeAdmin,
  updateLoungeComment,
} from '../../services/vamosLounge';
import type { LoungeComment, LoungePost, UserProfile } from '../../types';
import { LoungeMediaImage } from './LoungeMediaImage';

interface LoungePostDetailModalProps {
  post: LoungePost | null;
  viewer: UserProfile;
  categoryName: string;
  reacted: boolean;
  initialLightboxIndex?: number | null;
  onClose: () => void;
  onToggleReaction: (post: LoungePost) => Promise<void>;
  onEdit: (post: LoungePost) => void;
  onDelete: (post: LoungePost) => Promise<void>;
  onTogglePin: (post: LoungePost) => Promise<void>;
  onToggleHidden: (post: LoungePost) => Promise<void>;
  onCommentCountDelta: (postId: string, delta: number) => void;
  onToast: (msg: string) => void;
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

export const LoungePostDetailModal: React.FC<LoungePostDetailModalProps> = ({
  post,
  viewer,
  categoryName,
  reacted,
  initialLightboxIndex = null,
  onClose,
  onToggleReaction,
  onEdit,
  onDelete,
  onTogglePin,
  onToggleHidden,
  onCommentCountDelta,
  onToast,
}) => {
  const [comments, setComments] = useState<LoungeComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);

  const [confirmDeletePost, setConfirmDeletePost] = useState(false);
  const [deletingPost, setDeletingPost] = useState(false);
  const [reacting, setReacting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const reactionLockRef = useRef(false);

  useEffect(() => {
    if (!post) return;
    setError(null);
    setConfirmDeletePost(false);
    setActiveImageIdx(0);
    setLightboxIndex(
      initialLightboxIndex !== null && initialLightboxIndex < post.imageUrls.length
        ? initialLightboxIndex
        : null
    );
    setEditingCommentId(null);
    setDeletingCommentId(null);
    setNewComment('');

    let cancelled = false;
    setLoadingComments(true);
    getLoungeComments(post.postId)
      .then((list) => {
        if (!cancelled) setComments(list);
      })
      .catch(() => {
        if (!cancelled) setError('댓글을 불러오는 중 오류가 발생했습니다.');
      })
      .finally(() => {
        if (!cancelled) setLoadingComments(false);
      });

    return () => {
      cancelled = true;
    };
  }, [post?.postId, initialLightboxIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxIndex !== null) {
          setLightboxIndex(null);
        } else {
          onClose();
        }
      } else if (lightboxIndex !== null && post && post.imageUrls.length > 1) {
        if (e.key === 'ArrowLeft') {
          setLightboxIndex((prev) =>
            prev === null ? null : (prev - 1 + post.imageUrls.length) % post.imageUrls.length
          );
        } else if (e.key === 'ArrowRight') {
          setLightboxIndex((prev) =>
            prev === null ? null : (prev + 1) % post.imageUrls.length
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, post, onClose]);

  if (!post) return null;

  const isAdmin = isLoungeAdmin(viewer);
  const canModify = canModifyLoungePost(viewer, post);
  const hasImages = post.imageUrls.length > 0;
  const authorInitial = (post.authorName || 'V').slice(0, 1);

  const handleReaction = async () => {
    if (reactionLockRef.current || reacting) return;
    reactionLockRef.current = true;
    setReacting(true);
    setError(null);
    try {
      await onToggleReaction(post);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '공감 처리 중 오류가 발생했습니다.');
    } finally {
      reactionLockRef.current = false;
      setReacting(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingComment || !newComment.trim()) return;
    setSubmittingComment(true);
    setError(null);
    try {
      const created = await addLoungeComment(post.postId, newComment, viewer);
      setComments((prev) => [...prev, created]);
      setNewComment('');
      onCommentCountDelta(post.postId, 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '댓글 등록 중 오류가 발생했습니다.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleSaveCommentEdit = async (commentId: string) => {
    if (!editingCommentText.trim()) return;
    setError(null);
    try {
      const updated = await updateLoungeComment(commentId, editingCommentText, viewer);
      setComments((prev) => prev.map((c) => (c.id === commentId ? updated : c)));
      setEditingCommentId(null);
      setEditingCommentText('');
      onToast('댓글이 수정되었습니다.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '댓글 수정 중 오류가 발생했습니다.');
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    setError(null);
    try {
      await deleteLoungeComment(commentId, post.postId, viewer);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setDeletingCommentId(null);
      onCommentCountDelta(post.postId, -1);
      onToast('댓글이 삭제되었습니다.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '댓글 삭제 중 오류가 발생했습니다.');
    }
  };

  const handleConfirmDeletePost = async () => {
    setDeletingPost(true);
    setError(null);
    try {
      await onDelete(post);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '게시물 삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingPost(false);
      setConfirmDeletePost(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1E36]/70 p-2.5 sm:p-5 backdrop-blur-xs"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lounge-detail-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          {/* Header */}
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-[#0F1E36] px-5 py-3.5 text-white">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="font-bold tracking-[0.12em] text-amber-300">{categoryName}</span>
              {post.isPinned && (
                <>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-200">
                    <Pin className="h-3 w-3" />
                    상단 고정
                  </span>
                </>
              )}
              {post.status === 'hidden' && (
                <>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-rose-300">
                    <EyeOff className="h-3 w-3" />
                    숨김 게시물
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto">
            {error && (
              <div className="mx-5 mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Author & Title Block */}
            <div className="space-y-4 px-5 pt-5 pb-4 sm:px-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0F1E36] text-sm font-bold text-amber-300">
                    {authorInitial}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-baseline gap-x-1.5 text-sm">
                      <span className="font-bold text-slate-900">{post.authorName}</span>
                      {post.authorPosition && (
                        <span className="text-xs font-medium text-slate-500">{post.authorPosition}</span>
                      )}
                      {post.authorTeam && (
                        <span className="text-xs text-slate-500">· {post.authorTeam}</span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                      등록 {formatDateTime(post.createdAt)}
                      {post.isEdited && post.updatedAt && (
                        <span> · 수정 {formatDateTime(post.updatedAt)}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Admin & Author Actions */}
                {(canModify || isAdmin) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => onTogglePin(post)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                          title={post.isPinned ? '고정 해제' : '상단 고정'}
                        >
                          {post.isPinned ? (
                            <>
                              <PinOff className="h-3.5 w-3.5 text-amber-600" />
                              <span>고정 해제</span>
                            </>
                          ) : (
                            <>
                              <Pin className="h-3.5 w-3.5 text-slate-500" />
                              <span>상단 고정</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleHidden(post)}
                          className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                            post.status === 'hidden'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {post.status === 'hidden' ? (
                            <>
                              <Eye className="h-3.5 w-3.5" />
                              <span>숨김 해제</span>
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3.5 w-3.5" />
                              <span>숨김 처리</span>
                            </>
                          )}
                        </button>
                      </>
                    )}

                    {canModify && (
                      <>
                        <button
                          type="button"
                          onClick={() => onEdit(post)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>수정</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePost(true)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>삭제</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {confirmDeletePost && (
                <div className="flex flex-col gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs font-medium text-rose-900">
                    게시물을 삭제하면 연결된 사진, 댓글, 공감 기록도 함께 삭제됩니다.
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePost(false)}
                      className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      disabled={deletingPost}
                      onClick={handleConfirmDeletePost}
                      className="min-h-[34px] rounded-lg bg-rose-600 px-3 py-1 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-60 cursor-pointer"
                    >
                      {deletingPost ? '삭제 중...' : '삭제 확정'}
                    </button>
                  </div>
                </div>
              )}

              <h2
                id="lounge-detail-title"
                className="text-lg font-bold leading-snug tracking-tight text-slate-900 sm:text-xl"
              >
                {post.title}
              </h2>

              <p className="whitespace-pre-wrap text-sm leading-7 text-slate-700">
                {post.content}
              </p>
            </div>

            {/* Photos Section */}
            {hasImages && (
              <div className="space-y-2.5 px-5 pb-4 sm:px-6">
                <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950/5">
                  <LoungeMediaImage
                    src={post.imageUrls[activeImageIdx] || post.imageUrls[0]}
                    alt={`${post.title} 사진 ${activeImageIdx + 1}`}
                    onClick={() => setLightboxIndex(activeImageIdx)}
                    className="max-h-[460px] w-full object-contain bg-slate-900/5 cursor-zoom-in"
                  />

                  {post.imageUrls.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveImageIdx(
                            (prev) => (prev - 1 + post.imageUrls.length) % post.imageUrls.length
                          )
                        }
                        aria-label="이전 사진"
                        className="absolute top-1/2 left-2.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#0F1E36]/75 text-white hover:bg-[#0F1E36] cursor-pointer"
                      >
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveImageIdx((prev) => (prev + 1) % post.imageUrls.length)
                        }
                        aria-label="다음 사진"
                        className="absolute top-1/2 right-2.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#0F1E36]/75 text-white hover:bg-[#0F1E36] cursor-pointer"
                      >
                        <ChevronRight className="h-5 w-5" />
                      </button>
                      <div className="absolute right-3 bottom-3 rounded-full bg-[#0F1E36]/75 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-white">
                        {activeImageIdx + 1} / {post.imageUrls.length}
                      </div>
                    </>
                  )}
                </div>

                {post.imageUrls.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {post.imageUrls.map((url, idx) => (
                      <button
                        key={url}
                        type="button"
                        onClick={() => setActiveImageIdx(idx)}
                        className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 transition-colors cursor-pointer ${
                          idx === activeImageIdx
                            ? 'border-[#0F1E36]'
                            : 'border-transparent opacity-65 hover:opacity-100'
                        }`}
                      >
                        <LoungeMediaImage
                          src={url}
                          alt={`미리보기 ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Like & Comment Summary */}
            <div className="flex flex-wrap items-center gap-2 border-y border-slate-100 px-5 py-3 sm:px-6">
              <button
                type="button"
                disabled={reacting}
                onClick={handleReaction}
                aria-pressed={reacted}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                  reacted
                    ? 'border-[#0F1E36] bg-[#0F1E36] text-amber-300'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50/50'
                }`}
              >
                <Heart className={`h-4 w-4 ${reacted ? 'fill-amber-300 text-amber-300' : ''}`} />
                <span>좋아요</span>
                <span className="tabular-nums">{post.likeCount || 0}</span>
              </button>

              <div className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-600">
                <MessageSquare className="h-4 w-4" />
                <span>댓글</span>
                <span className="tabular-nums text-slate-900">{comments.length || post.commentCount || 0}</span>
              </div>
            </div>

            {/* Comments List */}
            <div className="bg-slate-50/70 px-5 py-4 sm:px-6 space-y-3.5">
              {loadingComments ? (
                <div className="py-6 text-center text-xs text-slate-400">댓글을 불러오는 중...</div>
              ) : comments.length === 0 ? (
                <div className="py-5 text-center text-xs text-slate-400">
                  첫 댓글로 이야기를 이어가 보세요.
                </div>
              ) : (
                <div className="divide-y divide-slate-200/70">
                  {comments.map((comment) => {
                    const canModComment = canModifyLoungeComment(viewer, comment);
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

                          {canModComment && !isEditing && !isDeleting && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCommentId(comment.id);
                                  setEditingCommentText(comment.content);
                                }}
                                aria-label="댓글 수정"
                                className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingCommentId(comment.id)}
                                aria-label="댓글 삭제"
                                className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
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
                              aria-label="수정 취소"
                              className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-300 bg-white px-2.5 text-slate-600 cursor-pointer"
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
            </div>
          </div>

          {/* Sticky Comment Input */}
          <form
            onSubmit={handleAddComment}
            className="flex items-center gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6"
          >
            <input
              type="text"
              value={newComment}
              maxLength={1000}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder="따뜻한 댓글을 남겨주세요."
              className="min-h-[42px] flex-1 rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#0F1E36] focus:bg-white focus:ring-1 focus:ring-[#0F1E36]"
            />
            <button
              type="submit"
              disabled={submittingComment || !newComment.trim()}
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0F1E36] px-4 py-2 text-xs font-bold text-amber-300 transition-colors hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              <span>등록</span>
            </button>
          </form>
        </div>
      </div>

      {/* Fullscreen Photo Lightbox */}
      {lightboxIndex !== null && post.imageUrls[lightboxIndex] && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="사진 확대 보기"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxIndex(null);
          }}
        >
          <button
            type="button"
            onClick={() => setLightboxIndex(null)}
            aria-label="확대 닫기"
            className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>

          {post.imageUrls.length > 1 && (
            <>
              <button
                type="button"
                onClick={() =>
                  setLightboxIndex(
                    (prev) =>
                      prev === null ? 0 : (prev - 1 + post.imageUrls.length) % post.imageUrls.length
                  )
                }
                aria-label="이전 사진"
                className="absolute top-1/2 left-4 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setLightboxIndex((prev) =>
                    prev === null ? 0 : (prev + 1) % post.imageUrls.length
                  )
                }
                aria-label="다음 사진"
                className="absolute top-1/2 right-4 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            </>
          )}

          <LoungeMediaImage
            src={post.imageUrls[lightboxIndex]}
            alt={`${post.title} 확대 사진 ${lightboxIndex + 1}`}
            className="max-h-[88vh] max-w-[92vw] rounded-lg object-contain"
          />

          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-white/15 px-3.5 py-1 text-xs font-semibold tabular-nums text-white">
            {lightboxIndex + 1} / {post.imageUrls.length}
          </div>
        </div>
      )}
    </>
  );
};
