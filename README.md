# Sound-Asaph

Catálogo de cifras e escalas para equipes de louvor, feito para celular e tablet. O site funciona no GitHub Pages sem servidor próprio. O Google Apps Script é opcional e necessário somente para **compartilhar escalas** entre aparelhos.

## Publicar no GitHub Pages

1. No GitHub, abra o repositório → **Settings → Pages**.
2. Em **Build and deployment**, selecione **Deploy from a branch**, a branch `main` e a pasta `/ (root)`. Salve.
3. Aguarde a publicação e abra o endereço HTTPS informado nessa página.
4. Abra o site uma vez conectado à internet em cada aparelho e aguarde o catálogo carregar. Em Android, use **Adicionar à tela inicial** no menu do navegador; em iPhone/iPad, use **Compartilhar → Adicionar à Tela de Início**.
5. Antes do culto, teste o site em modo avião. O PWA guarda a interface e os JSONs do catálogo após a primeira visita; o navegador pode remover dados se faltar espaço. Não há garantia de armazenamento permanente.

Não é necessário conectar o Google Drive para usar cifras. Arquivos em `musicas/` e `credentials/` são ignorados pelo Git e não são publicados automaticamente.

## Uso diário

- Na primeira entrada, informe nome e selecione ao menos um instrumento ou vocal. É possível escolher vários de cada e ordenar as prioridades com as setas. Toque no seu nome para alterar o perfil, salvo no navegador. Perfis antigos de vocal único continuam válidos.
- Em **Catálogo**, pesquise pelo nome ou artista e filtre por Hinário, Em preparação ou Datas especiais. Versões identificadas como sendo da mesma música aparecem em um único resultado, sem apagar os arquivos ou alterar repertórios existentes. As músicas mantêm suas categorias originais. Toque em uma música para transpor o tom, ajustar o capotraste, a fonte e a velocidade do auto-scroll.
- O catálogo publicado é disponibilizado para todos. As partes disponíveis aparecem durante o carregamento; se alguma falhar, o aviso informa qual arquivo não foi carregado. Verifique a conexão e atualize a página.
- Qualquer usuário pode abrir uma música no **Catálogo** e usar **＋ Repertório** para escolher domingo e turno, salvando também o tom e capotraste. Em **Repertório**, selecione a data e o turno para consultar ou abrir músicas; a lista mostra a ordem, o artista, o tom e o capotraste salvo. Apenas o líder pode remover músicas ou alterar os ajustes de uma música já adicionada. A lista antiga sem data fica separada para transferência manual. Em **Modo Culto**, escolha o domingo e turno e deslize para os lados para trocar de música. Os botões de navegação também estão disponíveis. Para quem cadastrou somente vocal, aparece a letra sem acordes. A tela cheia depende do suporte e permissão do navegador.
- **Modo palco** alterna o tema de alto contraste. O perfil e as preferências são individuais em cada navegador; o repertório pode ser compartilhado junto com a escala.
- **Buscar / adicionar música**, disponível no perfil de líder, abre uma pesquisa externa ou um link HTTPS do Cifra Club. Copie e cole somente conteúdo que sua equipe tenha autorização para usar. A normalização tenta reconhecer linhas de acordes e marcações simples; revise e corrija a prévia editável antes de salvar. O site não extrai automaticamente páginas externas: GitHub Pages não oferece proxy e sites externos podem bloquear acesso.
- Ao editar uma cifra, use os botões de seção para inserir marcações como `[Intro]`, `[Verso]` e `[Refrão]`. As marcações existentes reconhecidas também são destacadas na cifra e no modo culto; partes sem identificação devem ser marcadas manualmente.
- Adições, edições e remoções de músicas no catálogo são salvas **somente no aparelho**. Limpar os dados do navegador pode apagá-las.

### Publicar alterações de cifras para todos

1. No aparelho onde fez as alterações, entre como líder e toque em **Exportar alterações**. Guarde uma cópia do arquivo `catalog-overrides.json`.
2. No GitHub, abra a pasta `data` do repositório, escolha **Add file → Upload files** e envie o arquivo com esse nome, substituindo o existente. Confirme o commit.
3. Aguarde o Pages publicar. Os demais aparelhos precisam acessar o site com internet para receber a atualização; depois poderão ler o catálogo offline.

O arquivo contém as adições e alterações locais e as alterações publicadas que o aparelho já carregou. **Atualize o site antes de exportar** e combine as alterações manualmente se várias pessoas editarem ao mesmo tempo, para não sobrescrever o trabalho umas das outras. Publique somente conteúdo e arquivos para os quais tenha autorização.

O catálogo original permanece em `data/songs.json` e `data/folder-songs.json`. As alterações exportadas ficam separadas em `data/catalog-overrides.json`, sem modificar os originais. Apagar uma música no app a oculta no catálogo atualizado; não apaga o arquivo original.

### Áudios

Áudios adicionados no detalhe da música ficam no IndexedDB **daquele aparelho** e podem ser reproduzidos offline, sujeitos ao espaço disponível e à limpeza do navegador. O catálogo antigo também aponta para arquivos em `musicas/`; esses arquivos não são enviados ao GitHub automaticamente e, se não forem publicados, aparecerão como indisponíveis. Áudios publicados são reproduzidos pela rede e não são baixados automaticamente pelo PWA. Para uso offline, adicione-os ao aparelho enquanto estiver conectado ou selecione arquivos já disponíveis nele.

## Escalas compartilhadas grátis

Sem configuração, a escala funciona apenas no navegador atual. Para compartilhar entre aparelhos:

