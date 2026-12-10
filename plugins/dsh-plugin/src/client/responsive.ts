/**
 * Responsive layer for the Commons panel.
 *
 * Base geometry lives in the atomic shortcuts (`uno.config.mjs`); this module
 * adapts that geometry to the container's width. Container queries are the
 * whole mechanism: the panel is a guest in a resizable DSH column, so its
 * width is independent of the viewport and media queries would answer the
 * wrong question.
 *
 * Every selector starts with `.dshc-root`, so a rule can never restyle the
 * host page. Breakpoints are interpolated from `layout.ts`; the CSS is
 * appended after the generated utilities in `PANEL_CSS`, so overrides win on
 * equal specificity through order as well as through the extra root selector.
 *
 * Band boundaries:
 *   - `mini` gets its own rule *after* `compact`, because both queries match
 *     below 260px and the mini rule must win the cascade.
 * @module
 */
import {
  COMMUNITY_SHORTCUT_ROW_WIDTH,
  PANEL_BREAKPOINTS,
  SECTION_NAV_WIDTH,
  SPLIT_LAYOUT_BREAKPOINT,
} from './layout.js';

const { compact, regular, wide, expanded } = PANEL_BREAKPOINTS;

/** Named container the panel root establishes for the panel bands. */
const CONTAINER = 'dshc-panel';

/**
 * `mini`: a floating pane (host minimum 220px) or a split half. Only the
 * navigation glyphs, the avatar rail and one text column survive; the
 * supplementary meta rail and the composer's decorative icons step out.
 */
