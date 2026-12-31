# Financi — Guia Completo (PC + Celular na Nuvem)

Seu sistema financeiro pessoal já está pronto para funcionar **agora mesmo no PC** (Modo Local) e também preparado para **sincronizar na nuvem entre PC e celular gratuitamente** usando **Supabase + Netlify Drop (ou Vercel)**.

---

## 1. Como testar agora mesmo no PC
Você pode abrir o arquivo `index.html` diretamente no navegador (Google Chrome ou Microsoft Edge) com um duplo clique.
- Ele já abre em **Janeiro de 2027** com os recebimentos **Dia 5** e **Dia 20** e as categorias **Faculdade**, **Conta de Luz** e **Transporte**.
- Tudo fica salvo automaticamente no navegador enquanto estiver no **Modo Local**.

---

## 2. Como ativar a sincronização PC ↔ Celular (Grátis no Supabase)

Leva cerca de 5 minutos e não exige cartão de crédito:

### Passo A — Criar o banco de dados no Supabase
1. Acesse [https://supabase.com](https://supabase.com) e crie uma conta gratuita (pode entrar com GitHub ou Google).
2. Clique em **New project**, dê o nome `Financi`, escolha uma senha para o banco e selecione uma região (ex: South America / São Paulo) → **Create new project**.
3. No menu lateral esquerdo, clique em **SQL Editor** → **New query**.
4. Abra o arquivo `supabase/schema.sql` desta pasta, copie **todo o conteúdo**, cole no editor do Supabase e clique em **Run**.
5. *(Opcional, mas facilita o cadastro)*: no menu **Authentication → Providers → Email**, você pode desmarcar **Confirm email** se quiser criar sua conta e entrar na hora sem precisar confirmar link no e-mail.

### Passo B — Copiar as 2 chaves do projeto
1. No menu lateral do Supabase, vá em **Project Settings** (ícone de engrenagem) → **API**.
2. Copie:
   - **Project URL** (ex: `https://abcdefgh.supabase.co`)
   - **Project API keys → `anon` `public`**
3. Abra o arquivo `js/config.js` desta pasta (pode usar o Bloco de Notas) e cole os dois valores:

```js
window.FINANCI_CONFIG = {
  SUPABASE_URL: 'https://SEU-PROJETO.supabase.co',
  SUPABASE_ANON_KEY: 'SUA-CHAVE-ANON-AQUI',
  DEFAULT_YEAR: 2027
};
```

> **Dica:** Se preferir testar antes de editar `js/config.js`, você também pode clicar no botão **Modo Local** no topo do app e colar a URL e a chave direto na tela! Mas colocar no `js/config.js` antes de publicar garante que tanto o PC quanto o celular já abram prontos para login.

---

## 3. Como colocar online de graça (GitHub Pages ou Netlify Drop)

Como o **Financi** não precisa de compilação, ele funciona direto em hospedagem estática gratuita — online 24h por dia para PC e celular.

### Opção A — GitHub Pages (grátis e permanente)
1. Crie um repositório no [GitHub](https://github.com/new) (ex: `financi`).
2. Envie todos os arquivos desta pasta `Financi` para o repositório (você pode enviar direto pelo site clicando em **uploading an existing file** e arrastando os arquivos/pastas).
3. No repositório, vá em **Settings → Pages**.
4. Em **Source**, escolha **Deploy from a branch**, selecione a branch **`main`** e a pasta **`/ (root)`**, e clique em **Save**.
5. Em cerca de 1 minuto, seu app ficará no ar 24h em:
   `https://SEU-USUARIO.github.io/financi/`

### Opção B — Netlify Drop (ainda mais rápido, só arrastar a pasta)
1. Acesse [https://app.netlify.com/drop](https://app.netlify.com/drop) (crie uma conta gratuita no Netlify para o link ficar permanente).
2. **Arraste a pasta `Financi` inteira** para dentro da área tracejada do site.
3. Em poucos segundos, o Netlify gera um link `https://seu-app.netlify.app` (você pode mudar o nome em *Site configuration → Change site name*).

*(Alternativa: também funciona perfeitamente no **Cloudflare Pages** usando Direct Upload ou **Vercel**).*

---

## 4. Como instalar no Celular como Aplicativo (PWA)

Depois de abrir o seu link `https://...` no celular:

- **Android (Chrome):**
  1. Abra o link no Google Chrome.
  2. Toque nos **3 pontinhos (⋮)** no canto superior direito → **Adicionar à tela inicial** (ou **Instalar aplicativo**).
- **iPhone (Safari):**
  1. Abra o link no Safari.
  2. Toque no botão **Compartilhar** (quadrado com seta para cima) → **Adicionar à Tela de Início**.

Pronto! O **Financi** aparecerá com ícone próprio na tela inicial do celular, em tela cheia, sincronizado em tempo real com o seu PC.
