# Criptografia ponta a ponta das mensagens (futuro)

Status: **adiado de propósito**, decidido em 11/12/2026. Este documento guarda o raciocínio e o plano para quando valer a pena fazer.

## Onde estamos hoje

O texto das mensagens (DM e grupo) é cifrado **em repouso** pelo próprio backend:

- AES-256-GCM em `backend/app/core/crypto.py`, coluna `EncryptedText` em `Message.content` e `GroupMessage.content`.
- Chave em `MESSAGE_ENCRYPTION_KEY`. Para trocar de chave existe `MESSAGE_ENCRYPTION_OLD_KEYS` mais `python -m app.reencrypt_messages`.
- Fotos e vídeos de conversas vão para um bucket privado e só saem por link assinado e temporário (`backend/app/core/private_media.py`).

Isso protege contra vazamento do banco, de dumps e de backups. **Não protege contra quem opera o servidor**, porque o backend tem a chave e decifra para entregar. Quem invade a máquina da API também leva a chave.

## O que a E2EE mudaria

Só os aparelhos dos participantes teriam as chaves, e o servidor guardaria e repassaria apenas texto cifrado. Na prática:

- Nem a equipe do Daqui conseguiria ler as conversas.
- Invadir o servidor não expõe conteúdo, só metadados (quem fala com quem e quando).
- Uma ordem judicial pedindo o conteúdo não teria o que entregar, só os metadados.
- Daria para afirmar "nem nós conseguimos ler suas mensagens".

## Por que não agora

Cada peça abaixo é um projeto à parte, e o risco mais provável no lançamento, que é vazamento de dados, já está coberto pela cifra em repouso.

## Plano, peça por peça

### 1. Protocolo e chaves
- Não inventar criptografia. Usar o Signal Protocol (X3DH + Double Ratchet) via `libsignal`, ou MLS (RFC 9420), que lida melhor com grupos grandes.
- Cada **aparelho** (não cada conta) gera um par de chaves de identidade mais pre-keys e publica só as públicas no backend.
- Novas tabelas: `device_keys` (identidade pública, signed pre-key e assinatura) e `one_time_prekeys` (consumidas uma a uma).
- A mensagem passa a ser cifrada uma vez para cada aparelho de destino, inclusive para os outros aparelhos do remetente. `messages.content` vira um envelope por aparelho, ou uma tabela `message_envelopes (message_id, device_id, ciphertext)`.

### 2. Vários aparelhos e web
- Cada aparelho novo precisa ser vinculado (QR code a partir de um aparelho já confiável, como no WhatsApp Web) e passa a receber só as mensagens novas.
- Na web, as chaves ficam no IndexedDB com WebCrypto e chaves não exportáveis. Limpar os dados do navegador apaga a chave, e o aparelho precisa ser vinculado de novo.
- Mostrar "código de segurança" para conferir a identidade do contato (mudou de aparelho = aviso na conversa).

### 3. Notificações push com prévia
O servidor não sabe o texto, então o próprio aparelho monta a notificação:
- O backend manda um push só com dados: o envelope cifrado, ou apenas "chegou mensagem" para o app buscar.
- **iOS**: Notification Service Extension, que é um target nativo em Swift adicionado por config plugin do Expo. Ela lê a chave por um keychain compartilhado (App Group), decifra e reescreve título e corpo em poucos segundos.
- **Android**: mensagem FCM do tipo *data* tratada pelo app em segundo plano, que cria a notificação local (`expo-notifications`).
- **Web**: sem prévia em segundo plano.
- Hoje `services/push.py` monta título e corpo no servidor. Isso precisaria mudar.

### 4. Moderação
- O moderador não consegue mais ler uma conversa denunciada.
- Solução do WhatsApp: ao denunciar, o **aparelho de quem denuncia** envia junto as últimas N mensagens já decifradas. Novo campo de anexo no `Report`, com aviso claro ao usuário de que essas mensagens serão enviadas.

### 5. Histórico e troca de celular
- Sem backup, trocar de celular perde o histórico.
- Backup cifrado com uma chave derivada de uma senha ou frase de recuperação que só o usuário conhece (Argon2 + AES-GCM). O servidor guarda o blob e não consegue abri-lo. Perdeu a frase, perdeu o histórico.

### 6. Recursos atuais que precisam ser repensados
- **Busca em mensagens** (`daos/message.py::search`): passa a ser local, no aparelho.
- **Prévia na lista de conversas** (`_preview_text`): o servidor não sabe o texto, então o app decifra a última mensagem.
- **Encaminhar post ou comentário e responder**: os ids podem continuar fora do envelope (são metadados), mas a citação do texto respondido vai cifrada.
- **Mídia**: cifrar o arquivo no aparelho com uma chave aleatória, subir o blob cifrado e mandar a chave dentro do envelope. Os links assinados continuam, mas o arquivo no bucket fica ilegível.
- **Grupos**: entrada e saída de membros exigem rotação de chave do grupo (sender keys no Signal, ou epochs no MLS).

### 7. Migração
- As mensagens existentes, cifradas em repouso, continuam como estão, servidas pelo caminho atual.
- Só as conversas novas nascem E2EE. Uma flag por conversa marca isso até que todos os aparelhos ativos suportem.

## Gatilhos para reabrir
- Pedido recorrente de usuários ou de parceiros por privacidade forte.
- Crescimento que torne o Daqui alvo relevante de ataque ou de pedidos judiciais.
- Mensagens virarem uma parte central do uso, e não um complemento do feed.

## Ao concluir
- Atualizar a seção 8 (Segurança) da política de privacidade em `backend/app/legal_defaults/privacy.{pt,en}.md`, ou pelo painel de Configurações se já houver versão salva.