const MINI = `
@container ${CONTAINER} (max-width:${compact - 1}px){
  .dshc-root .dshc-u-appbar{padding-inline:8px;gap:6px}
  .dshc-root .dshc-u-brand{width:28px;height:28px}
  .dshc-root .dshc-u-appname{font-size:15px}
  .dshc-root .dshc-u-appsub{font-size:10px}
  .dshc-root .dshc-u-iconbtn{width:26px;height:26px}
  .dshc-root .dshc-u-searchwrap{padding-inline:8px}
  .dshc-root .dshc-u-global{padding-inline:8px}
  .dshc-root .dshc-u-chatrow{padding-inline:8px;gap:8px}
  .dshc-root .dshc-u-avatar{width:36px;height:36px;font-size:12px}
  .dshc-root .dshc-u-list>.dshc-u-chatrow:not(:last-child)::after{left:52px;right:8px}
  .dshc-root .dshc-u-chattime,.dshc-root .dshc-u-chatmeta .dshc-u-state .dshc-u-muted{display:none}
  .dshc-root .dshc-u-tabbar{gap:1px;margin-inline:6px;margin-bottom:8px;padding:3px;border-radius:16px}
  .dshc-root .dshc-u-tab{gap:0;padding-top:2px;padding-bottom:2px}
  .dshc-root .dshc-u-tabicon{width:26px;height:26px}
  /* The label leaves the visual layout but stays in the accessibility tree:
     the icon is decorative, so hiding the text entirely would turn the bottom
     navigation into four unnamed tabs. */
  .dshc-root .dshc-u-tablabel{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
  .dshc-root .dshc-u-tabpanel{padding:8px;gap:8px}
  .dshc-root .dshc-u-tabpanel-flush{padding:0;gap:0}
  .dshc-root .dshc-u-liststate{padding-inline:8px}
  .dshc-root .dshc-u-chathead{padding-inline:6px;gap:1px}
  .dshc-root .dshc-u-chatheadicon{width:30px;height:30px}
  .dshc-root .dshc-u-chatheadtitle{padding-inline:4px;gap:1.5px}
  .dshc-root .dshc-u-chatheadavatar{width:28px;height:28px;font-size:11px}
  .dshc-root .dshc-u-chatheadname{font-size:13px}
  .dshc-root .dshc-u-chatscroll{padding:8px;gap:6px}
  .dshc-root .dshc-u-msgavatar{width:24px;height:24px;font-size:10px}
  .dshc-root .dshc-u-msgcol{max-width:88%}
  .dshc-root .dshc-u-msgbubble{padding:6px 10px}
  .dshc-root .dshc-u-chatcomposer{padding-inline:8px;gap:4px}
  .dshc-root .dshc-u-composerfield{padding:6px 10px;gap:4px}
  .dshc-root .dshc-u-composericon{display:none}
  .dshc-root .dshc-u-composersend{width:32px;height:32px}
  .dshc-root .dshc-u-skelrow{padding-inline:8px;gap:8px}
  .dshc-root .dshc-u-skelavatar{width:36px;height:36px}
  .dshc-root .dshc-u-channelprofile{padding-inline:8px}
  .dshc-root .dshc-u-channelavatar{width:52px;height:52px;font-size:18px}
  .dshc-root .dshc-u-channelname{font-size:15px}
  .dshc-root .dshc-u-channelactions{padding-inline:8px;gap:2px}
  .dshc-root .dshc-u-channelaction{padding-inline:2px;font-size:10px}
  .dshc-root .dshc-u-detailtabs{padding-inline:8px;gap:2px}
  .dshc-root .dshc-u-detailtab{padding-inline:8px}
  .dshc-root .dshc-u-detail{padding:8px;gap:8px}
  .dshc-root .dshc-u-member{padding-inline:8px;gap:8px}
  .dshc-root .dshc-u-memberavatar{width:32px;height:32px;font-size:12px}
  .dshc-root .dshc-u-form{padding:6px;gap:6px}
  .dshc-root .dshc-u-json{max-height:160px}
  .dshc-root .dshc-u-kv{flex-direction:column;gap:1px}
  .dshc-root .dshc-u-kvlabel{width:auto}
  .dshc-root .dshc-u-detailappbar{padding-inline:6px}
  .dshc-root .dshc-u-detailappbar-title{font-size:13px}
  .dshc-root .dshc-u-channelcount,.dshc-root .dshc-u-warn{font-size:11px}

  .dshc-root .dshc-im-tabhead{padding:6px 8px 4px;gap:6px}
  .dshc-root .dshc-im-section-nav{--dshc-im-nav-clearance:54px}
  .dshc-root .dshc-im-tabbar{gap:1px;margin-inline:6px;margin-bottom:8px;padding:3px;border-radius:18px}
  .dshc-root .dshc-im-tabbar__icon{width:28px;height:23px}
  .dshc-root .dshc-im-tabbar__item{font-size:9px}
  .dshc-root .dshc-im-header{min-height:46px;padding:4px}
  .dshc-root .dshc-im-header__title{font-size:14px}
  .dshc-root .dshc-im-header__subtitle{font-size:10px}
  .dshc-root .dshc-im-chatrow:not(.dshc-im-chatrow--community){padding-inline:8px;gap:8px}
  .dshc-root .dshc-im-chatrow__more,.dshc-root .dshc-im-msg__time{display:none}
  .dshc-root .dshc-im-chatrow--community .dshc-im-chatrow__time{display:none}
  .dshc-root .dshc-im-tabbar__label{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
  .dshc-root .dshc-im-tabbar__item{padding-top:3px;padding-bottom:2px}
  .dshc-root .dshc-im-fab{right:10px;bottom:76px;width:44px;height:44px;border-radius:14px}
  .dshc-root .dshc-im-sheet{margin:0 4px 4px;border-radius:14px}
  .dshc-root .dshc-im-toasts{bottom:68px}
  .dshc-root .dshc-im-screen__scroll,.dshc-root .dshc-im-chats{padding-inline:0}
  .dshc-root .dshc-im-guide{padding-inline:8px}
  .dshc-root .dshc-im-guide-card{margin-inline:8px}
  .dshc-root .dshc-im-guide__diagram svg{display:none}
  .dshc-root .dshc-im-chat__scroll{padding-inline:6px}
  .dshc-root .dshc-im-chat__pinned{padding-inline:8px}
  .dshc-root .dshc-im-composer{padding-inline:6px}
  .dshc-root .dshc-im-composer__field{padding-inline:2px}
  .dshc-root .dshc-im-composer__more,.dshc-root .dshc-im-composer__send{width:34px;height:34px}
  .dshc-root .dshc-im-msg__bubble{max-width:100%}
  .dshc-root .dshc-im-media-grid{max-width:100%}
  .dshc-root .dshc-im-profilecard{grid-template-columns:auto minmax(0,1fr);gap:6px;padding:10px}
  .dshc-root .dshc-im-profilecard>.dshc-im-avatar{width:34px;height:34px;font-size:13px}
  .dshc-root .dshc-im-profilecard__identity{grid-column:1/-1;grid-row:2}
  .dshc-root .dshc-im-profilecard__name{font-size:15px}
  .dshc-root .dshc-im-profilecard>.dshc-im-button{grid-column:2;grid-row:1;justify-self:end;padding-inline:4px}
  .dshc-root .dshc-im-profile-pane .dshc-im-row{gap:8px;padding-inline:10px}
  .dshc-root .dshc-im-profile-pane .dshc-im-row__tile{width:28px;height:28px}
  .dshc-root .dshc-im-album{grid-template-columns:repeat(2,minmax(0,1fr))}
}
`;

