/**
 * Area stylesheet of the information, profile, community, calls and overlay
 * screens.
 *
 * Same rules as every other IM stylesheet: selectors are scoped under
 * `.dshc-im-*`, colours resolve through host `--dsw-*` tokens, and the only
 * content colours (avatar fill, media gradient, story slide) arrive inline from
 * the payload. Dark-overlay controls use `currentColor` mixes instead of a
 * literal palette so the forced-dark call/story surfaces stay readable without
 * owning a theme.
 * @module
 */

export const INFO_CSS = `
/* -- Shared page column --------------------------------------------------- */
.dshc-im-pane{
  display:flex;flex-direction:column;width:100%;max-width:680px;margin:0 auto;padding-bottom:16px;
}
.dshc-im-infopane{display:flex;flex-direction:column}

/* -- Hero ----------------------------------------------------------------- */
.dshc-im-hero{
  display:flex;flex-direction:column;align-items:center;gap:6px;padding:18px 16px 8px;text-align:center;
}
.dshc-im-hero__title{
  display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px;
  font-size:19px;font-weight:700;line-height:1.2;overflow-wrap:anywhere;
}
.dshc-im-hero__meta{
  display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px;
  font-size:12.5px;color:var(--dsw-alias-label-tertiary);
}
.dshc-im-hero__badges{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:5px}
.dshc-im-hero__desc{
  margin:4px 0 0;max-width:340px;font-size:13px;line-height:1.45;
  color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;white-space:pre-wrap;
}

/* -- Quick action row ----------------------------------------------------- */
.dshc-im-quick{display:flex;align-items:stretch;justify-content:center;gap:8px;padding:6px 14px 10px}
.dshc-im-quick__btn{
  display:flex;flex:1;min-width:0;max-width:120px;flex-direction:column;align-items:center;gap:4px;
  padding:9px 4px;border:0;border-radius:12px;background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;cursor:pointer;
}
.dshc-im-quick__btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-quick__btn--on{color:var(--dshc-im-accent)}
.dshc-im-quick__label{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* -- People and conversation rows ----------------------------------------- */
.dshc-im-list{
  display:flex;flex-direction:column;margin:0 12px;border-radius:14px;overflow:hidden;
  background:var(--dsw-alias-bg-layer-1);
}
.dshc-im-list>.dshc-im-person+.dshc-im-person{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-listmeta{
  margin:0;padding:2px 18px 4px;font-size:11.5px;color:var(--dsw-alias-label-tertiary);
}
.dshc-im-person{
  display:flex;width:100%;align-items:center;gap:12px;padding:8px 14px;border:0;
  background:transparent;color:inherit;text-align:left;font:inherit;
}
button.dshc-im-person{cursor:pointer}
button.dshc-im-person:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-person__body{display:flex;flex:1;min-width:0;flex-direction:column;gap:1px}
.dshc-im-person__name{display:flex;min-width:0;align-items:center;gap:5px}
.dshc-im-person__label{
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  font-size:14px;font-weight:500;
}
.dshc-im-person__sub{
  font-size:12px;color:var(--dsw-alias-label-tertiary);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-person__role{
  display:inline-flex;flex:none;padding:1px 6px;border-radius:7px;
  background:var(--dsw-alias-interactive-bg-active);color:var(--dshc-im-accent);
  font-size:10px;font-weight:600;line-height:1.5;
}
.dshc-im-person__trail{display:inline-flex;flex:none;align-items:center;gap:8px}
.dshc-im-pane .dshc-im-section__body>.dshc-im-person+.dshc-im-person{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-pane .dshc-im-section__body>.dshc-im-stat+.dshc-im-stat{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-pane .dshc-im-pad>.dshc-im-button{width:100%}
.dshc-im-morelink{
  display:flex;width:100%;align-items:center;justify-content:center;gap:6px;
  padding:12px 14px;border:0;background:transparent;color:var(--dshc-im-accent);
  font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;
}
.dshc-im-morelink:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-pane .dshc-im-section__body>.dshc-im-morelink+.dshc-im-morelink,
.dshc-im-pane .dshc-im-section__body>.dshc-im-person+.dshc-im-morelink{
  border-top:1px solid var(--dshc-im-hairline);
}
.dshc-im-emptyinline{
  margin:0;padding:12px 14px;font-size:12.5px;color:var(--dsw-alias-label-tertiary);
}

/* -- Shared media grid ---------------------------------------------------- */
.dshc-im-album{
  display:grid;grid-template-columns:repeat(3,1fr);gap:3px;padding:6px 12px 2px;
}
.dshc-im-album__tile{
  position:relative;display:flex;aspect-ratio:1/1;align-items:center;justify-content:center;
  border:0;border-radius:9px;padding:0;overflow:hidden;cursor:pointer;
  color:var(--dsw-alias-label-primary-foreground);background-size:cover;background-position:center;
}
.dshc-im-album__emoji{font-size:26px;line-height:1}
.dshc-im-album__badge{
  position:absolute;right:5px;bottom:5px;padding:1px 5px;border-radius:7px;
  background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);
  font-size:10px;font-variant-numeric:tabular-nums;
}

/* -- Call history --------------------------------------------------------- */
.dshc-im-callgroup{display:flex;flex-direction:column;gap:5px;padding:8px 12px 0}
.dshc-im-callgroup__label{
  padding:0 4px;font-size:12px;font-weight:600;letter-spacing:.02em;
  color:var(--dshc-im-accent);text-transform:uppercase;
}
.dshc-im-callgroup__body{
  display:flex;flex-direction:column;overflow:hidden;border-radius:14px;
  background:var(--dsw-alias-bg-layer-1);
}
.dshc-im-callgroup__body>.dshc-im-callrow+.dshc-im-callrow{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-callrow{display:flex;align-items:center;gap:2px;padding-right:2px}
.dshc-im-callrow__main{
  display:flex;flex:1;min-width:0;align-items:center;gap:12px;
  padding:9px 2px 9px 14px;border:0;background:transparent;color:inherit;
  text-align:left;font:inherit;cursor:pointer;
}
.dshc-im-callrow__main:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-callrow__icon{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:34px;height:34px;border-radius:50%;
  background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);
}
.dshc-im-callrow__icon--incoming{color:var(--dshc-im-success)}
.dshc-im-callrow__icon--outgoing{color:var(--dshc-im-accent)}
.dshc-im-callrow__icon--missed{color:var(--dshc-im-danger)}
.dshc-im-callrow__body{display:flex;flex:1;min-width:0;flex-direction:column;gap:1px}
.dshc-im-callrow__name{
  font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-callrow__meta{
  display:flex;align-items:center;gap:4px;font-size:12px;color:var(--dsw-alias-label-tertiary);
  font-variant-numeric:tabular-nums;
}
.dshc-im-callrow__meta--missed{color:var(--dshc-im-danger)}
.dshc-im-callrow__trail{display:inline-flex;flex:none;align-items:center;color:var(--dsw-alias-label-tertiary)}

/* -- Call overlay --------------------------------------------------------- */
.dshc-im-calloverlay{
  align-items:center;justify-content:space-between;gap:12px;padding:24px 18px 28px;text-align:center;
}
.dshc-im-calloverlay__who{
  display:flex;flex-direction:column;align-items:center;gap:8px;margin-top:8vh;
}
.dshc-im-calloverlay__name{font-size:22px;font-weight:700;overflow-wrap:anywhere}
.dshc-im-calloverlay__status{
  font-size:13px;opacity:.72;font-variant-numeric:tabular-nums;letter-spacing:.01em;
}
.dshc-im-calloverlay__video{
  display:flex;flex:1;width:100%;max-width:300px;min-height:140px;max-height:46vh;
  align-items:center;justify-content:center;border-radius:20px;
  color:var(--dsw-alias-label-primary-foreground);background-size:cover;
}
.dshc-im-calloverlay__spacer{flex:1;min-height:40px}
.dshc-im-calloverlay__controls{
  display:flex;flex:none;align-items:flex-start;justify-content:center;flex-wrap:wrap;gap:14px;
  width:100%;padding-top:12px;
}
.dshc-im-callctl{
  display:inline-flex;flex-direction:column;align-items:center;gap:5px;width:58px;
  padding:0;border:0;background:transparent;color:inherit;font:inherit;font-size:11px;
  cursor:pointer;
}
.dshc-im-callctl__icon{
  display:inline-flex;align-items:center;justify-content:center;width:52px;height:52px;
  border-radius:50%;background:color-mix(in srgb, currentColor 16%, transparent);
  color:inherit;
}
.dshc-im-callctl:hover .dshc-im-callctl__icon{
  background:color-mix(in srgb, currentColor 26%, transparent);
}
.dshc-im-callctl--on .dshc-im-callctl__icon{
  background:color-mix(in srgb, currentColor 34%, transparent);
}
.dshc-im-callctl--hangup .dshc-im-callctl__icon{
  background:var(--dshc-im-danger);color:var(--dsw-alias-label-primary-foreground);
}
.dshc-im-callctl__label{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* -- Story viewer --------------------------------------------------------- */
.dshc-im-storyview{
  align-items:stretch;justify-content:flex-start;gap:8px;padding:10px 10px 12px;
}
.dshc-im-storyview__bars{display:flex;flex:none;gap:4px;padding:2px 0}
.dshc-im-storyview__bar{
  position:relative;flex:1;height:3px;border-radius:2px;overflow:hidden;
  background:color-mix(in srgb, currentColor 28%, transparent);
}
.dshc-im-storyview__fill{display:block;height:100%;background:currentColor}
.dshc-im-storyview__top{display:flex;flex:none;align-items:center;gap:8px;padding:2px 2px 0}
.dshc-im-storyview__who{display:flex;flex:1;min-width:0;flex-direction:column;gap:1px}
.dshc-im-storyview__name{
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:600;
}
.dshc-im-storyview__time{font-size:11px;opacity:.7}
.dshc-im-storyview__stage{
  position:relative;display:flex;flex:1;min-height:0;align-items:center;justify-content:center;
  border-radius:18px;overflow:hidden;background-size:cover;background-position:center;
}
.dshc-im-storyview__emoji{font-size:min(22vmin, 112px);line-height:1}
.dshc-im-storyview__caption{
  position:absolute;left:12px;right:12px;bottom:12px;margin:0;padding:8px 12px;
  border-radius:12px;background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);
  font-size:13px;line-height:1.4;text-align:left;
}
.dshc-im-storyview__nav{
  position:absolute;top:0;bottom:0;width:30%;border:0;background:transparent;
  color:inherit;cursor:pointer;padding:0;
}
.dshc-im-storyview__nav--prev{left:0}
.dshc-im-storyview__nav--next{right:0}
.dshc-im-storyview__nav:hover{background:color-mix(in srgb, currentColor 8%, transparent)}
.dshc-im-storyview__bottom{display:flex;flex:none;align-items:center;gap:8px}
.dshc-im-storyview__views{
  display:inline-flex;flex:none;align-items:center;gap:4px;font-size:12px;opacity:.8;
  font-variant-numeric:tabular-nums;
}
.dshc-im-storyview__reply{
  display:flex;flex:1;min-width:0;align-items:center;gap:6px;min-height:40px;
  padding:0 6px 0 12px;border-radius:20px;
  background:color-mix(in srgb, currentColor 12%, transparent);
}
.dshc-im-storyview__reply input{
  flex:1;min-width:0;height:36px;border:0;outline:none;background:transparent;
  color:inherit;font:inherit;font-size:13px;
}
.dshc-im-storyview__reply input::placeholder{color:inherit;opacity:.65}
.dshc-im-storyview__send{
  display:inline-flex;flex:none;align-items:center;justify-content:center;width:32px;height:32px;
  border:0;border-radius:50%;background:transparent;color:inherit;cursor:pointer;
}
.dshc-im-storyview__send:hover{background:color-mix(in srgb, currentColor 16%, transparent)}
`;
