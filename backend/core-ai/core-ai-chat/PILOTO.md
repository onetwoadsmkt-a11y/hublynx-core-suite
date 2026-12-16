# Piloto Core AI CRM — Radar e continuidade

- Reaproveita o chat da área de trabalho; não modifica a função de análise rápida do card.
- “Radar de Atendimento” consulta os dois funis autorizados do piloto, sem chamada Gemini. As filas não se sobrepõem. Sem prazo configurado, ausência de contato ou de ação não é chamado de atraso. O Radar desta versão não filtra por pessoa nem atribui atendimento ausente.
- O resumo que pede “último mês” usa mês calendário anterior (São Paulo). A RPC anterior segue disponível; períodos móveis preservam o fluxo. O ajuste se aplica à análise agregada, não a toda interpretação de filtros da lista.
- Para retomar análise com IA, selecione o mesmo lead ou use a mesma área de trabalho. O servidor pode recuperar até cinco turnos dos últimos 30 dias, privados por empresa/usuário/escopo. Não preenche nem transforma o histórico em anotação CRM, não salva comparações e não persiste cards de listas. “Nova conversa” solicita limpar o contexto do escopo na próxima pergunta. A idade limita a recuperação; a rotina de expurgo físico não faz parte do piloto.
- A ampliação para outros clientes e os parâmetros comerciais por empresa não são parte deste piloto.

## Validação antes de publicar

1. Aplicar 53 e 54 em um projeto de homologação que já tenha as migrações anteriores, nessa ordem. Não aplicar no SafeLog.
2. Publicar o bundle da função `core-ai-chat` em homologação, sem trocar `analyze-lead`:
   `npx --no-install esbuild backend/core-ai/core-ai-chat/index.ts --bundle --format=esm --external:npm:* --outfile=/tmp/core-ai-chat-pilot.js`
3. Publicar a prévia do front-end da mesma branch. Com usuários de teste, abrir o Radar, comparar as três filas e abrir os cards citados.
4. Testar “último mês” e “últimos 30 dias”, cruzando mês e ano. Fechar/recarregar e retomar uma análise do mesmo lead. Confirmar que outro usuário não retoma essa conversa e que uma anotação recente prevalece sobre a memória.
5. `node --test backend/core-ai/core-ai-chat/pilot.test.mjs`, `npm run build` e conferir a migração em banco de teste. Promover somente depois do aceite com o conjunto real.

O rollback da aplicação pode usar a versão anterior do front-end e da função. As migrações são aditivas; não apagar a tabela de memória nem seus dados como parte de um rollback de aplicativo.