/**
 * `compact`: the tracked column dragged toward its 300px floor. Paddings and
 * the avatar rail shrink, key/value rows stack, and the composer keeps only
 * its functional controls.
 */
const COMPACT = `
@container ${CONTAINER} (max-width:${regular - 1}px){
  .dshc-root .dshc-u-appbar{padding-inline:12px;gap:8px}
  .dshc-root .dshc-u-brand{width:32px;height:32px}
  .dshc-root .dshc-u-appname{font-size:16px}
  .dshc-root .dshc-u-iconbtn{width:30px;height:30px}
  .dshc-root .dshc-u-searchwrap{padding-inline:12px}
  .dshc-root .dshc-u-global{padding-inline:12px}
  .dshc-root .dshc-u-chatrow{padding-inline:12px;gap:10px}
  .dshc-root .dshc-u-avatar{width:40px;height:40px;font-size:13px}
  .dshc-root .dshc-u-list>.dshc-u-chatrow:not(:last-child)::after{left:62px;right:12px}
  .dshc-root .dshc-u-tabbar{gap:2px;margin-inline:8px;padding:4px;border-radius:18px}
  .dshc-root .dshc-u-tab{gap:2px}
  .dshc-root .dshc-u-tablabel{font-size:10px}
  .dshc-root .dshc-u-tabpanel{padding:12px;gap:12px}
  .dshc-root .dshc-u-liststate{padding-inline:12px}
  .dshc-root .dshc-u-chathead{padding-inline:8px}
  .dshc-root .dshc-u-chatheadavatar{width:32px;height:32px}
  .dshc-root .dshc-u-chatscroll{padding:12px;gap:8px}
  .dshc-root .dshc-u-msgcol{max-width:84%}
  .dshc-root .dshc-u-chatcomposer{padding-inline:12px;gap:6px}
  .dshc-root .dshc-u-composericon{display:none}
  .dshc-root .dshc-u-skelrow{padding-inline:12px;gap:10px}
  .dshc-root .dshc-u-skelavatar{width:40px;height:40px}
  .dshc-root .dshc-u-channelprofile{padding-inline:12px}
  .dshc-root .dshc-u-channelavatar{width:56px;height:56px;font-size:18px}
  .dshc-root .dshc-u-channelactions{padding-inline:12px;gap:4px}
  .dshc-root .dshc-u-channelaction{padding-inline:4px;font-size:10px}
  .dshc-root .dshc-u-detailtabs{padding-inline:12px;gap:4px}
  .dshc-root .dshc-u-detailtab{padding-inline:10px}
  .dshc-root .dshc-u-detail{padding:12px}
  .dshc-root .dshc-u-kv{flex-direction:column;gap:1px}
  .dshc-root .dshc-u-kvlabel{width:auto}
  .dshc-root .dshc-u-json{max-height:190px}

  .dshc-root .dshc-im-tabhead{padding-inline:12px}
  .dshc-root .dshc-im-chats__searchlabel{font-size:13px}
  .dshc-root .dshc-im-tabbar{margin-inline:10px}
  .dshc-root .dshc-im-fab{right:14px;bottom:88px}
  .dshc-root .dshc-im-toasts{bottom:84px}
}
`;

/**
 * `wide`: the default 45%-of-frame column. Paddings and the avatar rail grow
 * with the extra room; long-form content keeps a readable measure instead of
 * stretching, and the bottom navigation becomes a centered capsule.
 */
