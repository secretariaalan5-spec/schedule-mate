---
name: premium-frontend-design
description: Guia de estilo do sistema Saúde da Mulher (Camocim): tokens, tipografia, componentes e o que é proibido.
---

# Guia de Estilo — Saúde da Mulher (Camocim)

Diretrizes visuais oficiais para o portal clínico. Mudanças visuais devem ser sóbrias, funcionais e consistentes com a identidade da marca, sem exageros decorativos.

## 1. Paleta e Tokens CSS

A paleta oficial deriva do logo da unidade (**azul royal** como cor primária e **ciano** como cor secundária), aplicada exclusivamente via tokens CSS definidos em `src/index.css` e `tailwind.config.ts`:

- **Primária (`--primary`)**: azul royal (`214 84% 36%`) para ações principais, estados ativos e destaques.
- **Secundária (`--secondary`)**: ciano (`196 80% 40%`) para indicadores de apoio e turnos.
- **Terciária (`--tertiary`)**: azul petróleo (`199 70% 32%`) para métricas complementares.
- **Barra lateral / topo mobile (`--sidebar-background`)**: azul royal escuro (`214 80% 28%`).
- **Superfícies**: fundo neutro frio (`--background`) e cartões brancos (`--card`) delimitados por bordas de 1px (`--border`).

**Regra:** É proibido usar cores hex soltas (`#...`) diretamente nos componentes ou páginas. Exceção única: templates HTML gerados para impressão (`src/lib/print*.ts` e `src/components/PrintSlip.tsx`).

## 2. Tipografia

- **Texto e interface (`font-sans`)**: `IBM Plex Sans` (pesos 400, 500, 600, 700 via `@fontsource/ibm-plex-sans`).
- **Dados tabulares e códigos (`font-mono`)**: `IBM Plex Mono` (pesos 400 e 500 via `@fontsource/ibm-plex-mono`) para Cartão SUS, CPF, números de vaga e horários.
- Aplicar `tabular-nums` em contadores, números de vaga e horários para manter alinhamento vertical.

## 3. Componentes e Ícones

- Usar sempre os componentes de biblioteca em `src/components/ui` (`Select`, `Checkbox`, `AlertDialog`, `Dialog`, `Button`, `Input`, `Badge`, etc.) baseados em Radix/shadcn. Não usar `<select>`, `<input type="checkbox">` ou `window.confirm()` nativos na interface.
- Ícones exclusivamente de `lucide-react`, coerentes com a ação que representam.
- Raio de borda padrão: `0.5rem` (`--radius`).
- Hierarquia por contraste e bordas de 1px (`border`) em vez de sombras pesadas (`shadow-sm` no máximo).

## 4. O que é Proibido (Anti-AI Slop)

Para evitar a aparência genérica de interfaces geradas por IA, é proibido usar:

- Glassmorphism ou `backdrop-blur` decorativo em cards, modais ou barras de navegação.
- Manchas desfocadas (`blur-[...]`), brilhos atrás de logos ou fundos com formas decorativas.
- Degradês (`bg-gradient-*`) em avatares, botões ou fundos de tela.
- Emojis na interface (como `✨`).
- `animate-pulse` decorativo em badges, pontos de notificação ou planos de fundo.
- Pesos extremos como `font-black` ou espaçamento exagerado como `tracking-[0.2em]` ou maior.
- Texto menor que `10px` (`text-[9px]` ou menor).
- Sombras coloridas (`shadow-primary/20`, `shadow-[0_8px_32px_...]`) ou ampliação em estado ativo (`scale-105`).
