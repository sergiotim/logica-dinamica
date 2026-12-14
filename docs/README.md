# Documentação — Lógica Dinâmica

Este diretório segue o modelo **Docs-as-Code**: toda documentação técnica, arquitetural e de produto é versionada em Markdown junto com o código-fonte.

> **Issues de bugs e tarefas cotidianas** são gerenciadas diretamente no [GitHub Issues](https://github.com/sergiotim/logica-dinamica/issues) e vinculadas ao repositório via branches e Pull Requests.

---

## Estrutura de Pastas

| Diretório | Propósito | Regra de Manutenção |
| :--- | :--- | :--- |
| [`specs/`](./specs) | Especificações funcionais e técnicas (`SPEC-XXX`) | Atualizadas no mesmo PR sempre que uma regra de negócio mudar |
| [`adr/`](./adr) | Architecture Decision Records (`ADR-XXX`) | Registros imutáveis (*append-only*); novas decisões substituem as anteriores |
| [`rfcs/`](./rfcs) | Requests for Comments / Propostas arquiteturais | Propostas debatidas antes da implementação de mudanças estruturais |
| [`reference/`](./reference) | Referências técnicas, schemas JSON, brand kit e arquitetura | Consulta factual de estruturas de dados e design system |
| [`guides/`](./guides) | Guias operacionais e de UX/CI-CD | Receitas práticas de operação, deploy e responsividade |

---

## Índice Rápido

### Especificações (`docs/specs/`)
- [`SPEC-001` — Lobby e Sistema de Fases](./specs/lobby-spec.md)
- [`SPEC-002` — Editor de Conteúdo](./specs/editor-spec.md)
- [`SPEC-003` — Parser Lógico e Tabela-Verdade](./specs/parser-spec.md)
- [`SPEC-004` — Formalização Lógica](./specs/formalizacao-spec.md)
- [`SPEC-005` — Autenticação Google, RBAC e Neon Postgres](./specs/auth-db-spec.md)
- [`SPEC-006` — Importação e Exportação em Lote](./specs/import-export-spec.md)
- [`SPEC-007` — Dashboard de Análises do Professor](./specs/analytics-spec.md)
- [`SPEC-008` — Visibilidade de Fases e Questões](./specs/visibility-spec.md)
- [`SPEC-009` — Analytics de Conteúdo e Dificuldade](./specs/content-analytics-spec.md)
- [`SPEC-010` — Otimização e Paginação no Analytics](./specs/analytics-pagination-spec.md)
- [Formalização de Argumentos](./specs/formalizacao-argumento-spec.md)
- [Múltipla Escolha](./specs/multipla-escolha-spec.md)

### Decisões de Arquitetura (`docs/adr/`)
- [ADR-001 — Sincronização Granular e Adapter Neon](./adr/adr-001-granular-sync-neon-adapter.md)
- [ADR-002 — Sincronização Granular de Operações Estruturais de Fases](./adr/adr-002-granular-phase-structural-sync.md)
- [ADR-003 — Sincronização Granular de Operações em Questões Individuais](./adr/adr-003-granular-question-sync.md)
- [ADR-004 — Paginação Server-Side e Lazy Loading Completo no Dashboard de Analytics](./adr/adr-004-server-side-analytics-pagination-lazy-loading.md)

### Propostas Técnicas (`docs/rfcs/`)
- [RFC-001 — Resiliência de Sync com Banco e Driver Serverless](./rfcs/rfc-001-resiliencia-sync-banco.md)

### Referências (`docs/reference/`)
- [Estrutura das Questões (JSON)](./reference/estrutura-questoes-json.md)
- [Regras de Importação por IA](./reference/regras-importacao-ia.md)
- [Brand Kit & Design System](./reference/brand-kit.md)
- [Persistência de Submissões e Progresso](./reference/persistencia-submissoes-e-progresso.md)
- [Registro de Sessão e Progressão](./reference/registro-sessao-progressao.md)
- [Arquitetura do Dashboard de Analytics](./reference/analytics-dashboard.md)
- [Resiliência de Banco e Escalabilidade](./reference/resiliencia-banco-e-escalabilidade.md)

### Guias Operacionais (`docs/guides/`)
- [CI/CD, Neon PostgreSQL e Prisma](./guides/cicd-neon-prisma.md)
- [Responsividade Mobile](./guides/responsividade-mobile.md)
- [Fluxo de PRs (Stacked PRs) e Padrão de Issues](./guides/git-pr-issues.md)