const WIDE = `
@container ${CONTAINER} (min-width:${wide}px){
  .dshc-root .dshc-u-appbar{padding-inline:16px;gap:12px}
  .dshc-root .dshc-u-chatrow{padding-inline:16px;gap:14px}
  .dshc-root .dshc-u-avatar{width:52px;height:52px}
  .dshc-root .dshc-u-list>.dshc-u-chatrow:not(:last-child)::after{left:82px;right:16px}
  .dshc-root .dshc-u-searchwrap{padding-inline:16px}
  .dshc-root .dshc-u-tabbar{width:min(100% - 32px,440px);margin-inline:auto;margin-bottom:16px;padding:6px;gap:4px}
  .dshc-root .dshc-u-tabicon{width:34px;height:34px}
  .dshc-root .dshc-u-tabpanel:not(.dshc-u-tabpanel-flush){padding-block:16px;padding-inline:max(16px,calc((100% - 640px)/2));gap:16px}
  .dshc-root .dshc-u-global{padding-inline:max(16px,calc((100% - 640px)/2))}
  .dshc-root .dshc-u-chathead{padding-inline:14px}
  .dshc-root .dshc-u-chatscroll{padding:16px;gap:10px}
  .dshc-root .dshc-u-msgcol{max-width:min(72%,460px)}
  .dshc-root .dshc-u-chatcomposer{padding-inline:max(16px,calc((100% - 640px)/2))}
  .dshc-root .dshc-u-form>.dshc-u-btn,.dshc-root .dshc-u-banner>.dshc-u-btn,.dshc-root .dshc-u-error>.dshc-u-btn{align-self:flex-start}
  .dshc-root .dshc-u-channelprofile{padding-block:16px;gap:8px}
  .dshc-root .dshc-u-channelavatar{width:84px;height:84px;font-size:24px}
  .dshc-root .dshc-u-channelname{font-size:18px}
  .dshc-root .dshc-u-channelactions{width:100%;max-width:520px;margin-inline:auto}
  .dshc-root .dshc-u-detailtabs{justify-content:center;gap:6px}
  .dshc-root .dshc-u-detailtab{padding-inline:16px}
  .dshc-root .dshc-u-detail{padding-block:16px;padding-inline:max(16px,calc((100% - 640px)/2))}
  .dshc-root .dshc-u-member{padding-inline:16px}
  .dshc-root .dshc-u-skelrow{padding-inline:16px;gap:14px}
  .dshc-root .dshc-u-skelavatar{width:52px;height:52px}
  .dshc-root .dshc-u-json{max-height:260px}

  .dshc-root .dshc-im-tabhead{padding-inline:max(16px,calc((100% - 780px)/2))}
  .dshc-root .dshc-im-chats{width:100%;max-width:880px;margin-inline:auto}
  .dshc-root .dshc-im-tabbar{width:min(100% - 32px,480px);margin-inline:auto;margin-bottom:14px}
  .dshc-root .dshc-im-header{padding-inline:max(10px,calc((100% - 860px)/2))}
  .dshc-root .dshc-im-screen__scroll{padding-inline:max(16px,calc((100% - 780px)/2))}
  .dshc-root .dshc-im-chat__scroll{padding-inline:max(16px,calc((100% - 780px)/2))}
  .dshc-root .dshc-im-chat__pinned{padding-inline:max(16px,calc((100% - 780px)/2))}
  .dshc-root .dshc-im-composer{padding-inline:max(16px,calc((100% - 780px)/2))}
  .dshc-root .dshc-im-fab{right:max(16px,calc((100% - 880px)/2))}
  .dshc-root .dshc-im-sheet{width:min(100% - 24px,460px);margin-inline:auto;margin-bottom:16px}
  .dshc-root .dshc-im-chat__selbar{padding-inline:max(16px,calc((100% - 860px)/2))}
}
`;

/**
 * `expanded`: a dragged-wide or fullscreen panel. Content stops growing at a
 * readable measure and centers, the catalog keeps conversation-list density
 * instead of stretching rows edge to edge, and guided admin forms use two
 * columns.
 */
