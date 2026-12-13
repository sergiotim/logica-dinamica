# AGENTS.md — Modo Editor (`/editor`)

Diretrizes específicas para componentes em `src/components/editor/` e rotas do Editor.

## Regra de Ouro do Drag & Drop (`@dnd-kit`)
- O Drag & Drop é **exclusivo** do Modo Editor (`/editor`). O Modo Estudo (`/`) nunca possui drag handles nem reordenação pelo aluno.
- Em listas arrastáveis (`PhaseSidebar`, `QuestionList`):
  1. **Nunca usar `transition-all`:** conflita com os transforms do `@dnd-kit` e causa *rubber-banding*; usar transições específicas como `transition-colors`.
  2. **Touch safety:** aplicar sempre `touch-none` nos drag handles (`GripVertical` / `GripHorizontal`).
  3. **Limites de contêiner:** usar modificadores apropriados (`restrictToVerticalAxis`, `restrictToWindowEdges`).
  4. **Z-index dinâmico:** elevar `zIndex` durante o arrasto (`isDragging ? 50 : 'auto'`) para evitar sobreposição.

## Convenções de UI do Editor
- **Seletor de ícone de fase (`PhaseEditor`):** usa um popover flutuante compacto sobre o ícone atual para economizar espaço vertical.
- **Modal de questão (`QuestionFormModal`):** usa abas ("Editor" com 100% de largura e "Visão do Aluno" com preview ao vivo espelhado via `QuestionPreview`).
- **Acesso mobile:** respeitar o bloqueio/comportamento documentado em `docs/guides/responsividade-mobile.md`.

## Referências do Editor e Analytics
- Especificação do Editor: `docs/specs/editor-spec.md`
- Analytics do Professor: `docs/specs/analytics-spec.md` e `docs/specs/analytics-pagination-spec.md`
