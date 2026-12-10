/**
 * App-shell CSS: navigation, content panes, action sheets, toasts and overlays.
 * Scoped under `.dshc-im-app`, token-only colours.
 * @module
 */

export const SHELL_CSS = `
.dshc-im-shell,.dshc-im-stage,.dshc-im-workspace,.dshc-im-section-nav,.dshc-im-main,.dshc-im-page{
  position:relative;display:flex;flex-direction:column;flex:1;min-height:0;min-width:0;
}
.dshc-im-workspace{overflow-x:clip}
.dshc-im-shell[data-section-root=false] .dshc-im-section-nav,
.dshc-im-shell[data-section-root=false] .dshc-im-tabbar,
.dshc-im-shell[data-section-root=true] .dshc-im-main,
.dshc-im-section-resize{display:none}
.dshc-im-section-nav{
  --dshc-im-nav-clearance:74px;
  --dshc-im-fab-clearance:60px;
}
.dshc-im-page--section>.dshc-im-screen>.dshc-im-screen__scroll{
  padding-bottom:var(--dshc-im-nav-clearance);
  scroll-padding-bottom:var(--dshc-im-nav-clearance);
}
.dshc-im-page--section:has(>.dshc-im-fab)>.dshc-im-screen>.dshc-im-screen__scroll{
  padding-bottom:calc(var(--dshc-im-nav-clearance) + var(--dshc-im-fab-clearance));
  scroll-padding-bottom:calc(var(--dshc-im-nav-clearance) + var(--dshc-im-fab-clearance));
}
.dshc-im-section-resize{
  position:absolute;inset:0 auto 0 100%;width:9px;transform:translateX(-50%);z-index:8;cursor:col-resize;touch-action:none;
}
.dshc-im-section-resize::before{
  content:'';position:absolute;inset:0 auto 0 calc(50% - .5px);border-left:1px solid var(--dshc-im-hairline);
  pointer-events:none;
}
.dshc-im-section-resize:hover,.dshc-im-section-resize:active,.dshc-im-section-resize:focus-visible{
  background:var(--dshc-hover);
}

/* Only the incoming page animates. Both panes stay mounted for the split layout. */
.dshc-im-workspace[data-page-enter]{
  --dshc-im-page-offset:0px;
  --dshc-im-page-animation:dshc-im-page-enter 110ms ease-out;
}
.dshc-im-workspace[data-page-enter=push]{
  --dshc-im-page-offset:10px;
  --dshc-im-page-animation:dshc-im-page-enter 160ms ease-out;
}
.dshc-im-workspace[data-page-enter=back]{
  --dshc-im-page-offset:-10px;
  --dshc-im-page-animation:dshc-im-page-enter 135ms ease-out;
}
.dshc-im-shell[data-section-root=true] .dshc-im-workspace[data-page-enter] .dshc-im-page--section,
.dshc-im-shell[data-section-root=false] .dshc-im-workspace[data-page-enter] .dshc-im-page--main{
  animation:var(--dshc-im-page-animation);
}
@keyframes dshc-im-page-enter{
  from{opacity:0;transform:translateX(var(--dshc-im-page-offset))}
  to{opacity:1;transform:translateX(0)}
}

/* -- Bottom navigation --------------------------------------------------- */
.dshc-im-tabbar{
  position:absolute;inset:auto 0 0;z-index:7;
  display:flex;flex:none;align-items:stretch;gap:2px;margin:0 12px 10px;
  padding:4px;border-radius:24px;background:var(--dshc-surface);
  box-shadow:0 -1px 0 var(--dshc-im-hairline) inset;
}
.dshc-im-tabbar__item{
  position:relative;display:flex;flex:1;min-width:0;flex-direction:column;align-items:center;gap:2px;
  padding:5px 2px 3px;border:0;border-radius:18px;background:transparent;color:var(--dsw-alias-label-tertiary);
  font:inherit;font-size:10px;font-weight:500;cursor:pointer;
}
.dshc-im-tabbar__item:not([aria-current]):hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-tabbar__item--active{
  background:var(--dsw-alias-interactive-bg-active);color:var(--dshc-im-accent);font-weight:600;
}
.dshc-im-tabbar__icon{
  position:relative;display:inline-flex;align-items:center;justify-content:center;
  width:34px;height:26px;
}
.dshc-im-tabbar__label{line-height:1;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshc-im-tabbar__badge{
  position:absolute;top:-3px;right:-6px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;
  background:var(--dshc-accent-fill);color:var(--dshc-accent-fg);
  font-size:10px;font-weight:700;line-height:16px;text-align:center;
}
/* -- Community request feedback ----------------------------------------- */
.dshc-im-command-feedback{
  display:flex;flex:none;flex-wrap:wrap;align-items:center;gap:4px 12px;padding:6px 12px;
  border-bottom:1px solid var(--dsw-alias-border-l3);background:var(--dshc-surface);
  color:var(--dsw-alias-label-primary);font-size:12px;overflow-wrap:anywhere;
}
.dshc-im-notice-banner{
  display:flex;flex:none;align-items:center;gap:4px;min-width:0;padding:2px 6px;
  border-bottom:1px solid var(--dshc-im-hairline);
  background:color-mix(in srgb,var(--dshc-im-warn) 9%,var(--dshc-base));color:var(--dshc-text);
}
.dshc-im-notice-banner__open{
  display:flex;flex:1;align-items:center;gap:8px;min-width:0;min-height:36px;padding:4px 6px;
  border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:13px;
  text-align:start;cursor:pointer;
}
.dshc-im-notice-banner__open:hover{background:var(--dshc-hover)}
.dshc-im-notice-banner__open>svg{flex:none;color:var(--dshc-im-warn)}
.dshc-im-notice-banner__summary{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshc-im-notice-banner__link{flex:none;color:var(--dshc-im-accent);font-size:12px;font-weight:600}
.dshc-im-notices{display:grid;gap:10px;margin:0;padding:12px;list-style:none}
.dshc-im-notice{
  display:grid;gap:8px;min-width:0;padding:12px 14px 6px;border-radius:12px;
  background:var(--dshc-surface);overflow-wrap:anywhere;
}
.dshc-im-notice>h3{margin:0;font-size:14px;font-weight:600}
.dshc-im-notice p{margin:0;color:var(--dshc-secondary);font-size:13px;line-height:1.5}
.dshc-im-notice__actions{display:flex;flex-wrap:wrap;gap:4px}

/* -- Floating action button ---------------------------------------------- */
.dshc-im-fab{
  position:absolute;right:16px;bottom:92px;z-index:6;
  display:inline-flex;align-items:center;justify-content:center;width:52px;height:52px;
  border:0;border-radius:16px;background:var(--dshc-accent-fill);color:var(--dshc-accent-fg);
  cursor:pointer;box-shadow:0 6px 18px rgb(0 0 0 / .18);
}
.dshc-im-fab:hover{filter:brightness(1.07)}

/* -- Action sheet --------------------------------------------------------- */
.dshc-im-backdrop{
  position:absolute;inset:0;z-index:20;display:flex;flex-direction:column;justify-content:flex-end;
  background:rgb(0 0 0 / .38);animation:dshc-im-fade .16s ease-out;
}
@keyframes dshc-im-fade{from{opacity:0}to{opacity:1}}
@keyframes dshc-im-slideup{from{transform:translateY(14px);opacity:0}to{transform:none;opacity:1}}
.dshc-im-sheet{
  display:flex;flex-direction:column;max-height:78%;margin:0 8px 8px;
  border-radius:18px;background:var(--dshc-base);overflow-y:auto;
  padding:8px;animation:dshc-im-slideup .16s ease-out;
}
.dshc-im-sheet__header{display:flex;flex-direction:column;gap:2px;padding:8px 12px 10px;text-align:center}
.dshc-im-sheet__title{font-size:15px;font-weight:600;overflow-wrap:anywhere}
.dshc-im-sheet__subtitle{font-size:12px;color:var(--dshc-secondary);overflow-wrap:anywhere}
.dshc-im-sheet__item{
  display:flex;align-items:center;gap:12px;width:100%;padding:10px 12px;border:0;border-radius:12px;
  background:transparent;color:inherit;font:inherit;font-size:14px;text-align:left;cursor:pointer;
}
.dshc-im-sheet__item:enabled:hover,.dshc-im-sheet__cancel:hover{background:var(--dshc-hover)}
.dshc-im-sheet__item:enabled:active,.dshc-im-sheet__cancel:active{background:var(--dshc-active)}
.dshc-im-sheet__item:disabled{opacity:.5;cursor:default}
.dshc-im-sheet__item--danger{color:var(--dshc-danger-text)}
.dshc-im-sheet__icon{
  display:inline-flex;flex:none;align-items:center;justify-content:center;width:30px;height:30px;
  border-radius:9px;background:var(--dshc-surface);font-size:16px;
}
.dshc-im-sheet__labels{display:flex;flex:1;min-width:0;flex-direction:column;gap:1px}
.dshc-im-sheet__label,.dshc-im-sheet__hint{overflow-wrap:anywhere}
.dshc-im-sheet__hint{font-size:11px;color:var(--dshc-secondary)}
.dshc-im-sheet__cancel{
  margin-top:6px;width:100%;padding:12px;border:0;border-radius:12px;
  background:var(--dshc-surface);color:var(--dshc-text);
  font:inherit;font-size:14px;font-weight:600;cursor:pointer;
}
.dshc-im-sheet__check{display:inline-flex;flex:none;color:var(--dshc-im-accent)}

/* -- Toast ---------------------------------------------------------------- */
.dshc-im-toasts{
  position:absolute;left:0;right:0;bottom:86px;z-index:40;
  display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;
}
.dshc-im-toast{
  max-width:calc(100% - 32px);padding:9px 16px;border-radius:12px;
  background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);
  font-size:13px;font-weight:500;box-shadow:0 4px 14px rgb(0 0 0 / .22);
  animation:dshc-im-slideup .16s ease-out;
}

/* -- Media viewer overlay ---------------------- */
.dshc-im-overlay{
  position:absolute;inset:0;z-index:30;display:flex;flex-direction:column;
  background:var(--dsw-alias-bg-base);animation:dshc-im-fade .16s ease-out;
}
.dshc-im-overlay--dark{
  --dshc-focus:var(--dshc-accent-fg);
  background:#101215;color:#fff;
}
.dshc-im-overlay__top{
  display:flex;flex:none;align-items:center;gap:8px;padding:8px 10px;min-height:52px;
}
.dshc-im-overlay__title{
  display:flex;flex:1;min-width:0;flex-direction:column;gap:1px;font-size:14px;font-weight:600;
}
.dshc-im-overlay__subtitle{font-size:11px;font-weight:400;opacity:.7}
.dshc-im-overlay__body{display:flex;flex:1;min-height:0;position:relative}
.dshc-im-overlay__close{
  display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border:0;
  border-radius:50%;background:transparent;color:inherit;cursor:pointer;
}
.dshc-im-overlay__close:hover{background:rgb(255 255 255 / .12)}

/* -- Loading / error strip ------------------------------------------------ */
.dshc-im-strip{
  display:flex;align-items:center;gap:8px;padding:10px 14px;font-size:12px;
  color:var(--dsw-alias-label-tertiary);
}
.dshc-im-spinner{
  width:16px;height:16px;flex:none;border-radius:50%;
  border:2px solid var(--dshc-im-hairline);border-top-color:var(--dshc-im-accent);
  animation:dshc-im-spin .8s linear infinite;
}
@keyframes dshc-im-spin{to{transform:rotate(360deg)}}
.dshc-im-errorbox{
  display:flex;flex-direction:column;gap:6px;margin:10px 12px;padding:12px;border-radius:12px;
  background:var(--dshc-surface);
}
.dshc-im-errorbox__code{font-size:11px;font-weight:600;color:var(--dshc-im-danger);overflow-wrap:anywhere}
.dshc-im-errorbox__message{font-size:12px;color:var(--dsw-alias-label-secondary);margin:0}
`;