const EXPANDED = `
@container ${CONTAINER} (min-width:${expanded}px){
  .dshc-root .dshc-u-appbar{padding-inline:max(16px,calc((100% - 760px)/2))}
  .dshc-root .dshc-u-chathead{padding-inline:max(14px,calc((100% - 760px)/2))}
  .dshc-root .dshc-u-tabbar{width:min(100% - 48px,480px);margin-bottom:20px}
  .dshc-root .dshc-u-tabpanel:not(.dshc-u-tabpanel-flush){padding-block:20px;padding-inline:max(20px,calc((100% - 720px)/2))}
  .dshc-root .dshc-u-cataloghead>.dshc-u-searchwrap,.dshc-root .dshc-u-catalog>.dshc-u-list,.dshc-root .dshc-u-catalog>.dshc-u-liststate{width:100%;max-width:860px;margin-inline:auto}
  .dshc-root .dshc-u-chatscroll{padding-inline:max(20px,calc((100% - 720px)/2));gap:12px}
  .dshc-root .dshc-u-chatcomposer{padding-inline:max(20px,calc((100% - 720px)/2))}
  .dshc-root .dshc-u-global{padding-inline:max(20px,calc((100% - 720px)/2))}
  .dshc-root .dshc-u-msgcol{max-width:min(64%,480px)}
  .dshc-root .dshc-u-channelprofile,.dshc-root .dshc-u-channelactions,.dshc-root .dshc-u-detailtabs{width:100%;max-width:680px;margin-inline:auto}
  .dshc-root .dshc-u-detail,.dshc-root .dshc-u-memberlist{width:100%;max-width:680px;margin-inline:auto}
  .dshc-root .dshc-u-detail{padding-inline:24px}
  .dshc-root .dshc-u-form>.dshc-u-btn,.dshc-root .dshc-u-banner>.dshc-u-btn,.dshc-root .dshc-u-error>.dshc-u-btn{align-self:flex-start}
  .dshc-root .dshc-u-json{max-height:320px}

  .dshc-root .dshc-im-tabhead{padding-inline:max(20px,calc((100% - 900px)/2))}
  .dshc-root .dshc-im-chats{max-width:980px}
  .dshc-root .dshc-im-tabbar{width:min(100% - 48px,520px);margin-bottom:18px}
  .dshc-root .dshc-im-header{padding-inline:max(14px,calc((100% - 980px)/2))}
  .dshc-root .dshc-im-screen__scroll{padding-inline:max(20px,calc((100% - 880px)/2))}
  .dshc-root .dshc-im-chat__scroll{padding-inline:max(20px,calc((100% - 860px)/2))}
  .dshc-root .dshc-im-composer{padding-inline:max(20px,calc((100% - 860px)/2))}
  .dshc-root .dshc-im-fab{right:max(20px,calc((100% - 980px)/2))}
  .dshc-root .dshc-im-album{grid-template-columns:repeat(4,minmax(0,1fr))}
}
`;

