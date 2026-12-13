// URLs públicas de perfil e post. O `@` na frente é o que separa o perfil
// das rotas do app (`/settings`, `/groups`...) e dos caminhos do gateway
// (`/admin`, `/ads`, `/api`): username não pode ter `@` (core/username.py),
// então nenhum nome de usuário colide com rota nenhuma, sem lista de
// reservados. Telas em app/[handle]/ — o segmento chega com o `@`.

export const profilePath = (username: string) => `/@${encodeURIComponent(username)}`;

export const postPath = (username: string, publicId: string) =>
  `${profilePath(username)}/post/${encodeURIComponent(publicId)}`;

/** Segmento `[handle]` da URL → username, ou null se não começa com `@`
 *  (aí a URL não é de perfil: a tela mostra "não encontrado"). */
export function parseHandle(handle: string | string[] | undefined): string | null {
  const value = Array.isArray(handle) ? handle[0] : handle;
  if (!value) return null;
  const decoded = decodeURIComponent(value);
  return decoded.startsWith('@') && decoded.length > 1 ? decoded.slice(1) : null;
}
