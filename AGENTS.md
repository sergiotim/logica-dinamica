<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# AGENTS.md — Lógica Dinâmica

Plataforma educacional interativa de Lógica Formal e Cálculo de Predicados (Next.js App Router, React, TypeScript, Tailwind CSS v4, Prisma + Neon Postgres, NextAuth, Jest). Versões exatas em `package.json`.
Opera em dois modos por rota: `/` (Modo Estudo, ordem fixa sem DnD) e `/editor` + `/editor/analytics` (Modo Editor/Docente).

## Comandos
- `npm run dev` — servidor de desenvolvimento Next.js
- `npm run build` — build de produção
- `npm start` — servidor em modo produção
- `npm run lint` — verificação estática ESLint
- `npm test` — suíte completa de testes (Jest)
- `npm run db:generate` — gera o Prisma Client
- `npm run db:push` — aplica o schema Prisma no banco

## Mapa de Arquitetura
- `src/app/` — Rotas (`/`, `/login`, `/editor`, `/editor/analytics`) e Route Handlers (`src/app/api/`).
- `src/components/` — UI base (`ui/`), exercícios (`questions/`) e editor/analytics (`editor/`).
- `src/lib/` — Motor lógico e serviços (`parser.ts`, `analytics.ts`, `storage.ts`, `db.ts`, `auth.ts`, `apiAuth.ts`).
- `src/types/index.ts` — Contratos TypeScript canônicos (`Question`, `Phase`, `EditorState`).
- `prisma/schema.prisma` — Schema do banco (Neon Postgres).
- `docs/README.md` — Índice central de specs, ADRs, RFCs, referências e guias.

## Regras Inegociáveis
- **Git & Branches:** antes de editar arquivos, sempre criar uma nova branch a partir de `development` (nunca editar diretamente em `main`, `development` ou em branch de outra tarefa).
- Preservar intacto o bloco `<!-- BEGIN:nextjs-agent-rules -->` até `<!-- END:nextjs-agent-rules -->` no topo deste arquivo.
- Manter contratos de tipos atualizados em `src/types/index.ts` ao criar ou alterar componentes.
- **Testes (TDD):** toda nova funcionalidade ou correção exige testes Jest equivalentes; executar `npm test` (100% passando) antes de concluir; nunca mascarar falhas alterando asserções ou suprimindo erros.
- **UI & Tipografia:** zero emojis na UI (usar `lucide-react`); usar `JetBrains Mono` estritamente para fórmulas lógicas, variáveis e tabelas-verdade (`Inter` para o restante).
- **Escopo de DnD:** Drag & Drop é exclusivo de `/editor`; nunca adicionar em `/`.

## Documentação Sob Demanda (Progressive Disclosure)
| Quando a tarefa envolver... | Leia antes de agir |
| :--- | :--- |
| Abrir, revisar ou mergear PRs (Stacked PRs) ou criar Issues | `docs/guides/git-pr-issues.md` |
| UI do Editor (`/editor`) e Drag & Drop (`@dnd-kit`) | `src/components/editor/AGENTS.md` |
| Tipos de questão, schemas JSON ou `EditorState` | `docs/reference/estrutura-questoes-json.md` e `src/types/index.ts` |
| Cores, tipografia, tom de voz e componentes visuais | `docs/reference/brand-kit.md` |
| Layout mobile e viewport (`100dvh`, zero page scroll) | `docs/guides/responsividade-mobile.md` |
| Migrações Prisma, Neon Postgres e deploy | `docs/guides/cicd-neon-prisma.md` |
| Regras de negócio, APIs, auth, analytics ou ADRs | `docs/README.md` (`docs/specs/`, `docs/adr/`, `docs/reference/`) |

## Governança deste AGENTS.md
- Limite alvo **≤ 100 linhas** (teto rígido: **150 linhas**).
- Só entra na raiz: comandos exatos, invariantes globais não óbvios e ponteiros de roteamento.
- Regras restritas a um módulo vão para `<subpasta>/AGENTS.md`; workflows sob demanda, schemas e specs vão para `docs/`.
- Nunca duplicar árvores de diretórios, versões do `package.json`, regras de linter/TypeScript ou conteúdo já existente em `docs/`.
