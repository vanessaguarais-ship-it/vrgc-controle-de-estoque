# SPIM — Controle de estoque

Aplicação web instalável em computadores e celulares para cadastrar materiais, ajustar estoque e compartilhar os mesmos dados entre usuários autorizados.

## Publicação

O repositório publica o site pelo GitHub Pages. Em **Settings → Pages**, selecione **GitHub Actions** como fonte. O workflow publica a pasta raiz sempre que houver alterações na branch `main`.

## Configuração do Supabase

O app precisa de um projeto Supabase para sincronizar os dados. A publicação do código, sozinha, não cria esse banco.

1. Crie um projeto no [Supabase](https://supabase.com/). O Project URL e a chave pública são gerados pelo Supabase; não é possível gerá-los no GitHub.
2. No **SQL Editor**, execute o arquivo [`supabase/schema.sql`](supabase/schema.sql).
3. Em **Project Settings → API**, copie a Project URL e a chave `anon`/publishable. No repositório, abra **Settings → Secrets and variables → Actions** e crie a variável `SPIM_SUPABASE_URL` com a URL e o secret `SPIM_SUPABASE_ANON_KEY` com a chave pública. O workflow injeta esses valores na publicação; nunca use a `service_role`/secret key no navegador.
4. Em **Authentication → Users**, convide os usuários. Para autorizar cada pessoa, execute no SQL Editor, substituindo o e-mail:

   ```sql
   insert into public.app_members (user_id, email)
   select id, email from auth.users where lower(email) = lower('pessoa@exemplo.com')
   on conflict (user_id) do update set active = true;
   ```

5. Se o cadastro público estiver habilitado, desabilite-o em **Authentication → Settings**. Apenas membros adicionados a `app_members` podem ver ou alterar o estoque.

Usuários autorizados entram com o e-mail e a senha da conta Supabase. Os materiais e as movimentações são compartilhados entre eles; cada movimento registra o usuário que o fez. Para revogar acesso, defina `active = false` para esse membro em `app_members`.

## Instalar no celular ou computador

- **Android/Chrome:** abra o endereço publicado e escolha **Instalar app** no menu do navegador.
- **iPhone/iPad:** abra no Safari, toque em **Compartilhar → Adicionar à Tela de Início**.
- **Computador:** no Chrome/Edge, use o ícone de instalação na barra de endereço ou o menu do navegador.

O app precisa de conexão à internet para autenticar e sincronizar alterações. A instalação mantém o atalho e a interface disponíveis; não permite editar o banco offline.

## Recursos

- Cadastro, edição e exclusão de materiais.
- Entradas e saídas com validação para impedir estoque negativo.
- Indicadores de quantidade de itens, valor do estoque e materiais abaixo do mínimo.
- Busca, filtro de estoque baixo e exportação CSV.
- Layout responsivo e instalável como PWA.
