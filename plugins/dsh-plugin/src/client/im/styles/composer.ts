/**
 * Stylesheet of the conversation composer, the in-chat search screen and the
 * full-screen media viewer.
 *
 * Scoped to the community-IM surface (`.dshc-im-*`), token-only colours. Media
 * gradients are payload content and arrive as inline backgrounds; everything
 * else resolves through host `--dsw-*` tokens so the panel keeps following the
 * host theme in light and dark mode.
 * @module
 */

export const COMPOSER_CSS = `
/* -- Composer shell ------------------------------------------------------- */
.dshc-im-composer{
  display:flex;flex:none;flex-direction:column;position:relative;
  padding:6px 8px 8px;background:var(--dsw-alias-bg-base);
  border-top:1px solid var(--dshc-im-hairline);
}
.dshc-im-composer__context{
  display:flex;align-items:center;gap:10px;padding:6px 8px;margin-bottom:5px;
  border-radius:12px;background:var(--dsw-alias-bg-layer-1);
  border-left:3px solid var(--dshc-im-accent);
}
.dshc-im-composer__context--edit{border-left-color:var(--dshc-im-warn)}
.dshc-im-composer__context-glyph{display:inline-flex;flex:none;color:var(--dshc-im-accent)}
.dshc-im-composer__context--edit .dshc-im-composer__context-glyph{color:var(--dshc-im-warn)}
.dshc-im-composer__context-body{display:flex;flex:1;min-width:0;flex-direction:column;gap:1px}
.dshc-im-composer__context-title{
  font-size:12px;font-weight:600;color:var(--dshc-im-accent);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-composer__context--edit .dshc-im-composer__context-title{color:var(--dshc-im-warn)}
.dshc-im-composer__context-text{
  font-size:12px;color:var(--dsw-alias-label-tertiary);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-composer__bar{display:flex;align-items:flex-end;gap:2px}
.dshc-im-composer__field{
  display:flex;flex:1;min-width:0;align-items:flex-end;gap:6px;
  padding:5px 10px;border-radius:20px;background:var(--dsw-alias-bg-layer-1);
}
.dshc-im-composer__input{
  flex:1;min-width:0;min-height:20px;max-height:calc(4 * 1.35em + 10px);
  padding:0;border:0;outline:none;background:transparent;
  color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:1.35;
  resize:none;overflow-y:auto;
}
.dshc-im-composer__input::placeholder{color:var(--dsw-alias-label-tertiary);opacity:1}
.dshc-im-app .dshc-im-composer__field:focus-within{box-shadow:0 0 0 2px var(--dsw-alias-border-selected)}
.dshc-im-app .dshc-im-composer__field .dshc-im-composer__input:focus-visible{outline:none}
.dshc-im-composer__send{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:38px;height:38px;margin-left:2px;padding:0;border:0;border-radius:50%;
  background:var(--dshc-im-accent);color:var(--dshc-im-accent-fg);cursor:pointer;
}
.dshc-im-composer__send:hover{filter:brightness(1.06)}
.dshc-im-composer__send--danger{background:var(--dshc-im-danger);color:var(--dshc-im-accent-fg)}

/* -- Read-only channel composer ------------------------------------------ */
.dshc-im-composer--readonly{padding-top:8px}
.dshc-im-composer__readonly{
  display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;
  padding:6px 14px;border-radius:20px;background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-tertiary);font-size:13px;text-align:center;
}
.dshc-im-composer__readonly-glyph{display:inline-flex;flex:none}

/* -- Voice recording simulation ------------------------------------------ */
.dshc-im-composer__recording{
  display:flex;align-items:center;gap:8px;min-height:44px;padding:2px 2px 2px 12px;
  border-radius:22px;background:var(--dsw-alias-bg-layer-1);
}
.dshc-im-composer__dot{
  flex:none;width:9px;height:9px;border-radius:50%;background:var(--dshc-im-danger);
  animation:dshc-im-pulse 1.2s ease-in-out infinite;
}
.dshc-im-composer__timer{
  flex:none;min-width:40px;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;
}
.dshc-im-composer__recwave{
  display:flex;flex:1;min-width:0;height:22px;align-items:center;gap:2px;overflow:hidden;
}
.dshc-im-composer__recbar{
  flex:1;min-width:2px;border-radius:1px;background:var(--dsw-alias-label-tertiary);opacity:.75;
}
.dshc-im-composer__recactions{display:flex;flex:none;align-items:center;gap:2px}

/* -- Emoji / sticker / GIF panel ----------------------------------------- */
.dshc-im-composer__panel{
  display:flex;flex-direction:column;gap:6px;margin-top:4px;padding:8px 2px 2px;
  border-top:1px solid var(--dshc-im-hairline);
}
.dshc-im-composer__panel-tabs{display:flex;flex:none;align-items:center;gap:4px;padding:0 2px}
.dshc-im-composer__panel-tab{
  flex:none;padding:4px 12px;border:0;border-radius:14px;background:transparent;
  color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;font-weight:600;cursor:pointer;
}
.dshc-im-composer__panel-tab:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-composer__panel-tab--on{color:var(--dshc-im-accent);background:var(--dsw-alias-interactive-bg-active)}
.dshc-im-composer__panel-close{margin-left:auto}
.dshc-im-composer__panel-body{
  display:flex;flex-direction:column;gap:8px;min-height:0;max-height:232px;overflow-y:auto;
  overscroll-behavior:contain;
}
.dshc-im-composer__emoji-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(36px,1fr));gap:2px}
.dshc-im-composer__emoji{
  height:36px;padding:0;border:0;border-radius:8px;background:transparent;
  font-size:22px;line-height:1;cursor:pointer;
}
.dshc-im-composer__emoji:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-composer__pack{display:flex;flex-direction:column;gap:4px}
.dshc-im-composer__pack-name{
  padding:2px 4px;font-size:11px;font-weight:600;letter-spacing:.02em;text-transform:uppercase;
  color:var(--dsw-alias-label-tertiary);
}
.dshc-im-composer__sticker-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(46px,1fr));gap:4px}
.dshc-im-composer__sticker{
  height:46px;padding:0;border:0;border-radius:10px;background:var(--dsw-alias-bg-layer-1);
  font-size:28px;line-height:1;cursor:pointer;
}
.dshc-im-composer__sticker:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-composer__gif-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:6px}
.dshc-im-composer__gif{
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;
  height:70px;padding:0;border:0;border-radius:10px;overflow:hidden;cursor:pointer;
  color:var(--dsw-alias-label-primary-foreground);
}
.dshc-im-composer__gif-emoji{font-size:24px;line-height:1}
.dshc-im-composer__gif-label{
  max-width:100%;padding:0 4px;font-size:10px;line-height:1.2;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.92;
}
.dshc-im-composer__panel-empty{
  padding:16px 12px;text-align:center;font-size:12px;
  color:var(--dsw-alias-label-tertiary);
}

/* -- Inline poll creation card ------------------------------------------- */
.dshc-im-composer__poll{
  display:flex;flex-direction:column;gap:8px;padding:10px;margin-bottom:5px;
  border-radius:14px;background:var(--dsw-alias-bg-layer-1);
}
.dshc-im-composer__poll-head{display:flex;align-items:center;gap:6px}
.dshc-im-composer__poll-title{
  flex:1;min-width:0;font-size:12px;font-weight:600;color:var(--dshc-im-accent);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-composer__poll-input{
  width:100%;min-height:34px;padding:7px 10px;border:1px solid var(--dshc-im-hairline);
  border-radius:9px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
  font:inherit;font-size:13px;outline:none;
}
.dshc-im-composer__poll-input:focus{border-color:var(--dsw-alias-border-selected)}
.dshc-im-app .dshc-im-composer__poll-input:focus-visible{
  outline:none;border-color:var(--dsw-alias-border-selected);
}
.dshc-im-composer__poll-options{display:flex;flex-direction:column;gap:4px}
.dshc-im-composer__poll-row{display:flex;align-items:center;gap:4px}
.dshc-im-composer__poll-add{
  align-self:flex-start;display:inline-flex;align-items:center;gap:4px;
  padding:4px 8px;border:0;border-radius:8px;background:transparent;
  color:var(--dshc-im-accent);font:inherit;font-size:12px;font-weight:600;cursor:pointer;
}
.dshc-im-composer__poll-add:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-composer__poll-toggles{display:flex;flex-wrap:wrap;gap:4px 14px}
.dshc-im-composer__poll-toggle{
  display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary);
}
.dshc-im-composer__poll-hint{margin:0;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-tertiary)}
.dshc-im-composer__poll-actions{display:flex;justify-content:flex-end;gap:4px}

/* -- In-chat search screen ----------------------------------------------- */
.dshc-im-chatsearch__head{
  display:flex;flex:none;flex-direction:column;gap:2px;padding:6px 10px 8px;
  background:var(--dsw-alias-bg-base);border-bottom:1px solid var(--dshc-im-hairline);
  position:relative;z-index:2;
}
.dshc-im-chatsearch__count{margin:0;padding:0 6px;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.dshc-im-app .dshc-im-chatsearch__head .dshc-im-search:focus-within{
  box-shadow:0 0 0 2px var(--dsw-alias-border-selected);
}
.dshc-im-app .dshc-im-chatsearch__head .dshc-im-search__input:focus-visible{outline:none}
.dshc-im-app .dshc-im-chatsearch__head .dshc-im-search__input::-webkit-search-cancel-button{
  -webkit-appearance:none;appearance:none;
}
.dshc-im-chatsearch__list{display:flex;flex-direction:column;padding:4px 0 12px}
.dshc-im-chatsearch__row{
  display:flex;align-items:flex-start;gap:10px;width:100%;padding:9px 12px;border:0;
  background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer;
}
.dshc-im-chatsearch__row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-chatsearch__body{display:flex;flex:1;min-width:0;flex-direction:column;gap:2px}
.dshc-im-chatsearch__who{
  display:flex;align-items:baseline;gap:8px;font-size:13px;font-weight:600;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-chatsearch__time{
  margin-left:auto;flex:none;font-size:11px;font-weight:400;
  color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;
}
.dshc-im-chatsearch__snippet{
  margin:0;font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary);
  overflow-wrap:anywhere;
}
.dshc-im-chatsearch__hit{
  padding:0 2px;border-radius:3px;font-weight:600;
  background:var(--dsw-alias-interactive-bg-active);color:var(--dsw-alias-label-primary);
}

/* -- Media viewer --------------------------------------------------------- */
.dshc-im-mediaview{overflow:hidden}
.dshc-im-mediaview__heading{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshc-im-mediaview__count{
  flex:none;font-size:12px;opacity:.8;font-variant-numeric:tabular-nums;
}
.dshc-im-mediaview__btn{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:38px;height:38px;padding:0;border:0;border-radius:50%;
  background:transparent;color:inherit;cursor:pointer;
}
.dshc-im-mediaview__btn:hover{background:color-mix(in srgb, currentColor 16%, transparent)}
.dshc-im-mediaview__stage{
  position:relative;display:flex;align-items:stretch;justify-content:center;padding:0 6px;
}
.dshc-im-mediaview__canvas{
  position:relative;display:flex;flex:1;min-width:0;align-items:center;justify-content:center;
  border-radius:14px;overflow:hidden;
}
.dshc-im-mediaview__emoji{font-size:96px;line-height:1}
.dshc-im-mediaview__play{
  position:absolute;display:inline-flex;align-items:center;justify-content:center;
  width:64px;height:64px;padding:0;border:0;border-radius:50%;cursor:pointer;
  background:color-mix(in srgb, var(--dsw-alias-bg-base) 84%, transparent);
  color:var(--dsw-alias-label-primary);
}
.dshc-im-mediaview__play:hover{filter:brightness(1.05)}
.dshc-im-mediaview__badge{
  position:absolute;right:10px;bottom:10px;padding:2px 8px;border-radius:10px;
  background:color-mix(in srgb, var(--dsw-alias-bg-base) 84%, transparent);
  color:var(--dsw-alias-label-primary);font-size:11px;font-variant-numeric:tabular-nums;
}
.dshc-im-mediaview__nav{
  position:absolute;top:50%;z-index:1;
  display:inline-flex;align-items:center;justify-content:center;
  width:38px;height:38px;padding:0;border:0;border-radius:50%;
  background:color-mix(in srgb, currentColor 16%, transparent);
  color:inherit;cursor:pointer;transform:translateY(-50%);
}
.dshc-im-mediaview__nav--prev{left:14px}
.dshc-im-mediaview__nav--next{right:14px}
.dshc-im-mediaview__nav:hover:not(:disabled){
  background:color-mix(in srgb, currentColor 24%, transparent);
}
.dshc-im-mediaview__nav:disabled{opacity:.22;cursor:default}
.dshc-im-mediaview__footer{
  display:flex;flex:none;flex-direction:column;gap:6px;padding:8px 14px 12px;
  max-height:32%;overflow-y:auto;overscroll-behavior:contain;
}
.dshc-im-mediaview__strip{
  display:flex;flex:none;gap:6px;justify-content:center;overflow-x:auto;
  padding:2px 0;scrollbar-width:none;
}
.dshc-im-mediaview__strip::-webkit-scrollbar{display:none}
.dshc-im-mediaview__thumb{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:48px;height:48px;padding:0;border:2px solid transparent;border-radius:9px;
  overflow:hidden;cursor:pointer;font-size:20px;line-height:1;opacity:.72;
  color:var(--dsw-alias-label-primary-foreground);
}
.dshc-im-mediaview__thumb--on{border-color:currentColor;opacity:1}
.dshc-im-mediaview__thumb:hover{opacity:1}
.dshc-im-mediaview__caption{
  margin:0;font-size:12px;line-height:1.45;color:inherit;opacity:.88;
  text-align:center;white-space:pre-wrap;overflow-wrap:anywhere;
}
.dshc-im-mediaview__empty{
  display:flex;flex:1;flex-direction:column;align-items:center;justify-content:center;
  gap:6px;padding:28px 22px;text-align:center;color:inherit;
}
.dshc-im-mediaview__empty-glyph{font-size:34px;line-height:1;opacity:.9}
.dshc-im-mediaview__empty-title{margin:0;font-size:15px;font-weight:600}
.dshc-im-mediaview__empty-text{margin:0;max-width:280px;font-size:12px;opacity:.75}
.dshc-im-mediaview__menu{
  position:absolute;top:52px;right:12px;z-index:2;
  display:flex;flex-direction:column;min-width:186px;padding:6px;
  border:1px solid var(--dshc-im-hairline);border-radius:13px;
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
}
.dshc-im-mediaview__menu-item{
  display:flex;align-items:center;gap:10px;width:100%;padding:9px 10px;border:0;
  border-radius:9px;background:transparent;color:inherit;font:inherit;font-size:13px;
  text-align:left;cursor:pointer;
}
.dshc-im-mediaview__menu-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
`;