1. No Google Drive, crie uma pasta para os dados da escala e copie o ID da pasta no endereço. A pasta precisa pertencer à conta que publicará o script.
2. Acesse [Google Apps Script](https://script.google.com/), crie um projeto e substitua o conteúdo de `Code.gs` pelo conteúdo de `apps-script/Code.gs` deste repositório.
3. Em **Configurações do projeto → Propriedades do script**, crie `FOLDER_ID` com o ID da pasta e `ADMIN_PASSWORD` com uma senha forte, exclusiva e escolhida por você. Não coloque essa senha no repositório ou em `config.js`.
4. Escolha **Implantar → Nova implantação → App da Web**, execute como **você** e permita acesso a **Qualquer pessoa**. Autorize o acesso solicitado ao seu Drive. Copie a URL terminada em `/exec`.
5. Edite `config.js` no GitHub, colocando essa URL no campo `scheduleApiUrl`, por exemplo:

   ```js
   window.SOUND_ASAPH_CONFIG = Object.freeze({
     scheduleApiUrl: "https://script.google.com/macros/s/SEU_ID/exec"
   });
   ```

6. Salve a alteração, aguarde o Pages atualizar e abra **Escalas** com internet em cada aparelho. Após alterar o código do Apps Script, publique uma nova versão da implantação. A escala é guardada como `escala.json` na pasta configurada.

O líder define o período de votação, adiciona datas especiais, gera uma sugestão com base nas funções, suas prioridades e disponibilidades, ajusta os membros por data e fixa ou reabre a escala. Domingos são mostrados automaticamente e oferecem acesso ao repertório da data. A sugestão considera funções menos disponíveis primeiro, depois a prioridade de cada candidato e o equilíbrio de participações **dentro do mês**; revise-a antes de fixar. O botão **Copiar escala** cria texto para compartilhar no WhatsApp.

Os repertórios de cada domingo e turno são compartilhados junto com a escala e guardam uma cópia local para consulta offline. Qualquer usuário pode adicionar músicas manualmente; a geração automática escolhe apenas os membros. Adições compartilhadas exigem internet e a versão atual do Apps Script, mas não exigem senha; remoções e alterações de músicas existentes exigem a senha de líder. Após atualizar `apps-script/Code.gs`, publique uma **nova versão da implantação** para habilitar as adições por membros. Os repertórios compartilham referências às músicas, não seu conteúdo: publique as alterações do catálogo conforme as instruções acima e atualize cada aparelho; músicas indisponíveis impedem a apresentação até que o catálogo seja atualizado.

Os membros abrem **Escalas** para registrar seu perfil e marcam as datas durante o período aberto. Ao compartilhar, a escala é lida da nuvem e uma cópia recente permanece no aparelho para consulta offline. **Votos e alterações compartilhadas exigem internet** e não entram em uma fila offline. Se outro aparelho alterar a escala enquanto o líder edita, o serviço rejeita a gravação antiga; atualize e tente novamente.

### Segurança e privacidade

- Selecionar “Líder” no navegador **não é autenticação**: qualquer pessoa com acesso ao aparelho pode selecionar esse perfil e editar dados locais. O serviço compartilhado exige a senha configurada no Apps Script para alterações administrativas; não existe senha de líder no código do site.
- O Apps Script publicado para “Qualquer pessoa” não autentica os membros. Quem conhecer a URL pode consultar nomes, funções e disponibilidade, cadastrar perfis e se passar por outro membro para votar. Não use esta configuração para dados sensíveis nem quando for necessária identificação confiável. Para proteção individual real, é preciso um serviço com autenticação própria.
- Enquanto a adição de músicas estiver liberada para membros, qualquer pessoa que conhecer a URL do serviço poderá adicionar referências e ajustes aos repertórios, mesmo sem perfil ou senha. Revise as músicas antes do culto.
- O serviço usa um bloqueio e versão para evitar sobrescrita concorrente. Faça cópias do `escala.json` antes de migrar ou alterar a configuração. Dados antigos de funções livres podem precisar de revisão no cadastro.

## Testar no computador

Com Node.js instalado, execute na pasta do projeto:

```powershell
npm.cmd start
```

Abra `http://127.0.0.1:4173`. O servidor é apenas para desenvolvimento e não sincroniza nem publica arquivos. Para os testes de regras do Apps Script:

```powershell
node --test tests\schedule.test.js
```

Os comandos legados `npm.cmd run import` e `npm.cmd run import:folder` podem gerar catálogos a partir de arquivos locais; eles exigem as dependências Node declaradas no projeto. Guarde cópias antes de gerar novamente, pois substituem os JSONs correspondentes. A antiga sincronização automática com Drive e o workflow associado foram removidos.

## Diagnóstico da versão anterior

- O filtro do catálogo ocultava títulos com “melodia”; foi removido.
- A senha de líder estava no JavaScript enviado ao navegador e a antiga API local aceitava operações sem autenticação efetiva. Foram removidas a senha cliente e a API de gravação local.
- A escala antiga gravava um documento inteiro sem checagem de versão e podia perder atualizações simultâneas. A integração nova verifica a versão, usa bloqueio e grava votos individualmente.
- A sincronização de Drive existia em caminhos concorrentes no navegador, servidor e workflow. Esses caminhos automáticos foram removidos; os arquivos locais e os catálogos existentes não foram apagados.
- O cache antigo guardava apenas o shell e os catálogos, não todos os áudios. O novo cache continua sem prometer áudio remoto offline; arquivos adicionados ao aparelho usam IndexedDB.
