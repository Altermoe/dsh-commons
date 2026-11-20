/**
 * UnoCSS config for the DSH Commons browser half.
 *
 * The panel is a guest inside the DSH page, not the owner of it. Two rules are
 * therefore non-negotiable:
 *
 * 1. No CSS reset. `presetWind4` can emit a Tailwind v4 preflight; injecting it
 *    would restyle the host application. `build-css.mjs` generates with
 *    `preflights: false` and this config keeps reset off as a second guard.
 * 2. No global selectors. Every utility we ship is declared as a `dshc-`
 *    prefixed shortcut, and theme values are host tokens (`--dsw-*`) rather
 *    than UnoCSS `:root` variables. `build-css.mjs` asserts both.
 *
 * Telegram is borrowed as an information architecture (dense list rows,
 * list-to-detail drill-in, status + timestamp per row), not as a skin: colours,
 * radii, type and motion all come from the host theme tokens.
 * @module
 */
import { defineConfig, presetWind4, transformerVariantGroup } from 'unocss';

/** Host theme tokens reused by every semantic shortcut. */
const token = (name) => `var(--dsw-${name})`;

export default defineConfig({
  presets: [
    presetWind4({
      // The host owns the document reset. Never emit a preflight into its page.
      preflights: { reset: false },
    }),
  ],
  transformers: [transformerVariantGroup()],
  theme: {
    colors: {
      // Map the wind4 palette names onto host semantic tokens so no shortcut
      // ever hardcodes a Telegram blue or a light/dark-specific hex value.
      dshc: {
        label: token('alias-label-primary'),
        secondary: token('alias-label-secondary'),
        tertiary: token('alias-label-tertiary'),
        base: token('alias-bg-base'),
        layer: token('alias-bg-layer-1'),
        raised: token('alias-bg-layer-2'),
        border: token('alias-border-l3'),
        selected: token('alias-border-selected'),
        accent: token('alias-button-primary-fill'),
        'accent-fg': token('alias-label-primary-foreground'),
        hover: token('alias-interactive-bg-hover'),
        active: token('alias-interactive-bg-active'),
        success: token('alias-state-success-primary'),
        error: token('alias-state-error-primary'),
        warn: token('alias-state-warn-primary'),
        idle: token('alias-state-idle-primary'),
        code: token('alias-markdown-code-block'),
      },
    },
  },
  shortcuts: [
    // -- Shell ---------------------------------------------------------------
    ['dshc-u-tabsroot', 'flex flex-col flex-1 min-h-0 min-w-0'],
    // App bar: brand disc, two-line title, one icon action. Close to a mobile
    // messenger header, but the type scale and colours stay on host tokens.
    ['dshc-u-appbar', 'flex flex-none items-center gap-2.5 px-3.5 pt-2 pb-2 bg-dshc-base'],
    [
      'dshc-u-brand',
      'flex-none flex w-9 h-9 items-center justify-center rounded-full bg-dshc-accent text-dshc-accent-fg',
    ],
    ['dshc-u-apptitles', 'flex flex-col flex-1 min-w-0 gap-0.5'],
    ['dshc-u-appname', 'text-18px font-600 text-dshc-accent leading-[1.15]'],
    ['dshc-u-appsub', 'text-11px text-dshc-tertiary truncate'],
    [
      'dshc-u-iconbtn',
      'flex-none flex w-8 h-8 items-center justify-center rounded-full border-0 bg-transparent text-dshc-secondary cursor-pointer hover:bg-dshc-hover',
    ],
    ['dshc-u-node-name', 'text-13px font-500 text-dshc-label'],
    // Node rail: one compact row of chips under the search, like folder tabs.
    ['dshc-u-targetbar', 'flex flex-none items-center gap-1.5 px-3 pb-2 overflow-x-auto'],
    [
      'dshc-u-target',
      'inline-flex items-center gap-1 flex-none max-w-full px-2.5 py-1 rounded-full text-11px text-dshc-secondary bg-transparent border border-dshc-border cursor-pointer hover:bg-dshc-hover',
    ],
    ['dshc-u-target-on', 'bg-dshc-active border-dshc-selected text-dshc-label font-500'],
    ['dshc-u-targetglyph', 'inline-flex flex-none w-4 h-4 items-center justify-center'],
    // Global notices (setup banner, route error, missing-session note) sit above
    // the tab content. They shrink and scroll on very short panels instead of
    // pushing the bottom navigation out of the panel root.
    ['dshc-u-global', 'flex flex-col min-h-0 overflow-y-auto px-3 pt-2 gap-2'],
    ['dshc-u-list', 'flex flex-col min-w-0'],
    ['dshc-u-liststate', 'min-w-0 px-3 py-3'],
    // -- Loading skeleton ----------------------------------------------------
    // Shapes mirror the real rows (48px avatar rail, two text bars, trailing
    // timestamp) so the list does not jump when data lands. Widths and heights
    // are per-instance geometry and stay inline; only the fill is themed.
    ['dshc-u-sr', 'sr-only'],
    ['dshc-u-skel', 'block flex-none rounded-sm bg-dshc-raised'],
    ['dshc-u-skelpill', 'block flex-none rounded-full bg-dshc-raised'],
    ['dshc-u-skelstatus', 'dshc-u-col gap-2 min-w-0'],
    ['dshc-u-skelrow', 'relative flex w-full items-center gap-3 px-3 py-2.5'],
    ['dshc-u-skelavatar', 'flex-none w-12 h-12 rounded-full bg-dshc-raised'],
    ['dshc-u-skelbody', 'dshc-u-col flex-1 min-w-0 gap-2'],
    ['dshc-u-skelcard', 'dshc-u-col gap-2 p-2 rounded-sm bg-dshc-layer'],
    ['dshc-u-col', 'flex flex-col min-h-0 min-w-0'],
    ['dshc-u-row', 'flex items-center min-w-0 gap-2'],
    ['dshc-u-between', 'flex items-center justify-between min-w-0 gap-2'],
    ['dshc-u-grow', 'flex-1 min-w-0'],
    ['dshc-u-scroll', 'flex flex-col flex-1 min-h-0 overflow-y-auto'],
    ['dshc-u-spacer', 'ml-auto'],
    ['dshc-u-truncate', 'truncate min-w-0'],
    ['dshc-u-wrap', 'min-w-0 wrap-anywhere'],
    // -- Telegram-style list row --------------------------------------------
    // Flat rows with an inset hairline, a 48px avatar rail, a two-line body and
    // a right meta column (time over badge). Selection tints the row only.
    [
      'dshc-u-chatrow',
      'relative flex w-full items-center gap-3 px-3 py-2.5 text-left cursor-pointer border-0 bg-transparent hover:bg-dshc-hover',
    ],
    ['dshc-u-chatrow-on', 'bg-dshc-active'],
    [
      'dshc-u-avatar',
      'flex-none flex w-12 h-12 items-center justify-center rounded-full bg-dshc-raised text-15px font-600 text-dshc-secondary',
    ],
    ['dshc-u-chatbody', 'dshc-u-col flex-1 min-w-0 gap-0.5'],
    ['dshc-u-chattitlerow', 'flex items-center gap-1 min-w-0'],
    ['dshc-u-chatmeta', 'flex-none flex flex-col items-end self-start gap-1 pt-0.5'],
    // Necessary text must survive narrow widths: wrap instead of clipping.
    ['dshc-u-chattitle', 'text-15px font-600 text-dshc-label wrap-anywhere'],
    ['dshc-u-chatcheck', 'flex-none inline-flex text-dshc-accent'],
    ['dshc-u-chatexcerpt', 'text-13px text-dshc-tertiary truncate'],
    ['dshc-u-chattime', 'text-11px text-dshc-tertiary tabular-nums'],
    // Unread-style pill; here it carries the capability's scope count.
    [
      'dshc-u-count',
      'inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-10px font-600 tabular-nums bg-dshc-accent text-dshc-accent-fg',
    ],
    // -- Status badge: shape AND text, never colour alone --------------------
    [
      'dshc-u-badge',
      'inline-flex items-center gap-1 flex-none rounded-sm px-1.5 py-0.5 text-11px bg-dshc-raised text-dshc-secondary',
    ],
    ['dshc-u-badge-strong', 'font-500 text-dshc-label'],
    ['dshc-u-chiprow', 'flex flex-wrap items-center gap-1 min-w-0'],
    ['dshc-u-state', 'inline-flex items-center gap-1 flex-none text-11px'],
    ['dshc-u-dot', 'inline-block flex-none w-1.5 h-1.5 rounded-full'],
    // -- Section chrome ------------------------------------------------------
    ['dshc-u-section', 'dshc-u-col gap-2 min-w-0'],
    ['dshc-u-sectionhead', 'dshc-u-between'],
    ['dshc-u-title', 'm-0 text-13px font-500 text-dshc-label'],
    ['dshc-u-subtitle', 'm-0 text-14px font-500 text-dshc-label'],
    ['dshc-u-muted', 'text-12px text-dshc-tertiary'],
    ['dshc-u-code', 'font-mono text-11px wrap-anywhere'],
    [
      'dshc-u-json',
      'm-0 p-2 max-h-55 overflow-auto text-11px whitespace-pre-wrap break-words bg-dshc-code rounded-sm text-dshc-secondary',
    ],
    // -- Controls ------------------------------------------------------------
    [
      'dshc-u-btn',
      'inline-flex items-center justify-center flex-none rounded-sm px-2.5 py-1 text-12px text-dshc-label bg-dshc-layer border border-dshc-border cursor-pointer hover:bg-dshc-hover disabled:opacity-55 disabled:cursor-default',
    ],
    ['dshc-u-btn-primary', 'bg-dshc-accent text-dshc-accent-fg border-transparent'],
    ['dshc-u-btn-small', 'px-2 py-0.5 text-11px'],
    [
      'dshc-u-input',
      'w-full rounded-sm px-2 py-1.5 text-12px text-dshc-label bg-dshc-layer border border-dshc-border outline-none focus-visible:border-dshc-selected focus-visible:ring-1 focus-visible:ring-dshc-selected',
    ],
    ['dshc-u-field', 'dshc-u-col gap-1 min-w-0'],
    // Full-width field inside the expanded two-column admin form.
    ['dshc-u-field-wide', 'dshc-u-field'],
    ['dshc-u-fieldlabel', 'text-12px text-dshc-tertiary'],
    ['dshc-u-form', 'dshc-u-col gap-2 p-2 rounded-md bg-dshc-layer'],
    // Same form, laid out as two columns by the expanded container query.
    ['dshc-u-formgrid', 'dshc-u-form'],
    ['dshc-u-textarea', 'dshc-u-input min-h-16 resize-y font-mono'],
    ['dshc-u-select', 'dshc-u-input'],
    ['dshc-u-listitem', 'dshc-u-col gap-1 p-2 rounded-sm bg-dshc-layer'],
    ['dshc-u-tabs', 'flex flex-wrap gap-1'],
    // -- Search pill ---------------------------------------------------------
    ['dshc-u-searchwrap', 'flex-none px-3 pb-2'],
    [
      'dshc-u-search',
      'flex items-center gap-2 h-9 px-3 rounded-full bg-dshc-layer text-dshc-tertiary',
    ],
    ['dshc-u-searchglyph', 'flex-none inline-flex'],
    [
      'dshc-u-searchinput',
      'flex-1 min-w-0 bg-transparent border-0 outline-none text-13px text-dshc-label',
    ],
    ['dshc-u-warn', 'text-12px text-dshc-warn'],
    ['dshc-u-actions', 'flex flex-wrap items-center gap-1.5 min-w-0'],
    // -- Detail drill-in -----------------------------------------------------
    ['dshc-u-detail', 'dshc-u-col gap-2 min-w-0 p-3'],
    ['dshc-u-detailhead', 'flex items-center gap-3 min-w-0'],
    ['dshc-u-detailtitle', 'm-0 text-14px font-500 text-dshc-label wrap-anywhere'],
    ['dshc-u-detaildesc', 'm-0 text-12px text-dshc-secondary whitespace-pre-wrap wrap-anywhere'],
    ['dshc-u-kv', 'flex gap-2 min-w-0'],
    ['dshc-u-kvlabel', 'flex-none w-19 text-12px text-dshc-tertiary'],
    ['dshc-u-kvvalue', 'min-w-0 text-12px wrap-anywhere'],
    // -- Banner / error ------------------------------------------------------
    ['dshc-u-banner', 'dshc-u-col gap-1.5 p-2.5 rounded-md bg-dshc-layer border border-dshc-warn'],
    ['dshc-u-error', 'dshc-u-col gap-1.5 p-2 rounded-sm bg-dshc-layer'],
    // Error codes are single unbreakable tokens; they must wrap inside a 220px
    // floating pane instead of pushing the panel root wider than its container.
    ['dshc-u-errorcode', 'text-11px font-500 text-dshc-error wrap-anywhere'],
    ['dshc-u-state-text', 'm-0 py-2 text-12px text-dshc-tertiary'],
    // -- Bottom navigation (Radix Tabs) -------------------------------------
    // A floating capsule: every item is an icon disc over a short label, and the
    // active item lifts onto a filled disc. No top border, no full-width bar.
    [
      'dshc-u-tabbar',
      'flex flex-none items-stretch gap-1 mx-2.5 mt-1 mb-2.5 p-1.5 rounded-[22px] bg-dshc-active',
    ],
    [
      'dshc-u-tab',
      'flex flex-1 min-w-0 flex-col items-center gap-1 px-1 pt-1.5 pb-1 rounded-[16px] border-0 bg-transparent text-dshc-tertiary cursor-pointer hover:bg-dshc-hover data-[state=active]:text-dshc-accent data-[state=active]:font-600 data-[state=active]:hover:bg-transparent',
    ],
    ['dshc-u-tabicon', 'relative flex w-8 h-8 items-center justify-center rounded-full'],
    ['dshc-u-tablabel', 'text-11px leading-none max-w-full truncate'],
    [
      'dshc-u-tabcount',
      'absolute -top-1 -right-2 min-w-[18px] h-[18px] px-1 rounded-full inline-flex items-center justify-center bg-dshc-accent text-dshc-accent-fg text-10px font-600 tabular-nums',
    ],
    ['dshc-u-tabpanel', 'dshc-u-scroll p-3 gap-3 outline-none'],
    ['dshc-u-tabpanel-flush', 'dshc-u-tabpanel p-0 gap-0'],
    ['dshc-u-catalog', 'flex flex-col min-w-0 pb-2'],
    // Chat and detail own their own scroll regions, so the tab panel must not
    // add a competing scroll container or padding around them.
    ['dshc-u-chatpanel', 'flex flex-col flex-1 min-h-0 min-w-0 overflow-hidden outline-none'],
    // Search and the node rail stay pinned while the feed scrolls, the way a
    // messenger keeps its filter above the conversation list.
    ['dshc-u-cataloghead', 'sticky top-0 z-10 flex flex-col flex-none bg-dshc-base'],
    // -- Collapsible (Radix) -------------------------------------------------
    ['dshc-u-collapsible', 'dshc-u-col gap-1.5 min-w-0'],
    [
      'dshc-u-collapsible-trigger',
      'dshc-u-between w-full p-2 rounded-sm text-left cursor-pointer hover:bg-dshc-hover',
    ],
    // -- IM chat view --------------------------------------------------------
    // A full-height conversation: tappable header, scrolling message column and
    // a pinned composer. Bubbles stay on host tokens - no hardcoded wallpaper.
    ['dshc-u-chatpage', 'flex flex-col flex-1 min-h-0 min-w-0'],
    ['dshc-u-chathead', 'flex flex-none items-center gap-2 px-2.5 py-2 bg-dshc-base'],
    [
      'dshc-u-chatheadicon',
      'flex-none flex w-9 h-9 items-center justify-center rounded-full border-0 bg-transparent text-dshc-secondary cursor-pointer hover:bg-dshc-hover',
    ],
    [
      'dshc-u-chatheadtitle',
      'flex flex-1 min-w-0 items-center gap-2.5 px-2 py-1 rounded-full border-0 bg-transparent text-left cursor-pointer hover:bg-dshc-hover',
    ],
    [
      'dshc-u-chatheadavatar',
      'flex-none flex w-9 h-9 items-center justify-center rounded-full bg-dshc-raised text-13px font-600 text-dshc-secondary',
    ],
    ['dshc-u-chatheadnames', 'flex flex-col flex-1 min-w-0 gap-0.5'],
    ['dshc-u-chatheadname', 'text-14px font-600 text-dshc-label truncate'],
    ['dshc-u-chatheadsub', 'text-11px text-dshc-tertiary truncate'],
    ['dshc-u-chatscroll', 'flex flex-col flex-1 min-h-0 overflow-y-auto px-3 py-3 gap-2'],
    [
      'dshc-u-chatdate',
      'self-center flex-none rounded-full px-2.5 py-1 text-11px bg-dshc-layer text-dshc-tertiary',
    ],
    ['dshc-u-msgrow', 'flex items-start gap-2 min-w-0 max-w-full'],
    ['dshc-u-msgrow-mine', 'self-end flex-row-reverse'],
    [
      'dshc-u-msgavatar',
      'flex-none flex w-8 h-8 items-center justify-center rounded-full bg-dshc-raised text-11px font-600 text-dshc-secondary',
    ],
    ['dshc-u-msgavatar-empty', 'bg-transparent'],
    ['dshc-u-msgcol', 'flex flex-col min-w-0 max-w-[78%] gap-0.5'],
    ['dshc-u-msgcol-mine', 'items-end'],
    [
      'dshc-u-msgbubble',
      'px-3 py-2 rounded-md bg-dshc-layer text-13px text-dshc-label whitespace-pre-wrap wrap-anywhere',
    ],
    ['dshc-u-msgbubble-mine', 'bg-dshc-accent text-dshc-accent-fg'],
    ['dshc-u-msgtime', 'text-10px text-dshc-tertiary tabular-nums'],
    ['dshc-u-msgtime-mine', 'self-end'],
    ['dshc-u-chatcomposer', 'flex flex-none items-center gap-2 px-3 py-2 bg-dshc-base'],
    [
      'dshc-u-composerfield',
      'flex flex-1 min-w-0 items-center gap-2 px-3 py-2 rounded-full bg-dshc-layer',
    ],
    [
      'dshc-u-composerinput',
      'flex-1 min-w-0 bg-transparent border-0 outline-none text-13px text-dshc-label',
    ],
    [
      'dshc-u-composersend',
      'flex-none flex w-9 h-9 items-center justify-center rounded-full border-0 bg-dshc-accent text-dshc-accent-fg cursor-pointer hover:bg-dshc-hover disabled:opacity-55 disabled:cursor-default',
    ],
    ['dshc-u-composericon', 'flex-none inline-flex text-dshc-tertiary'],
    // -- Channel detail page -------------------------------------------------
    // Profile, quick actions and a horizontal tab strip. The function tab hosts
    // the manifest information away from the conversation.
    ['dshc-u-detailappbar', 'flex flex-none items-center gap-2 px-2.5 py-2 bg-dshc-base'],
    ['dshc-u-detailappbar-title', 'flex-1 text-14px font-600 text-dshc-label'],
    ['dshc-u-channelprofile', 'flex flex-none flex-col items-center gap-2 px-4 pt-3 pb-2'],
    [
      'dshc-u-channelavatar',
      'flex-none flex w-18 h-18 items-center justify-center rounded-full bg-dshc-raised text-22px font-600 text-dshc-secondary',
    ],
    ['dshc-u-channelname', 'm-0 text-16px font-600 text-dshc-label wrap-anywhere'],
    ['dshc-u-channelcount', 'text-12px text-dshc-tertiary'],
    ['dshc-u-channelactions', 'flex flex-none items-center justify-center gap-2 px-3 py-2'],
    [
      'dshc-u-channelaction',
      'flex flex-1 min-w-0 flex-col items-center gap-1 px-2 py-2 rounded-md bg-dshc-layer border-0 text-dshc-secondary text-11px cursor-pointer hover:bg-dshc-hover',
    ],
    ['dshc-u-channelaction-on', 'text-dshc-accent font-600'],
    ['dshc-u-detailtabs', 'flex flex-none gap-1 px-3 py-2 overflow-x-auto'],
    [
      'dshc-u-detailtab',
      'flex-none px-3 py-1.5 rounded-full bg-transparent border-0 text-12px text-dshc-tertiary cursor-pointer hover:bg-dshc-hover data-[state=active]:bg-dshc-active data-[state=active]:text-dshc-label data-[state=active]:font-600 data-[state=active]:hover:bg-transparent',
    ],
    ['dshc-u-memberlist', 'flex flex-col min-w-0'],
    ['dshc-u-member', 'flex items-center gap-3 px-3 py-2'],
    [
      'dshc-u-memberavatar',
      'flex-none flex w-10 h-10 items-center justify-center rounded-full bg-dshc-raised text-13px font-600 text-dshc-secondary',
    ],
    ['dshc-u-memberbody', 'flex flex-col flex-1 min-w-0 gap-0.5'],
    ['dshc-u-membername', 'text-13px font-500 text-dshc-label'],
    ['dshc-u-memberstatus', 'text-11px text-dshc-tertiary'],
  ],
});
