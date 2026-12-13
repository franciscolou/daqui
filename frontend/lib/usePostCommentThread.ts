import { useCallback, useState } from 'react';
import { api, Comment } from './api';
import { trackClick } from './analytics';

// Popularidade dos comentários principais: uma resposta e uma curtida têm o
// mesmo peso. O backend entrega nessa ordem; este comparador também preserva a
// ordem depois de atualizações otimistas feitas na tela.
export const sortCommentsByPopularity = (comments: Comment[]) =>
  [...comments].sort((a, b) => {
    const scoreDifference =
      b.likesCount + b.repliesCount - (a.likesCount + a.repliesCount);
    if (scoreDifference !== 0) return scoreDifference;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

/**
 * Estado da thread de comentários de um post — comentários de topo, respostas
 * carregadas sob demanda, quais estão abertas, a quem se está respondendo — e
 * as ações comuns (abrir respostas, curtir, publicar). Usado pela tela do post
 * e pelo painel ao lado da foto em tela cheia (PostMediaSidePanel); quem usa
 * ainda tem os setters pra ações próprias (excluir, repostar).
 */
export function usePostCommentThread(postId: string | undefined) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [repliesByParent, setRepliesByParent] = useState<Record<string, Comment[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loadingReplies, setLoadingReplies] = useState<Set<string>>(new Set());
  const [replyingTo, setReplyingTo] = useState<Comment | null>(null);

  // Nova carga dos comentários de topo: zera respostas abertas/carregadas.
  const reset = useCallback((topLevel: Comment[]) => {
    setComments(sortCommentsByPopularity(topLevel));
    setRepliesByParent({});
    setExpanded(new Set());
  }, []);

  // Atualiza um comentário onde quer que ele esteja (topo ou dentro das respostas).
  const updateComment = useCallback((commentId: string, updater: (c: Comment) => Comment) => {
    setComments((prev) =>
      sortCommentsByPopularity(prev.map((c) => (c.id === commentId ? updater(c) : c))),
    );
    setRepliesByParent((prev) => {
      let changed = false;
      const next: Record<string, Comment[]> = {};
      for (const [key, arr] of Object.entries(prev)) {
        if (arr.some((c) => c.id === commentId)) {
          changed = true;
          next[key] = arr.map((c) => (c.id === commentId ? updater(c) : c));
        } else {
          next[key] = arr;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  // Carrega/oculta as respostas de um comentário. Só busca do backend no
  // primeiro clique; recolher/reexpandir usa o que já está em memória.
  const expandReplies = async (comment: Comment) => {
    if (expanded.has(comment.id)) {
      setExpanded((prev) => {
        const next = new Set(prev);
        next.delete(comment.id);
        return next;
      });
      return;
    }
    if (repliesByParent[comment.id]) {
      setExpanded((prev) => new Set(prev).add(comment.id));
      return;
    }
    setLoadingReplies((prev) => new Set(prev).add(comment.id));
    try {
      const replies = await api.getReplies(comment.id);
      setRepliesByParent((prev) => ({ ...prev, [comment.id]: replies }));
      setExpanded((prev) => new Set(prev).add(comment.id));
    } catch {
      // silencioso — o botão continua disponível para nova tentativa
    } finally {
      setLoadingReplies((prev) => {
        const next = new Set(prev);
        next.delete(comment.id);
        return next;
      });
    }
  };

  const toggleCommentLike = async (comment: Comment) => {
    const nextLiked = !comment.liked;
    // Atualização otimista.
    updateComment(comment.id, (c) => ({
      ...c,
      liked: nextLiked,
      likesCount: c.likesCount + (nextLiked ? 1 : -1),
    }));
    try {
      const updated = await api.toggleCommentLike(comment.id);
      updateComment(comment.id, (c) => ({ ...c, liked: updated.liked, likesCount: updated.likesCount }));
    } catch {
      updateComment(comment.id, (c) => ({ ...c, liked: comment.liked, likesCount: comment.likesCount }));
    }
  };

  // Publica um comentário (ou a resposta a `replyingTo`) e o encaixa na
  // thread. Devolve o criado, ou null se falhou (o texto fica pra nova tentativa).
  const submit = async (content: string, imageUrl?: string): Promise<Comment | null> => {
    if (!postId) return null;
    try {
      const created = await api.addComment(postId, content, replyingTo?.id, imageUrl);
      trackClick(replyingTo ? 'reply_comment' : 'comment_post');
      if (created.parentId) {
        const parentId = created.parentId;
        // Conta a nova resposta no botão do pai e mostra a thread com ela no topo.
        updateComment(parentId, (c) => ({ ...c, repliesCount: c.repliesCount + 1 }));
        const alreadyLoaded = !!repliesByParent[parentId];
        if (alreadyLoaded) {
          setRepliesByParent((prev) => ({ ...prev, [parentId]: [created, ...prev[parentId]] }));
        }
        setExpanded((prev) => new Set(prev).add(parentId));
        if (!alreadyLoaded) {
          // Carga direcionada só desse pai (não recarrega a página inteira).
          try {
            const replies = await api.getReplies(parentId);
            setRepliesByParent((prev) => ({ ...prev, [parentId]: replies }));
          } catch {
            // se falhar, o botão "Ver respostas" ainda permite recarregar
          }
        }
      } else {
        setComments((prev) => sortCommentsByPopularity([created, ...prev]));
      }
      setReplyingTo(null);
      return created;
    } catch {
      return null;
    }
  };

  return {
    comments,
    setComments,
    repliesByParent,
    setRepliesByParent,
    expanded,
    setExpanded,
    loadingReplies,
    replyingTo,
    setReplyingTo,
    reset,
    updateComment,
    expandReplies,
    toggleCommentLike,
    submit,
  };
}
