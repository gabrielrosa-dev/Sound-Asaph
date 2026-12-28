# Sound-Asaph

Catálogo de cifras e escalas para equipes de louvor, feito para celular e tablet. O site funciona no GitHub Pages sem servidor próprio. O Google Apps Script é opcional e necessário somente para **compartilhar escalas** entre aparelhos.

### Conectar login por e-mail do Google

1. No Google Cloud Console, crie um projeto e configure a tela de consentimento OAuth.
2. Crie uma credencial **OAuth Client ID** do tipo **Aplicativo da Web**.
3. Adicione o endereço público do GitHub Pages como origem JavaScript autorizada.
4. Coloque o Client ID em `config.js`, no campo `googleClientId`.
5. Nas propriedades do Apps Script, crie `GOOGLE_CLIENT_ID` com o mesmo valor.
6. Reimplante uma nova versão do Apps Script e atualize o site.

Com essa configuração, o Google confirma o e-mail e o Apps Script procura o cadastro na planilha. Se não existir, o usuário informa `Nome.Sobrenome` e pode escolher instrumentos e vocais; o cadastro é criado somente após a confirmação. Membros entram sem senha adicional; líderes e sublíderes informam a senha administrativa. A opção de manter acesso conserva o perfil neste navegador; sem ela, o acesso dura apenas a sessão da aba. A reimplantação do Apps Script é obrigatória para esse fluxo.

## Publicar no GitHub Pages

1. No GitHub, abra o repositório → **Settings → Pages**.
2. Em **Build and deployment**, selecione **Deploy from a branch**, a branch `main` e a pasta `/ (root)`. Salve.
3. Aguarde a publicação e abra o endereço HTTPS informado nessa página.
4. Abra o site uma vez conectado à internet em cada aparelho e aguarde o catálogo carregar. Em Android, use **Adicionar à tela inicial** no menu do navegador; em iPhone/iPad, use **Compartilhar → Adicionar à Tela de Início**.
5. Antes do culto, teste o site em modo avião. O PWA guarda a interface e os JSONs do catálogo após a primeira visita; o navegador pode remover dados se faltar espaço. Não há garantia de armazenamento permanente.

Não é necessário conectar o Google Drive para usar cifras. Arquivos em `musicas/` e `credentials/` são ignorados pelo Git e não são publicados automaticamente.

## Uso diário

