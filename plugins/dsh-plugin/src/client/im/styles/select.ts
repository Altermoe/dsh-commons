/** Select triggers and the searchable option list in the panel-local sheet. */
export const SELECT_CSS = `
.dshc-im-select-trigger{
  display:flex;align-items:center;gap:8px;min-width:0;text-align:start;cursor:pointer;
}
.dshc-im-select-trigger:enabled:hover{background:var(--dshc-hover)}
.dshc-im-select-trigger:disabled{opacity:.5;cursor:default}
.dshc-im-select-trigger>svg{flex:none;color:var(--dshc-secondary)}
.dshc-im-select-icon{display:inline-flex;flex:none}
.dshc-im-select-label{flex:1;min-width:0}
.dshc-im-sheet.dshc-im-select-sheet{
  gap:10px;padding:10px 12px 12px;
}
.dshc-im-select-sheet__header{
  display:flex;flex:none;align-items:center;justify-content:space-between;gap:8px;
}
.dshc-im-select-sheet__header>h2{margin:0 0 0 2px}
.dshc-im-select-sheet__list{
  min-height:0;max-height:320px;overflow:auto;overscroll-behavior:contain;
  border-radius:10px;background:var(--dshc-surface);
}
.dshc-im-select-sheet__list:empty{display:none}
.dshc-im-select-sheet__option{
  display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:6px 10px;
  border:0;background:transparent;color:var(--dshc-text);font:inherit;text-align:start;cursor:pointer;
}
.dshc-im-select-sheet__option+.dshc-im-select-sheet__option{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-select-sheet__option[aria-selected=true]{color:var(--dshc-im-accent)}
.dshc-im-select-sheet__option[data-active=true],.dshc-im-select-sheet__option:hover{background:var(--dshc-hover)}
.dshc-im-select-sheet__option:active{background:var(--dshc-active)}
.dshc-im-select-sheet__empty{margin:0;padding:12px;color:var(--dshc-secondary);text-align:center}
`;
