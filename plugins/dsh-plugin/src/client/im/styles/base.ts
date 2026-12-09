/**
 * Base skin and shared primitives of the community-IM surface.
 *
 * Every value resolves through a host `--dsw-*` token: the panel is a guest in
 * DSH and must follow light/dark and accent changes without owning a palette.
 * The only literal colours are content colours delivered by the payload
 * (avatars, media gradients), applied through `--dshc-im-avatar-color` and
 * inline backgrounds. All selectors are scoped under `.dshc-im-app`.
 * @module
 */

export const BASE_CSS = `
.dshc-im-avatar__image{width:100%;height:100%;object-fit:cover;border-radius:50%}
.dshc-im-app{
  position:relative;
  display:flex;flex:1;flex-direction:column;box-sizing:border-box;min-height:0;margin-block-start:8px;
  border-block-start:1px solid var(--dshc-im-hairline);
  color:var(--dshc-text);background:var(--dshc-base);
  font-family:var(--dsw-font-family);font-size:14px;line-height:1.35;
}
.dshc-im-app,.dshc-im-settings-slot{
  --dshc-im-avatar-color:var(--dshc-raised);
  --dshc-im-own-bubble:var(--dshc-accent-fill);
  --dshc-im-own-bubble-fg:var(--dshc-accent-fg);
  --dshc-im-bubble:var(--dshc-surface);
  --dshc-im-hairline:var(--dsw-alias-border-l3);
  --dshc-im-accent:var(--dshc-accent);
  --dshc-im-danger:var(--dsw-alias-state-error-primary);
  --dshc-im-success:var(--dsw-alias-state-success-primary);
  --dshc-im-warn:var(--dsw-alias-state-warn-primary);
  --dshc-im-idle:var(--dsw-alias-state-idle-primary);
}
.dshc-im-content,.dshc-im-screen{display:flex;flex-direction:column;flex:1;min-height:0;min-width:0}
.dshc-im-screen__scroll{
  display:flex;flex-direction:column;flex:1;min-height:0;min-width:0;overflow-y:auto;overflow-x:hidden;
  overscroll-behavior:contain;padding-bottom:8px;
}
.dshc-im-screen__fixed{display:flex;flex-direction:column;flex:1;min-height:0;min-width:0}
.dshc-im-muted{color:var(--dsw-alias-label-tertiary)}
.dshc-im-secondary{color:var(--dsw-alias-label-secondary)}
.dshc-im-truncate{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshc-im-wraptext{overflow-wrap:anywhere;white-space:pre-wrap}
.dshc-im-divider{height:1px;flex:none;background:var(--dshc-im-hairline);margin:0}

/* -- Screen headers ------------------------------------------------------- */
.dshc-im-header{
  display:flex;flex:none;align-items:center;gap:4px;min-height:54px;padding:6px 6px;
  background:var(--dsw-alias-bg-base);border-bottom:1px solid var(--dshc-im-hairline);
  position:relative;z-index:3;
}
.dshc-im-header--large{min-height:64px}
.dshc-im-header--center .dshc-im-header__identity{justify-content:center;text-align:center}
.dshc-im-header--center .dshc-im-header__names{align-items:center}
.dshc-im-header__identity{
  display:flex;flex:1;min-width:0;align-items:center;gap:10px;
  border:0;background:transparent;padding:4px 6px;border-radius:12px;color:inherit;text-align:left;
}
.dshc-im-header__identity--action{cursor:pointer}
.dshc-im-header__identity--action:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-header__names{display:flex;flex:1;min-width:0;flex-direction:column;gap:1px}
.dshc-im-header__title{
  font-size:16px;font-weight:600;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-header__subtitle{
  font-size:12px;color:var(--dsw-alias-label-tertiary);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-header--center .dshc-im-header__subtitle{max-width:240px}
.dshc-im-header__actions{display:flex;flex:none;align-items:center;gap:2px;margin-left:auto}

/* -- Root tab header ------------------------------------------------------ */
.dshc-im-tabhead{
  display:flex;flex:none;flex-direction:column;gap:8px;padding:8px 12px 6px;
  background:var(--dsw-alias-bg-base);position:relative;z-index:4;
}
.dshc-im-tabhead__row{
  display:flex;align-items:center;justify-content:flex-end;gap:8px;min-height:34px;
}
.dshc-im-tabhead__row>.dshc-im-search{flex:1;min-width:0}
.dshc-im-favorite-filters .dshc-im-chips{flex-wrap:wrap}

/* -- Avatars -------------------------------------------------------------- */
.dshc-im-avatar{
  position:relative;display:inline-flex;flex:none;align-items:center;justify-content:center;
  border-radius:50%;background:var(--dshc-im-avatar-color);color:#fff;
  font-weight:600;overflow:visible;
}
.dshc-im-avatar__text,.dshc-im-avatar__emoji{position:relative;z-index:1;line-height:1}
.dshc-im-avatar--xs{width:24px;height:24px;font-size:9px}
.dshc-im-avatar--sm{width:32px;height:32px;font-size:11px}
.dshc-im-avatar--md{width:42px;height:42px;font-size:14px}
.dshc-im-avatar--lg{width:54px;height:54px;font-size:18px}
.dshc-im-avatar--xl{width:72px;height:72px;font-size:24px}
.dshc-im-avatar--hero{width:96px;height:96px;font-size:34px}
.dshc-im-avatar--hero .dshc-im-avatar__emoji{font-size:44px}
.dshc-im-presence{
  position:absolute;right:0;bottom:0;width:12px;height:12px;border-radius:50%;
  background:var(--dshc-im-success);border:2px solid var(--dsw-alias-bg-base);
}
.dshc-im-verified{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:16px;height:16px;border-radius:50%;
  background:var(--dshc-accent-fill);color:var(--dshc-accent-fg);
}

/* -- Icon buttons --------------------------------------------------------- */
.dshc-im-iconbtn{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:38px;height:38px;border:0;border-radius:50%;background:transparent;
  color:var(--dsw-alias-label-secondary);cursor:pointer;padding:0;
}
.dshc-im-iconbtn:enabled:hover{background:var(--dshc-hover)}
.dshc-im-iconbtn:enabled:active{background:var(--dshc-active)}
.dshc-im-iconbtn:disabled{cursor:default;opacity:.5}
.dshc-im-iconbtn--sm{width:32px;height:32px}
.dshc-im-iconbtn--accent{color:var(--dshc-im-accent)}
.dshc-im-iconbtn--danger{color:var(--dshc-im-danger)}
.dshc-im-iconbtn--active{color:var(--dshc-im-accent)}

/* -- Unread / pills ------------------------------------------------------- */
.dshc-im-unread{
  display:inline-flex;align-items:center;justify-content:center;flex:none;
  min-width:20px;height:20px;padding:0 6px;border-radius:10px;
  background:var(--dshc-accent-fill);color:var(--dshc-accent-fg);
  font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;
}
.dshc-im-unread--muted{background:var(--dshc-raised);color:var(--dsw-alias-label-tertiary)}
.dshc-im-badge{
  display:inline-flex;align-items:center;gap:4px;flex:none;padding:1px 7px;border-radius:8px;
  background:var(--dshc-raised);color:var(--dsw-alias-label-secondary);
  font-size:11px;font-variant-numeric:tabular-nums;
}
.dshc-im-badge--accent{background:var(--dsw-alias-interactive-bg-active);color:var(--dshc-im-accent)}

/* -- Switch / checkbox ---------------------------------------------------- */
.dshc-im-switch{
  position:relative;flex:none;width:38px;height:22px;border-radius:11px;border:0;padding:0;
  background:var(--dshc-raised);cursor:pointer;transition:background .15s ease;
}
.dshc-im-switch--on{background:var(--dshc-im-accent)}
.dshc-im-switch:disabled{opacity:.55;cursor:default}
.dshc-im-switch__thumb{
  position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;
  background:var(--dshc-accent-fg);transition:transform .15s ease;
}
.dshc-im-switch--on .dshc-im-switch__thumb{transform:translateX(16px)}
.dshc-im-checkbox{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:20px;height:20px;border-radius:6px;border:1.5px solid var(--dshc-im-hairline);
  color:var(--dshc-accent-fg);
}
.dshc-im-row--checked .dshc-im-checkbox{background:var(--dshc-accent-fill);border-color:transparent}

/* -- List rows ------------------------------------------------------------ */
.dshc-im-row{
  display:flex;width:100%;align-items:center;gap:12px;padding:9px 14px;border:0;
  background:transparent;color:inherit;text-align:left;font:inherit;
}
button.dshc-im-row{cursor:pointer}
button.dshc-im-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
button.dshc-im-row:disabled{opacity:.55;cursor:default}
.dshc-im-row--danger .dshc-im-row__title{color:var(--dshc-im-danger)}
.dshc-im-row__tile{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:32px;height:32px;border-radius:9px;font-size:17px;
  background:var(--dshc-raised);color:var(--dshc-im-accent);
}
.dshc-im-row__tile--success{color:var(--dshc-im-success)}
.dshc-im-row__tile--warn{color:var(--dshc-im-warn)}
.dshc-im-row__tile--error{color:var(--dshc-im-danger)}
.dshc-im-row__tile--idle{color:var(--dshc-im-idle)}
.dshc-im-row__tile--neutral{color:var(--dsw-alias-label-secondary)}
.dshc-im-row__body{display:flex;flex:1;min-width:0;flex-direction:column;gap:1px}
.dshc-im-row__title{font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshc-im-row__subtitle{
  font-size:12px;color:var(--dsw-alias-label-tertiary);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-row__value{
  display:flex;flex:none;align-items:center;gap:8px;
  color:var(--dsw-alias-label-tertiary);font-size:12px;
}
.dshc-im-row__chevron{display:inline-flex;flex:none;color:var(--dsw-alias-label-tertiary)}
.dshc-im-favorite-row{display:flex;align-items:center;min-width:0;padding-inline-end:4px}
.dshc-im-favorite-row>.dshc-im-row{flex:1;min-width:0}
.dshc-im-favorite-row+.dshc-im-favorite-row{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-favorites .dshc-im-row[aria-current=page]{
  background:var(--dshc-active);color:var(--dshc-im-accent);
}

/* -- Sections ------------------------------------------------------------- */
.dshc-im-section{display:flex;flex-direction:column;gap:6px;padding:10px 12px 2px}
.dshc-im-section--flush{padding-inline:0}
.dshc-im-section__title{
  margin:0;padding:0 4px;font-size:12px;font-weight:600;letter-spacing:.02em;
  color:var(--dshc-im-accent);text-transform:uppercase;
}
.dshc-im-section__body{
  display:flex;flex-direction:column;overflow:hidden;border-radius:14px;
  background:var(--dshc-surface);
}
.dshc-im-section__body>.dshc-im-row+.dshc-im-row{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-section--flush .dshc-im-section__body{border-radius:0;background:transparent}
.dshc-im-section--flush .dshc-im-section__body>.dshc-im-row+.dshc-im-row{
  border-top:1px solid var(--dshc-im-hairline);
}
.dshc-im-section__footnote{
  margin:0;padding:0 6px;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-tertiary);
}

/* -- Empty states --------------------------------------------------------- */
.dshc-im-empty{
  display:flex;flex:1;min-height:180px;flex-direction:column;align-items:center;justify-content:center;
  gap:6px;padding:28px 22px;text-align:center;
}
.dshc-im-empty__glyph{
  display:inline-flex;align-items:center;justify-content:center;width:64px;height:64px;
  margin-bottom:4px;border-radius:50%;font-size:30px;
  background:var(--dshc-surface);color:var(--dsw-alias-label-tertiary);
}
.dshc-im-empty__title{margin:0;font-size:15px;font-weight:600}
.dshc-im-empty__text{margin:0;max-width:280px;font-size:13px;color:var(--dsw-alias-label-tertiary)}
.dshc-im-empty__action{margin-top:8px}

/* -- Chip tabs and radio groups ------------------------------------------- */
.dshc-im-chips{
  display:flex;align-items:center;gap:6px;overflow-x:auto;overflow-y:hidden;
  padding:2px 0;scrollbar-width:none;flex:none;
}
.dshc-im-chips::-webkit-scrollbar{display:none}
.dshc-im-chip{
  position:relative;display:inline-flex;flex:none;align-items:center;gap:5px;
  min-height:30px;padding:0 13px;border:0;border-radius:15px;
  background:var(--dshc-im-chip-bg,var(--dshc-surface));
  color:var(--dshc-im-chip-text,var(--dshc-secondary));
  font:inherit;font-size:13px;font-weight:500;cursor:pointer;
}
.dshc-im-chip:hover{background:var(--dshc-im-chip-hover,var(--dshc-hover))}
.dshc-im-chip:active{background:var(--dshc-im-chip-active,var(--dshc-active))}
.dshc-im-chip--on{
  --dshc-im-chip-bg:var(--dshc-solid-bg);
  --dshc-im-chip-text:var(--dshc-solid-fg);
  --dshc-im-chip-hover:var(--dshc-solid-hover);
  --dshc-im-chip-active:var(--dshc-solid-active);
  --dshc-focus:var(--dshc-solid-fg);
}
.dshc-im-chip--on[role=tab],.dshc-im-chip--on .dshc-im-chip__label{
  text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:3px;
}
.dshc-im-chip__radio{
  position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer;
}
.dshc-im-chip:has(.dshc-im-chip__radio:focus-visible){
  outline:2px solid var(--dshc-focus);outline-offset:-2px;
}
.dshc-im-chip__badge{
  min-width:16px;height:16px;padding:0 4px;border-radius:8px;
  background:var(--dshc-base);color:var(--dshc-text);
  font-size:10px;font-weight:700;line-height:16px;text-align:center;
}

/* -- Search field --------------------------------------------------------- */
.dshc-im-search{
  display:flex;flex:none;align-items:center;gap:4px;min-height:40px;padding:0 6px 0 10px;
  border-radius:20px;background:var(--dshc-surface);
}
.dshc-im-search:has(.dshc-im-search__input:focus-visible){
  outline:2px solid var(--dshc-focus);outline-offset:-2px;
}
.dshc-im-app .dshc-im-search__input:focus-visible{outline:none}
.dshc-im-search__input::-webkit-search-cancel-button{-webkit-appearance:none;appearance:none}
.dshc-im-search__glyph{display:inline-flex;flex:none;color:var(--dshc-secondary)}
.dshc-im-search__input{
  flex:1;min-width:0;height:38px;border:0;outline:none;background:transparent;
  color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;
}
.dshc-im-search__input::placeholder{color:var(--dshc-secondary);opacity:1}

/* -- Form fields ---------------------------------------------------------- */
.dshc-im-field{display:flex;flex-direction:column;gap:5px;padding:8px 14px 10px}
.dshc-im-field__label{font-size:12px;font-weight:600;color:var(--dshc-im-accent)}
.dshc-im-field__input{
  width:100%;min-height:40px;padding:9px 12px;border-radius:10px;
  border:1px solid var(--dshc-im-hairline);background:var(--dshc-surface);
  color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;outline:none;
}
.dshc-im-field__input:focus{border-color:var(--dshc-selected)}
.dshc-im-field__input--area{min-height:82px;resize:vertical}
.dshc-im-field__hint{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.dshc-im-native-select{position:relative}
.dshc-im-native-select>.dshc-im-field__input{appearance:none;padding-inline-end:34px}
.dshc-im-native-select>svg{
  position:absolute;inset-inline-end:12px;top:50%;transform:translateY(-50%);
  pointer-events:none;color:var(--dsw-alias-label-tertiary);
}
.dshc-im-toggle-row .dshc-im-row__title{white-space:normal;overflow-wrap:anywhere}

/* -- Buttons -------------------------------------------------------------- */
.dshc-im-button{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  min-height:38px;padding:0 16px;border-radius:11px;border:0;font:inherit;
  font-size:14px;font-weight:600;cursor:pointer;background:transparent;color:var(--dshc-im-accent);
}
.dshc-im-button:disabled{opacity:.5;cursor:default}
.dshc-im-button--filled{background:var(--dshc-accent-fill);color:var(--dshc-accent-fg)}
.dshc-im-button--filled:hover{filter:brightness(1.06)}
.dshc-im-button--text:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-button--danger{color:var(--dshc-im-danger)}
.dshc-im-button--filled.dshc-im-button--danger{background:var(--dshc-im-danger);color:#fff}

/* -- Misc primitives ------------------------------------------------------ */
.dshc-im-stat{
  display:flex;align-items:center;justify-content:space-between;gap:12px;
  padding:10px 14px;font-size:13px;
}
.dshc-im-stat__label{color:var(--dsw-alias-label-tertiary)}
.dshc-im-stat__value{font-weight:500;text-align:right;overflow-wrap:anywhere}
.dshc-im-progress{
  display:block;height:6px;border-radius:3px;overflow:hidden;background:var(--dshc-raised);
}
.dshc-im-progress__fill{display:block;height:100%;border-radius:3px;background:var(--dshc-im-accent)}
.dshc-im-quote{
  margin:0;padding:4px 10px;border-left:3px solid var(--dshc-im-accent);
  background:var(--dsw-alias-interactive-bg-hover);border-radius:4px;
  font-size:12px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere;
}
.dshc-im-skel{
  display:block;border-radius:6px;background:var(--dshc-raised);
  animation:dshc-im-pulse 1.6s ease-in-out infinite;
}
@keyframes dshc-im-pulse{0%,100%{opacity:1}50%{opacity:.45}}
.dshc-im-skelrow{display:flex;align-items:center;gap:12px;padding:9px 14px}
.dshc-im-skelrow .dshc-im-skel--avatar{width:42px;height:42px;border-radius:50%;flex:none}
.dshc-im-skelrow .dshc-im-skel--body{display:flex;flex:1;flex-direction:column;gap:6px}
`;