- Na primeira entrada, confirme seu e-mail pelo Google e complete o cadastro, caso necessário. Instrumentos e vocais são opcionais para membros. Use **Meu perfil → Sair da conta** para acessar outra conta. A liderança define os cargos dos usuários; líderes e sublíderes usam a senha administrativa. É possível escolher vários instrumentos e vocais e ordenar as prioridades com as setas. Perfis antigos de vocal único continuam válidos.
- Ao confirmar a conta Google, o aplicativo tenta importar a foto fornecida pelo Google, caso ainda não exista foto e ela não tenha sido removida. Para buscar novamente a foto, inclusive após removê-la, abra **Meu perfil → Editar perfil**, marque **Usar a foto do Google ao confirmar a conta** e confirme a conta no botão do Google; a foto atual será substituída se a importação der certo. Líderes e sublíderes também precisam de autorização administrativa. Essa opção exige a reimplantação do Apps Script. Também é possível enviar ou remover uma foto JPEG, PNG ou WebP de até 10 MB; a imagem enviada é reduzida antes de ser sincronizada na planilha. Uma foto escolhida não é substituída automaticamente. A foto fica disponível para consulta por quem tiver acesso ao serviço e aparece na imagem exportada das escalas. Se o Google não fornecer a imagem, envie uma manualmente. A confirmação Google é mantida na aba até expirar; depois, confirmar novamente não altera o e-mail vinculado. Após atualizar o Apps Script, a coluna `Foto do perfil` é adicionada à aba `Usuarios`; não coloque outros dados nessa coluna. Faça uma cópia da planilha antes de atualizar.
- Os instrumentos disponíveis no cadastro incluem flauta e guitarra base, além de teclado, violão, guitarra, baixo e bateria.
- Em **Catálogo**, pesquise pelo nome ou artista e filtre por Hinário, Em preparação ou Datas especiais. Músicas com títulos exatamente iguais aparecem em um único resultado, priorizando a versão com cifra, mesmo quando os artistas são diferentes. As demais versões não são apagadas nem removidas dos repertórios existentes. As músicas mantêm suas categorias originais. Toque em uma música para transpor o tom, ajustar o capotraste, a fonte e a velocidade do auto-scroll.
- A transposição reconhece acordes entre colchetes e linhas simples de acordes. Revise cifras com outras notações e, se necessário, edite-as marcando os acordes entre colchetes antes de compartilhar o catálogo.
- Linhas de acordes sobre a letra preservam as colunas; em telas estreitas, deslize a cifra horizontalmente para ver a linha completa. A importação tenta recuperar as posições dos PDFs a partir das coordenadas do texto: revise documentos com fontes proporcionais, várias colunas ou texto escaneado, pois podem exigir ajustes manuais.
- Edições de cifras feitas no aparelho ou publicadas em `catalog-overrides.json` têm prioridade sobre o catálogo importado e precisam ser corrigidas separadamente se ainda apresentarem desalinhamento.
- O catálogo publicado é disponibilizado para todos. As partes disponíveis aparecem durante o carregamento; se alguma falhar, o aviso informa qual arquivo não foi carregado. Verifique a conexão e atualize a página.
- Qualquer usuário pode abrir uma música no **Catálogo** e usar **＋ Repertório** para escolher data e turno, salvando também o tom e capotraste no seu repertório pessoal. Em **Repertório**, selecione a data e o turno para consultar, abrir ou remover músicas. Ao publicar a escala, as músicas da escala substituem a lista pessoal dos integrantes escalados para cada turno, inclusive quando a lista da escala estiver vazia. No **Modo Culto**, abre automaticamente o repertório da próxima data publicada em que a pessoa estiver escalada; se ela participar dos dois turnos, escolha um deles. Deslize para trocar de música ou use os botões de navegação. Para quem cadastrou somente vocal, aparece a letra sem acordes. A tela cheia depende do suporte e permissão do navegador.
- **Modo palco** alterna o tema de alto contraste, salvo em cada navegador. No dia de uma escala publicada, o botão **Modo Culto** fica destacado para o integrante escalado desde uma hora antes do ensaio do seu turno até a meia-noite, conforme o relógio do aparelho. O perfil e o repertório pessoal só sincronizam entre aparelhos após configurar o Apps Script.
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

Os áudios aparecem acima da cifra ao abrir a música pelo catálogo; ao abrir pelo repertório ou modo culto, não são exibidos. Em celulares e tablets, toque no nome da faixa para abrir o reprodutor. Líder e sublíderes podem adicionar áudios na interface. Áudios adicionados ficam no IndexedDB **daquele aparelho** e podem ser reproduzidos offline, sujeitos ao espaço disponível e à limpeza do navegador.

Para usar os áudios compartilhados do Google Drive:

1. Na pasta que contém os arquivos e subpastas de músicas, compartilhe somente conteúdo autorizado para distribuição e permita a visualização por qualquer pessoa com o link. Os arquivos ficam acessíveis a quem tiver seus links; confirme que não há material privado na pasta.
2. No projeto do Apps Script, adicione a propriedade `AUDIO_FOLDER_ID` com o ID dessa pasta, além das propriedades da escala descritas abaixo. A conta que executa o script precisa ter acesso à pasta e seus arquivos.
3. Atualize o conteúdo do Apps Script com `apps-script/Code.gs` e publique uma **nova versão da implantação**. Em `config.js`, ative `driveAudioEnabled: true` junto à URL `/exec`.
4. O índice `data/folder-audio.json` determina quais caminhos e músicas são procurados no Drive. A estrutura e os nomes devem corresponder aos arquivos na pasta configurada; a pasta raiz pode se chamar `Músicas`. Arquivos novos não aparecem automaticamente no índice. Depois de atualizar o catálogo, abra o site e teste algumas faixas.

