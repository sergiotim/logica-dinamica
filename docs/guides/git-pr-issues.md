# Guia: Fluxo de Pull Requests, Stacked PRs e Padrão de Issues

Este guia define as convenções de colaboração no GitHub para Pull Requests e Issues no repositório **Lógica Dinâmica**.

---

## 1. Fluxo de Pull Requests e Pilhas de PRs (Stacked PRs)

0. **Branch a partir de `development`:**
   - Antes de editar qualquer arquivo, crie uma nova branch dedicada a partir de `development` (`git checkout -b <tipo>/<escopo> development`). Nunca edite diretamente em `main`, `development` ou na branch de outra tarefa.

1. **PRs Pequenos e Revisáveis por Humanos:**
   - Todo PR deve ser **pequeno, atômico e de responsabilidade única** (ex.: separar contratos/backend, testes, componentes de UI e documentação em PRs distintos quando a mudança crescer).
   - Evite PRs extensos ou com mudanças não relacionadas (como refatorações fora de escopo): o diff deve ser tranquilo para um revisor humano ler, validar e solicitar ajustes sem sobrecarga cognitiva.

2. **Descrição Clara, Objetiva e Sem "Encher Linguiça":**
   - A descrição do PR deve explicar **o quê** mudou e **por quê**, além de incluir um **passo a passo objetivo de como testar** as alterações (comandos ou fluxo na UI).
   - Seja direto e conciso: nada de texto genérico, repetições do diff linha a linha ou preenchimento desnecessário.

3. **Criação Encadeada (Stacked PRs):**
   - Ao dividir uma tarefa em uma pilha de PRs, cada branch deve nascer da anterior e o PR deve apontar para a branch anterior (nunca pular etapas):
     - `PR #1` (`branch-1`) → base: `development`
     - `PR #2` (`branch-2`, criada a partir de `branch-1`) → base: `branch-1`
     - `PR #3` (`branch-3`, criada a partir de `branch-2`) → base: `branch-2`
   - Isso garante que o *Files changed* de cada PR exiba exclusivamente as alterações daquela etapa.

4. **Ordem de Revisão e Propagação de Correções:**
   - Revisões e correções seguem **de baixo para cima** (`#1` → `#2` → `#3`).
   - Toda correção aplicada em uma branch intermediária (`branch-k`) deve ser **imediatamente propagada** para todas as branches acima dela na pilha (`branch-(k+1)`, etc.) via `git merge` ou `git rebase`.

5. **Ordem de Merge (Bottom-Up):**
   - O merge na `development` deve ser feito **sempre de baixo para cima** (`#1` → `#2` → `#3`), um PR por vez.
   - Após mergear um PR, a branch deve ser deletada (preferencialmente com *"Automatically delete head branches"* ativo no GitHub) para que o próximo PR da pilha tenha sua base reapontada automaticamente para `development`.
   - Caso a base do próximo PR não seja atualizada automaticamente após o merge do anterior, atualize-a explicitamente (`gh pr edit <numero> --base development`) e atualize a branch antes de prosseguir com o próximo merge.

---

## 2. Padrão de Issues

Toda issue deve ser objetiva e conter **exclusivamente** os itens obrigatórios — **não incluir** seções opcionais como *Causa raiz*, *Proposta de solução*, *Fora de escopo* ou detalhes de implementação:

1. **Problema / Contexto:** Descrição clara do erro ou da necessidade e seu impacto.
2. **Como reproduzir** *(obrigatório para bugs)*: Passo a passo numerado para reproduzir o comportamento atual, além do comportamento esperado.
3. **Critérios de aceitação:** Lista em checkboxes (`- [ ]`) com condições objetivas e verificáveis que definem quando a issue está concluída.
