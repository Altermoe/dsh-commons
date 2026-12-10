/**
 * Area stylesheet for contacts, global search, settings and creation flows.
 *
 * Scoped under the `.dshc-im-` component namespace, token-only colours: every
 * value resolves through a host `--dsw-*` token or one of the IM variables
 * declared by `styles/base.ts`. Content colours (avatar swatches, GIF
 * gradients) are applied inline from the payload/palettes, never here.
 * @module
 */

export const SETTINGS_CSS = `
/* -- Contacts ------------------------------------------------------------- */
.dshc-im-contactgroup{display:flex;flex-direction:column}
.dshc-im-letter{
  margin:0;padding:9px 14px 3px;font-size:11px;font-weight:700;letter-spacing:.06em;
  color:var(--dshc-im-accent);background:var(--dshc-surface);
}
.dshc-im-contactgroup .dshc-im-row+.dshc-im-row{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-emptywrap .dshc-im-empty{min-height:0;padding:20px 18px}
.dshc-im-section__body>.dshc-im-empty{min-height:0;padding:20px 16px}

/* -- Search --------------------------------------------------------------- */
.dshc-im-searchhead{
  display:flex;flex:none;flex-direction:column;gap:8px;padding:8px 12px 6px;
  background:var(--dsw-alias-bg-base);border-bottom:1px solid var(--dshc-im-hairline);
  position:relative;z-index:4;
}
.dshc-im-searchchips{display:flex;flex-direction:column;min-width:0}
.dshc-im-searchblock{display:flex;flex-direction:column;padding:8px 0 2px}
.dshc-im-searchblock__head{
  display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 14px 4px;
}
.dshc-im-searchblock__title{
  margin:0;font-size:12px;font-weight:600;letter-spacing:.02em;
  color:var(--dshc-im-accent);text-transform:uppercase;
}
.dshc-im-recent{display:flex;flex-direction:column}
.dshc-im-recent>.dshc-im-row+.dshc-im-row{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-hits{display:flex;flex-direction:column;padding-bottom:8px}
.dshc-im-hitgroup{display:flex;flex-direction:column}
.dshc-im-hitgroup__title{
  display:flex;align-items:center;gap:8px;padding:12px 14px 2px;
  font-size:12px;font-weight:600;color:var(--dsw-alias-label-tertiary);
  text-transform:uppercase;letter-spacing:.02em;
}
.dshc-im-hitgroup__count{
  display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;
  padding:0 5px;border-radius:9px;background:var(--dshc-raised);
  font-size:10px;font-weight:600;letter-spacing:0;
}
.dshc-im-hit{
  display:flex;align-items:flex-start;gap:10px;width:100%;padding:9px 14px;border:0;
  background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;
}
.dshc-im-hit:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-hit__body{display:flex;flex:1;min-width:0;flex-direction:column;gap:2px}
.dshc-im-hit__top{display:flex;align-items:baseline;gap:8px}
.dshc-im-hit__sender{
  flex:1;min-width:0;font-size:13px;font-weight:600;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-hit__time{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.dshc-im-hit__snippet{
  display:-webkit-box;overflow:hidden;font-size:12px;line-height:1.4;
  color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;
  -webkit-line-clamp:2;-webkit-box-orient:vertical;
}

/* -- Profile card and settings -------------------------------------------- */
.dshc-im-profile-pane button[aria-current=page]{
  background:var(--dshc-active);color:var(--dshc-im-accent);
}
.dshc-im-profile-pane .dshc-im-row[aria-current=page] .dshc-im-row__title{font-weight:600}
:is(.dshc-im-profile-pane,.dshc-im-settings-pane) :is(.dshc-im-row__title,.dshc-im-row__subtitle){
  white-space:normal;overflow-wrap:anywhere;
}
.dshc-im-profilecard{
  display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;
  margin:6px 12px 8px;padding:14px;border:1px solid var(--dshc-im-hairline);border-radius:16px;
  background:var(--dshc-surface);
}
.dshc-im-profilecard__identity{display:flex;min-width:0;flex-direction:column;gap:2px}
.dshc-im-profilecard__name{
  margin:0;font-size:18px;font-weight:700;line-height:1.2;overflow-wrap:anywhere;
}
.dshc-im-profilecard__meta{
  font-size:13px;color:var(--dsw-alias-label-tertiary);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-profilecard>.dshc-im-button{
  align-self:start;min-height:32px;padding:4px 8px;font-size:12px;white-space:nowrap;
}
.dshc-im-profilecard__bio{
  grid-column:1/-1;margin:0;font-size:13px;line-height:1.45;white-space:pre-wrap;
  color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;
}
.dshc-im-editprofile{display:flex;flex:1;flex-direction:column;min-height:0;min-width:0}
.dshc-im-editprofile__tabs{
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;flex:none;
  padding:4px 12px 0;background:var(--dsw-alias-bg-base);
  border-bottom:1px solid var(--dshc-im-hairline);
}
.dshc-im-editprofile__tab{
  min-height:38px;padding:6px;border:0;border-bottom:2px solid transparent;border-radius:6px 6px 0 0;
  background:transparent;color:var(--dsw-alias-label-secondary);
  font:inherit;font-weight:600;overflow-wrap:anywhere;cursor:pointer;
}
.dshc-im-editprofile__tab:hover{background:var(--dshc-hover)}
.dshc-im-editprofile__tab[aria-selected=true]{
  border-bottom-color:var(--dshc-im-accent);color:var(--dshc-im-accent);
}
.dshc-im-editprofile__preview{
  display:flex;flex-direction:column;gap:12px;margin:10px 12px 0;padding:22px 16px 16px;
  border:1px solid var(--dshc-im-hairline);border-radius:16px;
  background:linear-gradient(160deg,var(--dshc-active),var(--dshc-surface) 72%);
}
.dshc-im-editprofile__identity{display:flex;align-items:center;gap:12px;min-width:0}
.dshc-im-editprofile__identity .dshc-im-profilecard__meta{
  white-space:normal;overflow-wrap:anywhere;
}
.dshc-im-note{
  margin:0;padding:8px 16px;font-size:12px;line-height:1.45;
  color:var(--dsw-alias-label-tertiary);
}
.dshc-im-section .dshc-im-note{padding:10px 14px}
.dshc-im-footer{
  display:flex;flex:none;gap:8px;padding:10px 14px;background:var(--dsw-alias-bg-base);
  border-top:1px solid var(--dshc-im-hairline);
}
.dshc-im-footer .dshc-im-button{flex:1}

/* -- Shared settings widgets --------------------------------------------- */
.dshc-im-settings-pane{padding-block-start:8px}
.dshc-im-settings-fields{min-inline-size:0;margin:0;padding:0;border:0}
.dshc-im-settings-fields+.dshc-im-settings-fields{margin-block-start:8px}
.dshc-im-settings-fields>.dshc-im-section__title{padding:10px 14px 0;overflow-wrap:anywhere}
.dshc-im-settings-disclosure>summary{cursor:pointer;list-style:none;min-height:42px}
.dshc-im-settings-disclosure>summary::-webkit-details-marker{display:none}
.dshc-im-settings-disclosure>summary:hover{background:var(--dshc-hover)}
.dshc-im-settings-disclosure__title{flex:1;min-width:0;font-weight:500;overflow-wrap:anywhere}
.dshc-im-settings-disclosure[open]>summary .dshc-im-row__chevron{transform:rotate(90deg)}
.dshc-im-settings-disclosure__body,.dshc-im-settings-disclosure+.dshc-im-settings-disclosure{
  border-block-start:1px solid var(--dshc-im-hairline);
}
.dshc-im-settings-actions{display:flex;flex-wrap:wrap;gap:8px;padding:8px 14px 12px}
.dshc-im-settings-actions>.dshc-im-button{flex:1 1 auto}
.dshc-im-node-credential-actions+.dshc-im-row{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-settings-slot .dshc-im-pad>.dshc-im-button--filled{width:100%}
.dshc-im-colors{display:flex;flex-wrap:wrap;gap:10px;padding:6px 14px 12px}
.dshc-im-color{
  display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;
  padding:0;border:0;border-radius:50%;cursor:pointer;
}
.dshc-im-color--on{
  box-shadow:0 0 0 2px var(--dshc-surface),0 0 0 4px var(--dshc-im-accent);
}
.dshc-im-color__mark{
  display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;
  border-radius:50%;background:var(--dshc-surface);
  color:var(--dsw-alias-label-primary);border:1px solid var(--dshc-im-hairline);
}
.dshc-im-avatar-editor{
  display:flex;flex-direction:column;align-items:center;gap:12px;padding:14px 12px 0;
}
.dshc-im-avatar-editor__preview{
  position:relative;display:grid;place-items:center;width:min(100%,176px);aspect-ratio:1;
  border:1px solid var(--dshc-im-hairline);border-radius:12px;overflow:hidden;
  background:var(--dshc-raised);
}
.dshc-im-avatar-editor__image{
  display:grid;place-items:center;width:100%;height:100%;color:var(--dshc-im-accent);
  background:var(--dsw-alias-interactive-bg-active);
}
.dshc-im-avatar-editor__preview::after{
  content:"";position:absolute;inset:9%;border:1px solid var(--dshc-selected);
  border-radius:50%;box-shadow:0 0 0 100px color-mix(in srgb,var(--dsw-alias-bg-base) 52%,transparent);
  pointer-events:none;
}
.dshc-im-chiprow{padding:8px 14px 10px;display:flex;flex-direction:column;min-width:0}
.dshc-im-storage{display:flex;flex-direction:column;gap:8px;padding:12px 14px}
.dshc-im-storage__head{
  display:flex;align-items:baseline;justify-content:space-between;gap:8px;
  font-size:13px;font-weight:600;
}
.dshc-im-storage__value{
  font-weight:500;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;
}
.dshc-im-storage__legend{font-size:11px;line-height:1.4;color:var(--dsw-alias-label-tertiary)}
.dshc-im-range{display:flex;flex-direction:column;gap:8px;padding:12px 14px}
.dshc-im-range__row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px}
.dshc-im-range__value{
  font-weight:600;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;
}
.dshc-im-range__input{
  width:100%;height:22px;margin:0;accent-color:var(--dshc-im-accent);cursor:pointer;
}
.dshc-im-range__hint{font-size:11px;color:var(--dsw-alias-label-tertiary)}

/* -- Folders -------------------------------------------------------------- */
.dshc-im-folderrow{display:flex;align-items:center;gap:2px;padding-right:6px}
.dshc-im-folderrow+.dshc-im-folderrow{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-folderrow__main{
  display:flex;flex:1;min-width:0;align-items:center;gap:12px;padding:9px 6px 9px 14px;
  border:0;border-radius:12px;background:transparent;color:inherit;font:inherit;
  text-align:left;cursor:pointer;
}
.dshc-im-folderrow__main:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-folderrow__main:disabled{opacity:.8;cursor:default}
.dshc-im-folderrow__emoji{
  display:inline-flex;flex:none;align-items:center;justify-content:center;width:32px;height:32px;
  border-radius:9px;background:var(--dshc-raised);color:var(--dshc-im-accent);font-size:17px;
}
.dshc-im-folderrow__body{display:flex;flex:1;min-width:0;flex-direction:column;gap:1px}
.dshc-im-folderrow__name{
  font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-folderrow__count{font-size:12px;color:var(--dsw-alias-label-tertiary)}

/* -- Stickers and GIFs ---------------------------------------------------- */
.dshc-im-stickerpack{display:flex;flex-direction:column;gap:8px;padding:12px 14px}
.dshc-im-stickerpack+.dshc-im-stickerpack{border-top:1px solid var(--dshc-im-hairline)}
.dshc-im-stickerpack__head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.dshc-im-stickerpack__head>span:first-child{font-size:13px;font-weight:600}
.dshc-im-stickerpack__count{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.dshc-im-stickergrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(38px,1fr));gap:6px}
.dshc-im-stickercell{
  display:flex;align-items:center;justify-content:center;min-height:40px;border-radius:10px;
  background:var(--dshc-raised);font-size:22px;
}
.dshc-im-gifgrid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;padding:12px 14px}
.dshc-im-gifcard{
  position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:2px;aspect-ratio:16/10;border-radius:12px;overflow:hidden;
}
.dshc-im-gifcard__emoji{font-size:30px;line-height:1}
.dshc-im-gifcard__label{
  padding:1px 7px;border-radius:7px;background:var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-secondary);font-size:10px;
}

/* -- Creation flows ------------------------------------------------------- */
.dshc-im-createpreview{
  display:flex;flex:none;flex-direction:column;align-items:center;gap:6px;padding:16px 16px 6px;
  text-align:center;
}
.dshc-im-createpreview__title{margin:2px 0 0;font-size:18px;font-weight:700;overflow-wrap:anywhere}
.dshc-im-createpreview__meta{font-size:12px;color:var(--dsw-alias-label-tertiary)}
.dshc-im-createpreview__glyph{
  display:inline-flex;align-items:center;justify-content:center;width:84px;height:84px;
  border-radius:26px;background:var(--dshc-surface);font-size:40px;line-height:1;
}
.dshc-im-emojirow{display:flex;flex-wrap:wrap;gap:6px;padding:10px 14px 12px}
.dshc-im-emojirow__item{
  display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;
  padding:0;border:1px solid var(--dshc-im-hairline);border-radius:10px;
  background:var(--dshc-surface);font-size:18px;cursor:pointer;
}
.dshc-im-emojirow__item:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-emojirow__item--on{
  border-color:var(--dshc-im-accent);background:var(--dsw-alias-interactive-bg-active);
}
`;