O Google Drive exibe seu próprio reprodutor incorporado e pode impor limites de acesso. É necessário estar conectado à internet, e o PWA não baixa esses áudios automaticamente. Se a prévia falhar, use o link **Abrir no Google Drive** e confira as permissões. Para uso offline, adicione os arquivos ao aparelho.

## Escalas compartilhadas grátis

Sem configuração, a escala funciona apenas no navegador atual. Para compartilhar entre aparelhos:

1. No Google Drive, crie uma pasta para os dados da escala e copie o ID da pasta no endereço. A pasta precisa pertencer à conta que publicará o script. Use também a planilha Google Sheets que receberá os cadastros; a conta que publicar o script precisa ter acesso de edição a ela.
2. Acesse [Google Apps Script](https://script.google.com/), crie um projeto e substitua o conteúdo de `Code.gs` pelo conteúdo de `apps-script/Code.gs` deste repositório.
3. Em **Configurações do projeto → Propriedades do script**, crie `FOLDER_ID` com o ID da pasta, `SPREADSHEET_ID` com o ID da planilha, `ADMIN_PASSWORD` com uma senha escolhida por você e `LEADER_NAME` com o nome de acesso exato do líder já cadastrado e ativo. Não coloque a senha no repositório ou em `config.js`. Para migração de um serviço existente, siga as instruções abaixo antes de atualizar o site.
4. No editor do Apps Script, selecione `authorizeDataAccess` no menu de funções, clique em **Executar** e autorize o acesso solicitado ao Drive e à planilha.
5. Escolha **Implantar → Gerenciar implantações → Editar**, selecione **Nova versão** e implante como App da Web, executando como **você** e permitindo acesso a **Qualquer pessoa**. Copie a URL terminada em `/exec`.
6. Edite `config.js` no GitHub, colocando essa URL no campo `scheduleApiUrl`, por exemplo:

   ```js
   window.SOUND_ASAPH_CONFIG = Object.freeze({
     scheduleApiUrl: "https://script.google.com/macros/s/SEU_ID/exec"
   });
   ```

7. Salve a alteração, aguarde o Pages atualizar e abra **Escalas** com internet em cada aparelho. A escala é guardada como `escala.json` na pasta configurada.

### Configurar e migrar os cadastros de liderança

1. Faça uma cópia da aba `Usuarios` e de `escala.json`. Na aba `Usuarios`, localize o cadastro ativo que já possui `Perfil` igual a `admin` e escolha-o como líder. Copie seu nome de acesso da primeira coluna, sem compartilhar a senha.
2. No **mesmo projeto Apps Script** já usado pelo site, mantenha `FOLDER_ID`, `SPREADSHEET_ID`, `ADMIN_PASSWORD` e `AUDIO_FOLDER_ID`. Em **Configurações do projeto → Propriedades do script**, adicione `LEADER_NAME` com o nome escolhido. `ADMIN_PASSWORD` será a senha do líder.
3. Substitua `Code.gs` pelo conteúdo atualizado do repositório e selecione **Implantar → Gerenciar implantações → Editar → Nova versão → Implantar**. A URL `/exec` deve continuar sendo a mesma. Implante o Apps Script antes do site: até atualizar o site, sublíderes poderão ficar sem acesso administrativo. Sem `LEADER_NAME` ou `LEADER_ID`, o site bloqueia as ações administrativas.
4. Na primeira leitura após a atualização, a migração salva como sublíderes os outros `admin` antigos, que já eram tratados como sublíderes pela versão de líder único. IDs, repertórios e vínculos são preservados. `LEADER_ID` identifica o líder inicial protegido; `MULTIPLE_LEADERS_MIGRATED` registra a conclusão. Não altere nem apague essas propriedades sem planejar uma migração. Não retorne à versão antiga do Apps Script depois de nomear novos líderes: ela os tratará como sublíderes.
5. No site atualizado, informe `ADMIN_PASSWORD` ao criar ou alterar cargos e ao entrar como líder ou sublíder. Não há limite de líderes. Em **Escalas → Equipe e cadastros**, um líder autenticado pode alterar os cargos de outros cadastros; o líder inicial não pode ser destituído ou desativado pelo site. Líderes e sublíderes podem cadastrar membros pelo botão **Cadastrar membro**.

Para uma planilha nova e vazia, crie primeiro o cadastro inicial de líder na aba `Usuarios`: use as colunas `Nome.Sobrenome`, `Nome exibido`, `Versão` (1), `Perfil` (`admin`), `Instrumentos (JSON)` (por exemplo `["Teclado"]`), `Vocais (JSON)` (`[]`), `ID do perfil` (um identificador único), `Repertórios (JSON)` (`{}`) e `Ativo` (verdadeiro). Depois configure `LEADER_NAME` com esse nome. A planilha deve ter os cabeçalhos exatamente como acima.

### Votação, preparação e publicação

1. Em **Escalas**, use as abas **Planejamento**, **Escalas** e **Equipe e cadastros**; membros acessam a aba de escalas. A página mostra apenas as datas de hoje em diante no mês selecionado; datas passadas permanecem salvas e não são apagadas. A liderança define as datas de abertura e fechamento da votação e adiciona datas especiais, se necessário. Nos meses criados após esta atualização, apenas a noite fica ativa por padrão. Em **Planejamento**, líderes podem ativar ou desativar a manhã globalmente para esses meses; meses anteriores mantêm seus turnos e dados. Para alterar a configuração quando houver meses publicados com integrantes na manhã, reabra esses planejamentos, altere a configuração e publique novamente após conferir os repertórios. Datas especiais mantêm seus próprios horários. Não há escala no quinto domingo comum. Deixar um turno desmarcado significa não estar disponível; não é obrigatório votar.
   Quando houver votação aberta, cada integrante, inclusive líder e sublíder, recebe um aviso por mês. **Sim** abre a escala desse mês para marcar disponibilidade; **Não** fecha o aviso sem alterar votos existentes. A escolha de qualquer opção impede que o aviso reapareça para o mesmo mês, mesmo que a votação seja reaberta, e acompanha a conta nos aparelhos sincronizados. Em modo local, vale somente no aparelho. Caso haja vários meses abertos, os avisos pendentes são apresentados um por vez. Após atualizar o Apps Script, uma coluna de avisos é adicionada automaticamente à aba `Usuarios`.
2. Na aba **Escalas**, a liderança usa **Encerrar votação** para fechar a coleta. Para reabrir depois do prazo, use **Reabrir votação** e escolha uma nova data de encerramento a partir de hoje; os votos anteriores são preservados. **Gerar sugestão** mostra uma prévia por data e turno; **Aplicar e substituir equipes** salva a sugestão apenas para as datas futuras. A sugestão considera as funções cadastradas, sua ordem de prioridade e a disponibilidade em cada turno. A mesma pessoa pode receber até um instrumento e um vocal simultaneamente.
3. Abra cada cartão e use **Ajustar ocupações** para corrigir o instrumento e o vocal de quem marcou disponibilidade no turno. Ocupações já salvas de pessoas sem voto continuam na escala; para ajustá-las, reabra a votação e peça que marquem disponibilidade. A escala mostra apenas as ocupações preenchidas; um turno sem pessoas aparece como ainda não definido. Em **Músicas do turno**, escolha a música e seu tom antes de adicioná-la; o tom também pode ser alterado depois, antes da publicação. Cada data e turno mantém seu próprio tom. O tom original precisa estar corretamente informado na música do catálogo; caso contrário, a seleção fica indisponível até corrigir e publicar a cifra. Opcionalmente, salve os links HTTPS de vídeo e slides, que ficam guardados por música para outras datas. As músicas precisam existir no catálogo publicado para os demais aparelhos.
4. Quando desejar divulgar, a liderança usa **Publicar escala** e confirma a substituição das listas pessoais dos integrantes escalados para cada data e turno pelas músicas e tons da escala. As listas de outras datas ou turnos permanecem inalteradas; a publicação de um turno sem músicas substitui sua lista por uma lista vazia. Os membros passam a ver as ocupações nos cartões das datas e sua própria ocupação em **Repertório**. No computador, os turnos aparecem lado a lado; no celular, um abaixo do outro. **Reabrir planejamento** oculta novamente o resultado; ao republicar, as listas são substituídas novamente. A votação pode ser reaberta separadamente.
5. Os botões de copiar para WhatsApp, disponíveis à liderança, copiam separadamente as datas, horários de ensaio, ocupações, músicas e links dos turnos ativos no mês. O envio ao grupo é manual.

Nos domingos comuns, quando ativa, a manhã ensaia às 08:30. À noite, os ensaios são às 11:20 no primeiro e terceiro domingos e às 17:20 no segundo e quarto. O quinto domingo comum não tem escala; pode ser cadastrado separadamente como data especial.

Ao adicionar uma data especial, informe o horário de pelo menos um turno; deixe vazio o turno que não acontecerá. Uma data especial em domingo segue os horários e equipes definidos para ela, inclusive no quinto domingo. Para alterar uma data existente, reabra o planejamento e use **Definir horários de ensaio** no cartão; desativar um turno preserva seus dados para eventual reativação. Datas especiais anteriores sem horário continuam preservadas, mas precisam ser revisadas antes de publicar novamente o mês.

Votos antigos registrados apenas por data são preservados, mas **não são convertidos automaticamente** para manhã ou noite. Os membros precisam marcar novamente os turnos quando a votação estiver aberta. Escalas antigas não possuem ocupações por turno: confira e complete os cargos antes de publicar novamente. Não é feita uma exclusão dos repertórios pessoais anteriores.

Antes de atualizar, faça cópias da aba `Usuarios` e de `escala.json`, substitua o conteúdo do Apps Script e implante uma nova versão na mesma implantação. Preserve as propriedades existentes. Atualize o site em cada aparelho; versões antigas não oferecem o fluxo por turno e podem mostrar menos informações durante a transição.

Para compartilhar os tons das músicas da escala, atualize também o `apps-script/Code.gs` na implantação existente. Enquanto o serviço não for atualizado, a seleção de tom da escala ficará desabilitada e mostrará um aviso; as demais funções continuam disponíveis.

Para a substituição automática dos repertórios, atualize e reimplante o Apps Script e atualize o site em todos os aparelhos. Escalas publicadas antes dessa atualização precisam ser reabertas e republicadas para sincronizar os repertórios. Antes de publicar, faça uma cópia da aba `Usuarios`: a substituição remove as músicas e ajustes pessoais das datas e turnos afetados.

Ao salvar alterações na escala ou nos cadastros, a página atualiza automaticamente os dados afetados. O botão mostra o carregamento e impede envios repetidos. Uma confirmação informa se a mudança foi sincronizada com a equipe ou salva somente neste aparelho. A atualização automática ocorre após alterações feitas no próprio aparelho; use **Atualizar** para buscar mudanças feitas em outros aparelhos.

Os repertórios por data e turno e os perfis são pessoais por nome e sincronizados pelo Apps Script, com cópia local para consulta offline. Novos cadastros devem usar `Nome.Sobrenome` (por exemplo, `Ana.Silva`); espaços repetidos e diferenças entre maiúsculas e minúsculas são ignorados. Os cadastros e repertórios pessoais ficam na aba `Usuarios` da planilha configurada; a escala compartilhada continua em `escala.json` na pasta do Drive. Na primeira execução, os registros do antigo `repertorios-pessoais.json` são copiados para a planilha e o arquivo antigo é preservado como cópia. Em outro aparelho, confirme a mesma conta Google para recuperar o perfil. A gravação exige internet quando o serviço está configurado; alterações offline não são enfileiradas. Sem configuração, os dados ficam apenas no aparelho. Após atualizar `apps-script/Code.gs`, publique uma **nova versão da implantação**; uma implantação antiga não oferece sincronização pessoal. Os repertórios guardam referências às músicas, não seu conteúdo ou seus áudios: publique as alterações do catálogo conforme as instruções acima e atualize cada aparelho; músicas indisponíveis impedem a apresentação até que o catálogo seja atualizado.

Os repertórios compartilhados anteriores permanecem no arquivo da escala e uma cópia local anterior é preservada. Dados pessoais criados no modo local antes de configurar o serviço também permanecem no aparelho. Em **Repertório**, selecione cada data e turno e use **Copiar músicas deste turno** para copiar músicas anteriores disponíveis ao seu repertório pessoal; músicas já presentes mantêm seus ajustes pessoais. Nas novas publicações, as músicas definidas pela liderança substituem as listas pessoais dos integrantes escalados. Faça cópias dos arquivos locais e do Drive antes de migrar.

Os membros abrem **Escalas** para registrar seu perfil e marcam as datas durante o período aberto. Em **Equipe e cadastros**, líderes e sublíderes consultam uma lista única: “Na escala” identifica membros incluídos na escala e “Cadastro ativo · fora da escala” identifica perfis que ainda não entraram. Ambos podem cadastrar e editar membros; líderes autenticados podem alterar cargos. **Desativar cadastro** remove a pessoa, suas disponibilidades e alocações da escala e oculta seu cadastro da lista principal, mas mantém perfil e repertório pessoal na planilha. Use **Mostrar desativados** para encontrar e reativar o cadastro; a reativação não restaura automaticamente a participação na escala. Ao compartilhar, a escala é lida da nuvem e uma cópia recente permanece no aparelho para consulta offline. **Votos e alterações compartilhadas exigem internet** e não entram em uma fila offline. Se outro aparelho alterar a escala enquanto o líder edita, o serviço rejeita a gravação antiga; atualize e tente novamente.

### Segurança e privacidade

- Líderes e sublíderes informam `ADMIN_PASSWORD` no navegador; uma credencial de sessão fica armazenada no aparelho e permite repetir as ações de liderança. Outras pessoas que usem esse navegador poderão usá-la. Limpar os dados do site encerra a sessão; trocar `ADMIN_PASSWORD` invalida as sessões. Senhas fáceis são mais vulneráveis a tentativas de adivinhação.
- A senha administrativa é compartilhada: qualquer pessoa que a conheça pode atribuir a si mesma o cargo de líder ou sublíder e acessar as funções administrativas. Os membros entram pelo nome, sem autenticação, e os dados pessoais podem ser consultados pela API pública. Não use o sistema para dados privados ou sensíveis.
- O Apps Script publicado para “Qualquer pessoa” não autentica os membros; votos podem ser associados a outros membros. O planejamento não publicado exige a credencial de liderança, mas a senha compartilhada não identifica quem realizou uma ação. Para proteção individual real, é preciso um serviço com autenticação própria.
- Enquanto a adição de músicas estiver liberada para membros, qualquer pessoa que conhecer a URL do serviço poderá adicionar referências e ajustes aos repertórios, mesmo sem perfil ou senha. Revise as músicas antes do culto.
- O serviço usa um bloqueio e versão para evitar sobrescrita concorrente. Faça cópias da aba `Usuarios` e do `escala.json` antes de migrar ou alterar a configuração. Dados antigos de funções livres podem precisar de revisão no cadastro.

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