const SPLIT = `
@container ${CONTAINER} (width > ${SPLIT_LAYOUT_BREAKPOINT}px){
  .dshc-root .dshc-im-shell,.dshc-root .dshc-im-workspace{flex-direction:row}
  .dshc-root .dshc-im-shell{reading-flow:flex-visual}
  .dshc-root .dshc-im-shell[data-section-root] .dshc-im-tabbar{
    position:static;order:-1;display:flex;flex-direction:column;flex:0 0 60px;
    width:60px;margin:0;padding:8px 4px;border-radius:0;overflow-y:auto;
    border-right:1px solid var(--dshc-im-hairline);box-shadow:none;
  }
  .dshc-root .dshc-im-tabbar__item{flex:none;justify-content:center;min-height:44px;padding:4px 2px}
  .dshc-root .dshc-im-shell[data-section-root] .dshc-im-section-nav{
    flex:0 0 clamp(${SECTION_NAV_WIDTH.min}px,var(--dshc-im-section-width),min(50cqw,${SECTION_NAV_WIDTH.max}px));
    display:flex;z-index:1;
    container:dshc-im-section / inline-size;
    --dshc-im-nav-clearance:8px;
  }
  .dshc-root .dshc-im-shell[data-section-root] .dshc-im-main{
    display:flex;overflow:hidden;z-index:0;container:dshc-im-main / inline-size;
  }
  .dshc-root .dshc-im-shell[data-section-root=true] .dshc-im-workspace[data-page-reveal-root] .dshc-im-page--section{
    animation:none;
  }
  .dshc-root .dshc-im-shell[data-section-root=true] .dshc-im-workspace[data-page-enter] .dshc-im-page--main{
    animation:var(--dshc-im-page-animation);
  }
  .dshc-root .dshc-im-section-resize{display:block}
  .dshc-root .dshc-im-fab{right:12px;bottom:12px}
  .dshc-root .dshc-im-toasts{bottom:20px}
}

@container dshc-im-section (inline-size < ${regular}px){
  .dshc-root .dshc-im-section-nav .dshc-im-screen__scroll{padding-inline:4px}
  .dshc-root .dshc-im-section-nav .dshc-im-tabhead,.dshc-root .dshc-im-section-nav .dshc-im-section{padding-inline:8px}
  .dshc-root .dshc-im-section-nav .dshc-im-chatrow__main{padding-inline:8px 2px;gap:6px}
  .dshc-root .dshc-im-section-nav .dshc-im-chatrow--sub .dshc-im-chatrow__main{padding-inline-start:14px;gap:6px}
  .dshc-root .dshc-im-section-nav .dshc-im-chatrow .dshc-im-avatar,.dshc-root .dshc-im-section-nav .dshc-im-capavatar{width:32px;height:32px;font-size:12px}
  .dshc-root .dshc-im-section-nav .dshc-im-chatrow__more{width:26px;margin-inline-end:2px}
  .dshc-root .dshc-im-section-nav .dshc-im-chatrow__chev{width:26px}
  .dshc-root .dshc-im-section-nav .dshc-im-chatrow__time{display:none}
  .dshc-root .dshc-im-section-nav .dshc-im-chatrow::after{left:46px;right:8px}
  .dshc-root .dshc-im-section-nav .dshc-im-chatrow--sub::after{left:52px}
  .dshc-root .dshc-im-section-nav .dshc-im-row{padding-inline:8px;gap:6px}
  .dshc-root .dshc-im-section-nav .dshc-im-row .dshc-im-avatar--lg,.dshc-root .dshc-im-section-nav .dshc-im-row__tile{width:28px;height:28px}
  .dshc-root .dshc-im-section-nav .dshc-im-empty{padding-inline:8px}
  .dshc-root .dshc-im-section-nav .dshc-im-profilecard{grid-template-columns:auto minmax(0,1fr);gap:6px;margin-inline:4px;padding:10px}
  .dshc-root .dshc-im-section-nav .dshc-im-profilecard>.dshc-im-avatar{width:34px;height:34px;font-size:13px}
  .dshc-root .dshc-im-section-nav .dshc-im-profilecard__identity{grid-column:1/-1;grid-row:2}
  .dshc-root .dshc-im-section-nav .dshc-im-profilecard__name{font-size:15px}
  .dshc-root .dshc-im-section-nav .dshc-im-profilecard>.dshc-im-button{grid-column:2;grid-row:1;justify-self:end;padding-inline:4px;white-space:normal;overflow-wrap:anywhere}
}

@container dshc-im-main (inline-size < ${regular}px){
  .dshc-root .dshc-im-main .dshc-im-header,.dshc-root .dshc-im-main .dshc-im-chat__selbar,
  .dshc-root .dshc-im-main .dshc-im-composer,.dshc-root .dshc-im-main .dshc-im-chat__scroll,
  .dshc-root .dshc-im-main .dshc-im-chat__pinned,.dshc-root .dshc-im-main .dshc-im-screen__scroll{padding-inline:6px}
  .dshc-root .dshc-im-main .dshc-im-header .dshc-im-iconbtn,.dshc-root .dshc-im-main .dshc-im-chat__selbar .dshc-im-iconbtn{width:32px;height:32px}
  .dshc-root .dshc-im-main .dshc-im-composer__more,.dshc-root .dshc-im-main .dshc-im-composer__send{width:34px;height:34px}
  .dshc-root .dshc-im-main .dshc-im-composer__field{padding-inline:2px}
  .dshc-root .dshc-im-main .dshc-im-chat__header .dshc-im-avatar--sm{width:28px;height:28px}
  .dshc-root .dshc-im-main .dshc-im-chat__header .dshc-im-header__identity{gap:4px}
  .dshc-root .dshc-im-main .dshc-im-header__title{font-size:14px}
}
`;

const COMMUNITY = `
@container dshc-community (inline-size < ${COMMUNITY_SHORTCUT_ROW_WIDTH}px){
  .dshc-root .dshc-im-community-panel .dshc-im-quick:has(>.dshc-im-quick__btn:nth-child(3)){
    grid-auto-flow:row;grid-template-columns:repeat(2,minmax(0,1fr));
  }
  .dshc-root .dshc-im-community-panel .dshc-im-quick__btn:nth-child(3):last-child{grid-column:1/-1}
}
`;

/**
 * The responsive layer, ordered from base-side rules outward. `mini` follows
 * `compact` on purpose: both match under 260px and mini must refine it.
 */
export const RESPONSIVE_CSS = `${COMPACT}\n${MINI}\n${WIDE}\n${EXPANDED}\n${SPLIT}\n${COMMUNITY}\n`;

/** Container name the panel root establishes and this layer queries. */
export const PANEL_CONTAINER_NAME = CONTAINER;
