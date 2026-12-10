/**
 * Area stylesheet of the information, profile, community and overlay
 * screens.
 *
 * Same rules as every other IM stylesheet: selectors are scoped under
 * `.dshc-im-*`, colours resolve through host `--dsw-*` tokens, and the only
 * content colours (avatar fill, media gradient) arrive inline from
 * the payload.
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
  padding:9px 4px;border:0;border-radius:12px;background:var(--dshc-surface);
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;cursor:pointer;
}
.dshc-im-quick__btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-quick__btn--on{color:var(--dshc-im-accent)}
.dshc-im-quick__label{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* -- Community control panel ---------------------------------------------- */
.dshc-im-community-panel{
  container:dshc-community / inline-size;box-sizing:border-box;max-width:640px;
  padding:16px 6px 20px;
}
.dshc-im-community-panel__overview{
  display:flex;flex-direction:column;gap:10px;margin:0 12px 2px;padding:14px;
  border:1px solid var(--dshc-im-hairline);border-radius:14px;background:var(--dshc-surface);
}
.dshc-im-community-panel__identity{display:flex;align-items:center;gap:12px;min-width:0}
.dshc-im-community-panel__identity>.dshc-im-avatar{border-radius:16px}
.dshc-im-community-panel__details{display:flex;flex-direction:column;gap:5px;min-width:0}
.dshc-im-community-panel__name{
  margin:0;font-size:19px;font-weight:700;line-height:1.2;text-wrap:balance;overflow-wrap:anywhere;
}
.dshc-im-community-panel__meta{
  display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;
  font-size:12px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;
}
.dshc-im-community-panel__description{
  margin:0;font-size:13px;color:var(--dsw-alias-label-secondary);
  white-space:pre-wrap;overflow-wrap:anywhere;
}
.dshc-im-community-panel .dshc-im-quick{
  display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);padding:10px 12px 4px;
}
.dshc-im-community-panel .dshc-im-quick__btn{
  max-width:none;min-height:62px;justify-content:center;padding:8px 3px;
  border:1px solid var(--dshc-im-hairline);color:var(--dshc-text);font-weight:500;
}
.dshc-im-community-panel .dshc-im-quick__btn>svg{color:var(--dshc-im-accent)}
.dshc-im-community-panel .dshc-im-quick__label{white-space:normal;overflow-wrap:anywhere}

/* -- People and conversation rows ----------------------------------------- */
.dshc-im-list{
  display:flex;flex-direction:column;margin:0 12px;border-radius:14px;overflow:hidden;
  background:var(--dshc-surface);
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
  color:var(--dshc-accent-fg);background-size:cover;background-position:center;
}
.dshc-im-album__emoji{font-size:26px;line-height:1}
.dshc-im-album__badge{
  position:absolute;right:5px;bottom:5px;padding:1px 5px;border-radius:7px;
  background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);
  font-size:10px;font-variant-numeric:tabular-nums;
}

`;
